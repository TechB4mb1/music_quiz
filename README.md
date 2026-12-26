# Music Quiz

Paste a Spotify playlist, play a snippet, and guess the song.
It plays through the whole playlist until you press "End quiz".
The quiz is in English and German; it follows the browser language and has a switch (texts are in `site/i18n.js`).
Reloading or closing the page keeps the game and its scores.
One shared screen, up to 100 players, no server. Each player can have an animal emoji. Tap a player, or use keys 1–9 for the first nine.

- **No Buzzer** (standard): pause the song and tap the player who guessed it. They get a point and the answer appears. Tap again to undo, or tap someone else to move the point.
- **Buzzer:** the first to buzz guesses. Show the answer after the guess, then give a point each for title and artist.

## Publish

1. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
   Private repositories need a paid GitHub plan for Pages; otherwise make the repository public.
2. Push to `main`. The site appears at `https://<user>.github.io/<repository>/`.

If publishing fails because of a problem at GitHub, open the run under **Actions** and choose **Re-run failed jobs**.

## Connect Spotify (once)

1. Create an app in the [Spotify dashboard](https://developer.spotify.com/dashboard) with "Web API" selected. This needs Spotify Premium.
2. Add your site's exact address, including the final `/`, as a redirect URI. The app shows it under "Spotify connection".
3. Enter the Client ID in the app, or save it for everyone in `site/config.js`. Never publish the Client Secret.

Only the host logs in. Up to 5 other Spotify accounts can be added under "User Management".
To let one of them host, use "Share setup with a friend" under "Spotify connection": the link fills in your Client ID on their phone.
Spotify's own playlists (such as "Today's Top Hits") can't be read; copy the songs into your own.

Without Spotify, choose "Paste a song list" and enter `Artist - Title` lines.

## Good to know

- Audio is a 30-second preview from Apple's iTunes Search API, or from Deezer when Apple has no match or is rate-limiting. It is often from the middle of the song. Songs without a matching preview are skipped.
- Deezer's search answer runs as a script, so it is kept in a sandboxed frame (`site/deezer.html`) that cannot reach the quiz or the Spotify login. A content security policy blocks all other outside scripts.
- The quiz sets no cookies. Deezer does, so it is only contacted after the visitor agrees in the cookie banner. Without it, only Apple's previews are used. The choice can be changed under "Cookie settings".
- Spotify's [Developer Policy](https://developer.spotify.com/policy) does not allow games or quizzes built on its platform, and Apple's terms limit previews to promoting its store. Check Deezer's terms too before using this beyond private play. Spotify could disable your app. The song list mode does not use Spotify.

## Develop

`npm start` serves <http://127.0.0.1:8000/> (add it as a redirect URI to test the login). `npm test` runs the tests.
