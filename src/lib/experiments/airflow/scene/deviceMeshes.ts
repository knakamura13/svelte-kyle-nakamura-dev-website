import {
	BoxGeometry,
	BufferGeometry,
	CircleGeometry,
	CylinderGeometry,
	DoubleSide,
	ExtrudeGeometry,
	Float32BufferAttribute,
	Group,
	Mesh,
	MeshBasicMaterial,
	Path,
	RingGeometry,
	Shape,
	Vector3,
	type MeshStandardMaterial,
	type Object3D
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clay, disposeTree } from '$lib/experiments/engine/kit';
import { aimVector, oscillatedYaw } from '../devices/model';
import type { DeviceModel, Opening, PurifierModel } from '../devices/types';
import { deviceLook, loadDeviceLook } from './deviceLooks';
import type { DeviceState } from '../state';
import { RENDER_ORDER } from './renderOrder';

/** The body's colors, and the cue that a device is running: its face (a fan's blades, a purifier's outlet) turns light. */
const BODY = 0x4a5651;
const FACE_ON = 0xe9eee7;
const FACE_OFF = 0xaeb6ae;
/**
 * A purifier's lamp, as a real one's display or air quality light. Off, it is the outlet's grey and shows nothing; lit, it is a
 * blue light on a dark lens, kept short of white so its colour comes through the tone mapping and the warm grade (`look/post.ts`).
 */
const LAMP_LENS = 0x0d1418;
const LAMP_ON = 0x2a7bff;
const LAMP_INTENSITY = 2;
const FLOW = 0xd9822b;
const INK = 0x202a24;
const IDLE = 0x8a948f;
/** The ring of the device the visitor has chosen: the site's accent green. */
const SELECTED = 0x276b42;
/** How far from a device's centre a click still takes it, m: its symbol is a ring with a hole, and the whole disc is the target. */
export const GRAB_RADIUS = 0.34;
/** How far a symbol floats above the height it is drawn at, m, so it never fights the floor there for depth. */
const SYMBOL_LIFT = 0.03;
/** How far inside the home a window fan's symbol sits, m: the fan stands on the wall line, where the wall would hide most of its ring. */
const SYMBOL_INSET = 0.32;

const DEGREES = Math.PI / 180;

/**
 * How many turns a second a fan's blades make at full power, on the page's own clock. A real fan's make 13 to 24 (Air King's spec
 * sheets, `docs/research/airflow/devices-and-particulates.md`), which no screen can show: at 60 frames a second the blades would seem
 * to crawl, stand still or run backward, as the speed falls. Two turns a second moves a five-bladed rotor at most a third of the way
 * to its next blade between two frames, down to 30 frames a second, so it reads as turning forward.
 */
export const BLADE_TURNS = 2;

/** How thick a pedestal fan's head is, m. The catalog's body size for a pedestal fan is the whole product, so its depth is no help here. */
const PEDESTAL_HEAD = 0.14;
/** How far a purifier's intake grille stands out from its body, m, so the two never fight for depth. */
const GRILLE_PROUD = 0.003;

/**
 * A band `height` tall wrapped round a body `width` by `depth` whose upright edges are rounded to `corner`, standing `proud`
 * of it, centred on the origin. Its sides are flat over its whole height, where a rounded box would round its top and
 * bottom edges away and look shorter than it is.
 */
function sleeve(width: number, depth: number, height: number, corner: number, proud: number): ExtrudeGeometry {
	const [x, z, r] = [width / 2 + proud, depth / 2 + proud, corner + proud];
	// The outline in the plan, its corners round the same centres as the body's; each arc joins the last with a straight side.
	const outline = new Shape();
	outline.absarc(x - r, z - r, r, 0, Math.PI / 2, false);
	outline.absarc(r - x, z - r, r, Math.PI / 2, Math.PI, false);
	outline.absarc(r - x, r - z, r, Math.PI, (3 * Math.PI) / 2, false);
	outline.absarc(x - r, r - z, r, (3 * Math.PI) / 2, 2 * Math.PI, false);
	// Pushed out along its own z, which is turned to stand up.
	const geometry = new ExtrudeGeometry(outline, { depth: height, bevelEnabled: false, curveSegments: 4 }).rotateX(-Math.PI / 2).translate(0, -height / 2, 0);
	// An extrusion shades each flat of its corners on its own. Its sides are shaded smooth instead, as the body's are: each side
	// point faces away from the nearest point of the rectangle its corners turn round. The top and bottom keep theirs.
	const position = geometry.getAttribute('position');
	const normal = geometry.getAttribute('normal');
	for (let n = 0; n < normal.count; n++) {
		if (Math.abs(normal.getY(n)) > 0.5) continue;
		const dx = position.getX(n) - Math.max(r - x, Math.min(x - r, position.getX(n)));
		const dz = position.getZ(n) - Math.max(r - z, Math.min(z - r, position.getZ(n)));
		const length = Math.hypot(dx, dz);
		normal.setXYZ(n, dx / length, 0, dz / length);
	}
	return geometry;
}

/**
 * A stand-in's grille over one of a purifier's openings (`devices/types.ts`), in the head's frame (its origin the body's middle), standing
 * `GRILLE_PROUD` out of the body so the two never fight for depth. `corner` is the body's corner radius (half its width for a cylinder).
 */
function openingMesh(
	model: PurifierModel,
	opening: Opening,
	corner: number,
	material: MeshStandardMaterial
): Mesh<BufferGeometry, MeshStandardMaterial> {
	const { width, depth, height } = model.body;
	const lid = 0.012;
	let geometry: BufferGeometry;
	let at: [number, number, number] = [0, 0, 0];
	switch (opening.shape) {
		case 'ring': {
			if (opening.inner > 0) {
				const shape = new Shape().absarc(0, 0, opening.outer, 0, 2 * Math.PI, false);
				shape.holes.push(new Path().absarc(0, 0, opening.inner, 0, 2 * Math.PI, true));
				geometry = new ExtrudeGeometry(shape, {
					depth: lid,
					bevelEnabled: false,
					curveSegments: 32
				}).rotateX(-Math.PI / 2);
				at = [opening.x, height / 2, opening.z];
			} else {
				geometry = new CylinderGeometry(opening.outer, opening.outer, lid, 32);
				at = [opening.x, height / 2 + lid / 2, opening.z];
			}
			break;
		}
		case 'slot':
			geometry = new BoxGeometry(opening.width, lid, opening.depth);
			at = [opening.x, height / 2 + lid / 2, opening.z];
			break;
		case 'panel': {
			const across = opening.face === 'front' || opening.face === 'back';
			const reach =
				(across ? width / 2 : depth / 2) - (model.outline.shape === 'cylinder' ? 0 : corner);
			const from = Math.max(-reach, opening.across - opening.width / 2);
			const to = Math.min(reach, opening.across + opening.width / 2);
			const mid = (from + to) / 2;
			const y = (opening.from + opening.to) / 2 - height / 2;
			const t = 2 * GRILLE_PROUD;
			geometry = across
				? new BoxGeometry(to - from, opening.to - opening.from, t)
				: new BoxGeometry(t, opening.to - opening.from, to - from);
			// Across a side runs to the right seen from outside (`devices/openings.ts`).
			at =
				opening.face === 'front'
					? [-mid, y, -depth / 2]
					: opening.face === 'back'
						? [mid, y, depth / 2]
						: opening.face === 'left'
							? [-width / 2, y, mid]
							: [width / 2, y, -mid];
			break;
		}
		case 'band': {
			const band = opening.to - opening.from;
			const y = opening.from + band / 2 - height / 2;
			if (model.outline.shape === 'cylinder') {
				const [a0, a1] = opening.arc ?? [0, 360];
				// three.js measures a cylinder's angle from +z toward +x; the band's runs clockwise from the front (-z) seen from above.
				geometry = new CylinderGeometry(
					width / 2 + GRILLE_PROUD,
					width / 2 + GRILLE_PROUD,
					band,
					48,
					1,
					true,
					Math.PI - (a1 * Math.PI) / 180,
					((a1 - a0) * Math.PI) / 180
				);
				material.side = DoubleSide;
			} else geometry = sleeve(width, depth, band, corner, GRILLE_PROUD);
			at = [0, y, 0];
			break;
		}
	}
	const mesh = new Mesh(geometry, material);
	mesh.position.set(...at);
	return mesh;
}

/**
 * A pedestal fan model's parts (`scene/deviceLooks.ts`), out of a clone of its tree, or null when one is missing and the fan is drawn as
 * a stand-in. `drop` is how far below the head's origin the pole ends, m.
 */
function pedestalParts(tree: Object3D): { base: Object3D; pole: Object3D; head: Object3D; yoke: Object3D; drop: number } | null {
	const base = tree.getObjectByName('fan-base');
	const pole = tree.getObjectByName('fan-pole');
	const head = tree.getObjectByName('fan-head');
	const yoke = head?.getObjectByName('fan-yoke');
	const drop = head?.userData.pole;
	if (!base || !pole || !head || !yoke || typeof drop !== 'number') return null;
	return { base, pole, head, yoke, drop };
}

/** How the pieces of one device are held, so a frame can move them without rebuilding. */
interface Item {
	group: Group;
	/** Everything that changes what the device is built from. */
	shape: string;
	/** The part that turns to face the airflow (the whole body of a box fan, the head of a pedestal fan), and what on it shows power: a fan's blades, or a purifier's outlet. */
	head: Group;
	face: Mesh<BufferGeometry, MeshStandardMaterial> | null;
	/** A purifier stands upright and blows up, whatever its yaw, and has a lamp on top that is lit while it runs. */
	upright: boolean;
	lamp: Mesh<BufferGeometry, MeshStandardMaterial> | null;
	/**
	 * A device drawn with its 3D model: the parts of the model's tree it is drawn with (their meshes shared with every other device of
	 * the model), and how bright its display is lit.
	 */
	look: Object3D[] | null;
	glow: number;
	/** A fan's rotor, which turns while it runs (`turnBlades`), how far it has turned, radians, and the power it runs at. */
	blades: Object3D | null;
	spin: number;
	power: number;
	/** A pedestal fan model's stem and arms, which turn with its sweep but do not tilt with its head. */
	yoke: Group | null;
	/** Where the device is, drawn round its feet: a ring that says whether it runs or is chosen, and an arrow the way it blows. */
	symbol: Group;
	ring: Mesh<RingGeometry, MeshBasicMaterial>;
	arrow: Mesh<BufferGeometry, MeshBasicMaterial>;
	/** Where the head's centre is above the device's base, m. */
	rise: number;
}

/**
 * Plain stand-ins for the fans and purifiers of a setup, in the solver's axes (metres; x east, y up, z south). They are
 * not the product shots: a body of the model's real outside size, a disc where the blades are, a pole under a pedestal
 * fan's head, and a purifier's intake band, outlet and lamp. A running device shows it as a real one does: a fan's blades
 * turn light, and a purifier's lamp lights up. The air it moves is left to the streaks and the smoke to show. Everything
 * faces down the device's heading, which is its local -z: `yaw` is degrees clockwise from north seen from above, `tilt`
 * degrees up, and a pedestal fan's head swings with its sweep. Matched to the setup by device id each frame; nothing is
 * rebuilt unless the model or a pedestal fan's height changed.
 */
export class DeviceMeshes {
	readonly group = new Group();
	private readonly items = new Map<string, Item>();

	/**
	 * `looks` draws a device that has a 3D model (`look` on its model) with it, fetching it the first time and drawing a stand-in
	 * until it arrives, when `onLook` is called so the page draws again. Without `looks` every device is a stand-in.
	 */
	constructor(
		private readonly models: ReadonlyMap<string, DeviceModel>,
		private readonly options: { looks?: boolean; onLook?: () => void } = {}
	) {}

	/** The 3D model to draw a device with, if it has one and it has arrived; asking starts the fetch. */
	private lookFor(model: DeviceModel): Object3D | null {
		if (!this.options.looks || !model.look) return null;
		const look = deviceLook(model.look);
		if (!look) void loadDeviceLook(model.look).then((found) => found && this.options.onLook?.());
		return look;
	}

	/**
	 * Adds, removes and moves the meshes to match `devices`, with `time` the simulated seconds that oscillating fans turn
	 * by, and `symbolY` the height each device's symbol is drawn at, m: the floor unless asked (the scene draws them just
	 * over it, `scene/airflowScene.ts`).
	 */
	update(devices: readonly DeviceState[], time: number, symbolY = 0, selected: string | null = null) {
		const present = new Set<string>();
		for (const device of devices) {
			const model = this.models.get(device.model);
			if (!model) continue;
			present.add(device.id);
			const shape = `${model.id}|${model.kind === 'pedestal-fan' ? device.height : 0}|${this.lookFor(model) ? 'look' : 'stand-in'}`;
			let item = this.items.get(device.id);
			// A device rebuilt for a new head height keeps how far its blades have turned, so dragging the height does not snap them.
			let spin = 0;
			if (item && item.shape !== shape) {
				spin = item.spin;
				this.drop(device.id);
				item = undefined;
			}
			if (!item) {
				item = this.build(device, model, shape);
				item.spin = spin;
				if (item.blades) item.blades.rotation.z = spin % (2 * Math.PI);
				this.items.set(device.id, item);
				this.group.add(item.group);
			}
			this.pose(item, device, model, time, symbolY, device.id === selected);
		}
		for (const id of [...this.items.keys()]) if (!present.has(id)) this.drop(id);
	}

	/**
	 * Turns each running fan's rotor by `by` seconds of the page's own time, at `BLADE_TURNS` a second at full power. It follows the
	 * page's clock and not the simulated one, which runs at five or twenty times real time and would turn a rotor so far between two
	 * frames that it would seem to stand still or run backward. A film gives `{ at }` instead, its own seconds since it began, and each
	 * rotor stands where that time puts it, so a frame comes out the same whether or not the frames before it were drawn.
	 */
	turnBlades(by: number | { at: number }) {
		for (const item of this.items.values()) {
			if (!item.blades) continue;
			const turns = BLADE_TURNS * item.power * 2 * Math.PI;
			item.spin = typeof by === 'number' ? item.spin + by * turns : by.at * turns;
			// A turn about +z, the axis out of the fan's back, is clockwise seen from the front.
			item.blades.rotation.z = item.spin % (2 * Math.PI);
		}
	}

	private build(device: DeviceState, model: DeviceModel, shape: string): Item {
		const group = new Group();
		group.userData.deviceId = device.id;
		const head = new Group();
		group.add(head);
		const body = clay(BODY);
		const { width, depth, height } = model.body;
		let face: Item['face'];
		let lamp: Item['lamp'] = null;
		let rise = height / 2;

		let look: Object3D[] | null = null;
		let glow = 0;
		let blades: Object3D | null = null;
		let yoke: Group | null = null;
		const found = this.lookFor(model);
		const parts = found && model.kind === 'pedestal-fan' ? pedestalParts(found.clone(true)) : null;
		if (parts) {
			// A pedestal fan's 3D model in its three parts: the base on the floor, the inner pole slid up the outer one to meet the head
			// at the height it is set to, and the head round the point the solver blows from, its yoke turning with the sweep but not
			// tilting.
			rise = device.height;
			group.add(parts.base, parts.pole);
			parts.pole.position.y = device.height - parts.drop;
			parts.head.position.set(0, 0, 0);
			head.add(parts.head);
			yoke = new Group();
			yoke.add(parts.yoke);
			group.add(yoke);
			look = [parts.base, parts.pole, parts.head, parts.yoke];
			blades = parts.head.getObjectByName('fan-blades') ?? null;
			face = null;
		} else if (found && model.kind !== 'pedestal-fan') {
			// The 3D model, at the body's real size, its base on the floor: the head's origin is the body's middle.
			const tree = found.clone(true);
			tree.position.y = -height / 2;
			head.add(tree);
			look = [tree];
			blades = tree.getObjectByName('fan-blades') ?? null;
			face = null;
			const display = tree.getObjectByName('purifier-lamp') as
				| Mesh<BufferGeometry, MeshStandardMaterial>
				| undefined;
			if (display) {
				// Its own material, so lighting one purifier's display leaves the others' dark.
				display.material = display.material.clone();
				glow = display.material.emissiveIntensity || 1;
				lamp = display;
			}
		} else if (model.kind === 'air-purifier') {
			// A stand-in.
			const corner =
				model.outline.shape === 'cylinder'
					? width / 2
					: Math.min(model.outline.corner, width / 2, depth / 2);
			head.add(
				new Mesh(
					model.outline.shape === 'cylinder'
						? new CylinderGeometry(width / 2, width / 2, height, 48)
						: new RoundedBoxGeometry(width, height, depth, 2, corner),
					body
				)
			);
			// It breathes in through grilles where the real unit does, where the solver cleans the air (`devices/solver.ts`), and the clean
			// air leaves by its outlets.
			const openings: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
			model.inlets.forEach((inlet, n) => {
				const mesh = openingMesh(model, inlet, corner, clay(FACE_OFF));
				mesh.name = 'purifier-inlet';
				mesh.userData.opening = n;
				head.add(mesh);
			});
			model.outlets.forEach((outlet, n) => {
				const mesh = openingMesh(model, outlet, corner, clay(FACE_OFF));
				mesh.name = 'purifier-outlet';
				mesh.userData.opening = n;
				head.add(mesh);
				openings.push(mesh);
			});
			face = openings[0];
			// The lamp sits in the middle of the top, where the real ones have their controls, a millimetre proud of it: an edge any taller
			// catches the light and marks a purifier that is off.
			const first = model.outlets[0];
			const size = first.shape === 'ring' ? Math.min(0.025, first.outer * 0.3) : 0.02;
			lamp = new Mesh(
				new CylinderGeometry(size, size, 0.002, 20),
				clay(FACE_OFF, { emissiveIntensity: LAMP_INTENSITY })
			);
			lamp.name = 'purifier-lamp';
			lamp.position.y = height / 2 + 0.012;
			head.add(lamp);
		} else {
			// How far the front, where the blades are, is from the head's centre.
			let front = depth / 2;
			if (model.kind === 'pedestal-fan') {
				rise = device.height;
				// The blades turn `rotorAhead` in front of the point the head turns about, where the solver blows, and the drum stands behind them.
				const ahead = model.rotorAhead ?? PEDESTAL_HEAD / 2;
				front = ahead;
				const base = new Mesh(new CylinderGeometry(0.2, 0.22, 0.035, 28), body);
				base.position.y = 0.0175;
				const pole = new Mesh(new CylinderGeometry(0.018, 0.018, Math.max(0.1, device.height), 10), body);
				pole.position.y = Math.max(0.1, device.height) / 2;
				group.add(base, pole);
				// The head is a short drum whose axis is the airflow: the cylinder's own axis turned to lie along local z.
				const drum = new Mesh(new CylinderGeometry(model.diameter / 2 + 0.02, model.diameter / 2 + 0.02, PEDESTAL_HEAD, 32), body);
				drum.rotation.x = Math.PI / 2;
				drum.position.z = PEDESTAL_HEAD / 2 - ahead;
				head.add(drum);
			} else {
				// A box fan, or a window fan, a box of the model's real size with its blades on the front.
				head.add(new Mesh(new RoundedBoxGeometry(width, height, depth, 2, Math.min(0.04, depth / 3)), body));
			}
			face = new Mesh(new CylinderGeometry(model.diameter / 2, model.diameter / 2, 0.012, 32), clay(FACE_ON));
			face.name = 'fan-blades';
			face.rotation.x = Math.PI / 2;
			// The disc turns about the airflow as a model's rotor does, which leaves it looking the same.
			const rotor = new Group();
			rotor.position.z = -(front + 0.004);
			rotor.add(face);
			head.add(rotor);
			blades = rotor;
		}

		// The symbol: a ring round the device with a white halo, and an arrow that points the way it blows.
		const symbol = new Group();
		symbol.userData.symbol = true;
		const translucent = (color: number, opacity: number) =>
			new MeshBasicMaterial({
				color,
				transparent: true,
				opacity,
				depthWrite: false,
				side: DoubleSide
			});
		const halo = new Mesh(new RingGeometry(0.2, 0.28, 32), translucent(0xffffff, 0.8));
		const ring = new Mesh(new RingGeometry(0.22, 0.26, 32), translucent(INK, 0.95));
		halo.rotation.x = ring.rotation.x = -Math.PI / 2;
		const wedge = new BufferGeometry();
		// Flat in the plan, its tip toward the front (-z), outside the ring.
		wedge.setAttribute(
			'position',
			new Float32BufferAttribute([-0.08, 0, -0.3, 0.08, 0, -0.3, 0, 0, -0.48], 3)
		);
		const arrow = new Mesh(wedge, translucent(FLOW, 0.95));
		for (const mesh of [halo, ring, arrow]) mesh.renderOrder = RENDER_ORDER.markers;
		// The whole disc inside the ring takes a click; it draws nothing.
		const target = new Mesh(
			new CircleGeometry(GRAB_RADIUS, 20),
			new MeshBasicMaterial({ visible: false })
		);
		target.rotation.x = -Math.PI / 2;
		symbol.add(halo, ring, arrow, target);
		group.add(symbol);
		return {
			group,
			shape,
			head,
			face,
			upright: model.kind === 'air-purifier',
			lamp,
			look,
			glow,
			blades,
			spin: 0,
			power: 0,
			yoke,
			rise,
			symbol,
			ring,
			arrow
		};
	}

	private pose(
		item: Item,
		device: DeviceState,
		model: DeviceModel,
		time: number,
		symbolY: number,
		selected: boolean
	) {
		const { group, head, face, symbol } = item;
		group.position.set(device.x, device.y, device.z);
		head.position.y = item.rise;
		const on = device.power > 0.005;
		// The symbol lies at its height, whatever the device stands on.
		symbol.position.y = symbolY - device.y + SYMBOL_LIFT;
		if (model.kind === 'window-fan') {
			// A window fan's yaw faces into the home, so inward is where that points.
			const inward = aimVector(device.yaw, 0);
			symbol.position.x = SYMBOL_INSET * inward[0];
			symbol.position.z = SYMBOL_INSET * inward[2];
		}
		item.ring.material.color.set(selected ? SELECTED : on ? INK : IDLE);
		item.ring.scale.setScalar(selected ? 1.18 : 1);
		if (model.kind === 'air-purifier') {
			// A purifier stands upright and blows up whatever its yaw, so its symbol has no arrow.
			group.rotation.y = -device.yaw * DEGREES;
			head.rotation.set(0, 0, 0);
			item.arrow.visible = false;
		} else {
			// Yaw about the vertical, then tilt up about the head's own side-to-side axis. A window fan's yaw faces into the home,
			// so one set to blow out turns its front the other way.
			const yaw = oscillatedYaw(device, time) + (model.kind === 'window-fan' && device.intake === false ? 180 : 0);
			head.rotation.order = 'YXZ';
			head.rotation.set(device.tilt * DEGREES, -yaw * DEGREES, 0);
			if (item.yoke) {
				item.yoke.position.y = item.rise;
				item.yoke.rotation.set(0, -yaw * DEGREES, 0);
			}
			symbol.rotation.y = -yaw * DEGREES;
			item.arrow.visible = on;
		}
		item.face?.material.color.set(on ? FACE_ON : FACE_OFF);
		item.power = on ? device.power : 0;
		if (item.look) {
			// A 3D model's display lights as the real one does, in its own colours.
			if (item.lamp) item.lamp.material.emissiveIntensity = on ? item.glow : 0;
		} else {
			item.lamp?.material.color.set(on ? LAMP_LENS : FACE_OFF);
			item.lamp?.material.emissive.set(on ? LAMP_ON : 0x000000);
		}
	}

	/**
	 * Where a device's head is and which way it blows, in the scene's axes, as drawn now: for handles, and to check that
	 * what is drawn is what the solver pushes. A purifier blows up. Null for a device that is not in the scene.
	 */
	headPose(id: string): { position: Vector3; forward: Vector3 } | null {
		const item = this.items.get(id);
		if (!item) return null;
		item.group.updateMatrixWorld(true);
		const position = item.head.getWorldPosition(new Vector3());
		const forward = item.upright ? new Vector3(0, 1, 0) : new Vector3(0, 0, -1).transformDirection(item.head.matrixWorld);
		return { position, forward };
	}

	/** The id of the device a mesh belongs to, found through its parents, or null for anything else. */
	static deviceOf(object: Object3D | null): string | null {
		for (let node: Object3D | null = object; node; node = node.parent) if (typeof node.userData.deviceId === 'string') return node.userData.deviceId;
		return null;
	}

	/** Whether a mesh is part of a device's floor symbol (its ring, halo, arrow or click disc) and not of its body. */
	static inSymbol(object: Object3D | null): boolean {
		for (let node: Object3D | null = object; node; node = node.parent) if (node.userData.symbol) return true;
		return false;
	}

	private drop(id: string) {
		const item = this.items.get(id);
		if (!item) return;
		this.group.remove(item.group);
		if (item.look) {
			// The model's meshes are shared with every device drawn with it: only its display's own material goes.
			for (const part of item.look) part.removeFromParent();
			item.lamp?.material.dispose();
		}
		disposeTree(item.group);
		this.items.delete(id);
	}

	dispose() {
		for (const id of [...this.items.keys()]) this.drop(id);
		this.group.removeFromParent();
	}
}
