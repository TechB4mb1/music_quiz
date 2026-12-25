import { SPOTIFY_CLIENT_ID } from './config.js';
import { makeChoices, parsePlaylistId, parseSongList, shuffle, spotifyUrl } from './lib.js';
import { findPreview } from './previews.js';
import { finishLogin, getToken, loadPlaylist, login, redirectUri } from './spotify.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#e03131', '#1971c2', '#2b8a3e', '#9c36b5', '#c2510c', '#c2255c', '#0b7285', '#5f3dc4'];
const FIELDS = ['playlist', 'client-id', 'songs', 'seconds', 'mode'];
const FORM = 'mq.form';
const GAME = 'mq.game';
const COOKIES = 'mq.cookies'; // 'yes' or 'no' to Deezer; unset until the visitor decides.
const MAX_PLAYERS = COLORS.length;
const audio = new Audio();
const deezerAllowed = () => localStorage.getItem(COOKIES) === 'yes';

let source = 'playlist';
let game = null;

/* ---------- Setup ---------- */

function setSource(next) {
  source = next;
  $('playlist-source').hidden = source !== 'playlist';
  $('list-source').hidden = source !== 'list';
  $('switch-source').textContent = source === 'playlist' ? 'No Spotify? Paste a song list instead' : 'Use a Spotify playlist instead';
}

const nameInputs = () => [...$('players').querySelectorAll('input')];
const playerNames = () => nameInputs().map((input) => input.value.trim()).filter(Boolean);

function addPlayer(name = '') {
  const input = el('input', { value: name, maxLength: 30, autocomplete: 'off', enterKeyHint: 'next' });
  const row = el('div', {}, input, el('button', {
    type: 'button', onclick: () => { row.remove(); updatePlayers(); },
  }, '×'));
  // Enter moves on to the next name instead of starting the quiz.
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const inputs = nameInputs();
    const next = inputs[inputs.indexOf(input) + 1];
    if (next) next.focus();
    else if (input.value.trim() && inputs.length < MAX_PLAYERS) addPlayer().focus();
  };
  $('players').append(row);
  updatePlayers();
  return input;
}

function updatePlayers() {
  const inputs = nameInputs();
  inputs.forEach((input, i) => {
    input.placeholder = `Player ${i + 1}`;
    input.setAttribute('aria-label', `Name of player ${i + 1}`);
    input.nextElementSibling.setAttribute('aria-label', `Remove player ${i + 1}`);
  });
  $('add-player').disabled = inputs.length >= MAX_PLAYERS;
}

function saveForm() {
  localStorage.setItem(FORM, JSON.stringify({ source, players: playerNames(), ...Object.fromEntries(FIELDS.map((id) => [id, $(id).value])) }));
}

function restoreForm() {
  const saved = JSON.parse(localStorage.getItem(FORM) ?? '{}');
  for (const id of FIELDS) {
    if (saved[id]) $(id).value = saved[id];
    if ($(id).selectedIndex === -1) $(id).selectedIndex = 0; // A saved option that no longer exists.
  }
  // Names used to be saved as one comma-separated text.
  const names = (typeof saved.players === 'string' ? saved.players.split(',') : saved.players ?? []).map((n) => n.trim()).filter(Boolean);
  for (const name of names.slice(0, MAX_PLAYERS)) addPlayer(name);
  while (nameInputs().length < 2) addPlayer();
  if (!$('client-id').value) $('client-id').value = SPOTIFY_CLIENT_ID;
  $('redirect').textContent = redirectUri();
  setSource(saved.source === 'list' ? 'list' : 'playlist');
}

function show(section) {
  for (const id of ['setup', 'game', 'result']) $(id).hidden = id !== section;
  scrollTo(0, 0);
}

async function loadTracks() {
  if (source === 'list') {
    const tracks = parseSongList($('songs').value);
    if (!tracks.length) throw new Error('Enter at least one song as "Artist - Title".');
    return tracks;
  }
  const id = parsePlaylistId($('playlist').value);
  if (!id) throw new Error('That is not a Spotify playlist link.');
  const clientId = $('client-id').value.trim();
  if (!clientId) {
    $('spotify-setup').open = true;
    throw new Error('Set up the Spotify connection first.');
  }
  const token = getToken(clientId);
  if (!token) {
    await login(clientId);
    return null; // The browser is leaving for Spotify; the quiz starts on return.
  }
  const tracks = await loadPlaylist(id, token);
  if (!tracks.length) throw new Error('This playlist has no songs that can be used.');
  return tracks;
}

async function start() {
  saveForm();
  $('start').disabled = true;
  $('message').textContent = 'Loading songs…';
  try {
    const tracks = await loadTracks();
    if (!tracks) return;
    const mode = $('mode').value;
    if (mode === 'choice' && tracks.length < 4) throw new Error('Four choices needs at least 4 different songs.');
    const names = playerNames();
    game = {
      tracks,
      queue: shuffle(tracks),
      mode,
      seconds: Number($('seconds').value),
      players: (names.length ? names : ['Player 1']).map((name) => ({ name, score: 0 })),
      number: 0,
      round: null,
      upcoming: null,
      last: false, // No further song with a preview is left.
    };
    $('message').textContent = '';
    show('game');
    nextRound();
  } catch (error) {
    $('message').textContent = error.message;
  } finally {
    $('start').disabled = false;
  }
}

/* ---------- Surviving a reload ---------- */

function store(value) {
  try {
    if (value) localStorage.setItem(GAME, JSON.stringify(value));
    else localStorage.removeItem(GAME);
  } catch (error) {
    console.warn(error); // Storage full or blocked: the quiz still works, it just can't be restored.
  }
}

function saveGame() {
  const { tracks, queue, mode, seconds, players, number, round } = game;
  const index = new Map(tracks.map((track, i) => [track, i]));
  const { song, phase, buzzed, winner, awarded } = round;
  store({
    tracks, mode, seconds, players, number,
    queue: queue.map((track) => index.get(track)),
    current: song ? { ...song, track: index.get(song.track), revealed: phase === 'revealed', buzzed, winner, awarded } : null,
  });
}

// Returns to a revealed answer as it was. An unanswered song starts again, because its audio link may have expired.
function restoreGame() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(GAME) ?? 'null');
    if (!saved) return;
    if (saved.result) return showResult(saved.result);
    const { tracks, mode, seconds, players, number, current } = saved;
    const queue = saved.queue.map((i) => tracks[i]);
    game = { tracks, queue, mode, seconds, players, number, round: null, upcoming: null, last: false };
    show('game');
    if (current?.revealed) {
      const { buzzed, winner, awarded, revealed, ...song } = current;
      game.round = { phase: 'revealed', out: new Set(), wrong: new Set(), buzzed, winner, awarded, song: { ...song, track: tracks[song.track] } };
      render();
      prefetch(game);
    } else {
      if (current) {
        queue.unshift(tracks[current.track]);
        game.number--;
      }
      nextRound();
    }
  } catch (error) {
    console.warn(error);
    game = null;
    store(null);
    show('setup');
  }
}

/* ---------- Game ---------- */

// Next song that has a preview, or null when the list is used up. The song stays first in the
// queue until its round starts, so a reload cannot lose it.
async function findNextSong(g) {
  while (g.queue.length) {
    const track = g.queue[0];
    const preview = await findPreview(track, deezerAllowed());
    if (preview) return { track, ...preview };
    g.queue.shift();
  }
  return null;
}

function prefetch(g) {
  g.upcoming = findNextSong(g);
  g.upcoming.then((song) => {
    g.last = !song;
    if (g.last && game === g && g.round.phase === 'revealed') render();
  }, () => {}); // Errors are reported when the next round starts.
}

async function nextRound() {
  const g = game;
  audio.pause();
  g.round = { phase: 'loading', out: new Set(), wrong: new Set(), buzzed: null, winner: null };
  render();
  if (!g.upcoming) prefetch(g);
  let song;
  try {
    song = await g.upcoming;
  } catch (error) {
    if (game !== g) return;
    g.upcoming = null;
    g.round.phase = 'error';
    g.round.error = error.message;
    return render();
  }
  if (game !== g) return;
  g.upcoming = null;
  if (!song) return finish();
  g.queue.shift();
  g.number++;
  Object.assign(g.round, { phase: 'ready', song, awarded: { title: false, artist: false } });
  if (g.mode === 'choice') g.round.choices = makeChoices(song.track, g.tracks);
  audio.src = song.previewUrl;
  prefetch(g);
  render();
}

async function play(fromStart) {
  const { round } = game;
  if (fromStart) audio.currentTime = 0;
  round.phase = 'playing';
  render();
  try {
    await audio.play();
  } catch (error) {
    // AbortError just means someone buzzed before playback began.
    if (error.name === 'AbortError' || game?.round !== round || round.phase !== 'playing') return;
    round.phase = 'ready';
    round.error = 'This song could not be played. Try again or skip it.';
    render();
  }
}

// Paused by hand or at the end of the snippet.
function stopSnippet() {
  if (game?.round?.phase !== 'playing') return;
  audio.pause();
  game.round.phase = 'over';
  render();
}

function buzz(index) {
  const round = game?.round;
  if (!round || !['playing', 'over'].includes(round.phase) || round.out.has(index) || !game.players[index]) return;
  round.resume = round.phase === 'playing';
  round.phase = 'buzzed';
  round.buzzed = index;
  audio.pause();
  render();
}

// Without buzzers: one player gets the point. Tap again to take it back, or another player to move it.
function givePoint(index) {
  const { round, players } = game;
  if (!canGivePoint(round) || !players[index]) return;
  if (round.winner !== null) players[round.winner].score--;
  round.winner = round.winner === index ? null : index;
  if (round.winner !== null) players[index].score++;
  reveal();
}
const canGivePoint = (round) => ['over', 'revealed'].includes(round.phase);

function wrongAnswer() {
  const { round, players } = game;
  round.out.add(round.buzzed);
  round.buzzed = null;
  if (round.out.size === players.length) return reveal();
  if (round.resume) return play(false);
  round.phase = 'over';
  render();
}

function choose(track) {
  const { round, players } = game;
  if (track !== round.song.track) {
    round.wrong.add(track);
    return wrongAnswer();
  }
  players[round.buzzed].score++;
  reveal();
}

function reveal() {
  audio.pause();
  game.round.phase = 'revealed';
  render();
}

function toggleAward(part) {
  const { round, players } = game;
  round.awarded[part] = !round.awarded[part];
  players[round.buzzed].score += round.awarded[part] ? 1 : -1;
  render();
}

function finish() {
  audio.pause();
  const { players, number, last } = game;
  game = null;
  $('glow').className = '';
  if (!number) {
    store(null);
    show('setup');
    $('message').textContent = last ? 'No previews were found for these songs.' : '';
    return;
  }
  store({ result: players });
  showResult(players);
}

function showResult(players) {
  const ranking = [...players].sort((a, b) => b.score - a.score);
  const best = ranking[0].score;
  const winners = ranking.filter((p) => p.score === best).map((p) => p.name);
  $('winner').textContent = best === 0 ? 'Nobody scored' : players.length === 1 ? 'Quiz over' : `${winners.join(' & ')} ${winners.length > 1 ? 'win' : 'wins'}`;
  $('ranking').replaceChildren(...ranking.map((p) => el('li', {}, el('span', {}, p.name), el('span', {}, String(p.score)))));
  show('result');
}

/* ---------- Rendering ---------- */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (label, onclick, primary = false) => el('button', { onclick, className: primary ? 'primary' : '' }, label);

function render() {
  saveGame();
  const { round, players, mode } = game;
  const { phase, song } = round;
  const revealed = phase === 'revealed';
  const buzzer = players[round.buzzed];

  $('progress').textContent = `Song ${Math.max(game.number, 1)}`;
  $('record').className = phase === 'playing' ? 'spin' : revealed && song.cover ? 'shown' : '';
  $('cover').hidden = !(revealed && song.cover);
  if (revealed && song.cover) $('cover').src = song.cover;
  else $('cover').removeAttribute('src');
  $('glow').className = revealed && song.cover ? 'on' : '';
  if (revealed && song.cover) $('glow').src = song.cover;
  if (phase === 'loading' || phase === 'ready') setBar(0);

  const status = [];
  const actions = [];
  if (phase === 'loading') status.push('Finding the next song…');
  if (phase === 'error') {
    status.push(round.error);
    actions.push(button('Try again', nextRound, true));
    if (!deezerAllowed()) actions.push(button('Allow Deezer', askAboutCookies));
  }
  if (phase === 'ready') {
    status.push(round.error ?? (mode === 'host' ? 'Ready to listen?' : 'Fingers on the buzzers.'));
    actions.push(button('Play snippet', () => play(true), true));
    if (round.error) actions.push(button('Skip song', nextRound));
  }
  if (phase === 'playing') {
    status.push(mode === 'host' ? 'Which song is it?' : 'Know it? Buzz!');
    actions.push(button('Pause', stopSnippet, true), button('Show answer', reveal));
  }
  if (phase === 'over') {
    const paused = audio.currentTime < game.seconds && !audio.ended;
    status.push(mode === 'host' ? 'Who got it? Tap the player to give a point.' : `${paused ? 'Paused' : 'Snippet over'}. You can still buzz.`);
    if (paused) actions.push(button('Resume', () => play(false), true));
    actions.push(button('Play again', () => play(true), !paused), button('Show answer', reveal));
  }
  if (phase === 'buzzed') {
    status.push(el('strong', {}, buzzer.name), mode === 'choice' ? 'Which song is it?' : 'Say the title and artist.');
    if (mode === 'choice') {
      actions.push(...round.choices.map((track) => el('button', {
        disabled: round.wrong.has(track), onclick: () => choose(track),
      }, el('b', {}, track.title), track.artists.join(', '))));
    } else {
      actions.push(button('Show answer', reveal, true), button('No idea, play on', wrongAnswer));
    }
  }
  if (revealed) {
    status.push(el('strong', {}, song.track.title), song.track.artists.join(', '));
    const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
    status.push(' · ', link(spotifyUrl(song.track), 'Listen on Spotify'));
    if (song.link) status.push(el('small', {}, 'Preview from ', link(song.link, song.service)));
    if (buzzer && mode === 'buzz') {
      for (const part of ['title', 'artist']) {
        const award = button(`${round.awarded[part] ? '✓ ' : ''}${buzzer.name}: ${part} +1`, () => toggleAward(part));
        award.setAttribute('aria-pressed', round.awarded[part]);
        actions.push(award);
      }
    }
    actions.push(button(game.last ? 'See results' : 'Next song', nextRound, true));
  }
  $('status').replaceChildren(...status);
  $('actions').className = phase === 'buzzed' && mode === 'choice' ? 'choices' : '';
  $('actions').replaceChildren(...actions);

  $('buzzers').replaceChildren(...players.map((player, i) => {
    const host = mode === 'host';
    const node = el('button', {
      className: (host ? round.winner : round.buzzed) === i ? 'active' : round.out.has(i) ? 'out' : '',
      disabled: host ? !canGivePoint(round) : !['playing', 'over'].includes(phase) || round.out.has(i),
      onpointerdown: host ? null : () => buzz(i), // Buzzing must not wait for the finger to lift.
      onclick: () => (host ? givePoint(i) : buzz(i)),
    }, player.name, el('span', {}, String(player.score)), el('small', {}, `Key ${i + 1}`));
    node.style.setProperty('--c', COLORS[i]);
    return node;
  }));
}

// The banner explains the cookies before anyone agrees to them.
function askAboutCookies() {
  $('cookies').hidden = false;
  $('cookies-no').focus();
}

function setBar(fraction) {
  $('bar').firstElementChild.style.width = `${Math.min(fraction, 1) * 100}%`;
}

/* ---------- Events ---------- */

audio.addEventListener('timeupdate', () => {
  if (game?.round?.phase !== 'playing') return;
  setBar(audio.currentTime / game.seconds);
  if (audio.currentTime >= game.seconds) stopSnippet();
});
audio.addEventListener('ended', stopSnippet);

document.addEventListener('keydown', (event) => {
  if (!game || $('confirm').open || event.repeat || !/^[1-8]$/.test(event.key)) return;
  (game.mode === 'host' ? givePoint : buzz)(Number(event.key) - 1);
});
$('form').addEventListener('submit', (event) => { event.preventDefault(); start(); });
$('switch-source').addEventListener('click', () => setSource(source === 'playlist' ? 'list' : 'playlist'));
for (const answer of ['yes', 'no']) {
  $(`cookies-${answer}`).addEventListener('click', () => {
    localStorage.setItem(COOKIES, answer);
    $('cookies').hidden = true;
    if (answer === 'yes' && game?.round.phase === 'error') nextRound();
  });
}
$('cookie-settings').addEventListener('click', askAboutCookies);
$('cookies').hidden = localStorage.getItem(COOKIES) !== null;
$('add-player').addEventListener('click', () => addPlayer().focus());
$('quit').addEventListener('click', () => {
  stopSnippet();
  $('confirm').showModal();
});
$('keep-playing').addEventListener('click', () => $('confirm').close());
$('end-quiz').addEventListener('click', () => {
  $('confirm').close();
  if (game) finish();
});
$('again').addEventListener('click', () => {
  store(null);
  show('setup');
});

restoreForm();
finishLogin()
  .then((loggedIn) => (loggedIn ? start() : restoreGame()))
  .catch((error) => { $('message').textContent = error.message; });
