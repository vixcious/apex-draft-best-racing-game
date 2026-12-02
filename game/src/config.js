// APEX DRAFT — static configuration: canvas, race rules, car types, liveries, physics constants.
// Everything tunable lives here so the rest of the source reads as behaviour, not magic numbers.

export const CANVAS = { width: 1280, height: 720 };

export const RACE = {
  laps: 3,
  fieldSize: 8, // player + 7 AI rivals
  countdownLights: 3, // red lights, then green
  lightInterval: 0.65, // seconds between lights
  gridRowGap: 30, // px between grid rows behind the start line
  gridLaneGap: 15, // px lateral offset of the two grid columns
};

export const PHYSICS = {
  step: 1 / 60, // fixed simulation step (seconds)
  accel: 165, // px/s^2 engine force at full throttle
  brake: 300, // px/s^2 braking force
  reverseMax: 55, // px/s top reverse speed
  drag: 0.32, // exponential velocity decay per second (rolling + aero)
  quadDrag: 0.00055, // quadratic aero drag coefficient
  gripAccel: 350, // px/s^2 lateral grip: how fast sideways velocity is killed
  driftGripAccel: 115, // lateral grip while drifting (Shift) — the rear breaks loose
  driftDrag: 0.55, // extra drag while drifting
  turnRate: 2.9, // rad/s steering authority at low speed
  turnRateHigh: 1.55, // rad/s steering authority at top speed
  driftTurnBonus: 1.35, // steering multiplier while drifting
  latAccelForCorners: 270, // px/s^2 lateral budget used to derive corner target speeds
  gravelDrag: 2.6, // velocity decay per second on gravel
  gravelMax: 85, // px/s speed cap on gravel
  grassDrag: 1.5,
  grassMax: 130,
  kerbDrag: 0.15,
  wallBounce: 0.35, // velocity kept (reflected) after a tire-stack hit
  wallSpeedLoss: 0.55, // forward speed multiplier after a wall hit
  carRadius: 11, // collision circle radius (px)
  kmhPerPx: 0.92, // display conversion: px/s -> km/h on the HUD
};

export const BOOST = {
  max: 100,
  apexGain: 25, // meter gained for a clean apex clip
  draftPerSec: 14, // meter gained per second in a slipstream
  driftPerSec: 16, // meter gained per second drifting
  drainPerSec: 42, // meter spent per second boosting
  accel: 240, // extra px/s^2 while boosting
  topBonus: 46, // px/s added to top speed while boosting
  draftAccel: 120, // px/s^2 pull toward the car ahead while drafting
  draftRange: 78, // px: slipstream cone length behind each car
  draftWidth: 17, // px: lateral tolerance to count as "in the cone"
};

// The three selectable player cars. Stats are 0..10 for the title-screen bars and
// feed the physics multipliers; `shape` picks the drawn silhouette.
export const CAR_TYPES = [
  {
    id: 'sprinter',
    name: 'SPRINTER',
    tag: 'Top speed, twitchy',
    shape: 'longnose',
    stats: { speed: 9, grip: 5, boost: 5 },
    topSpeed: 228,
    accelMul: 1.0,
    gripMul: 0.92,
    turnMul: 1.08,
    boostMul: 0.9,
  },
  {
    id: 'gripster',
    name: 'GRIPSTER',
    tag: 'Cornering + drift control',
    shape: 'widewing',
    stats: { speed: 6, grip: 9, boost: 6 },
    topSpeed: 212,
    accelMul: 1.05,
    gripMul: 1.22,
    turnMul: 1.12,
    boostMul: 1.0,
  },
  {
    id: 'booster',
    name: 'BOOSTER',
    tag: 'Boost charge + power',
    shape: 'wedge',
    stats: { speed: 7, grip: 6, boost: 10 },
    topSpeed: 218,
    accelMul: 1.1,
    gripMul: 1.0,
    turnMul: 1.0,
    boostMul: 1.45,
  },
];

// Eight liveries: body colour, stripe colour, driver name. Index 0 is the player.
export const LIVERIES = [
  { name: 'YOU', body: '#ffd23f', stripe: '#1d3557', accent: '#ffffff' },
  { name: 'VEX', body: '#e63946', stripe: '#ffffff', accent: '#111111' },
  { name: 'MARO', body: '#2a9d8f', stripe: '#f4f1de', accent: '#111111' },
  { name: 'KODA', body: '#4361ee', stripe: '#ffd23f', accent: '#ffffff' },
  { name: 'JUNO', body: '#f72585', stripe: '#ffffff', accent: '#111111' },
  { name: 'RHEA', body: '#ff8500', stripe: '#1d3557', accent: '#ffffff' },
  { name: 'TIBO', body: '#7209b7', stripe: '#4cc9f0', accent: '#ffffff' },
  { name: 'SABLE', body: '#e8e8e8', stripe: '#e63946', accent: '#111111' },
];

export const KEYS = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  drift: ['ShiftLeft', 'ShiftRight'],
  boost: ['Space'],
  pause: ['KeyP', 'Escape'],
  restart: ['KeyR'],
  mute: ['KeyM'],
  confirm: ['Enter', 'Space'],
};
