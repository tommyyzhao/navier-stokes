/** Paint mixes by absorbing light, not by averaging colours: blue and yellow make green. Light is split into 12 bands. */
import { linear } from './colour.ts';

/** Reflectance per band of the colours every other sRGB colour is made of (spectral.js, averaged over the bands). */
const BASIS = [
	[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
	[0.975, 0.982, 0.986, 0.99, 0.993, 0.996, 0.993, 0.977, 0.891, 0.361, 0.046, 0.019],
	[0.989, 0.984, 0.974, 0.942, 0.593, 0.047, 0.022, 0.056, 0.205, 0.667, 0.927, 0.965],
	[0.024, 0.033, 0.052, 0.101, 0.412, 0.93, 0.981, 0.986, 0.987, 0.986, 0.986, 0.985],
	[0.027, 0.019, 0.014, 0.01, 0.007, 0.004, 0.007, 0.022, 0.108, 0.639, 0.954, 0.981],
	[0.011, 0.016, 0.027, 0.06, 0.411, 0.953, 0.978, 0.944, 0.793, 0.334, 0.074, 0.035],
	[0.976, 0.967, 0.949, 0.901, 0.59, 0.07, 0.018, 0.014, 0.013, 0.014, 0.015, 0.015]
];
/** How much each band adds to linear red, green and blue under daylight. */
export const RGB = [
	[0.0532, 0.0163, 0.002, -0.0162, -0.08, -0.3219, -0.0656, 0.129, 0.1479, 0.392, 0.3911, 0.3518],
	[-0.0503, -0.02, -0.0111, 0.0038, 0.0611, 0.4343, 0.2915, 0.2176, 0.0674, 0.0488, -0.0118, -0.0311],
	[0.3931, 0.2086, 0.1971, 0.1471, 0.1382, 0.0114, -0.0322, -0.0293, -0.0113, -0.0139, -0.0064, -0.0032]
];
/** How much a unit layer of watercolour scatters; the rest it absorbs or lets through. */
export const SCATTER = 0.12;

/** Reflectance of an sRGB colour in each band. */
export function bands(colour: readonly number[]): number[] {
	const [r, g, b] = linear(colour), white = Math.min(r, g, b), [x, y, z] = [r - white, g - white, b - white];
	const parts = [white, Math.min(y, z), Math.min(x, z), Math.min(x, y), Math.max(0, Math.min(x - z, x - y)), Math.max(0, Math.min(y - z, y - x)), Math.max(0, Math.min(z - y, z - x))];
	return BASIS[0].map((_, i) => Math.max(1e-4, parts.reduce((s, p, k) => s + p * BASIS[k][i], 0)));
}

/** Kubelka and Munk: how a layer that absorbs `k` and scatters `s` looks over something. */
export function over(k: number, s: number, under: number): number {
	const a = 1 + k / s, b = Math.max(Math.sqrt(a * a - 1), 1e-3), e = Math.exp(-2 * b * s), t = (1 - e) / (1 + e), d = a * t + b, r = t / d, through = (2 * b * Math.sqrt(e)) / ((1 + e) * d);
	return r + (through * through * under) / (1 - r * under);
}

/** What a paint must absorb in each band for one layer of it on white to have the given colour. */
export const absorbs = (colour: readonly number[]) => bands(colour).map((wanted) => {
	let low = 0, high = 200;
	if (over(0, SCATTER, 1) <= wanted) return 0;
	for (let i = 0; i < 40; i++) { const k = (low + high) / 2; if (over(k, SCATTER, 1) > wanted) low = k; else high = k; }
	return low;
});

export const light = (reflectance: readonly number[]) => RGB.map((row) => row.reduce((s, x, i) => s + x * reflectance[i], 0));
