// Pure layout math. Every function takes sizes and returns rects
// ({ left, top, width, height }) without touching the DOM.

import { MIN_RESCALED_WIDTH } from './config.js';

/** Largest size with the given aspect ratio that fits inside maxWidth × maxHeight. */
export function fitRatio(ratio, maxWidth, maxHeight) {
    let width = maxWidth;
    let height = width / ratio;
    if (height > maxHeight) {
        height = maxHeight;
        width = height * ratio;
    }
    return { width, height };
}

/** Square-ish grid, each tile centered in its cell. */
export function gridLayout(ratios, canvas, padding) {
    const cols = Math.ceil(Math.sqrt(ratios.length));
    const rows = Math.ceil(ratios.length / cols);
    const cellWidth = Math.floor((canvas.width - padding * (cols + 1)) / cols);
    const cellHeight = Math.floor((canvas.height - padding * (rows + 1)) / rows);

    return ratios.map((ratio, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const { width, height } = fitRatio(ratio, cellWidth, cellHeight);
        return {
            left: padding + col * (cellWidth + padding) + (cellWidth - width) / 2,
            top: padding + row * (cellHeight + padding) + (cellHeight - height) / 2,
            width,
            height,
        };
    });
}

/**
 * Large stage on the left with a column of tiles on the right.
 * Stage tiles are stacked oldest-first, each shifted by `peekOffset`, so
 * older ones peek out behind the newest. Returns stage rects, then sidebar rects.
 */
export function stageLayout(stageRatios, sidebarRatios, canvas, padding, peekOffset) {
    const hasSidebar = sidebarRatios.length > 0;
    const sidebarWidth = hasSidebar ? Math.min(300, Math.floor(canvas.width * 0.25)) : 0;
    const stageAreaWidth = canvas.width - sidebarWidth - padding * (hasSidebar ? 3 : 2);
    const stageAreaHeight = canvas.height - padding * 2;

    // Leave room for the peeking corners so the newest tile fits inside the stage area.
    const stackShift = (stageRatios.length - 1) * peekOffset;
    const maxWidth = Math.max(240, stageAreaWidth - stackShift);
    const maxHeight = Math.max(160, stageAreaHeight - stackShift);

    const stage = stageRatios.map((ratio, i) => {
        const { width, height } = fitRatio(ratio, maxWidth, maxHeight);
        const offset = i * peekOffset;
        return {
            left: padding + offset + (maxWidth - width) / 2,
            top: padding + offset + (maxHeight - height) / 2,
            width,
            height,
        };
    });

    const sidebarLeft = padding + stageAreaWidth + padding;
    const slotHeight = Math.floor((canvas.height - padding * (sidebarRatios.length + 1)) / sidebarRatios.length);

    const sidebar = sidebarRatios.map((ratio, i) => {
        const { width, height } = fitRatio(ratio, sidebarWidth, slotHeight);
        return {
            left: sidebarLeft + (sidebarWidth - width) / 2,
            top: padding + i * (slotHeight + padding) + (slotHeight - height) / 2,
            width,
            height,
        };
    });

    return [...stage, ...sidebar];
}

/** Store a rect relative to the canvas so it can be rescaled later. */
export function normalizeRect(rect, canvas) {
    return {
        x: rect.left / canvas.width,
        y: rect.top / canvas.height,
        w: rect.width / canvas.width,
        ratio: rect.width / (rect.height || 1),
        base: { ...canvas },
    };
}

/** Rescale a normalized rect to a new canvas size, keeping it on screen. */
export function denormalizeRect(norm, canvas) {
    const scale = Math.sqrt((canvas.width / norm.base.width) * (canvas.height / norm.base.height));
    const width = Math.max(MIN_RESCALED_WIDTH, norm.w * norm.base.width * scale);
    const height = width / (norm.ratio || 1);

    return {
        left: clamp(norm.x * canvas.width, 0, Math.max(0, canvas.width - width)),
        top: clamp(norm.y * canvas.height, 0, Math.max(0, canvas.height - height)),
        width,
        height,
    };
}

const clamp = (value, min, max) => Math.min(Math.max(min, value), max);
