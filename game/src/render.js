// APEX DRAFT — all drawing: the pre-rendered circuit (asphalt ribbon, kerbs,
// gravel traps, brake boards, grandstands, trees), cars by silhouette and
// livery, slipstream cones, particles, the HUD (position tower, lap counter,
// speed readout, boost meter), and the title / countdown / results screens.
// The interface stays off the road: tower left, timing top, boost bottom.

import { CANVAS, RACE, CAR_TYPES, PHYSICS, BOOST } from './config.js';
import { clamp } from './random.js';
import { sampleAt, TRACKS } from './track.js';
import { titleButtons } from './input.js';
import { formatTime } from './world.js';

const FONT = '"Arial Black", Arial, sans-serif';
const FONT_BODY = 'Arial, sans-serif';

// ---- circuit pre-render ------------------------------------------------------

export function buildTrackCanvas(track) {
  const c = document.createElement('canvas');
  c.width = CANVAS.width;
  c.height = CANVAS.height;
  const g = c.getContext('2d');
  const pal = track.def.palette;
  const { pts } = track.center;
  const hw = track.halfWidth;

  // Backdrop: sunset/dusk gradient frame + infield grass.
  const grad = g.createLinearGradient(0, 0, 0, CANVAS.height);
  grad.addColorStop(0, pal.skyTop);
  grad.addColorStop(1, pal.skyBottom);
  g.fillStyle = grad;
  g.fillRect(0, 0, CANVAS.width, CANVAS.height);
  g.fillStyle = pal.infield;
  g.fillRect(150, 58, CANVAS.width - 168, CANVAS.height - 76);
  // Mow stripes on the infield.
  g.fillStyle = pal.infieldDark;
  for (let x = 150; x < CANVAS.width - 18; x += 90) g.fillRect(x, 58, 45, CANVAS.height - 76);
  if (pal.water) {
    g.fillStyle = pal.water;
    g.beginPath();
    g.ellipse(690, 360, 250, 120, 0.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.beginPath();
    g.ellipse(640, 330, 150, 46, 0.2, 0, Math.PI * 2);
    g.fill();
  }

  const path = () => {
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.closePath();
  };

  // Gravel traps (under everything road-like).
  for (const z of track.zones) {
    const gv = z.gravel;
    if (!gv) continue;
    g.save();
    g.translate(gv.x, gv.y);
    g.rotate(gv.angle);
    g.fillStyle = pal.gravel;
    g.beginPath();
    g.ellipse(0, 0, gv.rx, gv.ry, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 2;
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.10)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      const y = -18 + i * 4.5;
      g.beginPath();
      g.moveTo(-gv.rx + 8, y);
      g.lineTo(gv.rx - 8, y + 3);
      g.stroke();
    }
    g.restore();
  }

  // Kerbs: red/white dashes wider than the asphalt, then the asphalt itself.
  g.lineJoin = 'round';
  g.lineCap = 'round';
  path();
  g.strokeStyle = '#e63946';
  g.lineWidth = hw * 2 + 19;
  g.setLineDash([24, 24]);
  g.stroke();
  path();
  g.strokeStyle = '#f8f9fa';
  g.lineWidth = hw * 2 + 19;
  g.lineDashOffset = 24;
  g.stroke();
  g.setLineDash([]);
  g.lineDashOffset = 0;
  path();
  g.strokeStyle = pal.asphalt;
  g.lineWidth = hw * 2;
  g.stroke();
  // Asphalt shading: darker center wear + white edge lines.
  path();
  g.strokeStyle = 'rgba(0,0,0,0.14)';
  g.lineWidth = hw * 1.1;
  g.stroke();
  for (const side of [-1, 1]) {
    g.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const p = pts[i % pts.length];
      const x = p.x + p.nx * side * (hw - 3);
      const y = p.y + p.ny * side * (hw - 3);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.strokeStyle = pal.asphaltEdge;
    g.lineWidth = 2.4;
    g.stroke();
  }

  // Start/finish checker band at s=0.
  const start = sampleAt(track.center, 0);
  g.save();
  g.translate(start.x, start.y);
  g.rotate(Math.atan2(start.ty, start.tx));
  const cell = 8.5;
  for (let r = 0; r < 2; r++) {
    for (let col = -4; col < 4; col++) {
      g.fillStyle = (r + col) % 2 === 0 ? '#111' : '#fff';
      g.fillRect(r * cell - cell, col * cell, cell, cell);
    }
  }
  g.restore();

  // Brake boards (3-2-1) on the outside of every corner entry.
  for (const z of track.zones) {
    for (const b of z.brakeBoards) {
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.angle);
      g.fillStyle = '#f8f9fa';
      g.fillRect(-8, -8, 16, 16);
      g.strokeStyle = '#111';
      g.lineWidth = 1.6;
      g.strokeRect(-8, -8, 16, 16);
      g.fillStyle = '#111';
      g.font = `900 12px ${FONT_BODY}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(b.num), 0, 1);
      g.restore();
    }
  }

  drawScenery(g, track);
  return c;
}

function drawScenery(g, track) {
  const pal = track.def.palette;
  const { pts } = track.center;
  const nearTrack = (x, y, d) => pts.some((p) => (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) < d * d);
  // Deterministic pseudo-random scenery (fixed pattern, not the race RNG).
  let seed = track.def.id === 'comet' ? 12345 : 67890;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 90; i++) {
    const x = 180 + rnd() * 1040;
    const y = 80 + rnd() * 580;
    if (nearTrack(x, y, track.halfWidth + 34)) continue;
    g.fillStyle = pal.tree;
    g.beginPath();
    g.arc(x, y, 9 + rnd() * 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = pal.treeLight;
    g.beginPath();
    g.arc(x - 3, y - 3, 5 + rnd() * 4, 0, Math.PI * 2);
    g.fill();
  }
  // Grandstand along the start straight, clear of the boost panel.
  const s0 = sampleAt(track.center, track.length - 420);
  g.save();
  g.translate(s0.x, s0.y + track.halfWidth + 40);
  g.fillStyle = pal.stand;
  g.fillRect(-120, -10, 240, 20);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let x = -116; x < 116; x += 9) g.fillRect(x, -6, 5, 5);
  g.fillStyle = '#111';
  g.font = `900 13px ${FONT_BODY}`;
  g.textAlign = 'center';
  g.fillText('APEX DRAFT GRAND PRIX', 0, 22);
  g.restore();
  // Tire stacks guarding the gravel traps: dark rings with pale centers.
  for (const z of track.zones) {
    if (!z.gravel) continue;
    const gv = z.gravel;
    for (let i = -2; i <= 2; i++) {
      const x = gv.x + Math.cos(gv.angle) * i * 17;
      const y = gv.y + Math.sin(gv.angle) * i * 17;
      g.fillStyle = '#1b1e24';
      g.beginPath();
      g.arc(x, y, 7.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#454c5a';
      g.beginPath();
      g.arc(x, y, 3.4, 0, Math.PI * 2);
      g.fill();
    }
  }
}

// ---- per-frame drawing ---------------------------------------------------------

export function drawFrame(ctx, world, trackCanvas, ui) {
  ctx.drawImage(trackCanvas, 0, 0);
  drawSkidmarks(ctx, world);
  drawApexMarkers(ctx, world);
  drawSlipstreams(ctx, world);
  for (const car of world.cars) drawCar(ctx, car, world);
  drawParticles(ctx, world);
  drawPopups(ctx, world);
  drawHUD(ctx, world, ui);
  if (world.state === 'title') drawTitle(ctx, world, ui);
  if (world.state === 'countdown') drawCountdown(ctx, world);
  if (world.state === 'race' && world.goFlash > 0) drawGo(ctx, world);
  if (world.state === 'pause') drawPause(ctx);
  if (world.state === 'finish') drawFinish(ctx, world);
  if (ui.muted) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(CANVAS.width - 120, CANVAS.height - 34, 112, 26);
    ctx.fillStyle = '#fff';
    ctx.font = `700 13px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.fillText('MUTED (M)', CANVAS.width - 64, CANVAS.height - 16);
  }
}

function drawSkidmarks(ctx, world) {
  ctx.fillStyle = 'rgba(10,10,12,0.5)';
  for (const s of world.skidmarks) {
    ctx.save();
    ctx.globalAlpha = 0.55 * (1 - s.age / s.life);
    ctx.translate(s.x, s.y);
    ctx.rotate(s.a);
    ctx.fillRect(-6, -1.4, 12, 2.8);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawApexMarkers(ctx, world) {
  const t = world.raceTime + world.stateTime;
  for (const z of world.track.zones) {
    const p = z.apexPoint;
    const flash = z.flashUntil && t < z.flashUntil;
    const pulse = 1 + Math.sin(t * 5 + z.id) * 0.12;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = flash ? '#7bf1a8' : '#ffd23f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 11 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = flash ? '#7bf1a8' : '#ffd23f';
    ctx.beginPath();
    ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
    ctx.fill();
    // Chevron pointing through the corner.
    const apex = world.track.center.pts[z.apexIdx];
    ctx.rotate(Math.atan2(apex.ty, apex.tx));
    ctx.strokeStyle = flash ? '#7bf1a8' : 'rgba(255,210,63,0.85)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(13, -6);
    ctx.lineTo(19, 0);
    ctx.lineTo(13, 6);
    ctx.stroke();
    ctx.restore();
  }
}

function drawSlipstreams(ctx, world) {
  for (const car of world.cars) {
    const fx = Math.cos(car.heading);
    const fy = Math.sin(car.heading);
    const bx = car.x - fx * 13;
    const by = car.y - fy * 13;
    const active = world.cars.some((c) => c.draftTarget === car.index && c.drafting);
    ctx.save();
    ctx.fillStyle = active ? 'rgba(76,201,240,0.34)' : 'rgba(180,225,255,0.13)';
    ctx.beginPath();
    ctx.moveTo(bx - fy * 5, by + fx * 5);
    ctx.lineTo(bx - fx * BOOST.draftRange - fy * (BOOST.draftWidth + 4), by - fy * BOOST.draftRange + fx * (BOOST.draftWidth + 4));
    ctx.lineTo(bx - fx * BOOST.draftRange + fy * (BOOST.draftWidth + 4), by - fy * BOOST.draftRange - fx * (BOOST.draftWidth + 4));
    ctx.lineTo(bx + fy * 5, by - fx * 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawCar(ctx, car, world) {
  const liv = car.livery;
  ctx.save();
  ctx.translate(car.x, car.y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(2, 3, 15, 8, car.heading, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(car.heading);

  const shape = car.type.shape;
  const len = shape === 'longnose' ? 30 : shape === 'wedge' ? 25 : 27;
  const wid = shape === 'widewing' ? 14.5 : 13;
  // Wheels.
  ctx.fillStyle = '#14161a';
  const ww = shape === 'widewing' ? 6.4 : 5.2;
  for (const [wx, wy] of [[len * 0.32, -wid * 0.62], [len * 0.32, wid * 0.62], [-len * 0.34, -wid * 0.62], [-len * 0.34, wid * 0.62]]) {
    ctx.fillRect(wx - 4, wy - ww / 2, 8, ww);
  }
  // Rear wing.
  ctx.fillStyle = liv.stripe;
  const wingW = shape === 'widewing' ? wid * 1.35 : shape === 'longnose' ? wid * 0.95 : wid * 1.1;
  ctx.fillRect(-len * 0.52, -wingW / 2, 4.5, wingW);
  // Body: tapered nose to wide tail.
  ctx.fillStyle = liv.body;
  ctx.beginPath();
  ctx.moveTo(len * 0.55, 0);
  ctx.lineTo(len * 0.18, -wid * 0.32);
  ctx.lineTo(-len * 0.1, -wid * 0.5);
  ctx.lineTo(-len * 0.44, -wid * 0.5);
  ctx.lineTo(-len * 0.44, wid * 0.5);
  ctx.lineTo(-len * 0.1, wid * 0.5);
  ctx.lineTo(len * 0.18, wid * 0.32);
  ctx.closePath();
  ctx.fill();
  // Front wing.
  ctx.fillStyle = liv.stripe;
  ctx.fillRect(len * 0.44, -wid * 0.55, 3.6, wid * 1.1);
  // Stripe + cockpit.
  ctx.fillStyle = liv.stripe;
  ctx.fillRect(-len * 0.4, -1.8, len * 0.78, 3.6);
  ctx.fillStyle = '#14161a';
  ctx.beginPath();
  ctx.arc(-len * 0.05, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = liv.accent;
  ctx.beginPath();
  ctx.arc(-len * 0.05, 0, 1.8, 0, Math.PI * 2);
  ctx.fill();
  // Boost flame (fixed length: screenshot frames must be byte-reproducible).
  if (car.boosting) {
    ctx.fillStyle = '#ff8500';
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, -3);
    ctx.lineTo(-len * 0.5 - 14, 0);
    ctx.lineTo(-len * 0.5, 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, -1.6);
    ctx.lineTo(-len * 0.5 - 7, 0);
    ctx.lineTo(-len * 0.5, 1.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Player marker: bouncing arrow + name.
  if (car.isPlayer) {
    const bob = Math.sin((world.raceTime + world.stateTime) * 6) * 2.4;
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(car.x - 7, car.y - 26 + bob);
    ctx.lineTo(car.x + 7, car.y - 26 + bob);
    ctx.lineTo(car.x, car.y - 17 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.font = `900 11px ${FONT_BODY}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('YOU', car.x, car.y - 30 + bob);
    ctx.fillText('YOU', car.x, car.y - 30 + bob);
  }
}

function drawParticles(ctx, world) {
  for (const p of world.particles) {
    const t = 1 - p.age / p.life;
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(230,230,235,${0.4 * t})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'dust') {
      ctx.fillStyle = `rgba(217,160,91,${0.5 * t})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'flame') {
      ctx.fillStyle = `rgba(255,133,0,${0.75 * t})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * t + 1, 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.fillStyle = `rgba(255,210,63,${t})`;
      ctx.fillRect(p.x - 1.4, p.y - 1.4, 2.8, 2.8);
    } else if (p.kind === 'streak') {
      ctx.strokeStyle = `rgba(255,255,255,${0.5 * t})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
      ctx.stroke();
    } else if (p.kind === 'confetti') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.globalAlpha = Math.min(1, t * 2);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
}

function drawPopups(ctx, world) {
  ctx.textAlign = 'center';
  for (const p of world.popups) {
    const t = p.age / p.life;
    ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    ctx.font = `900 21px ${FONT}`;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 4;
    ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}

// ---- HUD ----------------------------------------------------------------------

function panel(ctx, x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(10,12,20,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawHUD(ctx, world, ui) {
  const p = world.player;
  // Position tower (left).
  panel(ctx, 10, 66, 132, 8 * 27 + 34);
  ctx.font = `900 15px ${FONT}`;
  ctx.fillStyle = '#ffd23f';
  ctx.textAlign = 'left';
  ctx.fillText('POSITIONS', 20, 88);
  const sorted = [...world.cars].sort((a, b) => a.position - b.position);
  sorted.forEach((car, i) => {
    const y = 100 + i * 27;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(255,210,63,0.22)';
      ctx.fillRect(14, y - 3, 124, 24);
    }
    ctx.fillStyle = car.livery.body;
    ctx.fillRect(20, y + 2, 13, 13);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.strokeRect(20, y + 2, 13, 13);
    ctx.font = `900 14px ${FONT_BODY}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(`P${car.position} ${car.livery.name}`, 40, y + 13);
    if (car.finished) {
      ctx.font = `700 10px ${FONT_BODY}`;
      ctx.fillStyle = '#7bf1a8';
      ctx.fillText('FIN', 112, y + 13);
    }
  });

  // Lap + timer (top center; drops below the title banner on the title screen).
  const lapY = world.state === 'title' ? 134 : 8;
  panel(ctx, 500, lapY, 280, 62);
  ctx.textAlign = 'center';
  ctx.font = `900 30px ${FONT}`;
  ctx.fillStyle = '#fff';
  const lapDisplay = clamp(Math.max(1, p.lapCount), 1, RACE.laps);
  ctx.fillText(`LAP ${lapDisplay}/${RACE.laps}`, 640, lapY + 32);
  ctx.font = `700 14px ${FONT_BODY}`;
  ctx.fillStyle = '#cfd8dc';
  const best = p.bestLap === Infinity ? '--:--.-' : formatTime(p.bestLap);
  ctx.fillText(`${formatTime(world.raceTime)}   BEST ${best}`, 640, lapY + 53);

  // Speed + player position (top right).
  panel(ctx, 1012, 8, 260, 84);
  const kmh = Math.round(Math.abs(p.speed) * PHYSICS.kmhPerPx);
  ctx.textAlign = 'right';
  ctx.font = `900 44px ${FONT}`;
  ctx.fillStyle = p.boosting ? '#ff8500' : '#fff';
  ctx.fillText(`${kmh}`, 1180, 52);
  ctx.font = `900 16px ${FONT}`;
  ctx.fillStyle = '#cfd8dc';
  ctx.fillText('km/h', 1262, 52);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(1024, 62, 236, 8);
  ctx.fillStyle = p.boosting ? '#ff8500' : '#4cc9f0';
  ctx.fillRect(1024, 62, 236 * clamp(Math.abs(p.speed) / (p.type.topSpeed + BOOST.topBonus), 0, 1), 8);
  ctx.textAlign = 'left';
  ctx.font = `900 26px ${FONT}`;
  ctx.fillStyle = '#ffd23f';
  ctx.fillText(`P${p.position}`, 1024, 44);

  // Boost meter (bottom center).
  panel(ctx, 430, 664, 420, 46);
  ctx.textAlign = 'left';
  ctx.font = `900 14px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('BOOST', 446, 692);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(516, 678, 250, 16);
  const full = p.boostMeter >= BOOST.max - 0.5;
  const flash = full && Math.sin((world.raceTime + world.stateTime) * 10) > 0;
  ctx.fillStyle = p.boosting ? '#ff8500' : flash ? '#ffe66d' : '#ffd23f';
  ctx.fillRect(516, 678, 250 * clamp(p.boostMeter / BOOST.max, 0, 1), 16);
  ctx.font = `700 12px ${FONT_BODY}`;
  ctx.fillStyle = '#cfd8dc';
  ctx.fillText('[SPACE]', 776, 692);
  if (p.drafting) {
    ctx.font = `900 15px ${FONT}`;
    ctx.fillStyle = '#4cc9f0';
    ctx.fillText('DRAFT', 446, 660);
  }
  if (p.drifting) {
    ctx.font = `900 15px ${FONT}`;
    ctx.fillStyle = '#f72585';
    ctx.fillText('DRIFT', 516, 660);
  }
  void ui;
}

// ---- screens --------------------------------------------------------------------

function drawTitle(ctx, world, ui) {
  // Title banner over the live attract race — kept in the top strip so the
  // whole circuit, tower and HUD stay readable in the cover frame.
  ctx.fillStyle = 'rgba(8,10,18,0.5)';
  ctx.fillRect(0, 0, CANVAS.width, 126);
  ctx.textAlign = 'center';
  ctx.font = `900 56px ${FONT}`;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 7;
  ctx.strokeText('APEX DRAFT', 640, 58);
  ctx.fillStyle = '#ffd23f';
  ctx.fillText('APEX DRAFT', 640, 58);
  ctx.font = `900 17px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('BRAKE FOR THE APEX · DRAFT FOR THE BOOST · SPEND IT ON THE STRAIGHT', 640, 88);
  ctx.font = `700 13px ${FONT_BODY}`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText('◀ ▶ pick car · ▲ ▼ pick track · ENTER start · ↑↓←→ drive · SHIFT drift · SPACE boost · P pause · R restart', 640, 112);

  const buttons = titleButtons();
  // Car cards over the infield.
  buttons.cars.forEach((b, i) => {
    const car = CAR_TYPES[i];
    const selected = ui.playerTypeIndex === i;
    panel(ctx, b.x, b.y, b.w, b.h, selected ? 0.94 : 0.78);
    if (selected) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 9);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.font = `900 16px ${FONT}`;
    ctx.fillStyle = selected ? '#ffd23f' : '#fff';
    ctx.fillText(car.name, b.x + 11, b.y + 23);
    ctx.font = `700 10.5px ${FONT_BODY}`;
    ctx.fillStyle = '#cfd8dc';
    ctx.fillText(car.tag, b.x + 11, b.y + 38);
    const bars = [['SPD', car.stats.speed], ['GRP', car.stats.grip], ['BST', car.stats.boost]];
    bars.forEach(([label, v], bi) => {
      const y = b.y + 47 + bi * 13;
      ctx.font = `900 10px ${FONT_BODY}`;
      ctx.fillStyle = '#fff';
      ctx.fillText(label, b.x + 11, y + 8);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(b.x + 43, y, 112, 7);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(b.x + 43, y, 11.2 * v, 7);
    });
  });

  // Track pills flanking the start button.
  buttons.tracks.forEach((b, i) => {
    const selected = ui.trackIndex === i;
    panel(ctx, b.x, b.y, b.w, b.h, selected ? 0.94 : 0.78);
    if (selected) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 9);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.font = `900 14px ${FONT}`;
    ctx.fillStyle = selected ? '#ffd23f' : '#fff';
    ctx.fillText(TRACKS[i].name, b.x + b.w / 2, b.y + 21);
    ctx.font = `700 10.5px ${FONT_BODY}`;
    ctx.fillStyle = '#cfd8dc';
    ctx.fillText(selected ? '● SELECTED CIRCUIT' : '○ click to select', b.x + b.w / 2, b.y + 37);
  });

  // Start button.
  const s = buttons.start;
  ctx.fillStyle = '#e63946';
  ctx.beginPath();
  ctx.roundRect(s.x, s.y, s.w, s.h, 11);
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = `900 25px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('START RACE', s.x + s.w / 2, s.y + 33);
}

function drawCountdown(ctx, world) {
  panel(ctx, 530, 120, 220, 92);
  for (let i = 0; i < RACE.countdownLights; i++) {
    ctx.fillStyle = world.lights > i ? '#e63946' : 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(585 + i * 55, 162, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.font = `900 17px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('ON THE GRID…', 640, 202);
}

function drawGo(ctx, world) {
  // Light gantry gone green, plus the GO! call.
  panel(ctx, 530, 120, 220, 92);
  for (let i = 0; i < RACE.countdownLights; i++) {
    ctx.fillStyle = '#2ecc71';
    ctx.beginPath();
    ctx.arc(585 + i * 55, 162, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.font = `900 17px ${FONT}`;
  ctx.fillStyle = '#7bf1a8';
  ctx.fillText('LIGHTS OUT!', 640, 202);
  ctx.globalAlpha = clamp(world.goFlash, 0, 1);
  ctx.font = `900 84px ${FONT}`;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 9;
  ctx.strokeText('GO!', 640, 300);
  ctx.fillStyle = '#7bf1a8';
  ctx.fillText('GO!', 640, 300);
  ctx.globalAlpha = 1;
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(8,10,18,0.62)';
  ctx.fillRect(0, 0, CANVAS.width, CANVAS.height);
  ctx.textAlign = 'center';
  ctx.font = `900 52px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.fillText('PAUSED', 640, 330);
  ctx.font = `700 17px ${FONT_BODY}`;
  ctx.fillStyle = '#cfd8dc';
  ctx.fillText('P / ESC resume · R restart · M mute', 640, 366);
}

function drawFinish(ctx, world) {
  // Checkered flag banner.
  ctx.save();
  ctx.translate(640, 118);
  ctx.rotate(-0.06);
  const cell = 13;
  for (let r = 0; r < 4; r++) {
    for (let cIdx = -9; cIdx < 9; cIdx++) {
      ctx.fillStyle = (r + cIdx) % 2 === 0 ? '#111' : '#fff';
      ctx.fillRect(cIdx * cell, r * cell - 26, cell, cell);
    }
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.font = `900 46px ${FONT}`;
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 7;
  ctx.strokeText(`P${world.player.position} — FINISH!`, 640, 208);
  ctx.fillStyle = '#ffd23f';
  ctx.fillText(`P${world.player.position} — FINISH!`, 640, 208);

  const rows = world.results || [];
  panel(ctx, 330, 232, 620, 92 + rows.length * 34, 0.88);
  ctx.font = `900 16px ${FONT}`;
  ctx.fillStyle = '#ffd23f';
  ctx.textAlign = 'left';
  ctx.fillText('POS', 356, 262);
  ctx.fillText('DRIVER', 420, 262);
  ctx.fillText('TOTAL', 620, 262);
  ctx.fillText('BEST LAP', 740, 262);
  ctx.fillText('APEX', 880, 262);
  rows.forEach((r, i) => {
    const y = 292 + i * 34;
    if (r.isPlayer) {
      ctx.fillStyle = 'rgba(255,210,63,0.2)';
      ctx.fillRect(342, y - 20, 596, 30);
    }
    ctx.fillStyle = r.color;
    ctx.fillRect(356, y - 13, 15, 15);
    ctx.font = `900 17px ${FONT_BODY}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(`P${r.position}`, 380, y);
    ctx.fillText(r.name, 430, y);
    ctx.fillText(formatTime(r.totalTime), 620, y);
    ctx.fillText(formatTime(r.bestLap), 740, y);
    ctx.fillText(`×${r.apexHits}`, 880, y);
  });
  ctx.textAlign = 'center';
  ctx.font = `900 18px ${FONT}`;
  ctx.fillStyle = '#ffd23f';
  ctx.fillText('R — RACE AGAIN · ENTER — TITLE', 640, 232 + 92 + rows.length * 34 - 16);
}
