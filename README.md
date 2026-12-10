# Meety

Browser extension that collects all Google Meet video streams into a freeform popout canvas, with auto-layout and stacked screenshares.

![The Meety canvas: a screenshare on the stage, with four cameras in the sidebar](docs/screenshot.png)

To install it, see the website: https://bbredewold.github.io/meety/ (it also holds the privacy policy).

## Development

```sh
npm install
npm run dev          # build, watch, and open Meet in a temporary Firefox profile
npm run dev:chrome   # same, in Chromium
npm run lint         # web-ext lint on the built extension
npm run test-page    # fake Meet call with dummy feeds on http://localhost:8642
```

The test page (`dev/`) plays generated feeds in `<video>` elements, the way Meet does, and loads the built `content.js` directly, so you don't need a Meet call or the installed extension. It can add cameras, a portrait camera, a screenshare and your real webcam (for self-view), reconnect the first feed with a new track (the way a dropped connection looks in Meet), and remove feeds to test tiles leaving. The bundle rebuilds on save; reload the page to pick it up.

The extension is built into `dist/extension` and is never committed.

## Release

Work on `main` as usual. When a feature is ready:

1. Test it in both browsers (`npm run dev`, `npm run dev:chrome`) and commit.
2. `npm version patch` (or `minor` for a new feature, `major` for breaking changes). This sets `version` in `package.json`, which is copied into the manifest at build time, and creates a commit and a `vX.Y.Z` tag.
3. `npm run release` does the rest that can be automated:
   - checks that you're on `main`, have no uncommitted changes, are at the new tag, and that no GitHub release exists for it yet;
   - lints the build;
   - signs an unlisted `.xpi` on addons.mozilla.org (`npm run sign`);
   - adds the new version to `docs/updates.json` and commits that;
   - pushes `main` with the tag;
   - packages the zip for the Chrome Web Store (`npm run package`);
   - creates a **draft** GitHub release with the `.xpi` attached and notes drafted from the commit subjects since the previous tag.

   It stops at the first failing step. Fix the cause and run it again: a version that is already signed isn't signed again.
4. Upload the zip from `dist/artifacts` in the Chrome Web Store developer dashboard. Every version is reviewed again.
5. Rewrite the draft release notes for users (`gh release view vX.Y.Z --web`) and publish the release soon. `updates.json` already offers the version to Firefox, but its download link only works once the release is published. The Firefox button on the site links to the latest published release.
6. Optional: describe new features on the site, `docs/index.html`, which GitHub Pages serves from `main`.

Signing reads `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` from `.env`, which is gitignored. The GitHub release needs the GitHub CLI, logged in with `gh auth login`. AMO signs each version number only once, so lint and test before `npm version`.

When a change adds permissions or touches data in a new way, also update the privacy policy on the site and the permission justifications in both stores.

Firefox updates installed copies by itself: the manifest's `update_url` points to `docs/updates.json` on the website, which lists each version with its download link on the GitHub release and the file's SHA-256. `update_url` is only allowed because the add-on is unlisted; a listed add-on would have to drop it. That's also why `web-ext lint` runs with `selfHosted`. Chrome updates through the Web Store.

The shipped code is bundled but not minified. If AMO asks for the source, upload this repository.

## Layout

```
src/
├── manifest.json          # version is filled in from package.json
├── icons/
└── content/               # content script, bundled into content.js
    ├── main.js            # entry: mounts the button on the Meet page
    ├── popout-button.js   # the "Pop Out Canvas" button on the Meet page
    ├── popout-button.css
    ├── meet-streams.js    # reads and classifies Meet's <video> streams
    ├── canvas-window.js   # the popout window: syncs streams to tiles, toolbar, layouts
    ├── tile.js            # one video card
    ├── interactions.js    # drag and resize (interact.js)
    ├── layout.js          # pure layout math: grid, stage + sidebar, rescaling
    ├── theme.js           # light/dark theme, remembered in Meet's localStorage
    ├── canvas.html        # popout window markup and styles
    └── config.js
dev/                       # the test page (npm run test-page)
scripts/release.mjs        # npm run release
docs/                      # the website, served by GitHub Pages, and updates.json for Firefox
build.mjs                  # esbuild build into dist/extension
web-ext-config.mjs         # web-ext settings: source dir, artifacts dir, unlisted signing
```

## Why the content script runs in the page's world

The script runs with `"world": "MAIN"`, so it executes in the Meet page's JavaScript context, not the extension's isolated world. The canvas window is opened from a blob URL. When the page creates that URL, the window is same-origin with Meet and can play Meet's own `MediaStream`s. From an isolated content script, Firefox would give the blob URL the extension's origin instead.

This is safe because the script uses no extension APIs and the extension asks for no permissions, so there is nothing privileged for the page to reach. The bundle is an IIFE and adds no globals to the page.
