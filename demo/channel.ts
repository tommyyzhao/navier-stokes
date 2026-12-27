import { field, mask } from './current.ts';

// Temporary inlet for a cold start. One ghost cell surrounds the SVG mask.
// Velocities live on left and top faces in cells/s, dye at cell centres.
export const width = 152, height = 32;
const stride = width + 2, size = stride * (height + 2);
const grid = () => new Float32Array(size);
function read(a: Float32Array, x: number, y: number) {
	x = Math.max(0, Math.min(width + .999, x));
	y = Math.max(0, Math.min(height + .999, y));
	const i = Math.floor(x) + stride * Math.floor(y);
	x %= 1; y %= 1;
	return (1 - y) * (a[i] * (1 - x) + a[i + 1] * x) + y * (a[i + stride] * (1 - x) + a[i + stride + 1] * x);
}

export function channel() {
	const bits = atob(mask);
	const flow = new Int8Array(Uint8Array.from(atob(field), (c) => c.charCodeAt(0)).buffer);
	const cells: number[] = [], wet = grid(), weight = grid(), p = grid(), div = grid(), jet = grid();
	let u = grid(), v = grid(), nextU = grid(), nextV = grid(), dye = grid(), nextDye = grid(), time = 0;
	for (let y = 1; y <= height; y++) for (let x = 1; x <= width; x++) {
		const i = y * stride + x, j = 2 * (((x - 1) >> 1) + ((y - 1) >> 1) * 76);
		const k = (y - 1) * width + x - 1;
		if (!(bits.charCodeAt(k >> 3) & (1 << (k & 7)))) continue;
		cells.push(i);
		wet[i] = 1;
		if (x === 1) wet[i - 1] = 1;
		if (x === width) wet[i + 1] = 1;
		u[i] = flow[j] * height / 40;
		v[i] = flow[j + 1] * height / 40;
		if (x === 1) jet[i] = Math.max(0, u[i]);
	}
	for (const i of cells) weight[i] = 1 / Math.max(1, wet[i - 1] + wet[i + 1] + wet[i - stride] + wet[i + stride]);

	function stir(x: number, y: number, dx: number, dy: number, force: number) {
		for (const i of cells) {
			const a = i % stride - .5 - x, b = Math.floor(i / stride) - .5 - y;
			const r = a * a + b * b;
			if (r > 60) continue;
			const k = force * Math.exp(-r / 9);
			u[i] += k * (dx - b * 14);
			v[i] += k * (dy + a * 14);
			dye[i] = Math.min(1, dye[i] + k);
		}
	}
	function step(dt: number) {
		time += dt;
		const pulse = .8 + .45 * Math.sin(time * 5), fade = Math.exp(-dt * 1.6);
		for (const i of cells) {
			const x = i % stride, y = Math.floor(i / stride);
			const vy = .25 * (v[i] + v[i - 1] + v[i + stride] + v[i + stride - 1]);
			const ux = .25 * (u[i] + u[i - stride] + u[i + 1] + u[i - stride + 1]);
			nextU[i] = x === 1 ? jet[i] * pulse : wet[i - 1] * read(u, x - dt * u[i], y - dt * vy);
			nextV[i] = wet[i - stride] * read(v, x - dt * ux, y - dt * v[i]);
			if (x === width) nextU[i + 1] = nextU[i];
		}
		[u, nextU] = [nextU, u]; [v, nextV] = [nextV, v];
		for (const i of cells) div[i] = u[i + 1] - u[i] + v[i + stride] - v[i];
		// Warm-start the pressure solve. The two open ends have zero pressure.
		for (let k = 0; k < 8; k++) for (const i of cells)
			p[i] = (p[i - 1] + p[i + 1] + p[i - stride] + p[i + stride] - div[i]) * weight[i];
		for (const i of cells) {
			u[i] += wet[i - 1] * (p[i - 1] - p[i]);
			v[i] += wet[i - stride] * (p[i - stride] - p[i]);
			if (i % stride === width) u[i + 1] += p[i];
		}
		for (const i of cells) {
			const x = i % stride - .5 * dt * (u[i] + u[i + 1]);
			const y = Math.floor(i / stride) - .5 * dt * (v[i] + v[i + stride]);
			nextDye[i] = jet[i] ? .32 * pulse : fade * read(dye, x, y);
		}
		[dye, nextDye] = [nextDye, dye];
	}
	function paint(data: Uint8ClampedArray) {
		for (const i of cells) {
			const j = 4 * ((Math.floor(i / stride) - 1) * width + i % stride - 1);
			data[j] = 66 + 160 * dye[i]; data[j + 1] = 206 + 49 * dye[i]; data[j + 2] = 255;
			data[j + 3] = 230 * dye[i];
		}
	}
	return { step, stir, paint, u: (x: number, y: number) => read(u, x + 1, y + .5), v: (x: number, y: number) => read(v, x + .5, y + 1) };
}
