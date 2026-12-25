// Spotify login (Authorization Code + PKCE, no server or secret needed) and playlist loading.
import { dedupe, tracksFromItems } from './lib.js';

const TOKEN = 'mq.token';
const LOGIN = 'mq.login';

export const redirectUri = () => location.origin + location.pathname;

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

export function getToken(clientId) {
  const saved = JSON.parse(sessionStorage.getItem(TOKEN) ?? 'null');
  return saved && saved.clientId === clientId && saved.expires > Date.now() + 60_000 ? saved.value : null;
}

export async function login(clientId) {
  const verifier = randomString();
  const state = randomString();
  sessionStorage.setItem(LOGIN, JSON.stringify({ verifier, state, clientId }));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: 'playlist-read-private playlist-read-collaborative',
    state,
    code_challenge_method: 'S256',
    code_challenge: base64url(new Uint8Array(digest)),
  }));
}

// Returns true when this page load is a successful return from Spotify's login page.
export async function finishLogin() {
  const params = new URLSearchParams(location.search);
  if (!params.has('state') || !(params.has('code') || params.has('error'))) return false;
  history.replaceState(null, '', redirectUri());
  const saved = JSON.parse(sessionStorage.getItem(LOGIN) ?? 'null');
  sessionStorage.removeItem(LOGIN);
  if (params.has('error')) throw new Error('Spotify login was cancelled.');
  if (!saved || saved.state !== params.get('state')) throw new Error('Spotify login expired. Please try again.');

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.get('code'),
      redirect_uri: redirectUri(),
      client_id: saved.clientId,
      code_verifier: saved.verifier,
    }),
  });
  if (!response.ok) throw new Error('Spotify login failed. Check the Client ID and try again.');
  const data = await response.json();
  sessionStorage.setItem(TOKEN, JSON.stringify({
    value: data.access_token, clientId: saved.clientId, expires: Date.now() + data.expires_in * 1000,
  }));
  return true;
}

export async function loadPlaylist(id, token) {
  const items = [];
  for (let offset = 0; offset < 1000; offset += 50) {
    const response = await fetch(`https://api.spotify.com/v1/playlists/${id}/items?limit=50&offset=${offset}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(playlistError(response.status));
    const page = await response.json();
    items.push(...(page.items ?? []));
    if (!page.next) break;
  }
  return dedupe(tracksFromItems(items));
}

function playlistError(status) {
  if (status === 401) {
    sessionStorage.removeItem(TOKEN);
    return 'Your Spotify login expired. Press start to log in again.';
  }
  if (status === 403) return 'Spotify refused access. The app owner needs Premium, and your account must be added under "User Management" in the Spotify dashboard.';
  if (status === 404) return 'Playlist not found. Playlists made by Spotify itself (such as "Today\'s Top Hits") can\'t be read; copy the songs into your own playlist.';
  if (status === 429) return 'Spotify is receiving too many requests. Wait a minute and try again.';
  return `Spotify returned an error (${status}). Try again.`;
}
