import { devices, expect, test, type Page } from '@playwright/test';
import { plans } from '../src/lib/experiments/airflow/homes/plans';
import { setupToHash } from '../src/lib/experiments/airflow/link';
import { blankSetup } from '../src/lib/experiments/airflow/state';
import { requireWebGL2 } from './webgl';

/**
 * The Rooms' names never cover one another (#63): at a phone's 390 px the house's Bathroom sat half under Primary bathroom. Each Home,
 * opened from a share link on the view it opens on, at four widths: every Room is named, and no two names overlap. A probe's label and
 * the compass letters are over the same map, so on a phone, from views where they did, they must not cover a name or each other either.
 */

const WIDTHS = [
	{ width: 390, height: 844, phone: true },
	{ width: 768, height: 1024, phone: false },
	{ width: 1280, height: 800, phone: false },
	{ width: 1920, height: 1080, phone: false }
] as const;

const view = (page: Page) => page.getByRole('application', { name: /^The air in the/ });

type Tone = 'room' | 'probe' | 'compass';

/** The boxes of the labels of `tones` that show, by name. */
const labelBoxes = (page: Page, tones: Tone[]) =>
	view(page)
		.locator('.stage-label')
		.evaluateAll(
			(labels, tones) =>
				labels
					.filter((el) => (tones as string[]).includes((el as HTMLElement).dataset.tone ?? '') && !(el as HTMLElement).hidden && el.getBoundingClientRect().width > 0)
					.map((el) => {
						const box = el.getBoundingClientRect();
						return { name: el.textContent ?? '', left: box.left, top: box.top, right: box.right, bottom: box.bottom };
					}),
			tones
		);

const roomNames = (page: Page) => labelBoxes(page, ['room']);

/** Every pair of boxes that cover one another. A pixel's rounding is not an overlap. */
function overlapping(boxes: Awaited<ReturnType<typeof labelBoxes>>) {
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

test.describe('the whole map at 390 by 844', () => {
	const phone = WIDTHS[0];
	test.use({ viewport: { width: phone.width, height: phone.height }, locale: 'en-US', reducedMotion: 'reduce', deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent });

	// Toward 82 degrees a probe's label stood on Primary bedroom's name, and toward 212 the W stood on Laundry's with no probe at all.
	for (const { heading, zoom, pin } of [
		{ heading: 82, zoom: 0.9, pin: [265, 519] },
		{ heading: 212, zoom: 0.85, pin: [27, 297] }
	] as const)
		test(`the House seen toward ${heading} degrees: a probe's label, the Rooms' names and the compass letters keep clear of one another`, async ({ page }) => {
			test.setTimeout(120_000);
			await requireWebGL2(page);
			await page.goto(`/experiments/airflow?cell=0.3&camera=7.2,4.8,${heading},${zoom},0${setupToHash(blankSetup('house'))}`);
			await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
			await expect.poll(async () => (await roomNames(page)).length, { message: 'the Rooms are named' }).toBeGreaterThan(5);
			const all = () => labelBoxes(page, ['room', 'probe', 'compass']);
			await expect.poll(async () => overlapping(await all()), { message: 'before a probe is pinned' }).toEqual([]);

			await page.locator('.rail [data-tool="probe"]').tap();
			await page.touchscreen.tap(pin[0], pin[1]);
			await expect.poll(async () => (await labelBoxes(page, ['probe'])).length, { message: 'the probe is labelled' }).toBe(1);
			await expect.poll(async () => overlapping(await all()), { message: 'with a probe pinned' }).toEqual([]);
		});
});
