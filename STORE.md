# Publishing freshrss-eveng2 to Even Hub

Everything needed for the **Store listing checklist** in the Even Hub portal. Project name: **freshrss-eveng2**; on-device/display name and `app.json` name: **FreshRSS** (must match what the glasses show).

## 0. Before publishing: make it appear in the glasses menu

Uploaded builds stay **Private** and can only be opened from the phone app's developer/dev screen. The glasses menu lists **Beta** and published apps.

- In the portal: **Builds** tab → click the `Private` tag on `1.3.0` → **Beta** → **Promote to Beta**.
- CLI: `npx evenhub promote 1.3.0 --to beta`
- Then make sure your account is **Active** in **Testing group**.
- The app should now appear in the Even Realities App's plugin menu selector (and in the glasses display menu after cloud sync).

## 1. Personal Information

- **Developer / publisher:** Dylan Maniatakes
- **Contact email:** dylan@tngg.cc  ← confirm this is the address you want public on the listing
- **Website / support:** https://github.com/dylanmaniatakes/freshrss-eveng2
- **Does the app collect personal information?** **No.** No account, analytics, ads, or tracking. FreshRSS URL/username/API token and bookmarks/settings stay in Even Hub local storage on the device. The token is sent only to the FreshRSS server you configure, and (when the widget is used) to the widget host to fetch your headlines.

## 2. App icon

Already complete. Files: `store/icon-24.png` (portal/CLI), `store/icon-1024.png` (large), `store/icon-512.png`.

## 3. Cover and screenshots

- **Cover:** `store/cover.png` (1600×900) — fresh cover using the current app and G2 preview.
- **Screenshot order:**
  1. `store/screenshots/home-light.png` — phone home with live FreshRSS stories
  2. `store/screenshots/glasses-home.png` — G2 display preview (576×288)
  3. `store/screenshots/reader.png` — full article reader
  4. `store/screenshots/settings-glasses.png` — settings and glasses preview
  5. `store/screenshots/sources.png` — FreshRSS feeds / source filters
  6. `store/screenshots/saved.png` — saved articles
  7. `store/screenshots/search.png` — search
- Old `glasses-article.png` is a solid green placeholder and should not be uploaded.

## 4. App description

Use `store/description-en.txt` (within 2,000 characters).

- **Name / display name:** `FreshRSS` (matches `app.json` and the on-glasses name)
- **Tagline:** `Your FreshRSS feeds on Even G2.` (≤ 50 chars)
- **Category:** Entertainment (Even Hub has no News category)
- **Language:** English (Portuguese selectable inside the app)

## 5. Accounts and paid features

- **Accounts required?** No.
- **In-app purchases / paid features?** No.
- **Server required?** Yes, the user supplies their own FreshRSS instance. The widget/article backend is self-hosted; this build uses `https://g2rss.tngg.cc`.
- **API key required?** No third-party API key; the user enters their own FreshRSS credentials.

## 6. Permissions

Only **`network`**.

Reason: fetches the FreshRSS instance entered by the user (`https://rss.tngg.cc` for the author's build) and the app's own widget/article host `https://g2rss.tngg.cc`; also allows the optional snapshot host. No location, microphone, camera, photo album, contacts, or health permissions. Voice search uses the WebView speech API only when the system offers it; otherwise it uses keyboard dictation.

## 7. Privacy and terms

- **Privacy policy URL:** https://g2rss.tngg.cc/privacy.html
- Source: `PRIVACY.md`
- **Terms:** no separate terms; content belongs to the original publishers and the app links to them. Support/issues: https://github.com/dylanmaniatakes/freshrss-eveng2/issues
- Policy covers the `network` permission and the backend domain `g2rss.tngg.cc`.

## 8. Build and submit

- Package: `freshrss-1.3.0.ehpk` (package ID `com.talia.freshrss`, version `1.3.0`, min app `2.2.10`, SDK `0.0.16`).
- Upload/promote with `npx evenhub upload` / `npx evenhub promote 1.3.0 --to beta`, then submit for review from the portal **Builds** tab.
- New submissions need a non-empty changelog. Use these release notes:

```
1.3.0 — FreshRSS connection

• Connect Settings directly to your FreshRSS instance; feeds, categories, and articles come from FreshRSS.
• Full article text extraction for opened stories.
• English-default interface with Portuguese still available.
• Per-user Dashboard widget config; widget article host is configurable for self-hosting.
```

## 9. Reviewer notes

- This is a fork of **Farol / Além dos Pontos** by André Badini; original design, HUD, aggregator, and editorial concept credited to him. Not affiliated with the upstream FreshRSS server project.
- The app has no account and no bundled news feed. Without FreshRSS settings it shows a setup prompt.
- Widget: Even App 2.5.0+; card and expanded views; reads FreshRSS settings from Even Hub local storage via widget config; fetches `https://g2rss.tngg.cc/widget`.
- Full text: `https://g2rss.tngg.cc/article?url=...` extracts public article text; paywalled or blocked pages fall back to the Feed summary labelled as such.
