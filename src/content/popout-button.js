import css from './popout-button.css';

const BUTTON_ID = 'meety-popout-btn';
const STYLE_ID = 'meety-popout-style';

/**
 * Keep the "Pop Out Canvas" button on the Meet page.
 * Meet re-renders large parts of the page, so the button is put back whenever it disappears.
 */
export function mountPopoutButton(onClick) {
    const ensureButton = () => {
        if (!document.body || document.getElementById(BUTTON_ID)) return;

        if (!document.getElementById(STYLE_ID)) {
            const style = document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = css;
            document.head.append(style);
        }

        const button = document.createElement('button');
        button.id = BUTTON_ID;
        button.type = 'button';
        button.textContent = '⧉ Pop Out Canvas';
        button.addEventListener('click', onClick);
        document.body.append(button);
    };

    ensureButton();
    new MutationObserver(ensureButton).observe(document.documentElement, { childList: true, subtree: true });
}
