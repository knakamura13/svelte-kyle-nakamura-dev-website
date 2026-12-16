import { expect, test } from '@playwright/test';
import { Box3, Vector3, type CylinderGeometry, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { DEVICE_MODELS, FAN_MODELS, PURIFIER_MODELS } from '../../src/lib/experiments/airflow/devices/catalog';
import { aimVector, headPosition, oscillatedYaw, rotorPosition } from '../../src/lib/experiments/airflow/devices/model';
import { newDevice } from '../../src/lib/experiments/airflow/devices/placement';
import { deviceInputs } from '../../src/lib/experiments/airflow/devices/solver';
import {
	openingArea,
	outletDirection,
	samples,
	toWorld
} from '../../src/lib/experiments/airflow/devices/openings';
import type { DeviceModel } from '../../src/lib/experiments/airflow/devices/types';
import { planById } from '../../src/lib/experiments/airflow/homes/plans';
import { rasterizePlan } from '../../src/lib/experiments/airflow/homes/rasterize';
import { BLADE_TURNS, DeviceMeshes } from '../../src/lib/experiments/airflow/scene/deviceMeshes';
import { windowSeat } from '../../src/lib/experiments/airflow/scene/deviceMath';
import { Grid } from '../../src/lib/experiments/airflow/solver/grid';
import { AIR } from '../../src/lib/experiments/airflow/solver/types';
import type { DeviceState } from '../../src/lib/experiments/airflow/state';

/**
 * The devices the world draws must point and sit where the solver's fans do: a fan the page draws facing
 * east but pushing north would be a lie. These compare what is drawn (`headPose`) with what `devices/solver.ts` reads
 * (`aimVector`, `headPosition`, `oscillatedYaw`), and a purifier's drawn intake and outlet with the cells the solver
 * cleans and blows through.
 */

const models = new Map<string, DeviceModel>(DEVICE_MODELS.map((m) => [m.id, m]));
const plan = planById('two-bedroom')!;

function placed(modelId: string, patch: Partial<DeviceState> = {}): DeviceState {
	const made = newDevice(plan, models.get(modelId)!, []);
	if (!('device' in made)) throw new Error(made.reason);
	return { ...made.device, power: 1, ...patch };
}

const close = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 6) => {
	for (let n = 0; n < 3; n++) expect(a[n], `axis ${n}`).toBeCloseTo(b[n], digits);
};

test.describe('a fan stand-in', () => {
	for (const model of FAN_MODELS.filter((m) => m.kind !== 'window-fan')) {
		test(`${model.name} blows where the solver's fan does, from where it does, at every yaw and tilt`, () => {
			const meshes = new DeviceMeshes(models);
			for (const yaw of [0, 90, 180, 270, 37.5]) {
				for (const tilt of [-20, 0, 45]) {
					const device = placed(model.id, { yaw, tilt });
					meshes.update([device], 0);
					const pose = meshes.headPose(device.id)!;
					close(pose.forward.toArray(), aimVector(yaw, tilt));
					close(pose.position.toArray(), headPosition(model, device));
				}
			}
			meshes.dispose();
		});
	}

	test('an oscillating pedestal fan turns its head with the sweep, as the solver does', () => {
		const model = FAN_MODELS.find((m) => m.kind === 'pedestal-fan')!;
		const device = placed(model.id, { yaw: 180, oscillation: { on: true, sweep: 80, period: 8 } });
		const meshes = new DeviceMeshes(models);
		for (const time of [0, 2, 4, 6, 7.3]) {
			meshes.update([device], time);
			close(meshes.headPose(device.id)!.forward.toArray(), aimVector(oscillatedYaw(device, time), 0));
		}
		expect(oscillatedYaw(device, 2), 'a quarter period is the widest swing').toBeCloseTo(180 + 40, 6);
		meshes.dispose();
	});

	test('a pedestal fan blows from its blades, which turn in front of the point its head turns about, wherever its aim and sweep carry them', () => {
		const raster = rasterizePlan(plan, 0.05, { furniture: false });
		const { h, sx, sxy } = new Grid(raster.spec);
		const centreOf = (cell: number) => [((cell % sx) + 0.5) * h, (Math.floor((cell % sxy) / sx) + 0.5) * h, (Math.floor(cell / sxy) + 0.5) * h];
		const meshes = new DeviceMeshes(models);
		for (const model of FAN_MODELS.filter((m) => m.kind === 'pedestal-fan')) {
			expect(model.rotorAhead, `${model.name} says where its blades turn`).toBeGreaterThan(0);
			for (const [tilt, time] of [[0, 0], [-15, 2], [30, 5.5]]) {
				const device = placed(model.id, { yaw: 120, tilt, oscillation: { on: true, sweep: 80, period: 8 } });
				const aim = aimVector(oscillatedYaw(device, time), tilt);
				const rotor = rotorPosition(model, device, aim);
				const head = headPosition(model, device);
				close(rotor, [0, 1, 2].map((a) => head[a] + aim[a] * model.rotorAhead!));
				// The solver's disk is centred there: the weighted middle of its cells is within a quarter of a cell of it.
				const disk = deviceInputs({ devices: [device], models, raster, fluid: AIR, time }).fans[0];
				const middle = [0, 0, 0];
				let total = 0;
				disk.cells.forEach((cell, n) => {
					total += disk.cellWeight[n];
					centreOf(cell).forEach((v, a) => (middle[a] += v * disk.cellWeight[n]));
				});
				for (let a = 0; a < 3; a++) expect(Math.abs(middle[a] / total - rotor[a]), `${model.name} aimed ${tilt}°: the disk's middle on axis ${a}`).toBeLessThan(h / 4);
				// And the blades are drawn there, on the stand-in's face 4 mm in front.
				meshes.update([device], time);
				const blades = meshes.group.getObjectByName('fan-blades')!.getWorldPosition(new Vector3());
				close(blades.toArray(), [0, 1, 2].map((a) => rotor[a] + aim[a] * 0.004), 4);
			}
		}
		meshes.dispose();
	});

	test('a window fan faces into the home, and one set to blow out faces the other way', () => {
		const model = FAN_MODELS.find((m) => m.kind === 'window-fan')!;
		const window = plan.openings.find((o) => o.id === 'bedroom-1-window')!;
		const seat = windowSeat(plan, window);
		const device = placed(model.id, { x: seat.x, y: seat.y, z: seat.z, yaw: seat.yaw, opening: window.id, intake: true });
		const meshes = new DeviceMeshes(models);
		meshes.update([device], 0);
		close(meshes.headPose(device.id)!.forward.toArray(), aimVector(seat.yaw, 0));
		meshes.update([{ ...device, intake: false }], 0);
		const inward = aimVector(seat.yaw, 0);
		close(meshes.headPose(device.id)!.forward.toArray(), [-inward[0], 0, -inward[2]]);
		close(meshes.headPose(device.id)!.position.toArray(), headPosition(model, device));
		meshes.dispose();
	});
});

test.describe('a purifier stand-in', () => {
	const raster = rasterizePlan(plan, 0.05, { furniture: false });
	const { h, sx, sxy } = new Grid(raster.spec);
	/** The centre of a cell, in the scene's axes. */
	const centreOf = (cell: number) => new Vector3(((cell % sx) + 0.5) * h, (Math.floor((cell % sxy) / sx) + 0.5) * h, (Math.floor(cell / sxy) + 0.5) * h);

	/** Whether a point lies in a cell, with a hair of slack for a point on its boundary. */
	const inCell = (cell: number, p: readonly number[]) =>
		[0, 1, 2].every((a) => Math.abs(p[a] - centreOf(cell).getComponent(a)) <= h / 2 + 2e-3);

	for (const model of PURIFIER_MODELS) {
		test(`${model.name} draws its intake and outlets where the solver draws and blows, at every yaw`, () => {
			const meshes = new DeviceMeshes(models);
			for (const yaw of [0, 90, 37.5, 200]) {
				const device = placed(model.id, { yaw });
				meshes.update([device], 0);
				const item = meshes.group.children.find((c) => c.userData.deviceId === device.id)!;
				item.updateMatrixWorld(true);
				const { sinks, fans, fanIndex } = deviceInputs({
					devices: [device],
					models,
					raster,
					fluid: AIR,
					time: 0
				});
				const at: [number, number, number] = [device.x, device.y, device.z];
				const world = (opening: Parameters<typeof samples>[1]) =>
					samples(model, opening, 0.005).map((s) => toWorld(s.point, device.yaw, at));

				// Each opening is drawn: its grille's box holds every point of the opening, to within the grille's few millimetres.
				const parts = (name: string) =>
					item.children[0].children.filter((c) => c.name === name) as Mesh[];
				for (const [name, openings] of [
					['purifier-inlet', model.inlets],
					['purifier-outlet', model.outlets]
				] as const) {
					expect(parts(name), name).toHaveLength(openings.length);
					for (const part of parts(name)) {
						const box = new Box3().setFromObject(part).expandByScalar(0.006);
						for (const p of world(openings[part.userData.opening]))
							expect(
								box.containsPoint(new Vector3(...p)),
								`${name} ${part.userData.opening} drawn over ${p.map((v) => v.toFixed(3))} at yaw ${yaw}`
							).toBe(true);
					}
				}

				// The solver draws air in over the cells the inlets pass through and nowhere else, and blows it out of the outlets' cells.
				const inlets = model.inlets.flatMap(world);
				const outlets = model.outlets.flatMap(world);
				expect(
					sinks[0].cells.length,
					'more than the one cell an inlet in its outlet’s cells falls back to'
				).toBeGreaterThan(1);
				for (const cell of sinks[0].cells)
					expect(
						inlets.some((p) => inCell(cell, p)),
						`intake cell ${cell} on an inlet at yaw ${yaw}`
					).toBe(true);
				for (const cell of sinks[0].outlet.cells)
					expect(
						outlets.some((p) => inCell(cell, p)),
						`outlet cell ${cell} on an outlet at yaw ${yaw}`
					).toBe(true);
				expect(
					[...sinks[0].cells].some((cell) => sinks[0].outlet.cells.includes(cell)),
					'no cell both draws and blows'
				).toBe(false);
				expect(sinks[0].outlet.share.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);

				// Each outlet's jet blows the way the outlet faces, turned with the body, as wide as the opening, centred on it.
				const first = fanIndex.get(device.id)!;
				model.outlets.forEach((outlet, n) => {
					const jet = fans[first + n];
					const want = toWorld(outletDirection(model, outlet), device.yaw, null);
					for (let a = 0; a < 3; a++)
						expect(jet.normal[a], `outlet ${n}'s direction at yaw ${yaw}`).toBeCloseTo(want[a], 6);
					expect(
						jet.area / openingArea(model, outlet),
						`outlet ${n} as wide as the opening`
					).toBeCloseTo(1, 2);
					const points = world(outlet);
					const middle = [0, 1, 2].map(
						(a) => points.reduce((sum, p) => sum + p[a], 0) / points.length
					);
					const centroid = new Vector3();
					let weight = 0;
					jet.cells.forEach((cell, c) => {
						centroid.addScaledVector(centreOf(cell), jet.cellWeight[c]);
						weight += jet.cellWeight[c];
					});
					centroid.divideScalar(weight);
					for (let a = 0; a < 3; a++)
						expect(
							Math.abs(centroid.getComponent(a) - middle[a]),
							`outlet ${n} centred on axis ${a} at yaw ${yaw}`
						).toBeLessThanOrEqual(h / 2 + 1e-6);
				});
			}
			meshes.dispose();
		});
	}
});

test.describe('the set of stand-ins', () => {
	test('follows the setup: added, moved, rebuilt for a new model or pedestal height, and removed', () => {
		const meshes = new DeviceMeshes(models);
		const box = placed('air-king-9723');
		const pedestal = placed('air-king-9119', { x: 3, z: 3 });
		meshes.update([box, pedestal], 0);
		expect(meshes.group.children).toHaveLength(2);
		expect(meshes.group.children.map((c) => c.userData.deviceId).sort()).toEqual([box.id, pedestal.id].sort());

		const before = meshes.group.children.find((c) => c.userData.deviceId === box.id);
		meshes.update([{ ...box, x: 1, z: 1 }, pedestal], 0);
		expect(meshes.group.children.find((c) => c.userData.deviceId === box.id), 'moving does not rebuild').toBe(before);
		expect(before!.position.x).toBe(1);

		const pedestalBefore = meshes.group.children.find((c) => c.userData.deviceId === pedestal.id);
		meshes.update([box, { ...pedestal, height: pedestal.height + 0.2 }], 0);
		expect(meshes.group.children.find((c) => c.userData.deviceId === pedestal.id), 'a new height rebuilds the pole').not.toBe(pedestalBefore);
		expect(meshes.headPose(pedestal.id)!.position.y).toBeCloseTo(pedestal.height + 0.2, 6);

		meshes.update([box], 0);
		expect(meshes.headPose(pedestal.id)).toBeNull();
		expect(meshes.group.children).toHaveLength(1);
		meshes.update([], 0);
		expect(meshes.group.children).toHaveLength(0);
	});

	test('a device whose model is not in the catalog is left out instead of breaking the frame', () => {
		const meshes = new DeviceMeshes(models);
		meshes.update([{ ...placed('air-king-9723'), model: 'no-such-model' }], 0);
		expect(meshes.group.children).toHaveLength(0);
	});

	test('a device shows that it runs as a real one does: a fan’s blades turn light, and a purifier’s outlet turns light and its lamp lights up; nothing is drawn for the air', () => {
		const meshes = new DeviceMeshes(models);
		const material = (id: string, part: string) => {
			const item = meshes.group.children.find((c) => c.userData.deviceId === id)!;
			return (item.getObjectByName(part) as Mesh<CylinderGeometry, MeshStandardMaterial>).material;
		};
		const lightness = (id: string, part: string) => material(id, part).color.getHSL({ h: 0, s: 0, l: 0 }).l;
		const fan = placed('air-king-9723', { id: 'fan', power: 0 });
		const purifier = placed(PURIFIER_MODELS[0].id, { id: 'purifier', x: 3, z: 3, power: 0 });
		meshes.update([fan, purifier], 0);
		const off = { blades: lightness('fan', 'fan-blades'), outlet: lightness('purifier', 'purifier-outlet') };
		expect(material('purifier', 'purifier-lamp').emissive.getHex(), 'the lamp of a purifier that is off').toBe(0);
		expect(material('purifier', 'purifier-lamp').color.getHex(), 'is the outlet’s grey, so it shows nothing').toBe(material('purifier', 'purifier-outlet').color.getHex());
		meshes.update([{ ...fan, power: 1 / 3 }, { ...purifier, power: 0.25 }], 0);
		expect(lightness('fan', 'fan-blades'), 'the blades of a fan that runs').toBeGreaterThan(off.blades);
		expect(lightness('purifier', 'purifier-outlet'), 'the outlet of a purifier that runs').toBeGreaterThan(off.outlet);
		expect(material('purifier', 'purifier-lamp').emissive.getHex(), 'and its lamp is lit').not.toBe(0);
		expect(material('fan', 'fan-blades').emissive.getHex(), 'a fan has no lamp: its blades give no light').toBe(0);
		// The air a device moves is the streaks' and the smoke's to show: no cone over a running one.
		const geometries = new Set<string>();
		meshes.group.traverse((object) => geometries.add((object as Mesh).geometry?.type ?? ''));
		expect(geometries.has('ConeGeometry')).toBe(false);
		meshes.dispose();
		expect(meshes.group.children).toHaveLength(0);
	});

	test('a fan’s blades turn on the page’s own clock, not the simulated one, so they never seem to stand still or run backward; a film sets them where its time puts them', () => {
		// A five-bladed rotor, the most blades of any fan here, moves at most a third of the way to its next blade between two frames at
		// 30 frames a second: further, and the eye reads it as crawling, still or turning back.
		expect((BLADE_TURNS * 360) / 30, 'degrees a frame at full power and 30 frames a second').toBeLessThanOrEqual(360 / 5 / 3);
		const meshes = new DeviceMeshes(models);
		const rotor = () => meshes.group.getObjectByName('fan-blades')!.parent!;
		const fan = placed('air-king-9723', { id: 'fan', power: 1 });
		meshes.update([fan], 0);
		meshes.update([fan], 100);
		expect(rotor().rotation.z, 'a hundred simulated seconds turn nothing').toBe(0);
		const frame = 1 / 60;
		meshes.turnBlades(frame);
		expect(rotor().rotation.z, 'a frame of the page’s time at full power').toBeCloseTo(BLADE_TURNS * 2 * Math.PI * frame, 12);
		meshes.update([{ ...fan, power: 0.5 }], 100);
		meshes.turnBlades(frame);
		expect(rotor().rotation.z, 'and half as far at half power').toBeCloseTo(1.5 * BLADE_TURNS * 2 * Math.PI * frame, 12);
		meshes.update([{ ...fan, power: 0 }], 100);
		meshes.turnBlades(frame);
		expect(rotor().rotation.z, 'a fan that is off stands still').toBeCloseTo(1.5 * BLADE_TURNS * 2 * Math.PI * frame, 12);
		meshes.update([fan], 100);
		meshes.turnBlades({ at: 0.1 });
		const atFilm = rotor().rotation.z;
		expect(atFilm, 'a film’s frame at 0.1 s').toBeCloseTo((BLADE_TURNS * 2 * Math.PI * 0.1) % (2 * Math.PI), 12);
		const fresh = new DeviceMeshes(models);
		fresh.update([fan], 0);
		fresh.turnBlades({ at: 0.1 });
		expect(fresh.group.getObjectByName('fan-blades')!.parent!.rotation.z, 'is the same frame drawn without the ones before it').toBe(atFilm);
		// A pedestal fan is rebuilt for each new head height, as its height slider is dragged: its blades keep turning from where they were.
		const pedestal = placed('air-king-9119', { id: 'pedestal', power: 1 });
		const raised = new DeviceMeshes(models);
		raised.update([pedestal], 0);
		raised.turnBlades(0.1);
		const turned = raised.group.getObjectByName('fan-blades')!.parent!.rotation.z;
		raised.update([{ ...pedestal, height: pedestal.height + 0.01 }], 0);
		expect(raised.group.getObjectByName('fan-blades')!.parent!.rotation.z, 'a new head height keeps the blades’ turn').toBe(turned);
		raised.turnBlades(frame);
		expect(raised.group.getObjectByName('fan-blades')!.parent!.rotation.z, 'and they turn on from there').toBeCloseTo(turned + BLADE_TURNS * 2 * Math.PI * frame, 12);
		meshes.dispose();
		fresh.dispose();
		raised.dispose();
	});
});

test.describe('a device’s symbol', () => {
	/** The symbol group of a device and its arrow, as drawn. */
	const symbolOf = (meshes: DeviceMeshes, id: string) => {
		const item = meshes.group.children.find((c) => c.userData.deviceId === id)!;
		const symbol = item.children.find((c) => c.userData.symbol)!;
		const arrow = symbol.children[2] as Object3D;
		item.updateMatrixWorld(true);
		return { symbol, arrow };
	};

	test('lies at the height it is drawn at, whatever the device stands on, and on the floor unless asked', () => {
		const meshes = new DeviceMeshes(models);
		const fan = placed('air-king-9723', { y: 0.4 });
		for (const height of [0.02, 1.1, 2.0]) {
			meshes.update([fan], 0, height);
			const { symbol } = symbolOf(meshes, fan.id);
			expect(symbol.getWorldPosition(new Vector3()).y, `drawn at ${height} m`).toBeCloseTo(height + 0.03, 6);
		}
		meshes.update([fan], 0);
		expect(symbolOf(meshes, fan.id).symbol.getWorldPosition(new Vector3()).y, 'the floor, unless asked').toBeCloseTo(0.03, 6);
	});

	test('sits inside the home for a window fan, which stands on the wall line where the wall would hide the ring, and on the fan for every other', () => {
		const meshes = new DeviceMeshes(models);
		const window = plan.openings.find((o) => o.id === 'bedroom-1-window')!;
		const seat = windowSeat(plan, window);
		const windowFan = placed(FAN_MODELS.find((m) => m.kind === 'window-fan')!.id, { x: seat.x, y: seat.y, z: seat.z, yaw: seat.yaw, opening: window.id, intake: true });
		const box = placed('air-king-9723', { x: 3, z: 3, yaw: 90 });
		meshes.update([windowFan, box], 0);
		const place = (id: string) => symbolOf(meshes, id).symbol.getWorldPosition(new Vector3());
		const inward = aimVector(seat.yaw, 0);
		expect(place(windowFan.id).x).toBeCloseTo(seat.x + 0.32 * inward[0], 6);
		expect(place(windowFan.id).z).toBeCloseTo(seat.z + 0.32 * inward[2], 6);
		expect(place(box.id).x).toBeCloseTo(3, 6);
		expect(place(box.id).z).toBeCloseTo(3, 6);
		// An exhaust fan faces out, but it still stands in the same window, so its symbol stays inside the home.
		meshes.update([{ ...windowFan, intake: false }, box], 0);
		expect(place(windowFan.id).x).toBeCloseTo(seat.x + 0.32 * inward[0], 6);
		expect(place(windowFan.id).z).toBeCloseTo(seat.z + 0.32 * inward[2], 6);
	});

	test('has an arrow that points the way the fan blows in the plan, and follows an oscillating head', () => {
		const meshes = new DeviceMeshes(models);
		const pedestal = placed('air-king-9119', { yaw: 90, oscillation: { on: true, sweep: 80, period: 8 } });
		for (const time of [0, 2, 5]) {
			meshes.update([pedestal], time);
			const { arrow } = symbolOf(meshes, pedestal.id);
			// The arrow's tip is toward its local -z, so the tip's direction in the plan is the heading.
			const tip = new Vector3(0, 0, -1).transformDirection(arrow.parent!.matrixWorld);
			const heading = aimVector(oscillatedYaw(pedestal, time), 0);
			expect(tip.x, `x at ${time} s`).toBeCloseTo(heading[0], 6);
			expect(tip.z, `z at ${time} s`).toBeCloseTo(heading[2], 6);
		}
	});

	test('shows the arrow only while the fan runs, and greys the ring while it is off', () => {
		const meshes = new DeviceMeshes(models);
		const fan = placed('air-king-9723', { power: 0 });
		meshes.update([fan], 0);
		expect(symbolOf(meshes, fan.id).arrow.visible).toBe(false);
		const ring = () => (symbolOf(meshes, fan.id).symbol.children[1] as unknown as { material: { color: { getHex(): number } } }).material.color.getHex();
		const off = ring();
		meshes.update([{ ...fan, power: 1 }], 0);
		expect(symbolOf(meshes, fan.id).arrow.visible).toBe(true);
		expect(ring(), 'the ring is a different colour once it runs').not.toBe(off);
	});
});
