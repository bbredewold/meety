export const POLL_INTERVAL_MS = 1000;

export const MIN_TILE_WIDTH = 140;
export const MIN_TILE_HEIGHT = 80;
export const MIN_RESCALED_WIDTH = 120;

export const GRID_PADDING = 14;

/** How far older screenshares peek out from behind the newest one. */
export const SCREEN_PEEK_OFFSET = 22;

export const DEFAULT_RATIO = 16 / 9;

/** How far you can zoom into a video, as a multiple of its size in the tile. */
export const MAX_ZOOM = 8;

/** How close to the bottom edge the mouse has to be to bring back the hidden toolbar in fullscreen. */
export const TOOLBAR_REVEAL_DISTANCE = 120;

/** CSS variables from canvas.html, so tiles follow the light/dark theme. */
export const CAMERA_ACCENTS = ['violet', 'mint', 'amber', 'cobalt', 'coral'].map((name) => `var(--accent-${name})`);
export const SCREEN_ACCENT = 'var(--accent-cobalt)';
