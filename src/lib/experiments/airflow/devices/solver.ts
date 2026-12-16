import type { RasterOpening, Raster } from '../homes/rasterize';
import { pushedFaces, rasterizeFan } from '../solver/fan';
import { Grid, type SideIndex } from '../solver/grid';
import type { FanDisk, FluidProperties, Sink } from '../solver/types';
import type { DeviceState } from '../state';
import { aimVector, fanFlow, oscillatedYaw, purifierCadr, rotorPosition } from './model';
import { outletDirection, samples, toWorld } from './openings';
import type { DeviceModel, PurifierModel } from './types';

/**
 * How much of an ideal disk's pressure rise a disk delivering its flow in open air spends on the wake's kinetic
 * energy. An ideal actuator disk spends exactly twice ρU² (the wake leaves at twice the disk's speed); the resolved
 * disk in the solver measures 1.6. The fan's curve is built on it (below) so that the flow through the disk in open
 * air is the flow on the box. The free-jet benchmark (tests/solver/benchmarks.spec.ts) checks it: 102 % of rated.
 */
export const WAKE_FACTOR = 1.6;

/** Thickness of a fan disk, m: thin, but never less than a cell (the rasterizer enforces that). */
const DISK_THICKNESS = 0.1;

/** A window fan's effect on the faces of the opening it sits in. */
export interface WindowFanInput {
	opening: string;
	side: SideIndex;
	/** The covered faces' slots in the box side's array. */
	slots: Uint32Array;
	/** Free-delivery speed through each face, m/s: positive into the room (intake), negative out (exhaust); zero when the fan is off. */
	speed: number;
	/** Pressure rise the fan can push against with no flow, Pa. */
	shutoff: number;
}

export interface DeviceInputs {
	fans: FanDisk[];
	sinks: Sink[];
	windowFans: WindowFanInput[];
	/** For each device id, the index of its fan disk in `fans`, so the page can read the flow the solver measured. */
	fanIndex: Map<string, number>;
}

/**
 * The disk's curve for a flow `rated` (m³/s) through `area`: free delivery √2 times the rated flow and a shut-off
 * rise of 2·κ·ρ·U², so at the rated flow the rise is κ·ρ·U², exactly what the wake takes in open air.
 */
function curve(rated: number, area: number, rho: number) {
	const speed = rated / area;
	return { qMax: Math.SQRT2 * rated, dpMax: 2 * WAKE_FACTOR * rho * speed * speed };
}

/**
 * Turns the devices into what the solver pushes and cleans with. `time` is the page's simulated seconds, which
 * oscillating fans turn by. Devices are not solid: a fan's disk and a purifier's intake and outlet are regions of air
 * the solver acts on. A purifier draws its flow in through the openings where the real unit breathes in and blows
 * the same air, cleaned, out of its outlets as jets (`purifierInputs`).
 */
export function deviceInputs(args: { devices: DeviceState[]; models: ReadonlyMap<string, DeviceModel>; raster: Raster; fluid: FluidProperties; time: number }): DeviceInputs {
	const { devices, models, raster, fluid, time } = args;
	const grid = new Grid(raster.spec);
	const fans: FanDisk[] = [];
	const sinks: Sink[] = [];
	const windowFans: WindowFanInput[] = [];
	const fanIndex = new Map<string, number>();

	for (const device of devices) {
		const model = models.get(device.model);
		if (!model || device.power <= 0.005) continue;
		if (model.kind === 'air-purifier') {
			const purifier = purifierInputs(
				grid,
				raster,
				device,
				model,
				purifierCadr(model, device.power),
				fluid.rho
			);
			if (!purifier) continue;
			sinks.push(purifier.sink);
			fanIndex.set(device.id, fans.length);
			fans.push(...purifier.jets);
		} else if (model.kind === 'window-fan') {
			const input = windowFanInput(
				raster,
				device,
				model.shutoff ?? 25,
				fanFlow(model, device.power)
			);
			if (input) windowFans.push(input);
		} else {
			const area = (Math.PI * model.diameter ** 2) / 4;
			const flow = fanFlow(model, device.power);
			const normal = aimVector(oscillatedYaw(device, time), device.tilt);
			const disk = rasterizeFan(grid, raster.geometry, {
				center: rotorPosition(model, device, normal),
				normal,
				radius: model.diameter / 2,
				thickness: DISK_THICKNESS,
				...curve(flow, area, fluid.rho)
			});
			fanIndex.set(device.id, fans.length);
			fans.push(disk);
		}
	}
	return { fans, sinks, windowFans, fanIndex };
}

/** How far apart the points that find an opening's cells are, m: fine against the finest grid, so a cell's share is its area to the percent. */
const SAMPLE_SPACING = 0.005;
/** How far out of the body an opening's points are taken, m, so a point on a cell boundary lands in the cell the air comes from or goes to. */
const SAMPLE_OUT = 0.001;

/**
 * A purifier as the solver runs it: it draws `cadr` m³/s in through its inlets and blows the same air out of its outlets, cleaned of every
 * particle (`Sink`), and each outlet's push makes that air a jet. The openings are the real unit's (`PurifierModel.inlets`, `outlets`),
 * turned with the body's yaw: each cell takes the share of the flow that the area of the opening inside it bears to the whole. A cell an
 * outlet passes through is not also an intake. The flow leaves every outlet at the same speed, through the gaps in its grille (`Outlet.open`),
 * so each outlet carries the share of the flow its open area bears to all of theirs. Each outlet's push is the momentum its jet leaves
 * with: its flow times its speed, ρ·Q·U, a steady pressure rise of ρ·U² over its open area, which does not follow a fan curve, because the pressure solve sets the flow. That is what keeps the
 * flow and the jets the same on every grid. Null for a purifier none of whose outlets has air in front of it.
 */
function purifierInputs(
	grid: Grid,
	raster: Raster,
	device: DeviceState,
	model: PurifierModel,
	cadr: number,
	rho: number
): { sink: Sink; jets: FanDisk[] } | null {
	const { nx, ny, nz, sx, sxy, h } = grid;
	const fluid = raster.geometry.fluid;
	const at: [number, number, number] = [device.x, device.y, device.z];
	/** The cells a set of openings passes through, with the area of opening in each, m². */
	const cover = (openings: readonly PurifierModel['inlets'][number][]) => {
		const area = new Map<number, number>();
		for (const opening of openings)
			for (const sample of samples(model, opening, SAMPLE_SPACING)) {
				const local: [number, number, number] = [0, 1, 2].map(
					(a) => sample.point[a] + SAMPLE_OUT * sample.out[a]
				) as [number, number, number];
				const [x, y, z] = toWorld(local, device.yaw, at);
				const [i, j, k] = [Math.floor(x / h), Math.floor(y / h), Math.floor(z / h)];
				if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
				const cell = i + sx * j + sxy * k;
				if (!fluid[cell]) continue;
				area.set(cell, (area.get(cell) ?? 0) + sample.area);
			}
		return area;
	};

	const outletAreas = model.outlets.map((outlet) =>
		samples(model, outlet, SAMPLE_SPACING).reduce((sum, s) => sum + s.area, 0)
	);
	const total = model.outlets.reduce(
		(sum, outlet, n) => sum + outletAreas[n] * (outlet.open ?? 1),
		0
	);
	const speed = cadr / total;
	const jets: FanDisk[] = [];
	const outletArea = new Map<number, number>();
	model.outlets.forEach((outlet, n) => {
		const cells = cover([outlet]);
		if (!cells.size) return;
		for (const [cell, area] of cells) outletArea.set(cell, (outletArea.get(cell) ?? 0) + area);
		const list = [...cells.keys()];
		const weights = list.map((cell) => cells.get(cell)! / (h * h));
		const normal = toWorld(outletDirection(model, outlet), device.yaw, null);
		const faces = pushedFaces(grid, raster.geometry, list, weights, normal);
		const covered = weights.reduce((sum, w) => sum + w, 0);
		// The push along the jet: each face's weight carries the normal's part on its axis, so the faces' sum along the normal is
		// `covered` for a jet whose faces are all open, at any slant and yaw.
		let pushed = 0;
		for (let e = 0; e < faces.faceWeight.length; e++)
			pushed += faces.faceWeight[e] * normal[faces.faceAxis[e]];
		if (!(pushed > 0)) return;
		// The push is spread over the faces it acts on: a face closed by a wall takes none, and the rest carry the whole momentum.
		jets.push({
			cells: Uint32Array.from(list),
			cellWeight: Float32Array.from(weights),
			...faces,
			normal,
			area: outletAreas[n],
			qMax: 0,
			dpMax: (rho * speed * speed * (outlet.open ?? 1) * covered) / pushed
		});
	});
	if (!jets.length) return null;

	const intake = cover(model.inlets);
	for (const cell of outletArea.keys()) intake.delete(cell);
	// An inlet that falls wholly in its outlets' cells, on a coarse grid, still draws: from the fluid cell nearest its middle that is not an outlet's.
	if (!intake.size) {
		const points = model.inlets.flatMap((inlet) => samples(model, inlet, SAMPLE_SPACING));
		const middle = [0, 1, 2].map(
			(a) =>
				points.reduce((sum, p) => sum + p.point[a] * p.area, 0) /
				points.reduce((sum, p) => sum + p.area, 0)
		) as [number, number, number];
		const [x, y, z] = toWorld(middle, device.yaw, at);
		let best = -1;
		let distance = Infinity;
		for (let k = 0; k < nz; k++)
			for (let j = 0; j < ny; j++)
				for (let i = 0; i < nx; i++) {
					const cell = i + sx * j + sxy * k;
					if (!fluid[cell] || outletArea.has(cell)) continue;
					const d = Math.hypot((i + 0.5) * h - x, (j + 0.5) * h - y, (k + 0.5) * h - z);
					if (d < distance) [best, distance] = [cell, d];
				}
		if (best < 0) return null;
		intake.set(best, 1);
	}
	const share = (areas: Map<number, number>) => {
		const sum = [...areas.values()].reduce((a, b) => a + b, 0);
		return Float32Array.from(areas.values(), (a) => a / sum);
	};
	const sink: Sink = {
		cells: Uint32Array.from(intake.keys()),
		share: share(intake),
		cadr,
		outlet: { cells: Uint32Array.from(outletArea.keys()), share: share(outletArea) }
	};
	return { sink, jets };
}

/** A window fan fills the opening it sits in: every covered face gets the fan's curve, with the free-delivery speed that makes the whole opening pass the fan's rated flow. */
function windowFanInput(raster: Raster, device: DeviceState, shutoff: number, flow: number): WindowFanInput | null {
	const opening = raster.openings.find((o: RasterOpening) => o.spec.id === device.opening);
	if (!opening || opening.side === undefined) return null;
	// With the fan in, the window is open as far as it goes; the fan's blades fill it.
	const coverage = opening.coverage(1);
	const area = coverage.reduce((sum, c) => sum + c, 0) * raster.spec.h ** 2;
	if (area <= 0) return null;
	const slots: number[] = [];
	opening.faces.forEach((face, n) => {
		if (coverage[n] > 0) slots.push(face.slot);
	});
	return { opening: opening.spec.id, side: opening.side, slots: Uint32Array.from(slots), speed: ((device.intake ? 1 : -1) * flow) / area, shutoff };
}
