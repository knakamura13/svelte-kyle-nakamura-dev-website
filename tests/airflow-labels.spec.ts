import { devices, expect, test, type Page } from '@playwright/test';
import { plans } from '../src/lib/experiments/airflow/homes/plans';
import { setupToHash } from '../src/lib/experiments/airflow/link';
import { blankSetup } from '../src/lib/experiments/airflow/state';
import { requireWebGL2 } from './webgl';

/**
 * The Rooms' names never cover one another (#63): at a phone's 390 px the house's Bathroom sat half under Primary bathroom. Each Home,
 * opened from a share link on the view it opens on, at four widths: every Room is named, and no two names overlap. A Probe's label and
 * the compass letters stand over the same map: on a phone they cover no name and no name covers them, and making room for one label
 * hides no Room's name that had room (`tests/solver/label-layer.spec.ts` turns every Home all the way round).
 */

const WIDTHS = [
	{ width: 390, height: 844, phone: true },
	{ width: 768, height: 1024, phone: false },
	{ width: 1280, height: 800, phone: false },
	{ width: 1920, height: 1080, phone: false }
] as const;

const view = (page: Page) => page.getByRole('application', { name: /^The air in the/ });

/** The boxes of the labels that show, by name: the Rooms', or those `selector` picks. */
const roomNames = (page: Page, selector = '.stage-label[data-tone="room"]') =>
	view(page)
		.locator(selector)
		.evaluateAll((labels) =>
			labels
				.filter((el) => !(el as HTMLElement).hidden && el.getBoundingClientRect().width > 0)
				.map((el) => {
					const box = el.getBoundingClientRect();
					return { name: el.textContent ?? '', left: box.left, top: box.top, right: box.right, bottom: box.bottom };
				})
		);

/** Every pair of boxes that cover one another. A pixel's rounding is not an overlap. */
function overlapping(boxes: Awaited<ReturnType<typeof roomNames>>) {
	const found: string[] = [];
	for (const [i, a] of boxes.entries())
		for (const b of boxes.slice(i + 1)) if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) found.push(`${a.name} over ${b.name}`);
	return found;
}

for (const size of WIDTHS)
	test.describe(`at ${size.width} by ${size.height}`, () => {
		test.use({
			viewport: { width: size.width, height: size.height },
			locale: 'en-US',
			reducedMotion: 'reduce',
			...(size.phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent } : {})
		});

		test('every Room of every Home is named, and no two names overlap', async ({ page }) => {
			// Four Homes, each a page load that draws the world in software in some browsers.
			test.setTimeout(240_000);
			// The names stand over the world, which needs WebGL 2 (Firefox on CI has none).
			await requireWebGL2(page);
			for (const plan of plans) {
				await page.goto(`/experiments/airflow?cell=0.3${setupToHash(blankSetup(plan.id))}`);
				await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
				await expect(page.locator('.sim-status')).toHaveAttribute('data-status', /^(running|paused)$/, { timeout: 60_000 });
				await expect.poll(async () => (await roomNames(page)).length, { message: `the ${plan.name}'s Rooms are named` }).toBe(plan.rooms.length);
				expect(overlapping(await roomNames(page)), `the ${plan.name}'s Room names that cover one another`).toEqual([]);
			}
		});
	});

test.describe('the House at 390 by 844, with everything on its map', () => {
	const { width, height } = WIDTHS[0];
	test.use({ viewport: { width, height }, locale: 'en-US', reducedMotion: 'reduce', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent });

	const everyLabel = (page: Page) => roomNames(page, '.stage-label');
	const named = async (page: Page) => (await roomNames(page)).map(({ name }) => name);

	/** Opens the House on its own view, or on `camera`, once its Rooms are named. */
	async function openHouse(page: Page, camera = '') {
		test.setTimeout(120_000);
		await requireWebGL2(page);
		await page.goto(`/experiments/airflow?cell=0.3${camera && `&camera=${camera}`}${setupToHash(blankSetup('house'))}`);
		await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
		await expect(page.locator('.sim-status')).toHaveAttribute('data-status', /^(running|paused)$/, { timeout: 60_000 });
		await expect.poll(async () => (await named(page)).length, { message: 'the Rooms are named' }).toBeGreaterThan(5);
	}

	/** Pins a Probe with a tap at `x`, `y`, and waits for its reading, which its label's width depends on. */
	async function pinProbe(page: Page, x: number, y: number) {
		await page.locator('.rail [data-tool="probe"]').tap();
		await page.touchscreen.tap(x, y);
		await expect(view(page).locator('.stage-label[data-tone="probe"] .stage-label-value')).toHaveText(/\d/, { timeout: 30_000 });
	}

	test('turned to 292 degrees by two fingers, it still names the Primary bathroom', async ({ page, browserName }) => {
		test.skip(browserName !== 'chromium', 'Only Chromium can touch with several fingers at once (its DevTools protocol).');
		await openHouse(page, '7.2,4.8,262,0.9,0');
		const cdp = await page.context().newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', degrees?: number) => {
			const [dx, dy] = [Math.cos(((degrees ?? 0) * Math.PI) / 180) * 100, Math.sin(((degrees ?? 0) * Math.PI) / 180) * 100];
			const fingers = [-1, 1].map((end, id) => ({ x: width / 2 + end * dx, y: height * 0.45 + end * dy, id, radiusX: 6, radiusY: 6, force: 1 }));
			return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: degrees === undefined ? [] : fingers });
		};
		await touch('touchStart', 0);
		for (let degrees = 1; degrees <= 30; degrees++) {
			await touch('touchMove', degrees);
			// Each view is drawn, so the labels are placed on the way, as they are under a visitor's fingers.
			await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
		}
		await touch('touchEnd');
		await expect(view(page)).toHaveAttribute('data-yaw', '292');
		await expect.poll(() => named(page)).toContain('Primary bathroom');
		expect(overlapping(await everyLabel(page))).toEqual([]);
	});

	test('a Probe pinned a pixel under Bathroom leaves the Primary bathroom its name', async ({ page }) => {
		await openHouse(page);
		await pinProbe(page, 270, 420);
		await expect.poll(async () => overlapping(await everyLabel(page))).toEqual([]);
		expect(await named(page)).toEqual(expect.arrayContaining(['Bathroom', 'Primary bathroom']));
	});

	test('a Room’s name makes way for the label of a Probe pinned under it', async ({ page }) => {
		await openHouse(page, '7.2,4.8,82,0.9,0');
		const stood = (await roomNames(page)).find(({ name }) => name === 'Primary bedroom')!;
		await pinProbe(page, 265, 519);
		expect(overlapping([stood, ...(await roomNames(page, '.stage-label[data-tone="probe"]'))]), 'the Probe’s label stands where the name stood').toHaveLength(1);
		await expect.poll(async () => overlapping(await everyLabel(page))).toEqual([]);
		expect(await named(page), 'the name moved, and is still there').toContain('Primary bedroom');
	});

	test('toward 212 degrees the W keeps clear of the Laundry’s name', async ({ page }) => {
		await openHouse(page, '7.2,4.8,212,0.85,0');
		await expect.poll(async () => overlapping(await everyLabel(page))).toEqual([]);
		expect(await named(page)).toContain('Laundry');
	});
});
