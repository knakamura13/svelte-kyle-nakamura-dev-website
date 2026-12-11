import type { DragPreview } from '../../scene/selection';
import { TURN_STEP } from './catalog';

/**
 * Carrying a device into the Home, as The Sims' Build mode does: a card dragged out of the catalog, or one clicked and then carried by
 * the pointer until a click puts it down. The wheel or R turns it, Escape or a right click puts it back. The decisions are plain numbers here, so Node
 * tests them; the HUD's window listeners call them with the pointer's position, and the store says where the device would land.
 */

/** A press that moves less than this, px, is a click: on a card it picks the device up, in the world it puts it down. The scene's slop. */
export const CLICK_SLOP = 7;

export const isClick = (from: { x: number; y: number }, to: { x: number; y: number }, slop = CLICK_SLOP) => Math.hypot(to.x - from.x, to.y - from.y) <= slop;

/** Into [0, 360), whole degrees. */
const wrap = (degrees: number) => ((Math.round(degrees) % 360) + 360) % 360;

/**
 * The bearing a carried device faces after one press of R (clockwise) or Shift+R (anticlockwise). `set` is the bearing the visitor
 * already turned it to, or null while it still faces the middle of the home, in which case the turn starts from where the ghost faces
 * now (`shown`), so the first press turns what the visitor sees by one step and does not jump.
 */
export function turnCarried(set: number | null, shown: number | null | undefined, direction: 1 | -1, step = TURN_STEP): number {
	const from = set ?? shown ?? 0;
	return wrap(from + direction * step);
}

/** A fine turn of a carried device, degrees: one wheel notch with Shift held. The Inspector's Faces slider moves in the same steps. */
export const FINE_TURN = 5;
/** How far a wheel scrolls in one notch, px: a mouse sends one event of this or more per notch, a trackpad many smaller ones that add up to it. */
export const WHEEL_NOTCH = 40;

/**
 * How many steps one wheel event turns a carried device, and what is left over toward the next: an event of a notch or more is one step
 * (a mouse wheel's notch, whatever its size), and smaller ones (a trackpad's) add up until they make a notch. Rolling toward the visitor
 * (down) turns it clockwise. With Shift held some browsers send the scroll sideways, so `deltaX` counts then.
 */
export function wheelSteps(rest: number, event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>): { steps: number; rest: number } {
	const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
	const pixels = (event.deltaY || (event.shiftKey ? event.deltaX : 0)) * unit;
	if (!pixels) return { steps: 0, rest };
	if (Math.abs(pixels) >= WHEEL_NOTCH) return { steps: Math.sign(pixels), rest: 0 };
	const sum = (Math.sign(rest) === Math.sign(pixels) ? rest : 0) + pixels;
	return Math.abs(sum) >= WHEEL_NOTCH ? { steps: Math.sign(sum), rest: 0 } : { steps: 0, rest: sum };
}

export type CarryTone = 'ok' | 'refused' | 'away';

export interface CarryHint {
	tone: CarryTone;
	/** The first line: what happens on a click or a release. */
	title: string;
	/** The second line: the reason it cannot go there, or the keys. */
	detail: string;
}

/**
 * What the chip by the pointer says while a device is carried: that a click (or letting go, for a drag) puts it down, why it cannot go
 * where it is, or that it has to come into a room first.
 */
export function carryHint(drag: Pick<DragPreview, 'ok' | 'reason'> | null, held: boolean, moving: boolean): CarryHint {
	if (!drag) return { tone: 'away', title: moving ? 'Move it into a room' : 'Bring it into a room', detail: held ? 'Let go over the home to put it down.' : 'Escape or a right click puts it back.' };
	if (!drag.ok) return { tone: 'refused', title: 'It can’t go here', detail: drag.reason ?? '' };
	return { tone: 'ok', title: held ? 'Let go to put it here' : 'Click to put it here', detail: 'Scroll or R turns it. Esc puts it back.' };
}
