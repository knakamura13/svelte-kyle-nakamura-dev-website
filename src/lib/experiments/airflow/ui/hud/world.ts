/** The 3D world under the HUD, as the HUD's parts need it from the page. Browser only. */

/** Whether a point of the window shows the world (the Stage), not a panel of the HUD over it. */
export function overWorld(x: number, y: number): boolean {
	const element = document.elementFromPoint(x, y);
	return !!element?.closest('.stage-view');
}

/** Puts the keyboard's focus on the 3D view, where the arrow keys move the camera, or the cursor of the Probe and Smoke tools. */
export function focusWorld() {
	document.querySelector<HTMLElement>('.stage-view')?.focus();
}

/**
 * Gives the focus back to the button that opened a dialog. On a phone that button can be in the View sheet, which closes as the dialog
 * opens: then the focus goes to the toolbar's View button, which opens that sheet, and failing that to the world.
 */
export function returnFocus(opener: HTMLElement | null) {
	// The sheet can close before the dialog opens, which leaves the focus on the page's body: that is no button to go back to.
	if (opener?.isConnected && opener !== document.body) opener.focus();
	else (document.querySelector<HTMLElement>('[aria-controls="hud-view-sheet"]') ?? document.querySelector<HTMLElement>('.stage-view'))?.focus();
}
