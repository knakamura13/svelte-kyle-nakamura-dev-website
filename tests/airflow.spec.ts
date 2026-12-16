import { expect, test, type Page } from '@playwright/test';
import { worldShot } from './dock';
import { FAN_MODELS } from '../src/lib/experiments/airflow/devices/catalog';
import { tiltLimits } from '../src/lib/experiments/airflow/devices/model';
import { newDevice } from '../src/lib/experiments/airflow/devices/placement';
import { planById } from '../src/lib/experiments/airflow/homes/plans';
import { setupToHash } from '../src/lib/experiments/airflow/link';
import { LIMITS, blankSetup } from '../src/lib/experiments/airflow/state';

// Software WebGL (the headless CI browsers) takes tens of seconds to show a cold world, so each test here gets 90 s, and the wait for
// the world to be shown gets 60 s.
test.beforeEach(() => test.setTimeout(90_000));

/** How much of a picture its most common colour takes up: close to 1 for a Stage with nothing in it. */
async function dominantShare(page: Page, png: Buffer) {
	return page.evaluate(async (base64) => {
		const image = new Image();
		image.src = `data:image/png;base64,${base64}`;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d')!;
		context.drawImage(image, 0, 0);
		const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
		const counts = new Map<number, number>();
		for (let i = 0; i < data.length; i += 4) {
			// Five bits a channel, so shading and anti-aliasing do not split one colour into many.
			const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		return Math.max(...counts.values()) / (data.length / 4);
	}, png.toString('base64'));
}

/**
 * The share of a picture's pixels that are a strong magenta (red and blue well above green): what the WebKit speckle was, and what
 * nothing in the world is.
 */
async function magentaShare(page: Page, png: Buffer) {
	return page.evaluate(async (base64) => {
		const image = new Image();
		image.src = `data:image/png;base64,${base64}`;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d')!;
		context.drawImage(image, 0, 0);
		const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
		let magenta = 0;
		for (let i = 0; i < data.length; i += 4) if (data[i] - data[i + 1] > 60 && data[i + 2] - data[i + 1] > 60) magenta++;
		return magenta / (data.length / 4);
	}, png.toString('base64'));
}

/** How much of a Stage changed between two pictures: the share of pixels where any colour channel moved by more than a little. */
async function changedShare(page: Page, before: Buffer, after: Buffer) {
	return page.evaluate(
		async ([a, b]) => {
			const pixels = async (base64: string) => {
				const image = new Image();
				image.src = `data:image/png;base64,${base64}`;
				await image.decode();
				const canvas = document.createElement('canvas');
				canvas.width = image.width;
				canvas.height = image.height;
				const context = canvas.getContext('2d')!;
				context.drawImage(image, 0, 0);
				return context.getImageData(0, 0, canvas.width, canvas.height).data;
			};
			const [first, second] = [await pixels(a), await pixels(b)];
			let changed = 0;
			for (let i = 0; i < first.length; i += 4) if (Math.max(Math.abs(first[i] - second[i]), Math.abs(first[i + 1] - second[i + 1]), Math.abs(first[i + 2] - second[i + 2])) > 12) changed++;
			return changed / (first.length / 4);
		},
		[before.toString('base64'), after.toString('base64')]
	);
}

/**
 * The airflow page: the home is drawn, the status line says honestly whether the simulation is running, and nothing throws. Where the browser has WebGPU the simulation runs on it (paused here, for reduced motion); where it
 * does not, it runs on the processor in a worker at reduced detail, and the page says so. Only a browser that has neither says
 * the simulation cannot run, and still shows the home.
 */
test.describe('the airflow page', () => {
	test.beforeEach(async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
	});

	test('draws the home, labels its rooms, and says whether the simulation runs, without errors', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		// A browser with no WebGPU runs the worker and says so as a warning, so an error of any kind is a fault.
		page.on('console', (message) => {
			if (message.type() === 'error') errors.push(message.text());
		});
		await page.goto('/experiments/airflow');
		await expect(page.getByRole('heading', { level: 1 })).toContainText('Airflow');
		const view = page.getByRole('application', { name: /^The air in the/ });
		await expect(view).toHaveAttribute('data-state', /^(live|unsupported)$/, { timeout: 60_000 });
		test.skip((await view.getAttribute('data-state')) === 'unsupported', 'This browser has no WebGL.');

		await expect(view.locator('canvas')).toHaveCount(1);
		const status = page.locator('.sim-status');
		await expect(status).toHaveAttribute('data-status', /^(paused|running)$/, { timeout: 30_000 });
		await expect(status).toContainText(/cells, each/);

		// The two-bedroom home is the default: its rooms are named over the picture, with the compass points.
		await expect(view.locator('.stage-label[data-tone="room"]')).toContainText(['Living room', 'Bedroom 1']);
		await expect(view.locator('.stage-label[data-tone="compass"]')).toHaveText(['N', 'E', 'S', 'W']);
		// The Stage is a picture of something, not a flat tint.
		expect(await dominantShare(page, await worldShot(page, view))).toBeLessThan(0.9);
		expect(errors).toEqual([]);
	});

	test('the world has no speckle: WebKit once drew a speckle of magenta, green and yellow over the floor pool', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto('/experiments/airflow');
		const view = page.getByRole('application', { name: /^The air in the/ });
		await expect(view).toHaveAttribute('data-state', /^(live|unsupported)$/, { timeout: 60_000 });
		test.skip((await view.getAttribute('data-state')) === 'unsupported', 'This browser has no WebGL.');
		await expect(page.locator('.sim-status')).toHaveAttribute('data-status', /^(paused|running|unsupported)$/, { timeout: 30_000 });
		// The world is lawn, sky, wood, plaster and fabric in warm and green tones: nothing in it is magenta, which is what the speckle was.
		expect(await magentaShare(page, await worldShot(page, view))).toBeLessThan(0.0005);
	});

	test('the world fills the window at every size, outside the site’s nav and footer, and nothing scrolls', async ({ page }) => {
		for (const [width, height] of [
			[360, 740],
			[390, 844],
			[768, 1024],
			[1000, 900],
			[1280, 800],
			[1600, 1000]
		]) {
			await page.setViewportSize({ width, height });
			await page.goto('/experiments/airflow');
			const stage = (await page.locator('.airflow-figure .stage-view').boundingBox())!;
			expect([Math.round(stage.x), Math.round(stage.y), Math.round(stage.width), Math.round(stage.height)], `${width}x${height}: the world is the window`).toEqual([0, 0, width, height]);
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), `${width}x${height}: nothing scrolls`).toBe(true);
			await expect(page.getByRole('navigation', { name: 'Main navigation' }), 'the site’s nav is not over the world').toHaveCount(0);
			await expect(page.getByRole('link', { name: 'Experiments' }), 'the way out is').toHaveAttribute('href', '/experiments');
		}
	});

	test('keyboard focus on the Stage draws a ring over the picture, where the canvas cannot hide it', async ({ page }) => {
		await page.goto('/experiments/airflow');
		const view = page.getByRole('application', { name: /^The air in the/ });
		// Under the loading screen the world cannot be reached by Tab: it can once it is on show.
		await expect(view).toHaveAttribute('data-state', /^(live|unsupported|error)$/, { timeout: 60_000 });
		for (let n = 0; n < 30 && !(await view.evaluate((el) => document.activeElement === el)); n++) await page.keyboard.press('Tab');
		expect(await view.evaluate((el) => document.activeElement === el), 'Tab reaches the Stage').toBe(true);
		const ring = await view.evaluate((el) => {
			const after = getComputedStyle(el, '::after');
			return { width: after.borderTopWidth, position: after.position, events: after.pointerEvents };
		});
		expect(ring).toEqual({ width: '3px', position: 'absolute', events: 'none' });
	});

	test.describe('in a browser with no WebGPU', () => {
		test.beforeEach(async ({ page }) => {
			await page.emulateMedia({ reducedMotion: 'no-preference' });
			// The page's own test of WebGPU is for `navigator.gpu`, so this is what Firefox and many phones look like to it, in any browser.
			await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true }));
		});

		test('the simulation runs on a worker at reduced detail: the air is drawn from the solver, it moves, and a probe reads it', async ({ page }) => {
			test.setTimeout(120_000);
			const errors: string[] = [];
			const warnings: string[] = [];
			const workers: string[] = [];
			page.on('pageerror', (error) => errors.push(error.message));
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text());
				if (message.type() === 'warning') warnings.push(message.text());
			});
			page.on('worker', (worker) => workers.push(worker.url()));
			await page.setViewportSize({ width: 1280, height: 900 });
			// The grid is pinned at 20 cm (`?cell=0.2`): on a slow machine the auto-tuner would restart the world on another grid, which starts another
			// worker and changes the count of them below, and says so in the status line, between the cell size and the rate.
			await page.goto('/experiments/airflow?cell=0.2');
			const view = page.getByRole('application', { name: /^The air in the/ });
			await expect(view).toHaveAttribute('data-state', /^(live|unsupported)$/, { timeout: 60_000 });
			test.skip((await view.getAttribute('data-state')) === 'unsupported', 'This browser has no WebGL.');

			const status = page.locator('.sim-status');
			await expect(status).toHaveAttribute('data-status', 'running', { timeout: 60_000 });
			await expect(status).toContainText('Running on the processor at reduced detail');
			await expect(status).toContainText(/cells, each/);
			// The Scenarios start at five times real time, which the processor cannot reach, so the status line says how fast it does run.
			await expect(status).toContainText(/across\. Running at (under )?\d+(\.\d)?× real time\./);
			expect(workers, 'the solver is in a worker of its own, so no step is on the page\u2019s thread').toHaveLength(1);
			expect(warnings.join('\n')).toContain('WebGPU is not available');

			// The air develops from rest: a picture a few seconds in is not the picture a few seconds later, and neither is a flat tint.
			await page.waitForTimeout(3000);
			const early = await worldShot(page, view);
			await page.waitForTimeout(4000);
			const late = await worldShot(page, view);
			expect(await dominantShare(page, late)).toBeLessThan(0.9);
			expect(await changedShare(page, early, late), 'the Stage is redrawn from new solver data').toBeGreaterThan(0.002);

			// With the Probe tool a click on the home leaves a probe, and its reading comes back from the worker.
			await page.keyboard.press('3');
			await expect(page.locator('.hud')).toHaveAttribute('data-tool', 'probe');
			const box = (await view.boundingBox())!;
			const probe = view.locator('.stage-label[data-tone="probe"]');
			for (const [x, y] of [
				[0.5, 0.55],
				[0.42, 0.5],
				[0.58, 0.5],
				[0.4, 0.62],
				[0.6, 0.62],
				[0.5, 0.45]
			]) {
				await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
				await page.waitForTimeout(700);
				if (await probe.count()) break;
			}
			await expect(probe).toHaveCount(1);
			await expect(probe.locator('.stage-label-name')).toHaveText('Probe 1');
			await expect(probe.locator('.stage-label-value'), 'with a speed in it').toHaveText(/\d/);

			// Another home is a new world on a new worker, and the old worker is stopped while a read of it may still be waiting. That says nothing.
			await page.evaluate((hash) => (location.hash = hash), setupToHash(blankSetup('studio')));
			await expect(page.locator('.airflow-figure figcaption')).toContainText(planById('studio')!.name);
			await expect(status).toHaveAttribute('data-status', 'running', { timeout: 30_000 });
			await page.waitForTimeout(2000);
			expect(workers, 'a worker for each world').toHaveLength(2);
			expect(errors).toEqual([]);
		});

		test('a browser that has no Web Worker either says the simulation cannot run, and still shows the home', async ({ page }) => {
			await page.addInitScript(() => Object.defineProperty(window, 'Worker', { value: undefined, configurable: true }));
			const errors: string[] = [];
			page.on('pageerror', (error) => errors.push(error.message));
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text());
			});
			await page.goto('/experiments/airflow');
			const view = page.getByRole('application', { name: /^The air in the/ });
			await expect(view).toHaveAttribute('data-state', /^(live|unsupported)$/, { timeout: 60_000 });
			test.skip((await view.getAttribute('data-state')) === 'unsupported', 'This browser has no WebGL.');
			const status = page.locator('.sim-status');
			await expect(status).toHaveAttribute('data-status', 'unsupported', { timeout: 30_000 });
			await expect(status).toContainText('cannot run the simulation');
			await expect(status).toContainText('Web Worker');
			await expect(view.locator('.stage-label[data-tone="room"]')).toContainText(['Living room', 'Bedroom 1']);
			expect(errors, 'not a fault').toEqual([]);
		});
	});

	test('a share link in the address picks the home it names, and one pasted into the open page does too', async ({ page }) => {
		const house = planById('house')!;
		const studio = planById('studio')!;
		await page.goto(`/experiments/airflow${setupToHash(blankSetup('house'))}`);
		await expect(page.locator('.airflow-figure figcaption')).toContainText(house.name, { timeout: 15_000 });
		await page.evaluate((hash) => (location.hash = hash), setupToHash(blankSetup('studio')));
		await expect(page.locator('.airflow-figure figcaption')).toContainText(studio.name);
		// A link that cannot be read leaves things as they are.
		await page.evaluate(() => (location.hash = '1.not-a-real-link'));
		await expect(page.locator('.airflow-figure figcaption')).toContainText(studio.name);
	});

	test('a pedestal fan aims only as far as its head can turn: a link that aims it lower comes in at its lowest aim, and its Aim slider spans its own range', async ({ page }) => {
		const studio = planById('studio')!;
		for (const model of FAN_MODELS.filter((m) => m.kind === 'pedestal-fan')) {
			const made = newDevice(studio, model, []);
			if (!('device' in made)) throw new Error(made.reason);
			const { min, max } = tiltLimits(model);
			expect(min, `${model.name} stops short of the page's lowest aim`).toBeGreaterThan(LIMITS.tilt.min);
			const setup = { ...blankSetup('studio'), devices: [{ ...made.device, tilt: LIMITS.tilt.min }] };
			// A new hash on the same page would not reload it, and the Inspector would stay open from the last fan.
			await page.goto('about:blank');
			await page.goto(`/experiments/airflow${setupToHash(setup)}`);
			await expect(page.locator('.airflow-figure figcaption')).toContainText(studio.name, { timeout: 15_000 });
			await page.locator('[aria-controls="hud-inspector"]').click();
			await page.locator('#hud-inspector [data-target="device:d1"]').click();
			const aim = page.locator('#hud-inspector').getByRole('slider', { name: 'Aim' });
			// The words come from the fan's own aim: a range input would show its min for any value below it.
			const lowest = `${Math.abs(min)}° down`;
			await expect(aim, `${model.name}: the link's aim stops at the lowest`).toHaveAttribute('aria-valuetext', lowest);
			await expect(aim).toHaveValue(String(min));
			await expect(aim).toHaveAttribute('min', String(min));
			await expect(aim).toHaveAttribute('max', String(max));
			await aim.focus();
			await page.keyboard.press('ArrowDown');
			await expect(aim, 'no lower from the keys').toHaveAttribute('aria-valuetext', lowest);
			await page.keyboard.press('End');
			await expect(aim, 'and up to its highest').toHaveAttribute('aria-valuetext', `${max}° up`);
			await expect(aim).toHaveValue(String(max));
		}
	});
});
