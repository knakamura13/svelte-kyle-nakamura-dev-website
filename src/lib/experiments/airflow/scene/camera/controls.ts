import { MathUtils, type PerspectiveCamera } from 'three';
import { SLOP_PX } from '../input';
import {
	clampFocus,
	clampTilt,
	clampZoom,
	farDistance,
	frameLens,
	homeView,
	panBy,
	panScale,
	pose,
	still,
	stepCamera,
	type CameraBounds,
	type CameraMotion,
	type CameraPose,
	type CameraState,
	type ViewFit,
	type ViewFrame
} from './sims';

/** What the camera needs from the Stage: the motion preference, the view's size, and where a point on the screen meets the floor. */
export interface CameraHost {
	reducedMotion(): boolean;
	/** The view's size in CSS pixels. */
	size(): { width: number; height: number };
	/** Where a point on the screen (normalized device coordinates, y up) meets the floor of the Home, or null. */
	floorAt(ndc: { x: number; y: number }): { x: number; z: number } | null;
	/** The part of the view to frame the Home in (a phone's HUD leaves the middle of the screen), or null for all of it. Asked every frame. */
	frame?(): ViewFrame | null;
	/** Whether a mouse resting at the view's edge may pan the camera now (not while a context menu hangs in the world). Absent: always. */
	edgePan?(): boolean;
}

/** The parts of a pointer event the camera reads, so tests can hand it plain objects. */
export type CameraPointer = Pick<PointerEvent, 'pointerId' | 'pointerType' | 'button' | 'altKey' | 'clientX' | 'clientY'>;
export type CameraWheel = Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey'>;
export type CameraKey = Pick<KeyboardEvent, 'key' | 'type' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;

/** The vertical field of view, degrees. */
export const FOV = 45;
/** Radians a pixel of right-drag turns the camera, and tilts it. */
const TURN_PER_PX = 0.0055;
const TILT_PER_PX = 0.0042;
/** Zoom per pixel of wheel, for a mouse wheel and for a trackpad pinch (which arrives as a wheel with Ctrl held, in small steps). */
const ZOOM_PER_PX = 0.0011;
const PINCH_ZOOM_PER_PX = 0.009;
/**
 * The most one wheel event with Ctrl held moves the zoom: a pinch sends many small steps, but a mouse wheel turned with Ctrl held sends
 * one of 100 px or more, which at the pinch's rate would take the zoom from one end to the other in one notch.
 */
const PINCH_STEP = 0.15;
/** Zoom per press of + or -, and how fast Q and E turn, radians a second. */
const ZOOM_STEP = 0.1;
const TURN_SPEED = 1.7;
/** A key pan's speed is this share of the camera's distance per second, within these limits, m/s. */
const PAN_SPEED = 0.6;
const PAN_SPEED_RANGE: [number, number] = [1.4, 14];
/** A tap of a pan key moves at least this long's worth. */
const NUDGE = 0.12;
/** A pinch's spread change, as a ratio, per unit of zoom. */
const PINCH_RATIO = 3;
/** How deep the band along each edge of the view is where a resting mouse pans the camera, px. */
export const EDGE_BAND = 28;

/**
 * Which way and how hard a mouse at `at` (px from the view's top left) pans the camera from the edge of a view of `size`: `right` and
 * `forward`, each from -1 to 1, with forward toward the top of the view. Zero outside the band; the push eases in with depth into it,
 * and a corner pushes on both axes.
 */
export function edgePush(at: { x: number; y: number }, size: { width: number; height: number }, band = EDGE_BAND): { right: number; forward: number } {
	const ease = (depth: number) => {
		const t = Math.min(1, Math.max(0, depth / band));
		return t * t * (3 - 2 * t);
	};
	const inside = at.x >= 0 && at.y >= 0 && at.x <= size.width && at.y <= size.height;
	if (!inside) return { right: 0, forward: 0 };
	const right = ease(band - (size.width - at.x)) - ease(band - at.x);
	const forward = ease(band - at.y) - ease(band - (size.height - at.y));
	return { right, forward };
}

type Hold = 'forward' | 'back' | 'left' | 'right' | 'turn-left' | 'turn-right' | 'zoom-in' | 'zoom-out';

const KEYS: Record<string, Hold> = {
	w: 'forward',
	arrowup: 'forward',
	s: 'back',
	arrowdown: 'back',
	a: 'left',
	arrowleft: 'left',
	d: 'right',
	arrowright: 'right',
	q: 'turn-left',
	e: 'turn-right'
};

interface Drag {
	kind: 'turn' | 'pan';
	x: number;
	y: number;
	/** Where a turn drag began across, px, and whether it has gone far enough sideways to count as a turn (`turns`). */
	startX: number;
	turned: boolean;
}

/**
 * The Sims camera, driven by the pointer, the wheel, the keys and fingers. It keeps a goal that every input moves, and eases the
 * camera to it on critically damped springs (or jumps there, for reduced motion). Left clicks and drags are not its: they belong
 * to the tools. The camera takes a right drag (turn and tilt), Alt with a left drag (the same), a middle drag (pan), the wheel
 * (zoom), a double click on the floor (fly there), WASD or the arrows (pan), Q and E (turn), + and - (zoom) and Home (the default
 * view), and a mouse resting in the band along the view's edge pans that way (`setEdge`); on a touch screen one finger pans, and two pinch
 * to zoom and twist to turn.
 */
export class SimsCamera {
	readonly state: CameraState;
	readonly goal: CameraState;
	private readonly motion: CameraMotion = still();
	private bounds: CameraBounds;
	private far = 20;
	private aspect = 1.6;
	/** The part of the view the Home is framed in (`CameraHost.frame`), the aspect of that part, and how far the picture is shifted to centre on it, px. */
	private frame: ViewFrame | null = null;
	private framed = 1.6;
	private shift = { x: 0, y: 0 };
	/** What a framed default view fits the Home to; null unframed, where the default view is the approved desktop one. */
	private fit: ViewFit | null = null;
	private current: CameraPose;
	private readonly drags = new Map<number, Drag>();
	private readonly touches = new Map<number, { x: number; y: number }>();
	private pinch: { spread: number; angle: number; zoom: number; yaw: number } | null = null;
	private readonly held = new Set<Hold>();
	/** How a mouse resting in the band along the view's edge pushes the camera (`edgePush`), or null. */
	private edge: { right: number; forward: number } | null = null;
	/** True once the visitor has moved the camera, so a scene can stop an opening drift. */
	touched = false;
	/** How many times the visitor has turned the camera themself: a right or Alt drag, Q or E, a twist. A new Home, Home or a share link is not counted. */
	turns = 0;

	constructor(
		private readonly camera: PerspectiveCamera,
		private readonly host: CameraHost,
		bounds: CameraBounds
	) {
		this.bounds = { ...bounds };
		this.frame = host.frame?.() ?? null;
		this.camera.fov = FOV;
		this.measure();
		this.goal = homeView(bounds, this.framed, this.fit ?? undefined);
		this.state = { ...this.goal };
		this.current = pose(this.state, this.bounds, this.far);
		this.apply();
	}

	/** A new Home: the camera jumps to its default view, because the old Home is gone. */
	setBounds(bounds: CameraBounds) {
		this.bounds = { ...bounds };
		this.measure();
		Object.assign(this.goal, homeView(bounds, this.framed, this.fit ?? undefined));
		Object.assign(this.state, this.goal);
		Object.assign(this.motion, still());
		this.drags.clear();
		this.pinch = null;
		this.apply();
	}

	/** The view's shape. Until the visitor has moved the camera, the default view is the one for this shape (a phone upright has its own). */
	setAspect(aspect: number) {
		this.aspect = aspect;
		this.camera.aspect = aspect;
		this.measure();
		this.rest();
		this.apply();
	}

	/**
	 * The part of the view to frame the Home in, or null for all of it: on a phone, the screen the HUD leaves. The picture is shifted to
	 * centre on it and the bird's-eye distance fits the Home in it; until the visitor has moved the camera, the default view is refitted.
	 */
	setFrame(frame: ViewFrame | null) {
		const same = frame === this.frame || (!!frame && !!this.frame && frame.top === this.frame.top && frame.right === this.frame.right && frame.bottom === this.frame.bottom && frame.left === this.frame.left);
		if (same) return;
		this.frame = frame ? { ...frame } : null;
		this.measure();
		this.rest();
		this.apply();
	}

	/** Until the visitor has moved the camera, it stands at the default view for the view's shape and frame. */
	private rest() {
		if (this.touched) return;
		Object.assign(this.goal, homeView(this.bounds, this.framed, this.fit ?? undefined));
		Object.assign(this.state, this.goal);
		Object.assign(this.motion, still());
	}

	private measure() {
		const fov = MathUtils.degToRad(FOV);
		if (!this.frame) {
			this.far = farDistance(this.bounds, fov, this.aspect);
			this.framed = this.aspect;
			this.shift = { x: 0, y: 0 };
			this.fit = null;
			return;
		}
		const { height } = this.host.size();
		const lens = frameLens({ width: this.aspect * height, height }, this.frame, fov);
		this.far = farDistance(this.bounds, lens.fov, lens.aspect);
		this.framed = lens.aspect;
		this.shift = lens.shift;
		this.fit = { fov: lens.fov, aspect: lens.aspect, far: this.far };
	}

	/** The focus the camera eases toward, m, and the pose it is in now. */
	get focus() {
		return { x: this.state.x, z: this.state.z };
	}

	get pose(): CameraPose {
		return this.current;
	}

	/**
	 * Which way the camera looks, degrees clockwise from north as seen from above (0 looks north, 90 east), for the page's data. The
	 * camera sits at (sin yaw, cos yaw) from its focus and looks the other way, so this is minus the yaw.
	 */
	get yawDegrees() {
		return Math.round(MathUtils.radToDeg(MathUtils.euclideanModulo(-this.goal.yaw, Math.PI * 2))) % 360;
	}

	get pitchDegrees() {
		return Math.round(MathUtils.radToDeg(this.current.pitch));
	}

	get dragging() {
		return this.drags.size > 0 || this.pinch !== null;
	}

	/** Back to the Home's default view. */
	reset() {
		Object.assign(this.goal, homeView(this.bounds, this.framed, this.fit ?? undefined));
		this.touched = true;
	}

	/** Puts the camera at a state at once, goal and all, within the usual limits: a link's `?camera=` (`cameraFromSearch`). */
	jumpTo(state: Partial<CameraState>) {
		this.touched = true;
		Object.assign(this.goal, state);
		this.goal.zoom = clampZoom(this.goal.zoom);
		this.goal.tilt = clampTilt(this.goal.tilt, this.goal.zoom);
		this.setFocus(this.goal.x, this.goal.z);
		Object.assign(this.state, this.goal);
		Object.assign(this.motion, still());
		this.apply();
	}

	/**
	 * Takes a pointer for the camera: a right or middle button, Alt with the left, or a finger the tools did not take. The page has
	 * already offered a left press to the tools. Returns true when the camera took it.
	 */
	pointerDown(event: CameraPointer): boolean {
		if (event.pointerType === 'touch') {
			this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
			this.touched = true;
			if (this.touches.size === 2) {
				// A second finger turns the gesture into a pinch and a twist; the first finger's pan ends.
				this.drags.clear();
				const [a, b] = [...this.touches.values()];
				this.pinch = { spread: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x), zoom: this.goal.zoom, yaw: this.goal.yaw };
			} else if (this.touches.size === 1) this.drags.set(event.pointerId, { kind: 'pan', x: event.clientX, y: event.clientY, startX: event.clientX, turned: false });
			return true;
		}
		const kind = event.button === 2 || (event.button === 0 && event.altKey) ? 'turn' : event.button === 1 ? 'pan' : null;
		if (!kind) return false;
		this.drags.set(event.pointerId, { kind, x: event.clientX, y: event.clientY, startX: event.clientX, turned: false });
		this.touched = true;
		return true;
	}

	/** Returns true when the goal moved. */
	pointerMove(event: CameraPointer): boolean {
		if (event.pointerType === 'touch' && this.touches.has(event.pointerId)) {
			this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
			if (this.pinch && this.touches.size >= 2) {
				const [a, b] = [...this.touches.values()];
				const spread = Math.hypot(a.x - b.x, a.y - b.y);
				const angle = Math.atan2(b.y - a.y, b.x - a.x);
				if (this.pinch.spread > 1) this.setZoom(this.pinch.zoom - Math.log(spread / this.pinch.spread) / Math.log(PINCH_RATIO));
				const yaw = this.pinch.yaw - (angle - this.pinch.angle);
				if (yaw !== this.goal.yaw) this.turns++;
				this.goal.yaw = yaw;
				return true;
			}
		}
		const drag = this.drags.get(event.pointerId);
		if (!drag) return false;
		const dx = event.clientX - drag.x;
		const dy = event.clientY - drag.y;
		drag.x = event.clientX;
		drag.y = event.clientY;
		if (drag.kind === 'turn') {
			// A tilt drag wobbles sideways by a pixel or two, which turns the camera by a fraction of a degree: it counts as a turn only
			// once it has gone a click's slop across from where it began.
			if (!drag.turned && Math.abs(event.clientX - drag.startX) > SLOP_PX) {
				drag.turned = true;
				this.turns++;
			}
			this.goal.yaw -= dx * TURN_PER_PX;
			this.goal.tilt = clampTilt(this.goal.tilt + dy * TILT_PER_PX, this.goal.zoom);
		} else {
			const { height } = this.host.size();
			const scale = panScale(this.current.distance, MathUtils.degToRad(FOV), height, this.current.pitch);
			this.moveFocus(-dx * scale.across, dy * scale.along);
		}
		return true;
	}

	pointerUp(event: Pick<PointerEvent, 'pointerId' | 'pointerType' | 'clientX' | 'clientY'>) {
		this.drags.delete(event.pointerId);
		if (!this.touches.delete(event.pointerId)) return;
		if (this.touches.size < 2) this.pinch = null;
		// The finger left on the screen pans again from where it is.
		if (this.touches.size === 1) {
			const [[id, at]] = [...this.touches.entries()];
			this.drags.set(id, { kind: 'pan', x: at.x, y: at.y, startX: at.x, turned: false });
		}
	}

	/** Lets go of every pointer, as when the Stage loses them all at once. */
	release() {
		this.drags.clear();
		this.touches.clear();
		this.pinch = null;
	}

	/** The wheel zooms; a trackpad pinch arrives as a wheel with Ctrl held, in finer steps. Returns true when it was used. */
	wheel(event: CameraWheel): boolean {
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
		const pixels = event.deltaY * unit;
		if (!pixels) return false;
		const step = event.ctrlKey || event.metaKey ? Math.max(-PINCH_STEP, Math.min(PINCH_STEP, pixels * PINCH_ZOOM_PER_PX)) : pixels * ZOOM_PER_PX;
		this.setZoom(this.goal.zoom + step);
		this.touched = true;
		return true;
	}

	/** A double click: the focus flies to the floor under the pointer. Returns true when the pointer was over the floor. */
	flyTo(ndc: { x: number; y: number }): boolean {
		const point = this.host.floorAt(ndc);
		if (!point) return false;
		this.setFocus(point.x, point.z);
		this.touched = true;
		return true;
	}

	/** Key presses and releases. Returns true when the key was the camera's. */
	key(event: CameraKey): boolean {
		if (event.altKey || event.ctrlKey || event.metaKey) return false;
		const down = event.type === 'keydown';
		const name = event.key.toLowerCase();
		const hold = KEYS[name];
		if (hold) {
			if (down) {
				// A tap moves a little at once, so a single press does something even between frames.
				if (!this.held.has(hold)) this.drive(hold, NUDGE);
				this.held.add(hold);
			} else this.held.delete(hold);
			this.touched = true;
			return true;
		}
		if (!down) return name === '+' || name === '=' || name === '-' || name === '_' || name === 'home';
		switch (name) {
			case '+':
			case '=':
				this.setZoom(this.goal.zoom - ZOOM_STEP);
				break;
			case '-':
			case '_':
				this.setZoom(this.goal.zoom + ZOOM_STEP);
				break;
			case 'home':
				this.reset();
				break;
			default:
				return false;
		}
		this.touched = true;
		return true;
	}

	/**
	 * Where a mouse with no button held rests over the view, px from its top left, or null when it left the view, pressed, or the tab is
	 * hidden. In the band along an edge the camera pans that way (`edgePush`) at a held key's speed. Returns true when it pushes.
	 */
	setEdge(at: { x: number; y: number } | null): boolean {
		const push = at ? edgePush(at, this.host.size()) : null;
		this.edge = push && (push.right || push.forward) ? push : null;
		return this.edge !== null;
	}

	/** Forgets keys that are held, as when the page loses focus and their releases will never come. */
	releaseKeys() {
		this.held.clear();
	}

	/** A held key's pan speed at the camera's distance, m/s. */
	private panSpeed() {
		return Math.min(PAN_SPEED_RANGE[1], Math.max(PAN_SPEED_RANGE[0], PAN_SPEED * this.current.distance));
	}

	/** The edge pan for this frame, unless reduced motion or the host holds it. Returns true when it moved the goal. */
	private edgeStep(dt: number) {
		if (!this.edge || this.host.reducedMotion() || this.host.edgePan?.() === false) return false;
		const step = this.panSpeed() * dt;
		this.moveFocus(this.edge.right * step, this.edge.forward * step);
		this.touched = true;
		return true;
	}

	private drive(hold: Hold, seconds: number) {
		const speed = this.panSpeed() * seconds;
		switch (hold) {
			case 'forward':
				return this.moveFocus(0, speed);
			case 'back':
				return this.moveFocus(0, -speed);
			case 'left':
				return this.moveFocus(-speed, 0);
			case 'right':
				return this.moveFocus(speed, 0);
			case 'turn-left':
				this.turns++;
				this.goal.yaw += TURN_SPEED * seconds;
				return;
			case 'turn-right':
				this.turns++;
				this.goal.yaw -= TURN_SPEED * seconds;
				return;
			default:
				return;
		}
	}

	private moveFocus(right: number, forward: number) {
		const moved = panBy(this.goal.x, this.goal.z, this.goal.yaw, right, forward);
		this.setFocus(moved.x, moved.z);
	}

	private setFocus(x: number, z: number) {
		const kept = clampFocus(x, z, this.goal.zoom, this.bounds);
		this.goal.x = kept.x;
		this.goal.z = kept.z;
	}

	setZoom(zoom: number) {
		const before = this.goal.zoom;
		this.goal.zoom = clampZoom(zoom);
		// Coming in, a tilt fades with the zoom, so eye level is eye level: the default view's tilt, or a drag's, does not follow the camera down.
		if (this.goal.zoom < before && before > 0) this.goal.tilt *= this.goal.zoom / before;
		this.goal.tilt = clampTilt(this.goal.tilt, this.goal.zoom);
		// Pulling in brings the focus inside the Home, which a far view let it leave.
		this.setFocus(this.goal.x, this.goal.z);
	}

	/** Once a frame: held keys move the goal, the springs move the camera toward it. Returns true while the camera is moving. */
	update(dt: number): boolean {
		if (this.host.frame) this.setFrame(this.host.frame());
		for (const hold of this.held) this.drive(hold, dt);
		const edging = this.edgeStep(dt);
		const moving = stepCamera(this.state, this.motion, this.goal, dt, this.host.reducedMotion());
		this.apply();
		return moving || edging || this.held.size > 0;
	}

	private apply() {
		this.current = pose(this.state, this.bounds, this.far);
		const [px, py, pz] = this.current.position;
		const [tx, ty, tz] = this.current.target;
		this.camera.position.set(px, py, pz);
		this.camera.lookAt(tx, ty, tz);
		// Close in, things are near the lens; far out, depth precision matters more than the last few centimetres.
		this.camera.near = Math.min(0.5, Math.max(0.04, this.current.distance * 0.015));
		this.camera.far = Math.max(400, this.far * 6);
		this.camera.updateProjectionMatrix();
		// Framed (a phone): the picture is shifted so that what the camera looks at is in the middle of the frame, at the same scale.
		if (this.shift.x || this.shift.y) {
			const { height } = this.host.size();
			const width = this.aspect * height;
			const m = this.camera.projectionMatrix.elements;
			m[8] = (-2 * this.shift.x) / Math.max(1, width);
			m[9] = (2 * this.shift.y) / Math.max(1, height);
			this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
		}
		this.camera.updateMatrixWorld();
	}
}
