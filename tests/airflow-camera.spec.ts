import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, type Page } from '@playwright/test';
import { requireWebGL2 } from './webgl';
import { DEVICE_MODELS } from '../src/lib/experiments/airflow/devices/catalog';

/**
 * The camera and placement from the mouse (#109 to #112): a left drag on empty floor pans with a grab hand, while a still click still
 * pins a Probe, a still hold still releases smoke and a press on a device still drags it.
 */

/** The coarsest grid, so the warm-up does not load the machine, and the Home's default view, so the points below are of the whole home. */
const PAGE = '/experiments/airflow?cell=0.3&camera=6,3.9,32,0.9,-10';
const boxFan = DEVICE_MODELS.find((model) => model.kind === 'box-fan')!;

test.use({ locale: 'en-US' });

test.beforeEach(async ({ page }) => {
	test.setTimeout(120_000);
	await requireWebGL2(page);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 900 });
});

const hud = (page: Page) => page.locator('.hud');
const live = (page: Page) => page.locator('.hud p[aria-live="polite"]');
const view = (page: Page) => page.getByRole('application', { name: /^The air in the/ });
const canvas = (page: Page) => view(page).locator('canvas');
const focus = (page: Page) => view(page).getAttribute('data-focus');
const cursor = (page: Page) => canvas(page).evaluate((element) => getComputedStyle(element).cursor);
const probes = (page: Page) => page.locator('.hud li[data-probe]');
const releasing = (page: Page) => page.locator('.hud [role="status"][data-releasing]');

async function open(page: Page) {
	await page.goto(PAGE);
	await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
	await expect(hud(page)).toHaveAttribute('data-tool', 'select');
}

/** A point over the home's floor where nothing is under the pointer (`data-hovered` empty), as a share of the Stage, in px. */
async function emptyFloor(page: Page) {
	const box = (await view(page).boundingBox())!;
	for (const [fx, fy] of [
		[0.5, 0.55],
		[0.45, 0.6],
		[0.55, 0.6],
		[0.42, 0.5],
		[0.58, 0.5]
	]) {
		const at = { x: box.x + box.width * fx, y: box.y + box.height * fy };
		await page.mouse.move(at.x, at.y);
		if (!(await hud(page).getAttribute('data-hovered'))) return at;
	}
	throw new Error('No empty floor under the pointer.');
}

type Point = { x: number; y: number };

/**
 * What the HUD's `attribute` reads with the mouse over each of `points`, in one round trip: a scan by `page.mouse` takes minutes on CI's
 * machines. The Stage takes these moves as the mouse's (its hover is picked on each move), and the HUD's attribute is read once Svelte has
 * flushed, without waiting for a frame. The mouse is left where it was: move it to the point found.
 */
const readAt = (page: Page, points: Point[], attribute: string) =>
	page.evaluate(
		async ({ points, attribute }) => {
			const canvas = document.querySelector('.stage-view canvas')!;
			const hud = document.querySelector('.hud')!;
			const values: (string | null)[] = [];
			for (const { x, y } of points) {
				canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true }));
				// Svelte writes the HUD in a microtask: wait for that, not a task, which would let a frame render between points.
				await Promise.resolve();
				await Promise.resolve();
				values.push(hud.getAttribute(attribute));
			}
			return values;
		},
		{ points, attribute }
	);

/** Points over the Stage in a grid, row by row, as shares of its box from `from` to `to` by `step`. */
async function grid(page: Page, from: Point, to: Point, step: Point) {
	const box = (await view(page).boundingBox())!;
	const points: Point[] = [];
	for (let fy = from.y; fy <= to.y; fy += step.y)
		for (let fx = from.x; fx <= to.x; fx += step.x) points.push({ x: box.x + box.width * fx, y: box.y + box.height * fy });
	return points;
}

/** Moves the mouse over the world until the HUD says it is over a thing of `kind`, and returns that point and the thing's id. */
async function pointAt(page: Page, kind: 'device') {
	const points = await grid(page, { x: 0.15, y: 0.2 }, { x: 0.9, y: 0.86 }, { x: 0.025, y: 0.03 });
	const values = await readAt(page, points, 'data-hovered');
	const found = values.findIndex((value) => value?.startsWith(`${kind}:`));
	if (found < 0) throw new Error(`Nothing of kind ${kind} under the pointer anywhere on the Stage.`);
	const hovered = values[found]!;
	// The first point found is at the thing's edge: aim at the middle of its row, a little lower, where its mesh is.
	const { left, right } = await span(page, hovered, points[found]);
	const middle = { x: (left + right) / 2, y: points[found].y + 6 };
	await page.mouse.move(middle.x, middle.y);
	return { ...middle, id: hovered.slice(kind.length + 1) };
}

/** Where, along the row at `y`, the pointer is over `hovered`: the leftmost and rightmost x within 200 px of `near`, by 2 px steps. */
async function span(page: Page, hovered: string, near: Point) {
	const points: Point[] = [];
	for (let x = near.x - 200; x <= near.x + 200; x += 2) points.push({ x, y: near.y });
	const values = await readAt(page, points, 'data-hovered');
	const xs = points.filter((_, i) => values[i] === hovered).map((point) => point.x);
	return { left: Math.min(...xs), right: Math.max(...xs) };
}

/** Places a box fan from the Build catalog at the best free spot, as Enter on its card does, and goes back to Select. Returns its id. */
async function placeFan(page: Page) {
	await page.keyboard.press('2');
	const build = page.getByRole('region', { name: 'Build' });
	await expect(build).toBeVisible();
	await page.locator(`.card[data-model="${boxFan.id}"]`).focus();
	await page.keyboard.press('Enter');
	await expect(live(page)).toHaveText(`${boxFan.name} added.`);
	const selection = (await hud(page).getAttribute('data-selection')) ?? '';
	expect(selection).toMatch(/^device:/);
	await page.keyboard.press('Escape');
	await page.keyboard.press('1');
	return selection.slice('device:'.length);
}

test.describe('a left drag on empty floor (#109)', () => {
	test('pans the camera in every tool, with an open hand over the floor and a closed one while it pans', async ({ page }) => {
		await open(page);
		for (const [key, tool] of [
			['1', 'select'],
			['2', 'build'],
			['3', 'probe'],
			['4', 'smoke']
		] as const) {
			await page.keyboard.press(key);
			await expect(hud(page)).toHaveAttribute('data-tool', tool);
			const at = await emptyFloor(page);
			// A left drag pans in every tool, so the floor shows the open hand in every tool (#109).
			expect(await cursor(page), `${tool}: the cursor over empty floor`).toBe('grab');
			const before = await focus(page);
			const pinned = await probes(page).count();
			await page.mouse.down();
			await page.mouse.move(at.x + 60, at.y + 40, { steps: 6 });
			await expect(view(page), `${tool}: the drag is the camera’s`).toHaveAttribute('data-dragging', 'true');
			expect(await cursor(page)).toBe('grabbing');
			await page.mouse.move(at.x + 140, at.y + 90, { steps: 6 });
			await page.mouse.up();
			await expect(view(page)).not.toHaveAttribute('data-dragging', 'true');
			await expect.poll(() => focus(page), `${tool}: the camera panned`).not.toBe(before);
			// A drag is no click: no Probe, no smoke, nothing chosen.
			await expect(probes(page)).toHaveCount(pinned);
			await expect(releasing(page)).toHaveCount(0);
			await expect(hud(page)).not.toHaveAttribute('data-selection', /./);
			// Past the double click, so the next press is one of its own.
			await page.waitForTimeout(600);
		}
	});

	test('a still click still pins a Probe, and a still hold still releases smoke, without moving the camera', async ({ page }) => {
		await open(page);
		await page.keyboard.press('3');
		const at = await emptyFloor(page);
		const before = await focus(page);
		await page.mouse.click(at.x, at.y);
		await expect(probes(page)).toHaveCount(1);
		// A wobble under the slop is still a click.
		await page.waitForTimeout(600);
		const next = await emptyFloor(page);
		await page.mouse.move(next.x + 30, next.y - 30);
		await page.mouse.down();
		await page.mouse.move(next.x + 33, next.y - 28);
		await page.mouse.up();
		await expect(probes(page)).toHaveCount(2);

		await page.keyboard.press('4');
		await page.mouse.move(at.x, at.y);
		await page.mouse.down();
		await expect(releasing(page), 'a held press releases smoke').toBeVisible({ timeout: 10_000 });
		await page.mouse.up();
		await expect(releasing(page)).toHaveCount(0);
		expect(await focus(page)).toBe(before);
	});

	test('a press on a fan still drags the fan, not the camera', async ({ page }) => {
		await open(page);
		const id = await placeFan(page);
		// Nothing chosen, so the press is on the fan's body and not on the handles round a chosen one.
		const floor = await emptyFloor(page);
		await page.mouse.click(floor.x, floor.y);
		await expect(hud(page)).not.toHaveAttribute('data-selection', /./);
		await page.waitForTimeout(600);
		const from = await pointAt(page, 'device');
		expect(from.id).toBe(id);
		// A press on it takes hold of it in every tool, so it shows the pointer in every tool, never the floor's open hand.
		for (const [key, tool] of [['3', 'probe'], ['4', 'smoke'], ['1', 'select']] as const) {
			await page.keyboard.press(key);
			await expect(hud(page)).toHaveAttribute('data-tool', tool);
			await page.mouse.move(from.x + 1, from.y);
			await page.mouse.move(from.x, from.y);
			await expect.poll(() => cursor(page), `a device keeps its own cursor with the ${tool} tool`).toBe('pointer');
		}
		const was = await span(page, `device:${id}`, from);
		await page.mouse.move(from.x, from.y);
		const before = await focus(page);
		await page.mouse.down();
		await page.mouse.move(from.x + 20, from.y, { steps: 6 });
		await page.mouse.move(from.x + 40, from.y, { steps: 6 });
		await expect(view(page)).not.toHaveAttribute('data-dragging', 'true');
		await page.mouse.up();
		expect(await focus(page), 'the camera stayed put').toBe(before);
		// The press chose the fan it dragged, and the fan came along under the pointer.
		await expect(hud(page)).toHaveAttribute('data-selection', `device:${id}`);
		await page.waitForTimeout(300);
		const now = await span(page, `device:${id}`, { x: from.x + 40, y: from.y });
		expect(now.left - was.left, 'the fan moved right with the pointer').toBeGreaterThan(20);
	});

	test('the pointer shows wherever a press takes a fan, its floor symbol too, and the open hand starts where a press pans', async ({ page }) => {
		await open(page);
		const id = await placeFan(page);
		const floor = await emptyFloor(page);
		await page.mouse.click(floor.x, floor.y);
		await expect(hud(page)).not.toHaveAttribute('data-selection', /./);
		await page.keyboard.press('3');
		await expect(hud(page)).toHaveAttribute('data-tool', 'probe');
		await page.waitForTimeout(600);
		const from = await pointAt(page, 'device');
		expect(from.id).toBe(id);
		// Down the column through the fan, to where the cursor stops calling it the fan: past its body, on the floor symbol's far edge.
		const column: Point[] = [];
		for (let y = from.y; y <= from.y + 200; y += 1) column.push({ x: from.x, y });
		const values = await readAt(page, column, 'data-hovered');
		const edge = values.findIndex((value) => value !== `device:${id}`);
		expect(edge, 'the cursor leaves the fan within 200 px').toBeGreaterThan(0);
		const inside = column[edge - 2];
		const outside = column[edge + 4];
		await page.mouse.move(inside.x - 1, inside.y);
		await page.mouse.move(inside.x, inside.y);
		await expect.poll(() => cursor(page), 'just inside the edge').toBe('pointer');
		await page.mouse.move(outside.x - 1, outside.y);
		await page.mouse.move(outside.x, outside.y);
		await expect.poll(() => cursor(page), 'just outside the edge').toBe('grab');
		// A drag from just outside pans the camera and takes nothing.
		const before = await focus(page);
		await page.mouse.down();
		await page.mouse.move(outside.x + 60, outside.y + 40, { steps: 6 });
		await expect(view(page), 'the drag is the camera’s').toHaveAttribute('data-dragging', 'true');
		await page.mouse.move(outside.x + 140, outside.y + 90, { steps: 6 });
		await page.mouse.up();
		await expect(view(page)).not.toHaveAttribute('data-dragging', 'true');
		await expect.poll(() => focus(page), 'the camera panned').not.toBe(before);
		await expect(hud(page)).not.toHaveAttribute('data-selection', /./);
	});
});

test.describe('a mouse resting at the edge of the world (#110)', () => {
	/** Rests the mouse at a point for a while, then says whether the camera's focus moved. */
	async function rest(page: Page, at: { x: number; y: number }) {
		await page.mouse.move(at.x, at.y, { steps: 4 });
		const before = await focus(page);
		await page.waitForTimeout(700);
		return (await focus(page)) !== before;
	}

	test('pans the camera at the world’s edge, and never over the HUD’s bars at the window’s edge', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await open(page);
		await expect(view(page)).not.toHaveAttribute('data-opening', 'playing', { timeout: 30_000 });
		const onCanvas = (at: { x: number; y: number }) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', at);
		// The HUD's bars float 16 px in from the window's edge and reach into the 28 px band: resting on them pans nothing.
		const bar = (await page.locator('.hud-top button').first().boundingBox())!;
		const clock = (await page.locator('.hud-bottom button').first().boundingBox())!;
		for (const [name, at] of [
			['the top bar', { x: bar.x + bar.width / 2, y: 20 }],
			['the bottom bar', { x: clock.x + clock.width / 2, y: 880 }]
		] as const) {
			expect(await onCanvas(at), `${name} is over the world`).toBe(false);
			expect(await rest(page, at), name).toBe(false);
		}
		// Between the top bar and the weather the world reaches the window's top edge, and resting there pans.
		expect(await onCanvas({ x: 780, y: 3 })).toBe(true);
		expect(await rest(page, { x: 780, y: 3 }), 'the world’s top edge').toBe(true);
		expect(await rest(page, { x: 720, y: 450 }), 'the middle of the world').toBe(false);
		expect(await rest(page, { x: 3, y: 500 }), 'the world’s left edge').toBe(true);
		// A button held at the edge is a press, not a rest.
		await page.mouse.down({ button: 'right' });
		const held = await focus(page);
		await page.waitForTimeout(600);
		expect(await focus(page), 'a held button').toBe(held);
		await page.mouse.up({ button: 'right' });
		// Let go, a mouse resting in the band pans on without having to move, after a click too.
		const panning = async () => {
			const from = await focus(page);
			await page.waitForTimeout(700);
			return (await focus(page)) !== from;
		};
		expect(await panning(), 'resting on after the button is let go').toBe(true);
		await page.mouse.move(780, 3, { steps: 4 });
		await page.mouse.down();
		await page.mouse.up();
		expect(await panning(), 'resting on after a click in the band').toBe(true);
	});

	test('a mouse that rests in the band through the opening drift pans once the drift ends, without moving (#120)', async ({ page }) => {
		test.setTimeout(150_000);
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		// No `?camera=`, so the opening drift plays.
		await page.goto('/experiments/airflow?cell=0.3');
		await expect(view(page)).toHaveAttribute('data-opening', 'playing', { timeout: 60_000 });
		await page.mouse.move(780, 3, { steps: 4 });
		expect(await page.evaluate(() => document.elementFromPoint(780, 3)?.tagName)).toBe('CANVAS');
		await expect(view(page)).toHaveAttribute('data-opening', 'ended', { timeout: 30_000 });
		const before = await focus(page);
		await expect.poll(() => focus(page), { message: 'the resting mouse pans', timeout: 5_000 }).not.toBe(before);
	});

	/** Opens the page with the opening drift and the mouse at rest in the band on the loading screen (a button held too, if named), and
	 * waits for the drift to end. The world waits for its models, so holding them keeps the loading screen up until the mouse is there. */
	async function restOnTheLoadingScreen(page: Page, button?: 'right') {
		test.setTimeout(180_000);
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		let release!: () => void;
		const resting = new Promise<void>((resolve) => (release = resolve));
		await page.route('**/airflow/models/**', async (route) => {
			await resting;
			await route.continue();
		});
		const under = () => page.evaluate(() => document.elementFromPoint(780, 3)?.closest('.loading, canvas')?.tagName);
		// No `?camera=`, so the opening drift plays.
		await page.goto('/experiments/airflow?cell=0.3');
		await page.locator('.loading').waitFor();
		await page.mouse.move(775, 8);
		await page.mouse.move(780, 3);
		if (button) await page.mouse.down({ button });
		expect(await under(), 'the mouse rests on the loading screen').toBe('DIV');
		release();
		await expect(view(page)).toHaveAttribute('data-opening', 'ended', { timeout: 90_000 });
		expect(await under(), 'the mouse is over the world').toBe('CANVAS');
	}
	const pans = async (page: Page) => {
		const from = await focus(page);
		await page.waitForTimeout(1_500);
		return (await focus(page)) !== from;
	};

	test('a mouse that comes to rest on the loading screen pans once the drift ends, without moving (#123)', async ({ page }) => {
		await restOnTheLoadingScreen(page);
		expect(await pans(page), 'the resting mouse pans').toBe(true);
	});

	test('a right button held since the loading screen does not pan, and once let go the mouse pans (#123)', async ({ page }) => {
		await restOnTheLoadingScreen(page, 'right');
		expect(await pans(page), 'the held button').toBe(false);
		await page.mouse.up({ button: 'right' });
		expect(await pans(page), 'resting on once the button is let go').toBe(true);
	});

	test('does nothing for reduced motion', async ({ page }) => {
		await open(page);
		expect(await rest(page, { x: 780, y: 3 })).toBe(false);
	});
});

test.describe('the camera’s controls (#111)', () => {
	const hint = (page: Page) => page.getByRole('note', { name: 'Camera controls' });
	const panel = (page: Page) => page.getByRole('dialog', { name: 'Camera controls' });

	test('a tilt drag that wobbles a pixel sideways is not a turn: the hint stays (#119)', async ({ page }) => {
		await open(page);
		await expect(hint(page)).toBeVisible({ timeout: 10_000 });
		const pitch = await view(page).getAttribute('data-pitch');
		await page.mouse.move(720, 400);
		await page.mouse.down({ button: 'right' });
		await page.mouse.move(720, 450, { steps: 5 });
		await page.mouse.move(721, 451);
		await page.mouse.move(721, 520, { steps: 5 });
		await page.mouse.up({ button: 'right' });
		await expect(view(page)).not.toHaveAttribute('data-pitch', pitch!);
		await expect(view(page)).toHaveAttribute('data-turned', 'false');
		await expect(hint(page)).toBeVisible();
		expect(await page.evaluate(() => localStorage.getItem('airflow:camera-hint-gone'))).toBeNull();
	});

	test('a hint names the mouse’s camera controls, opens the full list, and once dismissed does not come back', async ({ page }) => {
		await open(page);
		await expect(hint(page)).toBeVisible({ timeout: 10_000 });
		await expect(hint(page)).toContainText('Drag');
		await expect(hint(page)).toContainText('Right-drag');
		await expect(hint(page)).toContainText('Scroll');
		// Only its buttons take the pointer: its words let a click through to the world.
		const words = (await hint(page).locator('li').first().boundingBox())!;
		const through = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x: words.x + words.width / 2, y: words.y + words.height / 2 });
		expect(through, 'what a click on the hint’s words reaches').toBe('CANVAS');
		const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).include('.camera-hint').analyze();
		expect(scan.violations.map((v) => v.id)).toEqual([]);

		// From the keyboard, so the focus has a button to go back to (WebKit does not focus a button a click lands on).
		const more = hint(page).getByRole('button', { name: 'All controls' });
		await more.focus();
		await page.keyboard.press('Enter');
		await expect(panel(page)).toBeVisible();
		for (const words of ['Right-drag', 'Turn and tilt', 'Middle-drag', 'Q / E', 'W A S D', 'Home', 'Rest at an edge']) await expect(panel(page)).toContainText(words);
		const full = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
		expect(full.violations.map((v) => v.id)).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(panel(page)).toHaveCount(0);
		await expect(more, 'the focus goes back to the button that opened the list').toBeFocused();

		await hint(page).getByRole('button', { name: 'Dismiss the camera hint' }).click();
		await expect(hint(page)).toHaveCount(0);
		await page.reload();
		await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
		await page.waitForTimeout(2500);
		await expect(hint(page), 'a later visit').toHaveCount(0);
		// The list stays reachable from the bottom bar, by keyboard too.
		const button = page.locator('.hud-bottom').getByRole('button', { name: 'Camera controls' });
		await button.focus();
		await page.keyboard.press('Enter');
		await expect(panel(page)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(button).toBeFocused();
	});

	test('turning the camera puts the hint away for good', async ({ page }) => {
		await open(page);
		await expect(hint(page)).toBeVisible({ timeout: 10_000 });
		await page.mouse.move(720, 450);
		await page.mouse.down({ button: 'right' });
		await page.mouse.move(820, 450, { steps: 6 });
		await page.mouse.up({ button: 'right' });
		await expect(hint(page)).toHaveCount(0);
		await page.reload();
		await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
		await page.waitForTimeout(2500);
		await expect(hint(page)).toHaveCount(0);
	});

	test('the Q key, a turn of the visitor’s own, puts the hint away for good too', async ({ page }) => {
		await open(page);
		await expect(hint(page)).toBeVisible({ timeout: 10_000 });
		await view(page).focus();
		await page.keyboard.press('q');
		await expect(hint(page)).toHaveCount(0);
		expect(await page.evaluate(() => localStorage.getItem('airflow:camera-hint-gone'))).not.toBeNull();
	});

	test('a change of home turns the camera, but the visitor did not, so the hint stays and comes back on the next visit', async ({ page }) => {
		// The page's own view, not the share link's: the link already faces the way the Studio does.
		await page.goto('/experiments/airflow?cell=0.3');
		await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
		await expect(hint(page)).toBeVisible({ timeout: 10_000 });
		const yaw = await view(page).getAttribute('data-yaw');
		await page.getByRole('button', { name: /^Scenario:/ }).click();
		await page.locator('#hud-scenarios').getByRole('button', { name: /^The smoky day/ }).click();
		await expect(page.getByRole('button', { name: /^Home:/ })).toHaveAttribute('aria-label', 'Home: Studio');
		await expect(view(page), 'the new home turned the camera').not.toHaveAttribute('data-yaw', yaw ?? '');
		await page.waitForTimeout(500);
		expect(await page.evaluate(() => localStorage.getItem('airflow:camera-hint-gone')), 'nothing stored').toBeNull();
		await page.keyboard.press('Escape');
		await expect(hint(page)).toBeVisible();
		await page.reload();
		await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
		await expect(hint(page), 'back on the next visit').toBeVisible({ timeout: 10_000 });
	});

	test('waits for the opening’s drift to end', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		await page.goto('/experiments/airflow?cell=0.3');
		await expect(view(page)).toHaveAttribute('data-opening', 'playing', { timeout: 60_000 });
		await expect(hint(page)).toHaveCount(0);
		await expect(view(page)).toHaveAttribute('data-opening', 'ended', { timeout: 30_000 });
		await expect(hint(page)).toBeVisible({ timeout: 10_000 });
	});
});

test.describe('the camera’s controls on a touch screen (#111)', () => {
	test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent });
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
	});

	test('names the touch gestures instead', async ({ page }) => {
		await page.goto(PAGE);
		await expect(view(page)).toHaveAttribute('data-state', 'live', { timeout: 60_000 });
		const note = page.getByRole('note', { name: 'Camera controls' });
		await expect(note).toBeVisible({ timeout: 10_000 });
		await expect(note).toContainText('One finger');
		await expect(note).toContainText('Pinch');
		await expect(note).toContainText('Twist');
		await expect(note).not.toContainText('Right-drag');
		await note.getByRole('button', { name: 'All controls' }).tap();
		const dialog = page.getByRole('dialog', { name: 'Camera controls' });
		await expect(dialog).toContainText('Twist two fingers');
		await expect(dialog).not.toContainText('Right-drag');
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);

		// The same list from the View sheet, which closes as the list opens: Escape puts the focus on the View button that opens the sheet.
		const viewButton = page.locator('[aria-controls="hud-view-sheet"]');
		await viewButton.tap();
		await page.locator('#hud-view-sheet .grip').tap();
		const button = page.locator('#hud-view-sheet').getByRole('button', { name: 'Camera controls' });
		await expect(button).toBeVisible();
		await button.focus();
		await page.keyboard.press('Enter');
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(viewButton, 'the focus is not lost to the page').toBeFocused();
	});
});

test.describe('turning a fan (#112)', () => {
	/** The last thing said to a screen reader. */
	const said = (page: Page) => live(page).textContent();

	test('the wheel turns a carried fan a step a notch, Shift a fine step, and does not zoom; a pinch still zooms', async ({ page }) => {
		await open(page);
		await page.keyboard.press('2');
		await page.locator(`.card[data-model="${boxFan.id}"]`).click();
		await expect(hud(page)).toHaveAttribute('data-carrying', '');
		const at = await emptyFloor(page);
		await page.mouse.move(at.x + 4, at.y + 4);
		const zoom = await view(page).getAttribute('data-zoom');
		await page.mouse.wheel(0, 100);
		await expect(live(page)).toContainText(`${boxFan.name} faces`);
		const first = await said(page);
		await page.mouse.wheel(0, 100);
		await expect.poll(() => said(page), 'a second notch turns it again').not.toBe(first);
		await page.mouse.wheel(0, -100);
		await expect.poll(() => said(page), 'a notch back turns it back').toBe(first);
		await page.keyboard.down('Shift');
		await page.mouse.wheel(0, 100);
		await page.keyboard.up('Shift');
		await expect.poll(() => said(page), 'Shift turns it a fine step').not.toBe(first);
		await page.waitForTimeout(300);
		expect(await view(page).getAttribute('data-zoom'), 'the camera did not zoom').toBe(zoom);
		await page.keyboard.down('Control');
		await page.mouse.wheel(0, -60);
		await page.keyboard.up('Control');
		await expect.poll(() => view(page).getAttribute('data-zoom'), 'a pinch still zooms').not.toBe(zoom);
		await page.keyboard.press('Escape');
		await expect(hud(page)).not.toHaveAttribute('data-carrying', '');
		// With nothing carried, the wheel zooms again.
		const after = await view(page).getAttribute('data-zoom');
		await page.mouse.wheel(0, 200);
		await expect.poll(() => view(page).getAttribute('data-zoom')).not.toBe(after);
	});

	test('a placed fan’s turn ring and aim ring turn it, with a pointer, a tooltip, and the Inspector following', async ({ page }) => {
		await open(page);
		await placeFan(page);
		await page.locator('[aria-controls="hud-inspector"]').click();
		const faces = page.locator('#hud-inspector').getByRole('slider', { name: 'Faces' });
		const aim = page.locator('#hud-inspector').getByRole('slider', { name: 'Aim' });
		await expect(faces).toBeVisible();

		/** Moves the mouse over the world until the HUD says it is over this ring, and returns that point. */
		const ringAt = async (part: 'turn' | 'tilt') => {
			// Steps of 26 px across and 18 down, inside a ring's 44 px band.
			const points = await grid(page, { x: 0.1, y: 0.15 }, { x: 0.75, y: 0.9 }, { x: 0.018, y: 0.02 });
			const at = points[(await readAt(page, points, 'data-handle')).indexOf(part)];
			if (!at) throw new Error(`No ${part} ring under the pointer.`);
			await page.mouse.move(at.x, at.y);
			return at;
		};

		// A ring takes a press in every tool, so it has the pointer in every tool.
		for (const [key, tool] of [['3', 'probe'], ['4', 'smoke'], ['1', 'select']] as const) {
			await page.keyboard.press(key);
			await expect(hud(page)).toHaveAttribute('data-tool', tool);
			await ringAt('turn');
			expect(await cursor(page), `over the turn ring with the ${tool} tool`).toBe('pointer');
		}
		const turn = await ringAt('turn');
		expect(await cursor(page)).toBe('pointer');
		await expect(page.locator('.label[data-ring]')).toContainText('Turn ring');
		const facing = await faces.inputValue();
		await page.mouse.down();
		await page.mouse.move(turn.x + 50, turn.y - 40, { steps: 8 });
		await page.mouse.move(turn.x + 80, turn.y - 90, { steps: 8 });
		await page.mouse.up();
		await expect.poll(() => faces.inputValue(), 'the Faces slider follows the turn ring').not.toBe(facing);
		expect(Number(await faces.inputValue()) % 15, 'the turn snaps to 15°').toBe(0);

		const tilt = await ringAt('tilt');
		await expect(page.locator('.label[data-ring]')).toContainText('Aim ring');
		const aimed = await aim.inputValue();
		await page.mouse.down();
		await page.mouse.move(tilt.x, tilt.y - 30, { steps: 8 });
		await page.mouse.move(tilt.x + 10, tilt.y - 60, { steps: 8 });
		await page.mouse.up();
		await expect.poll(() => aim.inputValue(), 'the Aim slider follows the aim ring').not.toBe(aimed);
		expect(Number(await aim.inputValue()) % 5, 'the aim snaps to 5°').toBe(0);

		// A still click on a ring opens the fan's menu beside it. Where the menu leaves the ring in view, the ring under the pointer keeps its
		// pointer and its tooltip after the click, moved or not.
		const first = await ringAt('tilt');
		await page.mouse.down();
		await page.mouse.up();
		await expect(hud(page)).toHaveAttribute('data-menu', '');
		const points = await grid(page, { x: 0.1, y: 0.15 }, { x: 0.75, y: 0.9 }, { x: 0.018, y: 0.02 });
		const parts = await readAt(page, points, 'data-handle');
		const shown = await page.evaluate((points) => points.map(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS'), points);
		const index = parts.findIndex((part, i) => part !== null && shown[i]);
		expect(index, `a ring in view beside the menu, from ${JSON.stringify(first)}`).toBeGreaterThanOrEqual(0);
		const [at, part] = [points[index], parts[index]!];
		await page.mouse.move(at.x, at.y);
		await page.mouse.down();
		await page.mouse.up();
		await expect(hud(page)).toHaveAttribute('data-handle', part);
		expect(await cursor(page), 'after a still click on the ring').toBe('pointer');
		await page.mouse.move(at.x + 1, at.y);
		await expect(hud(page)).toHaveAttribute('data-handle', part);
		await expect(page.locator('.label[data-ring]')).toContainText(part === 'turn' ? 'Turn ring' : 'Aim ring');
	});

	test('a ring under a still mouse is let go once another fan is added from the catalog, or its fan is removed, from the keyboard', async ({ page }) => {
		await open(page);
		const first = await placeFan(page);
		const points = await grid(page, { x: 0.1, y: 0.15 }, { x: 0.75, y: 0.9 }, { x: 0.018, y: 0.02 });
		const ring = points[(await readAt(page, points, 'data-handle')).indexOf('turn')];
		expect(ring, `a turn ring of ${first}`).toBeTruthy();
		await page.mouse.move(ring.x, ring.y);
		await expect(hud(page)).toHaveAttribute('data-handle', 'turn');
		await expect(page.locator('.label[data-ring]')).toContainText('Turn ring');

		// Another fan from the catalog, with the keys: the mouse stays on the first fan's ring, which is no longer drawn.
		const second = await placeFan(page);
		expect(second).not.toBe(first);
		await expect(hud(page)).not.toHaveAttribute('data-handle', /./);
		await expect(page.locator('.label[data-ring]')).toHaveCount(0);

		// The second fan's turn ring, at a point its menu leaves in view once a still click there opens it.
		const parts = await readAt(page, points, 'data-handle');
		let at: Point | undefined;
		for (const [i, point] of points.entries()) {
			if (parts[i] !== 'turn') continue;
			await page.mouse.move(point.x, point.y);
			await page.mouse.down();
			await page.mouse.up();
			await expect(hud(page)).toHaveAttribute('data-menu', '');
			const shown = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
			if (shown && (await hud(page).getAttribute('data-handle')) === 'turn') {
				at = point;
				break;
			}
			await page.keyboard.press('Escape');
		}
		expect(at, `a turn ring of ${second} clear of its menu`).toBeTruthy();
		await expect(page.locator('.label[data-ring]')).toContainText('Turn ring');

		// Remove it from its menu with the keys: the mouse stays where the ring was, over empty floor now.
		await hud(page).getByRole('button', { name: 'Remove', exact: true }).focus();
		await page.keyboard.press('Enter');
		await expect(live(page)).toHaveText(`${boxFan.name} removed.`);
		await expect(hud(page)).not.toHaveAttribute('data-handle', /./);
		await expect(page.locator('.label[data-ring]')).toHaveCount(0);
		await expect.poll(() => cursor(page), 'the open hand over the floor where the ring was').toBe('grab');
	});
});
