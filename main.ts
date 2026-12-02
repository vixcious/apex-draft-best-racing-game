// APEX DRAFT's hand-in program (Node 22, standard library only).
//
// The game itself is the static site under game/ — plain files a desktop
// browser opens offline, no build step and no network: a full-circuit
// top-down grand prix where you brake for the apex, draft for the boost and
// spend it on the straight. This program's whole job is delivery: copy game/
// and screenshots/ from beside this file into the output directory (/output
// in the grader, MAKEFUN_OUTPUT_DIR when run locally), then write
// dossier.json there with buildDossier from the vendored make.fun library.
// The dossier is the judge's view of the entry: the four screenshots plus an
// outline of the source.
//
// Run it locally with:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play the game with:   node serve.ts   (then open http://localhost:8080)

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this competition: screenshots at most 4 and 256 KiB each; game/ at
// most 993 entries and 48 MiB with paths under 1000 bytes; dossier text capped at 160 KiB.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  // buildDossier refuses an entry that breaks a cap; say why on stderr and fail the run so
  // the problem is caught locally instead of at the gate.
  if (err instanceof DossierError) {
    console.error(`main.ts: dossier refused: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
