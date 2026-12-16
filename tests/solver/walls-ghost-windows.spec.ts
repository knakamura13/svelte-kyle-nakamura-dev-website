import { expect, test } from '@playwright/test';
import type { Mesh, MeshStandardMaterial } from 'three';
import { planById } from '../../src/lib/experiments/airflow/homes/plans';
import { farDistance, homeView, pose } from '../../src/lib/experiments/airflow/scene/camera/sims';
import { Home } from '../../src/lib/experiments/airflow/scene/look/home';
import { Materials } from '../../src/lib/experiments/airflow/scene/look/materials';
import type { WallMode } from '../../src/lib/experiments/airflow/scene/walls/cutaway';
import { Camera, PerspectiveCamera, Vector3 } from 'three';
import { Selection, openingBox, pickTarget, type PickScene, type Vec3 } from '../../src/lib/experiments/airflow/scene/selection';
import type { Target } from '../../src/lib/experiments/airflow/state';

/**
 * In the cutaway, every wall the camera's view cuts drops out of sight, outside or inside, and its windows stand whole in see-through
 * white where the wall was, so every window still shows where it is. Walls up and walls down keep no ghosts.
 */

/** The view's camera, on three's default layer. */
const VIEW = new Camera();

/** The view draws something of a mesh: it is visible, on the view's layer, and one of its triangles has an area. */
function drawnByView(mesh: Mesh) {
	if (!mesh.visible || !mesh.layers.test(VIEW.layers)) return false;
	const position = mesh.geometry.getAttribute('position');
	const index = mesh.geometry.getIndex();
	const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
	const count = index ? index.count : position.count;
	for (let i = 0; i < count; i += 3) {
		const at = (n: number) => (index ? index.getX(i + n) : i + n);
		a.fromBufferAttribute(position, at(0));
		b.fromBufferAttribute(position, at(1));
		c.fromBufferAttribute(position, at(2));
		if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-12) return true;
	}
	return false;
}

/**
 * The sun's shadow pass draws a mesh, by three's own rule (`renderObject` in WebGLShadowMap.js): it is visible, it is on a layer of
 * the view's camera (not the shadow camera's), and it casts a shadow. A wall piece casts it from where it was built (`uncutShadow`,
 * the `basePosition` attribute), so the cut does not change its shadow.
 */
const castByShadowPass = (mesh: Mesh) => mesh.visible && mesh.layers.test(VIEW.layers) && mesh.castShadow && !!mesh.customDepthMaterial && !!mesh.geometry.getAttribute('basePosition');

/** The One-bedroom from its own view (heading 32°), whose near west and south walls and some inside walls the cutaway cuts. */
function oneBedroom(mode: WallMode) {
	const plan = planById('one-bedroom')!;
	const home = new Home(plan, new Materials(1, null), null, { furniture: false });
	const bounds = home.bounds;
	const view = homeView(bounds);
	const at = pose(view, bounds, farDistance(bounds, (45 * Math.PI) / 180, 1.6));
	const look = { camera: { x: at.position[0], z: at.position[2] }, focus: { x: view.x, z: view.z }, zoom: view.zoom };
	home.update(look, mode, 0, true);
	const ghosts = () => {
		const found: Mesh[] = [];
		home.walls.group.traverse((object) => {
			const mesh = object as Mesh;
			if (mesh.isMesh && drawnByView(mesh) && (mesh.material as MeshStandardMaterial).opacity === 0.42) found.push(mesh);
		});
		return found;
	};
	return { plan, home, look, ghosts, wall: (id: string) => home.walls.heights[home.walls.runs.findIndex((run) => run.id === id)] };
}

test('in cutaway, every cut wall is hidden, inside walls too, and its windows stand whole as ghosts', () => {
	const { plan, home, ghosts, wall } = oneBedroom('cutaway');
	expect(wall('west')).toBe(0);
	expect(wall('north')).toBe(plan.ceiling);
	const runs = home.walls.runs;
	const heights = home.walls.heights;
	expect(runs.some((run, n) => run.out === 0 && heights[n] === 0), 'an inside wall is hidden as well').toBe(true);
	expect(heights.every((h) => h === 0 || h === plan.ceiling), 'no wall stands at a low cut').toBe(true);
	expect(home.walls.openingCut('bedroom-west-window')).toBeNull();
	expect(home.walls.openingCut('living-west-window')).toBeNull();
	expect(ghosts().length, 'the windows of the hidden walls are drawn in see-through white').toBeGreaterThan(0);
	// A pick passes where a hidden wall was: none of the west wall's solid parts stands.
	expect(home.walls.standingBoxes().filter((box) => box.max[0] < 0.01)).toEqual([]);
});

test('walls up and walls down draw no ghosts, and going back to cutaway brings them back', () => {
	const { home, look, ghosts, wall } = oneBedroom('up');
	expect(ghosts()).toEqual([]);
	home.update(look, 'down', 0, true);
	expect(ghosts()).toEqual([]);
	expect(wall('west')).toBeGreaterThan(0);
	expect(home.walls.openingCut('bedroom-west-window')).not.toBeNull();
	home.update(look, 'cutaway', 0, true);
	expect(wall('west')).toBe(0);
	expect(ghosts().length).toBeGreaterThan(0);
});

/** A Home from its own view, in cutaway, settled. */
function ownView(id: string) {
	const plan = planById(id)!;
	const home = new Home(plan, new Materials(1, null), null, { furniture: false });
	const bounds = home.bounds;
	const view = homeView(bounds);
	const at = pose(view, bounds, farDistance(bounds, (45 * Math.PI) / 180, 1.6));
	const look = { camera: { x: at.position[0], z: at.position[2] }, focus: { x: view.x, z: view.z }, zoom: view.zoom };
	home.update(look, 'cutaway', 0, true);
	return { plan, home, look, origin: at.position as unknown as Vec3 };
}

test('a door in a hidden wall is not drawn, and a click on its doorway does not choose it', () => {
	let hidden = 0;
	for (const id of ['two-bedroom', 'house', 'studio']) {
		const { plan, home, origin } = ownView(id);
		const walls = home.walls;
		const scene: PickScene = { plan, devices: [], models: new Map(), probes: [], furniture: false, walls: walls.standingBoxes(), cutAt: (o) => walls.openingCut(o) };
		for (const opening of plan.openings) {
			if ((opening.kind !== 'door' && opening.kind !== 'sliding-door') || walls.openingCut(opening.id) !== 0) continue;
			hidden++;
			let drawn = 0;
			walls.group.traverse((object) => {
				const mesh = object as Mesh;
				if (mesh.isMesh && drawnByView(mesh) && mesh.userData.opening === opening.id) drawn++;
			});
			expect(drawn, `${id} ${opening.id}: nothing of it is drawn`).toBe(0);
			const box = openingBox(plan, opening, 0);
			const floor: Vec3 = [(box.min[0] + box.max[0]) / 2, 0, (box.min[2] + box.max[2]) / 2];
			const d = [floor[0] - origin[0], floor[1] - origin[1], floor[2] - origin[2]];
			const length = Math.hypot(...d);
			expect(pickTarget(origin, [d[0] / length, d[1] / length, d[2] / length], scene)?.id, `${id} ${opening.id}: a click on its doorway`).not.toBe(opening.id);
		}
	}
	expect(hidden, 'the views hide some doors').toBeGreaterThan(5);
});

test('a hidden wall still casts the shadow of the wall as built, so hiding walls never changes the shadow map', () => {
	const { home, look } = ownView('one-bedroom');
	const casters = () => {
		let all = 0;
		let cast = 0;
		home.walls.group.traverse((object) => {
			const mesh = object as Mesh;
			if (!mesh.isMesh || !mesh.castShadow) return;
			all++;
			if (castByShadowPass(mesh)) cast++;
		});
		return { all, cast };
	};
	home.update(look, 'up', 0, true);
	home.takeShadowChange();
	let hidden = 0;
	for (const mode of ['cutaway', 'up', 'down', 'cutaway'] as const)
		for (let frame = 0; frame < 120; frame++) {
			home.update(look, mode, 1 / 60, false);
			const { all, cast } = casters();
			expect(cast, `${mode}, frame ${frame}: every wall piece casts its shadow`).toBe(all);
			expect(home.takeShadowChange(), `${mode}, frame ${frame}: the shadow map is still good`).toBe(false);
			home.walls.group.traverse((object) => {
				const mesh = object as Mesh;
				if (mesh.isMesh && mesh.castShadow && !drawnByView(mesh)) hidden++;
			});
		}
	expect(hidden, 'the cutaway put some wall pieces out of sight').toBeGreaterThan(0);
});

test('a door chosen or hovered when its wall is hidden stays chosen, but its menu in the view closes, its hover is forgotten, and no outline floats over the bare floor', () => {
	const { plan, home, look } = ownView('two-bedroom');
	const walls = home.walls;
	const door = plan.openings.find((o) => (o.kind === 'door' || o.kind === 'sliding-door') && walls.openingCut(o.id) === 0)!;
	const camera = new PerspectiveCamera(45, 1440 / 900, 0.1, 200);
	camera.position.set(look.camera.x, 9, look.camera.z);
	camera.lookAt(look.focus.x, 0, look.focus.z);
	camera.updateMatrixWorld();
	const chosen: [Target | null, boolean | undefined][] = [];
	const hovers: (Target | null)[] = [];
	const target: Target = { kind: 'opening', id: door.id };
	const params = {
		tool: 'select',
		selection: target as Target | null,
		menu: true,
		hovered: target as Target | null,
		select(next: Target | null, menu?: boolean) {
			chosen.push([next, menu]);
			params.selection = next;
			params.menu = !!next && !!menu;
		},
		hover(next: Target | null) {
			hovers.push(next);
			params.hovered = next;
		},
		setup: { devices: [], furniture: false },
		probes: [],
		drag: null
	};
	const selection = new Selection({
		camera,
		rect: () => ({ left: 0, top: 0, width: 1440, height: 900 }) as DOMRect,
		plan: () => plan,
		models: new Map(),
		params: params as never,
		walls: () => ({ boxes: walls.standingBoxes(), cut: (id) => walls.openingCut(id) })
	});
	selection.update(0, true);
	expect(chosen, 'the door stays chosen, its menu closed').toEqual([[target, false]]);
	selection.update(0, true);
	expect(chosen.length, 'once: a closed menu is not closed again each frame').toBe(1);
	expect(hovers, 'the hover on the door is forgotten, once, so no label promises a click').toEqual([null]);
	const lines = selection as unknown as { chosen: { visible: boolean }; under: { visible: boolean } };
	expect(lines.chosen.visible, 'no outline for the chosen door').toBe(false);
	expect(lines.under.visible, 'no outline for the hovered door').toBe(false);
	expect(selection.anchor({ kind: 'opening', id: door.id }), 'no point for its menu').toBeNull();
});
