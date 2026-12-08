// Content script entry point, runs on meet.google.com.

import { CanvasWindow } from './canvas-window.js';
import { mountPopoutButton } from './popout-button.js';

let canvasWindow = null;

mountPopoutButton(() => {
    if (canvasWindow?.isOpen) canvasWindow.focus();
    else canvasWindow = CanvasWindow.open();
});
