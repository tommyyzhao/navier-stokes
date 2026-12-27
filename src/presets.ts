/** Ready-made looks. Each is a plain options object: spread it, override what you like. */
import type { FluidOptions, Splat } from './options.ts';

type Row = readonly [x: number, y: number, vx: number, vy: number, r: number, g: number, b: number];
const jets = (radius: number, ...rows: Row[]): Splat[] => rows.map(([x, y, vx, vy, r, g, b]) => ({ at: [x, y], velocity: [vx, vy], dye: [r, g, b], radius }));
/** Six glowing hues. */
const glow = (k: number) => [[k, 0, 0], [k, k, 0], [0, k, 0], [0, k, k], [0, 0, k], [k, 0, k]] as [number, number, number][];
const night = 'rgb(4 2 12)', lively = { strength: 1, threshold: 0.6 };

/** Smoked glass over blue-grey mineral veins. At rest it needs no ambient splats. */
export const obsidian: FluidOptions = {
	shape: 'box', seed: 405, resolution: 48, detail: 144, background: '#101218',
	glass: { thickness: .094, frost: .026, refraction: .64, reflectivity: .55 },
	fill: { colors: ['#101117', '#303640', '#565e6c', '#191e27', '#101116', '#394451', '#252b34'], scale: .68, heal: 2.25 },
	drag: 3.6, swirl: 7, light: .24, pointer: { dye: null, radius: .13, force: 1.25 }
};

/** An overexposed opening develops into saturated, marbled clouds. */
export const afterglow: FluidOptions = {
	fill: { colors: ['#1b1140', '#5b2bd9', '#e0457b', '#ffb35c', '#fff2dd', '#2bb7c9', '#16307a'], scale: 0.55, stir: 0.5, develop: 10 },
	fade: 0.055, drift: 0.03, drag: 0.9, swirl: 3, sharpness: 0.8, light: 0.35, specular: 0.4,
	bloom: { strength: 0.03, threshold: 1, knee: 0.3 }, pointer: { hover: 0.4, dye: glow(0.45), force: 0.8, radius: 0.05 }, background: '#fffaf0'
};
/** Paper marbling: flat inks with sharp borders. */
export const marbling: FluidOptions = {
	ink: true, fill: { colors: ['#fbf6ea', '#1d3f72', '#f4efe2', '#c2452d', '#f2c14e', '#23304a'], scale: 0.4, stir: 0.5 },
	fade: 0, drift: 0.02, drag: 1.2, swirl: 0, sharpness: 1, pointer: { dye: null, force: 1, radius: 0.03 }, background: '#fffdf6'
};
/** Pastel clouds with ruffled edges. */
export const fuzzy: FluidOptions = {
	fill: { colors: ['#ffd9e8', '#c9b6ff', '#a6e3ff', '#fff3c4', '#ffb8a1'], scale: 0.7, stir: 1, develop: 10 },
	fade: 0.055, drag: 0.9, swirl: 3, sharpness: 0.7, light: 0.3, specular: 0.15, tone: 'neutral',
	pointer: { hover: 0.4, dye: glow(0.25), force: 1, radius: 0.05 }, background: '#fffaf0'
};
/** A closed pan heated along its base. Buoyancy, not a velocity jet,
 * drives the flow. Hot patches rise and cooler liquid returns at the sides. */
export const thermal: FluidOptions = {
	shape: { type: 'path', viewBox: [0, 0, 320, 180], fit: 'fill',
		d: 'M32 28H288L279 134Q276 161 248 161H72Q44 161 41 134Z' },
	seed: 410, resolution: 128, detail: 320, sharpness: .42, swirl: 2, drag: .55,
	heat: { lift: 7, cooling: .82 }, background: null, fade: 1,
	palette: { by: 'heat', range: [0, 1], colors: ['#141c41', '#343181', '#713b9f', '#c14470', '#ef6541', '#ff9e3a', '#ffe676', '#fff3cb'] },
	sources: [{ from: [.22, .881], at: [.78, .881], radius: .022, heat: .72, dye: '#ff9135', rate: 16, parabolic: true }],
	bursts: { every: .065, from: [.21, .87], at: [.79, .87], heat: .62, velocity: [0, 0], radius: .022, dyes: ['#ffad36'] },
	pointer: { dye: '#ffe477', heat: .3, radius: .028, force: .52 }
};
export const lavaLamp: FluidOptions = {
	shape: { type: 'rect', x: 0.005, y: 0.005, w: 0.99, h: 0.99, radius: 0.08 }, glass: 0.5,
	swirl: 1, drag: 0, fade: 0, opening: { fade: 0.25, seconds: 1 }, detail: 384, background: 'rgb(222 218 215)', pointer: { dye: ['#ff4a1c', '#ff9d2e', '#e0245e'] },
	splats: jets(0.087, [0.12, 0.94, 0.06, -1.41, 1.7, 0.12, 0.08], [0.28, 0.9, -0.04, -1.25, 1.8, 0.45, 0.08], [0.45, 0.96, 0.09, -1.64, 1.7, 0.95, 0.18], [0.62, 0.88, -0.06, -1.41, 1.8, 0.62, 0.12], [0.78, 0.94, -0.12, -1.56, 1.7, 0.3, 0.22], [0.9, 0.9, -0.08, -1.33, 1.6, 0.18, 0.4], [0.5, 0.82, 0.03, -1.09, 1.7, 0.55, 0.05], [0.24, 0.84, 0.08, -1.17, 1.5, 0.08, 0.18])
};
export const plasma: FluidOptions = {
	swirl: 13, drag: 0.15, fade: 0.16, opening: { fade: 0.6, seconds: 2 }, bloom: { strength: 1.2 }, rays: 0.5, background: night, pointer: { dye: glow(0.18) },
	bursts: { every: 0.6, count: 4, from: [0, 0.5], at: [1, 0.5], radius: 0.047 },
	splats: jets(0.059, [0.5, 0.05, 0, 4.69, 1.8, 0.05, 0.1], [0.83, 0.17, -3.31, 3.31, 1.8, 0.7, 0.05], [0.95, 0.5, -4.69, 0, 1.5, 1.5, 0.05], [0.83, 0.83, -3.31, -3.31, 0.1, 1.8, 0.2], [0.5, 0.95, 0, -4.69, 0.05, 1.5, 1.8], [0.17, 0.83, 3.31, -3.31, 0.1, 0.15, 2.2], [0.05, 0.5, 4.69, 0, 1, 0.05, 2], [0.17, 0.17, 3.31, 3.31, 1.8, 0.05, 1.2])
};
export const inkInWater: FluidOptions = {
	swirl: 2, drag: 0.15, fade: 0.12, bloom: { strength: 0.8, threshold: 0.4 }, background: 'rgb(6 8 20)', pointer: { dye: [0.007, 0.008, 0.3] },
	bursts: { every: 0.6, from: [0.2, 0.1], at: [0.8, 0.1], velocity: [0, 1.4], dyes: ['#2a2cff'], radius: 0.035 },
	splats: jets(0.035, [0.3, 0.1, 0.12, 1.41, 0.2, 0.15, 1.38], [0.5, 0.06, -0.08, 1.72, 0.1, 0.25, 1.25], [0.7, 0.12, 0.09, 1.56, 0.3, 0.12, 1.12], [0.42, 0.15, -0.06, 1.25, 0.075, 0.2, 1.2], [0.6, 0.08, 0.04, 1.48, 0.15, 0.1, 1.3])
};
/** Inks that mix like paint, for light pages. */
export const paper: FluidOptions = {
	ink: true, background: '#fbf8f1', swirl: 4, drag: 0.4, fade: 0.12, sharpness: 0.7, pointer: { dye: ['#0b7fd0', '#f2b705', '#d81e5b', '#12a87b'] },
	bursts: { every: 1.6, from: [0.15, 0.9], at: [0.85, 0.9], velocity: [0.3, -2.4], dyes: ['#0b7fd0', '#f2b705', '#d81e5b', '#12a87b'], radius: 0.045 },
	splats: [{ at: [0.35, 0.5], velocity: [2, 0.4], dye: '#0b7fd0', radius: 0.09 }, { at: [0.65, 0.5], velocity: [-2, -0.4], dye: '#f2b705', radius: 0.09 }]
};
export const frozenSwirl: FluidOptions = {
	shape: { type: 'circle', r: 0.49 }, swirl: 24, drag: 4, fade: 0.02, sharpness: 0.5, tone: 'neutral', bloom: { strength: 0.9, threshold: 0.55 }, background: 'rgb(4 10 28)', pointer: { dye: [[0.005, 0.06, 0.09], [0.04, 0.075, 0.09]] },
	splats: jets(0.058, [0.5, 0.22, -9.77, 1.25, 0.06, 0.55, 2.4], [0.74, 0.38, -2.5, -9.22, 0.04, 1.75, 2.35], [0.72, 0.66, 7.5, -6.41, 0.16, 0.28, 2.3], [0.5, 0.78, 9.77, -1.25, 0.04, 1.45, 2.15], [0.26, 0.62, 2.5, 9.22, 0.12, 2.1, 2.2], [0.28, 0.34, -7.5, 6.41, 0.42, 1.15, 2.45])
};
export const aurora: FluidOptions = {
	swirl: 9, drag: 0.5, fade: 0.14, bloom: { strength: 0.5 }, rays: 0.8, background: 'rgb(2 4 18)', pointer: { dye: [[0.003, 0.25, 0.055], [0.14, 0.02, 0.25], [0.02, 0.09, 0.25]] },
	bursts: { every: 1.3, from: [0.05, 0.35], at: [0.95, 0.65], dyes: [[0.1, 1.5, 0.45], [0.15, 1.4, 0.55], [1.1, 0.2, 1.1], [0.35, 0.8, 1.5]], radius: 0.05 },
	splats: jets(0.063, [0.15, 0.45, 5.47, -0.63, 0.1, 1.6, 0.45], [0.45, 0.4, 4.69, 0.47, 0.15, 1.4, 0.55], [0.78, 0.5, -4.3, -0.7, 1.5, 0.25, 1.4], [0.3, 0.55, 3.91, -0.23, 0.45, 0.9, 1.6], [0.65, 0.38, -5.08, 0.31, 0.3, 1.5, 0.85])
};
export const circle: FluidOptions = {
	shape: { type: 'circle', r: 0.49 }, swirl: 14, drag: 0.1, fade: 0.15, opening: { fade: 0.5, seconds: 2 }, bloom: lively, background: night, bursts: { every: 0.4, radius: 0.047, dyes: glow(1.5) },
	splats: jets(0.062, [0.5, 0.15, 0, 3.91, 0.9, 0.03, 0.05], [0.64, 0.25, -2.77, 2.77, 0.9, 0.35, 0.03], [0.69, 0.5, -3.91, 0, 0.8, 0.8, 0.03], [0.64, 0.75, -2.77, -2.77, 0.05, 0.9, 0.1], [0.5, 0.85, 0, -3.91, 0.03, 0.75, 0.9], [0.36, 0.75, 2.77, -2.77, 0.05, 0.08, 1.1], [0.31, 0.5, 3.91, 0, 0.5, 0.03, 1], [0.36, 0.25, 2.77, 2.77, 0.9, 0.03, 0.6])
};
/** A border of fluid around a hole for content. */
export const frame: FluidOptions = {
	shape: { type: 'rect', x: 0.25, y: 0.25, w: 0.5, h: 0.5, radius: 0.04, invert: true }, swirl: 13, drag: 0.1, fade: 0.08, opening: { fade: 0.5, seconds: 2 }, bloom: lively, background: '#000', bursts: { every: 1, count: 6, radius: 0.049, dyes: glow(1.5) },
	splats: jets(0.065, [0.5, 0.08, 3.13, 0, 0.9, 0.1, 0.1], [0.92, 0.5, 0, 3.13, 0.1, 0.9, 0.1], [0.5, 0.92, -3.13, 0, 0.1, 0.1, 0.9], [0.08, 0.5, 0, -3.13, 0.9, 0.9, 0.1], [0.9, 0.1, -2.34, 2.34, 0.9, 0.5, 0.1], [0.9, 0.9, -2.34, -2.34, 0.1, 0.9, 0.5], [0.1, 0.9, 2.34, -2.34, 0.5, 0.1, 0.9], [0.1, 0.1, 2.34, 2.34, 0.9, 0.1, 0.9])
};
/** Counterclockwise jets on the centreline between the two walls. */
export const ring: FluidOptions = {
	shape: { type: 'circle', r: 0.49, inner: 0.14 }, swirl: 14, drag: 0.1, fade: 0.12, opening: { fade: 0.6, seconds: 2 },
	bloom: { strength: 0.8, threshold: 0.6 }, rays: 0.4, background: 'rgb(2 2 10)',
	bursts: { every: 1, count: 6, radius: 0.052, dyes: glow(1.5), orbit: { r: 0.315, speed: -2.34 } }
};
/** Fluid inside a letter or word. */
export const glyph: FluidOptions = {
	shape: { type: 'text', text: '&', font: 'bold 1px Georgia, serif', size: 1 }, swirl: 13, drag: 0.1, fade: 0.3, bloom: { strength: 0.9 }, background: 'rgb(18 16 34)', bursts: { every: 0.25, count: 3, radius: 0.04 }
};
/** Fire that burns at the bottom and follows the pointer. */
export const flame: FluidOptions = {
	open: true, heat: { lift: 5.5, cooling: 1.1 }, turbulence: { strength: 1.6, size: 0.12, period: 0.35 }, swirl: 2, drag: 0.1, fade: 1.2, tone: 'agx',
	sources: [{ from: [0.42, 0.93], at: [0.58, 0.93], velocity: [0, -0.8], dye: [1.2, 0.42, 0.06], heat: 1, rate: 40, radius: 0.03, parabolic: true }],
	palette: { by: 'heat', range: [0, 1], colors: [[0, 0, 0], [0.2, 0.02, 0.005], [0.7, 0.1, 0.015], [1.2, 0.32, 0.03], [1.8, 0.75, 0.1], [2.6, 1.7, 0.6]] },
	bloom: { strength: 0.22, threshold: 0.4 }, particles: { count: 300, size: 0.0016, life: 1.4, dye: [1.6, 0.6, 0.15] },
	background: 'rgb(6 6 8)', pointer: { dye: [1.2, 0.42, 0.06], heat: 0.8, radius: 0.025, force: 0.4 }
};
/** Air speeding up through a pinched pipe, coloured by speed. */
export const venturi: FluidOptions = {
	resolution: 160, open: ['left', 'right'], wind: [0.55, 0], swirl: 0, drag: 0.05, viscosity: 2e-4, fade: 0.35,
	obstacles: [{ type: 'path', d: 'M0 0H100V18C75 18 62 44 50 44S25 18 0 18Z', fit: 'fill' }, { type: 'path', d: 'M0 100H100V82C75 82 62 56 50 56S25 82 0 82Z', fit: 'fill' }], obstacleColor: 'rgb(24 31 40)',
	palette: { by: 'speed', range: [0, 2.8], colors: ['#10163a', '#1d4fd8', '#18b8c9', '#7ddc4e', '#f7d13d', '#ef4a2c'] }, light: 0, background: 'rgb(6 10 14)', pointer: { dye: null },
	particles: { count: 1500, size: 0.0014, life: 3 }
};
/** Eddies peeling off a cylinder in the wind. */
export const karman: FluidOptions = {
	resolution: 144, swirl: 0.5, drag: 0.05, viscosity: 5.5e-5, fade: 0.42, wind: [1.1, 0], open: true, light: 0, background: 'rgb(4 6 14)',
	obstacles: { type: 'circle', x: 0.24, y: 0.515, r: 0.055 }, obstacleColor: 'rgb(86 98 122)',
	drain: { right: { width: 0.075, keep: 0.0064 }, top: { width: 0.045, keep: 0.0144 }, bottom: { width: 0.045, keep: 0.0144 }, left: { width: 0.02, keep: 0.2 } },
	sources: ([[0.61, [0.92, 0.34, 0.12]], [0.54, [0.95, 0.72, 0.16]], [0.46, [0.12, 0.82, 0.68]], [0.39, [0.22, 0.48, 0.96]]] as const).map(([y, dye]) => ({ at: [0.06, y], dye, rate: 32, radius: 0.0134 }))
};
/** Copper, potassium and sodium in a flame. */
const salts = (k: number) => [[0.001 * k, k, 0.75 * k], [0.75 * k, 0.001 * k, k], [k, 0.5 * k, 0.001 * k]] as [number, number, number][];
/** A pulsed jet of glowing salts through Tesla's valve without moving parts, white-hot at the inlet and cooling on its way. Its true proportions are 1220 by 257. */
export const teslaValve: FluidOptions = {
	shape: {
		type: 'path', viewBox: [0, 0, 1220, 257], fit: 'fill', rule: 'evenodd',
		d: 'M0 92.2L.5 173.8H77.86A75 75 0 0 0 90.88 172.66L202.54 152.97A64 64 0 0 1 235.02 155.67L462.48 236.22A45 45 0 1 0 490.93 150.85A12.27 12.27 0 1 1 498.68 127.58L805.48 236.22A45 45 0 1 0 833.93 150.85A12.27 12.27 0 1 1 841.68 127.58L1148.48 236.22A45 45 0 1 0 1176.93 150.85A12.27 12.27 0 1 1 1184.68 127.58L1220 140.08V54.19L1013.18 127.42A12.27 12.27 0 1 1 1005.43 104.15A45 45 0 1 0 976.98 18.78L670.18 127.42A12.27 12.27 0 1 1 662.43 104.15A45 45 0 1 0 633.98 18.78L327.18 127.42A12.27 12.27 0 1 1 319.43 104.15A45 45 0 1 0 290.98 18.78L103.09 85.32A120 120 0 0 1 63.03 92.2ZM305.5 59.79A15.75 15.75 0 0 1 316.01 89.48L227.34 120.88L180.38 104.2ZM648.5 59.79A15.75 15.75 0 0 1 659.01 89.48L570.34 120.88L523.38 104.2ZM991.5 59.79A15.75 15.75 0 0 1 1002.01 89.48L913.34 120.88L866.38 104.2ZM487.51 165.52A15.75 15.75 0 0 1 477 195.21L351.88 150.8L398.75 134.12ZM830.51 165.52A15.75 15.75 0 0 1 820 195.21L694.88 150.8L741.75 134.12ZM1173.51 165.52A15.75 15.75 0 0 1 1163 195.21L1037.88 150.8L1084.75 134.12Z'
	},
	resolution: 192, open: ['left', 'right'], swirl: 2, drag: 0.05, force: [0.4, 0], fade: 0.08, sharpness: 0.5, glass: 0.4, tone: 'agx', bloom: { strength: 0.65, threshold: 1 }, background: 'rgb(14 14 16)',
	heat: { lift: 0, cooling: 0.043, emission: true }, pointer: { dye: salts(0.5), heat: 0.9, radius: 0.02 },
	splats: [[0, 0.52, 1], [0.09, 0.52, 0.9], [0.15, 0.5, 0.7], [0.21, 0.35, 0.5], [0.23, 0.7, 0.5], [0.31, 0.45, 0.3]].map(([x, y, k]) => ({ at: [x, y] as [number, number], radius: 0.14, heat: k, dye: salts(6 * k)[0] })), // the first pulse is already on its way
	sources: [{ from: [0.01, 0.39], at: [0.01, 0.64], velocity: [6, 0], pulse: 1.2, period: 4, dye: salts(6), heat: 1, radius: 0.02, parabolic: true }]
};

// For page content. Each expects something from the page.

/** Hides an element's content under a cover that the pointer wipes away for a while. For a photo on top: `veil: { cover: image }`. */
export const reveal: FluidOptions = { veil: '#1b2a49', background: null, fade: 0.3, drag: 3, swirl: 0, open: true, pointer: { dye: 'white', radius: 0.045, force: 0.4 } };
/** Bends a picture like a reflection in water. Give it `background: image`. */
export const ripple: FluidOptions = { warp: 0.1, swirl: 0, drag: 1, fade: 2.2, pointer: { dye: null, radius: 0.14, force: 0.9 } };
/** The flow carries a picture along: eddies roll it up, and it finds its way back. Set `background` to the picture. Glass on top stirs it, see `behind` of `metaball`. */
export const wake: FluidOptions = { carry: 0.7, swirl: 4, drag: 0.5, pointer: { dye: null, radius: 0.05, force: 0.9 } };
/** Colour that trails the pointer behind an element's content, or behind the whole page. */
export const cursor: FluidOptions = { background: null, fade: 1.2, swirl: 3 };
/** Fills the letters of a heading. */
export const title: FluidOptions = { shape: 'text', fade: 0.25, bloom: { strength: 0.5 }, bursts: { every: 0.5, count: 2, radius: 0.05 }, pointer: { radius: 0.05 } };
/** Dye passes by and stays on the letters of an element. */
export const sign: FluidOptions = {
	stick: { shape: 'text', soak: 2 }, fade: 2.45, swirl: 10, bursts: { every: 0.85, count: 3, radius: 0.042, dyes: glow(1.5) }, pointer: { dye: glow(0.4), radius: 0.042, force: 0.5 },
	splats: Array.from({ length: 12 }, (_, i) => ({ at: [0.08 + 0.076 * i, 0.5] as const, velocity: [0, i % 2 ? 1 : -1] as const, dye: glow(2)[i % 6], radius: 0.11 }))
};
