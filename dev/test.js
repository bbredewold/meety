// Fake Meet participants for the test page. Each feed is a canvas captured as
// a MediaStream and played in a <video>, which is all findMeetStreams() needs.

const NAMES = ['Noor de Vries', 'Daan Bakker', 'Sanne Jansen', 'Milan Visser', 'Fleur Smit', 'Lars Mulder', 'Eva de Boer'];
const COLORS = ['#a880eb', '#70bfa3', '#f8bd5e', '#4286f5', '#ff6d3d', '#f5dadb'];
const FPS = 24;

const feedsEl = document.getElementById('feeds');
/** @type {{ el: HTMLElement, stop: () => void }[]} */
const feeds = [];
let count = 0;

function addFeed(el, stream, stop) {
    feedsEl.append(el);
    feeds.push({
        el,
        stop: () => {
            stop?.();
            stream.getTracks().forEach((track) => track.stop());
            el.remove();
        },
    });
}

function participantElement(name, stream) {
    const el = document.createElement('div');
    el.className = 'participant';
    el.dataset.participantId = String(++count);

    const video = Object.assign(document.createElement('video'), { autoplay: true, muted: true, playsInline: true, srcObject: stream });
    const label = document.createElement('div');
    label.className = 'name';
    label.textContent = name;

    el.append(video, label);
    return el;
}

/**
 * Drives all feeds from one clock that runs in a Web Worker. When the canvas
 * popout goes fullscreen, this tab ends up hidden, and browsers then slow its
 * timers and requestAnimationFrame down to about once a second. Timers in a
 * worker keep their pace, and so do the messages they post back.
 */
const frameCallbacks = new Set();
const clockUrl = URL.createObjectURL(
    new Blob([`setInterval(() => postMessage(0), ${1000 / FPS});`], { type: 'text/javascript' }),
);
new Worker(clockUrl).addEventListener('message', () => {
    for (const callback of frameCallbacks) callback();
});

/** A moving, labelled test pattern, so frozen or swapped feeds are easy to spot. */
function fakeStream(width, height, draw) {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    const start = performance.now();
    const drawFrame = () => draw(ctx, width, height, (performance.now() - start) / 1000);
    frameCallbacks.add(drawFrame);
    draw(ctx, width, height, 0);
    return { stream: canvas.captureStream(FPS), stop: () => frameCallbacks.delete(drawFrame) };
}

function drawCamera(name, color) {
    return (ctx, w, h, t) => {
        ctx.fillStyle = '#2b2d31';
        ctx.fillRect(0, 0, w, h);

        // A "person": head and shoulders that sway a little.
        const cx = w / 2 + Math.sin(t * 1.3) * w * 0.06;
        const size = Math.min(w, h);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, h * 0.42, size * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(cx, h * 0.95, size * 0.32, size * 0.28, 0, Math.PI, 0);
        ctx.fill();

        label(ctx, w, h, name, t);
    };
}

function drawScreen(name) {
    return (ctx, w, h, t) => {
        ctx.fillStyle = '#f4ede2';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#1f2225';
        ctx.font = `bold ${Math.round(h * 0.08)}px sans-serif`;
        ctx.fillText('Slide title', w * 0.08, h * 0.18);

        // Bars that grow, and a frame border to check Crop / Fit cuts nothing off.
        COLORS.slice(0, 5).forEach((color, i) => {
            const barH = h * 0.45 * (0.5 + 0.5 * Math.sin(t + i));
            ctx.fillStyle = color;
            ctx.fillRect(w * (0.1 + i * 0.16), h * 0.85 - barH, w * 0.1, barH);
        });
        ctx.strokeStyle = '#ff6d3d';
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, w - 8, h - 8);

        label(ctx, w, h, name, t);
    };
}

function label(ctx, w, h, text, t) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#fff';
    ctx.font = '16px monospace';
    ctx.fillText(`${text} · ${w}×${h} · ${t.toFixed(1)}s`, 10, 23);
}

function addCamera(width, height) {
    const name = NAMES[count % NAMES.length];
    const { stream, stop } = fakeStream(width, height, drawCamera(name, COLORS[count % COLORS.length]));
    addFeed(participantElement(name, stream), stream, stop);
}

document.getElementById('add-camera').addEventListener('click', () => addCamera(640, 360));
document.getElementById('add-portrait').addEventListener('click', () => addCamera(360, 640));

document.getElementById('add-screen').addEventListener('click', () => {
    // Meety spots screenshares by name hints such as "presenting".
    const name = `${NAMES[count % NAMES.length]} is presenting`;
    const { stream, stop } = fakeStream(1440, 900, drawScreen(name));
    addFeed(participantElement(name, stream), stream, stop);
});

document.getElementById('add-webcam').addEventListener('click', async () => {
    try {
        // A real camera track has a deviceId, which is how Meety detects self-view.
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        addFeed(participantElement('You', stream), stream);
    } catch (error) {
        console.warn('Webcam not available:', error);
    }
});

document.getElementById('remove-last').addEventListener('click', () => feeds.pop()?.stop());
document.getElementById('remove-all').addEventListener('click', () => {
    while (feeds.length) feeds.pop().stop();
});

// Start with a small call.
addCamera(640, 360);
addCamera(640, 360);
addCamera(640, 480);
