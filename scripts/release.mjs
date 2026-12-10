// Releases the version that `npm version` just set:
//   lint → sign for Firefox → add it to updates.json → push with tags
//   → package for Chrome → draft GitHub release
//
// Usage: npm version patch|minor|major && npm run release
//
// It stops at the first failing step. Run it again after fixing the cause:
// steps that are already done (a signed .xpi, a pushed tag) are skipped.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const ARTIFACTS_DIR = 'dist/artifacts';
const SITE_URL = 'https://bbredewold.github.io/meety/';
const REPO_URL = 'https://github.com/bbredewold/meety';
/** Firefox checks this file for new versions, see browser_specific_settings.gecko.update_url. */
const UPDATES_FILE = 'docs/updates.json';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const tag = `v${version}`;

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const read = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const succeeds = (cmd, args) => {
    try {
        read(cmd, args);
        return true;
    } catch {
        return false;
    }
};

function fail(message) {
    console.error(`\n✖ ${message}`);
    process.exit(1);
}

function step(title) {
    console.log(`\n▸ ${title}`);
}

/** The newest file in dist/artifacts for this version with the given extension, if any. */
function findArtifact(extension) {
    let files;
    try {
        files = readdirSync(ARTIFACTS_DIR);
    } catch {
        return null;
    }
    return (
        files
            .filter((name) => name.endsWith(`-${version}.${extension}`))
            .map((name) => `${ARTIFACTS_DIR}/${name}`)
            .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null
    );
}

/** Commit subjects since the previous tag, without the version bump commits. */
function changesSincePreviousTag() {
    const previous = succeeds('git', ['describe', '--tags', '--abbrev=0', `${tag}^`])
        ? read('git', ['describe', '--tags', '--abbrev=0', `${tag}^`])
        : null;
    const range = previous ? `${previous}..${tag}` : tag;
    return read('git', ['log', '--format=%s', '--no-merges', range])
        .split('\n')
        .filter((subject) => subject && !/^v?\d+\.\d+\.\d+$/.test(subject));
}

/** Lists the signed .xpi in updates.json and commits that, so installed copies update. */
function addToUpdatesFile(xpi) {
    const updates = JSON.parse(readFileSync(UPDATES_FILE, 'utf8'));
    const { id } = JSON.parse(readFileSync('src/manifest.json', 'utf8')).browser_specific_settings.gecko;
    const entries = updates.addons[id].updates;

    if (entries.some((entry) => entry.version === version)) {
        step(`Adding ${version} to ${UPDATES_FILE}: skipped, already listed`);
        return;
    }
    step(`Adding ${version} to ${UPDATES_FILE}`);
    const xpiName = xpi.split('/').at(-1);
    entries.push({
        version,
        update_link: `${REPO_URL}/releases/download/${tag}/${xpiName}`,
        update_hash: `sha256:${createHash('sha256').update(readFileSync(xpi)).digest('hex')}`,
    });
    writeFileSync(UPDATES_FILE, `${JSON.stringify(updates, null, 2)}\n`);
    run('git', ['commit', '--quiet', '-m', `Offer ${version} to Firefox through updates.json`, '--', UPDATES_FILE]);
}

function releaseNotes(xpiName) {
    const changes = changesSincePreviousTag();
    return `## What's new

${changes.length ? changes.map((subject) => `- ${subject}`).join('\n') : '- …'}

## Install

**Firefox:** download \`${xpiName}\` below, then open it in Firefox or drag it into a Firefox window and confirm. The file is signed by Mozilla, so it installs in regular Firefox (version 140 or later).

Firefox installs new versions by itself from then on, as does Chrome.

**Chrome:** install it from the Chrome Web Store.

Then join a call on meet.google.com and click **Pop Out Canvas** at the top of the page. If nothing opens, allow popups for meet.google.com.

Meety makes no network requests and collects no data. See the [privacy policy](${SITE_URL}#privacy).
`;
}

// Checks first, so nothing is published from the wrong state.
step(`Checking that ${tag} is ready to release`);
if (read('git', ['branch', '--show-current']) !== 'main') fail('Not on main.');
if (read('git', ['status', '--porcelain', '--untracked-files=no'])) fail('There are uncommitted changes.');
if (!succeeds('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`])) {
    fail(`Tag ${tag} does not exist. Run npm version patch|minor|major first.`);
}
// A re-run may find the updates.json commit from the first run on top of the tag, nothing else.
const changedSinceTag = read('git', ['diff', '--name-only', tag, 'HEAD']).split('\n').filter(Boolean);
if (changedSinceTag.some((file) => file !== UPDATES_FILE)) {
    fail(`HEAD has changes since ${tag}. Releases are made from the commit that npm version created.`);
}
if (succeeds('gh', ['release', 'view', tag])) fail(`GitHub release ${tag} already exists.`);

step('Linting');
run('npm', ['run', 'lint']);

// AMO signs a version only once, so a re-run reuses the .xpi from the first run.
let xpi = findArtifact('xpi');
if (xpi) {
    step(`Signing for Firefox: skipped, ${xpi} already exists`);
} else {
    step('Signing for Firefox (this waits for addons.mozilla.org)');
    run('npm', ['run', 'sign']);
    xpi = findArtifact('xpi');
    if (!xpi) fail(`npm run sign finished, but no .xpi for ${version} is in ${ARTIFACTS_DIR}.`);
}

addToUpdatesFile(xpi);

step('Pushing main and the tag');
run('git', ['push', '--follow-tags', 'origin', 'main']);

step('Packaging for Chrome');
run('npm', ['run', 'package']);
const zip = findArtifact('zip');
if (!zip) fail(`npm run package finished, but no .zip for ${version} is in ${ARTIFACTS_DIR}.`);

step('Creating a draft GitHub release');
const xpiName = xpi.split('/').at(-1);
run('gh', ['release', 'create', tag, xpi, '--draft', '--title', `Meety ${version}`, '--notes', releaseNotes(xpiName)]);

console.log(`
✔ ${tag} is signed, pushed and has a draft release.

Still to do by hand:
  1. Upload ${zip} in the Chrome Web Store developer dashboard.
  2. Edit the draft release notes into user-facing text, then publish them soon:
     gh release view ${tag} --web
     updates.json already offers ${version} to Firefox, but the download only
     works once the release is published.
  3. Optional: describe new features on the site (docs/index.html).
`);
