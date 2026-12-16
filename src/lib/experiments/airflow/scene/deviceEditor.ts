import { BoxGeometry, ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Plane, Raycaster, RingGeometry, SphereGeometry, Vector2, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { DeviceModel } from '../devices/types';
import { headPosition, tiltLimits } from '../devices/model';
import type { DeviceState } from '../state';
import { AIM_SNAP, TURN_SNAP, snapAngle, tiltFromPointer, yawFromPointer, type Point3 } from './deviceMath';
import { DeviceMeshes } from './deviceMeshes';
import { pointOnSurface } from './pick';
import { RENDER_ORDER } from './renderOrder';

/**
 * Choosing, moving, turning and aiming devices on the Stage with a pointer, and the ghost a device dragged from the Dock's tray
 * leaves where it would land. The geometry is in deviceMath.ts and pick.ts; this holds the meshes for the handles and works out what
 * a pointer is over. It calls back into the page for everything that changes the setup, so nothing here owns state.
 *
 * A device is chosen by clicking its symbol on the slice (the disc inside its ring, or its body). A chosen box or pedestal fan shows a
 * rotate gizmo of two rings, drawn over everything so the slice does not hide them: a level ring round its head that turns it (`yaw`),
 * with a cone where it faces, and an upright ring through the way it faces that aims it up and down (`tilt`), with a ball at its aim. A
 * drag snaps to `TURN_SNAP` and `AIM_SNAP` degrees, or goes freely with Shift held. No device models a roll, so there is no third ring.
 * Purifiers and window fans have neither ring (a purifier blows up, a window fan faces out of its window) and are only moved.
 */

/** What a press can take hold of: a device to move, or one of the two rings of the chosen one. */
export interface Grab {
	part: 'body' | 'turn' | 'tilt';
	id: string;
}

export interface EditorHost {
	camera: PerspectiveCamera;
	devices: DeviceMeshes;
	models: ReadonlyMap<string, DeviceModel>;
	/** The Stage's height in pixels, so the handles keep a size a finger can hold whatever the zoom. */
	height(): number;
	/** The floor and the furniture, which a dragged device stands on, and the footprint of the home. */
	surfaces(): readonly Object3D[];
	footprint(): { width: number; depth: number };
	/** Whether a standing wall is between the camera and a point: a device behind one is not under the pointer, and a drag does not land there. */
	walled?(point: Point3): boolean;
	select(id: string | null): void;
	move(id: string, x: number, z: number): void;
	turn(id: string, yaw: number): void;
	aim(id: string, tilt: number): void;
}

const ACCENT = 0x276b42;
const REFUSED = 0xc0392b;
/** A ring's colour at rest, under the pointer, and held. */
const RING = { idle: ACCENT, hover: 0x3fcf86, pressed: 0xb4f5d2 } as const;
/** The rings' radius on screen, px (never smaller than `MIN_RING` m), and how near a ring's line on screen a press takes it, px either way: 44 px across. */
const HANDLE_PIXELS = 56;
const MIN_RING = 0.5;
const HIT_PIXELS = 22;
/** Points round each ring for the hit test. */
const RING_POINTS = 72;
const ON_TOP = RENDER_ORDER.markers + 6;

const UP = new Vector3(0, 1, 0);
/** A handle drawn over the world, from both sides: the upright ring is seen from behind once the camera goes round the fan. */
const overlay = (color: number, opacity = 1) => new MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: DoubleSide });

export class DeviceEditor {
	readonly group = new Group();
	private readonly raycaster = new Raycaster();
	private readonly ndc = new Vector2();
	private readonly flat = new Plane(new Vector3(0, 1, 0), 0);
	private readonly point = new Vector3();

	private readonly handles = new Group();
	/** The level ring (turn), and the cone where the device faces. */
	private readonly ring = new Mesh(new RingGeometry(0.92, 1, 72), overlay(RING.idle, 0.9));
	private readonly marker = new Mesh(new ConeGeometry(0.1, 0.24, 14), overlay(RING.idle));
	/** The upright ring (aim), and the ball at the device's aim. */
	private readonly tiltRing = new Mesh(new RingGeometry(0.92, 1, 72), overlay(RING.idle, 0.9));
	private readonly ball = new Mesh(new SphereGeometry(0.07, 16, 12), overlay(RING.idle));
	/** The ring under the pointer (`setHover`), which is drawn brighter, and brighter still while it is held. */
	private hovered: 'turn' | 'tilt' | null = null;
	/** The way the chosen device faces as drawn, radians clockwise from north, for the upright ring's plane. */
	private heading = 0;

	private readonly ghost = new Group();
	private readonly ghostBox: Mesh<BoxGeometry, MeshBasicMaterial>;
	private readonly ghostRing: Mesh<RingGeometry, MeshBasicMaterial>;
	private ghostShape = '';

	/**
	 * What is being dragged, and for a body the offset from the pointer's point to the device's centre, so it does not jump to the pointer,
	 * and the point of the device that was pressed, from its centre, which the wall test carries along.
	 */
	private drag: { grab: Grab; offset: { x: number; z: number }; held: Point3 } | null = null;
	/** The size the handles were last drawn at: the ring radius, m. */
	private radius = MIN_RING;

	constructor(private readonly host: EditorHost) {
		this.ring.rotation.x = -Math.PI / 2;
		for (const mesh of [this.ring, this.marker, this.tiltRing, this.ball]) mesh.renderOrder = ON_TOP;
		this.handles.add(this.ring, this.marker, this.tiltRing, this.ball);
		this.handles.visible = false;

		this.ghostBox = new Mesh(new BoxGeometry(1, 1, 1), overlay(ACCENT, 0.5));
		this.ghostRing = new Mesh(new RingGeometry(0.2, 0.3, 32), overlay(ACCENT, 0.9));
		this.ghostRing.rotation.x = -Math.PI / 2;
		for (const mesh of [this.ghostBox, this.ghostRing]) mesh.renderOrder = ON_TOP;
		this.ghost.add(this.ghostBox, this.ghostRing);
		this.ghost.visible = false;
		this.group.add(this.handles, this.ghost);
	}

	/** How far from the device's head the handles sit, m, as drawn now: both rings' radius. */
	get handleRadius() {
		return this.radius;
	}

	/** Whether the handles are showing. */
	get showingHandles() {
		return this.handles.visible;
	}

	/** Which devices get handles: a fan that can be turned and aimed. */
	static hasHandles(model: DeviceModel | undefined) {
		return model?.kind === 'box-fan' || model?.kind === 'pedestal-fan';
	}

	private aimRay(at: { x: number; y: number }) {
		this.ndc.set(at.x, at.y);
		this.raycaster.setFromCamera(this.ndc, this.host.camera);
		return this.raycaster.ray;
	}

	/**
	 * Which ring of the chosen device's gizmo is at `at` (normalized device coordinates), or null: the one whose line, as drawn on screen,
	 * passes within `HIT_PIXELS` of the pointer, whatever angle the camera sees it at. Where they cross, the nearer line takes it. Where any
	 * device's body is under the pointer, the chosen one or a neighbour inside the band, the device takes the press to move and no ring does:
	 * the aim ring stands up through the chosen device, and the turn ring's band can reach a fan or purifier beside it. A floor symbol is not
	 * a body: the turn ring crosses the chosen fan's own symbol on screen, and the ring drawn there takes the press.
	 */
	handleAt(at: { x: number; y: number }, chosen: string | null): 'turn' | 'tilt' | null {
		if (!chosen || !this.handles.visible) return null;
		if (this.deviceAt(at, true)) return null;
		const camera = this.host.camera;
		const height = this.host.height();
		const width = height * camera.aspect;
		const pointer = { x: (at.x * width) / 2, y: (at.y * height) / 2 };
		const centre = this.handles.position;
		const forward = new Vector3(Math.sin(this.heading), 0, -Math.cos(this.heading));
		const axes = { turn: [new Vector3(1, 0, 0), new Vector3(0, 0, 1)], tilt: [forward, UP] } as const;
		const point = new Vector3();
		let best: 'turn' | 'tilt' | null = null;
		let nearest = HIT_PIXELS;
		for (const part of ['turn', 'tilt'] as const) {
			const [u, v] = axes[part];
			let last: { x: number; y: number } | null = null;
			for (let i = 0; i <= RING_POINTS; i++) {
				const angle = (i / RING_POINTS) * Math.PI * 2;
				point.copy(centre).addScaledVector(u, Math.cos(angle) * this.radius).addScaledVector(v, Math.sin(angle) * this.radius).project(camera);
				const here = point.z < 1 ? { x: (point.x * width) / 2, y: (point.y * height) / 2 } : null;
				if (here && last) {
					const off = segmentDistance(pointer, last, here);
					if (off < nearest) {
						nearest = off;
						best = part;
					}
				}
				last = here;
			}
		}
		return best;
	}

	/** The ring under the pointer, drawn brighter; null for none. */
	setHover(part: 'turn' | 'tilt' | null) {
		this.hovered = part;
	}

	/** What a press at `at` (normalized device coordinates) takes hold of: a ring of the chosen device first, off its body, then any device. */
	grabAt(at: { x: number; y: number }, chosen: string | null): Grab | null {
		const part = this.handleAt(at, chosen);
		if (part && chosen) return { part, id: chosen };
		const id = this.deviceAt(at);
		return id ? { part: 'body', id } : null;
	}

	/** The device whose body or floor symbol is under `at` (normalized device coordinates), or null; with `bodies`, its body only. */
	private deviceAt(at: { x: number; y: number }, bodies = false) {
		this.aimRay(at);
		const hits = this.raycaster.intersectObject(this.host.devices.group, true);
		const hit = bodies ? hits.find((h) => !DeviceMeshes.inSymbol(h.object)) : hits[0];
		if (!hit || this.host.walled?.(hit.point)) return null;
		return DeviceMeshes.deviceOf(hit.object);
	}

	/** Starts, follows and ends a drag of what `grabAt` returned. A ring snaps to its step unless `free` (Shift held). */
	dragTo(grab: Grab, at: { x: number; y: number }, phase: 'start' | 'move' | 'end', device: DeviceState | undefined, free = false) {
		if (!device) return;
		if (phase === 'end') {
			this.drag = null;
			return;
		}
		if (phase === 'start') {
			this.host.select(grab.id);
			const under = grab.part === 'body' ? pointOnSurface(this.host.camera, at, this.host.footprint(), this.host.surfaces()) : null;
			this.aimRay(at);
			const hit = this.raycaster.intersectObject(this.host.devices.group, true).find((h) => DeviceMeshes.deviceOf(h.object) === grab.id);
			const held = hit ? { x: hit.point.x - device.x, y: hit.point.y, z: hit.point.z - device.z } : { x: 0, y: 0, z: 0 };
			this.drag = { grab, offset: under ? { x: device.x - under.x, z: device.z - under.z } : { x: 0, z: 0 }, held };
			return;
		}
		const drag = this.drag;
		if (!drag || drag.grab.id !== grab.id) return;
		const ray = this.aimRay(at);
		const model = this.host.models.get(device.model);
		if (grab.part === 'body') {
			const under = pointOnSurface(this.host.camera, at, this.host.footprint(), this.host.surfaces());
			// The wall test asks about the point of the device that was pressed, carried to where the device would stand. It does not ask
			// about the floor under the pointer, or under the device. A press high on a fan near a wall looks through the fan at floor behind
			// the wall. A cut wall hides the floor just behind it, while the fan standing there shows above the wall. A device whose pressed
			// point would be behind a standing wall stays put.
			const to = under && { x: under.x + drag.offset.x, z: under.z + drag.offset.z };
			if (to && !this.host.walled?.({ x: to.x + drag.held.x, y: drag.held.y, z: to.z + drag.held.z })) this.host.move(grab.id, to.x, to.z);
		} else if (grab.part === 'turn' && model) {
			// The ring lies at the head's height: where the pointer meets that plane is the way to face.
			const head = headPosition(model, device);
			this.flat.constant = -head[1];
			if (ray.intersectPlane(this.flat, this.point)) this.host.turn(grab.id, snapAngle(yawFromPointer({ x: device.x, z: device.z }, { x: this.point.x, z: this.point.z }), TURN_SNAP, free) % 360);
		} else if (grab.part === 'tilt' && model) {
			const head = headPosition(model, device);
			const tilt = tiltFromPointer({ x: head[0], y: head[1], z: head[2] } as Point3, device.yaw, this.radius, { origin: ray.origin, direction: ray.direction });
			const { min, max } = tiltLimits(model);
			this.host.aim(grab.id, Math.max(min, Math.min(max, snapAngle(tilt, AIM_SNAP, free))));
		}
	}

	/** Puts the handles on the chosen device, sized so they stay about the same on screen however far the camera is. Call once a frame. */
	update(device: DeviceState | null | undefined) {
		const model = device ? this.host.models.get(device.model) : undefined;
		const show = !!device && DeviceEditor.hasHandles(model);
		this.handles.visible = show;
		if (!show || !device || !model) return;
		const [x, y, z] = headPosition(model, device);
		const camera = this.host.camera;
		const metresPerPixel = (2 * camera.position.distanceTo(new Vector3(x, y, z)) * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.host.height());
		const r = Math.max(MIN_RING, HANDLE_PIXELS * metresPerPixel);
		this.radius = r;
		this.handles.position.set(x, y, z);
		for (const mesh of [this.ring, this.tiltRing]) mesh.scale.setScalar(r);
		const heading = (device.yaw * Math.PI) / 180;
		this.heading = heading;
		const forward = new Vector3(Math.sin(heading), 0, -Math.cos(heading));
		// The ring's marker sits just outside it where the device faces, pointing that way (a cone's axis is +y).
		this.marker.quaternion.setFromUnitVectors(UP, forward);
		this.marker.position.copy(forward).multiplyScalar(r * 1.14);
		this.marker.scale.setScalar(r / MIN_RING);
		// The upright ring stands in the plane of the way the device faces and straight up: its normal is the device's right.
		this.tiltRing.rotation.y = Math.PI / 2 - heading;
		// The aim ball rides the upright ring at the device's tilt.
		const climb = (device.tilt * Math.PI) / 180;
		const flat = Math.cos(climb) * r;
		this.ball.position.set(forward.x * flat, Math.sin(climb) * r, forward.z * flat);
		this.ball.scale.setScalar(r / MIN_RING);
		// Each ring at rest, under the pointer, or held.
		const held = this.drag?.grab.part;
		const tone = (part: 'turn' | 'tilt') => (held === part ? RING.pressed : !held && this.hovered === part ? RING.hover : RING.idle);
		for (const [part, meshes] of [
			['turn', [this.ring, this.marker]],
			['tilt', [this.tiltRing, this.ball]]
		] as const)
			for (const mesh of meshes) {
				mesh.material.color.set(tone(part));
				mesh.material.opacity = tone(part) === RING.idle ? 0.85 : 1;
			}
	}

	/** Draws a translucent stand-in where a device dragged from the tray would land: green where it can go, red where it cannot (with no spot yet, at the pointer). */
	setGhost(drag: { model: string; x: number; y: number; z: number; ok: boolean } | null) {
		const model = drag ? this.host.models.get(drag.model) : undefined;
		this.ghost.visible = !!drag && !!model;
		if (!drag || !model) return;
		const { width, depth, height } = model.body;
		const shape = `${model.id}`;
		if (shape !== this.ghostShape) {
			this.ghostShape = shape;
			this.ghostBox.scale.set(width, height, depth);
		}
		this.ghost.position.set(drag.x, drag.y, drag.z);
		this.ghostBox.position.y = height / 2;
		const color = drag.ok ? ACCENT : REFUSED;
		this.ghostBox.material.color.set(color);
		this.ghostRing.material.color.set(color);
		this.ghostRing.position.y = 0.02;
	}

	dispose() {
		this.group.removeFromParent();
		for (const mesh of [this.ring, this.marker, this.tiltRing, this.ball, this.ghostBox, this.ghostRing]) {
			mesh.geometry.dispose();
			(mesh.material as MeshBasicMaterial).dispose();
		}
	}
}

/** How far a point is from a line segment, in the same units. */
function segmentDistance(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
	return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
