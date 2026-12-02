# APEX DRAFT — brake for the apex, draft for the boost

[![make.fun bounty](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/vixcious/apex-draft-best-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/vixcious/apex-draft-best-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A full-circuit top-down grand prix where the whole track fits on one screen.
Brake into the marked zones, clip the glowing apex to charge boost, and
slingshot rivals out of their slipstream. 8 cars, 3 laps, 2 circuits,
3 car types — one rule: **brake for the apex, draft for the boost, spend it
on the straight.**

## Play

Open `game/index.html` in a desktop browser, or run `node serve.ts` and visit
http://localhost:8080.

- ↑/W accelerate · ↓/S brake · ←→/A D steer
- Shift = drift (charges boost) · Space = boost
- P/Esc pause · R restart · M mute · mouse picks car/track and starts

## Hand in

`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts` (Node 22, standard
library only) copies `game/` and `screenshots/` to the output directory and
writes `dossier.json`.

Entry for the make.fun bounty
[best-racing-game-20261202-2000](https://make.fun/bounty/best-racing-game-20261202-2000).
MIT licensed.
