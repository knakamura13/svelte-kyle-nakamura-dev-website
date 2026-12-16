import type { DeviceKind } from '../state';

/**
 * What a model of fan or purifier is, from its published specification. The catalog (catalog.ts) lists real models
 * with their rated flow, so the simulation delivers the flow on the box; everything about how a device pushes on
 * the air is derived in model.ts and solver.ts from these numbers.
 */

/** Cubic feet per minute in m³/s. */
export const CFM = 0.000471947443;

interface ModelBase {
	id: string;
	/** The product name as it appears in the picker. */
	name: string;
	kind: DeviceKind;
	/** Outside dimensions of the body, m: width (across), depth (along the airflow for a fan) and height. */
	body: { width: number; depth: number; height: number };
	/** Where the numbers come from: a URL or document, shown in the Sources. */
	source: string;
	/** The 3D model drawn for it, under `static/airflow/models/devices/` without the extension (`scene/deviceLooks.ts`); a stand-in is drawn without one. */
	look?: string;
}

export interface FanModel extends ModelBase {
	kind: 'box-fan' | 'pedestal-fan' | 'window-fan';
	/** Rated flow in open air at Low, Medium and High, m³/s. */
	flow: { low: number; medium: number; high: number };
	/** Diameter of the blade disk, m. */
	diameter: number;
	/** Pedestal fans: height range of the head above the floor, m; and the widest sweep the oscillation mechanism allows, degrees. */
	heightRange?: [number, number];
	maxSweep?: number;
	/** Pedestal fans: how far in front of the point the head turns about the blades turn, m. The air leaves there (`rotorPosition`). */
	rotorAhead?: number;
	/** Pedestal fans: the lowest and the highest aim, degrees (negative is down). Beyond them the head would meet its pole or its neck (`tiltLimits`). */
	tiltRange?: [number, number];
	/** Window fans: pressure the fan can push against with no flow, Pa. */
	shutoff?: number;
}

/**
 * A side of a purifier's body, in its own frame: the front is where its controls face, which is the way the device's yaw points (local
 * -z), and right is the device's own right (local +x), the viewer's left when facing its front.
 */
export type BodyFace = 'front' | 'back' | 'left' | 'right';

/**
 * An opening in a purifier's body, where the real unit takes air in or lets it out, in the body's own frame: x to its right, y up from
 * its base, z toward its back (the front faces -z), metres, centred on the body's axis (`devices/openings.ts` turns one into points).
 */
export type Opening =
	/**
	 * A band round the side, from `from` to `to` m above the base. On a box, only over the listed faces (all four if none are listed),
	 * each with half of the rounded corners beside it. On a cylinder, over `arc` (degrees clockwise from the front seen from above, the
	 * whole way round if none).
	 */
	| { shape: 'band'; from: number; to: number; faces?: BodyFace[]; arc?: [number, number] }
	/** A rectangle on the flat of one side: its middle `across` m to the right of the side's middle (seen from outside), `width` m wide, from `from` to `to` m above the base. */
	| { shape: 'panel'; face: BodyFace; across: number; width: number; from: number; to: number }
	/** On the top: a ring between `inner` and `outer` m from (x, z), a disc when `inner` is 0. */
	| { shape: 'ring'; x: number; z: number; inner: number; outer: number }
	/** On the top: a rectangle centred on (x, z), `width` m along x and `depth` m along z. */
	| { shape: 'slot'; x: number; z: number; width: number; depth: number };

/**
 * An outlet blows along `direction` (the body's frame, a unit vector), or straight out of the surface it is on when none is given. `open`
 * is the share of its area its grille leaves open (1 if not given): the air leaves through the gaps between the vanes, so it leaves that
 * much faster, and with that much more momentum, than its flow over the whole opening would.
 */
export type Outlet = Opening & { direction?: [number, number, number]; open?: number };

export interface PurifierModel extends ModelBase {
	kind: 'air-purifier';
	size: 'small' | 'medium' | 'large';
	/** Clean air delivery rate for smoke at Sleep, Low, Medium and High, m³/s. */
	cadr: { sleep: number; low: number; medium: number; high: number };
	/** The body's plan: an upright cylinder `body.width` across (as deep as it is wide), or a box whose upright edges are rounded to `corner` m. */
	outline: { shape: 'cylinder' } | { shape: 'box'; corner: number };
	/** Where the real unit takes air in, and where the clean air leaves. The solver draws and blows through exactly these (`devices/solver.ts`). */
	inlets: Opening[];
	outlets: Outlet[];
}

export type DeviceModel = FanModel | PurifierModel;
