/**
 * Whether a mouse button is down anywhere in the page, counted from the moment the page starts tracking (the airflow page does so on
 * mount, and stops on unmount). The Stage is built, and adds its own listeners, only once the engine and its models have loaded, so a
 * press on the loading screen before then never reaches them. When the screen then goes from under the still mouse, the world gets
 * only `pointerover`, and Chrome reports its `buttons` as 0 while a right button pressed on the screen is still down (a held left
 * button reads 1, and cancelling `contextmenu` changes nothing) (#123).
 */
let down = false;

const press = (event: PointerEvent) => {
	if (event.pointerType === 'mouse') down = true;
};
const lift = (event: PointerEvent) => {
	if (event.pointerType === 'mouse') down = false;
};
// A button let go outside the page sends no `pointerup` here.
const reset = () => (down = false);

/** Starts counting presses; the function returned stops. */
export function trackMouseButtons(): () => void {
	addEventListener('pointerdown', press, true);
	addEventListener('pointerup', lift, true);
	addEventListener('pointercancel', lift, true);
	addEventListener('blur', reset);
	return () => {
		removeEventListener('pointerdown', press, true);
		removeEventListener('pointerup', lift, true);
		removeEventListener('pointercancel', lift, true);
		removeEventListener('blur', reset);
		down = false;
	};
}

export const mouseButtonDown = () => down;
