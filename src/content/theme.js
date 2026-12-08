const STORAGE_KEY = 'meety-theme';

/** @typedef {'dark' | 'light'} Theme */

/**
 * The saved theme, else the system preference.
 *
 * The canvas window is a blob URL created on the Meet page, so it shares Meet's
 * localStorage; reading it from here is the same store.
 * @returns {Theme}
 */
export function loadTheme() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'dark' || saved === 'light') return saved;
    } catch {
        // Storage blocked: fall through to the system preference.
    }
    return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** @param {Theme} theme */
export function saveTheme(theme) {
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    } catch {
        // Not remembered, still applied for this window.
    }
}

/**
 * Sets the theme on the canvas markup before the window loads, so it opens in
 * the right colours instead of flashing dark first.
 * @param {string} html
 * @param {Theme} theme
 */
export function withTheme(html, theme) {
    return html.replace('<html lang="en">', `<html lang="en" data-theme="${theme}">`);
}
