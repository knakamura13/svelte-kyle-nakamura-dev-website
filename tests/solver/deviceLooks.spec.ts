import { expect, test } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { DEVICE_MODELS, FAN_MODELS, PURIFIER_MODELS } from '../../src/lib/experiments/airflow/devices/catalog';
import { outletDirection, samples } from '../../src/lib/experiments/airflow/devices/openings';
import { glbNodes, glbPart, hits, type GlbNode } from './glbMesh';
import type { Opening, PurifierModel } from '../../src/lib/experiments/airflow/devices/types';

/**
 * A purifier's 3D model must have its grilles where the solver draws and blows (`devices/openings.ts`): a model whose inlet
 * is drawn on the front while the solver draws air in at the back would be a lie. These read each model's GLB (its parts'
 * names and the bounds of their vertices, which glTF stores) and hold the parts named `purifier-inlet-<n>` and
 * `purifier-outlet-<n>` to the catalog's openings, to 5 mm. A grille may sit up to 15 mm inside the body behind a flat
 * opening (the well under the Core 300's vanes), or inside its line all round for a band: that side of it is held to 15 mm.
 */

const ROOT = 'static/airflow/models/devices';
const MM = 0.001;

interface Bounds {
	min: [number, number, number];
	max: [number, number, number];
}

/** Each named node's mesh bounds in the model's frame (the exporter applies every transform, so nodes carry none). */
function parts(file: string): Map<string, Bounds> {
	const glb = readFileSync(file);
	expect(glb.readUInt32LE(0), 'a GLB file').toBe(0x46546c67);
	const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
	const out = new Map<string, Bounds>();
	for (const node of json.nodes) {
		expect(
			node.translation ?? node.rotation ?? node.scale ?? node.matrix,
			`${node.name} carries no transform`
		).toBeUndefined();
		if (node.mesh === undefined) continue;
		const bounds: Bounds = {
			min: [Infinity, Infinity, Infinity],
			max: [-Infinity, -Infinity, -Infinity]
		};
		for (const primitive of json.meshes[node.mesh].primitives) {
			const accessor = json.accessors[primitive.attributes.POSITION];
			for (let a = 0; a < 3; a++) {
				bounds.min[a] = Math.min(bounds.min[a], accessor.min[a]);
				bounds.max[a] = Math.max(bounds.max[a], accessor.max[a]);
			}
		}
		out.set(node.name, bounds);
	}
	return out;
}

/** An opening's bounds in the model's frame, and the side of them that faces into the body (axis, and -1 for its low end), if it is flat. */
function openingBounds(model: PurifierModel, opening: Opening) {
	const bounds: Bounds = {
		min: [Infinity, Infinity, Infinity],
		max: [-Infinity, -Infinity, -Infinity]
	};
	for (const s of samples(model, opening, 0.002))
		for (let a = 0; a < 3; a++) {
			bounds.min[a] = Math.min(bounds.min[a], s.point[a]);
			bounds.max[a] = Math.max(bounds.max[a], s.point[a]);
		}
	let inward: [axis: number, end: -1 | 1] | null = null;
	if (opening.shape === 'ring' || opening.shape === 'slot') inward = [1, -1];
	if (opening.shape === 'panel')
		inward = { front: [2, 1], back: [2, -1], left: [0, 1], right: [0, -1] }[opening.face] as [
			number,
			-1 | 1
		];
	return { bounds, inward };
}

const withLooks = PURIFIER_MODELS.filter((model) => model.look);

test('every fan and purifier has a 3D model', () => {
	for (const model of DEVICE_MODELS) expect(model.look, model.id).toBe(model.id);
});

for (const model of withLooks) {
	test(`${model.name}: its model is small, stands on the floor in the body's size, and has its grilles where the catalog's openings are`, () => {
		const file = `${ROOT}/${model.look}.glb`;
		expect(statSync(file).size, 'under 1.5 MB').toBeLessThan(1.5e6);
		const found = parts(file);

		// The body: its base on the floor, centred, as wide, deep and tall as the catalog says to 5 mm (a cord or a foot may stick out behind or below).
		const all: Bounds = {
			min: [Infinity, Infinity, Infinity],
			max: [-Infinity, -Infinity, -Infinity]
		};
		for (const [name, b] of found)
			if (!/cord|grommet/.test(name))
				for (let a = 0; a < 3; a++) {
					all.min[a] = Math.min(all.min[a], b.min[a]);
					all.max[a] = Math.max(all.max[a], b.max[a]);
				}
		const { width, depth, height } = model.body;
		expect(all.min[1], 'on the floor').toBeCloseTo(0, 3);
		expect(Math.abs(all.max[1] - height), 'as tall as the body').toBeLessThan(5 * MM);
		expect(Math.abs(all.max[0] - all.min[0] - width), 'as wide as the body').toBeLessThan(5 * MM);
		expect(Math.abs(all.max[2] - all.min[2] - depth), 'as deep as the body').toBeLessThan(5 * MM);
		for (const a of [0, 2])
			expect(Math.abs(all.max[a] + all.min[a]) / 2, `centred on axis ${a}`).toBeLessThan(5 * MM);

		expect(found.has('purifier-lamp'), 'a display that lights while it runs').toBe(true);
		for (const [role, openings] of [
			['inlet', model.inlets],
			['outlet', model.outlets]
		] as const) {
			const named = [...found.keys()].filter((name) => name.startsWith(`purifier-${role}-`));
			expect(named.sort(), `one part per ${role}`).toEqual(
				openings.map((_, n) => `purifier-${role}-${n}`).sort()
			);
			openings.forEach((opening, n) => {
				const part = found.get(`purifier-${role}-${n}`)!;
				const { bounds, inward } = openingBounds(model, opening);
				for (let a = 0; a < 3; a++)
					for (const end of [-1, 1] as const) {
						const drawn = end < 0 ? part.min[a] : part.max[a];
						const want = end < 0 ? bounds.min[a] : bounds.max[a];
						// A band's grille may sit inside the body's line all round (the Eleva's lower cylinder is narrower than its drum).
						const recessed = (inward && inward[0] === a && inward[1] === end) || (opening.shape === 'band' && a !== 1 && end * drawn < end * want);
						const slack = recessed ? 15 * MM : 5 * MM;
						expect(
							Math.abs(drawn - want),
							`${role} ${n}: the ${end < 0 ? 'low' : 'high'} end on axis ${'xyz'[a]} (drawn ${drawn.toFixed(4)}, catalog ${want.toFixed(4)})`
						).toBeLessThanOrEqual(slack);
					}
			});
		}
	});
}

test.describe('each purifier outlet is open as much as the catalog says', () => {
	for (const model of PURIFIER_MODELS.filter((m) => m.look))
		test(`${model.name}: seen along its jet, its drawn grille leaves open the share the jet speed is worked from`, async () => {
			// The jet's speed is the flow over the outlet's open area (`Outlet.open`), so the drawn slats, vanes or blades must leave that
			// share open. A ray along the jet through each of the solver's points of the opening is open if it meets none of the grille's
			// faces, the well's floor under them aside.
			for (const [n, outlet] of model.outlets.entries()) {
				const part = await glbPart(`${ROOT}/${model.look}.glb`, `purifier-outlet-${n}`);
				const direction = outletDirection(model, outlet);
				const floor = Math.min(...part.positions.map((p) => p[1])) + 0.0011;
				const faces: number[][][] = [];
				for (let t = 0; t < part.indices.length; t += 3) {
					const tri = [0, 1, 2].map((k) => part.positions[part.indices[t + k]]);
					if (Math.max(...tri.map((p) => p[1])) > floor) faces.push(tri);
				}
				const points = samples(model, outlet, 0.002);
				let open = 0;
				for (const { point } of points) {
					const origin = point.map((v, a) => v + direction[a] * 0.03);
					const back = direction.map((v) => -v);
					if (!faces.some(([a, b, c]) => hits(origin, back, a, b, c, 0.06))) open++;
				}
				// A grille whose holes its texture cuts (the Eleva's honeycomb) is solid as geometry: the build measures its texture's open
				// share and gives it to the part.
				const drawn = part.alphaMode === 'MASK' ? (part.extras.open as number) : open / points.length;
				expect(drawn, `${model.id} outlet ${n}: its open share is recorded`).toBeGreaterThan(0);
				expect(Math.abs(drawn - (outlet.open ?? 1)), `${model.id} outlet ${n}: drawn ${drawn.toFixed(3)}, catalog ${outlet.open ?? 1}`).toBeLessThan(0.02);
			}
		});
});


/**
 * A fan's 3D model turns its rotor where the solver blows (`headPosition`, `scene/deviceMeshes.ts`): the blades' tips sweep the
 * catalog's diameter, round the body's middle for a box or window fan, and round the head's origin for a pedestal fan, whose pole
 * slides inside its base's tube between the lowest and the highest head the catalog allows.
 */
test.describe('each fan model turns its blades where the solver blows', () => {
	/** The bounds of a set of nodes' meshes together. */
	const union = (nodes: GlbNode[]) => {
		const min: [number, number, number] = [Infinity, Infinity, Infinity];
		const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
		for (const node of nodes)
			if (node.bounds)
				for (let a = 0; a < 3; a++) {
					min[a] = Math.min(min[a], node.bounds.min[a]);
					max[a] = Math.max(max[a], node.bounds.max[a]);
				}
		return { min, max };
	};
	/** The nodes under `name`, itself included. */
	const under = (nodes: Map<string, GlbNode>, name: string) => {
		const out: GlbNode[] = [];
		for (const [n, node] of nodes) {
			let p: string | null = n;
			while (p && p !== name) p = nodes.get(p)!.parent;
			if (p === name) out.push(node);
		}
		return out;
	};

	for (const model of FAN_MODELS.filter((m) => m.look))
		test(model.name, async () => {
			const file = `${ROOT}/${model.look}.glb`;
			expect(statSync(file).size, 'under 1.5 MB').toBeLessThan(1.5e6);
			const nodes = glbNodes(file);
			for (const [name, node] of nodes) expect(node.turned, `${name} is only moved, never turned or scaled`).toBe(false);
			const blades = nodes.get('fan-blades');
			expect(blades?.bounds, 'a rotor').toBeTruthy();
			// Its tips sweep the catalog's diameter, to 5 mm, round its own axis, glTF z.
			const rotor = await glbPart(file, 'fan-blades');
			const reach = Math.max(...rotor.positions.map(([x, y]) => Math.hypot(x, y)));
			expect(Math.abs(reach - model.diameter / 2), `the blades' tips (${reach.toFixed(4)} m from the axis)`).toBeLessThan(5 * MM);

			if (model.kind === 'pedestal-fan') {
				const [base, pole, head, yoke] = ['fan-base', 'fan-pole', 'fan-head', 'fan-yoke'].map((n) => nodes.get(n));
				expect(base && pole && head && yoke, 'a base, a pole, a head and its yoke').toBeTruthy();
				expect(yoke!.parent === 'fan-head' || under(nodes, 'fan-head').includes(yoke!), 'the yoke is part of the head').toBe(true);
				const drop = head!.extras.pole;
				expect(typeof drop === 'number' && drop > 0, 'the head says where the pole meets it').toBe(true);
				// The rotor turns on the head's axis, in front of the point the head turns about.
				const off = blades!.origin.map((v, a) => v - head!.origin[a]);
				expect(Math.hypot(off[0], off[1]), 'the rotor on the head’s axis').toBeLessThan(5 * MM);
				expect(off[2], 'in front of the pivot').toBeLessThan(0);
				expect(off[2], 'by less than 20 cm').toBeGreaterThan(-0.2);
				// The base stands on the floor, as wide as the catalog's body.
				const foot = union(under(nodes, 'fan-base'));
				expect(foot.min[1], 'on the floor').toBeCloseTo(0, 3);
				expect(Math.abs(foot.max[0] - foot.min[0] - model.body.width), 'the base as wide as the body').toBeLessThan(5 * MM);
				// The inner tube slides inside the outer: never out of it at the highest head, never through the floor at the lowest.
				const tube = union(under(nodes, 'fan-pole'));
				const length = pole!.origin[1] - tube.min[1];
				const [low, high] = model.heightRange!;
				const outerTop = foot.max[1];
				expect(high - (drop as number) - length, 'the inner tube still 3 cm inside the outer at the highest head').toBeLessThan(outerTop - 0.03);
				expect(low - (drop as number) - length, 'and above the floor at the lowest').toBeGreaterThan(0.01);
				// The yoke reaches down to the top of the inner tube.
				const stem = union(under(nodes, 'fan-yoke'));
				expect(stem.min[1] - head!.origin[1], 'the yoke reaches the pole').toBeLessThanOrEqual(-(drop as number) + 2 * MM);
			} else {
				// The body stands on the floor in the catalog's size, centred, the rotor at its middle.
				const all = union([...nodes].filter(([n]) => !/cord/.test(n)).map(([, node]) => node));
				const { width, depth, height } = model.body;
				expect(all.min[1], 'on the floor').toBeCloseTo(0, 3);
				expect(Math.abs(all.max[1] - height), 'as tall as the body').toBeLessThan(5 * MM);
				expect(Math.abs(all.max[0] - all.min[0] - width), 'as wide as the body').toBeLessThan(5 * MM);
				expect(Math.abs(all.max[2] - all.min[2] - depth), 'as deep as the body').toBeLessThan(5 * MM);
				for (const a of [0, 2]) expect(Math.abs(all.max[a] + all.min[a]) / 2, `centred on axis ${a}`).toBeLessThan(5 * MM);
				const want = [0, height / 2, 0];
				for (let a = 0; a < 3; a++) expect(Math.abs(blades!.origin[a] - want[a]), `the rotor at the body's middle on axis ${'xyz'[a]}`).toBeLessThan(5 * MM);
			}
		});
});
