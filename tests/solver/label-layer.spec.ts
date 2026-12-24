import { expect, test } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import { plans } from '../../src/lib/experiments/airflow/homes/plans';
import { farDistance, pose } from '../../src/lib/experiments/airflow/scene/camera/sims';
import { roomMiddle } from '../../src/lib/experiments/airflow/scene/look/home';
import { LabelLayer, type LabelOptions } from '../../src/lib/experiments/engine/labels';

/**
 * The map's labels while the camera turns, with the real `LabelLayer` and camera and stand-in elements of about the sizes the page gives
 * them on a phone. A label that made way holds its side for a while, so that it does not hop to and fro. On its own that rule hid
 * "Primary bathroom" once the House was turned to 292 degrees, though the page names it when it opens on that view.
 */

const WIDTH = 390;
const HEIGHT = 844;

/** As much of an element as `Label` uses. */
class StandIn {
	className = '';
	textContent = '';
	hidden = false;
	dataset: Record<string, string> = {};
	style = { transform: '' };
	private readonly parts: StandIn[] = [];
	append(...parts: StandIn[]) {
		this.parts.push(...parts);
	}
	remove() {}
	get offsetWidth() {
		if (this.hidden) return 0;
		if (this.dataset.tone === 'compass') return 23;
		return this.dataset.tone === 'room' ? Math.round(this.parts[0].textContent.length * 6.1 + 20) : 134;
	}
	get offsetHeight() {
		if (this.hidden) return 0;
		if (this.dataset.tone === 'compass') return 17;
		return this.dataset.tone === 'room' ? 22 : 26;
	}
}

const scope = globalThis as { document?: unknown };
const realDocument = scope.document;
test.beforeAll(() => {
	scope.document = { createElement: () => new StandIn() };
});
test.afterAll(() => {
	scope.document = realDocument;
});

type Plan = (typeof plans)[number];

/** A Home's labels as the scene adds them: Room names, then compass letters, and a pinned probe's, which gives way to nothing. */
function labelsOf(plan: Plan, probe: boolean) {
	const layer = new LabelLayer(new StandIn() as unknown as HTMLElement);
	const labels: { name: string; el: StandIn }[] = [];
	const add = (options: LabelOptions, x: number, y: number, z: number) => {
		const label = layer.add({ side: 'above', ...options });
		label.position.set(x, y, z);
		labels.push({ name: options.name, el: label.el as unknown as StandIn });
	};
	for (const room of plan.rooms) {
		const [x, z] = roomMiddle(room);
		add({ name: room.name, tone: 'room', group: 'rooms' }, x, 1.6, z);
	}
	const compass: [string, number, number][] = [
		['N', plan.width / 2, -1.8],
		['E', plan.width + 1.8, plan.depth / 2],
		['S', plan.width / 2, plan.depth + 1.8],
		['W', -1.8, plan.depth / 2]
	];
	for (const [name, x, z] of compass) add({ name, tone: 'compass', group: 'rooms' }, x, 0, z);
	const [x, z] = roomMiddle(plan.rooms[0]);
	if (probe) add({ name: 'Probe 1', value: '0.05 m/s', tone: 'probe' }, x + 1, 1.2, z + 0.6);
	return {
		/** The boxes of the labels that show from `camera`. */
		from(camera: PerspectiveCamera) {
			layer.update(camera, WIDTH, HEIGHT);
			return labels
				.filter(({ el }) => !el.hidden)
				.map(({ name, el }) => {
					const [, left, top] = /translate\(([-\d.]+)px, ([-\d.]+)px/.exec(el.style.transform)!.map(Number);
					return { name, left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
				});
		}
	};
}

for (const plan of plans)
	test(`${plan.name}: turned all the way round, no two labels overlap and each one shows wherever the view, opened afresh, would show it`, () => {
		const box = { width: plan.width, depth: plan.depth, ceiling: plan.ceiling };
		const far = farDistance(box, 45, WIDTH / HEIGHT);
		const camera = new PerspectiveCamera(45, WIDTH / HEIGHT, 0.05, 600);
		const overlaps = new Set<string>();
		const lost = new Set<string>();
		let hidden = 0;
		for (const probe of [false, true])
			for (const way of [1, -1]) {
				const turned = labelsOf(plan, probe);
				for (let degrees = 0; degrees <= 720; degrees += 0.5) {
					const { position, target } = pose({ x: plan.width / 2, z: plan.depth / 2, yaw: (way * degrees * Math.PI) / 180, zoom: 0.9, tilt: 0 }, box, far);
					camera.position.set(...position);
					camera.lookAt(new Vector3(...target));
					camera.updateMatrixWorld();
					const shown = turned.from(camera);
					const at = `${way * degrees} degrees, ${probe ? 'a' : 'no'} probe`;
					for (const [i, a] of shown.entries())
						for (const b of shown.slice(i + 1))
							if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlaps.add(`${a.name} over ${b.name} at ${at}`);
					const names = new Set(shown.map(({ name }) => name));
					for (const { name } of labelsOf(plan, probe).from(camera)) if (!names.has(name)) lost.add(`${name} at ${at}`);
					hidden += plan.rooms.length + 4 + Number(probe) - shown.length;
				}
			}
		expect([...overlaps]).toEqual([]);
		expect([...lost]).toEqual([]);
		// The House is where labels run out of room, so that the check above has something to find.
		if (plan.id === 'house') expect(hidden).toBeGreaterThan(0);
	});
