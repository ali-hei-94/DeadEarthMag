# DeadEarth Magazine: code showcase

[deadearthmag.com](https://deadearthmag.com) is an independent magazine about technology and the Earth, published in **English, Persian and Arabic**. The whole stack was built and is run by one person: the site, the small backend, the weekly newsletter, and the tools that turn each article into posters and videos.

This repository is a **curated copy** of that code. It is there to be read, not to be run as is. The articles, photos, videos, admin panel and server secrets are not in it.

## What is in here

| Folder | What it is |
|---|---|
| `src/` | The website: an [Astro](https://astro.build) static site (components, layouts, pages, styles, client scripts). |
| `i18n/` | UI strings for English, Persian (RTL) and Arabic (RTL). |
| `config/` | Site settings and example files for the private server settings. |
| `api/` | The public PHP endpoints on the host: subscribe, confirm, unsubscribe, comments, votes, contact and the visit counter. |
| `scripts/` | Deploy, weekly PDF, newsletter sender, poster and video builders, YouTube upload. |

## Highlights

**Three languages, one codebase.** Every page exists in `en`, `fa` and `ar` with the right text direction. Each language has its own RSS feed, search index and sitemap entries, and the schema.org data is generated in `BaseLayout.astro`.

**Hero scene in WebGL** (`src/scripts/hero/`). A three.js scene with camera-move clips. `clipfetch.ts` starts the downloads before the 3D code has arrived and watches the real download speed for the first second or two. A slow connection, a weak device or a "data saver" visitor switches to tiny 480 px clips, so the first scene change is never blocked.

**Incremental deploy over FTP** (`scripts/deploy.mjs`). It records the SHA-256 of every uploaded file in a manifest on the host and uploads only what changed. Files are uploaded under a temporary name and renamed, so visitors never see a half-written file. After the upload it opens the site, and if the new `.htaccess` causes a 5xx error it puts the old one back.

**Scheduled publishing without a computer.** Articles with a future `publishAt` are built "as the site will look then" and staged on the host as a release. A host cron job (`scripts/publish-releases.php`, every 10 minutes) puts each release live at its time.

**Weekly PDF edition** (`scripts/weekly-pdf*.mjs`). Built with `pdf-lib` and `sharp` from the same article files the site uses: one PDF per language, with real RTL layout. The host sends it on Sunday in small batches (`newsletter-tick.php`, `send-newsletter.php`) to double-opt-in subscribers, with a one-click unsubscribe header (RFC 8058).

**Backend that collects little.** Subscribe uses double opt-in. Comments use a honeypot field and a "time the page was open" check, and a moderator approves them. The visit counter stores no IP address.

**Content automation.** Poster generators (`media-*.mjs`, `sharp`), a video builder on ffmpeg (`video-*.mjs`) and a YouTube Data API uploader with OAuth and resumable upload (`youtube-*.mjs`).

## What is left out, on purpose

- The articles, photos, posters, videos and fonts.
- `api/_lib/` (admin panels, subscriber storage, GeoIP data) and everything that holds credentials. The server settings live in a private folder above the web root; see `config/*.example.php` and `.env.deploy.example` for the shape.
- Wallet addresses (`config/donate.json` is a blank template) and the list of YouTube video ids.

Because of this, `npm run build` will not produce the full site from this copy alone.

## Stack

Astro 7, TypeScript, three.js, Node 22, PHP on cPanel hosting behind Cloudflare, `sharp`, `pdf-lib`, `marked`, `basic-ftp`, ffmpeg.

## License

Copyright (c) 2026 DeadEarth Magazine. All rights reserved. The code is published so it can be read and reviewed. It may not be copied, modified or redistributed without permission. See [LICENSE](LICENSE).
