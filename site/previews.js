// 30-second song previews. No keys needed: Apple's iTunes Search API first, Deezer as backup
// because Apple blocks an address for a while after roughly 20 searches per minute.
// Deezer saves cookies, so it is only used with the visitor's consent.
import { cleanTitle, httpsUrl, pickPreview } from './lib.js';

const query = (track) => `${track.artists[0]} ${cleanTitle(track.title)}`;

// Returns null when no service has the song; throws when none could answer.
export async function findPreview(track, allowDeezer) {
  let answered = false;
  for (const search of allowDeezer ? [searchApple, searchDeezer] : [searchApple]) {
    try {
      const hit = pickPreview(track, await search(track));
      if (hit) return hit;
      answered = true;
    } catch (error) {
      console.warn(error);
    }
  }
  if (answered) return null;
  throw new Error(allowDeezer
    ? 'Could not reach the preview services. Check your connection or wait a minute.'
    : 'No answer from Apple, which provides the sound. Try again in a minute, or allow Deezer as a backup.');
}

async function searchApple(track) {
  const region = navigator.language.split('-')[1];
  // Do not add media=music: Apple then redirects iPhones to its Music app instead of answering.
  const response = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({
    term: query(track), entity: 'song', limit: 15,
    country: /^[A-Z]{2}$/.test(region ?? '') ? region : 'US',
  }), { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error(`Apple preview search: ${response.status}`);
  return (await response.json()).results.map((r) => ({
    artistName: r.artistName,
    trackName: r.trackName,
    previewUrl: httpsUrl(r.previewUrl),
    cover: httpsUrl(r.artworkUrl100?.replace('100x100', '400x400')),
    link: httpsUrl(r.trackViewUrl),
    service: 'Apple Music',
  }));
}

async function searchDeezer(track) {
  const data = await askDeezerFrame(query(track));
  if (!Array.isArray(data?.data)) throw new Error(`Deezer preview search: ${data?.error?.message}`);
  return data.data.map((r) => ({
    artistName: r.artist.name,
    trackName: r.title,
    previewUrl: httpsUrl(r.preview),
    cover: httpsUrl(r.album?.cover_big),
    link: httpsUrl(r.link),
    service: 'Deezer',
  }));
}

// Runs in a sandboxed frame without access to this page; see deezer.html.
function askDeezerFrame(text) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts'); // Never add allow-same-origin: it would undo the isolation.
    frame.hidden = true;
    frame.src = `deezer.html#${encodeURIComponent(text)}`;
    const finish = (settle, value) => {
      clearTimeout(timer);
      removeEventListener('message', receive);
      frame.remove();
      settle(value);
    };
    const receive = (event) => {
      if (event.source === frame.contentWindow) finish(resolve, event.data);
    };
    const timer = setTimeout(() => finish(reject, new Error('Deezer preview search: no answer')), 8_000);
    addEventListener('message', receive);
    document.body.append(frame);
  });
}
