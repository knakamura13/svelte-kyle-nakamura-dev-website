import { expect, test } from '@playwright/test';
import { dampGridScale } from '../../src/lib/experiments/airflow/solver/cpu/diffuse';
import { boxGeometry } from '../../src/lib/experiments/airflow/solver/geometry';
import { Grid } from '../../src/lib/experiments/airflow/solver/grid';
import { GRID_SCALE_DAMPING, sideConditions, type SideCondition } from '../../src/lib/experiments/airflow/solver/types';

/**
 * The grid-scale damping (`dampGridScale`) is a biharmonic filter on the velocity: it takes the shortest waves out and
 * leaves the flow a room is made of alone. These checks run it on its own, on a field set by hand.
 */

const N = 16;
const H = 0.1;
const DT = 0.02;
const spec = { nx: N, ny: N, nz: N, h: H };

function setup(slip: SideCondition['slip']) {
	const grid = new Grid(spec);
	const geometry = boxGeometry(spec);
	const sides = sideConditions(Array.from({ length: 6 }, () => ({ slip })));
	const field = () => ({ u: new Float32Array(grid.size), v: new Float32Array(grid.size), w: new Float32Array(grid.size) });
	return { grid, geometry, sides, zero: new Float32Array(grid.size), vel: field(), lap: field(), scratch: field() };
}

/** The open-weighted sum of squares of the u faces that are not on the box. */
function energy(s: ReturnType<typeof setup>) {
	const { nx, ny, nz, sx, sxy } = s.grid;
	let sum = 0;
	for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) sum += s.vel.u[i + sx * j + sxy * k] ** 2;
	return sum;
}

function fill(s: ReturnType<typeof setup>, value: (i: number, j: number, k: number) => number) {
	const { nx, ny, nz, sx, sxy } = s.grid;
	for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) s.vel.u[i + sx * j + sxy * k] = value(i, j, k);
}

function damp(s: ReturnType<typeof setup>, seconds: number) {
	for (let t = 0; t < seconds - 1e-9; t += DT) dampGridScale(s.grid, s.geometry, s.sides, s.sides, s.zero, DT, s.vel, s.lap, s.scratch);
}

test.describe('the grid-scale damping', () => {
	test('takes a checkerboard down at about its rate and leaves a wave eight cells long alone', () => {
		const board = setup('free-slip');
		fill(board, (i, j, k) => ((i + j + k) % 2 ? 1 : -1));
		const before = energy(board);
		damp(board, 1);
		const left = energy(board) / before;
		// A wave's energy falls at twice the amplitude's rate: exp(-2 · rate · 1 s) for the checkerboard.
		expect(left, 'checkerboard energy left after a second').toBeLessThan(Math.exp(-2 * GRID_SCALE_DAMPING) * 1.5);
		expect(left).toBeGreaterThan(Math.exp(-2 * GRID_SCALE_DAMPING) * 0.5);

		const wave = setup('free-slip');
		fill(wave, (i) => Math.cos((2 * Math.PI * (i - 0.5)) / 8));
		const waveBefore = energy(wave);
		damp(wave, 1);
		expect(energy(wave) / waveBefore, 'a wave eight cells long, energy left after a second').toBeGreaterThan(0.98);
	});

	test('leaves a uniform flow in a free-slip box untouched and never adds energy to a random one', () => {
		const uniform = setup('free-slip');
		fill(uniform, () => 0.7);
		damp(uniform, 1);
		// Next to the box's sides the normal component meets a wall that holds it at zero, so look two cells in.
		const { sx, sxy } = uniform.grid;
		let change = 0;
		for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 3; i <= N - 3; i++) change = Math.max(change, Math.abs(uniform.vel.u[i + sx * j + sxy * k] - 0.7));
		expect(change, 'largest change in the interior').toBeLessThan(1e-3);

		for (const slip of ['free-slip', 'no-slip'] as const) {
			const noise = setup(slip);
			let seed = 7;
			fill(noise, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1);
			let last = energy(noise);
			for (let n = 0; n < 50; n++) {
				damp(noise, DT);
				const now = energy(noise);
				expect(now, `${slip}: energy after step ${n + 1}`).toBeLessThanOrEqual(last * (1 + 1e-6));
				last = now;
			}
		}
	});
});
