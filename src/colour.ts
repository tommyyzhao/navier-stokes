import type { Dye } from './options.ts';

let scratch: OffscreenCanvasRenderingContext2D | undefined;
const parsed = new Map<string, number[]>();
/** Any dye or CSS colour as sRGB, 0..1 unless given as HDR numbers. */
export function rgb(colour: Dye): readonly number[] {
	if (typeof colour !== 'string') return colour;
	const known = parsed.get(colour);
	if (known) return known;
	scratch ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
	scratch.clearRect(0, 0, 1, 1);
	if (!CSS.supports('color', colour)) console.warn(`navier-stokes: '${colour}' is not a colour`);
	scratch.fillStyle = '#000'; // or an unknown one would be the last one asked for
	scratch.fillStyle = colour;
	scratch.fillRect(0, 0, 1, 1);
	const value = [...scratch.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((x) => x / 255);
	parsed.set(colour, value);
	return value;
}

/** The colour behind an element's content, as far as style sheets tell. */
export function behind(element: Element | null): readonly number[] {
	for (let e = element; e; e = e.parentElement) {
		const { backgroundColor } = getComputedStyle(e), parts = backgroundColor.match(/[\d.]+/g) ?? [];
		if (Number(parts[3] ?? 1) > 0.5) return rgb(backgroundColor);
	}
	return [1, 1, 1];
}
export const linear = (c: readonly number[]) => c.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
/** Relative luminance of an sRGB colour, as WCAG defines it. */
export const luminance = (c: readonly number[]) => { const [r, g, b] = linear(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Whether what lies behind an element is dark: white text would read better on it than black. */
export const onDark = (element: Element) => luminance(behind(element.parentElement)) < 0.179;
/** The darkest and brightest luminance something may have next to `other` to keep `contrast`, on the side `own` is on when that side can. */
export function band(own: number, other: number, contrast: number): [low: number, high: number] {
	const high = (other + 0.05) / contrast - 0.05, low = (other + 0.05) * contrast - 0.05;
	return high >= 0 && (own <= other || low > 1) ? [0, high] : [Math.min(1, low), 1];
}
