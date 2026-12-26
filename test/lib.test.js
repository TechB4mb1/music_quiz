import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { TEXTS } from '../site/i18n.js';
import { cleanTitle, clientIdFromHash, httpsUrl, parsePlaylistId, parseSongList, pickPreview, setupLink, spotifyUrl, tracksFromItems } from '../site/lib.js';

const ID = '37i9dQZF1DXcBWIGoYBM5M';

test('reads playlist links', () => {
  for (const link of [ID, `https://open.spotify.com/playlist/${ID}?si=abc`, `https://open.spotify.com/intl-de/playlist/${ID}`, ` spotify:playlist:${ID} `]) {
    assert.equal(parsePlaylistId(link), ID);
  }
  assert.equal(parsePlaylistId(`https://open.spotify.com/album/${ID}`), null);
  assert.equal(parsePlaylistId('hello'), null);
});

test('reads song lists', () => {
  assert.deepEqual(parseSongList('Queen - Radio Ga Ga\n\nnonsense\nJay-Z – 99 Problems\nqueen - radio ga ga'), [
    { artists: ['Queen'], title: 'Radio Ga Ga' }, { artists: ['Jay-Z'], title: '99 Problems' },
  ]);
});

test('reads old and new Spotify item shapes', () => {
  const song = { type: 'track', name: 'A', artists: [{ name: 'B' }] };
  assert.equal(tracksFromItems([{ item: song, track: true }, { track: song }, { track: null }, { item: { ...song, type: 'episode' } }]).length, 2);
});

test('cleans titles', () => {
  assert.equal(cleanTitle('Heroes - 2017 Remaster'), 'Heroes');
  assert.equal(cleanTitle('Stay (feat. Someone)'), 'Stay');
  assert.equal(cleanTitle('(I Can\'t Get No) Satisfaction'), '(I Can\'t Get No) Satisfaction');
});

test('only picks a preview of the right song', () => {
  const hit = (artistName, trackName) => ({ artistName, trackName, previewUrl: 'x' });
  const track = { title: 'Déjà Vu - Remastered', artists: ['Beyoncé'] };
  const right = hit('Beyonce & JAY-Z', 'Deja Vu (feat. JAY-Z)');
  assert.equal(pickPreview(track, [hit('Karaoke Band', 'Deja Vu'), hit('Beyonce', 'Halo'), right]), right);
  assert.equal(pickPreview(track, [hit('Karaoke Band', 'Deja Vu')]), null);
});

test('only lets https links through', () => {
  assert.equal(httpsUrl('https://www.deezer.com/track/1'), 'https://www.deezer.com/track/1');
  for (const bad of ['javascript:alert(1)', 'http://x', '', null, {}]) assert.equal(httpsUrl(bad), undefined);
});

test('links to the song on Spotify', () => {
  const [track] = tracksFromItems([{ item: { type: 'track', id: ID, name: 'A', artists: [{ name: 'B' }] } }]);
  assert.equal(spotifyUrl(track), `https://open.spotify.com/track/${ID}`);
  assert.equal(spotifyUrl({ title: 'Back/Black - Live', artists: ['AC/DC'] }), 'https://open.spotify.com/search/AC%2FDC%20Back%2FBlack');
});

test('every text exists in both languages', () => {
  assert.deepEqual(Object.keys(TEXTS.de), Object.keys(TEXTS.en));
  for (const key of Object.keys(TEXTS.en)) {
    const values = (text) => text.match(/\{\w+\}/g) ?? [];
    assert.deepEqual(values(TEXTS.de[key]), values(TEXTS.en[key]), key);
  }
});

test('every used text key exists, and every key is used', () => {
  const site = new URL('../site/', import.meta.url);
  const code = readdirSync(site).filter((f) => /html|js$/.test(f) && f !== 'i18n.js').map((f) => readFileSync(new URL(f, site), 'utf8')).join('');
  const used = new Set([...code.matchAll(/['"]((?:page|setup|game|button|confirm|result|cookies|error)\.\w+)['"]/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), Object.keys(TEXTS.en).sort());
});

test('setup links carry a valid Client ID only', () => {
  const id = '0123456789abcdef0123456789abcdef';
  assert.equal(clientIdFromHash(new URL(setupLink('https://x.test/quiz/', id)).hash), id);
  for (const bad of ['', '#', '#client=', '#client=short', `#client=${id}0`, `#client=${id.slice(1)}<`, `#other=${id}`]) assert.equal(clientIdFromHash(bad), null);
});
