# freshrss-eveng2

> **News beyond the obvious.**
>
> **This project was originally forked from Farol / Além dos Pontos by André Badini.** The original project and much of the heavy work — design, HUD implementation, aggregator, and editorial concept — are his. This fork reworks it around a FreshRSS instance and adds the per-user widget backend. Not affiliated with the upstream FreshRSS RSS server project.
>
> **Repository and data:** `freshrss-eveng2`.

![freshrss-eveng2 on phone](store/screenshots/home-light.png)

<p align="center">
  <img src="store/screenshots/glasses-home.png" width="576" alt="News list on the G2 display" />
  <img src="store/screenshots/glasses-article.png" width="576" alt="Article reading view on the G2 display" />
</p>

## What it is

freshrss-eveng2 connects directly to your FreshRSS instance and turns its feeds, categories, and latest articles into one editorial edition for your phone and Even Realities G2 glasses.

On the phone, the app has its own editorial interface (paper, ink, and Even yellow) for browsing, filtering by category and source, searching by voice or keyboard, reading full articles, and saving what matters. On the glasses, a high-contrast text interface designed for 576 × 288, with four headlines per screen, line-by-line pagination, and a gesture-driven action menu.

The plugin is a web app (Vite + React + TypeScript) that runs inside the Even Hub WebView and uses `@evenrealities/even_hub_sdk` to draw on the glasses, persist bookmarks, and react to taps and swipes.

## Features

- **Mix sources** toggle: interleaves stories from different outlets so the same source does not appear back-to-back.
- **FreshRSS is the only source**: enter your instance URL, username, and API password or token in Settings. Feeds and categories come from FreshRSS; add or remove feeds inside FreshRSS itself.
- **No built-in outlets and no multiple-source setup**.
- **Always-fresh edition**: GitHub Actions bot every 15 minutes; the app checks for updates every 15 minutes (configurable to 5/15/30 minutes or manual).
- **Full-text reading** when the publisher includes the text in the feed or allows extraction — the bot also tries Jina Reader and public Internet Archive snapshots; an honest summary with a link to the original when it cannot.
- **Offline bookmarks** stored in Even Hub storage, with the article text.
- **Local search** by title, summary, source, and keywords extracted from the text — no search query is sent to any server.
- **Voice search** when the WebView exposes speech recognition; otherwise the app guides you to use keyboard dictation.
- **Filters** by category (politics, business, world, sports, technology, culture, cities, justice, health, science) and by source, persisted.
- **Source filter also on the glasses**, synced to the phone.
- **G2 gestures**: swipe to navigate, one tap to open; on the home list, two taps open the system exit dialog and the last item (☰ Menu) opens the action menu; inside an article, one or two taps open actions and swiping turns the page.
- **Save on the glasses** by opening an article and tapping → ★ Save; the bookmark appears on the phone immediately.
- **Manual refresh by gesture** on the glasses: 2 taps → ▶ Refresh news.
- **G2 Dashboard widget** (Even App 2.5.0+): per-user config from the app settings; the widget calls your widget server and shows latest headlines in card (2) and expanded (3) views, one per outlet. Manifest/layout in `public/widget/`.
- **System context menu** (tap then long tap, Even App 2.2.9+): refresh, latest news, saved, filter by source, and save/remove the open article.
- **Light/dark interface**, editorial typography (Instrument Serif + Inter Tight), generative illustrations with no remote images.
- **No login, no analytics, no tracking.**

## Languages

The interface is available in **English** and **Portuguese**. The default is English. The `Auto` option uses the WebView's `navigator.language` / `navigator.languages` (the Even Hub SDK has no system-language API; `UserInfo` only exposes `country`). If the detected language is neither English nor Portuguese, the app falls back to English.

The manual choice is in **Settings → Language** (Auto, English, Português), and there is also an **◈ English/Português** shortcut in the glasses menu. The preference is persisted in Even Hub storage. News headlines, summaries, and outlet names remain in their original language — Portuguese —; only the interface is translated.

## How it works

```
 RSS feeds ──► GitHub Actions (every 15 min) ──► GitHub Pages (static JSON, CORS *)
                                                        │
                                     ┌──────────────────┴──────────────────┐
                                     │  Even Hub WebView (this app)        │
                                     │  React + TypeScript                 │
                                     │  ├── phone: editorial UI            │
                                     │  └── glasses: SDK 0.0.16 / 576×288  │
                                     └─────────────────────────────────────┘
```

The WebView of an Even Hub app is a real browser: CORS applies, and most built-in feeds do not send `Access-Control-Allow-Origin`. That is why the data is not fetched directly from the phone: a GitHub Actions workflow reads the feeds, extracts article text, normalizes everything, and publishes:

- `data/latest.json` — headlines and metadata (lightweight, polled frequently);
- `data/widget.json` — pre-cut Dashboard widget text (headlines already fitted to the display);
- `data/a/<id>.json` — full text of each article (fetched only when you open it).

GitHub Pages returns `Access-Control-Allow-Origin: *`, so the app can read the snapshot on any device. In the store build, the generated snapshot is removed from the `.ehpk`: the app uses the remote endpoint and the phone cache; the local snapshot is for development.

The bot keeps a cached article archive (GitHub Actions cache) so it does not re-extract the same text every run, keeps 96 hours of editions, and caps volume per outlet. The result is auditable: every article has a link, source, time, and summary.

## FreshRSS

Open **Settings → FreshRSS** and enter:

- **Instance URL** — e.g. `https://rss.example.com`
- **Username** — your FreshRSS username
- **API password or token** — your FreshRSS API password (Preferences → API), or `username/token`

Save. The app pulls subscriptions, category labels, and the latest 100 reading-list items directly from FreshRSS (Google Reader API). Feeds and categories are managed in FreshRSS; the app has no separate feed editor.

The widget cannot read the app's runtime data: Even Hub widgets are fetched by the native Even App, not the plugin WebView, so they need their own HTTPS endpoint that returns the widget JSON. The app stores the FreshRSS settings it needs as widget config, and this fork uses `https://g2rss.tngg.cc/widget` as its endpoint.

## Using your own widget host

Nothing is hosted as a public service. To run your own widget endpoint:

1. Open `widget-server/` and edit `docker-compose.yml` if you need a different port; the server listens on `8899`.
2. Start it on a Docker host:
   ```bash
   cd widget-server
   docker compose up -d --build
   ```
3. Put it behind an HTTPS reverse proxy (NPM, Caddy, nginx, etc.) and give it a hostname, for example `https://g2rss.example.com`.
4. Edit `public/widget/manifest.json`:
   - `data.endpoint` → `https://g2rss.example.com/widget`
   - `data.request.url` → `https://g2rss.example.com/widget`
   - keep the `query` mappings (`url`, `user`, `auth`) unchanged.
5. Add `https://g2rss.example.com` to the `network.whitelist` in `app.json`.
6. Rebuild and repackage:
   ```bash
   npm run build
   npm run pack
   ```
7. In the app, set **Settings → FreshRSS** and the widget will use those saved values through Even Hub local storage.

The server also exposes `GET /article?url=<encoded article URL>` for full-text extraction. The app's `src/lib/api.ts` points that article request at the same origin as the snapshot endpoint (`VITE_DATA_BASE` or `https://g2rss.tngg.cc`), so change that default if you host elsewhere.

The small server code is in `widget-server/server.py`; the Dockerfile and `docker-compose.yml` live beside it. If you do not want a widget, delete `public/widget/` before packing.

## Glasses gestures

| Gesture | On the list | Reading an article | In the menu |
|---|---|---|---|
| Swipe ▲ ▼ | scroll the native list | turn page | scroll the menu |
| 1 tap | open the article | open actions | choose action |
| 2 taps | open the menu | open actions | go back |

In the menu: **▶ Refresh news**, **▷ Filter by source**, **★ Saved articles**, **◈ How to use**, and **× Exit freshrss-eveng2**. The footer shows the current page, a progress bar, and a gesture hint.

## Running locally

Requirements: **Node.js 22+** and npm.

```bash
npm install
npm run dev          # http://localhost:5173
npm run simulate     # opens the Even Hub simulator at this URL
```

To test on your G2, with the computer and glasses on the same network:

```bash
npx evenhub qr --url http://<your-ip>:5173
```

Scan the QR code with the Even Hub app.

### Local data

The app uses the snapshot published on GitHub Pages by default. To generate/update a local snapshot in `public/data` (used as an offline fallback and during development):

```bash
npm run news         # generates ./dist (full snapshot)
npm run snapshot     # copies the snapshot to public/data
```

The local snapshot is gitignored and excluded from the `.ehpk`; `npm run pack` removes `dist/data` before packing so outlet URLs do not enter the review bundle.

### Build and packaging

```bash
npm run build
npm run pack         # builds freshrss-1.3.0.ehpk
# or manually:
npx evenhub pack app.json dist -o farol-custom.ehpk
```

The `.ehpk` is the file uploaded to Even Hub. See [STORE.md](STORE.md) for ready-to-paste copy for every form field.

## Structure

```
aggregator/
  index.mjs          collection, extraction, and publishing bot
  sources.mjs        outlet catalog, feeds, and keywords
  widget.mjs         Dashboard widget payload builder
.github/workflows/
  news.yml           15-min cron → GitHub Pages
src/
  App.tsx            orchestrates state, reading, filters, glasses, and session
  components/        phone UI (hero, feed, reader, search, saved, settings)
  lib/
    api.ts           remote/local snapshots + cache
    bridge.ts        Even host detection and SDK access
    storage.ts       chunked persistence in Even Hub storage
    glasses.ts       G2 pages, lists, pagination, and events
    paginate.ts      line pagination with firmware metrics
    useVoiceSearch.ts voice search with fallback
    time.ts          dates in pt-BR
  data/meta.ts       categories, colors, and source monograms
store/               icon, screenshots, and store copy
```

## Privacy

No account, no tracking cookies, no analytics. The app downloads public JSON, keeps bookmarks and settings in Even Hub local storage, and searches on the device itself. Read the full policy in [PRIVACY.md](PRIVACY.md).

## Credits

- Original **Além dos Pontos** by [André Badini](https://github.com/andrebadini/farol-noticias)
- [Even Realities — everything-evenhub](https://github.com/even-realities/everything-evenhub) (design skills, SDK, simulator)
- [evenhub-templates](https://github.com/even-realities/evenhub-templates) (pagination and page lifecycle patterns)
- [`@evenrealities/pretext`](https://www.npmjs.com/package/@evenrealities/pretext) (G2 font metrics)
- [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) and [Inter Tight](https://fonts.google.com/specimen/Inter+Tight) via Fontsource (OFL)
- [`@extractus/article-extractor`](https://github.com/extractus/article-extractor), `html-to-text`, `fast-xml-parser`

## License

Code under [MIT](LICENSE). Journalistic content remains the property of the original outlets.
