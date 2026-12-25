import { Vector3, type Camera } from 'three';

/**
 * Which color a label's dot takes: the value of its `data-tone`, which each Experiment's stylesheet maps
 * to a `--tone` color. A tone with no rule, such as the default `'plain'`, gets a neutral dot.
 */
export type LabelTone = string;

export interface LabelOptions {
	name: string;
	value?: string;
	tone?: LabelTone;
	/** Which side of its point the label sits on. */
	side?: 'above' | 'below' | 'right' | 'left';
	/**
	 * Labels of one group never cover one another (a Home's Room names). Each is placed in the order it was added: on its own side if it
	 * is clear of those already placed, else on the first other side that is, else it is hidden until there is room. Then the group gives
	 * way to the labels without a group and to the groups added before it: a label that one of those covers moves to a side clear of
	 * everything, the places of the group's hidden labels included, or is hidden when there is none. One that is barely touched moves too, but stays when no side is clear, so making room
	 * never hides a label of the group that nothing covers. No group: placed where it is asked, whatever is there.
	 */
	group?: string;
}

type Side = NonNullable<LabelOptions['side']>;

/** A label's box on its Stage, px. */
export interface LabelBox {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** The sides a label of a group tries after its own, in this order. */
const OTHER_SIDES: Side[] = ['above', 'below', 'right', 'left'];
/** Labels of a group keep at least this far apart, px. */
const GROUP_GAP = 2;
/** An overlap this small is a rounding and covers nothing, px. */
const ROUNDING = 1;

const covers = (a: LabelBox, b: LabelBox, gap = 0) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

/** One HTML label, kept over a point in the scene by its LabelLayer. */
export class Label {
	readonly position = new Vector3();
	readonly el: HTMLElement;
	private readonly nameEl: HTMLElement;
	private readonly valueEl: HTMLElement | null;
	private name: string;
	private value: string | undefined;
	private width = 0;
	/** The widest the label has been, so that a reading that gains and loses a digit does not keep pushing its neighbors to and fro. */
	private widest = 0;
	private height = 0;
	/** The size it is drawn at, of which `width` and `height` are the whole pixels. */
	private exact = { width: 0, height: 0 };
	private measured = false;
	private shown = true;
	/** Scenes switch a label off with this; the layer hides it until it is switched back on. */
	enabled = true;
	readonly group: string | undefined;

	constructor(
		private readonly side: Side,
		options: LabelOptions
	) {
		this.group = options.group;
		this.el = document.createElement('div');
		this.el.className = 'stage-label';
		this.el.dataset.tone = options.tone ?? 'plain';
		this.nameEl = document.createElement('span');
		this.nameEl.className = 'stage-label-name';
		this.nameEl.textContent = this.name = options.name;
		this.el.append(this.nameEl);
		if (options.value !== undefined) {
			this.valueEl = document.createElement('span');
			this.valueEl.className = 'stage-label-value';
			this.valueEl.textContent = this.value = options.value;
			this.el.append(this.valueEl);
		} else this.valueEl = null;
	}

	/** Only touches the DOM when the text actually changed. */
	set(name: string, value?: string) {
		if (name !== this.name) {
			this.nameEl.textContent = this.name = name;
			this.measured = false;
		}
		if (this.valueEl && value !== undefined && value !== this.value) {
			this.valueEl.textContent = this.value = value;
			this.measured = false;
		}
	}

	setTone(tone: LabelTone) {
		if (this.el.dataset.tone !== tone) this.el.dataset.tone = tone;
	}

	setValue(value: string) {
		this.set(this.name, value);
	}

	hide() {
		if (this.shown) {
			this.el.hidden = true;
			this.shown = false;
		}
	}

	private reveal() {
		if (!this.shown) {
			this.el.hidden = false;
			this.shown = true;
			this.measured = false;
		}
	}

	/** Measures the label once (again after its text changes or it comes back), shown or not. */
	private measure() {
		if (this.measured) return;
		const hidden = this.el.hidden;
		this.el.hidden = false;
		this.width = this.el.offsetWidth;
		this.widest = Math.max(this.widest, this.width);
		const { width, height } = this.el.getBoundingClientRect();
		this.exact = { width, height };
		this.height = this.el.offsetHeight;
		this.el.hidden = hidden;
		this.measured = true;
	}

	/** The box a label `wide` px wide takes on `side` of pixel (x, y) inside a Stage of `width` × `height`, never past its edges. */
	private boxAt(x: number, y: number, width: number, height: number, side: Side, wide = this.width): LabelBox {
		const gap = 10;
		const pad = 6;
		let left = x - wide / 2;
		let top = y - this.height - gap;
		if (side === 'below') top = y + gap;
		else if (side === 'right') {
			left = x + gap;
			top = y - this.height / 2;
		} else if (side === 'left') {
			left = x - wide - gap;
			top = y - this.height / 2;
		}
		left = Math.min(Math.max(left, pad), Math.max(pad, width - wide - pad));
		top = Math.min(Math.max(top, pad), Math.max(pad, height - this.height - pad));
		return { left, top, right: left + wide, bottom: top + this.height };
	}

	/** What the label covers when it stands on `box`, as the browser draws it: at a tenth of a pixel (`show`), and in its exact size. */
	drawnOn(box: LabelBox): LabelBox {
		const left = Number(box.left.toFixed(1));
		const top = Number(box.top.toFixed(1));
		return { left, top, right: left + this.exact.width, bottom: top + this.exact.height };
	}

	/** Shows the label on `box`, or hides it when there is none. */
	show(box: LabelBox | null) {
		if (!box) return this.hide();
		this.reveal();
		this.measure();
		this.el.style.transform = `translate(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px)`;
	}

	/** Places the label at pixel (x, y) inside a Stage of `width` × `height`, never past its edges. Returns the box it took, and the one it takes at its widest. */
	place(x: number, y: number, width: number, height: number) {
		this.reveal();
		this.measure();
		const box = this.boxAt(x, y, width, height, this.side);
		this.show(box);
		return { box, widest: this.boxAt(x, y, width, height, this.side, this.widest) };
	}

	/**
	 * The box the label would take at pixel (x, y) clear of `taken`: on its own side, or on the first other side that is clear, or null
	 * when no side is. Moves nothing.
	 */
	findClear(x: number, y: number, width: number, height: number, taken: readonly LabelBox[]): LabelBox | null {
		this.measure();
		for (const side of [this.side, ...OTHER_SIDES.filter((other) => other !== this.side)]) {
			const box = this.boxAt(x, y, width, height, side);
			if (!taken.some((other) => covers(box, other, GROUP_GAP))) return box;
		}
		return null;
	}
}

const scratch = new Vector3();

/** Owns the labels drawn over one Stage. */
export class LabelLayer {
	private readonly labels = new Set<Label>();

	constructor(private readonly host: HTMLElement) {}

	add(options: LabelOptions) {
		const label = new Label(options.side ?? 'above', options);
		this.labels.add(label);
		this.host.append(label.el);
		return label;
	}

	/** Takes one label off the Stage for good. */
	remove(label: Label) {
		if (this.labels.delete(label)) label.el.remove();
	}

	/**
	 * Moves every label to where its point currently projects, the labels of a group clear of one another and of what the group gives way
	 * to (`LabelOptions.group`). Call after rendering.
	 */
	update(camera: Camera, width: number, height: number) {
		/** What the labels that stand cover, and the room given to them: a label without a group gets as much as it takes at its widest. */
		const placed: LabelBox[] = [];
		let room: LabelBox[] = [];
		const groups = new Map<string, { label: Label; x: number; y: number }[]>();
		for (const label of this.labels) {
			if (!label.enabled) {
				label.hide();
				continue;
			}
			scratch.copy(label.position).project(camera);
			const inView = scratch.z > -1 && scratch.z < 1 && Math.abs(scratch.x) < 1.2 && Math.abs(scratch.y) < 1.2;
			const x = (scratch.x * 0.5 + 0.5) * width;
			const y = (-scratch.y * 0.5 + 0.5) * height;
			if (!inView) label.hide();
			else if (label.group === undefined) {
				const { box, widest } = label.place(x, y, width, height);
				placed.push(label.drawnOn(box));
				room.push(widest);
			} else {
				const members = groups.get(label.group);
				if (members) members.push({ label, x, y });
				else groups.set(label.group, [{ label, x, y }]);
			}
		}
		for (const members of groups.values()) {
			// The group on its own first. Then a label that what came before it touches looks for a side clear of all the others' boxes, and
			// goes back to its own when there is none and nothing covers it. Sides are chosen by `room` alone,
			// so a reading changes them only when it makes its label wider than it has been.
			const before = room;
			const alone: LabelBox[] = [];
			const own = members.map(({ label, x, y }) => {
				const box = label.findClear(x, y, width, height, alone);
				if (box) alone.push(box);
				return box;
			});
			room = [...before, ...alone];
			members.forEach(({ label, x, y }, i) => {
				const mine = own[i];
				let box = mine;
				if (!mine || before.some((other) => covers(mine, other))) {
					const others = room.filter((other) => other !== mine);
					const clear = label.findClear(x, y, width, height, others);
					if (clear) room = [...others, clear];
					box = clear ?? (mine && !placed.some((other) => covers(label.drawnOn(mine), other, -ROUNDING)) ? mine : null);
				}
				if (box) placed.push(label.drawnOn(box));
				label.show(box);
			});
		}
	}

	dispose() {
		for (const label of this.labels) label.el.remove();
		this.labels.clear();
	}
}
