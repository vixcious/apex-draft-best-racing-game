// APEX DRAFT — car physics: velocity + heading + a capped-grip slide model.
// Steering rotates the nose; grip kills sideways velocity at a limited rate,
// so arriving at a corner too fast genuinely runs you wide onto the gravel.
// Drifting (Shift) loosens that grip on purpose: tighter rotation, smoke,
// faster boost charge. Also: slipstream detection and apex scoring.

import { PHYSICS, BOOST } from './config.js';
import { clamp, wrapAngle } from './random.js';
import { progressOf, surfaceAt, sampleAt } from './track.js';

export function makeCar(index, type, livery) {
  return {
    index,
    type,
    livery,
    isPlayer: index === 0,
    x: 0, y: 0, vx: 0, vy: 0, heading: 0,
    speed: 0, // forward speed (px/s), signed
    s: 0, idx: -1, lateral: 0, dist: 0, surface: 'asphalt',
    lapCount: 0, lapStart: 0, lapTimes: [], bestLap: Infinity,
    totalProgress: 0, position: index + 1,
    boostMeter: 0, boosting: false, drifting: false, drafting: false,
    draftTarget: -1,
    finished: false, finishTime: 0,
    apexHits: 0, lastApexZone: -1, lastApexLap: -1,
    scrapeTimer: 0, smokeTimer: 0,
    // AI personality (unused for the player)
    skill: 1, laneBias: 0, aggression: 0.5, mistakeTimer: 0, mistake: 0,
    input: { throttle: 0, brake: 0, steer: 0, drift: false, boost: false },
  };
}

export function placeOnGrid(car, track, slot) {
  const row = Math.floor(slot / 2);
  const lane = slot % 2 === 0 ? -1 : 1;
  const s = track.length - 42 - row * 30;
  const p = sampleAt(track.center, s);
  car.x = p.x + p.nx * lane * 15;
  car.y = p.y + p.ny * lane * 15;
  car.heading = Math.atan2(p.ty, p.tx);
  car.vx = 0; car.vy = 0; car.speed = 0;
  car.s = s; car.idx = p.idx; car.lateral = lane * 15; car.dist = 15;
  car.lapCount = 0; car.lapTimes = []; car.bestLap = Infinity;
  car.finished = false; car.finishTime = 0;
  car.boostMeter = 0; car.apexHits = 0; car.lastApexZone = -1; car.lastApexLap = -1;
  car.totalProgress = s - track.length;
}

// One physics step. `events` collects strings for audio/particles:
// 'scrape', 'wall', 'gravel', 'smoke', 'apex', 'draft-on', 'draft-off'.
export function stepCar(car, dt, track, field, events) {
  const input = car.input;
  const P = PHYSICS;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  // Decompose velocity into forward / lateral in the car's frame.
  let fwd = car.vx * fx + car.vy * fy;
  let lat = -car.vx * fy + car.vy * fx;
  const speedAbs = Math.abs(fwd);

  // Steering: authority fades with speed; drifting sharpens it.
  car.drifting = !!input.drift && speedAbs > 40 && Math.abs(input.steer) > 0.15;
  const speedT = clamp(speedAbs / car.type.topSpeed, 0, 1);
  let turn = (P.turnRate + (P.turnRateHigh - P.turnRate) * speedT) * car.type.turnMul;
  if (car.drifting) turn *= P.driftTurnBonus;
  const reverseSign = fwd < -2 ? -1 : 1;
  car.heading = wrapAngle(car.heading + input.steer * turn * reverseSign * dt * clamp(speedAbs / 26, 0, 1));

  // Engine / brake / reverse.
  const topSpeed = car.type.topSpeed + (car.boosting ? BOOST.topBonus : 0);
  if (input.throttle > 0) {
    const falloff = clamp(1 - fwd / (topSpeed * 1.12), 0.06, 1);
    fwd += P.accel * car.type.accelMul * input.throttle * falloff * dt;
  }
  if (input.brake > 0) {
    if (fwd > 4) fwd -= P.brake * input.brake * dt;
    else fwd = Math.max(fwd - P.accel * 0.55 * input.brake * dt, -P.reverseMax);
  }

  // Boost: spend meter for thrust (checked before the draft charge below).
  car.boosting = false;
  if (input.boost && car.boostMeter > 1 && fwd > 10) {
    car.boosting = true;
    car.boostMeter = Math.max(0, car.boostMeter - BOOST.drainPerSec * dt);
    fwd += BOOST.accel * car.type.boostMul * dt;
  }

  // Slipstream: a rival directly ahead pulls us up toward their speed and charges boost.
  const draft = slipstreamOf(car, field);
  const wasDrafting = car.drafting;
  car.drafting = draft !== null;
  car.draftTarget = draft ? draft.index : -1;
  if (draft) {
    if (fwd < draft.speed + 26) fwd += BOOST.draftAccel * dt;
    car.boostMeter = Math.min(BOOST.max, car.boostMeter + BOOST.draftPerSec * car.type.boostMul * dt);
    if (!wasDrafting && car.isPlayer) events.push('draft-on');
  } else if (wasDrafting && car.isPlayer) {
    events.push('draft-off');
  }

  // Drifting charges boost.
  if (car.drifting) {
    car.boostMeter = Math.min(BOOST.max, car.boostMeter + BOOST.driftPerSec * car.type.boostMul * dt);
    if (car.smokeTimer <= 0) { events.push('smoke'); car.smokeTimer = 0.03; }
  }
  car.smokeTimer -= dt;

  // Grip: kill lateral velocity at a capped rate — the understeer mechanism.
  const grip = (car.drifting ? P.driftGripAccel : P.gripAccel * car.type.gripMul);
  const kill = clamp(lat, -grip * dt, grip * dt);
  lat -= kill;

  // Drag + surface.
  let drag = P.drag + P.quadDrag * speedAbs;
  if (car.drifting) drag += P.driftDrag;
  if (car.surface === 'gravel') {
    drag += P.gravelDrag;
    if (fwd > P.gravelMax) fwd = Math.max(P.gravelMax, fwd - 320 * dt);
    if (speedAbs > 30 && car.smokeTimer <= 0) { events.push('dust'); car.smokeTimer = 0.05; }
  } else if (car.surface === 'grass') {
    drag += P.grassDrag;
    if (fwd > P.grassMax) fwd = Math.max(P.grassMax, fwd - 200 * dt);
  } else if (car.surface === 'kerb') {
    drag += P.kerbDrag;
  }
  const decay = Math.exp(-drag * dt);
  fwd *= decay;
  lat *= decay;
  if (input.throttle === 0 && input.brake === 0 && Math.abs(fwd) < 3) fwd = 0;

  // Recompose and integrate.
  const nfx = Math.cos(car.heading);
  const nfy = Math.sin(car.heading);
  car.vx = nfx * fwd - nfy * lat;
  car.vy = nfy * fwd + nfx * lat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = fwd;

  // Track position + surface + walls.
  const prog = progressOf(track.center, car.x, car.y, car.idx);
  car.s = prog.s; car.idx = prog.idx; car.lateral = prog.lateral; car.dist = prog.dist;
  car.surface = surfaceAt(track, prog);
  if (car.surface === 'wall') collideWalls(car, prog, track, events);

  // Apex scoring: pass close to the apex point at/under target speed.
  apexCheck(car, track, events);
}

// The rival whose slipstream cone we sit in, or null. Cone = directly behind
// them, within BOOST.draftRange px and BOOST.draftWidth px laterally.
export function slipstreamOf(car, field) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  let best = null;
  let bestDist = Infinity;
  for (const other of field) {
    if (other === car || other.finished) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * fx + dy * fy;
    if (ahead < 14 || ahead > BOOST.draftRange) continue;
    const side = Math.abs(-dx * fy + dy * fx);
    if (side > BOOST.draftWidth) continue;
    // The rival must be travelling roughly the same way.
    const align = Math.cos(other.heading) * fx + Math.sin(other.heading) * fy;
    if (align < 0.6) continue;
    const d = Math.hypot(dx, dy);
    if (d < bestDist) { bestDist = d; best = other; }
  }
  return best;
}

// Clean apex clip: near the glowing marker, at/under the corner's target speed.
export function apexCheck(car, track, events) {
  for (const zone of track.zones) {
    if (car.lastApexZone === zone.id && car.lastApexLap === car.lapCount) continue;
    const dS = Math.abs(((car.s - zone.apexS + track.length * 1.5) % track.length) - track.length * 0.5);
    if (dS > 30) continue;
    const dx = car.x - zone.apexPoint.x;
    const dy = car.y - zone.apexPoint.y;
    if (dx * dx + dy * dy > 27 * 27) continue;
    if (car.speed > zone.targetSpeed * 1.18 || car.speed < 30) continue;
    car.lastApexZone = zone.id;
    car.lastApexLap = car.lapCount;
    car.apexHits++;
    car.boostMeter = Math.min(BOOST.max, car.boostMeter + BOOST.apexGain * car.type.boostMul);
    zone.flashUntil = performanceNow() + 0.9;
    if (car.isPlayer) events.push('apex');
    return zone;
  }
  return null;
}

// Tire-stack barrier at halfWidth + 30: push back inside, reflect, scrub speed.
export function collideWalls(car, prog, track, events) {
  const limit = track.halfWidth + 30;
  const p = prog.sample;
  const sign = prog.lateral >= 0 ? 1 : -1;
  car.x = p.x + p.nx * sign * limit;
  car.y = p.y + p.ny * sign * limit;
  const vn = car.vx * p.nx * sign + car.vy * p.ny * sign;
  if (vn > 0) {
    car.vx -= (1 + PHYSICS.wallBounce) * vn * p.nx * sign;
    car.vy -= (1 + PHYSICS.wallBounce) * vn * p.ny * sign;
    car.vx *= PHYSICS.wallSpeedLoss;
    car.vy *= PHYSICS.wallSpeedLoss;
    if (car.scrapeTimer <= 0) { events.push('wall'); car.scrapeTimer = 0.25; }
  }
  car.scrapeTimer -= PHYSICS.step;
  car.surface = 'grass';
}

// Car-to-car: soft circle push-apart with a small speed exchange + sparks.
export function collideCars(a, b, events) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  const min = PHYSICS.carRadius * 2;
  if (d2 >= min * min || d2 === 0) return;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const push = (min - d) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = -rel * 0.55;
    a.vx -= nx * impulse; a.vy -= ny * impulse;
    b.vx += nx * impulse; b.vy += ny * impulse;
    if (Math.abs(rel) > 24) events.push('bump');
  }
}

let clockMs = 0;
export function setClock(ms) { clockMs = ms; }
function performanceNow() { return clockMs / 1000; }
