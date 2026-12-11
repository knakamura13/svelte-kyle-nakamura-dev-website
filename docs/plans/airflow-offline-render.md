# Airflow offline render mode (#85)

Renders a scripted shot of the airflow experiment frame by frame, at a fixed simulated step and a fixed size, and stitches it into a film. It trades frame rate for fidelity. Nothing of it is in the visitor's page: it is a separate route, `/experiments/airflow/film`, that nothing links to, and its code loads only there.

## Run it

```bash
node_modules/.bin/esbuild scripts/airflow-film.ts --bundle --platform=node --format=esm --packages=external --outfile=/tmp/airflow-film.mjs
node /tmp/airflow-film.mjs --out film-out/cross
```

It builds the site, serves it on `PW_PORT` (default 4391), opens Google Chrome headless with the real GPU, and calls `window.__airflowFilm.next()` once per frame. Frames go to `film-out/<shot>/` (git ignores it) and ffmpeg writes the mp4. `--verify` renders the first three frames twice and compares them byte for byte. `key=value` arguments change a shot's numbers for a test render (`cell=0.1 length=2 width=640 height=360`). `--from` and `--to` save a range of frames; the frames before `--from` are still stepped and drawn (not saved), so a frame saved after them is the frame a full render makes.

## The shot (`src/lib/experiments/airflow/film/shot.ts`)

A shot is data: a Scenario, a camera path (keys eased between), smoke bursts, length, frame rate, simulated seconds per film second, lead-in, cell size, frame size and the look. `CROSS_VENTILATION` is the example film.

| Part of the issue | Where |
| --- | --- |
| Fixed simulated step per frame | `stepPlan`: the same number of equal steps every frame. `SimulationSession.stepOffline` takes exactly those steps and waits for each, so the GPU's CFL reading is as fresh as the step before and no wall clock enters. |
| Finer grid | `cell`, any divisor of 0.6 m. The example runs 5 cm (1.68 M cells; the live tuner stops at 7.5 cm). |
| More drawn | `look`: streaks, smoke march steps (and the march at full size), shadow map, AO samples. |
| Frame export | The canvas is read as a PNG in the task that drew it, at the shot's size. |
| Repeatable | The solver's steps are the same; every random choice comes from the shot's seed (`seeded`), including the AO denoise noise, which three.js seeds from `Math.random` (`post.ts`). |

## What changed in the live code

Only inert additions: `stepOffline` on the session, an optional clock and random source on `Air.update` and `createAir`, `AirLook.smokeSteps` and `marchScale`, an optional film control on the scene and stage, `engineLoader`'s optional film argument, and a fixed seed for GTAO's denoise noise. The page's frame loop, tiers and tuner are untouched.

## Notes for the solver sessions (#66, #67)

No solver code was edited. Two limits show at 5 cm and finer:

- The volume snapshot is capped at 64,000 cells (`VOLUME_BUDGET`), so at 5 cm the streaks and the smoke read a 15 cm volume. A film-only budget would be a one-line change in `gpu/solver.ts` (`volumeSpec(this.grid, budget)`); left out because it is a solver edit.
- `MAX_STEP` (1/20 s) and the 3-cell limit set the step. The example air reads 1.1 m/s at most, so its steps are 29 ms. A finer cell or a stronger wind makes the plan take more steps per frame, which `outran` in the film's summary reports if the air passes the planned 2.5 m/s.
