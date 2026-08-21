# Netflix AI 雙字幕

Chrome Manifest V3 extension that captures the complete Japanese Netflix subtitle track, sends the full timed transcript plus show metadata to Gemini for continuity, caches the episode translation, and renders Traditional Chinese as the main subtitle with Japanese underneath.

## Build and load

1. Put `GEMINI_API_KEY=...` in `.env`.
2. Run `npm run check`.
3. Open `chrome://extensions`, enable Developer mode, choose “Load unpacked”, and select `dist/`.
4. Open a Netflix title, select Japanese subtitles, and start playback. The extension captures the complete subtitle response and translates the episode automatically.

The popup defaults to `ja → zh-TW`, dual subtitles, and `gemini-3.7-flash`. You can switch to `gemini-3.1-pro-preview`, resize subtitles, retry the current episode, or store a browser-specific key from the options page.

## How consistency works

Each Gemini request contains every cue id, timestamp, and Japanese line in the episode together with the visible Netflix title, episode label, synopsis, and URL. Output is translated in bounded 64-cue batches to stay within Gemini structured-output limits while every batch retains complete-episode context. Gemini returns strict one-to-one JSON arrays; cue ids keep rendering synchronized with the original track. Successful complete translations are cached locally for the eight most recent episode/model combinations, and incomplete legacy cache entries are discarded automatically.

## Privacy and key handling

The build copies the `.env` key into the local unpacked extension’s generated `dist/config.js`. This is suitable for personal local use, but a packaged/public extension must move Gemini calls behind a server because extension code and local storage are inspectable. `.env`, `dist/`, and generated config are gitignored.

## Limitations

Netflix can change its player internals and subtitle transport. The extension intercepts Fetch and XHR timed-text payloads at `document_start`, parses WebVTT, TTML/DFXP (including tick timing), and Netflix-like JSON. A DOM cue collector provides a manual retry fallback when a full track cannot be intercepted, but only intercepted timed text proves full-episode context.
