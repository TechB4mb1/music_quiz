// 30-second song previews. No keys needed: Apple's iTunes Search API first, Deezer as backup
// because Apple blocks an address for a while after roughly 20 searches per minute.
import { cleanTitle, pickPreview } from './lib.js';

const query = (track) => `${track.artists[0]} ${cleanTitle(track.title)}`;

// Returns null when no service has the song; throws when none could answer.
export async function findPreview(track) {
  let answered = false;
  for (const search of [searchApple, searchDeezer]) {
    try {
      const hit = pickPreview(track, await search(track));
      if (hit) return hit;
      answered = true;
    } catch (error) {
      console.warn(error);
    }
  }
  if (answered) return null;
  throw new Error('Could not reach the preview services. Check your connection or wait a minute.');
}

async function searchApple(track) {
  const region = navigator.language.split('-')[1];
  const response = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({
    term: query(track), media: 'music', entity: 'song', limit: 15,
    country: /^[A-Z]{2}$/.test(region ?? '') ? region : 'US',
  }), { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error(`Apple preview search: ${response.status}`);
  return (await response.json()).results.map((r) => ({
    artistName: r.artistName,
    trackName: r.trackName,
    previewUrl: r.previewUrl,
    cover: r.artworkUrl100?.replace('100x100', '400x400'),
    link: r.trackViewUrl,
    service: 'Apple Music',
  }));
}

async function searchDeezer(track) {
  const data = await jsonp('https://api.deezer.com/search?' + new URLSearchParams({
    q: query(track), limit: 15, output: 'jsonp',
  }));
  if (!data.data) throw new Error(`Deezer preview search: ${data.error?.message}`);
  return data.data.map((r) => ({
    artistName: r.artist.name,
    trackName: r.title,
    previewUrl: r.preview,
    cover: r.album?.cover_big,
    link: r.link,
    service: 'Deezer',
  }));
}

// Deezer sends no CORS headers, so its JSONP format is the only way to call it from a page.
let calls = 0;
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const name = `mqPreview${++calls}`;
    const script = document.createElement('script');
    const finish = (settle, value) => {
      clearTimeout(timer);
      script.remove();
      window[name] = () => {}; // A late answer must not throw.
      settle(value);
    };
    const fail = () => finish(reject, new Error('Deezer preview search: no answer'));
    const timer = setTimeout(fail, 8_000);
    window[name] = (data) => finish(resolve, data);
    script.onerror = fail;
    script.src = `${url}&callback=${name}`;
    document.head.append(script);
  });
}
