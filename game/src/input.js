// APEX DRAFT — keyboard + mouse input: driving keys, title-screen car/track
// selection, pause/restart/mute, and clickable buttons shared with render.js.

import { KEYS, CANVAS } from './config.js';

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    keys,
    mouse: { x: 0, y: 0, down: false, clicked: false },
    drive: { throttle: 0, brake: 0, steer: 0, drift: false, boost: false },
    pressed: new Set(), // edge-triggered keys consumed each frame
    anyKey: false,
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!keys.has(e.code)) input.pressed.add(e.code);
    keys.add(e.code);
    input.anyKey = true;
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (CANVAS.width / r.width),
      y: (e.clientY - r.top) * (CANVAS.height / r.height),
    };
  };
  canvas.addEventListener('mousemove', (e) => {
    const p = toCanvas(e);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
  });
  canvas.addEventListener('mousedown', (e) => {
    const p = toCanvas(e);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.down = true;
    input.mouse.clicked = true;
    input.anyKey = true;
  });
  canvas.addEventListener('mouseup', () => { input.mouse.down = false; });

  input.isDown = (names) => names.some((n) => keys.has(n));
  input.wasPressed = (names) => names.some((n) => input.pressed.has(n));

  // Read the driving keys into the shape car.js expects.
  input.readDrive = () => {
    const d = input.drive;
    d.throttle = input.isDown(KEYS.up) ? 1 : 0;
    d.brake = input.isDown(KEYS.down) ? 1 : 0;
    d.steer = (input.isDown(KEYS.right) ? 1 : 0) - (input.isDown(KEYS.left) ? 1 : 0);
    d.drift = input.isDown(KEYS.drift);
    d.boost = input.isDown(KEYS.boost);
    return d;
  };

  input.endFrame = () => {
    input.pressed.clear();
    input.mouse.clicked = false;
  };

  return input;
}

// Title-screen button rectangles, shared by render (drawing) and main (clicks).
// Laid out over the infield so the whole circuit stays visible behind the title.
export function titleButtons() {
  return {
    cars: [0, 1, 2].map((i) => ({ x: 310 + i * 182, y: 402, w: 176, h: 90, index: i })),
    tracks: [0, 1].map((i) => ({ x: i === 0 ? 310 : 785, y: 502, w: 185, h: 46, index: i })),
    start: { x: 505, y: 502, w: 270, h: 46 },
  };
}

export function hitButton(mouse, b) {
  return mouse.x >= b.x && mouse.x <= b.x + b.w && mouse.y >= b.y && mouse.y <= b.y + b.h;
}
