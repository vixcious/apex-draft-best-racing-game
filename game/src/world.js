// APEX DRAFT — race world: grid, countdown, lap/position bookkeeping,
// particles, popups, and the title -> countdown -> race -> finish state machine.
// One fixed-step function advances everything; rendering only reads state.

import { RACE, CAR_TYPES, LIVERIES, PHYSICS } from './config.js';
import { makeRng, clamp } from './random.js';
import { buildTrack, TRACKS, sampleAt } from './track.js';
import { makeCar, placeOnGrid, stepCar, collideCars, setClock } from './car.js';
import { driveAI } from './ai.js';

export function createWorld(trackIndex, playerTypeIndex, seed) {
  const track = buildTrack(TRACKS[trackIndex]);
  const rng = makeRng(seed);
  const cars = [];
  for (let i = 0; i < RACE.fieldSize; i++) {
    const type = i === 0 ? CAR_TYPES[playerTypeIndex] : CAR_TYPES[i % CAR_TYPES.length];
    const car = makeCar(i, type, LIVERIES[i]);
    car.skill = i === 0 ? 1 : 0.965 + rng() * 0.085;
    car.laneBias = i === 0 ? 0 : (rng() - 0.5) * 14;
    car.aggression = rng();
    cars.push(car);
  }
  const world = {
    track,
    trackIndex,
    playerTypeIndex,
    seed,
    rng,
    cars,
    player: cars[0],
    state: 'title', // title | countdown | race | pause | finish
    stateTime: 0,
    raceTime: 0,
    countdownT: 0,
    lights: 0, // red lights lit (0..3); 4 = green
    goFlash: 0,
    particles: [],
    skidmarks: [],
    popups: [],
    audioEvents: [],
    results: null,
    autopilot: false, // AI drives the player car (attract mode, probes, shots)
    finishedAt: 0,
    leaderProgress: 0,
  };
  resetGrid(world);
  return world;
}

export function resetGrid(world) {
  world.cars.forEach((car, i) => placeOnGrid(car, world.track, i));
  world.raceTime = 0;
  world.countdownT = 0;
  world.lights = 0;
  world.goFlash = 0;
  world.particles.length = 0;
  world.skidmarks.length = 0;
  world.popups.length = 0;
  world.results = null;
  updatePositions(world);
}

export function startCountdown(world) {
  resetGrid(world);
  world.state = 'countdown';
  world.stateTime = 0;
  world.countdownT = 0;
  world.lights = 0;
}

// Advance the whole world by one fixed step. playerInput feeds the player car
// unless world.autopilot is on (then the AI drives it too).
export function stepRace(world, playerInput, dt = PHYSICS.step) {
  setClock(world.raceTime * 1000 + world.stateTime * 1000);
  world.stateTime += dt;
  const events = [];
  const track = world.track;

  if (world.state === 'countdown') {
    world.countdownT += dt;
    const lit = Math.min(RACE.countdownLights, Math.floor(world.countdownT / RACE.lightInterval));
    if (lit > world.lights) {
      world.lights = lit;
      world.audioEvents.push('beep');
    }
    if (world.countdownT >= RACE.lightInterval * (RACE.countdownLights + 1)) {
      world.lights = 4;
      world.state = 'race';
      world.stateTime = 0;
      world.raceTime = 0;
      world.goFlash = 1.1;
      world.audioEvents.push('go');
      for (const car of world.cars) spawnLaunchSmoke(world, car);
    }
    stepParticles(world, dt);
    return;
  }

  if (world.state !== 'race' && world.state !== 'title' && world.state !== 'finish') {
    stepParticles(world, dt);
    return;
  }

  if (world.state === 'race' || world.state === 'title') world.raceTime += dt;
  if (world.goFlash > 0) world.goFlash -= dt;

  // Reference pace for rubber-banding: the player's progress (keeps the pack around you).
  const reference = world.player.totalProgress;

  for (const car of world.cars) {
    if (car.finished && world.state !== 'title') {
      // Finished cars cruise the racing line at reduced pace.
      driveAI(car, track, world.cars, reference, world.rng, dt);
      car.input.throttle *= 0.55;
      car.input.boost = false;
    } else if (car.isPlayer && !world.autopilot && world.state !== 'title') {
      car.input = playerInput;
    } else {
      driveAI(car, track, world.cars, reference, world.rng, dt);
    }
    if (world.state === 'title') {
      // Attract mode: everyone races, nobody finishes.
      car.finished = false;
    }
    const prevS = car.s;
    stepCar(car, dt, track, world.cars, events);
    handleLapCrossing(world, car, prevS);
    recoverIfStuck(world, car, dt);
    spawnCarParticles(world, car, events);
  }
  for (let i = 0; i < world.cars.length; i++) {
    for (let j = i + 1; j < world.cars.length; j++) {
      collideCars(world.cars[i], world.cars[j], events);
    }
  }

  for (const e of events) handleEvent(world, e);
  updatePositions(world);
  stepParticles(world, dt);
  stepPopups(world, dt);

  if (world.state === 'race' && world.player.finished && !world.results) {
    finishRace(world);
  }
}

// A car pinned on a tire stack or deadlocked nose-to-nose gets marshalled
// back onto the racing line — no rival sits stuck for more than ~1.5 s.
function recoverIfStuck(world, car, dt) {
  if (world.state !== 'race' || car.finished || world.raceTime < 3) return;
  if (Math.abs(car.speed) < 7) car.stuckTime = (car.stuckTime || 0) + dt;
  else car.stuckTime = 0;
  if (car.stuckTime > 1.5) {
    const p = sampleAt(world.track.center, car.s + 6);
    car.x = p.x;
    car.y = p.y;
    car.heading = Math.atan2(p.ty, p.tx);
    car.vx = p.tx * 70;
    car.vy = p.ty * 70;
    car.speed = 70;
    car.idx = p.idx;
    car.stuckTime = 0;
    if (car.isPlayer) addPopup(world, 'MARSHALLED!', car.x, car.y - 30, '#ffd23f', 1.1);
  }
}

function handleLapCrossing(world, car, prevS) {
  const L = world.track.length;
  if (prevS > L * 0.8 && car.s < L * 0.2) {
    car.lapCount++;
    if (car.lapCount >= 2 && !car.finished) {
      const lapTime = world.raceTime - car.lapStart;
      car.lapTimes.push(lapTime);
      if (lapTime < car.bestLap) car.bestLap = lapTime;
    }
    car.lapStart = world.raceTime;
    if (car.lapCount > RACE.laps && !car.finished) {
      car.finished = true;
      car.finishTime = world.raceTime;
      if (car.isPlayer) world.audioEvents.push('fanfare');
    }
    if (car.isPlayer && car.lapCount === RACE.laps) {
      addPopup(world, 'FINAL LAP!', car.x, car.y - 34, '#ffd23f', 1.6);
    }
  }
  car.totalProgress = car.lapCount * L + car.s - L;
}

export function updatePositions(world) {
  const sorted = [...world.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  sorted.forEach((car, i) => { car.position = i + 1; });
  world.leaderProgress = sorted[0].totalProgress;
  return sorted;
}

// Player crossed the line: fast-forward the rest of the field to real finish
// times, then build the results table.
function finishRace(world) {
  let guard = 0;
  while (world.cars.some((c) => !c.finished) && guard < 60 * 45) {
    guard++;
    const events = [];
    world.raceTime += PHYSICS.step;
    for (const car of world.cars) {
      driveAI(car, world.track, world.cars, world.player.totalProgress, world.rng, PHYSICS.step);
      const prevS = car.s;
      stepCar(car, PHYSICS.step, world.track, world.cars, events);
      handleLapCrossing(world, car, prevS);
    }
  }
  world.results = resultsTable(world);
  world.state = 'finish';
  world.stateTime = 0;
  world.finishedAt = world.raceTime;
  spawnConfetti(world);
  saveBests(world);
}

export function resultsTable(world) {
  const sorted = updatePositions(world);
  return sorted.map((car) => ({
    position: car.position,
    name: car.livery.name,
    color: car.livery.body,
    isPlayer: car.isPlayer,
    totalTime: car.finishTime || world.raceTime,
    bestLap: car.bestLap === Infinity ? 0 : car.bestLap,
    apexHits: car.apexHits,
  }));
}

function saveBests(world) {
  try {
    const p = world.player;
    const key = `apex-draft-best-${world.track.def.id}`;
    const prev = JSON.parse(localStorage.getItem(key) || '{}');
    const best = {
      lap: Math.min(prev.lap || Infinity, p.bestLap === Infinity ? Infinity : p.bestLap),
      total: Math.min(prev.total || Infinity, p.finishTime || Infinity),
      position: Math.min(prev.position || 99, p.position),
    };
    localStorage.setItem(key, JSON.stringify(best));
    world.savedBest = best;
  } catch {
    world.savedBest = null;
  }
}

// ---- particles & popups ----------------------------------------------------

function spawnCarParticles(world, car, events) {
  const bx = car.x - Math.cos(car.heading) * 12;
  const by = car.y - Math.sin(car.heading) * 12;
  if (car.drifting && Math.abs(car.speed) > 60) {
    world.particles.push({ kind: 'smoke', x: bx, y: by, vx: -car.vx * 0.12, vy: -car.vy * 0.12, life: 0.7, age: 0, size: 5 + world.rng() * 4 });
    world.skidmarks.push({ x: bx, y: by, a: car.heading, life: 4, age: 0 });
    if (world.skidmarks.length > 500) world.skidmarks.splice(0, world.skidmarks.length - 500);
  }
  if (car.surface === 'gravel' && Math.abs(car.speed) > 40) {
    world.particles.push({ kind: 'dust', x: bx, y: by, vx: -car.vx * 0.2, vy: -car.vy * 0.2, life: 0.6, age: 0, size: 6 + world.rng() * 5 });
  }
  if (car.boosting) {
    world.particles.push({ kind: 'flame', x: bx, y: by, vx: -Math.cos(car.heading) * 90, vy: -Math.sin(car.heading) * 90, life: 0.22, age: 0, size: 6 });
    if (car.isPlayer && world.rng() < 0.5) {
      world.particles.push({ kind: 'streak', x: car.x + (world.rng() - 0.5) * 60, y: car.y + (world.rng() - 0.5) * 60, vx: -car.vx * 1.6, vy: -car.vy * 1.6, life: 0.18, age: 0, size: 2 });
    }
  }
  void events;
}

function spawnLaunchSmoke(world, car) {
  for (let i = 0; i < 5; i++) {
    world.particles.push({
      kind: 'smoke',
      x: car.x - Math.cos(car.heading) * 12 + (world.rng() - 0.5) * 6,
      y: car.y - Math.sin(car.heading) * 12 + (world.rng() - 0.5) * 6,
      vx: -Math.cos(car.heading) * 14, vy: -Math.sin(car.heading) * 14,
      life: 0.9, age: 0, size: 5 + world.rng() * 5,
    });
  }
}

export function spawnConfetti(world) {
  const colors = ['#ffd23f', '#e63946', '#2a9d8f', '#4361ee', '#f72585', '#ffffff'];
  for (let i = 0; i < 130; i++) {
    world.particles.push({
      kind: 'confetti',
      x: 200 + world.rng() * 880,
      y: 90 + world.rng() * 160,
      vx: (world.rng() - 0.5) * 40,
      vy: 30 + world.rng() * 70,
      life: 2.6 + world.rng() * 1.6,
      age: world.rng() * 0.8,
      size: 3 + world.rng() * 4,
      color: colors[i % colors.length],
      rot: world.rng() * Math.PI,
    });
  }
}

function stepParticles(world, dt) {
  for (const p of world.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'confetti') { p.vy += 26 * dt; p.rot += dt * 3; }
    if (p.kind === 'smoke' || p.kind === 'dust') p.size += dt * 9;
  }
  world.particles = world.particles.filter((p) => p.age < p.life);
  for (const s of world.skidmarks) s.age += dt;
  world.skidmarks = world.skidmarks.filter((s) => s.age < s.life);
}

export function addPopup(world, text, x, y, color, life = 1.2) {
  world.popups.push({ text, x, y, color, life, age: 0 });
  if (world.popups.length > 4) world.popups.shift();
}

function stepPopups(world, dt) {
  for (const p of world.popups) { p.age += dt; p.y -= dt * 16; }
  world.popups = world.popups.filter((p) => p.age < p.life);
}

function handleEvent(world, e) {
  const p = world.player;
  if (e === 'apex') {
    addPopup(world, 'APEX +BOOST', p.x, p.y - 30, '#7bf1a8', 1.3);
    world.audioEvents.push('ding');
  } else if (e === 'draft-on') {
    addPopup(world, 'DRAFT!', p.x, p.y - 30, '#4cc9f0', 0.9);
  } else if (e === 'wall') {
    world.audioEvents.push('scrape');
    for (let i = 0; i < 4; i++) {
      world.particles.push({ kind: 'spark', x: p.x, y: p.y, vx: (world.rng() - 0.5) * 120, vy: (world.rng() - 0.5) * 120, life: 0.3, age: 0, size: 2 });
    }
  } else if (e === 'bump') {
    world.audioEvents.push('bump');
  }
}

export function formatTime(t) {
  if (!isFinite(t) || t <= 0) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export { clamp };
