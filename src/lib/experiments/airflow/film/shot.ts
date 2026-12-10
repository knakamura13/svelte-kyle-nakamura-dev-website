/**
 * A scripted shot for the offline render mode (`film/`): what to film (a Scenario), how to look at it (a camera path), how long it
 * runs, and how much to spend on each frame. The shot is plain data and the maths that reads it is here too, with no three.js and no
 * DOM, so Node checks every rule and the same shot always means the same frames.
 *
 * The film's clock is the shot's own. Frame `n` is the air at `n · speed / fps` simulated seconds after the lead-in, however long the
 * frames took to draw. The solver takes the same number of equal steps for every frame (`stepPlan`), and every random number comes
 * from the shot's `seed`, so a second render of a shot gives the same pictures.
 */

import type { CameraState } from '../scene/camera/sims';

/** One camera key. Between two keys the camera eases (a smooth start and stop), so a path of two keys is a single slow move. */
export interface CameraKey {
	/** Film seconds from the first frame. */
	at: number;
	/** Where the camera orbits, m: x east, z south, from the footprint's north-west corner. */
	x: number;
	z: number;
	/** The bearing round the focus, degrees: 0 puts the camera south of the focus looking north, positive moves it east. */
	yaw: number;
	/** 0 is eye level and 1 is a bird's-eye view. */
	zoom: number;
	/** Degrees added to the pitch the zoom gives; negative tips the camera back. */
	tilt: number;
}

/** Smoke released at a point of the Home between two film times, with the slider's strength (0 a candle to 1 a cooking burst). */
export interface SmokeBurst {
	from: number;
	to: number;
	/** m: x east, y up, z south. */
	at: { x: number; y: number; z: number };
	strength: number;
}

/** What each frame is drawn with, beyond what the live page's tiers allow. */
export interface FilmLook {
	/** Streaks drawn. The live tiers draw 3,000 to 15,000. */
	streaks: number;
	/** The smoke's march steps along each ray. The live tiers use 56 and 96. */
	smokeSteps: number;
	/** The sun's shadow map, texels a side. The live tiers use 1,024 to 4,096. */
	shadowSize: number;
	/** Ambient occlusion samples. The live tiers use 8 and 16. */
	aoSamples: number;
	/**
	 * How finely each streak is drawn: its narrowest and widest, in pixels of the frame, and its opacity. The live page draws 15,000 at
	 * 1.6 to 4 CSS pixels; a film with tens of times as many draws them finer, or the room is a blue wash.
	 */
	streakPixels: [number, number];
	streakOpacity: number;
}

export interface Shot {
	id: string;
	name: string;
	/** The Scenario to film (`scenarios.ts`), by id. */
	scenario: string;
	/** Film length, s, and frames a second. The film has `round(length · fps)` frames. */
	length: number;
	fps: number;
	/** Simulated seconds that pass for each film second: 1 is real time. */
	speed: number;
	/** Simulated seconds run before the first frame, so the air is blowing the way the Scenario's weather makes it. */
	leadIn: number;
	/** The solver's cell size, m. A divisor of 0.6, so the box is the footprint. */
	cell: number;
	/** The frame, in CSS pixels. The page draws it at `scale` device pixels to the pixel, so the file is `width · scale` wide. */
	width: number;
	height: number;
	scale: number;
	look: FilmLook;
	camera: CameraKey[];
	smoke: SmokeBurst[];
	/** Seeds every random choice the picture makes (where each streak is born). */
	seed: number;
}

/** The solver is stable to about three cells of travel a step (the session's own limit, `MAX_CELLS_PER_STEP`), and never takes a step over 1/20 s. */
const CELLS_PER_STEP = 3;
const MAX_STEP = 1 / 20;

/** How many frames the film has. */
export const frameCount = (shot: Shot) => Math.max(1, Math.round(shot.length * shot.fps));

/** Film seconds at the start of frame `n`. */
export const frameTime = (shot: Shot, n: number) => n / shot.fps;

/** Simulated seconds between two frames. */
export const simPerFrame = (shot: Shot) => shot.speed / shot.fps;

/**
 * How the solver covers one frame: the same number of equal steps for every frame of the film, for the fastest air `maxSpeed` (m/s)
 * the shot is expected to see. The step is as long as keeps the air within three cells of travel, and at most 1/20 s. A shot is
 * checked against its plan while it renders (`director.ts`), which says so if the air ever outruns `maxSpeed`.
 */
export function stepPlan(shot: Shot, maxSpeed: number) {
	const frame = simPerFrame(shot);
	const longest = Math.min(MAX_STEP, (CELLS_PER_STEP * shot.cell) / Math.max(maxSpeed, 0.1));
	const steps = Math.max(1, Math.ceil(frame / longest - 1e-9));
	return { steps, dt: frame / steps, frame };
}

const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The camera at film time `t`. Before the first key it holds the first, after the last it holds the last, and between two it eases from
 * one to the next. Angles are in degrees on the way in and radians on the way out, as `CameraState` has them.
 */
export function cameraAt(shot: Shot, t: number): CameraState {
	const keys = shot.camera;
	if (!keys.length) throw new Error(`Shot ${shot.id} has no camera keys.`);
	let a = keys[0];
	let b = keys[0];
	let u = 0;
	if (t >= keys[keys.length - 1].at) a = b = keys[keys.length - 1];
	else if (t > keys[0].at) {
		const n = keys.findIndex((key) => key.at > t);
		a = keys[n - 1];
		b = keys[n];
		u = ease((t - a.at) / (b.at - a.at));
	}
	return {
		x: lerp(a.x, b.x, u),
		z: lerp(a.z, b.z, u),
		yaw: (lerp(a.yaw, b.yaw, u) * Math.PI) / 180,
		zoom: lerp(a.zoom, b.zoom, u),
		tilt: (lerp(a.tilt, b.tilt, u) * Math.PI) / 180
	};
}

/** The burst releasing at film time `t`, or null. A burst releases from its `from` up to, not including, its `to`. */
export const burstAt = (shot: Shot, t: number): SmokeBurst | null => shot.smoke.find((burst) => t >= burst.from && t < burst.to) ?? null;

/** A small seeded generator (mulberry32): the same seed gives the same numbers in every browser and in Node. */
export function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Why a shot cannot be filmed, or null. A divisor of 0.6 makes the solver's box the footprint. */
export function problemWith(shot: Shot): string | null {
	if (!(shot.fps > 0) || !(shot.length > 0)) return 'A shot needs a length and a frame rate.';
	if (!(shot.speed > 0)) return 'A shot needs a speed above zero.';
	const cells = 0.6 / shot.cell;
	if (!(shot.cell > 0) || Math.abs(cells - Math.round(cells)) > 1e-9) return `A cell size of ${shot.cell} m does not divide 0.6 m, so the box would not be the footprint.`;
	if (!shot.camera.length) return 'A shot needs at least one camera key.';
	for (let n = 1; n < shot.camera.length; n++) if (!(shot.camera[n].at > shot.camera[n - 1].at)) return 'Camera keys must come in order of time.';
	return null;
}

/**
 * The example film: the Two-bedroom's cross-ventilation Scenario, a cooking burst in the living room, and a camera that comes down
 * from a three-quarter view of the home to eye level beside the smoke, then crosses the room with the breeze. The grid is 5 cm, a
 * third of the live page's finest 7.5 cm cells in each direction (3.4 times the cells), with 200,000 streaks drawn finer than the live page's 15,000.
 */
export const CROSS_VENTILATION: Shot = {
	id: 'cross-ventilation-burst',
	name: 'Cross-ventilation with a smoke burst',
	scenario: 'cross-ventilation',
	length: 12,
	fps: 24,
	speed: 2,
	leadIn: 40,
	cell: 0.05,
	width: 1920,
	height: 1080,
	scale: 1,
	look: { streaks: 200_000, smokeSteps: 320, shadowSize: 8192, aoSamples: 32, streakPixels: [0.7, 1.6], streakOpacity: 0.35 },
	camera: [
		{ at: 0, x: 4.2, z: 4.4, yaw: -32, zoom: 0.78, tilt: -8 },
		{ at: 3.5, x: 3.4, z: 5.4, yaw: -58, zoom: 0.4, tilt: -5 },
		{ at: 12, x: 4.8, z: 5.4, yaw: -82, zoom: 0.27, tilt: -3 }
	],
	smoke: [{ from: 1, to: 4, at: { x: 2.6, y: 1.0, z: 5.4 }, strength: 1 }],
	seed: 85
};

export const SHOTS: readonly Shot[] = [CROSS_VENTILATION];

/** The numbers an address may change on a shot, for a quick test render (`?shot=…&cell=0.1&length=2`): each key is a field of `Shot` or of its `look`. */
const OVERRIDES = ['length', 'fps', 'speed', 'leadIn', 'cell', 'width', 'height', 'scale', 'seed'] as const;
const LOOK_OVERRIDES = ['streaks', 'smokeSteps', 'shadowSize', 'aoSamples', 'streakOpacity'] as const;

/** The shot an address asks for (`?shot=<id>`, the example film when it names none), with any of the numbers above replaced. Null when no shot has that id. */
export function shotFromSearch(search: string, shots: readonly Shot[] = SHOTS): Shot | null {
	const query = new URLSearchParams(search);
	const base = shots.find((shot) => shot.id === (query.get('shot') ?? shots[0].id));
	if (!base) return null;
	const shot: Shot = { ...base, look: { ...base.look } };
	const asked = (key: string) => {
		const value = Number(query.get(key));
		return query.has(key) && Number.isFinite(value) ? value : undefined;
	};
	for (const key of OVERRIDES) shot[key] = asked(key) ?? shot[key];
	for (const key of LOOK_OVERRIDES) shot.look[key] = asked(key) ?? shot.look[key];
	shot.look.streakPixels = [asked('streakMin') ?? shot.look.streakPixels[0], asked('streakMax') ?? shot.look.streakPixels[1]];
	return shot;
}
