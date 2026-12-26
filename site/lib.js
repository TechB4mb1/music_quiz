// Pure helpers, no DOM access. Tested in test/lib.test.js.

export function parsePlaylistId(input) {
  const text = input.trim();
  const match = text.match(/(?:open\.spotify\.com\/(?:[\w-]+\/)*playlist\/|spotify:playlist:)([A-Za-z0-9]{22})(?![A-Za-z0-9])/);
  if (match) return match[1];
  return /^[A-Za-z0-9]{22}$/.test(text) ? text : null;
}

// Setup links carry the Client ID behind the '#', which browsers do not send to the server.
export const isClientId = (text) => /^[A-Za-z0-9]{32}$/.test(text);
export const setupLink = (page, clientId) => `${page}#client=${clientId}`;
export function clientIdFromHash(hash) {
  const id = hash.startsWith('#client=') ? hash.slice(8) : '';
  return isClientId(id) ? id : null;
}

// One song per line: "Artist - Title".
export function parseSongList(text) {
  return dedupe(text.split('\n').flatMap((line) => {
    const match = line.trim().match(/^(.+?)\s+[-–—]\s+(.+)$/);
    return match ? [{ artists: [match[1]], title: match[2] }] : [];
  }));
}

// Spotify renamed `track` to `item`, and `track` can now be a boolean.
export function tracksFromItems(items) {
  return items.flatMap((entry) => {
    const track = [entry?.item, entry?.track].find((t) => t && typeof t === 'object');
    if (!track?.name || track.type === 'episode' || !track.artists?.length) return [];
    return [{ title: track.name, artists: track.artists.map((a) => a.name), spotifyId: track.id }];
  });
}

// Drop "- 2011 Remaster", "(feat. X)" and similar.
export function cleanTitle(title) {
  const cleaned = title
    .replace(/\s*[([](?:feat|ft|with|from|remaster|\d{4}\s+remaster)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(?:.*(?:remaster|version|edit|mix|mono|stereo|live|from).*)$/i, '')
    .trim();
  return cleaned || title;
}

export function normalize(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function dedupe(tracks) {
  const seen = new Set();
  return tracks.filter((t) => {
    const key = `${normalize(t.artists[0])}|${normalize(cleanTitle(t.title))}`;
    return !seen.has(key) && seen.add(key);
  });
}

// Only accept a result that is really this song; a wrong clip would ruin the round.
export function pickPreview(track, results) {
  const title = normalize(cleanTitle(track.title));
  const artists = track.artists.map(normalize);
  const matches = results.filter((r) => {
    if (!r.previewUrl || !r.trackName || !r.artistName) return false;
    const artist = ` ${normalize(r.artistName)} `;
    return normalize(cleanTitle(r.trackName)) === title
      && artists.some((a) => a && (artist.includes(` ${a} `) || ` ${a} `.includes(artist)));
  });
  const wanted = normalize(track.title);
  return matches.find((r) => normalize(r.trackName) === wanted) ?? matches[0] ?? null;
}

// Links to the exact song when it came from Spotify, otherwise to a Spotify search for it.
export function spotifyUrl(track) {
  return /^[A-Za-z0-9]{22}$/.test(track.spotifyId ?? '')
    ? `https://open.spotify.com/track/${track.spotifyId}`
    : `https://open.spotify.com/search/${encodeURIComponent(`${track.artists[0]} ${cleanTitle(track.title)}`)}`;
}

// Keeps links from other services from being anything but plain web addresses.
export const httpsUrl = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : undefined);

export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
