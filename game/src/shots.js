// APEX DRAFT — screenshot staging: deterministic scenes for the four hand-in
// images. Each scene builds a world from a fixed seed, places the field at
// the moment the brief asks for, settles it with a few autopilot steps so
// cones/particles/popups are real, then freezes. Same seed -> same frame.

import { RACE } from './config.js';
import { createWorld, startCountdown, stepRace, updatePositions, addPopup, spawnConfetti } from './world.js';
import { sampleAt } from './track.js';

function placeAtS(world, car, s, lateral, speed) {
  const p = sampleAt(world.track.center, s);
  car.x = p.x + p.nx * lateral;
  car.y = p.y + p.ny * lateral;
  car.heading = Math.atan2(p.ty, p.tx);
  car.vx = p.tx * speed;
  car.vy = p.ty * speed;
  car.speed = speed;
  car.s = p.s;
  car.idx = p.idx;
  car.lateral = lateral;
  car.dist = Math.abs(lateral);
  car.totalProgress = car.lapCount * world.track.length + car.s - world.track.length;
}

function settle(world, steps) {
  for (let i = 0; i < steps; i++) stepRace(world, null);
}

// 1-cover: title over a live Comet Ring race, lap 2, player drafting on the
// main straight with the whole circuit, tower, lap counter and finish line in frame.
function stageCover(seed) {
  const world = createWorld(0, 2, seed);
  world.autopilot = true;
  world.state = 'title';
  for (const car of world.cars) {
    car.lapCount = 2;
    car.lapStart = 11.9;
    car.bestLap = 11.9;
  }
  world.raceTime = 19.4;
  const s0 = 40;
  const spots = [
    { s: s0, lat: 2, v: 206 },        // player, tucked behind MARO
    { s: s0 + 118, lat: -8, v: 208 }, // VEX leads
    { s: s0 + 42, lat: 3, v: 204 },   // MARO — the draft target
    { s: s0 - 58, lat: -12, v: 200 }, // KODA
    { s: s0 - 116, lat: 10, v: 197 }, // JUNO
    { s: s0 - 176, lat: -4, v: 194 }, // RHEA
    { s: s0 - 238, lat: 13, v: 191 }, // TIBO
    { s: s0 - 300, lat: -11, v: 188 },// SABLE
  ];
  world.cars.forEach((car, i) => placeAtS(world, car, spots[i].s, spots[i].lat, spots[i].v));
  world.player.boostMeter = 62;
  settle(world, 26);
  // Normalize after the settle: lapCount must match each car's side of the
  // line (past it = lap 2, before it = lap 1) or positions invert.
  for (const car of world.cars) {
    car.lapCount = car.s < world.track.length / 2 ? 2 : 1;
    car.totalProgress = car.lapCount * world.track.length + car.s - world.track.length;
  }
  world.popups.length = 0;
  const maro = world.cars[2];
  placeAtS(world, world.player, maro.s - 40, maro.lateral, 204);
  world.player.lapCount = world.player.s < world.track.length / 2 ? 2 : 1;
  world.player.totalProgress = world.player.lapCount * world.track.length + world.player.s - world.track.length;
  world.player.boostMeter = 62;
  world.player.boosting = false;
  world.player.drafting = true;
  world.player.draftTarget = maro.index;
  addPopup(world, 'DRAFT!', world.player.x, world.player.y + 36, '#4cc9f0', 1.4);
  updatePositions(world);
  return world;
}

// 2-apex: player drifting through the Comet hairpin, clipping the glowing
// apex — popup up, smoke trailing, braking boards on entry, rival alongside.
function stageApex(seed) {
  const world = createWorld(0, 1, seed);
  world.autopilot = true;
  world.state = 'race';
  world.raceTime = 17.8;
  // Stage at the big right-hand hairpin: slow zone, apex far right, boards on entry.
  const zone = world.track.zones
    .filter((z) => z.targetSpeed < 152 && world.track.center.pts[z.apexIdx].x > 1000)
    .sort((a, b) => a.targetSpeed - b.targetSpeed)[0]
    || world.track.zones.reduce((a, b) => (b.targetSpeed < a.targetSpeed ? b : a));
  for (const car of world.cars) {
    car.lapCount = 2;
    car.lapStart = 11.9;
    car.bestLap = 11.6;
  }
  const apex = world.track.center.pts[zone.apexIdx];
  const p = world.player;
  p.x = zone.apexPoint.x;
  p.y = zone.apexPoint.y;
  p.heading = Math.atan2(apex.ty, apex.tx) + zone.inside * 0.42; // mid-drift angle
  const v = zone.targetSpeed * 0.96;
  p.vx = apex.tx * v;
  p.vy = apex.ty * v;
  p.speed = v;
  p.s = zone.apexS;
  p.idx = zone.apexIdx;
  p.lateral = zone.inside * (world.track.halfWidth - 9);
  p.dist = Math.abs(p.lateral);
  p.drifting = true;
  p.boostMeter = 47;
  p.totalProgress = p.lapCount * world.track.length + p.s - world.track.length;
  // Rival alongside on the outside; rest of the pack strung through the corner.
  placeAtS(world, world.cars[1], zone.apexS + 16, -zone.inside * 13, v + 6);
  placeAtS(world, world.cars[2], zone.apexS - 46, zone.inside * 6, v + 22);
  placeAtS(world, world.cars[3], zone.apexS - 96, -zone.inside * 8, v + 30);
  placeAtS(world, world.cars[4], zone.apexS + 120, 4, 168);
  placeAtS(world, world.cars[5], zone.apexS + 210, -6, 196);
  placeAtS(world, world.cars[6], zone.apexS - 170, 10, 205);
  placeAtS(world, world.cars[7], zone.apexS - 250, -12, 210);
  // Smoke trail + skid marks behind the drifting player.
  for (let i = 0; i < 16; i++) {
    const back = i * 7;
    world.particles.push({
      kind: 'smoke',
      x: p.x - apex.tx * back + (world.rng() - 0.5) * 5,
      y: p.y - apex.ty * back + (world.rng() - 0.5) * 5,
      vx: 0, vy: 0, life: 0.8, age: i * 0.03, size: 5 + i * 0.5,
    });
    world.skidmarks.push({ x: p.x - apex.tx * back, y: p.y - apex.ty * back, a: p.heading, life: 4, age: i * 0.05 });
  }
  zone.flashUntil = world.raceTime + world.stateTime + 2;
  addPopup(world, 'APEX +BOOST', p.x - 46, p.y - 34, '#7bf1a8', 1.6);
  updatePositions(world);
  return world;
}

// 3-start: the grid on the checkered straight, lights green, GO!, launch smoke.
function stageStart(seed) {
  const world = createWorld(0, 0, seed);
  world.autopilot = true;
  startCountdown(world);
  world.state = 'race';
  world.lights = 4;
  world.goFlash = 1.05;
  world.raceTime = 0.35;
  for (const car of world.cars) {
    car.lapCount = 1;
    car.lapStart = 0;
    const p = sampleAt(world.track.center, car.s);
    const v = 34 + (7 - car.index) * 3;
    car.vx = p.tx * v;
    car.vy = p.ty * v;
    car.speed = v;
    for (let i = 0; i < 6; i++) {
      world.particles.push({
        kind: 'smoke',
        x: car.x - Math.cos(car.heading) * 13 + (world.rng() - 0.5) * 7,
        y: car.y - Math.sin(car.heading) * 13 + (world.rng() - 0.5) * 7,
        vx: -Math.cos(car.heading) * 12, vy: -Math.sin(car.heading) * 12,
        life: 0.9, age: i * 0.04, size: 5 + i * 0.7,
      });
    }
  }
  updatePositions(world);
  return world;
}

// 4-finish: Harbor Hairpins, player P1 under the flag, results table, confetti.
// Runs a real autopilot race (rivals slightly detuned so the staged win is
// earned by the sim), then frames the crossing moment.
function stageFinish(seed) {
  const world = createWorld(1, 2, seed);
  world.autopilot = true;
  for (const car of world.cars) if (!car.isPlayer) car.skill *= 0.83;
  world.player.skill = 1.05; // staged win: the hero drives the race of their life
  startCountdown(world);
  world.state = 'race';
  world.lights = 4;
  let guard = 0;
  while (!world.results && guard < 60 * 240) {
    stepRace(world, null);
    guard++;
  }
  // Frame the crossing: player just past the line, field streaming behind.
  const L = world.track.length;
  placeAtS(world, world.player, 14, -3, 168);
  world.player.finished = true;
  const behind = [70, 130, 195, 265, 340, 420, 505];
  world.cars.slice(1).forEach((car, i) => {
    placeAtS(world, car, L - behind[i], (i % 2 ? -1 : 1) * (4 + i * 2), 150 - i * 6);
  });
  spawnConfetti(world);
  settle(world, 26);
  world.popups.length = 0;
  for (const z of world.track.zones) z.flashUntil = 0;
  return world;
}

export function stageShot(name, seed) {
  if (name === 'cover') return stageCover(seed);
  if (name === 'apex') return stageApex(seed);
  if (name === 'start') return stageStart(seed);
  if (name === 'finish') return stageFinish(seed);
  return stageCover(seed);
}

export { RACE };
