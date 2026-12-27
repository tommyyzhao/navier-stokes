/** The part of the pressure solve that is worked out once per canvas shape, on the CPU. */

/** Coarsest cells at most; the exact solve below costs their square. */
const MOST = 640;

/**
 * Cells of the simulation grid: `resolution` along the short side, rounded so it divides into coarse cells of
 * `unit` (8 or 16) cells. Finer than MOST coarse cells of 16 (about 320 on the short side of a laptop screen) is not possible.
 */
export function gridSize(resolution: number, width: number, height: number) {
	// A hidden element can have zero extent. NaN would make the shrinking
	// search below run forever and block every surface on the page.
	width = Number.isFinite(width) ? Math.max(1, width) : 1;
	height = Number.isFinite(height) ? Math.max(1, height) : 1;
	const short = Math.max(16, Math.min(resolution || 16, width, height));
	for (let scale = short / Math.min(width, height); ; scale *= 0.95) {
		for (const unit of [8, 16]) {
			// ponytail: cells stop being square past 2048 of them, which takes a canvas 16 to 128 times longer than wide.
			const [w, h] = [width, height].map((x) => Math.max(1, Math.round(Math.min(2048, x * scale) / unit)));
			if (w * h <= MOST) return { w: w * unit, h: h * unit, unit };
		}
	}
}

/** Openness of each cell's left, right, top and bottom face, 0 to 2, four per cell. */
export interface Faces { w: number; h: number; k: Float32Array }

/** Closed between fluid and solid, 1 between fluid cells, `edges` (left, right, top, bottom) at the border: 2 holds zero pressure on the edge itself. */
export function faces(w: number, h: number, fluid: (x: number, y: number) => boolean, edges: readonly number[]): Faces {
	const k = new Float32Array(w * h * 4), f = new Uint8Array(w * h);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f[y * w + x] = Number(fluid(x, y));
	for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
		if (!f[i]) continue;
		k[i * 4] = x ? f[i - 1] : edges[0];
		k[i * 4 + 1] = x < w - 1 ? f[i + 1] : edges[1];
		k[i * 4 + 2] = y ? f[i - w] : edges[2];
		k[i * 4 + 3] = y < h - 1 ? f[i + w] : edges[3];
	}
	return { w, h, k };
}

/** The same faces seen by cells `by` times larger: a wide face is as open as the small ones along it on average. */
export function coarsen({ w, h, k }: Faces, by: number): Faces {
	const cw = w / by, ch = h / by, c = new Float32Array(cw * ch * 4);
	for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) for (let j = 0; j < by; j++) {
		const o = (y * cw + x) * 4, at = (a: number, b: number, side: number) => k[((y * by + b) * w + x * by + a) * 4 + side] / by;
		c[o] += at(0, j, 0);
		c[o + 1] += at(by - 1, j, 1);
		c[o + 2] += at(j, 0, 2);
		c[o + 3] += at(j, by - 1, 3);
	}
	return { w: cw, h: ch, k: c };
}

export function pack({ k }: Faces) {
	const packed = new Uint32Array(k.length / 4);
	for (let i = 0; i < k.length; i++) packed[i >> 2] |= Math.round(k[i] * 64) << ((i & 3) * 8);
	return packed;
}

const solved = new Map<string, Float32Array<ArrayBuffer>>();

/**
 * Inverse of the coarsest pressure equation, so the GPU solves that level exactly with one multiplication.
 * Rows are padded to a multiple of 32, which the shader reads at a time. Closed pools fix pressure only up to a constant; theirs averages zero.
 */
export function inverse(f: Faces): { stride: number; g: Float32Array<ArrayBuffer> } {
	const { w, h, k } = f, n = w * h, stride = Math.ceil(n / 32) * 32, key = `${w},${h},${pack(f).join()}`, known = solved.get(key);
	if (known) return { stride, g: known };
	// Banded Cholesky, with cells numbered along the short side to keep the band narrow.
	const turn = w > h, band = Math.min(w, h), cell = (i: number) => (turn ? (i % h) * w + Math.floor(i / h) : i), L = new Float64Array(n * (band + 1)), [back, up] = turn ? [2, 0] : [0, 2];
	for (let i = 0; i < n; i++) {
		const c = cell(i) * 4, sum = k[c] + k[c + 1] + k[c + 2] + k[c + 3];
		const row = i * (band + 1); // row[band] is the diagonal, row[band - d] couples to unknown i - d
		L[row + band] = (sum || 1) + 1e-6; // a closed pool alone is singular
		if (i % band) L[row + band - 1] = -k[c + back];
		if (i >= band) L[row] -= k[c + up];
		for (let j = Math.max(0, i - band); j <= i; j++) {
			let s = L[row + band - i + j];
			const other = j * (band + 1) + band - j;
			for (let m = Math.max(0, i - band); m < j; m++) s -= L[row + band - i + m] * L[other + m];
			L[row + band - i + j] = i === j ? Math.sqrt(s) : s / L[other + j];
		}
	}
	// Pools: cells connected through open faces, and whether any of their faces is an open edge.
	const pool = new Int32Array(n).fill(-1), sizes: number[] = [], held: boolean[] = [];
	for (let s = 0; s < n; s++) {
		if (pool[s] >= 0) continue;
		const id = sizes.length, todo = [s];
		pool[s] = id; sizes.push(0); held.push(false);
		for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
			sizes[id]++;
			const x = i % w, y = Math.floor(i / w);
			[[x > 0, i - 1], [x < w - 1, i + 1], [y > 0, i - w], [y < h - 1, i + w]].forEach(([inside, j], side) => {
				if (!k[i! * 4 + side]) return;
				if (!inside) held[id] = true;
				else if (pool[j as number] < 0) { pool[j as number] = id; todo.push(j as number); }
			});
		}
	}
	const g = new Float32Array(n * stride), x = new Float64Array(n), place = Int32Array.from({ length: n }, (_, i) => cell(i)), group = place.map((c) => pool[c]);
	for (let i = 0; i < n; i++) L[i * (band + 1) + band] = 1 / L[i * (band + 1) + band];
	for (let s = 0; s < n; s++) {
		const own = place[s], id = group[s], mean = held[id] ? 0 : 1 / sizes[id];
		if (sizes[id] === 1 && !held[id]) continue; // solid, or sealed off on its own
		for (let i = 0; i < n; i++) x[i] = group[i] === id ? -mean : 0;
		x[s] += 1;
		for (let i = mean ? 0 : s; i < n; i++) {
			const from = i > band ? i - band : 0;
			let v = x[i];
			for (let m = from, o = i * (band + 1) + band - i + from; m < i; m++, o++) v -= L[o] * x[m];
			x[i] = v * L[i * (band + 1) + band];
		}
		// The inverse is symmetric, so each solve only needs to go back as far as its own cell.
		for (let i = n - 1; i >= s; i--) {
			const v = (x[i] *= L[i * (band + 1) + band]), from = Math.max(s, i - band);
			for (let m = from, o = i * (band + 1) + band - i + from; m < i; m++, o++) x[m] -= L[o] * v;
			if (group[i] === id) g[place[i] * stride + own] = g[own * stride + place[i]] = -x[i];
		}
	}
	if (solved.size > 7) solved.delete(solved.keys().next().value!);
	solved.set(key, g);
	return { stride, g };
}
