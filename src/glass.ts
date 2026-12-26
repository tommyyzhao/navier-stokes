/** Glass that bends whatever part of the page lies behind it. Pure CSS and SVG: it costs nothing while nothing moves, and lies over a fluid or a photo alike. */
import type { Attach } from './attach.ts';

export type { Attach } from './attach.ts';

export interface GlassOptions {
	/** Width of the curved rim, CSS px. */
	rim?: number;
	/** How far the rim bends light, as a multiple of its width. */
	bend?: number;
	/** Colour fringes, 0..1. */
	fringe?: number;
	/** Frosting, CSS px. */
	blur?: number;
	paused?: boolean;
}

const NS = 'http://www.w3.org/2000/svg';
let count = 0;

/** How far a ray falling on a rounded glass rim is bent inwards, by depth into the rim 0..1; 1 at its strongest. Snell's law with index 1.5. */
export const BEND = (() => {
	const bend = Array.from({ length: 65 }, (_, i) => {
		const x = 1 - Math.max(0.004, i / 64), h = (1 - x ** 4) ** 0.25, a = Math.atan((x / h) ** 3);
		return Math.tan(a - Math.asin(Math.sin(a) / 1.5)) * (0.6 + h);
	}), most = Math.max(...bend);
	return bend.map((x) => x / most);
})();

/** A picture whose red and green say how far to look sideways and up or down, 128 being not at all. */
function lens(w: number, h: number, radius: number, rim: number): string {
	const c = new OffscreenCanvas(w, h).getContext('2d')!, picture = c.createImageData(w, h), r = Math.min(Math.max(radius, rim), w / 2, h / 2), canvas = document.createElement('canvas');
	for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
		const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2, qx = Math.abs(px) - w / 2 + r, qy = Math.abs(py) - h / 2 + r, corner = qx > 0 && qy > 0, l = Math.hypot(qx, qy), depth = r - (corner ? l : Math.max(qx, qy));
		const much = depth > 0 && depth < rim ? BEND[Math.round((depth / rim) * 64)] * Math.min(1, depth) : 0, nx = corner ? qx / l : Number(qx > qy), ny = corner ? qy / l : Number(qx <= qy);
		picture.data.set([128 - Math.sign(px) * nx * much * 127, 128 - Math.sign(py) * ny * much * 127, 128, 255], i);
	}
	canvas.width = w; canvas.height = h;
	canvas.getContext('2d')!.putImageData(picture, 0, 0);
	return canvas.toDataURL();
}

const node = (tag: string, attributes: Record<string, string | number>, ...children: Element[]) => {
	const e = document.createElementNS(NS, tag);
	for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
	e.append(...children);
	return e;
};

/** The filter: the page is bent three times, red least and blue most, and put together again. */
function filter(id: string, map: string, w: number, h: number, scale: number, fringe: number, blur: number): Element {
	const bent = [1 - 0.34 * fringe, 1, 1 + 0.34 * fringe].flatMap((k, i) => [
		node('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: (scale * k).toFixed(2), xChannelSelector: 'R', yChannelSelector: 'G', result: `bent${i}` }),
		node('feColorMatrix', { in: `bent${i}`, values: [0, 1, 2].map((row) => [0, 1, 2, 3, 4].map((x) => Number(x === i && row === i)).join(' ')).join(' ') + ' 0 0 0 1 0', result: `only${i}` })
	]);
	return node('svg', { width: 0, height: 0, 'aria-hidden': 'true' }, node('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' },
		node('feImage', { href: map, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }), ...bent,
		node('feBlend', { in: 'only0', in2: 'only1', mode: 'screen', result: 'two' }), node('feBlend', { in: 'two', in2: 'only2', mode: 'screen', result: 'all' }), node('feGaussianBlur', { in: 'all', stdDeviation: blur })));
}

/** Makes an element glass. Where a browser cannot bend its backdrop (all but Chromium today), it is frosted instead. */
export function glass(options: GlassOptions = {}): Attach<GlassOptions> {
	const live = new Map<HTMLElement, () => void>();
	const mount = (element: HTMLElement | null) => {
		if (!element) { for (const e of [...live.keys()]) stop(e); return; }
		if (live.has(element)) return () => stop(element);
		const id = `navier-glass-${++count}`, old = element.style.getPropertyValue('backdrop-filter'), draw = () => {
			const { rim = 22, bend = 1.4, fringe = 0.4, blur = 0 } = options, w = element.offsetWidth, h = element.offsetHeight, radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
			document.getElementById(id)?.parentElement?.remove();
			// Safari and Firefox accept the property but ignore the filter, so ask who it is.
			if (!('userAgentData' in navigator) || w < 12 || h < 12) return element.style.setProperty('backdrop-filter', `blur(${Math.max(blur, 8)}px) saturate(1.3)`);
			const deep = Math.min(rim, w / 2, h / 2);
			const svg = <SVGSVGElement>filter(id, lens(w, h, radius, deep), w, h, Math.min(2 * deep * bend, Math.min(w, h)), fringe, blur);
			svg.style.position = 'absolute'; // set like this, because a strict content policy refuses it as an attribute
			document.body.append(svg);
			element.style.setProperty('backdrop-filter', `url(#${id})`);
		}, size = new ResizeObserver(draw);
		size.observe(element);
		live.set(element, () => { size.disconnect(); document.getElementById(id)?.parentElement?.remove(); element.style.setProperty('backdrop-filter', old); });
		redraw.set(element, draw);
		return () => stop(element);
	}, redraw = new Map<HTMLElement, () => void>(), stop = (e: HTMLElement) => { live.get(e)?.(); live.delete(e); redraw.delete(e); };
	return Object.assign(mount as Attach<GlassOptions>, { ready: Promise.resolve(true), set(next: Partial<GlassOptions>) { options = { ...options, ...next }; for (const f of redraw.values()) f(); }, step() {} });
}
