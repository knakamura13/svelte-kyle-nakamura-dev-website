import { expect, test } from '@playwright/test';
import { plans } from '../../src/lib/experiments/airflow/homes/plans';
import { rasterizePlan } from '../../src/lib/experiments/airflow/homes/rasterize';
import { isExterior, type PlanId } from '../../src/lib/experiments/airflow/homes/types';
import { Grid } from '../../src/lib/experiments/airflow/solver/grid';
import { multigridLevels, wallPlanes } from '../../src/lib/experiments/airflow/solver/multigrid';
import { CpuSolver } from '../../src/lib/experiments/airflow/solver/cpu/solver';
import { AIR } from '../../src/lib/experiments/airflow/solver/types';
import { boxGeometry } from '../../src/lib/experiments/airflow/solver/geometry';
import { advance } from './scenarios';

/**
 * How fast the pressure solve converges, per V-cycle, on the four Homes at the two finest cell sizes the GPU runs at.
 * Before #66 the coarse cells were 2×2×2 aggregates that straddled thin walls, and the rate was 0.77 to 0.95; two cycles
 * left about three times the divergence of three. The coarse cells now follow the walls (`multigrid.ts`) and the
 * coarse correction is scaled up (`COARSE_CORRECTION`), which gives 0.64 to 0.82.
 */

/** The window pair of each Home, as in `homes.spec.ts`: wind goes in at the first and out at the second, every interior door open. */
const PAIR: Record<PlanId, [string, string]> = {
	studio: ['main-south-window', 'main-east-window-1'],
	'one-bedroom': ['living-south-window-2', 'bedroom-north-window'],
	'two-bedroom': ['living-window-1', 'bedroom-2-window'],
	house: ['kitchen-window', 'living-north-window-2']
};
/** The slowest rate a Home may converge at. The old coarse cells gave 0.89 to 0.95 on four of the eight, so this fails on them. */
const SLOWEST = 0.85;

/** The geometric-mean factor by which one V-cycle shrinks the relative residual, over cycles 2 to 7 from a cold start, on a Home that has been stepped a little. */
function convergenceRate(id: PlanId, h: number) {
	const plan = plans.find((p) => p.id === id)!;
	const pair = PAIR[id];
	const opened = { ...plan, openings: plan.openings.map((o) => ({ ...o, open: pair.includes(o.id) || !isExterior(o.placement) ? 1 : 0 })) };
	const raster = rasterizePlan(opened, h, { furniture: true });
	const solver = new CpuSolver({ grid: raster.spec, fluid: { ...AIR, beta: 0 }, geometry: raster.geometry });
	const [windward, leeward] = pair.map((open) => raster.openings.find((o) => o.spec.id === open)!);
	// A 3 m/s wind: pressure coefficients of about +0.6 on the windward facade and -0.3 on the leeward one.
	for (const [opening, pressure] of [
		[windward, 3.2],
		[leeward, -1.6]
	] as const) {
		const side = solver.exterior.sides[opening.side!];
		for (let slot = 0; slot < side.length / 3; slot++) side[3 * slot] = pressure;
	}
	solver.fill(0);
	advance(solver, 0.3, 0.05);
	// The system of the last step, solved again from zero one cycle at a time.
	const { pressure } = solver;
	pressure.fine.p.fill(0);
	const residual: number[] = [];
	for (let cycle = 0; cycle < 8; cycle++) {
		pressure.solve(1);
		residual.push(pressure.residual);
	}
	return { rate: Math.pow(residual[7] / residual[1], 1 / 6), afterThree: residual[2], levels: pressure.levels.map((l) => `${l.nx}x${l.ny}x${l.nz}`).join(' > ') };
}

test.describe('the pressure solve converges at least this fast per V-cycle', () => {
	for (const plan of plans)
		for (const h of [0.15, 0.1])
			test(`${plan.id} at ${h} m`, () => {
				test.setTimeout(120_000);
				const { rate, afterThree, levels } = convergenceRate(plan.id, h);
				console.log(`${plan.id} h=${h}: rate ${rate.toFixed(3)} per cycle, residual after three cycles ${afterThree.toExponential(1)}, levels ${levels}`);
				// A NaN rate (the solve ran away) fails here too.
				expect(rate).toBeLessThan(SLOWEST);
			});
});

test.describe('the multigrid cuts follow the walls', () => {
	test('a wall plane stays an interface of the coarse cells on every level, and a Home with no wall is cut in pairs', () => {
		const grid = new Grid({ nx: 40, ny: 8, nz: 30, h: 0.1 });
		const geometry = boxGeometry(grid);
		// A wall across x at plane 13 (an odd plane: a pair would straddle it) with a doorway, and none across z.
		for (let k = 0; k < grid.nz; k++) for (let j = 0; j < grid.ny; j++) if (k < grid.nz - 5) geometry.au[13 + grid.sx * j + grid.sxy * k] = 0;
		expect([...wallPlanes(grid, geometry)[0]]).toEqual([13]);
		const levels = multigridLevels(grid, geometry);
		let boundary = 13;
		for (const { cut } of levels.slice(0, -1)) {
			const [x, y, z] = cut!;
			// Every cell of the next level is a run of one or two cells, and the wall is where a run starts.
			expect([...x.start].slice(0, -1)).toContain(boundary);
			for (let c = 0; c < x.count; c++) expect(x.start[c + 1] - x.start[c]).toBeLessThanOrEqual(2);
			expect(y.count).toBe(Math.ceil(y.map.length / 2));
			expect(z.count).toBe(Math.ceil(z.map.length / 2));
			boundary = x.map[boundary];
		}
		// The same box with the wall removed is cut in plain pairs, from the corner.
		const open = multigridLevels(grid, boxGeometry(grid));
		expect(open[0].cut![0].count).toBe(20);
		expect([...open[0].cut![0].start].slice(0, 4)).toEqual([0, 2, 4, 6]);
	});
});
