// Builds the extension into dist/extension.
//   node build.mjs          one-off build
//   node build.mjs --watch  rebuild on change (web-ext run reloads the extension)

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import * as esbuild from 'esbuild';

const OUT_DIR = 'dist/extension';
const watch = process.argv.includes('--watch');

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

// package.json is the single source of truth for the version.
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const manifest = JSON.parse(await readFile('src/manifest.json', 'utf8'));
await writeFile(`${OUT_DIR}/manifest.json`, `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
await cp('src/icons', `${OUT_DIR}/icons`, { recursive: true });

const context = await esbuild.context({
    entryPoints: { content: 'src/content/main.js' },
    outdir: OUT_DIR,
    bundle: true,
    // An IIFE keeps everything out of the Meet page's global scope.
    format: 'iife',
    target: ['firefox140', 'chrome111'],
    loader: { '.html': 'text', '.css': 'text' },
    // Unminified, so store reviewers can read the shipped code.
    minify: false,
    legalComments: 'inline',
    logLevel: 'info',
});

if (watch) {
    await context.watch();
} else {
    await context.rebuild();
    await context.dispose();
}
