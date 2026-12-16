import type { Object3D } from 'three';
import type { DeviceModel } from '../devices/types';

/**
 * The 3D models drawn for devices that have one (`look` on a device model): GLB files under `static/airflow/models/devices/`, built from
 * `scripts/airflow-devices/` (their README says how). A model is fetched the first time a device of it is drawn or the catalog shows it,
 * never before, so a page that places no such device downloads none. Each file is fetched once and kept; the meshes it holds are shared
 * by every device drawn with it (`scene/deviceMeshes.ts` clones the tree, not the geometry), so nothing here is ever disposed.
 *
 * A model's frame is the body's (`devices/openings.ts`): metres, y up from the base, its front toward -z, centred on its axis. Its parts
 * named `purifier-inlet-<n>` and `purifier-outlet-<n>` are where the catalog's inlets and outlets are (`tests/solver/deviceLooks.spec.ts`
 * checks them), and `purifier-lamp` is the display that lights while it runs.
 *
 * A fan's `fan-blades` is its rotor, which turns about its own z while the fan runs, its front toward -z. A box or window fan's model is
 * one piece, like a purifier's. A pedestal fan's has three, placed apart by `scene/deviceMeshes.ts` at the height the fan is set to: its
 * `fan-base`, with the outer tube, stands on the floor; its `fan-pole`, the inner tube, has its origin at its top and slides up and down
 * inside the outer one to meet the head; and its `fan-head` turns with the fan, its origin the point the solver blows from
 * (`headPosition`). The head's `fan-yoke`, the stem and arms that hold it, turns with the sweep but not with the tilt, and the inner
 * tube's top meets it its `pole` extra below the head's origin, m.
 */

const ROOT = '/airflow/models/devices';
const loaded = new Map<string, Object3D>();
const pending = new Map<string, Promise<Object3D | null>>();
const settled = new Set<string>();

/** The model named `name`, if it has been fetched. */
export function deviceLook(name: string): Object3D | null {
	return loaded.get(name) ?? null;
}

/** Whether the model named `name` has been fetched or has failed: either way, how a device of it is drawn will not change. */
export function deviceLookSettled(name: string): boolean {
	return settled.has(name);
}

/** Fetches the model named `name` once, resolving to it, or to null when it cannot be had (it is then drawn as a stand-in). */
export function loadDeviceLook(name: string): Promise<Object3D | null> {
	const known = pending.get(name);
	if (known) return known;
	const promise = (async () => {
		try {
			const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
				import('three/addons/loaders/GLTFLoader.js'),
				import('three/addons/libs/meshopt_decoder.module.js')
			]);
			const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
			const gltf = await loader.loadAsync(`${ROOT}/${name}.glb`);
			loaded.set(name, gltf.scene);
			return gltf.scene as Object3D;
		} catch (error) {
			console.warn(`The device model ${name} could not be loaded; a stand-in is drawn.`, error);
			return null;
		} finally {
			settled.add(name);
		}
	})();
	pending.set(name, promise);
	return promise;
}

/** Fetches the models of all of `models` that have one. */
export async function loadDeviceLooks(models: readonly DeviceModel[]): Promise<void> {
	await Promise.all(models.map((model) => (model.look ? loadDeviceLook(model.look) : null)));
}
