import { DEFAULT_RATIO, MAX_ZOOM } from './config.js';
import { denormalizeRect, normalizeRect } from './layout.js';

/** One video card on the canvas, mirroring a single Meet stream. */
export class Tile {
    /** Where the tile sits relative to the canvas, used to rescale it on window resize. */
    norm = null;
    addedAt = Date.now();
    /** Where the tile was before it was maximised, or null when it isn't. */
    restoreRect = null;
    #hidden = false;
    /** Zoom into the video: scale, and the frame's offset as a fraction of the tile size (0 or less). */
    #zoom = { scale: 1, x: 0, y: 0 };

    /**
     * @param {Document} doc  the canvas window's document
     * @param {import('./meet-streams.js').MeetStream} stream
     */
    constructor(doc, stream, { accent, onHide }) {
        this.stream = stream;
        this.accent = accent;

        this.video = Object.assign(doc.createElement('video'), {
            autoplay: true,
            playsInline: true,
            muted: true,
            srcObject: stream.mediaStream,
        });
        if (stream.isSelf) this.video.style.transform = 'scaleX(-1)';
        // Cameras crop to fill the tile; screenshares fit, so no slide content is cut off.
        this.video.style.objectFit = stream.isScreenShare ? 'contain' : 'cover';
        this.video.play().catch(() => {});

        const fitButton = button(doc, 'Crop / Fit', () => {
            this.video.style.objectFit = this.video.style.objectFit === 'cover' ? 'contain' : 'cover';
        });
        const hideButton = button(doc, 'Hide', onHide);
        hideButton.title = 'Shortcut: H while pointing at the tile';
        this.resetZoomButton = button(doc, 'Reset zoom', () => this.resetZoom());
        this.resetZoomButton.title = 'Shortcut: 0 while pointing at the tile';
        this.resetZoomButton.hidden = true;

        // Zooming moves this frame; the video inside keeps its own transform for the self-view mirror.
        this.frame = element(doc, 'tile-frame', this.video);

        const actions = element(doc, 'tile-actions', this.resetZoomButton, fitButton, hideButton);
        const header = element(doc, 'tile-header', actions);
        this.label = element(doc, 'label');
        this.label.textContent = stream.name;

        this.el = element(doc, 'tile', this.frame, header, this.label);
        this.el.style.setProperty('--tile-accent', accent);

        const width = stream.isScreenShare ? 760 : 320;
        this.place({ left: 16, top: 16, width, height: Math.round(width / this.ratio) });
    }

    get ratio() {
        return this.stream.ratio || DEFAULT_RATIO;
    }

    get isScreenShare() {
        return this.stream.isScreenShare;
    }

    get hidden() {
        return this.#hidden;
    }

    set hidden(hidden) {
        this.#hidden = hidden;
        this.el.style.display = hidden ? 'none' : 'block';
    }

    get rect() {
        const { style } = this.el;
        return {
            left: parseFloat(style.left) || 0,
            top: parseFloat(style.top) || 0,
            width: parseFloat(style.width) || this.el.offsetWidth,
            height: parseFloat(style.height) || this.el.offsetHeight,
        };
    }

    place({ left, top, width, height }) {
        Object.assign(this.el.style, {
            left: `${left}px`,
            top: `${top}px`,
            width: `${width}px`,
            height: `${height}px`,
        });
    }

    moveBy(dx, dy) {
        const { left, top, width, height } = this.rect;
        this.place({ left: left + dx, top: top + dy, width, height });
    }

    /** Take in a fresh reading of the stream. Returns true when the layout should be redone. */
    update(stream) {
        // The screenshare/self classification is kept from the first reading,
        // so a tile doesn't jump between stage and sidebar.
        const ratioChanged = Math.abs(this.stream.ratio - stream.ratio) > 0.02;
        this.stream = {
            ...this.stream,
            trackId: stream.trackId,
            mediaStream: stream.mediaStream,
            name: stream.name,
            ratio: ratioChanged ? stream.ratio : this.stream.ratio,
        };

        if (this.video.srcObject !== stream.mediaStream) this.video.srcObject = stream.mediaStream;
        this.label.textContent = stream.name;
        return ratioChanged;
    }

    get isZoomed() {
        return this.#zoom.scale > 1;
    }

    /**
     * Zoom by a factor, keeping the point under the cursor in place.
     * @param {number} factor
     * @param {{ x: number, y: number }} at  the cursor as a fraction of the tile size
     */
    zoomBy(factor, at) {
        const { scale, x, y } = this.#zoom;
        const next = Math.min(MAX_ZOOM, Math.max(1, scale * factor));
        // The video point under the cursor, before and after: at = offset + scale * point.
        const pointX = (at.x - x) / scale;
        const pointY = (at.y - y) / scale;
        this.#setZoom(next, at.x - next * pointX, at.y - next * pointY);
    }

    /** Pan a zoomed video by a distance in pixels. */
    panBy(dx, dy) {
        const { width, height } = this.rect;
        const { scale, x, y } = this.#zoom;
        this.#setZoom(scale, x - dx / width, y - dy / height);
    }

    resetZoom() {
        this.#setZoom(1, 0, 0);
    }

    #setZoom(scale, x, y) {
        // Keep the video covering the whole tile.
        const clamp = (value) => Math.min(0, Math.max(1 - scale, value));
        this.#zoom = { scale, x: clamp(x), y: clamp(y) };
        // Translate percentages are of the frame itself, which is the size of the tile.
        this.frame.style.transform = this.isZoomed
            ? `translate(${this.#zoom.x * 100}%, ${this.#zoom.y * 100}%) scale(${scale})`
            : '';
        this.resetZoomButton.hidden = !this.isZoomed;
    }

    rememberPosition(canvas) {
        if (!canvas.width || !canvas.height) return;
        this.norm = normalizeRect(this.rect, canvas);
    }

    rescaleTo(canvas) {
        if (this.norm) this.place(denormalizeRect(this.norm, canvas));
        else this.rememberPosition(canvas);
    }
}

function element(doc, className, ...children) {
    const el = doc.createElement('div');
    el.className = className;
    el.append(...children);
    return el;
}

function button(doc, text, onClick) {
    const el = doc.createElement('button');
    el.className = 'mini-btn';
    el.textContent = text;
    el.addEventListener('click', onClick);
    return el;
}
