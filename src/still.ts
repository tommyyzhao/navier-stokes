import { rgb } from './colour.ts';
import { DEFAULTS, isDye, wheel, type Dye, type Resolved } from './options.ts';
import { rasterize } from './shape.ts';
import { isHtml } from './sim.ts';

type Blob = [x: number, y: number, radius: number, dye: Dye, strength?: number];

/** One picture in the spirit of a look, for browsers without WebGPU: soft clouds of its dyes, inside its shape. */
export function paintStill(canvas: HTMLCanvasElement, o: Resolved) {
	const c = canvas.getContext('2d'), ratio = devicePixelRatio || 1;
	if (!c || !canvas.clientWidth || !canvas.clientHeight) return;
	const w = (canvas.width = Math.round(canvas.clientWidth * ratio)), h = (canvas.height = Math.round(canvas.clientHeight * ratio)), size = Math.sqrt(w * h), { palette, background: back = DEFAULTS.background } = o;
	const css = (d: Dye, alpha: number) => `rgb(${rgb(d).map((x) => Math.min(255, Math.round(x * 255))).join(' ')} / ${alpha})`;
	let s = (o.seed ?? 7) + 1;
	const random = () => ((s = (s * 48271) % 2147483647) / 2147483647), blobs: Blob[] = [];
	const colours = o.fill && (palette?.colors ?? o.fill.colors), flows = o.open || o.wind;
	if (colours) for (let i = 0; i < 26; i++) blobs.push([random(), random(), h * (0.25 + 0.4 * random()), colours[i % colours.length]]);
	for (const { at: [x, y], dye, radius = 0.035 } of o.splats ?? []) if (dye) blobs.push([x, y, size * radius * 4, dye]);
	for (const { at: [x, y], from = [x, y], dye, radius = 0.035 } of o.sources ?? []) {
		if (!dye) continue;
		const all = isDye(dye) ? [dye as Dye] : (dye as readonly Dye[]), mid = (y + from[1]) / 2;
		if (palette) palette.colors.forEach((d, i, { length: n }) => blobs.push([(x + from[0]) / 2, mid - 0.1 * (n - i), h * 0.09 * (n - i), d]));
		else if (flows) for (let i = 0, n = o.shape ? 18 : 90; i <= n; i++) blobs.push([i / n, mid + (o.shape ? 0.7 * (random() - 0.5) : 0.03 * Math.sin(i / 7)), o.shape ? h * (0.2 + 0.3 * random()) : h * 0.07, all[i % all.length], (o.shape ? 1 : 0.3) * (1 - i / n / 1.2)]);
		else blobs.push([x, mid, size * radius * 4, all[0]]);
	}
	const b = o.bursts;
	if (b && blobs.length < 9) for (let i = 0; i < (o.shape ? 16 : 9); i++) blobs.push([random(), random(), size * Math.max(o.shape ? 0.09 : 0, b.radius ?? 0.035) * (2.5 + 2 * random()), b.dyes?.length ? b.dyes[i % b.dyes.length] : wheel(random())]);

	if (typeof back === 'string') { c.fillStyle = back; c.fillRect(0, 0, w, h); }
	else if (back && !isHtml(back)) {
		const [x, y] = back instanceof HTMLImageElement ? [back.naturalWidth, back.naturalHeight] : [back.width, back.height], k = Math.max(w / x, h / y);
		if (x && y) c.drawImage(back, (w - x * k) / 2, (h - y * k) / 2, x * k, y * k);
	}
	if (palette && !blobs.length) { // coloured by speed: slow at the ends
		const g = c.createLinearGradient(0, 0, w, 0), n = palette.colors.length;
		palette.colors.forEach((d, i) => { g.addColorStop(i / n / 2, css(d, 1)); g.addColorStop(1 - i / n / 2, css(d, 1)); });
		c.fillStyle = g; c.fillRect(0, 0, w, h);
	}
	c.globalCompositeOperation = colours || palette ? 'source-over' : o.ink ? 'multiply' : 'screen';
	for (const [x, y, r, dye, strength = 1] of blobs) {
		const g = c.createRadialGradient(x * w, y * h, 0, x * w, y * h, r);
		for (const [at, a] of [[0, 0.9], [0.35, 0.62], [0.7, 0.18], [1, 0]]) g.addColorStop(at, css(dye, a * strength));
		c.fillStyle = g; c.fillRect(x * w - r, y * h - r, 2 * r, 2 * r);
	}
	if (o.shape || o.obstacles) { c.globalCompositeOperation = 'destination-in'; c.drawImage(rasterize(w, h, o.shape, o.obstacles, null), 0, 0); }
	if (o.obstacleColor) { c.globalCompositeOperation = 'destination-over'; c.fillStyle = o.obstacleColor; c.fillRect(0, 0, w, h); }
	c.globalCompositeOperation = 'source-over';
}
