import { expect, test, type Page } from '@playwright/test';
import { expectBalance, expectCloses } from '../solver/massBalanceChecks';
import type { BalanceOptions, BalanceRun } from '../solver/massBalanceScenario';
import { openHarness } from './harness';

/**
 * The particulate mass balance through `World` on the WebGPU backend, the check status-doc issue 10 said was never made: the
 * Physics panel's verdict is only as good as the tally the GPU keeps (a per-workgroup sum in f32 for every substep, finished in
 * double on the host), and the parity tests compare that tally with the CPU's on a hand-made room, not through the page's World
 * with its emitter, purifier, Openings and outdoor smoke. The run and what is asserted are in tests/solver/massBalanceScenario.ts
 * and massBalanceChecks.ts, which the CPU worker's spec (tests/solver/massbalance.spec.ts) shares. The tolerance is
 * `MASS_BALANCE_TOLERANCE` (src/lib/experiments/airflow/massBalance.ts), which says why it is what it is.
 *
 * Measured on this Mac (Apple M3 Max, Metal), 3,600 steps of 0.05 s, a snapshot every 0.2 s as the page reads one:
 * 0.15 m cells worst error 6.9e-8, 0.1 m cells 3.3e-8 (1.8e-5 and 4.0e-5 before the particulates' carry, status doc issue 17).
 */

test.describe.configure({ mode: 'serial' });

let page: Page;
test.beforeAll(async ({ browser }) => {
	page = await browser.newPage();
	await openHarness(page, 'massbalance.ts');
});

const run = (options: Omit<BalanceOptions, 'make'>) =>
	page.evaluate((options) => (window as unknown as { balance: { run(options: object): Promise<BalanceRun> } }).balance.run(options), options);

test('the Studio at 0.15 m, a cell size the page runs on the GPU: smoke in, released, carried out, cleaned and settled all add up', async () => {
	const result = await run({ h: 0.15, seconds: 180 });
	expect(result.kind).toBe('webgpu');
	expectBalance(result, 'GPU 0.15 m');
});

test('and at 0.1 m, where the grid is finer and the sums are over more cells', async () => {
	const result = await run({ h: 0.1, seconds: 180 });
	expect(result.kind).toBe('webgpu');
	expectBalance(result, 'GPU 0.1 m');
});

/**
 * Known issue 17. A sealed Studio at rest whose only loss is deposition (no flow, no purifier, no outdoor smoke), stepped once a frame at
 * 60 frames a second for 30 simulated minutes at 0.3 m cells (what the auto-tuner gives a phone), a snapshot every 0.2 s as the page
 * reads one. Before the particulates' carry (solver/gpu/shaders/scalars.ts) the books ended 1.6e-3 out, over the tolerance, because a
 * cell's change in a step was rounded when it was stored and calm cells all round the same way. Half of it came from the deposit and half
 * from the transport, so a solver that only applies the deposit exactly ends at 6.4e-4: inside the tolerance here and outside it in a
 * longer run. The second bound is there to catch that. Measured with the carry: 3.8e-8 at worst.
 */
test('a sealed, still Studio that loses smoke only to its surfaces stays inside the tolerance for 30 simulated minutes at 0.3 m cells and a step a frame', async () => {
	test.setTimeout(300_000);
	const result = await run({ h: 0.3, seconds: 1800, dt: 1 / 60, still: true });
	expectCloses(result, 'GPU 0.3 m, still, 1800 s');
	expect(Math.max(...result.samples.map((s) => s.error!)), 'no drift building up under the tolerance').toBeLessThan(1e-5);
});
