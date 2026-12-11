import type { PointerPhase, SceneInput } from '../../engine/types';
import type { HoverReading } from '../readouts';
import type { PointerMode } from '../state';
import type { Point3 } from './deviceMath';

/** How long a still press takes to become a hold, ms, and how far it may wander first, px. */
export const HOLD_MS = 380;
export const SLOP_PX = 7;
/** The keyboard cursor's step over the slice, m, and its step with Shift held. */
export const CURSOR_STEP = 0.25;
export const CURSOR_STEP_FAST = 1;
/**
 * Two taps this close in time and place are a double click, which resets the camera and is not two probes: how close, ms
 * and px (a finger needs more room). The time is the longest the operating systems allow between the clicks of one
 * (macOS and Windows both default to 500 ms), or a click the browser calls a double click would still pin a second probe.
 */
export const DOUBLE_MS = 500;
export const DOUBLE_PX = 12;
export const DOUBLE_TOUCH_PX = 30;

/** What the input needs from the scene and the page. Everything here is plain data and callbacks, so the input runs in Node. */
export interface InputHost {
	/** What a touch or a key does now. A mouse needs no mode. */
	mode(): PointerMode;
	/** Where the pointer's ray meets the slice plane inside the home, or null. */
	pick(at: { x: number; y: number }): Point3 | null;
	/** The home's footprint and the slice plane's height, m, for the keyboard cursor. */
	plane(): { width: number; depth: number; y: number };
	/** What the air is doing at a point of the slice, or null before the first reading. */
	read(point: Point3): HoverReading | null;
	/** Shows where the visitor is looking (the marker and the Dock's readout), or clears it. */
	hover(point: Point3 | null, reading: HoverReading | null): void;
	/** Pins a probe. Returns its id, or null when the home already holds the most it allows (and says so). */
	pin(point: Point3): string | null;
	/**
	 * Whether the home already holds the most probes it allows. A click then is not pinned at once: it is refused, and told so, only once
	 * it is clearly not the first click of a double click, which moves the camera and asked for no probe. Absent: every click pins at once.
	 */
	full?(): boolean;
	/** Takes a probe back, as when a pin turns out to have been the first click of a double click. */
	unpin(id: string): void;
	/** Starts releasing smoke at a point, moves the source, or stops it (null). */
	emit(point: Point3 | null): void;
	now(): number;
	/**
	 * What a press at `at` takes hold of, when it is a device or a handle of one: a mouse and a finger alike take it, in any mode, ahead of a
	 * probe or the camera. The input holds what this returns and hands it back to `dragGrab`; it does not look inside.
	 */
	grab?(at: { x: number; y: number }): unknown;
	/** Follows a held grab: 'start' on the press, 'move' while it is held, 'end' when it lifts or is dropped. `free`: Shift is held, so a ring does not snap. */
	dragGrab?(grab: unknown, at: { x: number; y: number }, phase: 'start' | 'move' | 'end', free?: boolean): void;
	/**
	 * For a screen reader, which sees nothing of the cursor: where an arrow key moved the keyboard's cursor and what it reads there, and
	 * why Enter there did nothing (`refused`: no air under it, or no reading yet). The scene puts both in words (`probeWords.ts`) and
	 * announces them politely, once the keys stop.
	 */
	cursorMoved?(point: Point3, reading: HoverReading | null): void;
	refused?(action: 'pin' | 'smoke', point: Point3, reading: HoverReading | null): void;
}

interface Press {
	id: number;
	touch: boolean;
	/** Where it began on screen, px, and when. */
	x: number;
	y: number;
	at: number;
	/** Where it began on the slice, and whether that is air (smoke and probes need air). */
	point: Point3 | null;
	air: boolean;
	/** It wandered past the slop, so it is a drag, which pans the camera. */
	dragged: boolean;
	/** A mouse press that stayed still for `HOLD_MS`: no longer a click, and smoke if the mode releases it on a hold. */
	held: boolean;
	/** The scene keeps this press for itself (touch in probe or emit mode), so the rig never sees it. */
	owned: boolean;
	/** Smoke is being released for this press. */
	emitting: boolean;
	/** The last point the press looked at. */
	last: Point3 | null;
}

/**
 * What the pointer and the keys do on the Stage. A mouse hovers to read the air under it, and a drag past the slop pans the camera
 * (`drags`). A still click pins a probe (in look and probe mode), and a still hold releases smoke where it pressed and then drags
 * the source along (in look and emit mode). A finger and the keyboard use the mode toggle: in look mode they only
 * orbit and scroll, in probe mode a finger reads where it is and a lift pins there (the arrow keys move a cursor and Enter
 * pins it), and in emit mode a finger releases smoke where it is, following it (Enter toggles smoke at the keyboard
 * cursor). The press that becomes a hold is timed by `tick`, once a frame, so nothing here needs a timer.
 */
export class AirflowInput implements SceneInput {
	private press: Press | null = null;
	private cursor: { x: number; z: number } | null = null;
	private cursorEmitting = false;
	/** A device or handle the pointer has hold of, by the pointer's id, until it lifts; `moved` once it wandered past the slop. */
	private held: { id: number; grab: unknown; x: number; y: number; moved: boolean } | null = null;
	/** The probe the last tap pinned (or null, for a tap a full home refused), and where and when. */
	private lastPin: { id: string | null; at: number; x: number; y: number } | null = null;
	/** A tap a full home refused, to be told so in `tick` once it is too late to be the first click of a double click. */
	private refused: { point: Point3; at: number } | null = null;
	/** The mode the input last acted in, so a new tool forgets what the last one was doing (`syncMode`). */
	private acted: PointerMode | null = null;

	constructor(private readonly host: InputHost) {}

	/** True while the Stage must keep drawing for the input: a press that may still become a hold, smoke being released, or a device being dragged. */
	get busy() {
		const press = this.press;
		return this.cursorEmitting || !!this.held || !!this.refused || (!!press && (press.emitting || (!press.owned && !press.dragged && !press.held)));
	}

	/** Whether the mouse press `pointerId` is a drag: past the slop, and not releasing smoke. The Stage pans the camera with it. */
	drags(pointerId: number) {
		const press = this.press;
		return !!press && press.id === pointerId && !press.owned && press.dragged && !press.emitting;
	}

	touchAction(): 'pan-y' | 'none' {
		return this.host.mode() === 'look' ? 'pan-y' : 'none';
	}

	pointer(phase: PointerPhase, event: PointerEvent, ndc: { x: number; y: number }): boolean {
		const touch = event.pointerType !== 'mouse';
		if (phase === 'leave') {
			// The keyboard cursor stays where it is when the mouse leaves.
			if (!this.press && !this.cursor) this.show(null);
			return false;
		}
		if (phase === 'down') return this.down(event, ndc, touch);
		const held = this.held?.id === event.pointerId ? this.held : null;
		if (held) {
			// Already claimed, so the camera never sees it: a move follows it, and the lift lets go.
			if (phase === 'up') {
				this.held = null;
				this.host.dragGrab?.(held.grab, ndc, 'end');
			} else {
				// A press that stays within the slop is a click, so it leaves the device where it is: a ring would snap it to the nearest step.
				if (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLOP_PX) held.moved = true;
				if (held.moved) this.host.dragGrab?.(held.grab, ndc, 'move', event.shiftKey);
			}
			return false;
		}
		const press = this.press?.id === event.pointerId ? this.press : null;
		if (phase === 'move') {
			if (press) this.move(press, event, ndc);
			else if (!touch) this.show(this.host.pick(ndc));
			return false;
		}
		if (press) this.up(press, event);
		return false;
	}

	/**
	 * Forgets what was in progress (`reset`) once the mode has changed since the input last acted: a new tool. The scene calls it once a
	 * frame, and the input itself before it takes a key or a press, so a key pressed between choosing a tool and the next frame (the Smoke
	 * tool, then Enter at once) is not undone when that frame comes.
	 */
	syncMode() {
		const mode = this.host.mode();
		if (this.acted !== null && mode !== this.acted) this.reset();
		this.acted = mode;
	}

	private down(event: PointerEvent, ndc: { x: number; y: number }, touch: boolean) {
		this.syncMode();
		if (this.held) this.letGo();
		// A device or one of its handles comes first, in every mode and for a finger as for a mouse.
		const grab = this.host.grab?.(ndc);
		if (grab) {
			if (this.press) this.end(this.press);
			this.held = { id: event.pointerId, grab, x: event.clientX, y: event.clientY, moved: false };
			this.host.dragGrab?.(grab, ndc, 'start');
			return true;
		}
		if (this.press) this.end(this.press);
		const mode = this.host.mode();
		// A finger in look mode only orbits and scrolls, and has no hover.
		if (touch && mode === 'look') return false;
		const point = this.host.pick(ndc);
		const owned = touch;
		const press: Press = { id: event.pointerId, touch, x: event.clientX, y: event.clientY, at: this.host.now(), point, air: !!point && !!this.host.read(point)?.inAir, dragged: false, held: false, owned, emitting: false, last: point };
		this.press = press;
		this.show(point);
		if (owned && mode === 'emit' && press.air) this.startSmoke(press);
		return owned;
	}

	private move(press: Press, event: PointerEvent, ndc: { x: number; y: number }) {
		const point = this.host.pick(ndc);
		if (press.owned) {
			// The finger reads where it is, and a finger releasing smoke drags the source along.
			press.last = point;
			this.show(point);
			if (press.emitting && point && this.host.read(point)?.inAir) this.host.emit(point);
			return;
		}
		if (!press.dragged && !press.emitting && Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP_PX) press.dragged = true;
		// A held press releasing smoke drags its source along, as a finger does; otherwise the mouse keeps reading under the pointer while the camera pans.
		if (press.emitting) {
			if (point && this.host.read(point)?.inAir) this.host.emit(point);
		} else this.show(point);
	}

	private up(press: Press, event: PointerEvent) {
		this.press = null;
		if (press.emitting) this.host.emit(null);
		else if (press.owned) {
			// A finger in probe mode pins where it lifted.
			if (this.host.mode() === 'probe' && press.last && this.host.read(press.last)?.inAir) this.tap(press.last, event.clientX, event.clientY, true);
		} else if (!press.dragged && !press.held && press.air && press.point && this.host.mode() !== 'emit') this.tap(press.point, press.x, press.y, false);
		if (press.touch) this.show(null);
	}

	/**
	 * Pins a probe at `point` for a tap that ended at screen (x, y). The second tap of a double click takes the first probe
	 * back instead and pins nothing: the camera resets on a double click, and that is all it was meant to do.
	 */
	private tap(point: Point3, x: number, y: number, touch: boolean) {
		const now = this.host.now();
		const last = this.lastPin;
		if (last && now - last.at < DOUBLE_MS && Math.hypot(x - last.x, y - last.y) < (touch ? DOUBLE_TOUCH_PX : DOUBLE_PX)) {
			if (last.id) this.host.unpin(last.id);
			this.lastPin = null;
			this.refused = null;
			return;
		}
		if (this.host.full?.()) {
			// A full home refuses it, but says so only once this is clearly a click of its own and not the first of a double click.
			this.lastPin = { id: null, at: now, x, y };
			this.refused = { point, at: now };
			return;
		}
		const id = this.host.pin(point);
		this.lastPin = id ? { id, at: now, x, y } : null;
	}

	/** Drops a press without acting on it, as when a second finger arrives before the first lifts. */
	private end(press: Press) {
		this.press = null;
		if (press.emitting) this.host.emit(null);
	}

	private startSmoke(press: Press) {
		press.emitting = true;
		this.host.emit(press.point);
	}

	/** Once a frame: a still press that has lasted long enough becomes a hold, which releases smoke. Returns `busy`. */
	tick() {
		// A refused click that no second click followed: now the visitor is told the home is full (or, if a probe went meanwhile, it pins).
		if (this.refused && this.host.now() - this.refused.at >= DOUBLE_MS) {
			const { point } = this.refused;
			this.refused = null;
			this.lastPin = null;
			this.host.pin(point);
		}
		const press = this.press;
		// Probe mode has no hold: a slow click there still pins.
		if (press && !press.owned && !press.dragged && !press.held && this.host.mode() !== 'probe' && this.host.now() - press.at >= HOLD_MS) {
			press.held = true;
			// Nothing to release smoke into on furniture or outside the home: the press stays a plain press, which may still pan.
			if (press.air) this.startSmoke(press);
		}
		return this.busy;
	}

	key(event: KeyboardEvent): boolean {
		this.syncMode();
		const mode = this.host.mode();
		if (mode === 'look' || event.altKey || event.ctrlKey || event.metaKey) return false;
		const down = event.type === 'keydown';
		switch (event.key) {
			case 'ArrowLeft':
			case 'ArrowRight':
			case 'ArrowUp':
			case 'ArrowDown': {
				if (!down) return true;
				const step = event.shiftKey ? CURSOR_STEP_FAST : CURSOR_STEP;
				// North is up the plan, so the up arrow is toward -z.
				const point = this.moveCursor(event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
				this.host.cursorMoved?.(point, this.host.read(point));
				return true;
			}
			case 'Enter':
			case ' ': {
				if (!down || event.repeat) return true;
				const point = this.moveCursor(0, 0);
				if (mode !== 'probe' && this.cursorEmitting) {
					this.stopCursorSmoke();
					return true;
				}
				const reading = this.host.read(point);
				if (!reading?.inAir) this.host.refused?.(mode === 'probe' ? 'pin' : 'smoke', point, reading);
				else if (mode === 'probe') this.host.pin(point);
				else {
					this.cursorEmitting = true;
					this.host.emit(point);
				}
				return true;
			}
			case 'Escape': {
				if (!this.cursor && !this.cursorEmitting) return false;
				if (down) this.reset();
				return true;
			}
			default:
				return false;
		}
	}

	/** Moves the keyboard cursor over the slice, starting from the middle of the home, and shows it. Returns where it is. */
	private moveCursor(dx: number, dz: number): Point3 {
		const { width, depth, y } = this.host.plane();
		const from = this.cursor ?? { x: width / 2, z: depth / 2 };
		this.cursor = { x: Math.min(width, Math.max(0, from.x + dx)), z: Math.min(depth, Math.max(0, from.z + dz)) };
		const point = { x: this.cursor.x, y, z: this.cursor.z };
		this.show(point);
		// Smoke follows the cursor.
		if (this.cursorEmitting && this.host.read(point)?.inAir) this.host.emit(point);
		return point;
	}

	private stopCursorSmoke() {
		this.cursorEmitting = false;
		this.host.emit(null);
	}

	private show(point: Point3 | null) {
		this.host.hover(point, point ? this.host.read(point) : null);
	}

	private letGo() {
		const held = this.held;
		this.held = null;
		if (held) this.host.dragGrab?.(held.grab, { x: 0, y: 0 }, 'end');
	}

	/** Forgets everything in progress: the mode changed, the home changed, or the Stage is going away. */
	reset() {
		this.letGo();
		this.refused = null;
		if (this.press?.emitting) this.host.emit(null);
		this.press = null;
		if (this.cursorEmitting) this.stopCursorSmoke();
		this.cursor = null;
		this.show(null);
	}
}
