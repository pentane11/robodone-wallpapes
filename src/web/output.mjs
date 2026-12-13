import { PixelDisplay } from './pixels.mjs';

const output = new PixelDisplay(document.getElementById('screen'));
let last;
window.studio.onFrame(frame => { last = frame; output.paint(frame); });
new ResizeObserver(() => output.paint(last)).observe(output.canvas);
