import type { AirflowStage } from '../scene/look/stage';
import { burstAt, cameraAt, frameCount, frameTime, simPerFrame, stepPlan, type Shot } from './shot';

/**
 * Runs a shot in the page: builds the world on the shot's grid, runs the lead-in, then, one call at a time, steps the solver by the
 * frame's steps, puts the camera where the path has it, draws, and hands back the picture as a PNG. Nothing here looks at a clock: how
 * long a frame took to draw changes how long the film takes to make and nothing in it. `scripts/airflow-film.ts` drives it from Node.
 */

/** The fastest air, m/s, a shot's steps are planned for. The cross-ventilation Scenario's 4 m/s wind reads about 1.1 m/s in the rooms; the plan is checked against what is read. */
export const PLANNED_SPEED = 2.5;
/** How long the streaks are drawn before the first frame, s: a streak lives 2.2 to 5.5 s, so the first frame already has the air full of them. */
const STREAK_LEAD_IN = 6;
/** The part of a second the streaks are moved on by for each frame of that lead-in. */
const STREAK_LEAD_STEP = 0.1;
/** Solver steps sent between two looks at the clock: nothing, but a long lead-in is done in pieces so the page stays answerable. */
const CHUNK = 25;

export interface FilmInfo {
	shot: Shot;
	frames: number;
	/** What the world was built on. */
	backend: 'webgpu' | 'cpu';
	cell: number;
	cells: number;
	/** The solver's steps for each frame, and each step's length, s. */
	steps: number;
	dt: number;
	/** The size of each frame in device pixels. */
	pixels: { width: number; height: number };
}

export interface FilmFrame {
	index: number;
	/** The frame as a PNG, base64. Absent when the frame was only stepped (`next(false)`). */
	png?: string;
	/** Simulated seconds since the world was built, at the end of this frame. */
	simTime: number;
	/** The fastest air read at the end of the frame, m/s, and whether it is more than the steps were planned for. */
	maxSpeed: number;
	outran: boolean;
}

export class Director {
	private index = -1;
	private plan;
	private info: FilmInfo | null = null;
	/** The largest speed read, m/s, over the whole film. */
	fastest = 0;
	/** The fastest air the last read found, m/s. */
	private speed = 0;
	/** Frames whose air was faster than the steps were planned for. */
	outran = 0;

	constructor(
		readonly shot: Shot,
		private readonly stage: () => AirflowStage | null,
		private readonly planned = PLANNED_SPEED
	) {
		this.plan = stepPlan(shot, planned);
	}

	private async film() {
		const limit = performance.now() + 120_000;
		for (;;) {
			const film = this.stage()?.film();
			if (film?.world.film) return { ...film, control: film.world.film };
			if (performance.now() > limit) throw new Error('The film’s world was not ready in two minutes.');
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	}

	/** Builds the world, runs the lead-in and gets the streaks going, so that the next call to `next` is frame 0. */
	async start(): Promise<FilmInfo> {
		const { shot, plan } = this;
		const { control, frame, canvas } = await this.film();
		const built = await control.start();
		// The lead-in is the same steps the frames take, so a shot's air is made of equal steps from its first second to its last.
		let left = Math.max(0, Math.round(shot.leadIn / plan.dt));
		while (left > 0) {
			const steps = Math.min(CHUNK, left);
			left -= steps;
			this.speed = (await control.advance({ steps, dt: plan.dt, volume: left === 0, burst: null })).maxSpeed;
		}
		if (shot.leadIn <= 0) this.speed = (await control.advance({ steps: 1, dt: plan.dt, volume: true, burst: null })).maxSpeed;
		// The streaks are born as the air carries them: they are drawn for a few seconds first, over the air as it stands, so the film
		// does not open on an empty room.
		for (let n = 0; n < Math.ceil(STREAK_LEAD_IN / STREAK_LEAD_STEP); n++) {
			control.look(cameraAt(shot, 0), { dt: STREAK_LEAD_STEP, at: 0 });
			frame(1 / shot.fps);
		}
		this.info = {
			shot,
			frames: frameCount(shot),
			backend: built.backend,
			cell: built.cell,
			cells: built.cells,
			steps: plan.steps,
			dt: plan.dt,
			pixels: { width: canvas.width, height: canvas.height }
		};
		return this.info;
	}

	/**
	 * The next frame of the film. `draw` false steps the solver and runs the picture but does not save it, to skip frames already made:
	 * the streaks and smoke move as the frame is drawn, so a frame after skipped ones is the frame a full render makes only if they were drawn.
	 */
	async next(draw = true): Promise<FilmFrame> {
		const { shot, plan } = this;
		if (!this.info) throw new Error('The film has not started.');
		const index = ++this.index;
		if (index >= frameCount(shot)) throw new Error('The film has no more frames.');
		const { control, frame, canvas } = await this.film();
		// Frame 0 is the air as the lead-in left it. Each frame after it is one frame's steps on, and the burst that was releasing when
		// the frame began is the one that releases through it.
		if (index > 0) this.speed = (await control.advance({ steps: plan.steps, dt: plan.dt, volume: true, burst: burstAt(shot, frameTime(shot, index - 1)) })).maxSpeed;
		const speed = this.speed;
		this.fastest = Math.max(this.fastest, speed);
		const outran = speed > this.planned;
		if (outran) this.outran++;
		const result: FilmFrame = { index, simTime: shot.leadIn + index * simPerFrame(shot), maxSpeed: speed, outran };
		control.look(cameraAt(shot, frameTime(shot, index)), { dt: index > 0 ? simPerFrame(shot) : 0, at: frameTime(shot, index) });
		frame(1 / shot.fps);
		if (!draw) return result;
		// The canvas is read in the task that drew it: its buffer is not kept past that.
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
		if (!blob) throw new Error('The frame could not be saved as a picture.');
		result.png = await base64(blob);
		return result;
	}
}

async function base64(blob: Blob) {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let text = '';
	for (let n = 0; n < bytes.length; n += 0x8000) text += String.fromCharCode(...bytes.subarray(n, n + 0x8000));
	return btoa(text);
}
