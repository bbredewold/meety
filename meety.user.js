// ==UserScript==
// @name         Google Meet Multi-Monitor Freeform Video Canvas
// @namespace    http://tampermonkey.net/
// @version      3.4
// @description  Collects all Google Meet video streams into a freeform canvas with smart Auto-Layout and stacked multi-screenshare support.
// @author       You
// @match        https://meet.google.com/*
// @require      https://cdn.jsdelivr.net/npm/interactjs@1.10.27/dist/interact.min.js
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    // =========================================================================
    // 1. STATE & BRAND PALETTE CONFIGURATION
    // =========================================================================
    const CONFIG = {
        pollIntervalMs: 1000,
        buttonCheckMs: 1500,
        minTileWidth: 140,
        minTileHeight: 80,
        gridPadding: 14,
        screenPeekOffset: 22, // Px offset so older screenshares peek behind the newest one
        brandAccents: ['#9B72EB', '#47A885', '#F5A645', '#2F7CF6', '#F25C3B']
    };

    const state = {
        popoutWindow: null,
        syncTimer: null,
        topZIndex: 10,
        autoLayout: true,
        streams: new Map(),      // trackId -> { tile, video, label, info, norm, accent, addedAt }
        hiddenIds: new Set()
    };

    // =========================================================================
    // 2. MAIN WINDOW UI (GOOGLE MEET) — TACTILE TOP-CENTER TAB LABEL
    // =========================================================================
    function injectPopoutButton() {
        if (!document.body || document.getElementById('gm-popout-btn')) return;

        const btn = document.createElement('button');
        btn.id = 'gm-popout-btn';
        btn.textContent = '⧉ Pop Out Canvas';
        Object.assign(btn.style, {
            position: 'fixed',
            top: '0px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: '2147483647',
            padding: '5px 16px 6px 16px',
            backgroundColor: '#1E1D1B',
            color: '#F5F2EE',
            border: '2px solid #F5F2EE',
            borderTop: 'none',
            borderRadius: '0 0 12px 12px',
            fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            fontSize: '12px',
            fontWeight: '700',
            letterSpacing: '0.2px',
            cursor: 'pointer',
            boxShadow: '3px 3px 0px #9B72EB',
            opacity: '0.88',
            transition: 'all 0.15s ease'
        });

        btn.onmouseenter = () => {
            btn.style.opacity = '1';
            btn.style.backgroundColor = '#2A2825';
            btn.style.boxShadow = '4px 4px 0px #F25C3B';
            btn.style.padding = '7px 18px 8px 18px';
        };
        btn.onmouseleave = () => {
            btn.style.opacity = '0.88';
            btn.style.backgroundColor = '#1E1D1B';
            btn.style.boxShadow = '3px 3px 0px #9B72EB';
            btn.style.padding = '5px 16px 6px 16px';
        };
        btn.onclick = openCanvasWindow;

        document.body.appendChild(btn);
    }

    // =========================================================================
    // 3. STREAM DISCOVERY & CLASSIFICATION
    // =========================================================================
    function extractParticipantName(videoEl) {
        const container = videoEl.closest('[data-participant-id]') || videoEl.parentElement?.parentElement?.parentElement;
        if (!container) return 'Participant';

        const ignoredIcons = new Set(['devices', 'mic_off', 'mic', 'videocam', 'more_vert', 'push_pin', 'keep']);
        const candidates = Array.from(container.querySelectorAll('div, span'))
            .map(el => el.textContent?.trim())
            .filter(txt => txt && txt.length > 1 && txt.length < 50 && !txt.includes('\n') && !ignoredIcons.has(txt.toLowerCase()));

        return candidates[candidates.length - 1] || 'Participant';
    }

    function classifyVideoElement(srcVideo) {
        const track = srcVideo.srcObject?.getVideoTracks()[0];
        if (!track || track.readyState !== 'live') return null;

        const trackLabel = (track.label || '').toLowerCase();
        const settings = track.getSettings ? track.getSettings() : {};
        const name = extractParticipantName(srcVideo);
        const lowerName = name.toLowerCase();

        const isScreenShare =
            trackLabel.includes('screen') ||
            trackLabel.includes('window') ||
            trackLabel.includes('display') ||
            trackLabel.includes('monitor') ||
            settings.displaySurface !== undefined ||
            lowerName.includes('present') ||
            lowerName.includes('scherm') ||
            lowerName.includes('screen');

        const isSelf = !isScreenShare && Boolean(settings.deviceId);
        const nativeRatio = (srcVideo.videoWidth && srcVideo.videoHeight)
            ? (srcVideo.videoWidth / srcVideo.videoHeight)
            : (16 / 9);

        return {
            trackId: track.id,
            name: isSelf ? 'Jij (Self-view)' : name,
            isScreenShare,
            isSelf,
            nativeRatio
        };
    }

    // =========================================================================
    // 4. POPUP WINDOW TEMPLATE — DARK NEO-BRUTALIST DESIGN SYSTEM
    // =========================================================================
    function buildPopupDocument() {
        return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Google Meet — Freeform Canvas</title>
<style>
    :root {
        --bg-canvas: #141312;
        --bg-dot: #2A2825;
        --bg-card: #1E1D1B;
        --border-ink: #EAE6DF;
        --shadow-hard: #080807;
        --text-primary: #F5F2EE;
        --text-muted: #B8B2A8;
        --accent-violet: #9B72EB;
        --accent-mint: #47A885;
        --accent-amber: #F5A645;
        --accent-cobalt: #2F7CF6;
        --accent-coral: #F25C3B;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
        background: var(--bg-canvas);
        color: var(--text-primary);
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        height: 100vh;
        width: 100vw;
        overflow: hidden;
        user-select: none;
    }
    #canvas {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background-image: radial-gradient(var(--bg-dot) 1.25px, transparent 1.25px);
        background-size: 24px 24px;
    }

    /* Tactile Neo-Brutalist Bottom Pill Toolbar */
    #toolbar {
        position: fixed;
        bottom: 14px;
        left: 50%;
        transform: translateX(-50%);
        background: var(--bg-card);
        padding: 6px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
        border: 2px solid var(--border-ink);
        border-radius: 12px;
        box-shadow: 4px 4px 0px var(--shadow-hard);
        font-size: 12px;
        font-weight: 600;
        color: var(--text-muted);
        z-index: 999999;
        opacity: 0.45;
        transition: opacity 0.2s ease, transform 0.15s ease, box-shadow 0.15s ease;
    }
    #toolbar:hover {
        opacity: 1;
        box-shadow: 5px 5px 0px var(--accent-violet);
    }
    .controls { display: flex; align-items: center; gap: 6px; }
    .btn {
        background: #282623;
        color: var(--text-primary);
        border: 1.5px solid var(--border-ink);
        border-radius: 8px;
        padding: 3px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 2px 2px 0px var(--shadow-hard);
        transition: transform 0.1s ease, box-shadow 0.1s ease, background 0.15s ease, color 0.15s ease;
    }
    .btn:hover {
        background: var(--accent-cobalt);
        color: #fff;
        transform: translate(-1px, -1px);
        box-shadow: 3px 3px 0px var(--border-ink);
    }
    .btn:active {
        transform: translate(1px, 1px);
        box-shadow: 1px 1px 0px var(--shadow-hard);
    }
    .btn.is-active {
        background: var(--accent-mint);
        color: #141312;
    }
    .btn.is-active:hover {
        background: #57be99;
        color: #141312;
    }
    #restore-btn {
        background: var(--accent-amber);
        color: #141312;
        display: none;
    }
    #restore-btn:hover {
        background: #f7b563;
        color: #141312;
    }

    /* Tactile Card Tiles */
    .tile {
        position: absolute;
        background: var(--bg-card);
        border: 2px solid var(--border-ink);
        border-radius: 12px;
        overflow: hidden;
        box-shadow: 5px 5px 0px var(--shadow-hard);
        touch-action: none;
        cursor: grab;
        transition: box-shadow 0.15s ease, border-color 0.15s ease;
    }
    .tile:hover {
        box-shadow: 6px 6px 0px var(--tile-accent, var(--accent-violet));
    }
    .tile.is-interacting {
        cursor: grabbing;
        border-color: var(--tile-accent, var(--accent-coral));
        box-shadow: 8px 8px 0px var(--tile-accent, var(--accent-coral));
    }
    video {
        width: 100%;
        height: 100%;
        object-fit: contain;
        background: #0D0C0C;
        pointer-events: none;
    }

    /* Hover Top Controls */
    .tile-header {
        position: absolute;
        top: 0; left: 0; right: 0;
        padding: 8px 10px;
        background: linear-gradient(to bottom, rgba(20, 19, 18, 0.88), transparent);
        display: flex;
        justify-content: flex-end;
        opacity: 0;
        transition: opacity 0.15s ease;
        z-index: 5;
        pointer-events: none;
    }
    .tile:hover .tile-header { opacity: 1; }
    .tile-actions { display: flex; gap: 6px; pointer-events: auto; }
    .mini-btn {
        background: rgba(20, 19, 18, 0.92);
        color: var(--text-primary);
        border: 1.5px solid var(--border-ink);
        border-radius: 6px;
        padding: 2px 8px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 2px 2px 0px var(--shadow-hard);
        transition: transform 0.1s ease, background 0.15s ease;
    }
    .mini-btn:hover {
        background: var(--tile-accent, var(--accent-mint));
        color: #141312;
        transform: translate(-1px, -1px);
    }

    /* Bold Editorial Name Tag */
    .label {
        position: absolute;
        bottom: 10px;
        left: 10px;
        background: var(--bg-card);
        color: var(--text-primary);
        border: 1.5px solid var(--border-ink);
        border-radius: 8px;
        padding: 3px 10px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: -0.1px;
        box-shadow: 3px 3px 0px var(--tile-accent, var(--accent-violet));
        pointer-events: none;
        z-index: 4;
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .label::before {
        content: '';
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--tile-accent, var(--accent-violet));
    }
</style>
</head>
<body>
    <div id="canvas"></div>
    <div id="toolbar">
        <span id="status">0 streams</span>
        <div class="controls">
            <button id="restore-btn" class="btn">Show hidden (0)</button>
            <button id="auto-layout-btn" class="btn is-active">Auto-Layout: ON</button>
            <button id="auto-grid-btn" class="btn">Grid</button>
            <button id="stage-layout-btn" class="btn">Stage + Side</button>
        </div>
    </div>
</body>
</html>`;
    }

    function openCanvasWindow() {
        if (state.popoutWindow && !state.popoutWindow.closed) {
            state.popoutWindow.focus();
            return;
        }

        const blob = new Blob([buildPopupDocument()], { type: 'text/html' });
        const blobUrl = URL.createObjectURL(blob);

        state.popoutWindow = window.open(blobUrl, 'MeetFreeformCanvas', 'width=1280,height=800,menubar=no,toolbar=no,location=no,status=no');
        if (!state.popoutWindow) {
            alert('Popup blocked! Allow popups for meet.google.com in Firefox.');
            return;
        }

        state.streams.clear();
        state.hiddenIds.clear();
        state.topZIndex = 10;
        state.autoLayout = true;

        state.popoutWindow.addEventListener('load', () => {
            URL.revokeObjectURL(blobUrl);
            const doc = state.popoutWindow.document;

            initInteractBindings(doc);
            state.popoutWindow.addEventListener('resize', () => {
                if (state.autoLayout) {
                    applySmartAutoLayout();
                } else {
                    handleWindowResize();
                }
            });

            doc.getElementById('restore-btn').addEventListener('click', () => {
                state.hiddenIds.clear();
                syncStreams();
            });

            doc.getElementById('auto-layout-btn').addEventListener('click', () => {
                setAutoLayout(!state.autoLayout);
                if (state.autoLayout) applySmartAutoLayout();
            });

            doc.getElementById('auto-grid-btn').addEventListener('click', () => {
                setAutoLayout(false);
                applyGridPreset();
            });

            doc.getElementById('stage-layout-btn').addEventListener('click', () => {
                setAutoLayout(false);
                applyStagePreset();
            });

            state.syncTimer = setInterval(syncStreams, CONFIG.pollIntervalMs);
            syncStreams();
        });

        state.popoutWindow.addEventListener('beforeunload', () => {
            clearInterval(state.syncTimer);
            state.streams.clear();
            state.hiddenIds.clear();
            state.popoutWindow = null;
        });
    }

    function setAutoLayout(enabled) {
        state.autoLayout = enabled;
        if (!state.popoutWindow || state.popoutWindow.closed) return;
        const btn = state.popoutWindow.document.getElementById('auto-layout-btn');
        if (!btn) return;
        btn.textContent = enabled ? 'Auto-Layout: ON' : 'Auto-Layout: OFF';
        btn.classList.toggle('is-active', enabled);
    }

    // =========================================================================
    // 5. INTERACT.JS CROSS-WINDOW BINDINGS
    // =========================================================================
    function initInteractBindings(popupDoc) {
        if (typeof interact === 'undefined') {
            console.error('[GM Canvas] interact.js failed to load via @require.');
            return;
        }

        // Clicking any tile (including an older peeking screenshare) brings it to front
        popupDoc.addEventListener('mousedown', (e) => {
            const tile = e.target.closest('.tile');
            if (tile) {
                tile.style.zIndex = ++state.topZIndex;
            }
        });

        interact('.tile', { context: popupDoc })
            .draggable({
                ignoreFrom: 'button',
                modifiers: [
                    interact.modifiers.restrictRect({ restriction: 'parent' })
                ],
                listeners: {
                    start(event) {
                        event.target.classList.add('is-interacting');
                        event.target.style.zIndex = ++state.topZIndex;
                        // Switching to manual arrangement pauses Auto-Layout
                        if (state.autoLayout) setAutoLayout(false);
                    },
                    move(event) {
                        const tile = event.target;
                        const x = (parseFloat(tile.style.left) || 0) + event.dx;
                        const y = (parseFloat(tile.style.top) || 0) + event.dy;
                        tile.style.left = `${x}px`;
                        tile.style.top = `${y}px`;
                    },
                    end(event) {
                        event.target.classList.remove('is-interacting');
                        saveNormalizedStateByTile(event.target);
                    }
                }
            })
            .resizable({
                edges: { left: true, right: true, top: true, bottom: true },
                margin: 8,
                modifiers: [
                    interact.modifiers.restrictEdges({ outer: 'parent' }),
                    interact.modifiers.restrictSize({
                        min: { width: CONFIG.minTileWidth, height: CONFIG.minTileHeight }
                    }),
                    interact.modifiers.aspectRatio({
                        ratio: 'preserve',
                        enabled: true
                    })
                ],
                listeners: {
                    start(event) {
                        event.target.classList.add('is-interacting');
                        event.target.style.zIndex = ++state.topZIndex;
                        event.interactable.options.resize.modifiers[2].options.enabled = !event.shiftKey;
                        if (state.autoLayout) setAutoLayout(false);
                    },
                    move(event) {
                        const tile = event.target;
                        const x = (parseFloat(tile.style.left) || 0) + event.deltaRect.left;
                        const y = (parseFloat(tile.style.top) || 0) + event.deltaRect.top;

                        tile.style.width = `${event.rect.width}px`;
                        tile.style.height = `${event.rect.height}px`;
                        tile.style.left = `${x}px`;
                        tile.style.top = `${y}px`;
                    },
                    end(event) {
                        event.target.classList.remove('is-interacting');
                        saveNormalizedStateByTile(event.target);
                    }
                }
            });
    }

    // =========================================================================
    // 6. SMART AUTO-LAYOUT, MANUAL SCALING & PRESETS
    // =========================================================================
    function applySmartAutoLayout() {
        if (!state.popoutWindow || state.popoutWindow.closed) return;
        const visible = Array.from(state.streams.values()).filter(e => e.tile.style.display !== 'none');
        if (!visible.length) return;

        const screenShares = visible
            .filter(e => e.info.isScreenShare)
            .sort((a, b) => a.addedAt - b.addedAt); // Oldest first, newest last

        if (screenShares.length === 0) {
            applyGridPreset();
        } else {
            applyStagePreset();
        }
    }

    function applyGridPreset() {
        if (!state.popoutWindow || state.popoutWindow.closed) return;
        const canvas = state.popoutWindow.document.getElementById('canvas');
        const visible = Array.from(state.streams.values()).filter(e => e.tile.style.display !== 'none');
        if (!visible.length) return;

        const cols = Math.ceil(Math.sqrt(visible.length));
        const rows = Math.ceil(visible.length / cols);
        const pad = CONFIG.gridPadding;
        const cellW = Math.floor((canvas.clientWidth - pad * (cols + 1)) / cols);
        const cellH = Math.floor((canvas.clientHeight - pad * (rows + 1)) / rows);

        visible.forEach((entry, i) => {
            const col = i % cols;
            const row = Math.floor(i / cols);
            const ratio = entry.info.nativeRatio || (16 / 9);

            let tileW = cellW;
            let tileH = tileW / ratio;
            if (tileH > cellH) {
                tileH = cellH;
                tileW = tileH * ratio;
            }

            entry.tile.style.left = `${pad + col * (cellW + pad) + (cellW - tileW) / 2}px`;
            entry.tile.style.top = `${pad + row * (cellH + pad) + (cellH - tileH) / 2}px`;
            entry.tile.style.width = `${tileW}px`;
            entry.tile.style.height = `${tileH}px`;
            saveNormalizedState(entry);
        });
    }

    function applyStagePreset() {
        if (!state.popoutWindow || state.popoutWindow.closed) return;
        const canvas = state.popoutWindow.document.getElementById('canvas');
        const visible = Array.from(state.streams.values()).filter(e => e.tile.style.display !== 'none');
        if (!visible.length) return;

        // Sort screenshares chronologically: oldest at index 0, newest at last index
        const screenShares = visible
            .filter(e => e.info.isScreenShare)
            .sort((a, b) => a.addedAt - b.addedAt);

        const stages = screenShares.length > 0 ? screenShares : [visible[0]];
        const stageSet = new Set(stages);
        const sidebar = visible.filter(e => !stageSet.has(e));

        const pad = CONFIG.gridPadding;
        const peekStep = CONFIG.screenPeekOffset;
        const stackDepth = stages.length - 1;
        const totalStackShift = stackDepth * peekStep;

        const sideW = sidebar.length > 0 ? Math.min(300, Math.floor(canvas.clientWidth * 0.25)) : 0;
        const stageAreaW = canvas.clientWidth - sideW - (sidebar.length > 0 ? pad * 3 : pad * 2);
        const stageAreaH = canvas.clientHeight - pad * 2;

        // Reserve room for peeking corners so the newest screenshare fits cleanly inside stageArea
        const maxStageW = Math.max(240, stageAreaW - totalStackShift);
        const maxStageH = Math.max(160, stageAreaH - totalStackShift);

        // Position each screenshare from oldest (back) to newest (front/top-most)
        stages.forEach((stageEntry, idx) => {
            const ratio = stageEntry.info.nativeRatio || (16 / 9);
            let w = maxStageW;
            let h = w / ratio;
            if (h > maxStageH) {
                h = maxStageH;
                w = h * ratio;
            }

            const offset = idx * peekStep;
            const centerX = pad + offset + (maxStageW - w) / 2;
            const centerY = pad + offset + (maxStageH - h) / 2;

            stageEntry.tile.style.left = `${centerX}px`;
            stageEntry.tile.style.top = `${centerY}px`;
            stageEntry.tile.style.width = `${w}px`;
            stageEntry.tile.style.height = `${h}px`;
            stageEntry.tile.style.zIndex = ++state.topZIndex; // Newest ends up highest
            saveNormalizedState(stageEntry);
        });

        // Stack all participant cameras on the right sidebar
        if (sidebar.length > 0) {
            const slotH = Math.floor((canvas.clientHeight - pad * (sidebar.length + 1)) / sidebar.length);
            const sidebarLeft = pad + stageAreaW + pad;

            sidebar.forEach((entry, i) => {
                const ratio = entry.info.nativeRatio || (16 / 9);
                let w = sideW;
                let h = w / ratio;
                if (h > slotH) {
                    h = slotH;
                    w = h * ratio;
                }
                const offsetX = (sideW - w) / 2;
                const offsetY = (slotH - h) / 2;

                entry.tile.style.left = `${sidebarLeft + offsetX}px`;
                entry.tile.style.top = `${pad + i * (slotH + pad) + offsetY}px`;
                entry.tile.style.width = `${w}px`;
                entry.tile.style.height = `${h}px`;
                entry.tile.style.zIndex = ++state.topZIndex;
                saveNormalizedState(entry);
            });
        }
    }

    function saveNormalizedState(entry) {
        if (!state.popoutWindow || state.popoutWindow.closed) return;
        const canvas = state.popoutWindow.document.getElementById('canvas');
        if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return;

        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        const left = parseFloat(entry.tile.style.left) || 0;
        const top = parseFloat(entry.tile.style.top) || 0;
        const width = parseFloat(entry.tile.style.width) || entry.tile.offsetWidth;
        const height = parseFloat(entry.tile.style.height) || entry.tile.offsetHeight;

        entry.norm = {
            x: left / cw,
            y: top / ch,
            w: width / cw,
            ratio: width / (height || 1),
            baseCanvasW: cw,
            baseCanvasH: ch
        };
    }

    function saveNormalizedStateByTile(tileEl) {
        for (const entry of state.streams.values()) {
            if (entry.tile === tileEl) {
                saveNormalizedState(entry);
                break;
            }
        }
    }

    function handleWindowResize() {
        if (!state.popoutWindow || state.popoutWindow.closed) return;
        const canvas = state.popoutWindow.document.getElementById('canvas');
        if (!canvas || !canvas.clientWidth || !canvas.clientHeight) return;

        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;

        state.streams.forEach((entry) => {
            if (!entry.norm) {
                saveNormalizedState(entry);
                return;
            }

            const { x, y, w, ratio, baseCanvasW, baseCanvasH } = entry.norm;
            const uniformScale = Math.sqrt((cw / baseCanvasW) * (ch / baseCanvasH));

            const targetWidth = Math.max(120, (w * baseCanvasW) * uniformScale);
            const targetHeight = targetWidth / (ratio || 1);

            const targetLeft = Math.min(Math.max(0, x * cw), Math.max(0, cw - targetWidth));
            const targetTop = Math.min(Math.max(0, y * ch), Math.max(0, ch - targetHeight));

            entry.tile.style.width = `${targetWidth}px`;
            entry.tile.style.height = `${targetHeight}px`;
            entry.tile.style.left = `${targetLeft}px`;
            entry.tile.style.top = `${targetTop}px`;
        });
    }

    // =========================================================================
    // 7. STREAM SYNCHRONIZATION LOOP
    // =========================================================================
    function createTileElement(doc, srcVideo, info, index) {
        const tile = doc.createElement('div');
        tile.className = 'tile';

        const accent = info.isScreenShare
            ? '#2F7CF6'
            : CONFIG.brandAccents[index % CONFIG.brandAccents.length];
        tile.style.setProperty('--tile-accent', accent);

        const ratio = info.nativeRatio || (16 / 9);
        const initialW = info.isScreenShare ? 760 : 320;
        Object.assign(tile.style, {
            left: '16px',
            top: '16px',
            width: `${initialW}px`,
            height: `${Math.round(initialW / ratio)}px`,
            zIndex: ++state.topZIndex
        });

        const video = doc.createElement('video');
        video.autoplay = true;
        video.playsInline = true;
        video.muted = true;
        video.srcObject = srcVideo.srcObject;
        if (info.isSelf) video.style.transform = 'scaleX(-1)';
        video.play().catch(() => {});

        const header = doc.createElement('div');
        header.className = 'tile-header';

        const actions = doc.createElement('div');
        actions.className = 'tile-actions';

        const fitBtn = doc.createElement('button');
        fitBtn.className = 'mini-btn';
        fitBtn.textContent = 'Crop / Fit';
        fitBtn.onclick = () => {
            video.style.objectFit = video.style.objectFit === 'cover' ? 'contain' : 'cover';
        };

        const hideBtn = doc.createElement('button');
        hideBtn.className = 'mini-btn';
        hideBtn.textContent = 'Hide';
        hideBtn.onclick = () => {
            state.hiddenIds.add(info.trackId);
            syncStreams();
        };

        actions.append(fitBtn, hideBtn);
        header.appendChild(actions);

        const label = doc.createElement('div');
        label.className = 'label';
        label.textContent = info.name;

        tile.append(video, header, label);
        return { tile, video, label, info, norm: null, accent, addedAt: Date.now() };
    }

    function syncStreams() {
        if (!state.popoutWindow || state.popoutWindow.closed) {
            clearInterval(state.syncTimer);
            return;
        }

        const doc = state.popoutWindow.document;
        const canvas = doc.getElementById('canvas');
        const status = doc.getElementById('status');
        const restoreBtn = doc.getElementById('restore-btn');
        if (!canvas || !status) return;

        const activeVideos = Array.from(document.querySelectorAll('video')).filter(
            v => v.srcObject && v.srcObject.active && v.videoWidth > 0
        );

        const activeIds = new Set();
        let layoutChanged = false;

        activeVideos.forEach(srcVideo => {
            const info = classifyVideoElement(srcVideo);
            if (!info) return;

            activeIds.add(info.trackId);

            if (!state.streams.has(info.trackId)) {
                const entry = createTileElement(doc, srcVideo, info, state.streams.size);
                canvas.appendChild(entry.tile);
                saveNormalizedState(entry);
                state.streams.set(info.trackId, entry);
                layoutChanged = true;
            }

            const entry = state.streams.get(info.trackId);
            if (entry.video.srcObject !== srcVideo.srcObject) {
                entry.video.srcObject = srcVideo.srcObject;
            }
            if (Math.abs(entry.info.nativeRatio - info.nativeRatio) > 0.02) {
                entry.info.nativeRatio = info.nativeRatio;
                layoutChanged = true;
            }
            entry.label.textContent = info.name;

            const shouldHide = state.hiddenIds.has(info.trackId);
            const wasHidden = entry.tile.style.display === 'none';
            if (shouldHide !== wasHidden) {
                entry.tile.style.display = shouldHide ? 'none' : 'block';
                layoutChanged = true;
            }
        });

        for (const [trackId, entry] of state.streams.entries()) {
            if (!activeIds.has(trackId)) {
                entry.tile.remove();
                state.streams.delete(trackId);
                state.hiddenIds.delete(trackId);
                layoutChanged = true;
            }
        }

        if (layoutChanged && state.autoLayout) {
            applySmartAutoLayout();
        }

        if (state.hiddenIds.size > 0) {
            restoreBtn.style.display = 'inline-block';
            restoreBtn.textContent = `Show hidden (${state.hiddenIds.size})`;
        } else {
            restoreBtn.style.display = 'none';
        }

        const visibleCount = Array.from(state.streams.values()).filter(e => e.tile.style.display !== 'none').length;
        status.textContent = `${visibleCount} stream${visibleCount === 1 ? '' : 's'}`;
    }

    // =========================================================================
    // 8. BOOTSTRAP
    // =========================================================================
    setInterval(injectPopoutButton, CONFIG.buttonCheckMs);
})();

