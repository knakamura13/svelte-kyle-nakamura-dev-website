/**
 * The camera's controls in words, for the controls panel and the hint (`scene/camera/controls.ts` and `scene/look/stage.ts` are what
 * they describe). Plain data, so Node checks it against the bindings.
 */

export interface ControlRow {
	/** What the visitor does: "Right-drag", "Q / E". */
	input: string;
	/** What the camera does. */
	action: string;
}

export interface ControlGroup {
	title: string;
	rows: readonly ControlRow[];
}

export const MOUSE_CONTROLS: ControlGroup = {
	title: 'Mouse',
	rows: [
		{ input: 'Drag', action: 'Pan, from empty floor' },
		{ input: 'Right-drag', action: 'Turn and tilt' },
		{ input: 'Alt + drag', action: 'Turn and tilt' },
		{ input: 'Middle-drag', action: 'Pan' },
		{ input: 'Scroll', action: 'Zoom' },
		{ input: 'Double-click', action: 'Fly to that spot' },
		{ input: 'Rest at an edge', action: 'Pan that way' }
	]
};

export const KEY_CONTROLS: ControlGroup = {
	title: 'Keys, in the 3D view',
	rows: [
		{ input: 'W A S D', action: 'Pan' },
		{ input: 'Arrow keys', action: 'Pan (with Probe or Smoke, move the cursor)' },
		{ input: 'Q / E', action: 'Turn left, turn right' },
		{ input: '+ / −', action: 'Zoom in, zoom out' },
		{ input: 'Home', action: 'Back to the first view' },
		{ input: 'C', action: 'Walls up, cut away or down' }
	]
};

export const TOUCH_CONTROLS: ControlGroup = {
	title: 'Touch',
	rows: [
		{ input: 'One finger', action: 'Pan' },
		{ input: 'Pinch', action: 'Zoom' },
		{ input: 'Twist two fingers', action: 'Turn' }
	]
};

/** The three the hint names first: how to pan, turn and zoom. */
export const MOUSE_HINT: readonly ControlRow[] = [
	{ input: 'Drag', action: 'pan' },
	{ input: 'Right-drag', action: 'turn' },
	{ input: 'Scroll', action: 'zoom' }
];

export const TOUCH_HINT: readonly ControlRow[] = [
	{ input: 'One finger', action: 'pan' },
	{ input: 'Pinch', action: 'zoom' },
	{ input: 'Twist', action: 'turn' }
];

/** A touch screen with no mouse: it is shown the touch gestures instead. */
export const TOUCH_QUERY = '(hover: none) and (pointer: coarse)';
