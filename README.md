# Meety

Browser extension that collects all Google Meet video streams into a freeform popout canvas, with auto-layout and stacked screenshares.

## Development

```sh
npm install
npm run dev          # build, watch, and open Meet in a temporary Firefox profile
npm run dev:chrome   # same, in Chromium
npm run lint         # web-ext lint on the built extension
npm run test-page    # fake Meet call with dummy feeds on http://localhost:8642
```

The test page (`dev/`) plays generated feeds in `<video>` elements, the way Meet does, and loads the built `content.js` directly, so you don't need a Meet call or the installed extension. It can add cameras, a portrait camera, a screenshare and your real webcam (for self-view), and remove feeds to test tiles leaving. The bundle rebuilds on save; reload the page to pick it up.

The extension is built into `dist/extension` and is never committed.

## Release

1. Bump `version` in `package.json`. It's copied into the manifest at build time.
2. `npm run package` creates a zip in `dist/artifacts`, e.g. for the Chrome Web Store.
3. `npm run sign` signs an unlisted `.xpi` on addons.mozilla.org. It reads `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` from `.env`, which is gitignored.

The shipped code is bundled but not minified. If AMO asks for the source, upload this repository.

## Layout

```
src/
├── manifest.json          # version is filled in from package.json
├── icons/
└── content/               # content script, bundled into content.js
    ├── main.js            # entry: mounts the button on the Meet page
    ├── popout-button.js   # the "Pop Out Canvas" button on the Meet page
    ├── meet-streams.js    # reads and classifies Meet's <video> streams
    ├── canvas-window.js   # the popout window: syncs streams to tiles, toolbar, layouts
    ├── tile.js            # one video card
    ├── interactions.js    # drag and resize (interact.js)
    ├── layout.js          # pure layout math: grid, stage + sidebar, rescaling
    ├── canvas.html        # popout window markup and styles
    └── config.js
```

## Why the content script runs in the page's world

The script runs with `"world": "MAIN"`, so it executes in the Meet page's JavaScript context, not the extension's isolated world. The canvas window is opened from a blob URL. When the page creates that URL, the window is same-origin with Meet and can play Meet's own `MediaStream`s. From an isolated content script, Firefox would give the blob URL the extension's origin instead.

This is safe because the script uses no extension APIs and the extension asks for no permissions, so there is nothing privileged for the page to reach. The bundle is an IIFE and adds no globals to the page.
