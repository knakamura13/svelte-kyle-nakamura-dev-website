import { getContext, setContext } from 'svelte';
import { Experience, setExperience, type EngineLoader } from '../engine/experience.svelte';
import { tiltLimits } from './devices/model';
import { newDevice } from './devices/placement';
import { deviceAt, placeAt } from './devices/surfaces';
import type { DeviceModel } from './devices/types';
import type { HomePlan, PlanId } from './homes/types';
import { describeBearing } from './directionWords';
import { emptyReadout, type AirflowReadout } from './readouts';
import type { Scenario } from './scenarios';
import type { ViewFrame } from './scene/camera/sims';
import type { DragPreview } from './scene/selection';
import { DEFAULT_CLOCK, DEFAULT_VIEW, LIMITS, MAX_DEVICES, MAX_PINS, blankSetup, type Clock, type Conditions, type DeviceState, type OverlayId, type Pin, type Setup, type Target, type Tool, type UnitSystem, type View } from './state';
import { towardMiddle } from './ui/hud/catalog';
import { OVERLAYS, overlayOfLayer, toolInfo } from './ui/hud/tools';

const key = Symbol('airflow');

/** Everything the page is built from that is data: the plans, the device models, the scenarios, and how to turn a setup into a link. */
export interface AirflowOptions {
	load: EngineLoader;
	plans: readonly HomePlan[];
	models: readonly DeviceModel[];
	scenarios: readonly Scenario[];
	/** The setup to start from, decoded from the address by the page, or null. */
	initial: Setup | null;
	/** The scenario to start from when the address carries no setup. */
	defaultScenario: string;
	/** The share link for a setup, as a full URL. */
	link: (setup: Setup) => string;
}

/** The scene's side of a few things only it can do, filled in once the scene exists. */
export interface StageBridge {
	/** Where a screen point lands on the floor or on furniture of the Home, or null if it misses or a standing wall is in the way: for a device the HUD carries. */
	pick?: (clientX: number, clientY: number) => { x: number; y: number; z: number } | null;
	/** Where a thing's context menu hangs on the page, CSS pixels from the viewport's corner, or null when it is gone or behind the camera. */
	anchor?: (target: Target) => { x: number; y: number } | null;
	/** The other way, written by the HUD: on a phone, the part of the screen its bars and sheets leave for the camera to frame the Home in. */
	frame?: ViewFrame | null;
}

const sameTarget = (a: Target | null, b: Target | null) => a === b || (!!a && !!b && a.kind === b.kind && a.id === b.id);
const wrapDegrees = (degrees: number) => ((Math.round(degrees) % 360) + 360) % 360;

const clone = <T>(value: T): T => structuredClone($state.snapshot(value)) as T;

/**
 * Everything the airflow page reads and changes. The HUD's controls call the methods here; the scene reads `setup`,
 * `view`, `clock` and the rest each frame and writes `readout`. Nothing here touches three.js or the solver.
 */
export class AirflowExperience extends Experience {
	readonly plans: readonly HomePlan[];
	readonly models: readonly DeviceModel[];
	readonly scenarios: readonly Scenario[];
	private readonly options: AirflowOptions;

	setup: Setup = $state(blankSetup('two-bedroom'));
	view: View = $state({ ...DEFAULT_VIEW, units: 'metric' });
	clock: Clock = $state({ ...DEFAULT_CLOCK });
	probes: Pin[] = $state([]);
	/** The device whose handles and inspector are showing, by id. */
	selected: string | null = $state(null);
	/** The id of the scenario that was last applied, or null for a setup the visitor made or a shared link. */
	scenario: string | null = $state(null);
	emission = $state({ strength: 0.5, active: false });
	/** Bumps to start the simulation over with the same setup (clears smoke, flow and probes' history). */
	restarts = $state(0);
	/** Particulates in the indoor air when a run starts, ppm. */
	startingSmoke = $state(0);
	copied = $state(false);
	/** Restart or Reset has just been pressed: the button says so for a moment, as Copy link does, because the air may be paused and show nothing. */
	acknowledged: 'restart' | 'reset' | null = $state(null);
	/** Whether the Advanced panel shows the share link to be copied by hand, because the browser would not copy it. The link shown is always the setup's current one. */
	linkShown = $state(false);
	readout: AirflowReadout = $state(emptyReadout());
	bridge: StageBridge = {};
	/**
	 * A device being carried (dragged from the tray or the HUD's catalog, or picked up from its menu to move), and where it would land:
	 * the Stage draws a ghost there, facing `yaw`, and a drop takes the spot or says why not. Null when nothing is carried.
	 */
	drag: DragPreview | null = $state(null);

	// ---- the HUD ----

	/** The tool in the HUD's rail: what a click on the world does. Each tool also sets `view.mode`, which a finger and the keys follow. */
	tool: Tool = $state('select');
	/** The thing chosen in the world or in the Inspector, and whether its context menu is open. */
	selection: Target | null = $state(null);
	menu = $state(false);
	/** What is under the pointer, for its outline and the hover label. */
	hovered: Target | null = $state(null);
	/** The ring of the chosen device's rotate gizmo under the pointer, for the cursor and its tooltip (`HoverLabel`). */
	handle: 'turn' | 'tilt' | null = $state(null);
	/**
	 * A device the HUD is carrying: a model from the catalog, or a placed device being moved (`moving`). `yaw` is the bearing the visitor
	 * turned it to with R, or null while it faces the middle of the home. `drag` says where it would land; a click puts it there.
	 */
	carry: { model: string; moving?: string; yaw: number | null } | null = $state(null);
	private readonly modelMap: ReadonlyMap<string, DeviceModel>;
	private starting: Setup;
	/** The scenario `starting` is, or null when it is a home the visitor picked or a link's setup. */
	private startingScenario: string | null = null;
	private copiedTimer: ReturnType<typeof setTimeout> | undefined;
	private acknowledgedTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(options: AirflowOptions) {
		super(options.load);
		this.options = options;
		this.plans = options.plans;
		this.models = options.models;
		this.modelMap = new Map(options.models.map((m) => [m.id, m]));
		this.scenarios = options.scenarios;
		const first = options.initial ?? options.scenarios.find((s) => s.id === options.defaultScenario)?.setup ?? blankSetup('two-bedroom');
		this.setup = clone(first);
		this.starting = clone(first);
		if (!options.initial) this.adoptScenario(options.defaultScenario, false);
	}

	get plan() {
		return this.plans.find((p) => p.id === this.setup.plan) ?? this.plans[0];
	}

	modelOf(device: DeviceState) {
		return this.models.find((m) => m.id === device.model);
	}

	/** Browser only. Starts paused for a visitor who prefers reduced motion, and in the units their locale uses. */
	override start(units?: UnitSystem) {
		const stop = super.start();
		if (units) this.view.units = units;
		if (this.reducedMotion) this.clock.paused = true;
		return stop;
	}

	// ---- the home ----

	/** A new home, closed up and empty, in the weather the visitor had. Reset returns to it, not to whatever the visit began with. */
	selectPlan(id: PlanId) {
		if (id === this.setup.plan) return;
		this.setup = { ...blankSetup(id), conditions: { ...this.setup.conditions }, furniture: this.setup.furniture };
		this.starting = clone(this.setup);
		this.startingScenario = null;
		this.startingSmoke = 0;
		this.scenario = null;
		const plan = this.plans.find((p) => p.id === id);
		this.afterChange(plan ? `${plan.name}. ${plan.blurb}` : '', true);
	}

	/** Shows or hides the furniture, and builds the air again, because the obstacles the solver sees change. A setup of the visitor's own is no longer a Scenario. */
	setFurniture(on: boolean) {
		if (on === this.setup.furniture) return;
		this.setup.furniture = on;
		this.scenario = null;
		this.afterChange(on ? 'Furniture on. The air starts over.' : 'Furniture off. The air starts over.');
	}

	setOpening(id: string, amount: number) {
		this.setup.openings[id] = Math.max(0, Math.min(1, amount));
		this.scenario = null;
		this.wake();
	}

	openingAmount(id: string) {
		return this.setup.openings[id] ?? this.plan.openings.find((o) => o.id === id)?.open ?? 0;
	}

	setCondition<K extends keyof Conditions>(name: K, value: Conditions[K]) {
		const limits = (LIMITS as Record<string, { min: number; max: number } | undefined>)[name];
		this.setup.conditions[name] = (limits ? Math.max(limits.min, Math.min(limits.max, value as number)) : value) as Conditions[K];
		this.scenario = null;
		// A new starting indoor temperature resets the indoor air; everything else changes the weather while it runs.
		if (name === 'indoorTemp') this.restarts++;
		this.wake();
	}

	// ---- devices ----

	/** Adds a device by model id. Returns a reason in words if it could not be added. */
	addDevice(modelId: string): string | null {
		const model = this.models.find((m) => m.id === modelId);
		if (!model) return 'That device is not in the catalog.';
		const made = newDevice(this.plan, model, this.setup.devices);
		if ('reason' in made) {
			this.announce(made.reason);
			return made.reason;
		}
		this.setup.devices.push(made.device);
		this.choose(made.device.id);
		this.selection = { kind: 'device', id: made.device.id };
		this.menu = false;
		this.scenario = null;
		this.announce(`${model.name} added.`);
		this.wake();
		return null;
	}

	removeDevice(id: string) {
		const index = this.setup.devices.findIndex((d) => d.id === id);
		if (index < 0) return;
		const [removed] = this.setup.devices.splice(index, 1);
		if (this.selected === id) this.choose(null);
		this.forget({ kind: 'device', id });
		this.scenario = null;
		this.announce(`${this.modelOf(removed)?.name ?? 'Device'} removed.`);
		this.wake();
	}

	updateDevice(id: string, patch: Partial<Omit<DeviceState, 'id' | 'model'>>) {
		const device = this.setup.devices.find((d) => d.id === id);
		if (!device) return;
		Object.assign(device, patch);
		this.scenario = null;
		this.wake();
	}

	/** Chooses a device (its handles show), or none. The HUD's selection follows: a device chosen on the Stage is the HUD's choice too. */
	selectDevice(id: string | null) {
		this.choose(id);
		if (id) {
			if (!sameTarget(this.selection, { kind: 'device', id })) this.menu = false;
			this.selection = { kind: 'device', id };
		} else if (this.selection?.kind === 'device') this.forget(this.selection);
		this.wake();
	}

	private nameOf(device: DeviceState) {
		return this.modelOf(device)?.name ?? 'Device';
	}

	/**
	 * Adds a device where the visitor put it, as a drop from the tray does, facing `yaw` when the visitor turned it while carrying it (a
	 * window fan always faces into the home from its window). Returns the reason in words when it cannot go there, which it also announces.
	 */
	addDeviceAt(modelId: string, x: number, z: number, yaw?: number): string | null {
		const model = this.modelMap.get(modelId);
		if (!model) return 'That device is not in the catalog.';
		const refuse = (reason: string) => {
			this.announce(reason);
			return reason;
		};
		if (this.setup.devices.length >= MAX_DEVICES) return refuse(`A home holds at most ${MAX_DEVICES} fans and purifiers. Remove one to add another.`);
		const placed = placeAt(this.plan, model, x, z, this.setup.devices, this.modelMap);
		if (!placed.ok) return refuse(placed.reason);
		const made = deviceAt(this.plan, model, placed.placement, this.setup.devices);
		if ('reason' in made) return refuse(made.reason);
		if (yaw !== undefined && placed.placement.yaw === undefined) made.device.yaw = wrapDegrees(yaw);
		this.setup.devices.push(made.device);
		this.choose(made.device.id);
		this.selection = { kind: 'device', id: made.device.id };
		this.menu = false;
		this.scenario = null;
		this.announce(`${model.name} added${placed.placement.surface === 'sill' ? ' in a window' : placed.placement.surface === 'furniture' ? ' on a table' : ''}.`);
		this.wake();
		return null;
	}

	/**
	 * Where a device being carried would land, for the ghost on the Stage, facing `yaw` (or, unturned, the middle of the home, as a dropped
	 * device does). `moving` is the id of a placed device being moved, so it does not collide with itself. `null` ends the carry.
	 */
	previewDrag(modelId: string | null, x = 0, z = 0, yaw?: number, moving?: string) {
		const model = modelId ? this.modelMap.get(modelId) : undefined;
		if (!model) {
			this.drag = null;
			this.wake();
			return;
		}
		const full = !moving && this.setup.devices.length >= MAX_DEVICES;
		const placed = placeAt(this.plan, model, x, z, this.setup.devices, this.modelMap, moving);
		const facing = (px: number, pz: number) => wrapDegrees(yaw ?? towardMiddle(this.plan, px, pz));
		if (full) this.drag = { model: model.id, x, y: 0, z, ok: false, reason: `A home holds at most ${MAX_DEVICES} fans and purifiers. Remove one to add another.`, yaw: facing(x, z), moving };
		else if (placed.ok) {
			const { placement } = placed;
			this.drag = { model: model.id, x: placement.x, y: placement.y, z: placement.z, ok: true, reason: null, yaw: placement.yaw ?? facing(placement.x, placement.z), moving };
		} else this.drag = { model: model.id, x, y: 0, z, ok: false, reason: placed.reason, yaw: facing(x, z), moving };
		this.wake();
	}

	/**
	 * Moves a placed device to where the visitor dragged it, or says why it cannot go there (a window fan goes to another window), and
	 * turns it to `yaw` when the visitor turned it while carrying it. Returns the reason, or null.
	 */
	moveDevice(id: string, x: number, z: number, yaw?: number): string | null {
		const device = this.setup.devices.find((d) => d.id === id);
		const model = device ? this.modelMap.get(device.model) : undefined;
		if (!device || !model) return null;
		const placed = placeAt(this.plan, model, x, z, this.setup.devices, this.modelMap, id);
		if (!placed.ok) {
			this.announce(placed.reason);
			return placed.reason;
		}
		const { placement } = placed;
		const patch: Partial<Omit<DeviceState, 'id' | 'model'>> = { x: placement.x, z: placement.z, y: placement.y };
		if (placement.opening) Object.assign(patch, { opening: placement.opening, yaw: placement.yaw ?? device.yaw });
		else if (device.opening) Object.assign(patch, { opening: undefined, intake: undefined });
		if (yaw !== undefined && !placement.opening) patch.yaw = wrapDegrees(yaw);
		Object.assign(device, patch);
		this.scenario = null;
		this.announce(`Moved the ${model.name}.`);
		this.wake();
		return null;
	}

	/** A step of a key or a button: moves a device by `dx` east and `dz` south, metres. */
	nudgeDevice(id: string, dx: number, dz: number): string | null {
		const device = this.setup.devices.find((d) => d.id === id);
		return device ? this.moveDevice(id, device.x + dx, device.z + dz) : null;
	}

	/**
	 * Turns a device to face `yaw` degrees clockwise from north, and says which way that is once the visitor stops. `say` is false for a
	 * slider, which says its own value as it moves: said again, it was heard twice.
	 */
	turnDevice(id: string, yaw: number, say = true) {
		const device = this.setup.devices.find((d) => d.id === id);
		if (!device) return;
		const wrapped = ((Math.round(yaw) % 360) + 360) % 360;
		device.yaw = wrapped;
		this.scenario = null;
		if (say) this.announce(`${this.nameOf(device)} faces ${describeBearing(wrapped).spoken}.`);
		this.wake();
	}

	/** Aims a device up (positive) or down, degrees, within its model's limits (`tiltLimits`), and says so once the visitor stops (not for a slider: see `turnDevice`). */
	aimDevice(id: string, tilt: number, say = true) {
		const device = this.setup.devices.find((d) => d.id === id);
		if (!device) return;
		const { min, max } = tiltLimits(this.modelOf(device));
		device.tilt = Math.max(min, Math.min(max, Math.round(tilt)));
		this.scenario = null;
		if (say) this.announce(`${this.nameOf(device)} aimed ${device.tilt === 0 ? 'level' : `${Math.abs(device.tilt)} degrees ${device.tilt > 0 ? 'up' : 'down'}`}.`);
		this.wake();
	}

	// ---- probes and smoke ----

	/** Pins a Probe at a point of the Slice. Returns its id, or null when the Home already has the most it allows. */
	pin(point: { x: number; y: number; z: number }): string | null {
		if (this.probes.length >= MAX_PINS) {
			this.announce(`A home holds at most ${MAX_PINS} probes. Remove one to add another.`);
			return null;
		}
		const used = new Set(this.probes.map((p) => p.id));
		let n = 1;
		while (used.has(`p${n}`)) n++;
		this.probes.push({ id: `p${n}`, ...point });
		this.announce(`Probe ${n} pinned.`);
		this.wake();
		return `p${n}`;
	}

	/** Takes a Probe away. `quiet` is for one that was never meant to be there, so no "pinned" announcement is left waiting and nothing says "removed". */
	unpin(id: string, quiet = false) {
		if (!this.probes.some((p) => p.id === id)) return;
		this.probes = this.probes.filter((p) => p.id !== id);
		this.forget({ kind: 'probe', id });
		this.announce(quiet ? '' : `Probe ${id.slice(1)} removed.`);
		this.wake();
	}

	setEmitting(on: boolean) {
		this.emission.active = on;
		this.wake();
	}

	// ---- view and clock ----

	setView(patch: Partial<View>) {
		Object.assign(this.view, patch);
		this.wake();
	}

	/** Stops or starts the clock. Nothing is announced here: the status line, a polite live region, says "Paused on …" or "Running on …" as the simulation stops or goes on, and an announcement as well was heard twice. */
	togglePause() {
		this.clock.paused = !this.clock.paused;
		this.wake();
	}

	setSpeed(speed: Clock['speed']) {
		this.clock.speed = speed;
		this.announce(speed === 1 ? 'Real time.' : `${speed} times real time.`);
		this.wake();
	}

	// ---- the HUD: tools, the chosen thing, overlays ----

	/** Picks a tool in the rail. A new tool puts back whatever was carried and closes the context menu, and says what the tool does, once. */
	setTool(tool: Tool) {
		if (tool === this.tool) return;
		const info = toolInfo(tool);
		this.tool = tool;
		this.view.mode = info.mode;
		this.menu = false;
		this.carry = null;
		this.drag = null;
		this.announce(info.announce);
		this.wake();
	}

	// ---- carrying a device in from the catalog, or moving one ----

	/** Picks up a device to carry: a model from the catalog, or the placed device `moving`. Nothing is added or moved until it is put down. */
	startCarry(modelId: string, moving?: string) {
		const model = this.modelMap.get(modelId);
		if (!model) return;
		this.carry = { model: model.id, moving, yaw: null };
		this.drag = null;
		this.menu = false;
		this.hovered = null;
		this.announce(`${moving ? 'Moving' : 'Carrying'} the ${model.name}. Click a spot in a room to put it down. The wheel or R turns it, and Escape puts it back.`);
		this.wake();
	}

	/** The carried device follows the pointer to the floor or furniture point (x, z). */
	carryTo(x: number, z: number) {
		if (!this.carry) return;
		const { model, yaw, moving } = this.carry;
		this.previewDrag(model, x, z, yaw ?? undefined, moving);
	}

	/** The pointer left the home (the sky, or a panel of the HUD): the ghost goes, and the device is still carried. */
	carryAway() {
		if (!this.carry || !this.drag) return;
		this.drag = null;
		this.wake();
	}

	/** Turns the carried device to face `yaw`, where it would land (`turnCarried` in ui/hud/carry.ts gives the step R takes). */
	turnCarry(yaw: number) {
		const carry = this.carry;
		if (!carry) return;
		carry.yaw = wrapDegrees(yaw);
		const drag = this.drag;
		if (drag) this.previewDrag(carry.model, drag.x, drag.z, carry.yaw, carry.moving);
		const model = this.modelMap.get(carry.model);
		this.announce(`${model?.name ?? 'It'} faces ${describeBearing(carry.yaw).spoken}.`);
		this.wake();
	}

	/** Puts the carried device down where the ghost is. Returns the reason in words when it cannot go there (it is still carried then), or null. */
	placeCarry(): string | null {
		const carry = this.carry;
		const drag = this.drag;
		if (!carry) return null;
		if (!drag) {
			const reason = 'Bring it over a room first.';
			this.announce(reason);
			return reason;
		}
		if (!drag.ok) {
			const reason = drag.reason ?? 'It cannot go there.';
			this.announce(reason);
			return reason;
		}
		const yaw = carry.yaw ?? undefined;
		const refused = carry.moving ? this.moveDevice(carry.moving, drag.x, drag.z, yaw) : this.addDeviceAt(carry.model, drag.x, drag.z, yaw);
		if (refused) return refused;
		if (carry.moving) this.select({ kind: 'device', id: carry.moving });
		this.carry = null;
		this.drag = null;
		this.wake();
		return null;
	}

	/** Puts the carried device back: nothing is added, and a device being moved stays where it was. */
	cancelCarry() {
		if (!this.carry) return;
		const moving = this.carry.moving;
		this.carry = null;
		this.drag = null;
		this.announce(moving ? 'Left where it was.' : 'Put back.');
		this.wake();
	}

	/** Chooses a thing in the Home, or nothing; `menu` opens its context menu. A device chosen here shows its handles on the Stage too. */
	select(target: Target | null, menu = false) {
		this.selection = target;
		this.menu = !!target && menu;
		this.choose(target?.kind === 'device' ? target.id : null);
		this.wake();
	}

	/**
	 * Every change of the chosen device goes through here. Another device has other rings, or none, so the ring under the pointer is
	 * forgotten until the pointer moves again; the same device keeps its rings.
	 */
	private choose(id: string | null) {
		if (id !== this.selected) this.handle = null;
		this.selected = id;
	}

	/** The gizmo's ring under the pointer now, or null. */
	hoverHandle(part: 'turn' | 'tilt' | null) {
		if (part === this.handle) return;
		this.handle = part;
		this.wake();
	}

	/** What is under the pointer now, for the outline and the hover label. */
	hover(target: Target | null) {
		if (sameTarget(target, this.hovered)) return;
		this.hovered = target;
		this.wake();
	}

	/** Closes the context menu and keeps the choice, so the Inspector still shows it. */
	closeMenu() {
		if (!this.menu) return;
		this.menu = false;
		this.wake();
	}

	/** Forgets a thing that is gone: the chosen thing, the open menu and the hover, if they were it. */
	private forget(target: Target) {
		if (sameTarget(this.selection, target)) {
			this.selection = null;
			this.menu = false;
		}
		if (sameTarget(this.hovered, target)) this.hovered = null;
	}

	/** Forgets every choice, for a new home or setup in which the old ids may name nothing. */
	private clearChoice() {
		this.selection = null;
		this.menu = false;
		this.hovered = null;
		this.carry = null;
		this.drag = null;
	}

	/** Colours the air by a field (the streaks, and a faint haze through the rooms), or Off. The view's Layer follows, for the words that name its scale. */
	setOverlay(overlay: OverlayId) {
		const info = OVERLAYS.find((o) => o.id === overlay) ?? OVERLAYS[0];
		this.view.overlay = info.id;
		if (info.layer) this.view.layer = info.layer;
		this.announce(info.id === 'off' ? 'Overlay off.' : `Overlay: ${info.label}.`);
		this.wake();
	}

	// ---- whole-setup actions ----

	/** Starts the simulation over with the same setup: the air is still and the smoke is gone, and the probes stay where they are, reading the new air. */
	restart() {
		this.acknowledge('restart');
		this.restarts++;
		this.announce('Restarted. The air is still and the smoke is gone.');
		this.wake();
	}

	/** Back to how this home, scenario or link began: its setup as it was first loaded, with the air still. */
	reset() {
		this.acknowledge('reset');
		this.setup = clone(this.starting);
		this.scenario = this.startingScenario;
		this.probes = [];
		this.choose(null);
		this.clearChoice();
		this.restarts++;
		this.announce('Back to the start.');
		this.wake();
	}

	private acknowledge(what: 'restart' | 'reset') {
		this.acknowledged = what;
		clearTimeout(this.acknowledgedTimer);
		this.acknowledgedTimer = setTimeout(() => (this.acknowledged = null), 2200);
	}

	private adoptScenario(id: string, announce: boolean) {
		const scenario = this.scenarios.find((s) => s.id === id);
		if (!scenario) return;
		this.setup = clone(scenario.setup);
		this.starting = clone(scenario.setup);
		Object.assign(this.view, scenario.view ?? {});
		// The HUD's overlay shows the Layer the scenario asks for, unless the visitor turned the overlays off. One that starts with smoke shows
		// its Layer either way: smoke spread through a room is too thin to see, as a room's PM2.5 is, so without the overlay there is nothing to watch.
		if (scenario.view?.layer && (this.view.overlay !== 'off' || scenario.smoke)) this.view.overlay = overlayOfLayer(scenario.view.layer);
		Object.assign(this.clock, { ...DEFAULT_CLOCK, ...scenario.clock });
		if (this.reducedMotion) this.clock.paused = true;
		this.startingSmoke = scenario.smoke ?? 0;
		this.startingScenario = id;
		this.probes = [];
		this.choose(null);
		this.clearChoice();
		this.scenario = id;
		this.restarts++;
		if (announce) this.announce(`${scenario.name}. ${scenario.notice}`);
		this.wake();
	}

	applyScenario(id: string) {
		this.adoptScenario(id, true);
	}

	/** Starts from a setup a share link carried: a fresh run of it, with the view and the clock left as the visitor has them. */
	adoptSetup(setup: Setup) {
		this.setup = clone(setup);
		// A link keeps any aim within LIMITS. One its fan's head cannot reach, such as a pedestal fan's from before its limits, stops at the nearest it can.
		for (const device of this.setup.devices) {
			const { min, max } = tiltLimits(this.modelOf(device));
			device.tilt = Math.max(min, Math.min(max, device.tilt));
		}
		this.starting = clone(this.setup);
		this.startingScenario = null;
		this.startingSmoke = 0;
		this.probes = [];
		this.choose(null);
		this.clearChoice();
		this.scenario = null;
		this.restarts++;
		this.wake();
	}

	private afterChange(message: string, restart = false) {
		if (restart) {
			this.probes = [];
			this.choose(null);
			this.clearChoice();
			this.restarts++;
		}
		this.announce(message);
		this.wake();
	}

	/** The share link for the setup as it is now, as a full URL. */
	shareUrl() {
		return this.options.link(clone(this.setup));
	}

	/**
	 * Copies the link to this setup. Resolves to whether the browser let it. When it would not (a page without permission to
	 * write to the clipboard), `linkShown` turns on, for the Advanced panel to show the link to be copied by hand.
	 */
	async copyLink() {
		let ok = false;
		try {
			await navigator.clipboard.writeText(this.shareUrl());
			ok = true;
		} catch {
			ok = false;
		}
		clearTimeout(this.copiedTimer);
		this.linkShown = !ok;
		this.copied = ok;
		if (ok) {
			this.copiedTimer = setTimeout(() => (this.copied = false), 2200);
			this.announce('Link copied.');
		} else this.announce('The browser would not copy the link. It is shown below the buttons, to copy by hand.');
		return ok;
	}
}

export const provideAirflow = (options: AirflowOptions) => {
	const experience = new AirflowExperience(options);
	setExperience(experience);
	return setContext(key, experience);
};
export const useAirflow = () => getContext<AirflowExperience>(key);
