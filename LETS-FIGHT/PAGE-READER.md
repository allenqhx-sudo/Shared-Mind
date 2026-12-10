# Page reader (URL or file → room map)

Since this change, every website, the game's own editions and local files reach the
room the same way: the page is laid out by a real browser in a hidden frame and
copied glyph by glyph, then frozen into the existing room map format. Gameplay,
sign-in, multiplayer, platform selection (`selectPagePlatforms`) and the
renderer are unchanged.

## How a URL becomes a map

1. **Lease.** The game asks `POST /api/page-lease` with the player's Firebase ID
   token. The Worker verifies it (`verifyMapUser`), checks the URL
   (`publicMapURL` plus the host rules in `proxyTarget`), applies a per-player
   budget and stores the SHA-256 of a random 64-hex lease in D1 (`page_leases`,
   4-minute lifetime, at most 6 per player).
2. **Live page.** A hidden iframe (`sandbox="allow-scripts"`) opens
   `/p/<lease>/<proto>/<host><path>`. The Worker proxies the site, rewrites its
   own-origin URLs into `/p/<lease>/…`, removes cookies and the site's
   CSP/frame headers, and injects the agent (`/playfield-agent-<hash>.js`).
   The page runs its own scripts in an opaque origin.
3. **Agent.** Inside the page (`src/daw-extract.mjs`): in-memory cookies and
   storage, the real path shown to client-side routers, network calls and
   inserted markup routed back to `/p/<lease>/…`, then it waits for a quiet DOM,
   reveals React streaming segments, pauses animations, scrolls to trigger lazy
   loading, waits for fonts and images, shows sections that wait for a
   scroll-in animation (the hidden frame is never painted, so their
   IntersectionObserver never fires), turns `::before/::after` into real
   spans, and reads every grapheme's box with a DOM Range plus every painted box,
   border, shadow, gradient and picture in paint order.
4. **Static copy.** If the live page never starts, or its result is thin (fewer
   than 150 glyphs) and the script-free copy (`/api/page`, stylesheets via
   `/api/asset`) is at least 1.5× richer, the static copy is used.
5. **Room scene.** `src/daw-scene.mjs` groups glyphs into text runs (one per text
   node and line, every glyph's measured position kept), turns paints into
   box/image nodes, fetches pictures and web fonts again through the lease,
   encodes them (WebP ≤ 60 KB, then `freezeRoomPhotos`), embeds up to six font
   faces, and hands headings and content pictures to `layoutDocumentPlatforms`
   → `finishDocumentMap` → `sealDocumentMap`. `checkedMap` validates the result.

Online captures stop at 2600 CSS px from the top of the page, as before.

The game's editions (Lunar Arcade, Night Arcade) are read from the game's own
origin with their own scripts. Local `.html` / `.webarchive` files are redacted
(`redactLocalFields`, `scrubLocalStyles`), laid out offline in a frame whose CSP
allows only inline data, and read the same way; nothing is fetched.

## Security notes

- Every proxied response (documents, SVG, CSS, scripts…) carries
  `Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'`, so a
  proxied file opened as a document never runs as the game's origin.
- The static copy runs with `sandbox allow-same-origin; script-src 'none'` and no
  scripts, frames or objects.
- Upstream requests never carry the player's cookies or `Authorization`.
- Targets must be public host names: no IP literals, ports, credentials,
  reserved names, or the game's own zone. Redirects are re-checked.
- Audio, video asked for by the page's own players (`Sec-Fetch-Dest: video`
  or a Range request) and bodies over 24 MB are not relayed; HTML is capped at
  6 MB. A video with no poster is fetched once by the game (≤ 16 MB) and one
  frame of it becomes the picture.
- A site that answers 401/403/419/429/451 is reported as refusing automated
  visitors; 404/410 as a missing page.
- The agent never waits on an animation frame alone: a frame that is not
  painted gets none.
- A lease allows at most 2500 proxied requests per Worker instance.

## Deploying

Apply the new D1 migration `drizzle/0003_page_leases.sql` (the journal is
updated). The older tables are left in place and are no longer used.

## Files

| Part | File |
| --- | --- |
| Proxy routes and lease endpoint | `server/page-proxy.mjs`, `server/page-lease.mjs`, `server/worker.mjs` |
| Extractor and in-page agent | `src/daw-extract.mjs`, `src/daw-agent.mjs` |
| Import flow (lease, live, static, editions, files) | `src/daw-import.mjs`, called from `prepareEntryMap` in `src/arena.tsx` |
| Conversion to the room scene | `src/daw-scene.mjs` (+ `src/page-raster.mjs` for photo encoding) |
| Tests | `server/page-proxy.test.mjs`, `src/daw-scene.test.mjs`, `src/page-reader-browser.test.mjs` (real Chrome; set `PLAYFIELD_TEST_CHROME` if Chrome is not found) |
| Offline browser fixture | `test/page-reader-fixture.mjs`, `test/page-reader-browser.mjs`, `test/page-reader-harness.tsx` |

Run `node test/page-reader-browser.mjs /tmp/shots` to import the fixture sites
and save screenshots of each resulting room next to the original page.
