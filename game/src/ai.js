// APEX DRAFT — rival drivers: pure-pursuit steering on a racing line,
// braking against the curvature speed profile, opportunistic drafting,
// rubber-banding so the field stays one pack, and the odd human mistake.

import { BOOST } from './config.js';
import { clamp, wrapAngle } from './random.js';
import { sampleAt, allowedSpeedAt, nextZone } from './track.js';

// Where on the road this car wants to be: inside line for the coming corner,
// nudged by its own lane bias, shifted away from the car directly ahead.
export function racingLineTarget(car, track, field) {
  const look = 34 + Math.max(0, car.speed) * 0.42;
  const ahead = sampleAt(track.center, car.s + look);
  const { zone, dist } = nextZone(track, car.s);
  let offset = car.laneBias;
  if (zone && dist < 190) {
    // Aim for the apex: inside offset grows as the corner approaches.
    const t = clamp(1 - dist / 190, 0, 1);
    offset = offset * (1 - t) + zone.inside * (track.halfWidth - 11) * t;
  }
  offset += avoidRivals(car, field);
  offset = clamp(offset, -(track.halfWidth - 8), track.halfWidth - 8);
  return {
    x: ahead.x + ahead.nx * offset,
    y: ahead.y + ahead.ny * offset,
    offset,
  };
}

// Lateral shift away from a rival just ahead (overtake / don't rear-end).
export function avoidRivals(car, field) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  for (const other of field) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * fx + dy * fy;
    if (ahead < 8 || ahead > 52) continue;
    const side = -dx * fy + dy * fx;
    if (Math.abs(side) > 15) continue;
    return side >= 0 ? -13 : 13;
  }
  return 0;
}

// Rubber-band factor: behind the reference pace -> a little faster and braver;
// far ahead -> a touch slower. Keeps all 8 cars in one pack for 3 laps.
export function rubberBand(car, referenceProgress) {
  const gap = referenceProgress - car.totalProgress; // + = we are behind
  if (gap > 320) return { speed: 1.055, brake: 1.1 };
  if (gap > 150) return { speed: 1.03, brake: 1.05 };
  if (gap < -320) return { speed: 0.955, brake: 0.95 };
  if (gap < -150) return { speed: 0.975, brake: 0.98 };
  return { speed: 1, brake: 1 };
}

// Fill car.input for one step. `rng` is the world generator (mistakes are seeded).
export function driveAI(car, track, field, referenceProgress, rng, dt) {
  const input = car.input;
  const target = racingLineTarget(car, track, field);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const diff = wrapAngle(desired - car.heading);
  input.steer = clamp(diff * 2.4, -1, 1);

  // Speed: the curvature profile, scaled by skill + rubber band + mistakes.
  const band = rubberBand(car, referenceProgress);
  car.mistakeTimer -= dt;
  if (car.mistakeTimer <= 0) {
    car.mistakeTimer = 2.5 + rng() * 4;
    car.mistake = rng() < 0.16 ? 1.1 + rng() * 0.08 : 1; // occasional late brake
  }
  let allowed = allowedSpeedAt(track, car.s) * car.skill * band.speed * car.mistake;
  allowed = Math.min(allowed, car.type.topSpeed * band.speed + (car.boosting ? BOOST.topBonus : 0));

  // Draft-seek: tuck in behind a rival on a straight, then spend boost to pass.
  const draft = draftSeek(car, field);
  if (draft) {
    const side = clamp((draft.lateral - car.lateral) * 0.06, -0.5, 0.5);
    input.steer = clamp(input.steer + side, -1, 1);
    if (car.boostMeter > 55 && allowed > 190) input.boost = true;
  } else {
    input.boost = car.boostMeter > 82 && allowed > 205;
  }

  const err = allowed - car.speed;
  if (err > 4) { input.throttle = clamp(err / 40, 0.25, 1); input.brake = 0; }
  else if (err < -6) { input.throttle = 0; input.brake = clamp(-err / 60, 0.3, 1) * band.brake; }
  else { input.throttle = 0.35; input.brake = 0; }

  // Drift the tight ones when skilled and the angle demands it.
  const { zone, dist } = nextZone(track, car.s);
  input.drift = !!zone && dist < 26 && zone.targetSpeed < 125 && Math.abs(diff) > 0.32 && car.skill > 0.97;
  return input;
}

// The rival directly ahead worth drafting (same cone test as the physics).
export function draftSeek(car, field) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  for (const other of field) {
    if (other === car || other.finished) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * fx + dy * fy;
    if (ahead < 16 || ahead > BOOST.draftRange + 14) continue;
    const side = Math.abs(-dx * fy + dy * fx);
    if (side < BOOST.draftWidth + 6) return other;
  }
  return null;
}
