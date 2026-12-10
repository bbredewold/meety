import { DEFAULT_RATIO } from './config.js';
import { denormalizeRect, normalizeRect } from './layout.js';

/** One video card on the canvas, mirroring a single Meet stream. */
export class Tile {
    /** Where the tile sits relative to the canvas, used to rescale it on window resize. */
    norm = null;
    addedAt = Date.now();
    #hidden = false;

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

        const actions = element(doc, 'tile-actions', fitButton, hideButton);
        const header = element(doc, 'tile-header', actions);
        this.label = element(doc, 'label');
        this.label.textContent = stream.name;

        this.el = element(doc, 'tile', this.video, header, this.label);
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
