import canvasHtml from './canvas.html';
import {
    CAMERA_ACCENTS,
    GRID_PADDING,
    POLL_INTERVAL_MS,
    SCREEN_ACCENT,
    SCREEN_PEEK_OFFSET,
    TOOLBAR_REVEAL_DISTANCE,
} from './config.js';
import { bindTileInteractions } from './interactions.js';
import { denormalizeRect, gridLayout, stageLayout } from './layout.js';
import { findMeetStreams } from './meet-streams.js';
import { loadTheme, saveTheme, withTheme } from './theme.js';
import { Tile } from './tile.js';

const WINDOW_NAME = 'MeetyCanvas';
const WINDOW_FEATURES = 'width=1280,height=800,menubar=no,toolbar=no,location=no,status=no';

/**
 * The popout window with the freeform canvas. One instance per opened window.
 *
 * The window is loaded from a blob URL created on the Meet page, which makes it
 * same-origin with Meet. That lets us reuse Meet's MediaStreams directly and
 * build the canvas DOM from here.
 */
export class CanvasWindow {
    /** @type {Map<string, Tile>} stream key → tile */
    tiles = new Map();
    /** @type {WeakMap<Element, Tile>} */
    tilesByElement = new WeakMap();
    /** Stream keys of hidden tiles. Kept when someone leaves, so they come back hidden. */
    hiddenKeys = new Set();
    /** @type {Map<string, { norm: object | null, accent: string }>} where tiles were when their stream went away */
    departed = new Map();
    /** Counts every camera tile ever added, so each new person gets the next accent colour. */
    cameraCount = 0;
    autoLayout = true;
    /** @type {Tile | null} the tile that fills the canvas after a double-click */
    maximized = null;
    topZIndex = 10;
    closed = false;

    /** Opens the window, or returns null when the browser blocked the popup. */
    static open() {
        const theme = loadTheme();
        const url = URL.createObjectURL(new Blob([withTheme(canvasHtml, theme)], { type: 'text/html' }));
        const win = window.open(url, WINDOW_NAME, WINDOW_FEATURES);
        if (!win) {
            URL.revokeObjectURL(url);
            alert('Popup blocked! Allow popups for meet.google.com to open the canvas.');
            return null;
        }
        return new CanvasWindow(win, url, theme);
    }

    constructor(win, url, theme) {
        this.win = win;
        this.theme = theme;
        win.addEventListener('load', () => {
            URL.revokeObjectURL(url);
            this.#init();
        });
        win.addEventListener('beforeunload', () => this.#dispose());
    }

    get isOpen() {
        return !this.closed && !this.win.closed;
    }

    focus() {
        this.win.focus();
    }

    #init() {
        const doc = this.win.document;
        this.canvas = doc.getElementById('canvas');
        this.status = doc.getElementById('status');
        this.restoreButton = doc.getElementById('restore-btn');
        this.autoLayoutButton = doc.getElementById('auto-layout-btn');
        this.themeButton = doc.getElementById('theme-btn');
        this.fullscreenButton = doc.getElementById('fullscreen-btn');
        this.helpButton = doc.getElementById('help-btn');
        this.help = doc.getElementById('help');
        this.#setTheme(this.theme);

        this.helpButton.addEventListener('click', () => this.#setHelpOpen(this.help.hidden));
        this.help.querySelector('.close').addEventListener('click', () => this.#setHelpOpen(false));

        // Clicking any tile, also an older screenshare peeking out, brings it to the front.
        doc.addEventListener('mousedown', (event) => {
            // A click anywhere outside the help closes it.
            if (!this.help.hidden && !event.target.closest('#help, #help-btn')) this.#setHelpOpen(false);
            const tile = this.tilesByElement.get(event.target.closest('.tile'));
            if (tile) this.#bringToFront(tile);
        });

        bindTileInteractions(doc, (el) => this.tilesByElement.get(el), {
            onStart: (tile) => {
                this.#bringToFront(tile);
                this.#setAutoLayout(false); // arranging by hand pauses Auto-Layout
                // A maximised tile that you move or resize stays as you leave it.
                if (tile === this.maximized) this.#forgetMaximized();
            },
            onEnd: (tile) => tile.rememberPosition(this.#canvasSize),
        });

        // Double-click a tile to fill the canvas with it, and again to put it back.
        doc.addEventListener('dblclick', (event) => {
            if (event.target.closest('button')) return;
            const tile = this.tilesByElement.get(event.target.closest('.tile'));
            if (tile) this.#toggleMaximized(tile);
        });

        // Pinch, or Ctrl/Cmd + scroll, zooms into a video; scrolling pans it while zoomed.
        doc.addEventListener(
            'wheel',
            (event) => {
                const tile = this.tilesByElement.get(event.target.closest('.tile'));
                if (!tile) return;
                // Firefox reports mouse wheel steps in lines, not pixels.
                const unit = event.deltaMode === 1 ? 16 : 1;
                if (event.ctrlKey || event.metaKey) {
                    const box = tile.el.getBoundingClientRect();
                    const delta = Math.max(-50, Math.min(50, event.deltaY * unit));
                    tile.zoomBy(Math.exp(-delta * 0.01), {
                        x: (event.clientX - box.left) / box.width,
                        y: (event.clientY - box.top) / box.height,
                    });
                } else if (tile.isZoomed) {
                    tile.panBy(event.deltaX * unit, event.deltaY * unit);
                } else {
                    return;
                }
                event.preventDefault(); // no page zoom or scroll
            },
            { passive: false },
        );

        doc.addEventListener('keydown', (event) => this.#onKey(event));

        this.win.addEventListener('resize', () => {
            if (this.autoLayout) this.#applyAutoLayout();
            else this.#rescaleTiles();
            this.#fitMaximized();
        });

        this.restoreButton.addEventListener('click', () => {
            this.hiddenKeys.clear();
            this.sync();
        });
        this.autoLayoutButton.addEventListener('click', () => this.#toggleAutoLayout());
        doc.getElementById('auto-grid-btn').addEventListener('click', () => this.#arrange('grid'));
        doc.getElementById('stage-layout-btn').addEventListener('click', () => this.#arrange('stage'));
        this.themeButton.addEventListener('click', () => {
            this.#setTheme(this.theme === 'dark' ? 'light' : 'dark');
            saveTheme(this.theme);
        });
        this.fullscreenButton.hidden = !doc.fullscreenEnabled;
        this.fullscreenButton.addEventListener('click', () => this.#toggleFullscreen());
        // Also fires when the user leaves fullscreen with Esc.
        doc.addEventListener('fullscreenchange', () => {
            const active = Boolean(doc.fullscreenElement);
            this.fullscreenButton.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
            this.fullscreenButton.classList.toggle('is-active', active);
            doc.documentElement.classList.toggle('is-fullscreen', active);
        });

        // In fullscreen the toolbar hides until the mouse comes near the bottom edge.
        const toolbar = doc.getElementById('toolbar');
        doc.addEventListener('mousemove', (event) => {
            toolbar.classList.toggle('is-revealed', event.clientY > this.win.innerHeight - TOOLBAR_REVEAL_DISTANCE);
        });
        doc.documentElement.addEventListener('mouseleave', () => toolbar.classList.remove('is-revealed'));

        this.timer = setInterval(() => this.sync(), POLL_INTERVAL_MS);
        this.sync();
    }

    #dispose() {
        clearInterval(this.timer);
        this.tiles.clear();
        this.hiddenKeys.clear();
        this.departed.clear();
        this.closed = true;
    }

    /** Match the tiles to the streams currently live in Meet. */
    sync() {
        if (!this.isOpen) {
            this.#dispose();
            return;
        }

        let layoutChanged = false;
        const liveKeys = new Set();
        const seenTrackIds = new Set();

        for (const stream of findMeetStreams()) {
            // Meet can show one track in two places; that's still one tile.
            if (seenTrackIds.has(stream.trackId)) continue;
            seenTrackIds.add(stream.trackId);
            // Two different streams with the same key (rare): the second gets its own tile.
            if (liveKeys.has(stream.key)) stream.key = `${stream.key}#${stream.trackId}`;
            liveKeys.add(stream.key);

            let tile = this.tiles.get(stream.key);
            if (!tile) {
                tile = this.#addTile(stream);
                layoutChanged = true;
            }
            if (tile.update(stream)) layoutChanged = true;

            const hidden = this.hiddenKeys.has(stream.key);
            if (hidden && tile === this.maximized) this.#toggleMaximized(tile);
            if (tile.hidden !== hidden) {
                tile.hidden = hidden;
                layoutChanged = true;
            }
        }

        for (const [key, tile] of this.tiles) {
            if (liveKeys.has(key)) continue;
            if (tile === this.maximized) this.#toggleMaximized(tile);
            this.departed.set(key, { norm: tile.norm, accent: tile.accent });
            tile.el.remove();
            this.tiles.delete(key);
            layoutChanged = true;
        }

        if (layoutChanged && this.autoLayout) this.#applyAutoLayout();
        this.#renderToolbar();
    }

    #addTile(stream) {
        const returning = this.departed.get(stream.key);
        this.departed.delete(stream.key);

        const accent =
            returning?.accent ??
            (stream.isScreenShare ? SCREEN_ACCENT : CAMERA_ACCENTS[this.cameraCount++ % CAMERA_ACCENTS.length]);
        const tile = new Tile(this.win.document, stream, {
            accent,
            onHide: () => this.#hide(tile),
        });

        this.canvas.append(tile.el);
        this.#bringToFront(tile);
        // Someone who reconnects goes back to where they were.
        if (returning?.norm) tile.place(denormalizeRect(returning.norm, this.#canvasSize));
        tile.rememberPosition(this.#canvasSize);
        this.tiles.set(stream.key, tile);
        this.tilesByElement.set(tile.el, tile);
        return tile;
    }

    #onKey(event) {
        if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
        if (event.key === '?') {
            event.preventDefault();
            this.#setHelpOpen(this.help.hidden);
            return;
        }
        if (!this.help.hidden && event.key === 'Escape') {
            event.preventDefault();
            this.#setHelpOpen(false);
            return;
        }
        const hovered = this.tilesByElement.get(this.win.document.querySelector('.tile:hover'));
        const actions = {
            a: () => this.#toggleAutoLayout(),
            g: () => this.#arrange('grid'),
            s: () => this.#arrange('stage'),
            f: () => this.#toggleFullscreen(),
            h: () => hovered && this.#hide(hovered),
            m: () => hovered && this.#toggleMaximized(hovered),
            0: () => hovered?.resetZoom(),
            Escape: () => this.maximized && this.#toggleMaximized(this.maximized),
        };
        const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
        if (!action) return;
        event.preventDefault();
        action();
    }

    #setHelpOpen(open) {
        this.help.hidden = !open;
        this.helpButton.setAttribute('aria-expanded', String(open));
        this.helpButton.classList.toggle('is-active', open);
        this.win.document.documentElement.classList.toggle('help-open', open);
    }

    #hide(tile) {
        this.hiddenKeys.add(tile.stream.key);
        this.sync();
    }

    #toggleAutoLayout() {
        this.#setAutoLayout(!this.autoLayout);
        if (this.autoLayout) this.#applyAutoLayout();
    }

    /** @param {'grid' | 'stage'} layout */
    #arrange(layout) {
        this.#setAutoLayout(false);
        if (layout === 'grid') this.#applyGrid();
        else this.#applyStage();
    }

    #toggleFullscreen() {
        const doc = this.win.document;
        if (!doc.fullscreenEnabled) return;
        if (doc.fullscreenElement) doc.exitFullscreen();
        else doc.documentElement.requestFullscreen().catch(() => {});
    }

    #toggleMaximized(tile) {
        if (this.maximized === tile) {
            tile.place(tile.restoreRect);
            this.#forgetMaximized();
            tile.rememberPosition(this.#canvasSize);
            return;
        }
        if (this.maximized) this.#toggleMaximized(this.maximized);
        tile.restoreRect = tile.rect;
        this.maximized = tile;
        this.#bringToFront(tile);
        this.#fitMaximized();
    }

    #forgetMaximized() {
        if (this.maximized) this.maximized.restoreRect = null;
        this.maximized = null;
    }

    #fitMaximized() {
        const { width, height } = this.#canvasSize;
        this.maximized?.place({
            left: GRID_PADDING,
            top: GRID_PADDING,
            width: width - 2 * GRID_PADDING,
            height: height - 2 * GRID_PADDING,
        });
    }

    #renderToolbar() {
        const hiddenCount = this.#tilesList.filter((tile) => tile.hidden).length;
        this.restoreButton.hidden = hiddenCount === 0;
        this.restoreButton.textContent = `Show hidden (${hiddenCount})`;

        const visibleCount = this.#visibleTiles.length;
        this.status.textContent = `${visibleCount} stream${visibleCount === 1 ? '' : 's'}`;
    }

    #setAutoLayout(enabled) {
        this.autoLayout = enabled;
        this.autoLayoutButton.textContent = `Auto-Layout: ${enabled ? 'ON' : 'OFF'}`;
        this.autoLayoutButton.classList.toggle('is-active', enabled);
    }

    #setTheme(theme) {
        this.theme = theme;
        this.win.document.documentElement.dataset.theme = theme;
        this.themeButton.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
    }

    #bringToFront(tile) {
        tile.el.style.zIndex = ++this.topZIndex;
    }

    get #canvasSize() {
        return { width: this.canvas.clientWidth, height: this.canvas.clientHeight };
    }

    get #tilesList() {
        return [...this.tiles.values()];
    }

    get #visibleTiles() {
        return this.#tilesList.filter((tile) => !tile.hidden);
    }

    /** Stage layout while someone is sharing a screen, grid otherwise. */
    #applyAutoLayout() {
        if (this.#visibleTiles.some((tile) => tile.isScreenShare)) this.#applyStage();
        else this.#applyGrid();
    }

    #applyGrid() {
        const tiles = this.#visibleTiles;
        if (!tiles.length) return;

        const rects = gridLayout(tiles.map((tile) => tile.ratio), this.#canvasSize, GRID_PADDING);
        this.#placeTiles(tiles, rects);
    }

    /** Screenshares (oldest at the back) on stage, cameras in the sidebar. */
    #applyStage() {
        const tiles = this.#visibleTiles;
        if (!tiles.length) return;

        const screenShares = tiles.filter((tile) => tile.isScreenShare).sort((a, b) => a.addedAt - b.addedAt);
        const stage = screenShares.length ? screenShares : [tiles[0]];
        const sidebar = tiles.filter((tile) => !stage.includes(tile));

        const rects = stageLayout(
            stage.map((tile) => tile.ratio),
            sidebar.map((tile) => tile.ratio),
            this.#canvasSize,
            GRID_PADDING,
            SCREEN_PEEK_OFFSET,
        );
        // Raise in order, so the newest screenshare ends up on top.
        this.#placeTiles([...stage, ...sidebar], rects, { bringToFront: true });
    }

    #placeTiles(tiles, rects, { bringToFront = false } = {}) {
        const size = this.#canvasSize;
        tiles.forEach((tile, i) => {
            if (tile === this.maximized) {
                // It keeps filling the canvas, and goes to this spot when it's put back.
                tile.restoreRect = rects[i];
                return;
            }
            tile.place(rects[i]);
            if (bringToFront) this.#bringToFront(tile);
            tile.rememberPosition(size);
        });
        if (this.maximized) this.#bringToFront(this.maximized);
    }

    #rescaleTiles() {
        const size = this.#canvasSize;
        if (!size.width || !size.height) return;
        for (const tile of this.tiles.values()) {
            if (tile !== this.maximized) tile.rescaleTo(size);
        }
    }
}
