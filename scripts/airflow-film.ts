/**
 * Renders a scripted shot of the airflow experiment offline (issue #85): a frame at a time, at a fixed size and a fixed step of
 * simulated time, saved as PNGs and stitched into a film with ffmpeg. The frames come from the page at /experiments/airflow/film,
 * which is the live page's own world drawn at the shot's quality (`src/lib/experiments/airflow/film/`); this script opens it in
 * Chromium with a real GPU, calls `window.__airflowFilm.next()` once for each frame, and writes what comes back.
 *
 * Run from the repository root. The script's options follow the file's name; anything `shotFromSearch` takes may be given as `key=value`
 * (`length`, `fps`, `speed`, `leadIn`, `cell`, `width`, `height`, `scale`, `seed`, `streaks`, `smokeSteps`, `shadowSize`, `aoSamples`).
 *
 *   node_modules/.bin/esbuild scripts/airflow-film.ts --bundle --platform=node --format=esm --packages=external \
 *     --outfile=/tmp/airflow-film.mjs && node /tmp/airflow-film.mjs --out film-out/cross --shot cross-ventilation-burst cell=0.05
 *
 *   --out <dir>     where the frames and the film go (default film-out/<shot id>, which git ignores)
 *   --shot <id>     the shot (default: the first, the cross-ventilation film)
 *   --base <url>    an already running preview server; without it the script builds the site and serves it on PW_PORT (default 4391)
 *   --from <n>      the first frame to save: earlier frames are stepped and drawn but not saved (the air and the streaks have to be run through to get to them)
 *   --to <n>        the last frame to save, counting from 0
 *   --no-video      write the frames and stop
 *
 * The same shot rendered twice gives the same frames: the solver takes the same steps in the same order, waiting for each, and the
 * picture draws from the shot's seed. `--verify` renders the first frames twice and says whether they are identical.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { frameCount, shotFromSearch, type Shot } from '../src/lib/experiments/airflow/film/shot';

const load = createRequire(resolve('package.json'));
const { chromium } = load('@playwright/test') as typeof import('@playwright/test');

const args = process.argv.slice(2);
const flag = (name: string) => {
	const at = args.indexOf(`--${name}`);
	return at >= 0 ? args[at + 1] : undefined;
};
const has = (name: string) => args.includes(`--${name}`);
const overrides = args.filter((arg) => /^[A-Za-z]+=[-\d.e]+$/.test(arg));

const search = new URLSearchParams({ ...(flag('shot') ? { shot: flag('shot')! } : {}), ...Object.fromEntries(overrides.map((o) => o.split('=') as [string, string])) });
const shot = shotFromSearch(`?${search}`);
if (!shot) throw new Error('There is no shot with that id.');
const out = resolve(flag('out') ?? join('film-out', shot.id));
mkdirSync(out, { recursive: true });

async function reachable(url: string) {
	try {
		return (await fetch(url)).ok;
	} catch {
		return false;
	}
}

async function serve(): Promise<{ base: string; stop: () => void }> {
	const given = flag('base');
	if (given) return { base: given, stop: () => {} };
	const port = Number(process.env.PW_PORT ?? 4391);
	const base = `http://127.0.0.1:${port}`;
	if (await reachable(base)) throw new Error(`Something is already serving ${base}. Pass --base to use it, or set PW_PORT to a free port.`);
	// A built page, as the e2e specs serve it: the dev server will not serve a worktree's linked node_modules.
	const built = spawnSync(resolve('node_modules/.bin/vite'), ['build'], { stdio: 'ignore' });
	if (built.status !== 0) throw new Error('vite build failed.');
	const child: ChildProcess = spawn(resolve('node_modules/.bin/vite'), ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
	for (let n = 0; n < 120 && !(await reachable(`${base}/experiments/airflow/film`)); n++) await new Promise((r) => setTimeout(r, 1000));
	return { base, stop: () => child.kill() };
}

interface Frame {
	index: number;
	png?: string;
	simTime: number;
	maxSpeed: number;
	outran: boolean;
}

/** One pass over the film in a fresh page: the frames from `first` to `last` drawn and passed to `keep`, the rest stepped and drawn but not kept. */
async function pass(base: string, shot: Shot, first: number, last: number, keep: (frame: Frame, png: Buffer) => void) {
	const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
	try {
		const page = await browser.newPage({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1 });
		page.on('pageerror', (error) => console.error('page error:', error.message));
		page.on('console', (message) => {
			if (message.type() === 'error' || message.type() === 'warning') console.error(`page ${message.type()}:`, message.text());
		});
		await page.goto(`${base}/experiments/airflow/film?${new URLSearchParams(Object.fromEntries(Object.entries(searchOf(shot))))}`);
		await page.waitForFunction(() => Reflect.has(window, '__airflowFilm'), undefined, { timeout: 120_000 });
		const started = Date.now();
		const info = await page.evaluate(() => (Reflect.get(window, '__airflowFilm') as { start(): Promise<unknown> }).start());
		console.log(`started in ${((Date.now() - started) / 1000).toFixed(1)} s:`, JSON.stringify(info));
		const total = frameCount(shot);
		for (let n = 0; n <= Math.min(last, total - 1); n++) {
			const t0 = Date.now();
			const frame = (await page.evaluate((draw) => (Reflect.get(window, '__airflowFilm') as { next(draw: boolean): Promise<unknown> }).next(draw), n >= first)) as Frame;
			if (frame.png) keep(frame, Buffer.from(frame.png, 'base64'));
			console.log(`frame ${n + 1}/${total}${frame.png ? '' : ' (stepped)'}: ${((Date.now() - t0) / 1000).toFixed(1)} s, air to ${frame.maxSpeed.toFixed(2)} m/s${frame.outran ? ' (FASTER THAN PLANNED)' : ''}`);
		}
		const summary = await page.evaluate(() => (Reflect.get(window, '__airflowFilm') as { summary(): unknown }).summary());
		console.log('summary:', JSON.stringify(summary));
	} finally {
		await browser.close();
	}
}

/** The shot's numbers as the page reads them from its address, so the page renders the shot this script was given. */
function searchOf(shot: Shot): Record<string, string> {
	const keys = ['length', 'fps', 'speed', 'leadIn', 'cell', 'width', 'height', 'scale', 'seed'] as const;
	const looks = ['streaks', 'smokeSteps', 'shadowSize', 'aoSamples', 'streakOpacity'] as const;
	return { shot: shot.id, streakMin: String(shot.look.streakPixels[0]), streakMax: String(shot.look.streakPixels[1]), ...Object.fromEntries(keys.map((k) => [k, String(shot[k])])), ...Object.fromEntries(looks.map((k) => [k, String(shot.look[k])])) };
}

const { base, stop } = await serve();
try {
	if (has('verify')) {
		const hashes: string[][] = [[], []];
		for (const run of [0, 1]) await pass(base, shot, 0, 2, (frame, png) => hashes[run].push(createHash('sha256').update(png).digest('hex')));
		const same = hashes[0].length > 0 && hashes[0].every((h, n) => h === hashes[1][n]);
		console.log(same ? `VERIFIED: ${hashes[0].length} frames, identical in both renders.` : `DIFFERENT: ${JSON.stringify(hashes)}`);
		process.exitCode = same ? 0 : 1;
	} else {
		const first = Number(flag('from') ?? 0);
		const last = Number(flag('to') ?? frameCount(shot) - 1);
		await pass(base, shot, first, last, (frame, png) => writeFileSync(join(out, `frame-${String(frame.index).padStart(6, '0')}.png`), png));
		if (!has('no-video')) {
			const film = join(out, `${shot.id}.mp4`);
			const result = spawnSync('ffmpeg', ['-y', '-framerate', String(shot.fps), '-start_number', String(first), '-i', join(out, 'frame-%06d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '14', '-preset', 'slow', '-movflags', '+faststart', film], { stdio: 'inherit' });
			console.log(result.status === 0 ? `film: ${film}` : 'ffmpeg failed');
		}
	}
} finally {
	stop();
}
