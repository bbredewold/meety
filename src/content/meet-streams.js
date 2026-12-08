// Reads the live video streams from Google Meet's own <video> elements.

import { DEFAULT_RATIO } from './config.js';

const ICON_LABELS = new Set(['devices', 'mic_off', 'mic', 'videocam', 'more_vert', 'push_pin', 'keep']);
const SCREEN_TRACK_HINTS = ['screen', 'window', 'display', 'monitor'];
const SCREEN_NAME_HINTS = ['present', 'scherm', 'screen'];

/**
 * @typedef {object} MeetStream
 * @property {string} trackId
 * @property {MediaStream} mediaStream
 * @property {string} name
 * @property {boolean} isScreenShare
 * @property {boolean} isSelf
 * @property {number} ratio
 */

/** @returns {MeetStream[]} */
export function findMeetStreams() {
    return [...document.querySelectorAll('video')]
        .filter((video) => video.srcObject?.active && video.videoWidth > 0)
        .map(describeStream)
        .filter(Boolean);
}

function describeStream(video) {
    const track = video.srcObject.getVideoTracks()[0];
    if (track?.readyState !== 'live') return null;

    const trackLabel = track.label.toLowerCase();
    const settings = track.getSettings?.() ?? {};
    const name = findParticipantName(video);
    const lowerName = name.toLowerCase();

    const isScreenShare =
        SCREEN_TRACK_HINTS.some((hint) => trackLabel.includes(hint)) ||
        settings.displaySurface !== undefined ||
        SCREEN_NAME_HINTS.some((hint) => lowerName.includes(hint));

    const isSelf = !isScreenShare && Boolean(settings.deviceId);

    return {
        trackId: track.id,
        mediaStream: video.srcObject,
        name: isSelf ? 'Jij (Self-view)' : name,
        isScreenShare,
        isSelf,
        ratio: video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : DEFAULT_RATIO,
    };
}

/** Meet has no stable name attribute, so take the last short text in the tile. */
function findParticipantName(video) {
    const container = video.closest('[data-participant-id]') ?? video.parentElement?.parentElement?.parentElement;
    if (!container) return 'Participant';

    const texts = [...container.querySelectorAll('div, span')]
        .map((el) => el.textContent?.trim())
        .filter((text) => text && text.length > 1 && text.length < 50 && !text.includes('\n') && !ICON_LABELS.has(text.toLowerCase()));

    return texts.at(-1) ?? 'Participant';
}
