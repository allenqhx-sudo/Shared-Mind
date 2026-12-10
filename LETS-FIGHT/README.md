# LET’S FIGHT!

[Play in your browser](https://playfield-game.allenqhx.workers.dev/)

A multiplayer platform fighter played on web pages. Paste a public URL, share the five-digit room code with friends, and jump between headings, images, and search boxes. Green edges mark places to land. A grenade can knock a player away and take the floor with them.

小时候，我通过 4399 的《混乱大枪战》交到了很多朋友。这个项目想把那种约几个人进房间、一起乱跑乱炸的快乐搬到网页上。朋友可以分享五位房间码，在同一张网页地图对战，最多八人。自带地图也有公共房间。

## Read the code

| If you want to see… | Start here |
| --- | --- |
| How a public URL becomes a map | [Page reader notes](PAGE-READER.md), [Cloudflare page proxy](server/page-proxy.mjs), [browser layout extraction](src/daw-extract.mjs) |
| How the game finds places to land | [Page platforms](src/page-bridges.mjs), [jump reach and connecting steps](game/assist-steps.mjs) |
| How grenades affect players and terrain | [Combat and round rules](game/arena.mjs), [terrain collision](game/terrain.mjs) |
| How players join and see the same match | [Room codes and Firebase synchronization](src/firebase-room.mjs), [game interface](src/arena.tsx) |

## Run your own copy

Use Node.js 22 and npm. From the repository root:

```sh
npm ci
npm test
npm run dev
```

Open http://localhost:5173. The local server builds the client and Worker on startup. For real sign-in and multiplayer, replace the example values in [src/firebase-config.mjs](src/firebase-config.mjs) with your own Firebase Web app configuration. Enable Google or email/password sign-in, authorize your development domain, and configure Realtime Database access for your project. The rules under `test/` are emulator fixtures. To play without setting up a backend, use the live game above.

To build the single-file Cloudflare Worker:

```sh
node build.mjs --cloudflare dist-cloudflare/worker.js --no-secret
```

A separate [Wrangler configuration example](deploy/wrangler.example.jsonc) points to that output. Set the Worker secret `LEASE_SECRET` in your own Cloudflare account for signing page-read passes.

## Version and credits

Course source snapshot from `lets-fight-stable-2026-12-07` (original source commit `b740e5fa9b8440326043bfa10a1ff1f27064dc07`). Hosting and Firebase settings here are examples for an independent deployment.

[Destroy Any Website](https://destroy.spritefusion.com/about) by Hugo Duprez / Sprite Fusion inspired the destructible-page idea. See [third-party notices](THIRD-PARTY-NOTICES.txt) and the font and map asset credits included with the source.
