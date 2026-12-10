import { expect, test } from '@playwright/test';
import { DEVICE_MODELS } from '../../src/lib/experiments/airflow/devices/catalog';
import { CROSS_VENTILATION, SHOTS, burstAt, cameraAt, frameCount, frameTime, problemWith, seeded, shotFromSearch, simPerFrame, stepPlan, type Shot } from '../../src/lib/experiments/airflow/film/shot';
import { plans } from '../../src/lib/experiments/airflow/homes/plans';
import { emptyReadout } from '../../src/lib/experiments/airflow/readouts';
import { SCENARIOS } from '../../src/lib/experiments/airflow/scenarios';
import { SimulationSession, type SessionParams } from '../../src/lib/experiments/airflow/sim/session';
import type { BackendFactory } from '../../src/lib/experiments/airflow/sim/world';
import { CpuBackend } from '../../src/lib/experiments/airflow/solver/cpu/backend';
import { DEFAULT_CLOCK, DEFAULT_VIEW, type Setup } from '../../src/lib/experiments/airflow/state';

/**
 * The offline render mode (issue #85): the shot's maths, which is plain data and numbers, and the session's fixed-step advance, run on
 * the CPU solver so no browser is needed. The GPU and the picture are checked by `scripts/airflow-film.ts --verify`, which renders a
 * shot twice and compares the frames.
 */

const shot = (change: Partial<Shot> = {}): Shot => ({ ...CROSS_VENTILATION, ...change });

test.describe('a shot', () => {
	test('the example film is a shot that can be filmed, and the Scenario it names exists', () => {
		for (const each of SHOTS) {
			expect(problemWith(each), each.id).toBeNull();
			expect(SCENARIOS.some((s) => s.id === each.scenario), each.scenario).toBe(true);
		}
		expect(CROSS_VENTILATION.cell).toBeLessThan(0.075);
		expect(CROSS_VENTILATION.look.streaks).toBeGreaterThan(15_000);
		expect(CROSS_VENTILATION.look.smokeSteps).toBeGreaterThan(96);
		expect(CROSS_VENTILATION.look.shadowSize).toBeGreaterThan(4096);
	});

	test('the film has the frames its length and rate say, each a fixed step of simulated time apart', () => {
		const film = shot({ length: 12, fps: 24, speed: 2 });
		expect(frameCount(film)).toBe(288);
		expect(frameTime(film, 24)).toBe(1);
		expect(simPerFrame(film)).toBeCloseTo(2 / 24, 12);
	});

	test('the solver takes the same equal steps for every frame, within three cells of travel and a twentieth of a second', () => {
		for (const [cell, speed, fps] of [
			[0.05, 2, 24],
			[0.05, 1, 30],
			[0.025, 4, 24],
			[0.1, 0.5, 12]
		] as const) {
			const film = shot({ cell, speed, fps });
			const plan = stepPlan(film, 2.5);
			expect(plan.steps * plan.dt).toBeCloseTo(simPerFrame(film), 12);
			expect(plan.dt).toBeLessThanOrEqual(1 / 20 + 1e-12);
			expect(plan.dt * 2.5, `${cell} m cells at ${speed}x`).toBeLessThanOrEqual(3 * cell + 1e-12);
			expect(Number.isInteger(plan.steps)).toBe(true);
		}
		// The plan reads nothing but the shot and the speed it is planned for: no clock.
		expect(stepPlan(shot(), 2.5)).toEqual(stepPlan(shot(), 2.5));
	});

	test('the camera holds at the ends of the path and eases between keys', () => {
		const film = shot();
		const first = film.camera[0];
		const last = film.camera[film.camera.length - 1];
		expect(cameraAt(film, -5)).toEqual(cameraAt(film, 0));
		expect(cameraAt(film, 0).x).toBe(first.x);
		expect(cameraAt(film, 99).z).toBe(last.z);
		expect(cameraAt(film, 99).yaw).toBeCloseTo((last.yaw * Math.PI) / 180, 12);
		const [a, b] = film.camera;
		const middle = cameraAt(film, (a.at + b.at) / 2);
		expect(middle.zoom).toBeCloseTo((a.zoom + b.zoom) / 2, 12);
		// A smooth start and stop: a tenth of the way along has moved less than a tenth of the distance.
		const early = cameraAt(film, a.at + 0.1 * (b.at - a.at));
		expect(Math.abs(early.zoom - a.zoom)).toBeLessThan(0.1 * Math.abs(b.zoom - a.zoom));
	});

	test('a burst releases from its start up to, not including, its end', () => {
		const film = shot({ smoke: [{ from: 1, to: 4, at: { x: 1, y: 1, z: 1 }, strength: 1 }] });
		expect(burstAt(film, 0.99)).toBeNull();
		expect(burstAt(film, 1)).not.toBeNull();
		expect(burstAt(film, 3.99)).not.toBeNull();
		expect(burstAt(film, 4)).toBeNull();
	});

	test('the same seed gives the same numbers, and another seed gives others', () => {
		const run = (seed: number) => Array.from({ length: 8 }, ((random) => () => random())(seeded(seed)));
		expect(run(85)).toEqual(run(85));
		expect(run(85)).not.toEqual(run(86));
		for (const value of run(85)) expect(value).toBeGreaterThanOrEqual(0), expect(value).toBeLessThan(1);
	});

	test('a shot that cannot be filmed says why', () => {
		expect(problemWith(shot({ cell: 0.07 }))).toMatch(/divide 0.6/);
		expect(problemWith(shot({ fps: 0 }))).toMatch(/frame rate/);
		expect(problemWith(shot({ camera: [] }))).toMatch(/camera key/);
		expect(problemWith(shot({ camera: [{ ...CROSS_VENTILATION.camera[1] }, { ...CROSS_VENTILATION.camera[0] }] }))).toMatch(/order/);
	});

	test('an address may change a shot’s numbers and nothing else', () => {
		const changed = shotFromSearch('?shot=cross-ventilation-burst&cell=0.1&length=2&streaks=1000&streakMin=1&bogus=3')!;
		expect(changed).toMatchObject({ cell: 0.1, length: 2, scenario: CROSS_VENTILATION.scenario, look: { streaks: 1000, smokeSteps: CROSS_VENTILATION.look.smokeSteps } });
		expect(changed.look.streakPixels[0]).toBe(1);
		expect(CROSS_VENTILATION.cell, 'the shot itself is not changed').toBe(0.05);
		expect(shotFromSearch('?shot=nothing')).toBeNull();
		expect(shotFromSearch('')).toMatchObject({ id: CROSS_VENTILATION.id });
	});
});

test.describe('the session’s fixed-step advance', () => {
	test.describe.configure({ timeout: 120_000 });

	const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	async function session(delay = 0) {
		const make: BackendFactory = async (config, initial) => {
			const backend = new CpuBackend(config, initial);
			const snapshot = backend.snapshot.bind(backend);
			// A slow machine: every read takes this long to come back, which must not change what the air does.
			backend.snapshot = async (request) => {
				if (delay) await pause(delay);
				return snapshot(request);
			};
			return backend;
		};
		const setup = structuredClone(SCENARIOS.find((s) => s.id === 'cross-ventilation')!.setup) as Setup;
		const params: SessionParams = { setup, view: { ...DEFAULT_VIEW, units: 'metric' }, clock: { ...DEFAULT_CLOCK, paused: true }, probes: [], emission: { strength: 0.5, active: false }, restarts: 0, startingSmoke: 0 };
		const run = new SimulationSession({ params, plans, models: DEVICE_MODELS, make, cellSize: () => 0.3, readout: emptyReadout(), invalidate: () => {}, reducedMotion: () => false, volume: true, particles: false });
		const deadline = Date.now() + 30_000;
		while (!run.world && Date.now() < deadline) {
			run.update(0);
			await pause(4);
		}
		expect(run.world).not.toBeNull();
		return { run, params };
	}

	/** Four frames of two steps each, with smoke released through the second. Returns the volume after each. */
	async function film(delay: number) {
		const { run, params } = await session(delay);
		const volumes: { flow: Float32Array; scalars: Float32Array; at: number }[] = [];
		for (let frame = 0; frame < 4; frame++) {
			params.emission = { strength: 0.9, active: frame === 1 };
			if (frame === 1) run.setEmitPoint({ x: 2.6, y: 1, z: 5.4 });
			else run.setEmitPoint(null);
			await run.stepOffline(2, 0.04, { volume: true });
			volumes.push({ flow: run.latest.volume!.flow.slice(), scalars: run.latest.volume!.scalars.slice(), at: run.latest.volumeAt });
		}
		run.dispose();
		return volumes;
	}

	test('a step moves the air by exactly its length, and reads the volume at that moment', async () => {
		const { run } = await session();
		const before = run.simTime;
		await run.stepOffline(3, 0.04, { volume: true });
		expect(run.simTime - before).toBeCloseTo(0.12, 12);
		expect(run.latest.volumeAt).toBe(run.simTime);
		expect(run.latest.volume).not.toBeNull();
		await run.stepOffline(1, 0.04);
		expect(run.latest.volumeAt, 'a step with no volume asked leaves the last one where it was').toBeLessThan(run.simTime);
		run.dispose();
	});

	test('the same frames come out whatever the wall clock does, and smoke released in a frame shows in the air', async () => {
		const quick = await film(0);
		const slow = await film(15);
		expect(slow.length).toBe(quick.length);
		for (let n = 0; n < quick.length; n++) {
			expect(slow[n].at, `frame ${n}`).toBe(quick[n].at);
			expect(Buffer.from(slow[n].flow.buffer).equals(Buffer.from(quick[n].flow.buffer)), `frame ${n}'s flow`).toBe(true);
			expect(Buffer.from(slow[n].scalars.buffer).equals(Buffer.from(quick[n].scalars.buffer)), `frame ${n}'s smoke and temperature`).toBe(true);
		}
		const smoke = (v: { scalars: Float32Array }) => v.scalars.reduce((sum, value, n) => sum + (n % 2 ? value : 0), 0);
		expect(smoke(quick[0]), 'none before the burst').toBe(0);
		expect(smoke(quick[2]), 'some after it').toBeGreaterThan(0);
	});
});
