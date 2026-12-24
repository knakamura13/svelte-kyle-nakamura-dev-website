import { expect, test } from '@playwright/test';
import { PerspectiveCamera } from 'three';
import { plans } from '../../src/lib/experiments/airflow/homes/plans';
import { farDistance, pose } from '../../src/lib/experiments/airflow/scene/camera/sims';
import { roomMiddle } from '../../src/lib/experiments/airflow/scene/look/home';
import { LabelLayer } from '../../src/lib/experiments/engine/labels';

/**
 * A Home's map labels on a phone, turned all the way round, with the real `LabelLayer` and camera and stand-in elements of about the
 * sizes the page gives them. No label covers another, and a Room's name that nothing covers stands where it would with nothing else on
 * the map: making room for one label must not move or hide another (it hid "Primary bathroom" twice, #131).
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
		return this.dataset.tone === 'room' ? Math.round(this.parts[0].textContent.length * 6.1 + 20) : this.dataset.tone === 'compass' ? 23 : 132;
	}
	get offsetHeight() {
		return this.hidden ? 0 : this.dataset.tone === 'room' ? 22 : this.dataset.tone === 'compass' ? 17 : 27;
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
interface Box {
	name: string;
	left: number;
	top: number;
	right: number;
	bottom: number;
}
/** Labels are put down to a tenth of a pixel, so two that touch may read as this far over or off one another. */
const ROUNDING = 0.11;
const covers = (a: Box, b: Box, gap: number) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

/** A Home's labels as the scene adds them: the Rooms' names, and with `all` the compass letters and a Probe's label at `probe`. */
function mapOf(plan: Plan, all: boolean, probe: [number, number] | null) {
	const layer = new LabelLayer(new StandIn() as unknown as HTMLElement);
	const labels: { name: string; el: StandIn }[] = [];
	const add = (name: string, tone: string, group: string | undefined, x: number, y: number, z: number) => {
		const label = layer.add({ name, tone, group, value: tone === 'probe' ? '0.4 mph' : undefined });
		label.position.set(x, y, z);
		labels.push({ name, el: label.el as unknown as StandIn });
	};
	for (const room of plan.rooms) {
		const [x, z] = roomMiddle(room);
		add(room.name, 'room', 'rooms', x, 1.6, z);
	}
	if (all) {
		add('N', 'compass', 'compass', plan.width / 2, 0, -1.8);
		add('E', 'compass', 'compass', plan.width + 1.8, 0, plan.depth / 2);
		add('S', 'compass', 'compass', plan.width / 2, 0, plan.depth + 1.8);
		add('W', 'compass', 'compass', -1.8, 0, plan.depth / 2);
		if (probe) add('Probe 1', 'probe', undefined, probe[0], 1.2, probe[1]);
	}
	return (camera: PerspectiveCamera): Box[] => {
		layer.update(camera, WIDTH, HEIGHT);
		return labels
			.filter(({ el }) => !el.hidden)
			.map(({ name, el }) => {
				const [left, top] = /translate\(([-\d.]+)px, ([-\d.]+)px/.exec(el.style.transform)!.slice(1).map(Number);
				return { name, left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
			});
	};
}

for (const plan of plans)
	test(`${plan.name}: all the way round, no label covers another and every uncovered Room name stays`, () => {
		const bounds = { width: plan.width, depth: plan.depth, ceiling: plan.ceiling };
		const far = farDistance(bounds, (45 * Math.PI) / 180, WIDTH / HEIGHT);
		const camera = new PerspectiveCamera(45, WIDTH / HEIGHT, 0.05, 600);
		const wrong = new Set<string>();
		let covered = 0;
		// No Probe, and one in the middle of each Room and off it, so that its label meets the names from every side.
		const probes: ([number, number] | null)[] = [null, ...plan.rooms.flatMap((room): [number, number][] => { const [x, z] = roomMiddle(room); return [[x, z], [x + 1, z + 0.6]]; })];
		for (const probe of probes) {
			const map = mapOf(plan, true, probe);
			const alone = mapOf(plan, false, null);
			for (const zoom of [0.7, 0.9])
				for (let degrees = 0; degrees < 360; degrees++) {
					const { position, target } = pose({ x: plan.width / 2, z: plan.depth / 2, yaw: (degrees * Math.PI) / 180, zoom, tilt: 0 }, bounds, far);
					camera.position.set(...position);
					camera.lookAt(...target);
					camera.updateMatrixWorld();
					const shown = map(camera);
					const at = `at ${degrees} degrees, zoom ${zoom}, ${probe ? `a probe at ${probe}` : 'no probe'}`;
					for (const [i, a] of shown.entries()) for (const b of shown.slice(i + 1)) if (covers(a, b, -ROUNDING)) wrong.add(`${a.name} over ${b.name} ${at}`);
					const pinned = shown.find(({ name }) => name === 'Probe 1');
					for (const name of alone(camera)) {
						if (pinned && covers(name, pinned, ROUNDING)) covered++;
						else if (!shown.some((label) => label.name === name.name && label.left === name.left && label.top === name.top)) wrong.add(`${name.name} moved or hidden ${at}`);
					}
				}
		}
		expect([...wrong].slice(0, 20)).toEqual([]);
		expect(covered, 'the probes do cover names, so there is something to check').toBeGreaterThan(0);
	});
