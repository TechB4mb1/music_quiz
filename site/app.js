import { SPOTIFY_CLIENT_ID } from './config.js';
import { getLanguage, setLanguage, t } from './i18n.js';
import { clientIdFromHash, isClientId, parsePlaylistId, parseSongList, setupLink, shuffle, spotifyUrl } from './lib.js';
import { findPreview } from './previews.js';
import { finishLogin, getToken, loadPlaylist, login, redirectUri } from './spotify.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#e03131', '#1971c2', '#2b8a3e', '#9c36b5', '#c2510c', '#c2255c', '#0b7285', '#5f3dc4'];
// After the hand-picked colors, steps of the golden angle keep neighbors easy to tell apart.
const playerColor = (i) => COLORS[i] ?? `hsl(${Math.round(i * 137.5) % 360} 58% 36%)`;
const EMOJIS = [...'🐭🐹🐰🐱🐶🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🦆🦉🦅🦜🦩🐺🐗🐴🦓🦒🐘🦏🐪🦘🦥🦔🦇🐢🐍🦎🐊🐙🦀🐠🐬🐳🦈🐝🦋🐞🐌'];
const FIELDS = ['playlist', 'client-id', 'songs', 'seconds', 'mode'];
const FORM = 'mq.form';
const GAME = 'mq.game';
const COOKIES = 'mq.cookies'; // 'yes' or 'no' to Deezer; unset until the visitor decides.
const MAX_PLAYERS = 100;
const KEYS = 9; // Players 1 to 9 also have a number key.
const audio = new Audio();
const deezerAllowed = () => localStorage.getItem(COOKIES) === 'yes';

let source = 'playlist';
let game = null;
let result = null; // Players shown on the result screen.
let message = null; // [key, values] shown above the start button.

/* ---------- Language ---------- */

function showMessage(...args) {
  message = args[0] ? args : null;
  $('message').textContent = message ? t(...message) : '';
}

function applyLanguage() {
  document.documentElement.lang = getLanguage();
  document.title = t('page.title');
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n, node.dataset);
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', t(node.dataset.i18nLabel));
  for (const node of document.querySelectorAll('[data-language]')) node.setAttribute('aria-pressed', node.dataset.language === getLanguage());
  setSource(source);
  $('share-status').textContent = '';
  updatePlayers();
  showMessage(...(message ?? []));
  if (game?.round) render();
  if (result) showResult(result);
}

/* ---------- Setup ---------- */

function setSource(next) {
  source = next;
  $('playlist-source').hidden = source !== 'playlist';
  $('list-source').hidden = source !== 'list';
  $('switch-source').textContent = t(source === 'playlist' ? 'setup.useList' : 'setup.usePlaylist');
}

const nameInputs = () => [...$('players').querySelectorAll('input')];
const enteredPlayers = () => nameInputs()
  .map((input) => ({ name: input.value.trim(), emoji: input.previousElementSibling.value }))
  .filter(({ name, emoji }) => name || emoji);
const label = ({ emoji, name }) => (emoji ? `${emoji} ${name}` : name);

function setEmoji(node, emoji) {
  node.value = emoji;
  node.textContent = emoji || '🐾';
  node.classList.toggle('empty', !emoji);
}

let emojiButton = null; // The player whose emoji is being chosen.
function openEmojis(node) {
  emojiButton = node;
  $('emoji-list').replaceChildren(...EMOJIS.map((emoji) => {
    const choice = el('button', { onclick: () => chooseEmoji(emoji) }, emoji);
    choice.setAttribute('aria-pressed', node.value === emoji);
    return choice;
  }));
  $('emojis').showModal();
}
function chooseEmoji(emoji) {
  setEmoji(emojiButton, emoji);
  $('emojis').close();
}

function addPlayer(name = '', emoji = '') {
  const picker = el('button', { type: 'button', className: 'emoji', onclick: () => openEmojis(picker) });
  setEmoji(picker, EMOJIS.includes(emoji) ? emoji : ''); // A saved emoji may no longer be offered.
  const input = el('input', { value: name, maxLength: 30, autocomplete: 'off', enterKeyHint: 'next' });
  const row = el('div', {}, picker, input, el('button', {
    type: 'button', className: 'remove', onclick: () => { row.remove(); updatePlayers(); },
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
    input.placeholder = t('setup.player', { n: i + 1 });
    input.setAttribute('aria-label', t('setup.playerName', { n: i + 1 }));
    input.previousElementSibling.setAttribute('aria-label', t('setup.emoji', { n: i + 1 }));
    input.nextElementSibling.setAttribute('aria-label', t('setup.removePlayer', { n: i + 1 }));
  });
  $('add-player').disabled = inputs.length >= MAX_PLAYERS;
}

function saveForm() {
  localStorage.setItem(FORM, JSON.stringify({ source, players: enteredPlayers(), ...Object.fromEntries(FIELDS.map((id) => [id, $(id).value])) }));
}

function restoreForm() {
  const saved = JSON.parse(localStorage.getItem(FORM) ?? '{}');
  for (const id of FIELDS) {
    if (saved[id]) $(id).value = saved[id];
    if ($(id).selectedIndex === -1) $(id).selectedIndex = 0; // A saved option that no longer exists.
  }
  // Players used to be saved as plain names, and before that as one comma-separated text.
  const players = typeof saved.players === 'string' ? saved.players.split(',') : saved.players ?? [];
  for (const player of players.slice(0, MAX_PLAYERS)) {
    if (typeof player === 'string') addPlayer(player.trim());
    else addPlayer(player.name, player.emoji);
  }
  while (nameInputs().length < 2) addPlayer();
  if (!$('client-id').value) $('client-id').value = SPOTIFY_CLIENT_ID;
  $('redirect').textContent = redirectUri();
  setSource(saved.source === 'list' ? 'list' : 'playlist');
}

async function shareSetup() {
  const status = (text) => { $('share-status').textContent = text; };
  const clientId = $('client-id').value.trim();
  if (!isClientId(clientId)) return status(t('error.clientId'));
  const url = setupLink(redirectUri(), clientId);
  status('');
  if (navigator.share) {
    try {
      return await navigator.share({ title: t('page.title'), text: t('setup.shareText'), url });
    } catch (error) {
      if (error.name === 'AbortError') return; // Closed without sharing.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    status(t('setup.copied'));
  } catch {
    status(url); // Copying is blocked: show the link so it can be copied by hand.
  }
}

// Takes over the Client ID when the page was opened with a setup link.
function receiveSetup() {
  const clientId = clientIdFromHash(location.hash);
  if (!clientId) return;
  history.replaceState(null, '', location.pathname + location.search);
  $('client-id').value = clientId;
  setSource('playlist');
  saveForm();
  showMessage('setup.received');
}

function show(section) {
  for (const id of ['setup', 'game', 'result']) $(id).hidden = id !== section;
  scrollTo(0, 0);
}

async function loadTracks() {
  if (source === 'list') {
    const tracks = parseSongList($('songs').value);
    if (!tracks.length) throw new Error('error.noSongs');
    return tracks;
  }
  const id = parsePlaylistId($('playlist').value);
  if (!id) throw new Error('error.link');
  const clientId = $('client-id').value.trim();
  if (!clientId) {
    $('spotify-setup').open = true;
    throw new Error('error.connection');
  }
  const token = getToken(clientId);
  if (!token) {
    await login(clientId);
    return null; // The browser is leaving for Spotify; the quiz starts on return.
  }
  const tracks = await loadPlaylist(id, token);
  if (!tracks.length) throw new Error('error.empty');
  return tracks;
}

async function start() {
  saveForm();
  $('start').disabled = true;
  showMessage('setup.loading');
  try {
    const tracks = await loadTracks();
    if (!tracks) return;
    const mode = $('mode').value;
    const players = enteredPlayers();
    if (!players.length) players.push({ name: '', emoji: '' });
    game = {
      tracks,
      queue: shuffle(tracks),
      mode,
      seconds: Number($('seconds').value),
      players: players.map(({ name, emoji }, i) => ({ name: name || t('setup.player', { n: i + 1 }), emoji, score: 0 })),
      number: 0,
      round: null,
      upcoming: null,
      last: false, // No further song with a preview is left.
    };
    showMessage();
    show('game');
    nextRound();
  } catch (error) {
    showMessage(error.message, error);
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
    const { tracks, seconds, players, number, current } = saved;
    const mode = saved.mode === 'host' ? 'host' : 'buzz'; // Older versions also had 'choice', played with buzzers.
    const queue = saved.queue.map((i) => tracks[i]);
    game = { tracks, queue, mode, seconds, players, number, round: null, upcoming: null, last: false };
    show('game');
    if (current?.revealed) {
      const { buzzed, winner, awarded, revealed, ...song } = current;
      game.round = { phase: 'revealed', out: new Set(), buzzed, winner, awarded, song: { ...song, track: tracks[song.track] } };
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
  g.round = { phase: 'loading', out: new Set(), buzzed: null, winner: null };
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
    round.error = 'error.audio';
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
    showMessage(last ? 'error.noPreviews' : null);
    return;
  }
  store({ result: players });
  showResult(players);
}

function showResult(players) {
  result = players;
  const ranking = [...players].sort((a, b) => b.score - a.score);
  const best = ranking[0].score;
  const winners = ranking.filter((p) => p.score === best).map(label);
  $('winner').textContent = best === 0 ? t('result.none') : players.length === 1 ? t('result.over')
    : t(winners.length > 1 ? 'result.winners' : 'result.winner', { names: winners.join(' & ') });
  $('ranking').replaceChildren(...ranking.map((p) => el('li', {}, el('span', {}, label(p)), el('span', {}, String(p.score)))));
  show('result');
}

/* ---------- Rendering ---------- */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (key, onclick, primary = false) => el('button', { onclick, className: primary ? 'primary' : '' }, t(key));

function render() {
  saveGame();
  const { round, players, mode } = game;
  const { phase, song } = round;
  const revealed = phase === 'revealed';
  const buzzer = players[round.buzzed];

  $('progress').textContent = t('game.song', { n: Math.max(game.number, 1) });
  $('record').className = phase === 'playing' ? 'spin' : revealed && song.cover ? 'shown' : '';
  $('cover').hidden = !(revealed && song.cover);
  if (revealed && song.cover) $('cover').src = song.cover;
  else $('cover').removeAttribute('src');
  $('glow').className = revealed && song.cover ? 'on' : '';
  if (revealed && song.cover) $('glow').src = song.cover;
  if (phase === 'loading' || phase === 'ready') setBar(0);

  const status = [];
  const actions = [];
  if (phase === 'loading') status.push(t('game.finding'));
  if (phase === 'error') {
    status.push(t(round.error));
    actions.push(button('button.retry', nextRound, true));
    if (!deezerAllowed()) actions.push(button('button.deezer', askAboutCookies));
  }
  if (phase === 'ready') {
    status.push(t(round.error ?? (mode === 'host' ? 'game.ready' : 'game.readyBuzz')));
    actions.push(button('button.play', () => play(true), true));
    if (round.error) actions.push(button('button.skip', nextRound));
  }
  if (phase === 'playing') {
    status.push(t(mode === 'host' ? 'game.guess' : 'game.guessBuzz'));
    actions.push(button('button.pause', stopSnippet, true), button('button.answer', reveal));
  }
  if (phase === 'over') {
    const paused = audio.currentTime < game.seconds && !audio.ended;
    status.push(t(mode === 'host' ? 'game.whoGotIt' : paused ? 'game.pausedBuzz' : 'game.overBuzz'));
    if (paused) actions.push(button('button.resume', () => play(false), true));
    actions.push(button('button.again', () => play(true), !paused), button('button.answer', reveal));
  }
  if (phase === 'buzzed') {
    status.push(el('strong', {}, label(buzzer)), t('game.say'));
    actions.push(button('button.answer', reveal, true), button('button.noIdea', wrongAnswer));
  }
  if (revealed) {
    status.push(el('strong', {}, song.track.title), song.track.artists.join(', '));
    const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
    status.push(' · ', link(spotifyUrl(song.track), t('game.listen')));
    if (song.link) status.push(el('small', {}, `${t('game.preview')} `, link(song.link, song.service)));
    if (buzzer && mode === 'buzz') {
      for (const [part, key] of [['title', 'game.titlePoint'], ['artist', 'game.artistPoint']]) {
        const award = button(key, () => toggleAward(part));
        award.textContent = (round.awarded[part] ? '✓ ' : '') + t(key, { name: label(buzzer) });
        award.setAttribute('aria-pressed', round.awarded[part]);
        actions.push(award);
      }
    }
    actions.push(button(game.last ? 'button.results' : 'button.next', nextRound, true));
  }
  $('status').replaceChildren(...status);
  $('actions').replaceChildren(...actions);

  $('buzzers').className = players.length > 8 ? 'many' : '';
  $('buzzers').replaceChildren(...players.map((player, i) => {
    const host = mode === 'host';
    const node = el('button', {
      className: (host ? round.winner : round.buzzed) === i ? 'active' : round.out.has(i) ? 'out' : '',
      disabled: host ? !canGivePoint(round) : !['playing', 'over'].includes(phase) || round.out.has(i),
      onpointerdown: host ? null : () => buzz(i), // Buzzing must not wait for the finger to lift.
      onclick: () => (host ? givePoint(i) : buzz(i)),
    }, label(player), el('span', {}, String(player.score)), ...(i < KEYS ? [el('small', {}, t('game.key', { n: i + 1 }))] : []));
    node.style.setProperty('--c', playerColor(i));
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
  if (!game || $('confirm').open || event.repeat || !/^[1-9]$/.test(event.key)) return;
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
$('share').addEventListener('click', shareSetup);
addEventListener('hashchange', receiveSetup); // A setup link opened while the quiz is already open.
$('add-player').addEventListener('click', () => addPlayer().focus());
$('quit').addEventListener('click', () => {
  stopSnippet();
  $('confirm').showModal();
});
$('no-emoji').addEventListener('click', () => chooseEmoji(''));
$('keep-playing').addEventListener('click', () => $('confirm').close());
$('end-quiz').addEventListener('click', () => {
  $('confirm').close();
  if (game) finish();
});
$('again').addEventListener('click', () => {
  store(null);
  result = null;
  show('setup');
});
for (const node of document.querySelectorAll('[data-language]')) {
  node.addEventListener('click', () => {
    setLanguage(node.dataset.language);
    applyLanguage();
  });
}

restoreForm();
receiveSetup();
applyLanguage();
finishLogin()
  .then((loggedIn) => (loggedIn ? start() : restoreGame()))
  .catch((error) => showMessage(error.message, error));
