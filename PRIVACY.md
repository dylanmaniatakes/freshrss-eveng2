# Privacy Policy — freshrss-eveng2

**Last updated:** December 24, 2026 · version 1.3.0

freshrss-eveng2 is a news reader for the phone and the **Even Realities G2** glasses. This policy explains what data the app uses.

## Summary

- **No account.** The app does not ask for an email, phone number, or account with us.
- **No tracking.** No analytics, pixels, advertising, or usage profiles.
- **Your FreshRSS settings stay on your device**, in Even Hub local storage.
- The app talks to the FreshRSS server **you configure**, and to `https://g2rss.tngg.cc` for the Dashboard widget and full-article extraction.

## What the app sends and where

When you configure **Settings → FreshRSS**, the app stores your FreshRSS instance URL, username, and API password/token on your device. It sends those credentials only to your FreshRSS instance to read your subscriptions, labels, and reading-list items through the Google Reader API.

The app also makes requests to `https://g2rss.tngg.cc`:

- `GET /widget?...` — the Dashboard widget sends your FreshRSS URL, username, and token to the widget server so it can fetch your headlines. The server does not store them.
- `GET /article?url=...` — when you open an article, the article extractor fetches the public page and returns readable text. Only the article URL is sent.
- `GET /data/...` — optional static fallback data served by the same host.

If you run your own widget server, those requests go to your host instead. No information about you (identifier, location, history, audio) is sent to us.

When you tap **Original** or an outlet link, the app opens the publisher's site. That site's privacy policy and cookies apply; freshrss-eveng2 does not control it.

## What is stored on your device

In Even Hub local storage (or browser `localStorage` in development mode):

- FreshRSS URL, username, and API password/token — also exposed as widget config so the widget can use them;
- bookmarks, settings (theme, refresh interval, text size, active sources, tips), and cached article text;
- the last article/page shown on the glasses, to resume reading.

This data stays on the device except for the requests described above. Removing the app may delete this storage. There is no cloud backup.

## Voice search

The microphone button uses the WebView's speech recognition API **when available**. In that case audio is processed by the system/browser service under that platform's policy; freshrss-eveng2 does not record or send audio to its own servers. When the API is unavailable, the app does not open the microphone and guides you to phone keyboard dictation. Search runs locally on text already loaded on the device.

## Third-party content

News headlines, summaries, and articles belong to the outlets that published them. The app organizes feeds you configured, credits the source, and links to the original. Correction or removal requests can be filed at <https://github.com/dylanmaniatakes/freshrss-eveng2/issues>.

## Children

The app is not directed at children. Its content is supplied by the FreshRSS feeds you configure.

## Changes

Changes to this policy will be published on this page and in the project repository. The date at the top indicates the last revision.

## Contact

- Issues: <https://github.com/dylanmaniatakes/freshrss-eveng2/issues>
- Repository: <https://github.com/dylanmaniatakes/freshrss-eveng2>
- Public policy page: <https://dylanmaniatakes.github.io/freshrss-eveng2/privacy.html>
- Email: <contact@technogizguy.com>
