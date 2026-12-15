import { expect, test } from '@playwright/test';
import type { Mesh, MeshStandardMaterial } from 'three';
import { planById } from '../../src/lib/experiments/airflow/homes/plans';
import { farDistance, homeView, pose } from '../../src/lib/experiments/airflow/scene/camera/sims';
import { Home } from '../../src/lib/experiments/airflow/scene/look/home';
import { Materials } from '../../src/lib/experiments/airflow/scene/look/materials';
import type { WallMode } from '../../src/lib/experiments/airflow/scene/walls/cutaway';

/**
 * In the cutaway, every wall the camera's view cuts drops out of sight, outside or inside, and its windows stand whole in see-through
 * white where the wall was, so every window still shows where it is. Walls up and walls down keep no ghosts.
 */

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
			if (mesh.isMesh && mesh.visible && (mesh.material as MeshStandardMaterial).opacity === 0.42) found.push(mesh);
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
