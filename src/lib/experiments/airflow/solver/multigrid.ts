import type { Grid } from './grid';
import type { Geometry } from './types';

/**
 * The multigrid's coarse cells, shared by the CPU and the WebGPU pressure solves.
 *
 * Each level aggregates runs of neighbouring cells along every axis, so a coarse cell is a box of fine cells and the
 * coarse grid is still a structured grid (the runs differ in length from one coarse cell to the next). A run is two
 * cells, one where a wall or the end of the box stops it, and it never reaches across a wall plane: a plane with a
 * share of walls in it (see `WALL_SHARE`) stays an interface of the coarse grid on every level. A coarse cell that
 * straddled a thin wall would correct the air on both sides of it by the same pressure and slow the solve to a crawl
 * (the old 2×2×2 aggregates did this wherever a wall was not a multiple of the aggregate's size from the box's corner).
 */

/** The share of the fluid-to-fluid faces in a plane that is blocked, from which on the plane is a wall every level keeps as a coarse interface. */
export const WALL_SHARE = 0.02;
/**
 * How much of the coarse-grid correction the fine level takes. Piecewise-constant aggregates under-correct smooth
 * errors, so a factor above 1 converges faster: measured per cycle on the four Homes at 0.15 m and 0.1 m the rate falls
 * from 0.77 to 0.95 at 1 to 0.56 to 0.74 at 1.5, and the solve runs away from 2 (1.75 is stable on every Home but
 * has less margin). It is only safe with coarse cells that follow the walls: with the old 2×2×2 aggregates it
 * diverges at 1.5 too.
 */
export const COARSE_CORRECTION = 1.3;
/** Coarsening stops at this many cells or fewer, which the coarse solve handles in one workgroup (WG in the WebGPU solver). */
export const COARSEST_CELLS = 256;

/** How one axis of a level is cut into the cells of the next level. */
export interface Cut {
	/** Cell count of the next level along this axis. */
	count: number;
	/** The first cell of each next-level cell, and one past the last at the end: `count + 1` entries. */
	start: Int32Array;
	/** The next-level cell each cell belongs to. */
	map: Int32Array;
}

export interface MultigridLevel {
	nx: number;
	ny: number;
	nz: number;
	/** How this level is cut into the next; absent on the coarsest level. */
	cut?: [Cut, Cut, Cut];
}

/** Planes (a fine cell index along the axis, from 1) that hold walls: more than `WALL_SHARE` of the faces between two air cells are blocked. */
export function wallPlanes(grid: Grid, geometry: Geometry): [Set<number>, Set<number>, Set<number>] {
	const { nx, ny, nz, sx, sxy } = grid;
	const { fluid, au, av, aw } = geometry;
	const planes: [Set<number>, Set<number>, Set<number>] = [new Set(), new Set(), new Set()];
	const scan = (axis: number, n: number, open: Float32Array, stride: number, na: number, nb: number, cellOf: (plane: number, a: number, b: number) => number) => {
		for (let plane = 1; plane < n; plane++) {
			let faces = 0;
			let blocked = 0;
			for (let b = 0; b < nb; b++)
				for (let a = 0; a < na; a++) {
					const c = cellOf(plane, a, b);
					if (!fluid[c] || !fluid[c - stride]) continue;
					faces++;
					if (open[c] < 0.5) blocked++;
				}
			if (faces > 0 && blocked > WALL_SHARE * faces) planes[axis].add(plane);
		}
	};
	scan(0, nx, au, 1, ny, nz, (i, j, k) => i + sx * j + sxy * k);
	scan(1, ny, av, sx, nx, nz, (j, i, k) => i + sx * j + sxy * k);
	scan(2, nz, aw, sxy, nx, ny, (k, i, j) => i + sx * j + sxy * k);
	return planes;
}

/** Pairs neighbouring cells, given the first fine cell of each, except that no pair spans one of `walls`. Returns the first fine cell of each pair. */
function pair(starts: number[], walls: Set<number>) {
	const out: number[] = [];
	for (let c = 0; c < starts.length; ) {
		out.push(starts[c]);
		c += c + 1 < starts.length && !walls.has(starts[c + 1]) ? 2 : 1;
	}
	return out;
}

/**
 * Levels from the fine grid down to at most `COARSEST_CELLS` cells, or until no axis can be cut any more. Each axis keeps
 * its own list of where its cells start, in fine-cell indices; a cut pairs neighbours (see the file comment).
 */
export function multigridLevels(grid: Grid, geometry: Geometry): MultigridLevel[] {
	const dims = [grid.nx, grid.ny, grid.nz];
	const walls = wallPlanes(grid, geometry);
	// starts[axis]: the first fine cell of each cell of the current level.
	let starts: number[][] = dims.map((n) => Array.from({ length: n }, (_, i) => i));
	const levels: MultigridLevel[] = [];
	for (;;) {
		const level: MultigridLevel = { nx: starts[0].length, ny: starts[1].length, nz: starts[2].length };
		levels.push(level);
		if (level.nx * level.ny * level.nz <= COARSEST_CELLS) break;
		const same = (cuts: number[][]) => cuts.every((s, axis) => s.length === starts[axis].length);
		let next = starts.map((s, axis) => pair(s, walls[axis]));
		// Walls on every plane of a level (a comb of thin rooms) would stop the coarsening short of what the coarse solve handles: then walls are crossed.
		if (same(next)) next = starts.map((s) => pair(s, new Set()));
		if (same(next)) break;
		level.cut = next.map((s, axis) => {
			const start = new Int32Array(s.length + 1);
			const map = new Int32Array(starts[axis].length);
			// Each cell of this level maps to the next-level cell whose run holds its first fine cell.
			let at = 0;
			start.set(s.map((first) => starts[axis].indexOf(first)));
			start[s.length] = starts[axis].length;
			for (let c = 0; c < s.length; c++) for (; at < start[c + 1]; at++) map[at] = c;
			return { count: s.length, start, map };
		}) as [Cut, Cut, Cut];
		starts = next;
	}
	return levels;
}
