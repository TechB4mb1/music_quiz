// 30-second song previews from Apple's public iTunes Search API (no key needed).
import { cleanTitle, pickPreview } from './lib.js';

export async function findPreview(track) {
  const region = navigator.language.split('-')[1];
  const url = 'https://itunes.apple.com/search?' + new URLSearchParams({
    term: `${track.artists[0]} ${cleanTitle(track.title)}`,
    media: 'music',
    entity: 'song',
    limit: 15,
    country: /^[A-Z]{2}$/.test(region ?? '') ? region : 'US',
  });
  const hit = pickPreview(track, (await search(url)).results ?? []);
  return hit && {
    audio: hit.previewUrl,
    cover: hit.artworkUrl100?.replace('100x100', '400x400'),
    link: hit.trackViewUrl,
  };
}

async function search(url) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch {
    return jsonp(url); // Apple does not always send CORS headers; JSONP is its documented alternative.
  }
  if (!response.ok) throw new Error('Apple\'s preview service is busy. Wait a minute and try again.');
  return response.json();
}

function jsonp(url) {
  return new Promise((resolve, reject) => {
    const name = `mqPreview${Date.now()}`;
    const script = document.createElement('script');
    const finish = (settle, value) => {
      clearTimeout(timer);
      script.remove();
      window[name] = () => {};
      settle(value);
    };
    const fail = () => finish(reject, new Error('Could not reach the preview service. Check your connection or wait a minute.'));
    const timer = setTimeout(fail, 10_000);
    window[name] = (data) => finish(resolve, data);
    script.onerror = fail;
    script.src = `${url}&callback=${name}`;
    document.head.append(script);
  });
}
