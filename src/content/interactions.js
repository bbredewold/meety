import interact from 'interactjs';
import { MIN_TILE_HEIGHT, MIN_TILE_WIDTH } from './config.js';

/**
 * Make every `.tile` in `doc` draggable and resizable.
 * Holding Shift while resizing frees the aspect ratio.
 *
 * @param {Document} doc
 * @param {(el: Element) => import('./tile.js').Tile | undefined} tileFor
 * @param {{ onStart: (tile) => void, onEnd: (tile) => void }} callbacks
 */
export function bindTileInteractions(doc, tileFor, { onStart, onEnd }) {
    const keepAspectRatio = interact.modifiers.aspectRatio({ ratio: 'preserve' });

    const start = (event) => {
        event.target.classList.add('is-interacting');
        onStart(tileFor(event.target));
    };
    const end = (event) => {
        event.target.classList.remove('is-interacting');
        onEnd(tileFor(event.target));
    };

    interact('.tile', { context: doc })
        .draggable({
            ignoreFrom: 'button',
            modifiers: [interact.modifiers.restrictRect({ restriction: 'parent' })],
            listeners: {
                start,
                move: (event) => tileFor(event.target)?.moveBy(event.dx, event.dy),
                end,
            },
        })
        .resizable({
            edges: { left: true, right: true, top: true, bottom: true },
            margin: 8,
            modifiers: [
                interact.modifiers.restrictEdges({ outer: 'parent' }),
                interact.modifiers.restrictSize({ min: { width: MIN_TILE_WIDTH, height: MIN_TILE_HEIGHT } }),
                keepAspectRatio,
            ],
            listeners: {
                start(event) {
                    keepAspectRatio.options.enabled = !event.shiftKey;
                    start(event);
                },
                move(event) {
                    const tile = tileFor(event.target);
                    if (!tile) return;
                    const { left, top } = tile.rect;
                    tile.place({
                        left: left + event.deltaRect.left,
                        top: top + event.deltaRect.top,
                        width: event.rect.width,
                        height: event.rect.height,
                    });
                },
                end,
            },
        });
}
