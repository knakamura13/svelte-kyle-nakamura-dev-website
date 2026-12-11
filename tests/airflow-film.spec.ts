import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { requireWebGL2 } from './webgl';

/**
 * The offline render mode's page (issue #85, `/experiments/airflow/film`): a shot rendered frame by frame at a fixed size and a fixed
 * simulated step. A tiny shot on the coarsest grid, so a browser that draws in software can do it; `scripts/airflow-film.ts --verify`
 * makes the same check of the real example film on the GPU.
 */

const SHOT = '/experiments/airflow/film?shot=cross-ventilation-burst&cell=0.3&length=1&fps=4&speed=2&leadIn=4&width=200&height=120&scale=1&streaks=3000&smokeSteps=24&shadowSize=512&aoSamples=4';

interface FilmApi {
	start(): Promise<{ frames: number; steps: number; dt: number; cell: number; pixels: { width: number; height: number } }>;
	next(draw?: boolean): Promise<{ index: number; png?: string; simTime: number; maxSpeed: number }>;
}

/** Renders the shot in a fresh page, asking for each frame in turn with the matching `draws` flag (`next(draw)`), and hashes the ones that come back as pictures. */
async function render(page: Page, frames: number, draws: boolean[] = Array(frames).fill(true)) {
	await page.goto(SHOT);
	await requireWebGL2(page);
	await page.waitForFunction(() => Reflect.has(window, '__airflowFilm'));
	const info = await page.evaluate(() => (Reflect.get(window, '__airflowFilm') as FilmApi).start());
	const out: { sha: string; width: number; simTime: number }[] = [];
	for (let n = 0; n < frames; n++) {
		const frame = await page.evaluate((draw) => (Reflect.get(window, '__airflowFilm') as FilmApi).next(draw), draws[n]);
		if (!frame.png) continue;
		const png = Buffer.from(frame.png, 'base64');
		out.push({ sha: createHash('sha256').update(png).digest('hex'), width: png.readUInt32BE(16), simTime: frame.simTime });
	}
	return { info, out };
}

test.describe('the offline render mode', () => {
	test.describe.configure({ timeout: 240_000 });

	test('a shot renders frames of its size, a fixed step of simulated time apart, and the same shot rendered twice gives the same frames', async ({ context }) => {
		const first = await render(await context.newPage(), 3);
		expect(first.info).toMatchObject({ frames: 4, cell: 0.3, pixels: { width: 200, height: 120 } });
		expect(first.info.steps * first.info.dt, 'each frame covers speed over fps simulated seconds').toBeCloseTo(0.5, 9);
		expect(first.out.map((frame) => frame.width)).toEqual([200, 200, 200]);
		expect(first.out[1].simTime - first.out[0].simTime).toBeCloseTo(0.5, 9);
		expect(first.out[2].simTime - first.out[1].simTime).toBeCloseTo(0.5, 9);
		expect(new Set(first.out.map((frame) => frame.sha)).size, 'the film moves').toBe(3);

		const second = await render(await context.newPage(), 3);
		expect(second.out.map((frame) => frame.sha), 'the same shot, the same frames').toEqual(first.out.map((frame) => frame.sha));
	});

	test('a frame rendered after skipped frames is the frame a full render makes (the driver\'s --from resumes a film)', async ({ context }) => {
		const full = await render(await context.newPage(), 3);
		const resumed = await render(await context.newPage(), 3, [false, false, true]);
		expect(resumed.out.map((frame) => frame.sha), 'frame 2 of a render that only stepped frames 0 and 1').toEqual([full.out[2].sha]);
	});

	test('the page shows nothing of the live page, and is not an experiment a visitor is sent to', async ({ page }) => {
		await page.goto('/experiments/airflow/film?shot=nothing');
		await expect(page.locator('.hud')).toHaveCount(0);
		await page.goto('/experiments');
		await expect(page.locator('a[href*="airflow/film"]')).toHaveCount(0);
		const response = await page.request.get('/experiments/airflow/film');
		expect(response.headers()['content-type']).toContain('text/html');
	});
});
