// APEX DRAFT — boot, fixed-step loop, screen state machine, ?shot= staging
// and ?probe= headless autopilot checks. Rendering reads state; this file
// owns the clock.

import { CANVAS, PHYSICS, KEYS, RACE, CAR_TYPES } from './config.js';
import { createWorld, startCountdown, stepRace } from './world.js';
import { createInput, titleButtons, hitButton } from './input.js';
import { buildTrackCanvas, drawFrame } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
canvas.width = CANVAS.width;
canvas.height = CANVAS.height;
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const probeMode = params.has('probe');
const seed = Number(params.get('seed') || 7);

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));

const ui = { trackIndex: 0, playerTypeIndex: 2, muted: false };
const audio = createAudio();
let world = null;
let trackCanvas = null;
// Test/inspection hook: lets headless play-tests read live race state.
window.__apex = { get world() { return world; }, ui, errors };

function rebuildWorld() {
  world = createWorld(ui.trackIndex, ui.playerTypeIndex, seed);
  trackCanvas = buildTrackCanvas(world.track);
  world.autopilot = true;
  world.state = 'title';
  // Pre-roll the attract race so the title screen opens mid-action.
  for (let i = 0; i < 780; i++) stepRace(world, null);
}

function beginRace() {
  const fresh = createWorld(ui.trackIndex, ui.playerTypeIndex, (Date.now() % 100000) + 1);
  world = fresh;
  trackCanvas = buildTrackCanvas(world.track);
  world.autopilot = false;
  startCountdown(world);
  audio.unlock();
}

function backToTitle() {
  rebuildWorld();
}

if (probeMode) {
  runProbes();
} else if (shotName) {
  world = stageShot(shotName, seed);
  ui.trackIndex = world.trackIndex;
  ui.playerTypeIndex = world.playerTypeIndex;
  trackCanvas = buildTrackCanvas(world.track);
  drawFrame(ctx, world, trackCanvas, ui);
  window.__shotReady = true;
  // Keep repainting the frozen frame (screenshot tools may capture late).
  setInterval(() => drawFrame(ctx, world, trackCanvas, ui), 250);
} else {
  rebuildWorld();
  const input = createInput(canvas);
  let last = performance.now();
  let acc = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;

    handleUiInput(input);

    let steps = 0;
    while (acc >= PHYSICS.step && steps < 5) {
      acc -= PHYSICS.step;
      steps++;
      if (world.state !== 'pause') {
        stepRace(world, input.readDrive());
      }
    }
    if (steps === 5) acc = 0;

    for (const e of world.audioEvents.splice(0)) audio.play(e);
    audio.update(world.player, world.state === 'race');
    drawFrame(ctx, world, trackCanvas, ui);
    input.endFrame();
  }
  requestAnimationFrame(frame);

  function handleUiInput(input) {
    if (input.anyKey) audio.unlock();
    if (input.wasPressed(KEYS.mute)) ui.muted = audio.toggleMute();

    if (world.state === 'title') {
      const buttons = titleButtons();
      if (input.wasPressed(KEYS.left)) selectCar(ui.playerTypeIndex - 1);
      if (input.wasPressed(KEYS.right)) selectCar(ui.playerTypeIndex + 1);
      if (input.wasPressed(KEYS.up) || input.wasPressed(KEYS.down)) selectTrack(1 - ui.trackIndex);
      if (input.mouse.clicked) {
        for (const b of buttons.cars) if (hitButton(input.mouse, b)) selectCar(b.index);
        for (const b of buttons.tracks) if (hitButton(input.mouse, b)) selectTrack(b.index);
        if (hitButton(input.mouse, buttons.start)) beginRace();
      }
      if (input.wasPressed(['Enter'])) beginRace();
    } else if (world.state === 'race' || world.state === 'countdown') {
      if (input.wasPressed(KEYS.pause)) world.state = 'pause';
      if (input.wasPressed(KEYS.restart)) beginRace();
    } else if (world.state === 'pause') {
      if (input.wasPressed(KEYS.pause)) world.state = world.raceTime > 0 ? 'race' : 'countdown';
      if (input.wasPressed(KEYS.restart)) beginRace();
    } else if (world.state === 'finish') {
      if (input.wasPressed(KEYS.restart)) beginRace();
      if (input.wasPressed(['Enter'])) backToTitle();
      if (input.mouse.clicked) beginRace();
    }
  }

  function selectCar(i) {
    ui.playerTypeIndex = ((i % 3) + 3) % 3;
    world.playerTypeIndex = ui.playerTypeIndex;
    world.player.type = CAR_TYPES[ui.playerTypeIndex];
  }

  function selectTrack(i) {
    ui.trackIndex = i;
    rebuildWorld();
  }
}

// Headless verification: autopilot completes 3 laps on both tracks across
// seeds; reports lap times, finishing order and any stuck-car episodes.
function runProbes() {
  const results = [];
  for (const trackIndex of [0, 1]) {
    for (const s of [3, 7, 11]) {
      const w = createWorld(trackIndex, 2, s);
      w.autopilot = true;
      startCountdown(w);
      w.state = 'race';
      w.lights = 4;
      let steps = 0;
      let stuckMax = 0;
      const stuckNow = new Map();
      while (!w.results && steps < 60 * 300) {
        stepRace(w, null);
        steps++;
        if (w.raceTime > 6) {
          for (const car of w.cars) {
            if (Math.abs(car.speed) < 6 && !car.finished) {
              const n = (stuckNow.get(car.index) || 0) + 1;
              stuckNow.set(car.index, n);
              if (n > stuckMax) stuckMax = n;
            } else {
              stuckNow.set(car.index, 0);
            }
          }
        }
      }
      results.push({
        track: w.track.def.id,
        seed: s,
        finished: !!w.results,
        raceTime: Number(w.raceTime.toFixed(1)),
        playerPosition: w.player.position,
        playerLapTimes: w.player.lapTimes.map((t) => Number(t.toFixed(2))),
        fieldBestLaps: w.cars.map((c) => Number(c.bestLap.toFixed(2))),
        stuckMaxSteps: stuckMax,
        apexHitsTotal: w.cars.reduce((a, c) => a + c.apexHits, 0),
      });
    }
  }
  const payload = { results, errors };
  window.__probe = payload;
  document.title = 'PROBE ' + JSON.stringify(payload);
  const el = document.getElementById('probe');
  if (el) el.textContent = JSON.stringify(payload);
}

export { RACE };
