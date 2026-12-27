/** Positions are 0..1 from the top-left. Radii are fractions of the canvas height. */
export type Shape = 'box' | 'text' | ({ invert?: boolean } & (
	| { type: 'circle'; x?: number; y?: number; r: number; inner?: number }
	| { type: 'rect'; x: number; y: number; w: number; h: number; radius?: number; /** Stands for an element, which hides its edge. */ page?: boolean }
	| { type: 'path'; d: string; viewBox?: [number, number, number, number]; fit?: 'contain' | 'cover' | 'fill'; rule?: CanvasFillRule; dx?: number; dy?: number }
	| { type: 'text'; text: string; font?: string; size?: number; x?: number; y?: number }
	/** A part of the page, given as an element or a selector, `pad` CSS pixels larger on every side. Follows it as it moves. */
	| { type: 'element'; element: Element | string; pad?: number }
	/** Lines of text at measured places, in CSS pixels. */
	| { type: 'lines'; way: CanvasDirection; font: string; spacing: string; width: number; lines: readonly (readonly [text: string, x: number, y: number])[] }
));
type Plain = Exclude<Shape, string>;
export type Shapes = Shape | readonly Shape[] | null | undefined;
const list = (s: Shapes): readonly Plain[] => (!s ? [] : Array.isArray(s) ? s : [s]).filter((x): x is Plain => typeof x !== 'string');

const WHOLE: readonly Plain[] = [{ type: 'rect', x: 0, y: 0, w: 1, h: 1 }];

function trace(c: OffscreenCanvasRenderingContext2D, s: Plain, w: number, h: number) {
	c.save();
	c.beginPath();
	if (s.invert) c.rect(0, 0, w, h);
	const rule = s.invert ? 'evenodd' : undefined;
	if (s.type === 'circle') {
		const x = (s.x ?? 0.5) * w, y = (s.y ?? 0.5) * h;
		c.arc(x, y, s.r * h, 0, 7);
		if (s.inner) { c.closePath(); c.moveTo(x + s.inner * h, y); c.arc(x, y, s.inner * h, 0, 7); }
		c.fill('evenodd');
	} else if (s.type === 'rect') {
		c.roundRect(s.x * w, s.y * h, s.w * w, s.h * h, (s.radius ?? 0) * h);
		c.fill(rule);
	} else if (s.type === 'path') {
		const [vx, vy, vw, vh] = s.viewBox ?? [0, 0, 100, 100];
		let sx = w / vw, sy = h / vh;
		if (s.fit !== 'fill') sx = sy = s.fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
		const path = new Path2D();
		if (s.invert) path.rect(0, 0, w, h);
		path.addPath(new Path2D(s.d), new DOMMatrix([sx, 0, 0, sy, (w - vw * sx) / 2 - vx * sx + (s.dx ?? 0) * w, (h - vh * sy) / 2 - vy * sy + (s.dy ?? 0) * h]));
		c.fill(path, s.invert ? 'evenodd' : s.rule);
	} else if (s.type === 'lines') {
		drawLines(c, s);
	} else if (s.type === 'text') {
		if (s.invert) { c.fill(); c.globalCompositeOperation = 'destination-out'; }
		c.font = (s.font ?? 'bold 1px sans-serif').replace(/[\d.]+(px|r?em|%)/, `${(s.size ?? 0.8) * h}px`);
		c.textAlign = 'center';
		c.textBaseline = 'middle';
		// Shrink long text to fit instead of clipping it.
		const fit = Math.min(1, (w * 0.96) / c.measureText(s.text).width);
		c.translate((s.x ?? 0.5) * w, (s.y ?? 0.5) * h);
		c.scale(fit, fit);
		c.fillText(s.text, 0, 0);
	}
	c.restore();
}

/** Replaces shapes that stand for parts of the page by where those are on the canvas right now. */
export function resolve(s: Shape, host: Element, canvas: Element): Shape {
	if (typeof s !== 'string' && s.type !== 'element') return s;
	const frame = canvas.getBoundingClientRect();
	if (s === 'text') return lines(host, frame);
	const found = s === 'box' ? host : typeof s.element === 'string' ? document.querySelector(s.element) : s.element, pad = s === 'box' ? 0 : s.pad ?? 0;
	if (!found) return { type: 'rect', x: 0, y: 0, w: 0, h: 0 };
	// The drawing buffer covers the padding box. A native border must not
	// move the glass bevel beyond the drawable edge.
	const r = s === 'box' ? frame : found.getBoundingClientRect(), radius = Math.min((parseFloat(getComputedStyle(found).borderTopLeftRadius) || 0), r.width / 2, r.height / 2) + pad;
	return { type: 'rect', page: true, x: (r.x - pad - frame.x) / frame.width, y: (r.y - pad - frame.y) / frame.height, w: (r.width + 2 * pad) / frame.width, h: (r.height + 2 * pad) / frame.height, radius: radius / frame.height, invert: s === 'box' ? undefined : s.invert };
}

/** The element's own text where the browser laid it out, one entry per line. */
function lines(host: Element, frame: DOMRect): Extract<Plain, { type: 'lines' }> {
	const style = getComputedStyle(host), out: [string, number, number][] = [], c = new OffscreenCanvas(1, 1).getContext('2d')!, range = document.createRange();
	// ponytail: one font for the whole element, no vertical text; mark up differently styled parts as elements of their own.
	const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, spacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
	Object.assign(c, { font, letterSpacing: spacing });
	const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = c.measureText('x'), walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		const text = node.textContent!;
		let top = NaN;
		for (let i = 0; i < text.length; ) {
			const char = String.fromCodePoint(text.codePointAt(i)!);
			range.setStart(node, i); range.setEnd(node, (i += char.length));
			const r = range.getClientRects()[0];
			if (!r || (!r.width && !char.trim())) continue;
			const shown = style.textTransform === 'uppercase' ? char.toUpperCase() : style.textTransform === 'lowercase' ? char.toLowerCase() : char;
			if (Math.abs(r.top - top) < 1) { const line = out[out.length - 1]; line[0] += shown; line[1] = Math.min(line[1], r.left - frame.left); }
			else out.push([shown, r.left - frame.left, r.top - frame.top + (r.height - up - down) / 2 + up]);
			top = r.top;
		}
	}
	return { type: 'lines', way: (style.direction || 'inherit') as CanvasDirection, font, spacing, width: frame.width, lines: out };
}

function drawLines(c: OffscreenCanvasRenderingContext2D, s: ReturnType<typeof lines>) {
	c.scale(c.canvas.width / s.width, c.canvas.width / s.width);
	Object.assign(c, { font: s.font, letterSpacing: s.spacing, direction: s.way, textAlign: 'left' });
	for (const [text, x, y] of s.lines) c.fillText(text, x, y);
}

/** Enamel and engraving need coverage in red and blurred relief in green.
 * Reuse the coverage for the shadow instead of drawing the text twice. */
export function letterMask(host: HTMLElement, canvas: HTMLCanvasElement, blur: number) {
	const { width, height } = canvas, mask = new OffscreenCanvas(width, height), c = mask.getContext('2d')!;
	c.fillStyle = '#f00';
	drawLines(c, lines(host, canvas.getBoundingClientRect()));
	c.resetTransform();
	Object.assign(c, { globalCompositeOperation: 'lighter', shadowColor: '#0f0', shadowBlur: blur, shadowOffsetX: width });
	c.drawImage(mask, -width, 0);
	return mask;
}

/** Three grey pictures in one: red = where fluid may be, green = `marks`, blurred over `soft` pixels, blue = red blurred over `blur` pixels, for a glass rim. */
export function rasterize(w: number, h: number, shape: Shapes, obstacles: Shapes, marks: Shapes, { blur = 0, soft = 0, read = false } = {}): OffscreenCanvas {
	const layer = (shapes: readonly Plain[], colour: string) => {
		const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: read })!;
		c.fillStyle = colour;
		for (const s of shapes) trace(c, s, w, h);
		return c;
	};
	const inside = list(shape), solid = list(obstacles), c = layer(inside.length ? inside : WHOLE, '#f00');
	if (solid.length) {
		c.globalCompositeOperation = 'destination-out';
		c.drawImage(layer(solid, '#000').canvas, 0, 0);
	}
	c.globalCompositeOperation = 'lighter';
	const shade = (shapes: readonly Plain[], colour: string, by: number) => { // a shadow is the one blur every browser's canvas has
		Object.assign(c, { shadowColor: colour, shadowBlur: by, shadowOffsetX: w });
		c.drawImage(layer(shapes, '#000').canvas, -w, 0);
	};
	if (marks && !soft) c.drawImage(layer(list(marks), '#0f0').canvas, 0, 0);
	if (marks && soft) shade(list(marks), '#0f0', soft);
	if (blur) shade(inside.length ? inside : WHOLE, '#00f', blur);
	return c.canvas as OffscreenCanvas;
}
