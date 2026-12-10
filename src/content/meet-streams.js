// Reads the live video streams from Google Meet's own <video> elements.

import { DEFAULT_RATIO } from './config.js';

const ICON_LABELS = new Set(['devices', 'mic_off', 'mic', 'videocam', 'more_vert', 'push_pin', 'keep']);
const SCREEN_TRACK_HINTS = ['screen', 'window', 'display', 'monitor'];
const SCREEN_NAME_HINTS = ['present', 'scherm', 'screen'];
/** What Meet may call your own tile, in English and Dutch. */
const SELF_LABELS = new Set(['you', 'jij', 'jijzelf']);

/**
 * @typedef {object} MeetStream
 * @property {string} key  stays the same when the participant reconnects with a new track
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
    const container = findParticipantContainer(video);
    const name = container ? findParticipantName(container) : 'Participant';
    const lowerName = name.toLowerCase();

    const isScreenShare =
        SCREEN_TRACK_HINTS.some((hint) => trackLabel.includes(hint)) ||
        settings.displaySurface !== undefined ||
        SCREEN_NAME_HINTS.some((hint) => lowerName.includes(hint));

    const isSelf = !isScreenShare && Boolean(settings.deviceId);

    // Meet's participant id survives a reconnect, the track id doesn't. A person
    // can share their screen next to their camera, so the kind is part of the key.
    const participantId = container?.getAttribute('data-participant-id');
    const kind = isScreenShare ? 'screen' : 'camera';
    const key = isSelf ? 'self' : `${kind}:${participantId ?? `name:${name}`}`;

    return {
        key,
        trackId: track.id,
        mediaStream: video.srcObject,
        name: isSelf ? selfName(name) : name,
        isScreenShare,
        isSelf,
        ratio: video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : DEFAULT_RATIO,
    };
}

/** Your own name from Meet with "(you)" after it, or just "You" when Meet gives no name. */
function selfName(name) {
    if (name === 'Participant' || SELF_LABELS.has(name.toLowerCase())) return 'You';
    return `${name} (you)`;
}

function findParticipantContainer(video) {
    return video.closest('[data-participant-id]') ?? video.parentElement?.parentElement?.parentElement ?? null;
}

/** Meet has no stable name attribute, so take the last short text in the tile. */
function findParticipantName(container) {
    const texts = [...container.querySelectorAll('div, span')]
        .map((el) => el.textContent?.trim())
        .filter((text) => text && text.length > 1 && text.length < 50 && !text.includes('\n') && !ICON_LABELS.has(text.toLowerCase()));

    return texts.at(-1) ?? 'Participant';
}
