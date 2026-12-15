import { expect, test } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import { DEVICE_MODELS } from '../../src/lib/experiments/airflow/devices/catalog';
import { planById } from '../../src/lib/experiments/airflow/homes/plans';
import { DeviceEditor, type EditorHost } from '../../src/lib/experiments/airflow/scene/deviceEditor';
import type { Point3 } from '../../src/lib/experiments/airflow/scene/deviceMath';
import { DeviceMeshes } from '../../src/lib/experiments/airflow/scene/deviceMeshes';
import { Home } from '../../src/lib/experiments/airflow/scene/look/home';
import { Materials } from '../../src/lib/experiments/airflow/scene/look/materials';
import { wallDistance } from '../../src/lib/experiments/airflow/scene/selection';
import type { DeviceState } from '../../src/lib/experiments/airflow/state';

/**
 * A device behind a standing wall is not under the pointer, and a drag does not land on the floor behind one, as a probe's pick and
 * a carried device's do not. The camera stands at eye height in the Two-bedroom's bathroom, looking east and down at the wall it shares
 * with Bedroom 2 (x = 7.8), with every wall standing. The editor asks the page's wall test (`Selection.walled`), given here as the same
 * ray against the standing walls.
 */

const plan = planById('two-bedroom')!;
const models = new Map(DEVICE_MODELS.map((model) => [model.id, model]));
const fan = DEVICE_MODELS.find((model) => model.kind === 'box-fan')!;
const WALL_X = 7.8;

function scene(x: number, yaw = 0, mode: 'up' | 'cutaway' = 'up') {
	const home = new Home(plan, new Materials(1, null), null, { furniture: false });
	home.update({ camera: { x: 6.2, z: 6 }, focus: { x: mode === 'up' ? 7 : 9.5, z: 6 }, zoom: 0.1 }, mode, 0, true);
	for (const surface of home.pickables) surface.updateMatrixWorld(true);
	const camera = new PerspectiveCamera(50, 1.6, 0.05, 400);
	camera.position.set(6.2, 1.6, 6);
	camera.lookAt(9.5, 0.4, 6);
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld(true);
	const device: DeviceState = { id: 'fan', model: fan.id, x, z: 6, y: 0, yaw, tilt: 0, power: 1, height: 0, oscillation: { on: false, sweep: 90, period: 8 } };
	const meshes = new DeviceMeshes(models);
	meshes.update([device], 0, 1.1, null);
	meshes.group.updateMatrixWorld(true);
	const walled = (point: Point3) => {
		const o = camera.position;
		const d = new Vector3(point.x - o.x, point.y - o.y, point.z - o.z);
		const length = d.length();
		d.normalize();
		return wallDistance([o.x, o.y, o.z], [d.x, d.y, d.z], home.walls.standingBoxes()) < length - 1e-3;
	};
	const moves: [number, number][] = [];
	const host: EditorHost = { camera, devices: meshes, models, height: () => 900, surfaces: () => home.pickables, footprint: () => plan, walled, select: () => {}, move: (_id, mx, mz) => moves.push([mx, mz]), turn: () => {}, aim: () => {} };
	const at = (px: number, py: number, pz: number) => {
		const p = new Vector3(px, py, pz).project(camera);
		return { x: p.x, y: p.y };
	};
	return { editor: new DeviceEditor(host), device, moves, at, walled };
}

test('a press on a fan behind a standing wall takes nothing, and one on a fan in front of it takes the fan', () => {
	const behind = scene(9);
	expect(behind.walled({ x: 9, y: 0.3, z: 6 }), 'the wall is in front of the fan').toBe(true);
	expect(behind.editor.grabAt(behind.at(9, 0.3, 6), null)).toBeNull();
	const front = scene(7);
	expect(front.editor.grabAt(front.at(7, 0.2, 6), null)).toEqual({ part: 'body', id: 'fan' });
});

test('a fan dragged over a standing wall stays on the near side, and follows the pointer on the floor in front of it', () => {
	const { editor, device, moves, at } = scene(7);
	const press = at(7, 0.2, 6);
	const grab = editor.grabAt(press, null)!;
	editor.dragTo(grab, press, 'start', device);
	editor.dragTo(grab, at(7.4, 0, 6.4), 'move', device);
	expect(moves.at(-1)?.[0], 'on the near floor the fan moves').toBeGreaterThan(7.2);
	const before = moves.length;
	editor.dragTo(grab, at(9.5, 0, 6), 'move', device);
	editor.dragTo(grab, at(9.5, 0, 6), 'end', device);
	expect(moves.length, 'over the wall the fan is not moved').toBe(before);
	for (const [x] of moves) expect(x).toBeLessThan(WALL_X);
});

test('a fan near a wall, pressed high on its body, slides along the wall: the floor seen through it is behind the wall, but the fan is not', () => {
	for (const [x, yaw, high] of [
		[7.45, 0, 0.5],
		[7.6, 90, 0.5],
		[7.45, 0, 0.3],
		[7, 0, 0.5]
	] as const) {
		const { editor, device, moves, at } = scene(x, yaw);
		const press = at(x, high, 6);
		const grab = editor.grabAt(press, null);
		expect(grab, `${x} ${yaw} ${high}: the press takes the fan`).toEqual({ part: 'body', id: 'fan' });
		editor.dragTo(grab!, press, 'start', device);
		for (const dz of [0.1, 0.2, 0.3, 0.4, 0.5]) editor.dragTo(grab!, at(x, high, 6 + dz), 'move', device);
		expect(moves.length, `${x} ${yaw} ${high}: the fan follows`).toBe(5);
		expect(moves.at(-1)![1], `${x} ${yaw} ${high}: along the wall`).toBeGreaterThan(6.4);
		for (const [mx] of moves) expect(mx).toBeLessThan(WALL_X);
	}
});

test('in cutaway, a fan standing just past a cut wall slides along it, and a fan dragged over the cut wall follows the pointer', () => {
	// The cut wall hides a band of floor behind it from this camera, while the fan standing in that band shows above the wall.
	for (const high of [0.3, 0.5]) {
		const { editor, device, moves, at, walled } = scene(8.15, 0, 'cutaway');
		expect(walled({ x: 8.15, y: 0, z: 6 }), 'the floor under the fan is hidden').toBe(true);
		const press = at(8.15, high, 6);
		const grab = editor.grabAt(press, null)!;
		expect(grab).toEqual({ part: 'body', id: 'fan' });
		editor.dragTo(grab, press, 'start', device);
		for (const dz of [0.1, 0.2, 0.3, 0.4, 0.5]) editor.dragTo(grab, at(8.15, high, 6 + dz), 'move', device);
		expect(moves.length, `pressed at ${high} m, the fan follows`).toBe(5);
	}
	const { editor, device, moves, at } = scene(7, 0, 'cutaway');
	const press = at(7, 0.5, 6);
	const grab = editor.grabAt(press, null)!;
	editor.dragTo(grab, press, 'start', device);
	editor.dragTo(grab, at(8.4, 0, 6), 'move', device);
	expect(moves.at(-1)?.[0], 'over the cut wall').toBeGreaterThan(WALL_X);
});
