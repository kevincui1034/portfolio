// Where the film is made, and its plan. The film folder lives outside this repository.
import fs from 'node:fs';
import path from 'node:path';

/** The film folder (plan/, web/), named by FILM_DIR. */
export function filmDir() {
  const dir = process.env.FILM_DIR;
  if (!dir) {
    console.error('Set FILM_DIR to the film folder, the one with plan/plan.json in it.');
    process.exit(1);
  }
  return dir;
}

/** plan/plan.json: the frame count, both picture sizes, and the levels with their holds. */
export function readPlan(dir = filmDir()) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'plan/plan.json'), 'utf8'));
}
