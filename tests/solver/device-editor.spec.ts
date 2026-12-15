import { expect, test } from '@playwright/test';
import { DoubleSide, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Vector2, Vector3, type Object3D } from 'three';
import { farDistance, pose } from '../../src/lib/experiments/airflow/scene/camera/sims';
import { DEVICE_MODELS } from '../../src/lib/experiments/airflow/devices/catalog';
import { headPosition } from '../../src/lib/experiments/airflow/devices/model';
import type { DeviceModel } from '../../src/lib/experiments/airflow/devices/types';
import { DeviceEditor, type EditorHost, type Grab } from '../../src/lib/experiments/airflow/scene/deviceEditor';
import { AirflowInput, SLOP_PX, type InputHost } from '../../src/lib/experiments/airflow/scene/input';
import { DeviceMeshes } from '../../src/lib/experiments/airflow/scene/deviceMeshes';
import { pickTarget, ToolInput, type PickScene } from '../../src/lib/experiments/airflow/scene/selection';
import type { DeviceState, Target, Tool } from '../../src/lib/experiments/airflow/state';

/**
 * The Stage's device editing with a real camera and the real meshes, in Node: three.js needs no graphics context for projection and
 * raycasting. A device is chosen by its symbol or its body, a chosen fan has a level turn ring and an upright aim ring, and a drag of
 * either gives the bearing or tilt the pointer is at, in the solver's degrees, snapped unless Shift is held.
 */
const models = new Map(DEVICE_MODELS.map((m) => [m.id, m]));
const kind = (k: DeviceModel['kind']) => DEVICE_MODELS.find((m) => m.kind === k)!;

const camera = new PerspectiveCamera(30, 1.5, 0.1, 400);
camera.position.set(6, 16, 21);
camera.lookAt(6, 0, 4);
camera.updateProjectionMatrix();
camera.updateMatrixWorld(true);

const ndcOf = (point: Vector3) => {
	const p = point.clone().project(camera);
	return { x: p.x, y: p.y };
};

const device = (model: DeviceModel, x: number, z: number, extra: Partial<DeviceState> = {}): DeviceState => ({
	id: 'd1',
	model: model.id,
	x,
	z,
	y: 0,
	yaw: 0,
	tilt: 0,
	power: 1,
	height: model.kind === 'pedestal-fan' && model.heightRange ? model.heightRange[0] : 0,
	oscillation: { on: false, sweep: 90, period: 8 },
	...extra
});

function setup(state: DeviceState) {
	const meshes = new DeviceMeshes(models);
	meshes.update([state], 0, 1.1, state.id);
	meshes.group.updateMatrixWorld(true);
	const floor = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial());
	floor.rotation.x = -Math.PI / 2;
	floor.position.set(6, 0, 4);
	floor.updateMatrixWorld(true);
	const calls = { select: [] as (string | null)[], move: [] as [string, number, number][], turn: [] as [string, number][], aim: [] as [string, number][] };
	const host: EditorHost = {
		camera,
		devices: meshes,
		models,
		height: () => 600,
		surfaces: () => [floor],
		footprint: () => ({ width: 12, depth: 8 }),
		select: (id) => calls.select.push(id),
		move: (id, x, z) => calls.move.push([id, x, z]),
		turn: (id, yaw) => calls.turn.push([id, yaw]),
		aim: (id, tilt) => calls.aim.push([id, tilt])
	};
	const editor = new DeviceEditor(host);
	editor.update(state);
	editor.group.updateMatrixWorld(true);
	return { editor, meshes, calls };
}

test.describe('choosing and handling a device on the Stage', () => {
	test('a press on the symbol on the slice, inside or on its ring, and on the body takes the device; empty floor takes nothing', () => {
		const fan = kind('box-fan');
		const state = device(fan, 3, 4);
		const { editor } = setup(state);
		// The disc inside the ring, at the slice's height (1.1 m).
		expect(editor.grabAt(ndcOf(new Vector3(3, 1.13, 4)), null)).toEqual({ part: 'body', id: 'd1' });
		expect(editor.grabAt(ndcOf(new Vector3(3.15, 1.13, 4.1)), null)).toEqual({ part: 'body', id: 'd1' });
		// The body, low down.
		expect(editor.grabAt(ndcOf(new Vector3(3, 0.25, 4)), null)).toEqual({ part: 'body', id: 'd1' });
		// Open floor well away from it.
		expect(editor.grabAt(ndcOf(new Vector3(8, 0, 5)), null)).toBeNull();
	});

	test('a chosen box or pedestal fan has a ring that turns it and a ring that aims it; a purifier and a window fan have neither', () => {
		for (const [model, handles] of [
			[kind('box-fan'), true],
			[kind('pedestal-fan'), true],
			[kind('air-purifier'), false],
			[kind('window-fan'), false]
		].filter(([m]) => m !== undefined) as [DeviceModel, boolean][]) {
			const state = device(model, 3, 4);
			const { editor } = setup(state);
			expect(editor.showingHandles, model.name).toBe(handles);
			expect(DeviceEditor.hasHandles(model)).toBe(handles);
		}
		const none = setup(device(kind('box-fan'), 3, 4));
		none.editor.update(null);
		expect(none.editor.showingHandles, 'nothing chosen, no handles').toBe(false);
	});

	test('the ring turns the device to face the pointer: east is 90, south 180, west 270, north 0', () => {
		for (const model of [kind('box-fan'), kind('pedestal-fan')]) {
			const state = device(model, 3, 4, { yaw: 30 });
			const { editor, calls } = setup(state);
			const head = new Vector3(...headPosition(model, state));
			const r = editor.handleRadius;
			// A point on the ring, east of the head: the press takes the turn handle.
			const east = head.clone().add(new Vector3(r, 0, 0));
			const grab = editor.grabAt(ndcOf(east), state.id);
			expect(grab, `${model.name}: the ring`).toEqual({ part: 'turn', id: 'd1' });
			editor.dragTo(grab!, ndcOf(east), 'start', state);
			for (const [dx, dz, bearing] of [
				[r, 0, 90],
				[0, r, 180],
				[-r, 0, 270],
				[0, -r, 0]
			]) {
				calls.turn.length = 0;
				editor.dragTo(grab!, ndcOf(head.clone().add(new Vector3(dx, 0, dz))), 'move', state);
				expect(calls.turn, `${model.name} to ${bearing}`).toHaveLength(1);
				const got = calls.turn[0][1];
				expect(Math.min(Math.abs(got - bearing), 360 - Math.abs(got - bearing)), `${model.name} to ${bearing}: ${got}`).toBeLessThan(1);
			}
			editor.dragTo(grab!, ndcOf(east), 'end', state);
			calls.turn.length = 0;
			editor.dragTo(grab!, ndcOf(east), 'move', state);
			expect(calls.turn, 'after the drag ends, moves do nothing').toEqual([]);
		}
	});

	test('a press on a chosen fan’s body takes the body, to move it, though the aim ring’s band crosses it on screen', () => {
		for (const fan of [kind('box-fan'), kind('pedestal-fan')])
			for (const yaw of [0, 90, 170]) {
				const state = device(fan, 3, 4, { yaw, tilt: 0 });
				const { editor } = setup(state);
				const head = ndcOf(new Vector3(...headPosition(fan, state)));
				expect(editor.grabAt(head, null), `${fan.kind} at ${yaw}°, not chosen`).toEqual({ part: 'body', id: 'd1' });
				expect(editor.grabAt(head, state.id), `${fan.kind} at ${yaw}°, chosen`).toEqual({ part: 'body', id: 'd1' });
				expect(editor.handleAt(head, state.id), `${fan.kind} at ${yaw}°: no ring lights up over it`).toBeNull();
			}
	});

	test('the handles are drawn from both sides, so the upright ring shows from behind the fan too', () => {
		const fan = kind('box-fan');
		const state = device(fan, 3, 4, { yaw: 0, tilt: 0 });
		const { editor } = setup(state);
		const sides: number[] = [];
		editor.group.traverse((object) => {
			if (object instanceof Mesh) for (const material of [object.material].flat()) sides.push(material.side);
		});
		expect(sides.length).toBeGreaterThan(0);
		expect(sides.every((side) => side === DoubleSide)).toBe(true);
	});

	test('the upright ring aims the device: its tilt follows the pointer up and down the ring, within the limits', () => {
		const fan = kind('box-fan');
		const state = device(fan, 3, 4, { yaw: 90, tilt: 10 });
		const { editor, calls } = setup(state);
		const head = new Vector3(...headPosition(fan, state));
		const r = editor.handleRadius;
		const onArc = (tilt: number) => {
			const climb = (tilt * Math.PI) / 180;
			// Yaw 90 faces east.
			return head.clone().add(new Vector3(Math.cos(climb) * r, Math.sin(climb) * r, 0));
		};
		const grab = editor.grabAt(ndcOf(onArc(10)), state.id);
		expect(grab).toEqual({ part: 'tilt', id: 'd1' });
		editor.dragTo(grab!, ndcOf(onArc(10)), 'start', state);
		for (const tilt of [-30, 0, 25, 50]) {
			calls.aim.length = 0;
			editor.dragTo(grab!, ndcOf(onArc(tilt)), 'move', state);
			expect(calls.aim, `to ${tilt}`).toHaveLength(1);
			expect(Math.abs(calls.aim[0][1] - tilt), `to ${tilt}: ${calls.aim[0][1]}`).toBeLessThan(3);
		}
		// Past the ends it stops at the limits (the experience clamps too).
		calls.aim.length = 0;
		editor.dragTo(grab!, ndcOf(onArc(85)), 'move', state);
		expect(calls.aim[0][1]).toBeLessThanOrEqual(60 + 1e-9);
	});

	test('the rings snap to 15° and 5°, and go freely with Shift held', () => {
		const fan = kind('box-fan');
		const state = device(fan, 3, 4, { yaw: 90, tilt: 0 });
		const { editor, calls } = setup(state);
		const head = new Vector3(...headPosition(fan, state));
		const r = editor.handleRadius;
		const flat = (bearing: number) => {
			const b = (bearing * Math.PI) / 180;
			return head.clone().add(new Vector3(Math.sin(b) * r, 0, -Math.cos(b) * r));
		};
		const turn = editor.grabAt(ndcOf(flat(180)), state.id);
		expect(turn).toEqual({ part: 'turn', id: 'd1' });
		editor.dragTo(turn!, ndcOf(flat(180)), 'start', state);
		editor.dragTo(turn!, ndcOf(flat(37)), 'move', state);
		editor.dragTo(turn!, ndcOf(flat(37)), 'move', state, true);
		expect(calls.turn[0][1], 'snapped').toBe(30);
		expect(calls.turn[1][1], 'free').toBeCloseTo(37, 0);
		editor.dragTo(turn!, ndcOf(flat(37)), 'end', state);

		const upright = (tilt: number) => {
			const climb = (tilt * Math.PI) / 180;
			return head.clone().add(new Vector3(Math.cos(climb) * r, Math.sin(climb) * r, 0));
		};
		const aim = editor.grabAt(ndcOf(upright(20)), state.id);
		expect(aim).toEqual({ part: 'tilt', id: 'd1' });
		editor.dragTo(aim!, ndcOf(upright(20)), 'start', state);
		editor.dragTo(aim!, ndcOf(upright(32)), 'move', state);
		editor.dragTo(aim!, ndcOf(upright(32)), 'move', state, true);
		expect(calls.aim[0][1] % 5, `snapped: ${calls.aim[0][1]}`).toBe(0);
		expect(Math.abs(calls.aim[0][1] - 30)).toBeLessThanOrEqual(5);
		expect(Math.abs(calls.aim[1][1] - 32), `free: ${calls.aim[1][1]}`).toBeLessThan(3);
		expect(calls.aim[1][1] % 5).not.toBe(0);
	});

	test('each ring takes a press 22 px either side of its line, so its target is at least 44 px across', () => {
		const fan = kind('box-fan');
		// The camera is a little east of south of the head (bearing 170°). A fan facing it has its upright ring edge on, a line straight up
		// the screen through the head; a quarter turn round, at bearing 80°, the level ring is alone.
		const state = device(fan, 3, 4, { yaw: 170, tilt: 0 });
		const { editor } = setup(state);
		const head = new Vector3(...headPosition(fan, state));
		const r = editor.handleRadius;
		const side = (80 * Math.PI) / 180;
		const onLine = ndcOf(head.clone().add(new Vector3(Math.sin(side) * r, 0, -Math.cos(side) * r)));
		// Pixels of a Stage 600 px high at the camera's 1.5 aspect, to and from normalized device coordinates.
		const toPx = (ndc: { x: number; y: number }) => ({ x: ndc.x * 450, y: ndc.y * 300 });
		const toNdc = (p: { x: number; y: number }) => ({ x: p.x / 450, y: p.y / 300 });
		const line = toPx(onLine);
		const centre = toPx(ndcOf(head));
		const length = Math.hypot(line.x - centre.x, line.y - centre.y);
		const out = { x: (line.x - centre.x) / length, y: (line.y - centre.y) / length };
		const off = (pixels: number) => toNdc({ x: line.x + out.x * pixels, y: line.y + out.y * pixels });
		for (const offset of [-20, 20]) expect(editor.handleAt(off(offset), state.id), `${offset} px off the line`).toBe('turn');
		expect(editor.handleAt(off(30), state.id), '30 px out is past it').toBeNull();
		expect(editor.handleAt(onLine, null), 'nothing chosen, no rings').toBeNull();
		expect(editor.handleAt(ndcOf(head.clone().add(new Vector3(0, r, 0))), state.id), 'the top of the upright ring').toBe('tilt');
	});

	test('dragging the body moves the device by the pointer’s travel across the floor, keeping where it was held', () => {
		const fan = kind('box-fan');
		const state = device(fan, 3, 4);
		const { editor, calls } = setup(state);
		// Held 0.2 m east of its centre, at floor level.
		const held = new Vector3(3.2, 0, 4);
		const grab = editor.grabAt(ndcOf(new Vector3(3.2, 0.25, 4)), null);
		expect(grab).toEqual({ part: 'body', id: 'd1' });
		editor.dragTo(grab!, ndcOf(held), 'start', state);
		expect(calls.select).toEqual(['d1']);
		editor.dragTo(grab!, ndcOf(new Vector3(5.2, 0, 6)), 'move', state);
		expect(calls.move).toHaveLength(1);
		const [id, x, z] = calls.move[0];
		expect(id).toBe('d1');
		expect(x).toBeCloseTo(5.0, 1);
		expect(z).toBeCloseTo(6.0, 1);
	});

	test('the ghost of a device dragged in from the tray shows where it would land, and nothing when it is not being dragged', () => {
		const fan = kind('box-fan');
		const { editor } = setup(device(fan, 3, 4));
		editor.setGhost({ model: fan.id, x: 6, y: 0.75, z: 2, ok: true });
		expect(editor.group.children.find((c) => c.position.x === 6 && c.visible)).toBeDefined();
		editor.setGhost(null);
		expect(editor.group.children.every((c) => !(c.position.x === 6 && c.visible))).toBe(true);
	});
});

test('a press on a ring that stays within the slop is a click: it leaves the fan facing and aiming where it was', () => {
	const fan = DEVICE_MODELS.find((m) => m.kind === 'box-fan')!;
	const models = new Map(DEVICE_MODELS.map((m) => [m.id, m]));
	const camera = new PerspectiveCamera(30, 1.5, 0.1, 400);
	camera.position.set(6, 16, 21);
	camera.lookAt(6, 0, 4);
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld(true);
	const ndcOf = (p: Vector3) => {
		const q = p.clone().project(camera);
		return { x: q.x, y: q.y };
	};
	// 40 and 12 are off the rings' snap steps (15 and 5), and the Inspector's sliders can set them.
	const state: DeviceState = { id: 'd1', model: fan.id, x: 3, z: 4, y: 0, yaw: 40, tilt: 12, power: 1, height: 0, oscillation: { on: false, sweep: 90, period: 8 } };
	const meshes = new DeviceMeshes(models);
	meshes.update([state], 0, 1.1, state.id);
	meshes.group.updateMatrixWorld(true);
	const floor = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial());
	floor.rotation.x = -Math.PI / 2;
	floor.updateMatrixWorld(true);
	const calls = { turn: [] as number[], aim: [] as number[] };
	const host: EditorHost = {
		camera, devices: meshes, models, height: () => 600, surfaces: () => [floor], footprint: () => ({ width: 12, depth: 8 }),
		select: () => {}, move: () => {}, turn: (_id, yaw) => calls.turn.push(yaw), aim: (_id, tilt) => calls.aim.push(tilt)
	};
	const editor = new DeviceEditor(host);
	editor.update(state);
	editor.group.updateMatrixWorld(true);
	const held: Pick<InputHost, 'grab' | 'dragGrab'> = {
		grab: (at) => editor.grabAt(at, 'd1'),
		dragGrab: (grab, at, phase, free) => editor.dragTo(grab as Grab, at, phase, state, free)
	};
	const input = new AirflowInput({
		mode: () => 'look', pick: () => null, plane: () => ({ width: 6, depth: 4, y: 1.1 }), read: () => null, hover: () => {}, pin: () => null, unpin: () => {}, emit: () => {}, now: () => 0, full: () => false,
		...held
	} as never);
	const [hx, hy, hz] = headPosition(fan, state);
	const r = editor.handleRadius;
	const h = (state.yaw * Math.PI) / 180;
	const forward = new Vector3(Math.sin(h), 0, -Math.cos(h));
	const press = (where: Vector3, wobble: number) => {
		const at = ndcOf(where);
		const event = (dx: number) => ({ pointerType: 'mouse', pointerId: 1, clientX: 100 + dx, clientY: 100, button: 0, shiftKey: false }) as unknown as PointerEvent;
		const grab = editor.grabAt(at, 'd1');
		input.pointer('down', event(0), at);
		input.pointer('move', event(wobble), at);
		input.pointer('up', event(wobble), at);
		return grab?.part;
	};
	const climb = (state.tilt * Math.PI) / 180;
	const onTurn = new Vector3(hx, hy, hz).addScaledVector(forward, r);
	const onAim = new Vector3(hx + forward.x * Math.cos(climb) * r, hy + Math.sin(climb) * r, hz + forward.z * Math.cos(climb) * r);
	expect(press(onTurn, SLOP_PX - 1)).toBe('turn');
	expect(press(onAim, SLOP_PX - 1)).toBe('tilt');
	expect(calls, 'a click turns and aims nothing').toEqual({ turn: [], aim: [] });
	// Past the slop it is a drag, and the ring snaps.
	press(onTurn, SLOP_PX + 1);
	expect(calls.turn).toEqual([45]);
});

test('the cursor calls a fan the fan wherever a press takes hold of it, its floor symbol too, in every tool', () => {
	// The floor symbol (its click disc and arrow) reaches past the fan's box, which a click with Select picks; a press takes the fan there.
	const fan = DEVICE_MODELS.find((m) => m.kind === 'box-fan')!;
	const models = new Map(DEVICE_MODELS.map((m) => [m.id, m]));
	const camera = new PerspectiveCamera(30, 1.5, 0.1, 400);
	camera.position.set(6, 16, 21);
	camera.lookAt(6, 0, 4);
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld(true);
	const state: DeviceState = { id: 'd1', model: fan.id, x: 3, z: 4, y: 0, yaw: 0, tilt: 0, power: 1, height: 0, oscillation: { on: false, sweep: 90, period: 8 } };
	const meshes = new DeviceMeshes(models);
	meshes.update([state], 0, 0.02, null);
	meshes.group.updateMatrixWorld(true);
	const floor = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial());
	const host: EditorHost = { camera, devices: meshes, models, height: () => 600, surfaces: () => [floor], footprint: () => ({ width: 12, depth: 8 }), select() {}, move() {}, turn() {}, aim() {} };
	const editor = new DeviceEditor(host);
	editor.update(null);
	const scene = { plan: { openings: [], furniture: [] }, devices: [state], models, probes: [], furniture: false } as unknown as PickScene;
	const ray = new Vector3();
	let tool: Tool = 'select';
	const seen: { hovered: Target | null } = { hovered: null };
	const tools = new ToolInput({ pointer: () => false } as never, {
		tool: () => tool,
		pickAt: (at, kinds) => {
			ray.set(at.x, at.y, 0.5).unproject(camera).sub(camera.position).normalize();
			const picked = pickTarget([camera.position.x, camera.position.y, camera.position.z], [ray.x, ray.y, ray.z], scene, kinds);
			return picked && { kind: picked.kind, id: picked.id };
		},
		grab: (at) => {
			const grab = editor.grabAt(at, null);
			return grab && { device: grab.id, body: grab.part === 'body' };
		},
		select() {},
		hover: (target) => (seen.hovered = target)
	});
	const missed: string[] = [];
	for (const [dx, dz, where] of [
		[0, 0, 'the body'],
		[0, -0.3, 'the disc in front'],
		[0, -0.42, 'the arrow'],
		[0, 0.3, 'the disc behind'],
		[0.32, 0, 'the disc to the right']
	] as const) {
		const p = new Vector3(state.x + dx, 0.05, state.z + dz).project(camera);
		const at = { x: p.x, y: p.y };
		expect(editor.grabAt(at, null)?.id, `a press on ${where} takes the fan`).toBe('d1');
		for (tool of ['select', 'build', 'probe', 'smoke'] as const) {
			tools.pointer('move', { pointerType: 'mouse', pointerId: 1, clientX: 0, clientY: 0 } as PointerEvent, at);
			if (seen.hovered?.id !== 'd1') missed.push(`${tool}, ${where}`);
		}
	}
	expect(missed, 'where a press takes the fan but the cursor shows the floor').toEqual([]);
});

test('a press on a fan or purifier beside the chosen fan takes that device, not the chosen fan’s ring, and the cursor says so', () => {
	const models = new Map(DEVICE_MODELS.map((m) => [m.id, m]));
	const of = (kind: DeviceModel['kind']) => DEVICE_MODELS.find((m) => m.kind === kind)!;
	const camera = new PerspectiveCamera(30, 1.5, 0.1, 400);
	camera.position.set(6, 16, 21);
	camera.lookAt(6, 0, 4);
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld(true);
	const device = (id: string, model: DeviceModel, x: number): DeviceState => ({ id, model: model.id, x, z: 4, y: 0, yaw: 0, tilt: 0, power: 1, height: 0, oscillation: { on: false, sweep: 90, period: 8 } });
	const fan = of('box-fan');
	const chosen = device('A', fan, 3);
	const meshes = new DeviceMeshes(models);
	const floor = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial());
	floor.rotation.x = -Math.PI / 2;
	floor.updateMatrixWorld(true);
	const host: EditorHost = { camera, devices: meshes, models, height: () => 600, surfaces: () => [floor], footprint: () => ({ width: 12, depth: 8 }), select() {}, move() {}, turn() {}, aim() {} };
	const editor = new DeviceEditor(host);
	const seen: { hovered: Target | null; handle: 'turn' | 'tilt' | null } = { hovered: null, handle: null };
	const tools = new ToolInput({ pointer: () => false } as never, {
		tool: () => 'select',
		pickAt: () => null,
		grab: (at) => {
			const grab = editor.grabAt(at, 'A');
			return grab && { device: grab.id, body: grab.part === 'body' };
		},
		select() {},
		hover: (target) => (seen.hovered = target),
		handleAt: (at) => editor.handleAt(at, 'A'),
		hoverHandle: (part) => (seen.handle = part)
	});
	const wrong: string[] = [];
	for (const model of [of('box-fan'), of('air-purifier')])
		for (const apart of [0.65, 0.9, 1.4]) {
			const other = device('B', model, chosen.x + apart);
			meshes.update([chosen, other], 0, 1.1, 'A');
			meshes.group.updateMatrixWorld(true);
			editor.update(chosen);
			editor.group.updateMatrixWorld(true);
			const [, y] = headPosition(model, other);
			const p = new Vector3(other.x, y * 0.5, other.z).project(camera);
			const at = { x: p.x, y: p.y };
			// The band reaches it: with nothing chosen, the point is a press on the other device.
			expect(editor.grabAt(at, null), `${model.kind} ${apart} m away, nothing chosen`).toEqual({ part: 'body', id: 'B' });
			const grab = editor.grabAt(at, 'A');
			tools.pointer('move', { pointerType: 'mouse', pointerId: 1, clientX: 0, clientY: 0 } as PointerEvent, at);
			if (grab?.part !== 'body' || grab.id !== 'B' || seen.handle || seen.hovered?.id !== 'B')
				wrong.push(`${model.kind} ${apart} m away: press ${JSON.stringify(grab)}, ring under the cursor ${seen.handle}, hovered ${seen.hovered?.id}`);
		}
	expect(wrong, 'where the chosen fan’s ring took a press on another device').toEqual([]);
});

test('the chosen fan’s turn ring takes a press all the way round, where it crosses the fan’s own floor symbol too (#118)', () => {
	// At the Sims camera's middle zooms the ring's near side crosses the fan's floor symbol (its invisible click disc) on screen. The
	// symbol is not a body, so the ring drawn there turns the fan, and the hover says so by the same test. Where the fan's body stands in
	// front of the ring (low down), the body still takes the press.
	const fan = kind('box-fan');
	const home = { width: 12, depth: 7.8, ceiling: 2.4 };
	const fov = (45 * Math.PI) / 180;
	const far = farDistance(home, fov, 1.6);
	const inSymbol = (object: Object3D | null): boolean => !!object && (object.userData.symbol === true || inSymbol(object.parent));
	let overSymbol = 0;
	for (const zoom of [0.15, 0.25, 0.35, 0.45, 0.55, 0.65]) {
		const p = pose({ x: 3, z: 4, yaw: 0, zoom, tilt: 0 } as Parameters<typeof pose>[0], home, far);
		const lens = new PerspectiveCamera(45, 1.6, 0.1, 400);
		lens.position.set(...p.position);
		lens.lookAt(...p.target);
		lens.updateProjectionMatrix();
		lens.updateMatrixWorld(true);
		const state: DeviceState = { id: 'A', model: fan.id, x: 3, z: 4, y: 0, yaw: 0, tilt: 0, power: 1, height: 0, oscillation: { on: false, sweep: 90, period: 8 } };
		const meshes = new DeviceMeshes(models);
		meshes.update([state], 0, 0.02, 'A');
		meshes.group.updateMatrixWorld(true);
		const host: EditorHost = { camera: lens, devices: meshes, models, height: () => 800, surfaces: () => [], footprint: () => ({ width: 12, depth: 8 }), select() {}, move() {}, turn() {}, aim() {} };
		const editor = new DeviceEditor(host);
		editor.update(state);
		const head = new Vector3(...headPosition(fan, state));
		const missed: string[] = [];
		const ray = new Raycaster();
		for (let deg = 0; deg < 360; deg += 5) {
			const a = (deg * Math.PI) / 180;
			const q = head.clone().add(new Vector3(Math.sin(a) * editor.handleRadius, 0, -Math.cos(a) * editor.handleRadius)).project(lens);
			const at = { x: q.x, y: q.y };
			ray.setFromCamera(new Vector2(at.x, at.y), lens);
			const hits = ray.intersectObject(meshes.group, true);
			// Over the fan's body the body takes the press to move it (as in the test of the aim ring above): only the rest is the ring's.
			if (hits.some((hit) => !inSymbol(hit.object))) continue;
			if (hits.length) overSymbol++;
			const grab = editor.grabAt(at, 'A');
			if (editor.handleAt(at, 'A') !== 'turn' || grab?.part !== 'turn') missed.push(`zoom ${zoom} ${deg}°: ${JSON.stringify(grab)}`);
		}
		expect(missed, `points on the turn ring a press does not take as the ring, zoom ${zoom}`).toEqual([]);
	}
	expect(overSymbol, 'the ring crosses the floor symbol somewhere, or this test proves nothing').toBeGreaterThan(0);
});
