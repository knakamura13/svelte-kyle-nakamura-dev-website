import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** A named part of a device GLB: its triangles in the model's frame (the exporter applies every transform), and how its material cuts holes. */
export interface GlbPart {
	positions: [number, number, number][];
	indices: number[];
	/** The glTF alpha mode of its first primitive's material: 'MASK' when its holes are cut by a texture, not by geometry. */
	alphaMode: string;
	/** The custom properties the build gave the part (glTF `extras`). */
	extras: Record<string, unknown>;
}

interface Accessor {
	bufferView: number;
	byteOffset?: number;
	count: number;
	type: string;
	componentType: number;
	normalized?: boolean;
}

/** Reads one accessor, decoding a meshopt-compressed buffer view (EXT_meshopt_compression) first. */
function read(json: any, bin: Uint8Array, index: number): number[][] {
	const accessor: Accessor = json.accessors[index];
	const view = json.bufferViews[accessor.bufferView];
	const meshopt = view.extensions?.EXT_meshopt_compression;
	let data: Uint8Array;
	let stride: number | undefined = view.byteStride;
	if (meshopt) {
		const offset = meshopt.byteOffset ?? 0;
		data = new Uint8Array(meshopt.count * meshopt.byteStride);
		MeshoptDecoder.decodeGltfBuffer(data, meshopt.count, meshopt.byteStride, bin.subarray(offset, offset + meshopt.byteLength), meshopt.mode, meshopt.filter);
		stride = meshopt.byteStride;
	} else {
		const offset = view.byteOffset ?? 0;
		data = bin.subarray(offset, offset + view.byteLength);
	}
	const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type]!;
	const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType]!;
	const scale = accessor.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[accessor.componentType]! : 1;
	const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const at = (o: number) => {
		switch (accessor.componentType) {
			case 5126: return dv.getFloat32(o, true);
			case 5125: return dv.getUint32(o, true);
			case 5123: return dv.getUint16(o, true);
			case 5122: return dv.getInt16(o, true);
			case 5121: return dv.getUint8(o);
			default: return dv.getInt8(o);
		}
	};
	const step = stride ?? components * size;
	const out: number[][] = [];
	for (let i = 0; i < accessor.count; i++) {
		const row: number[] = [];
		for (let c = 0; c < components; c++) row.push(at((accessor.byteOffset ?? 0) + i * step + c * size) / scale);
		out.push(row);
	}
	return out;
}

/** The named part of a GLB file, its primitives merged. */
export async function glbPart(file: string, name: string): Promise<GlbPart> {
	await MeshoptDecoder.ready;
	const glb = readFileSync(file);
	const length = glb.readUInt32LE(12);
	const json = JSON.parse(glb.subarray(20, 20 + length).toString('utf8'));
	const bin = new Uint8Array(glb.buffer, glb.byteOffset + 20 + length + 8);
	const node = json.nodes.find((n: { name: string }) => n.name === name);
	if (!node) throw new Error(`${file} has no part ${name}`);
	const part: GlbPart = { positions: [], indices: [], alphaMode: 'OPAQUE', extras: node.extras ?? {} };
	json.meshes[node.mesh].primitives.forEach((primitive: any, p: number) => {
		const base = part.positions.length;
		for (const v of read(json, bin, primitive.attributes.POSITION)) part.positions.push([v[0], v[1], v[2]]);
		for (const [i] of read(json, bin, primitive.indices)) part.indices.push(base + i);
		if (p === 0) part.alphaMode = json.materials[primitive.material]?.alphaMode ?? 'OPAQUE';
	});
	return part;
}

/** Whether a ray from `origin` along `direction` (unit) meets triangle a, b, c within `reach` (Möller–Trumbore). */
export function hits(origin: number[], direction: number[], a: number[], b: number[], c: number[], reach: number) {
	const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
	const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
	const p = [direction[1] * e2[2] - direction[2] * e2[1], direction[2] * e2[0] - direction[0] * e2[2], direction[0] * e2[1] - direction[1] * e2[0]];
	const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
	if (Math.abs(det) < 1e-12) return false;
	const t0 = [origin[0] - a[0], origin[1] - a[1], origin[2] - a[2]];
	const u = (t0[0] * p[0] + t0[1] * p[1] + t0[2] * p[2]) / det;
	if (u < 0 || u > 1) return false;
	const q = [t0[1] * e1[2] - t0[2] * e1[1], t0[2] * e1[0] - t0[0] * e1[2], t0[0] * e1[1] - t0[1] * e1[0]];
	const v = (direction[0] * q[0] + direction[1] * q[1] + direction[2] * q[2]) / det;
	if (v < 0 || u + v > 1) return false;
	const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
	return t > 0 && t < reach;
}

/** A node of a device GLB as it stands in the model: where its origin is, the bounds of its own mesh there, its custom properties and its parent's name. */
export interface GlbNode {
	origin: [number, number, number];
	/** Its own mesh's bounds in the model's frame, or null for a node with no mesh. */
	bounds: { min: [number, number, number]; max: [number, number, number] } | null;
	extras: Record<string, unknown>;
	parent: string | null;
	/** Whether it carries a rotation or a scale, which a device model's nodes never do: they are only moved. */
	turned: boolean;
}

/** Every node of a GLB by name, its origin and mesh bounds in the model's frame (each node's translation added to its parents'). */
export function glbNodes(file: string): Map<string, GlbNode> {
	const glb = readFileSync(file);
	const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
	const out = new Map<string, GlbNode>();
	const visit = (index: number, at: [number, number, number], parent: string | null) => {
		const node = json.nodes[index];
		const t = node.translation ?? [0, 0, 0];
		const origin: [number, number, number] = [at[0] + t[0], at[1] + t[1], at[2] + t[2]];
		let bounds: GlbNode['bounds'] = null;
		if (node.mesh !== undefined) {
			const min: [number, number, number] = [Infinity, Infinity, Infinity];
			const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
			for (const primitive of json.meshes[node.mesh].primitives) {
				const accessor = json.accessors[primitive.attributes.POSITION];
				for (let a = 0; a < 3; a++) {
					min[a] = Math.min(min[a], accessor.min[a] + origin[a]);
					max[a] = Math.max(max[a], accessor.max[a] + origin[a]);
				}
			}
			bounds = { min, max };
		}
		const turned = (node.rotation && node.rotation.some((q: number, i: number) => Math.abs(q - (i === 3 ? 1 : 0)) > 1e-6)) || (node.scale && node.scale.some((s: number) => Math.abs(s - 1) > 1e-6)) || !!node.matrix;
		out.set(node.name, { origin, bounds, extras: node.extras ?? {}, parent, turned });
		for (const child of node.children ?? []) visit(child, origin, node.name);
	};
	for (const root of json.scenes[json.scene ?? 0].nodes) visit(root, [0, 0, 0], null);
	return out;
}
