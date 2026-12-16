import type { BodyFace, Opening, Outlet, PurifierModel } from './types';

/**
 * A purifier's openings as points on its body (`types.ts`, `Opening`), so the solver can find the cells the real unit breathes through
 * and the drawing can check it draws them there. Everything here is in the body's own frame: x to its right, y up from its base, z toward
 * its back, metres, centred on its axis. `toWorld` turns that frame by the device's yaw and moves it to where the device stands.
 */

/** A point on an opening's surface, the way out of the body there (a unit vector), and the area of the opening it stands for, m². */
export interface OpeningSample {
	point: [number, number, number];
	out: [number, number, number];
	area: number;
}

const DEGREES = Math.PI / 180;

/** The way out of each flat side, and the axis that runs across it to its right seen from outside. */
const FACES: Record<BodyFace, { out: [number, number]; across: [number, number] }> = {
	front: { out: [0, -1], across: [-1, 0] },
	back: { out: [0, 1], across: [1, 0] },
	left: { out: [-1, 0], across: [0, 1] },
	right: { out: [1, 0], across: [0, -1] }
};

/** A box's half width and depth, and its corner radius; a cylinder is a box with corners as round as it is. */
function plan(model: PurifierModel) {
	const hw = model.body.width / 2;
	const hd = model.body.depth / 2;
	const corner = model.outline.shape === 'cylinder' ? hw : Math.min(model.outline.corner, hw, hd);
	return { hw, hd, corner };
}

/** The area of an opening, m². */
export function openingArea(model: PurifierModel, opening: Opening): number {
	return samples(model, opening, 0.002).reduce((sum, s) => sum + s.area, 0);
}

/**
 * Points over an opening, about `spacing` m apart, each standing for its share of the opening's area. The areas add up to the opening's
 * area to within the curve of a rounded corner.
 */
export function samples(model: PurifierModel, opening: Opening, spacing: number): OpeningSample[] {
	const out: OpeningSample[] = [];
	const { hw, hd, corner } = plan(model);
	const top = model.body.height;
	const steps = (length: number) => Math.max(1, Math.ceil(length / spacing));
	switch (opening.shape) {
		case 'ring': {
			const rings = steps(opening.outer - opening.inner);
			for (let a = 0; a < rings; a++) {
				const r0 = opening.inner + ((opening.outer - opening.inner) * a) / rings;
				const r1 = opening.inner + ((opening.outer - opening.inner) * (a + 1)) / rings;
				const r = (r0 + r1) / 2;
				const around = steps(2 * Math.PI * r);
				const area = (Math.PI * (r1 * r1 - r0 * r0)) / around;
				for (let b = 0; b < around; b++) {
					const t = (2 * Math.PI * (b + 0.5)) / around;
					out.push({
						point: [opening.x + r * Math.sin(t), top, opening.z - r * Math.cos(t)],
						out: [0, 1, 0],
						area
					});
				}
			}
			return out;
		}
		case 'slot': {
			const [nu, nv] = [steps(opening.width), steps(opening.depth)];
			const area = (opening.width * opening.depth) / (nu * nv);
			for (let a = 0; a < nu; a++)
				for (let b = 0; b < nv; b++)
					out.push({
						point: [
							opening.x + opening.width * ((a + 0.5) / nu - 0.5),
							top,
							opening.z + opening.depth * ((b + 0.5) / nv - 0.5)
						],
						out: [0, 1, 0],
						area
					});
			return out;
		}
		case 'panel': {
			const face = FACES[opening.face];
			// The flat of the side, between the corners, holds the panel; a panel wider than the flat is cut to it.
			const reach = (opening.face === 'front' || opening.face === 'back' ? hw : hd) - corner;
			const from = Math.max(-reach, opening.across - opening.width / 2);
			const to = Math.min(reach, opening.across + opening.width / 2);
			const distance = opening.face === 'front' || opening.face === 'back' ? hd : hw;
			const [nu, nv] = [steps(to - from), steps(opening.to - opening.from)];
			const area = ((to - from) * (opening.to - opening.from)) / (nu * nv);
			for (let a = 0; a < nu; a++)
				for (let b = 0; b < nv; b++) {
					const u = from + ((to - from) * (a + 0.5)) / nu;
					const y = opening.from + ((opening.to - opening.from) * (b + 0.5)) / nv;
					out.push({
						point: [
							face.out[0] * distance + face.across[0] * u,
							y,
							face.out[1] * distance + face.across[1] * u
						],
						out: [face.out[0], 0, face.out[1]],
						area
					});
				}
			return out;
		}
		case 'band': {
			const rows = steps(opening.to - opening.from);
			const height = (opening.to - opening.from) / rows;
			for (const [x, z, nx, nz, length] of outline(model, opening, spacing))
				for (let b = 0; b < rows; b++)
					out.push({
						point: [x, opening.from + height * (b + 0.5), z],
						out: [nx, 0, nz],
						area: length * height
					});
			return out;
		}
	}
}

/**
 * Points round the plan's outline under a band, with the way out and the length of outline each stands for: on a cylinder over the
 * band's arc, on a box along the flats and half of each corner of the faces it covers.
 */
function outline(
	model: PurifierModel,
	band: Extract<Opening, { shape: 'band' }>,
	spacing: number
): [number, number, number, number, number][] {
	const { hw, hd, corner } = plan(model);
	const out: [number, number, number, number, number][] = [];
	if (model.outline.shape === 'cylinder') {
		const [a0, a1] = band.arc ?? [0, 360];
		const n = Math.max(1, Math.ceil((hw * (a1 - a0) * DEGREES) / spacing));
		const length = (hw * (a1 - a0) * DEGREES) / n;
		for (let k = 0; k < n; k++) {
			const t = (a0 + ((a1 - a0) * (k + 0.5)) / n) * DEGREES;
			out.push([hw * Math.sin(t), -hw * Math.cos(t), Math.sin(t), -Math.cos(t), length]);
		}
		return out;
	}
	const faces = new Set<BodyFace>(band.faces ?? ['front', 'back', 'left', 'right']);
	for (const face of ['front', 'right', 'back', 'left'] as BodyFace[]) {
		if (!faces.has(face)) continue;
		const { out: o, across } = FACES[face];
		const distance = face === 'front' || face === 'back' ? hd : hw;
		const flat = (face === 'front' || face === 'back' ? hw : hd) - corner;
		if (flat <= 0) continue;
		const n = Math.max(1, Math.ceil((2 * flat) / spacing));
		for (let k = 0; k < n; k++) {
			const u = -flat + (2 * flat * (k + 0.5)) / n;
			out.push([
				o[0] * distance + across[0] * u,
				o[1] * distance + across[1] * u,
				o[0],
				o[1],
				(2 * flat) / n
			]);
		}
	}
	if (corner <= 0) return out;
	// Each rounded corner: the half of it that faces more along x belongs to the left or right side, the rest to the front or back.
	const n = Math.max(2, 2 * Math.ceil((corner * Math.PI) / 4 / spacing));
	for (const sx of [-1, 1])
		for (const sz of [-1, 1])
			for (let k = 0; k < n; k++) {
				const t = ((Math.PI / 2) * (k + 0.5)) / n;
				const [dx, dz] = [sx * Math.cos(t), sz * Math.sin(t)];
				const face: BodyFace =
					Math.abs(dx) > Math.abs(dz) ? (sx > 0 ? 'right' : 'left') : sz > 0 ? 'back' : 'front';
				if (!faces.has(face)) continue;
				out.push([
					sx * (hw - corner) + corner * dx,
					sz * (hd - corner) + corner * dz,
					dx,
					dz,
					(corner * Math.PI) / 2 / n
				]);
			}
	return out;
}

/** Which way an outlet blows, in the body's frame: as given, or straight out of its surface. A band has no one way out, so it must say. */
export function outletDirection(model: PurifierModel, outlet: Outlet): [number, number, number] {
	if (outlet.direction) {
		const [x, y, z] = outlet.direction;
		const length = Math.hypot(x, y, z);
		return [x / length, y / length, z / length];
	}
	if (outlet.shape === 'band')
		throw new Error(`${model.id}: an outlet round the side needs a direction`);
	if (outlet.shape === 'panel') {
		const [x, z] = FACES[outlet.face].out;
		return [x, 0, z];
	}
	return [0, 1, 0];
}

/** A point or a direction in the body's frame, turned by `yaw` (degrees clockwise from north seen from above, as the device's) and, for a point, moved to `at`. */
export function toWorld(
	local: [number, number, number],
	yaw: number,
	at: [number, number, number] | null
): [number, number, number] {
	const t = yaw * DEGREES;
	const [c, s] = [Math.cos(t), Math.sin(t)];
	const x = local[0] * c - local[2] * s;
	const z = local[0] * s + local[2] * c;
	return at ? [at[0] + x, at[1] + local[1], at[2] + z] : [x, local[1], z];
}
