// APEX DRAFT — circuits: control points -> Catmull-Rom centerline -> corner zones.
// One system derives everything a corner needs from curvature alone: the apex
// point, the target speed, the 3-2-1 braking boards and the gravel trap. Two
// layouts (Comet Ring, Harbor Hairpins) run through the same machinery.

import { PHYSICS, BOOST } from './config.js';
import { clamp, wrapAngle } from './random.js';

export const TRACKS = [
  {
    id: 'comet',
    name: 'COMET RING',
    tag: 'Fast & flowing — one hairpin, long straights',
    halfWidth: 34,
    palette: {
      skyTop: '#2b2d5c', skyBottom: '#e76f51', infield: '#2f6b3a', infieldDark: '#265731',
      asphalt: '#3a3f4a', asphaltEdge: '#f4f1de', gravel: '#d9a05b', water: null,
      stand: '#f4a261', tree: '#1e4d2b', treeLight: '#3f9142',
    },
    // Clockwise loop. Control points start mid-straight so s=0 (start/finish
    // and the grid behind it) sits on the long bottom straight.
    points: [
      [680, 602], [950, 596], [1130, 558], [1202, 472], [1184, 388],
      [1082, 340], [905, 362], [762, 298], [642, 352], [502, 288], [382, 322],
      [284, 258], [232, 358], [242, 482], [302, 562], [420, 602],
    ],
  },
  {
    id: 'harbor',
    name: 'HARBOR HAIRPINS',
    tag: 'Tight & technical — two hairpins + a chicane',
    halfWidth: 32,
    palette: {
      skyTop: '#0b2a4a', skyBottom: '#2a9d8f', infield: '#14532d', infieldDark: '#0f4023',
      asphalt: '#333a45', asphaltEdge: '#caf0f8', gravel: '#c9a86a', water: '#1b6ca8',
      stand: '#90e0ef', tree: '#0d3b21', treeLight: '#2e7d4f',
    },
    points: [
      [710, 602], [1045, 590], [1168, 522], [1118, 430], [982, 452],
      [882, 380], [962, 298], [862, 218], [702, 260], [562, 198], [422, 252],
      [302, 198], [242, 300], [322, 392], [252, 482], [302, 562], [420, 602],
    ],
  },
];

const SAMPLES_PER_SEGMENT = 80;

// Closed Catmull-Rom through the control points, resampled to near-uniform spacing.
function buildCenterline(points) {
  const raw = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < SAMPLES_PER_SEGMENT; j++) {
      const t = j / SAMPLES_PER_SEGMENT;
      const t2 = t * t;
      const t3 = t2 * t;
      raw.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  // Cumulative arc length + tangents.
  const pts = [];
  let length = 0;
  for (let i = 0; i < raw.length; i++) {
    const [x, y] = raw[i];
    const [nx, ny] = raw[(i + 1) % raw.length];
    const seg = Math.hypot(nx - x, ny - y);
    pts.push({ x, y, s: length, seg });
    length += seg;
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 2 + pts.length) % pts.length];
    const b = pts[(i + 2) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const m = Math.hypot(dx, dy) || 1;
    pts[i].tx = dx / m;
    pts[i].ty = dy / m;
    pts[i].nx = -pts[i].ty;
    pts[i].ny = pts[i].tx;
  }
  // Curvature (rad/px, signed) from tangent swing over a ±10-sample window.
  const W = 10;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - W + pts.length) % pts.length];
    const b = pts[(i + W) % pts.length];
    const swing = wrapAngle(Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx));
    const span = (b.s - a.s + length) % length || 1;
    pts[i].curv = swing / span;
    const radius = Math.abs(pts[i].curv) > 1e-6 ? 1 / Math.abs(pts[i].curv) : 1e6;
    pts[i].vLimit = clamp(Math.sqrt(PHYSICS.latAccelForCorners * radius), 78, 240);
  }
  return { pts, length };
}

// Cluster high-curvature samples into corner zones with apexes and brake boards.
function cornerZonesFromCurvature(center) {
  const { pts, length } = center;
  const n = pts.length;
  const hot = pts.map((p) => p.vLimit < 205);
  const zones = [];
  let i = 0;
  while (i < n) {
    if (!hot[i]) { i++; continue; }
    let j = i;
    while (j < n && hot[j % n]) j++;
    // Zone = samples i..j-1 (may wrap; indices taken mod n).
    let apexIdx = i;
    let minV = Infinity;
    for (let k = i; k < j; k++) {
      if (pts[k % n].vLimit < minV) { minV = pts[k % n].vLimit; apexIdx = k % n; }
    }
    if (j - i >= 6) {
      const apex = pts[apexIdx];
      const inside = apex.curv > 0 ? 1 : -1; // turning left => inside is +normal side
      const apexPoint = {
        x: apex.x + apex.nx * inside * (0), // filled below with track half width
        y: apex.y + apex.ny * inside * (0),
        inside,
      };
      const targetSpeed = clamp(minV, 82, 200);
      // Braking distance from a typical approach speed.
      const approach = 225;
      const brakeDist = clamp((approach * approach - targetSpeed * targetSpeed) / (2 * PHYSICS.brake * 0.8), 55, 240);
      zones.push({
        id: zones.length,
        startS: pts[i % n].s,
        apexS: apex.s,
        endS: pts[(j - 1) % n].s,
        apexIdx,
        targetSpeed,
        inside,
        apexPoint,
        brakeBoards: [3, 2, 1].map((num, bi) => ({
          num,
          s: (apex.s - brakeDist * (1 - bi * 0.34) + length) % length,
        })),
        gravel: null, // filled below
      });
    }
    i = j;
  }
  return zones;
}

export function buildTrack(def) {
  const center = buildCenterline(def.points);
  const zones = cornerZonesFromCurvature(center);
  const hw = def.halfWidth;
  for (const z of zones) {
    const apex = center.pts[z.apexIdx];
    z.apexPoint.x = apex.x + apex.nx * z.inside * (hw - 9);
    z.apexPoint.y = apex.y + apex.ny * z.inside * (hw - 9);
    // Gravel trap on the outside of the apex — where running wide ends up.
    // Only genuinely slow corners get one; fast sweepers keep grass runoff.
    z.gravel = z.targetSpeed < 152 ? {
      x: apex.x - apex.nx * z.inside * (hw + 20),
      y: apex.y - apex.ny * z.inside * (hw + 20),
      rx: 52, ry: 30,
      angle: Math.atan2(apex.ty, apex.tx),
    } : null;
    for (const b of z.brakeBoards) {
      const p = sampleAt(center, b.s);
      b.x = p.x - p.nx * z.inside * (hw + 13);
      b.y = p.y - p.ny * z.inside * (hw + 13);
      b.angle = Math.atan2(p.ty, p.tx);
    }
  }
  return { def, center, zones, length: center.length, halfWidth: hw };
}

// Interpolated centerline sample at arc length s (wraps).
export function sampleAt(center, s) {
  const { pts, length } = center;
  const wrapped = ((s % length) + length) % length;
  // Binary search for the segment containing wrapped.
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].s <= wrapped) lo = mid; else hi = mid - 1;
  }
  const a = pts[lo];
  const b = pts[(lo + 1) % pts.length];
  const t = a.seg > 0 ? (wrapped - a.s) / a.seg : 0;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    tx: a.tx, ty: a.ty, nx: a.nx, ny: a.ny,
    curv: a.curv, vLimit: a.vLimit, idx: lo, s: wrapped,
  };
}

// Nearest centerline sample to (x, y). With a hint index, searches a window
// around it (cars move a few px per step); without one, scans everything.
export function progressOf(center, x, y, hintIdx = -1) {
  const { pts, length } = center;
  const n = pts.length;
  let best = -1;
  let bestD2 = Infinity;
  const scan = (from, to) => {
    for (let k = from; k <= to; k++) {
      const p = pts[((k % n) + n) % n];
      const d2 = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d2 < bestD2) { bestD2 = d2; best = ((k % n) + n) % n; }
    }
  };
  if (hintIdx >= 0) scan(hintIdx - 70, hintIdx + 70);
  else scan(0, n - 1);
  const p = pts[best];
  const dist = Math.sqrt(bestD2);
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny; // signed: + = left of travel
  return { s: p.s, idx: best, dist, lateral, sample: p, length };
}

// What is under the car: 'asphalt' | 'kerb' | 'gravel' | 'grass' | 'wall'.
export function surfaceAt(track, prog) {
  const hw = track.halfWidth;
  if (prog.dist <= hw - 3) return 'asphalt';
  if (prog.dist <= hw + 7) return 'kerb';
  for (const z of track.zones) {
    const g = z.gravel;
    if (!g) continue;
    const dx = prog.sample.x + prog.sample.nx * prog.lateral - g.x;
    const dy = prog.sample.y + prog.sample.ny * prog.lateral - g.y;
    const cos = Math.cos(-g.angle);
    const sin = Math.sin(-g.angle);
    const ex = (dx * cos - dy * sin) / g.rx;
    const ey = (dx * sin + dy * cos) / g.ry;
    if (ex * ex + ey * ey <= 1.15) return 'gravel';
  }
  if (prog.dist <= hw + 30) return 'grass';
  return 'wall';
}

// The speed a car may carry at arc length s given braking distance to every
// slower sample ahead — the profile the AI brakes against.
export function allowedSpeedAt(track, s, brake = PHYSICS.brake) {
  const { center, length } = track;
  let allowed = 245;
  const here = sampleAt(center, s);
  allowed = Math.min(allowed, here.vLimit + 18);
  for (let d = 14; d <= 260; d += 14) {
    const ahead = sampleAt(center, s + d);
    const v = Math.sqrt(ahead.vLimit * ahead.vLimit + 2 * brake * 0.82 * d);
    if (v < allowed) allowed = v;
  }
  void length;
  return allowed;
}

// Next corner zone whose apex is still ahead of s (wraps). Returns {zone, dist}.
export function nextZone(track, s) {
  let best = null;
  let bestDist = Infinity;
  for (const z of track.zones) {
    const d = (z.apexS - s + track.length) % track.length;
    if (d < bestDist) { bestDist = d; best = z; }
  }
  return { zone: best, dist: bestDist };
}

export { BOOST };
