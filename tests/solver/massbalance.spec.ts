import { expect, test } from '@playwright/test';
import { emptyTally, stepScalar } from '../../src/lib/experiments/airflow/solver/cpu/scalars';
import { WorkerBackend } from '../../src/lib/experiments/airflow/solver/cpu/proxy';
import { boxGeometry } from '../../src/lib/experiments/airflow/solver/geometry';
import { Grid } from '../../src/lib/experiments/airflow/solver/grid';
import { PARTICLE } from '../../src/lib/experiments/airflow/sim/world';
import { AIR } from '../../src/lib/experiments/airflow/solver/types';
import { inMemoryWorker } from './channel';
import { expectBalance } from './massBalanceChecks';
import { STARTING_SMOKE, runBalance } from './massBalanceScenario';

/** A cell size the page's tuner settles the larger Homes on when the solver runs in a worker (the Studio gets 0.15 m there). */
const CELL = 0.2;

/**
 * The particulate mass balance through `World` on the CPU solver behind a Web Worker, which is what the page runs where there is no
 * WebGPU. It is driven through a real message channel, so every number the Physics panel reads has crossed a structured clone. The CPU
 * solver in the page's thread is checked at 1e-3 in world.spec.ts, and a world on the worker gives bit-identical diagnostics to it
 * (worker.spec.ts). The GPU's is tests/gpu/massbalance.gpu.ts. The run and what is asserted are in massBalanceScenario.ts and
 * massBalanceChecks.ts, and the tolerance is `MASS_BALANCE_TOLERANCE`, which says why it is what it is.
 *
 * Measured on this Mac: worst error 8e-8 (at 0.2 m, in a minute of processor time).
 */
test.describe('the particulate mass balance through World', () => {
	test.describe.configure({ timeout: 300_000 });

	test(`on the CPU solver behind a worker at ${CELL} m, a cell size the tuner settles the larger Homes on there: smoke in, released, carried out, cleaned and settled all add up`, async () => {
		const worker = inMemoryWorker();
		const run = await runBalance({ make: (config, initial) => WorkerBackend.create(worker.port, config, initial), h: CELL, seconds: 180, every: 1 });
		expect(run.kind).toBe('cpu');
		expectBalance(run, `worker ${CELL} m`);
		expect(worker.terminated, 'the world was disposed, and that stopped the worker').toBe(true);
	});
});

/**
 * Known issue 17: smoke that only settles and sticks changes by a few dozen units of a 32-bit number's spacing in a step, so storing it
 * rounds every calm cell the same way, and over a long run the field drifted from the tally. Two hours of one step a frame in a small
 * sealed box, the scalar step alone. Without the carry the books end 1e-3 or more out.
 */
test('two hours of still air on the CPU: the field keeps to the tally of what settled, because each store carries its rounding on', () => {
	const spec = { nx: 4, ny: 4, nz: 4, h: 0.3 };
	const grid = new Grid(spec);
	const array = () => new Float32Array(grid.size);
	const smoke = { molecular: 0, turbulent: AIR.scT, mixing: AIR.mixing, inflow: 0, ...PARTICLE };
	const mixing = array().fill(AIR.mixing);
	const still = { u: array(), v: array(), w: array() };
	const drift = (carry?: Float32Array) => {
		const geometry = boxGeometry(spec);
		const tally = emptyTally();
		let [field, next] = [array(), array()];
		for (let c = 0; c < grid.size; c++) if (geometry.fluid[c]) field[c] = STARTING_SMOKE;
		const mass = () => field.reduce((sum, value) => sum + value, 0) * grid.cellVolume;
		const initial = mass();
		for (let step = 0; step < 2 * 3600 * 60; step++) {
			stepScalar(grid, geometry, still, mixing, smoke, field, next, 1 / 60, tally, carry);
			[field, next] = [next, field];
		}
		expect(tally.deposited / initial).toBeGreaterThan(0.1);
		return Math.abs(mass() + tally.deposited - initial) / initial;
	};
	const [without, carried] = [drift(), drift(array())];
	console.log(`still box, 2 h: the books are out by ${without.toExponential(2)} without the carry, ${carried.toExponential(2)} with it`);
	expect(carried).toBeLessThan(1e-7);
});
