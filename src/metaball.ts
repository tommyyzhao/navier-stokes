import type { Attach } from './attach.ts';
import type { Embedded, Fluid } from './index.ts';
import { luminance, onDark, rgb } from './colour.ts';
import { Drops, outside, type Body, type Box, type Material } from './drops.ts';
import { isLarge, type Gpu, type Job } from './gpu.ts';
import source from './metaball.wgsl';
import type { Push } from './sim.ts';
import { letterMask } from './shape.ts';
import { point, release, settle } from './soft.ts';
import { Stage, attachable, direct, stageOf, still } from './stage.ts';

export type { Material } from './drops.ts';
export type { Attach } from './attach.ts';

export interface MetaballOptions {
	look?: 'glass' | 'mercury' | 'gel';
	/** How it moves. Defaults to mercury for the mercury look, water otherwise. */
	material?: Material;
	/** The surface reaches for the pointer, or shrinks from it. */
	pointer?: 'pull' | 'push' | false;
	/** How strongly it answers the pointer. */
	strength?: number;
	/** Pulled too far, the neck snaps and drops fly off. */
	breaks?: boolean;
	/** Fall of loose drops, CSS px/s². 0 lets them float. */
	gravity?: number;
	/** Tint, any CSS colour. */
	accent?: string;
	/** Dark glass. Default: when the text on it is light, or for liquid metal and dragged bodies when the page is dark. */
	dark?: boolean;
	/** Elements inside this one that are liquid instead of the element itself. Neighbours melt into each other. At most 12. */
	bodies?: string;
	/**
	 * Lets `bodies` be dragged about in the element, and thrown: they stretch, bend, wobble and bounce off its edges.
	 * A body that can have the focus also moves with the arrow keys.
	 */
	drag?: boolean;
	/** How far a thrown body glides: 1 is about its own length after a quick swipe, 0 leaves it where it is let go. */
	momentum?: number;
	/**
	 * What lies behind glass, as an element or a selector: a picture, or a canvas with another effect on it, which the bodies
	 * then stir. The glass bends it instead of being milky. Put it in the element, before the bodies.
	 */
	behind?: HTMLImageElement | HTMLCanvasElement | string | null;
	/** With `behind`: width of the curved rim in CSS px, how far it bends light as a multiple of that, and colour fringes, 0..1. As in `glass`. */
	rim?: number;
	bend?: number;
	fringe?: number;
	/** Minimum glass opacity behind a label, 0..1. */
	opacity?: number;
	/** Room for drops around the element, CSS px. */
	bleed?: number;
	/** An embedded fluid. Moving across the surface adds the accent dye. Dragging stirs the liquid by inertia. `fluid({ resolution: 48, detail: 96 })`. */
	inside?: Fluid;
	/** Presses the element's text into the metal, with the `mercury` look. */
	emboss?: boolean;
	/** Called when drops have come loose. */
	onbreak?: (drops: number) => void;
	/** Stop the clock. `step()` still works. */
	paused?: boolean;
	/** Upper bound on canvas pixels per CSS pixel. Defaults to the display density. */
	maxDpr?: number;
}

const LOOKS = { glass: 0, mercury: 1, gel: 2 }, MOST = 12, HEAD = 24, BODY = 28, DROPS = HEAD + MOST * BODY, FLOATS = DROPS + MOST * 8;
/** How firmly a body takes the fluid below it along, per second. */
const GRIP = 60;
const ACCENTS = { glass: '#4a8cff', mercury: '#dfe6f2', gel: '#2489f5' };

/** Everything a pointer can pull at, and which of it answers the event at hand. */
const reaching = new Set<Stage<any>>();
let asked: PointerEvent | undefined, answers: Stage<any> | undefined;

class MetaballStage extends Stage<MetaballOptions> {
	private drops!: Drops;
	private data = new Float32Array(FLOATS);
	private uniform!: GPUBuffer;
	private label!: GPUTexture;
	private inner?: Embedded;
	private filling?: Fluid;
	private blank!: GPUTexture;
	private elements: HTMLElement[] = [];
	private seenAt = 0;
	private dipped: Drops['pointer'] = null;
	/** The picture behind the glass, and what it was made from. */
	private scene!: GPUTexture;
	private drawn = '';
	private turn = 0;
	private heard?: HTMLImageElement;
	private latest?: Promise<void>;

	/** Room for the neck, and what is added on each side while drops are in the air: they fly far, and the canvas must not cut them off. */
	private get around() { return this.options.bleed ?? (this.free ? 0 : 56); }
	private wide = [0, 0, 0, 0];
	/** What `wide` was when the label was drawn. */
	private inked = this.wide;
	protected override get bleed() { return this.wide.map((w) => w + this.around); }
	/** Whether bodies can be dragged. */
	private get free() { return Boolean(this.options.drag && this.options.bodies); }
	private forces() {
		const o = this.options, { clientWidth: w, clientHeight: h } = this.canvas;
		return { room: this.free ? [w, h] as const : null, momentum: o.momentum ?? 1, material: o.material ?? (o.look === 'mercury' ? 'mercury' : 'water'), pointer: o.pointer ?? 'pull', strength: o.strength ?? 1, breaks: o.breaks ?? true, gravity: o.gravity ?? 0, reach: this.free ? 50 : Math.max(16, this.around - 6) } as const;
	}
	/** By the size at rest: while drops fly there is no time to wait for another shader. */
	protected override get large() { const [l, t, r, b] = this.wide, k = this.density; return Boolean(this.source) || isLarge(this.canvas.width - (l + r) * k, this.canvas.height - (t + b) * k); }
	private get self() { return !this.options.bodies; }
	private widen() {
		const { drops, wide, around, data } = this, on = !this.free && drops.free.length > 0;
		if (on === wide.some(Boolean)) return;
		// To the right and below no further than the page goes, or it would get scroll bars.
		const r = this.element.getBoundingClientRect(), page = document.documentElement, far = 240, fall = far + 0.25 * (this.options.gravity ?? 0);
		const next = on ? [far, far, page.clientWidth - r.right - around, page.scrollHeight - scrollY - r.bottom - around].map((x, i) => Math.floor(Math.max(0, Math.min(x, i === 3 ? fall : far)))) : [0, 0, 0, 0];
		this.wide = next;
		this.replace();
		drops.shift(next[0] - wide[0], next[1] - wide[1]);
		data[0] += next[0] + next[2] - wide[0] - wide[2]; data[1] += next[1] + next[3] - wide[1] - wide[3];
	}

	protected async build(gpu: Gpu) {
		const { device } = gpu, U = GPUBufferUsage;
		this.drops ??= new Drops(this.forces());
		this.inner = undefined; // an embedded simulation belongs to the previous device
		this.uniform = device.createBuffer({ size: FLOATS * 4, usage: U.UNIFORM | U.COPY_DST });
		this.blank = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
		this.texture(1, 1);
		this.drawn = '';
		await this.prepare();
	}
	protected clear() {
		this.uniform.destroy(); this.blank.destroy(); this.scene.destroy(); this.label?.destroy(); this.inner?.destroy();
		this.drops.bodies.forEach((b, i) => { b.soft.c.fill(0); this.sway(i, 0, 0); });
	}
	protected resized() { void this.prepare(); }
	protected changed() { void this.prepare(); }

	private texture(width: number, height: number) {
		const U = GPUTextureUsage;
		this.scene?.destroy();
		this.scene = this.gpu!.device.createTexture({ size: [width, height], format: this.source ? this.gpu!.format : 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT });
		this.shown.clear();
	}

	private get behind() {
		const { behind } = this.options;
		return typeof behind === 'string' ? [...this.element.querySelectorAll<HTMLElement>(behind), ...document.querySelectorAll<HTMLElement>(behind)].find((x) => x !== this.canvas) : behind;
	}
	/** Gets what is behind the glass. Its place on the canvas, CSS px. */
	private backdrop(): readonly number[] | null {
		const e = this.behind;
		if (!e) { this.watch(null); return null; }
		if (this.element.contains(e)) { if (getComputedStyle(e).position === 'static') this.style(e, 'position', 'relative'); this.style(e, 'z-index', '-2'); } // the glass is drawn at -1
		const live = e instanceof HTMLCanvasElement ? stageOf(e) : undefined, r = this.local(e.getBoundingClientRect()), place = [r.x, r.y, r.width, r.height];
		this.watch(live ?? null);
		if (live) return place;
		const [x, y] = e instanceof HTMLImageElement ? [e.naturalWidth, e.naturalHeight] : [(e as HTMLCanvasElement).width, (e as HTMLCanvasElement).height];
		if (!r.width || !r.height || !x || !y) return null; // milky until there is something to see through it
		const { objectFit: fit, objectPosition } = getComputedStyle(e);
		const [w, h] = [r.width, r.height].map((x) => Math.max(1, Math.min(4096, Math.round(x * this.density)))), key = [(e as HTMLImageElement).currentSrc, w, h, fit, objectPosition].join();
		if (key === this.drawn && e instanceof HTMLImageElement) return place;
		this.drawn = key;
		// ponytail: a plain canvas is read once per layout; copy it every frame if anyone puts glass on an animated one that is not ours.
		const c = new OffscreenCanvas(w, h).getContext('2d')!;
		const k = fit === 'cover' ? Math.max(w / x, h / y) : fit === 'contain' ? Math.min(w / x, h / y) : 0, [dw, dh] = k ? [x * k, y * k] : [w, h];
		c.imageSmoothingQuality = 'high';
		// Match the visible crop, including when different lenses sample
		// different regions of a single photograph.
		const [left, top] = objectPosition.includes('(') ? [] : objectPosition.split(' ');
		const inset = (pos: string, gap: number, scale: number) => pos?.endsWith('%') ? gap * parseFloat(pos) / 100 : pos?.endsWith('px') ? parseFloat(pos) * scale : gap / 2;
		c.drawImage(e as HTMLImageElement, inset(left, w - dw, w / r.width), inset(top, h - dh, h / r.height), dw, dh);
		this.texture(w, h);
		this.gpu!.device.queue.copyExternalImageToTexture({ source: c.canvas }, { texture: this.scene, premultipliedAlpha: true }, [w, h]);
		return place;
	}

	/** Reads the page and gets the shader for the look. When asked again meanwhile, the newest answer counts. */
	/** The button's own colour, if it has one. */
	private own() {
		const { style } = this.element, was = style.background;
		if (this.painter) style.background = ''; // cleared for the liquid
		const c = getComputedStyle(this.element).backgroundColor, [r, g, b, a = 1] = (c.match(/[\d.]+/g) ?? []).map(Number);
		style.background = was;
		return (this.tint = a > 0.5 && c.startsWith('rgb') && Math.max(r, g, b) - Math.min(r, g, b) > 40 ? c : this.painter ? this.tint : undefined);
	}
	private tint?: string;
	private prepare(): Promise<void> { return (this.latest = this.read(++this.turn)); }
	private async read(turn: number): Promise<void> {
		const { gpu, canvas, options: o, drops, behind } = this, { device } = gpu!;
		if (behind instanceof HTMLImageElement) {
			if (this.heard !== behind) behind.addEventListener('load', () => { if (this.behind === behind) void this.prepare(); }, { signal: this.stop.signal }); // another picture, or one that decode() did not wait for, as in Safari
			this.heard = behind;
			await behind.decode().catch(() => {});
		}
		if (this.gone) return;
		if (turn !== this.turn) return this.latest;
		this.elements = this.self ? [this.element] : [...this.element.querySelectorAll<HTMLElement>(o.bodies!)].slice(0, MOST);
		if (!this.self) for (const e of this.elements) { e.style.translate = ''; if (this.free) Object.assign(e.style, { transform: '' }); } // to see where the page puts them
		const { clientWidth: wide, clientHeight: high } = canvas;
		drops.forces = this.forces();
		drops.place(this.elements.map((e): Box => {
			const r = this.local(e.getBoundingClientRect()), radius = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, w = r.width / 2, h = r.height / 2;
			return { x: r.x + w, y: r.y + h, w, h, r: Math.max(2, Math.min(getComputedStyle(e).borderTopLeftRadius.endsWith('%') ? (radius / 100) * r.height : radius, w, h)) };
		}));
		if (this.free) for (const e of this.elements) for (const [k, v] of [['touch-action', 'none'], ['user-select', 'none'], ['-webkit-user-select', 'none'], ['cursor', 'grab'], ['outline', 'none']]) this.style(e, k, v); // the focus ring is drawn with the shape
		const look = o.look ?? 'glass', emboss = look === 'mercury' && (o.emboss ?? true) && !o.inside && Boolean(this.element.textContent?.trim());
		this.label?.destroy();
		this.inked = this.wide;
		const size: [number, number] = emboss ? [canvas.width, canvas.height] : [1, 1];
		this.label = device.createTexture({ size, format: 'rg8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
		if (emboss) device.queue.copyExternalImageToTexture({ source: letterMask(this.element, canvas, 1.65 * this.density) }, { texture: this.label, premultipliedAlpha: true }, size);
		this.shown.clear();
		const own = this.self ? this.own() : undefined;
		this.data.set([wide, high, this.density, Number(o.dark ?? (this.self && look !== 'mercury' ? luminance(rgb(getComputedStyle(this.element).color)) > 0.4 : onDark(this.element))), ...rgb(o.accent ?? own ?? ACCENTS[look]), Number(!o.accent && Boolean(own)), 0, 0, Number(emboss), this.self ? 0.01 : 26]);
		const place = look === 'glass' ? this.backdrop() : null;
		this.data.set([o.rim ?? 22, o.bend ?? 1.4, 0.34 * (o.fringe ?? 0.4), o.opacity ?? 0, ...(place ?? [0, 0, 1, 1])], 16);
		const [first] = drops.bodies;
		if (this.filling !== o.inside) {
			this.inner?.destroy();
			this.inner = undefined;
			this.filling = o.inside;
		}
		if (o.inside && first && !this.inner) this.inner = o.inside.embed(gpu!, Math.round(first.w * 2.24 * this.density), Math.round(first.h * 2.24 * this.density));
		const painter = gpu!.painter(this.large, source, [0, 1, 2, 3, 4], { LOOK: place ? 4 : o.inside ? 3 : LOOKS[look], DYE: Number(Boolean(o.inside)), SOFT: Number(this.free) });
		await Promise.all([painter.ready, this.inner?.ready]);
		if (this.gone) return;
		if (turn !== this.turn) return this.latest;
		// A new body can join a running group after its first build.
		if (this.self || this.free) for (const e of this.elements) for (const [k, v] of [['background', 'transparent'], ['border-color', 'transparent'], ['box-shadow', 'none'], ['backdrop-filter', 'none'], ['overflow', 'visible']]) this.style(e, k, v);
		this.style(this.element, '-webkit-text-fill-color', emboss ? 'transparent' : null);
		this.painter = painter;
		this.shown.clear();
		this.source?.wake(true); // it may have come to rest while the shader compiled, and nobody would ask for its picture again
		this.wake(true);
	}

	protected override listen(on: AddEventListenerOptions & { signal: AbortSignal }) {
		reaching.add(this); on.signal.addEventListener('abort', () => reaching.delete(this));
		addEventListener('pointermove', (e) => this.move(e), on);
		addEventListener('scroll', () => { if (this.drops.pointer) { this.drops.pointer = null; this.wake(); } }, { ...on, capture: true }); // the page moved away from under it
		addEventListener('pointerdown', (e) => {
			if (!this.seen) return;
			const { x, y } = this.at(e);
			if (this.free) this.hold(e, x, y);
			if (still() || !this.drops.press(x, y)) return;
			this.wake();
			direct();
		}, on);
		document.documentElement.addEventListener('pointerleave', () => { this.drops.pointer = null; this.wake(); }, on);
		for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (e) => { if (e.pointerType !== 'mouse') { this.drops.pointer = null; this.wake(); } }, on);
		if (this.self) this.element.addEventListener('keydown', (e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter') && !still()) { const { x, y } = this.drops.bodies[0]; this.drops.press(x, y); this.wake(); } }, on);
		if (this.options.drag) this.element.addEventListener('keydown', (e) => {
			const i = this.elements.indexOf(e.target as HTMLElement), way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
			if (i < 0 || !way || !this.free) return;
			e.preventDefault();
			const { c, v } = this.drops.bodies[i].soft;
			if (still()) { c[0] += way[0] * 24; c[1] += way[1] * 24; this.confine(i); } else { const go = Math.min(3000, 56 * this.drops.glide); v[0] += way[0] * go; v[1] += way[1] * go; } // the same way at any momentum
			this.wake(true);
		}, { signal: on.signal });
		for (const f of ['focusin', 'focusout'] as const) this.element.addEventListener(f, () => this.wake(true), on);
		const again = () => { if (this.painter) void this.prepare(); };
		addEventListener('resize', again, on);
		this.reread(again);
		document.fonts.addEventListener('loadingdone', again, on);
	}

	private at(e: PointerEvent) { const { x, y } = this.local({ x: e.clientX, y: e.clientY }); return { x, y }; }
	/** Follows a finger or a pressed button until it lets go. */
	private hold(e: PointerEvent, x: number, y: number) {
		const { drops } = this, target = e.target as Element;
		// What can be typed in keeps the pointer; a button or link is still clicked when it was not dragged.
		if (e.button || !this.element.contains(target) || target.closest('input, select, textarea, [contenteditable]')) return;
		const i = drops.hold(x, y);
		if (i < 0) return;
		const element = this.elements[i], done = new AbortController(), on = { signal: AbortSignal.any([done.signal, this.stop.signal]) }, { soft } = drops.bodies[i];
		const start = [soft.c[0] - x, soft.c[1] - y];
		let moved = false;
		element.style.cursor = 'grabbing';
		addEventListener('pointermove', (m) => {
			if (m.pointerId !== e.pointerId) return;
			const p = this.at(m), now = [p.x, p.y];
			if (!moved && Math.hypot(now[0] - x, now[1] - y) > 4) { moved = true; element.setPointerCapture(e.pointerId); } // not before, or a link inside would never be clicked
			if (soft.held) Object.assign(soft.held, { x: now[0], y: now[1], at: m.timeStamp });
			if (still()) { soft.c[0] = start[0] + now[0]; soft.c[1] = start[1] + now[1]; this.confine(i); }
			this.wake(still());
			if (!still()) direct();
		}, on);
		for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (u) => {
			if (u.pointerId !== e.pointerId) return;
			done.abort();
			release(soft);
			element.style.cursor = 'grab';
			if (moved) { const no = (c: Event) => { c.preventDefault(); c.stopPropagation(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, { capture: true })); }
			this.wake();
		}, on);
		this.wake();
	}
	/** Without motion there are no walls to bounce off, so a body is simply kept inside. */
	private confine(i: number) {
		const b = this.drops.bodies[i], { canvas: { clientWidth: w, clientHeight: h } } = this, { c } = b.soft;
		settle(b.soft);
		c[0] = Math.min(Math.max(c[0], b.w - b.hx), w - b.w - b.hx); c[1] = Math.min(Math.max(c[1], b.h - b.hy), h - b.h - b.hy);
		b.x = b.hx + c[0]; b.y = b.hy + c[1];
	}

	private nearest(e: PointerEvent) {
		if (e !== asked) { asked = e; let least = Infinity; for (const s of reaching) { if (!s.seen) continue; const r = s.element.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)); if (d < least) { least = d; answers = s; } } }
		return answers === this;
	}
	private move(e: PointerEvent) {
		if (!this.seen || this.options.pointer === false || still() || !this.drops) return;
		const { x, y } = this.at(e), { drops } = this, old = drops.pointer, dt = Math.max(1, e.timeStamp - this.seenAt) / 1000, w = this.canvas.clientWidth, h = this.canvas.clientHeight;
		this.seenAt = e.timeStamp;
		// One pointer pulls one thing: among neighbours the nearest, and nothing that is switched off.
		if (x < -40 || y < -40 || x > w + 40 || y > h + 40 || this.element.matches(':disabled') || !this.nearest(e)) { if (old) { drops.pointer = null; this.wake(); } return; }
		const ease = old && dt < 0.1 ? 0.5 : 1;
		drops.pointer = { x, y, vx: old && dt < 0.1 ? old.vx + ((x - old.x) / dt - old.vx) * ease : 0, vy: old && dt < 0.1 ? old.vy + ((y - old.y) / dt - old.vy) * ease : 0 };
		this.wake();
	}

	/** Moves what is written on a body along with it. */
	private sway(i: number, x: number, y: number) {
		const value = Math.abs(x) + Math.abs(y) < 0.05 ? '' : `${x.toFixed(2)}px ${y.toFixed(2)}px`;
		if (this.free) { // what is written on it leans and stretches as well
			const { w, h, soft: { c } } = this.drops.bodies[i], m = [1 + c[2] / w, c[3] / w, c[4] / h, 1 + c[5] / h].map((v) => v.toFixed(4)), e = this.elements[i].style, turn = m.join() === '1.0000,0.0000,0.0000,1.0000' ? '' : `matrix(${m}, 0, 0)`;
			if (e.transform !== turn) e.transform = turn;
		}
		for (const e of this.self ? [...this.element.children] : [this.elements[i]]) if (e !== this.canvas && e instanceof HTMLElement && e.style.translate !== value) e.style.translate = value;
	}

	solve(compute: () => GPUComputePassEncoder, dt: number): boolean {
		const { drops, data, options: o, inner } = this;
		if (!this.painter) return false;
		const moving = dt && drops.step(dt);
		if (dt) {
			if (drops.broken) { const n = drops.broken; drops.broken = 0; o.onbreak?.(n); }
			this.widen();
		} else if (still()) drops.rest();
		const { bodies, free, tip, pointer } = drops, [w, h] = data, { c = [] } = this.free ? bodies[0]?.soft ?? {} : {}, lean = Math.max(24, bodies[0]?.w ?? 0, bodies[0]?.h ?? 0), first = bodies[0];
		if (pointer && first) { data[8] = Math.max(-1.2, Math.min(1.2, (pointer.x - first.x) / lean)) * drops.hover; data[9] = -Math.max(-1.2, Math.min(1.2, (pointer.y - first.y) / lean)) * drops.hover; }
		const all = [...(tip.r > 0.05 && Math.abs(tip.k) > 0.05 ? [tip] : []), ...free];
		if (dt && this.source) this.stir(dt, all);
		new Uint32Array(data.buffer).set([bodies.length, Math.min(all.length, MOST)], 12);
		if (first) data.set([first.dx + (c[0] ?? 0) + this.wide[0] - this.inked[0], first.dy + (c[1] ?? 0) + this.wide[1] - this.inked[1]], 14);
		bodies.forEach((b, i) => {
			const R = Math.min(b.w, b.h), waves = b.a.reduce((s, x, m) => s + x * x + b.b[m] ** 2, 0);
			// Ripples and lost drops must not change how much liquid there is.
			data.set([b.x + b.dx, b.y + b.dy, b.w, b.h, ...b.a, ...b.b, b.r, -0.25 * R * waves - 0.52 * R * b.lost, Number(this.elements[i].matches(':focus-visible')), 0, ...b.soft.c.subarray(2)], HEAD + i * BODY);
			this.sway(i, b.dx + b.soft.c[0], b.dy + b.soft.c[1]);
		});
		all.slice(0, MOST).forEach((d, i) => {
			const fade = this.free ? 1 : Math.min(1, Math.max(0, Math.min(d.x, d.y, w - d.x, h - d.y) / 40)); // where the canvas does end, at the edge of the page, they shrink instead of being cut
			data.set([d.x, d.y, d.r * (d === tip ? 1 : fade), d.k, d === tip ? 0 : d.vx, d === tip ? 0 : d.vy, Number(drops.forces.material === 'mercury'), 0], DROPS + i * 8);
		});
		this.gpu!.device.queue.writeBuffer(this.uniform, 0, data);
		if (inner) {
			const pushes = dt && first ? this.slosh(first) : [];
			// Inject once per input sample. A held body already supplies inertia
			// through slosh, and a stationary pointer supplies no more dye.
			if (dt && pointer && pointer !== this.dipped && first) {
				this.dipped = pointer;
				const { x, y, vx, vy } = pointer, { w, h, soft } = first;
				if (!soft.held && outside(first, x, y)[0] <= 0) {
					const k = 1 / Math.max(h * 2.24, Math.hypot(vx, vy) / 4);
					pushes.push({
						at: [.5 + (x - first.x - first.dx) / (2.24 * w), .5 + (y - first.y - first.dy) / (2.24 * h)],
						velocity: [vx * k, vy * k], velocityBlend: .6, radius: .09,
						dye: rgb(o.accent ?? '#4a8cff').map((v) => v * .42) as [number, number, number]
					});
				}
			}
			inner.solve(compute(), dt, pushes);
		}
		if (dt && !moving && (!inner || inner.blank)) this.sleep();
		return true;
	}

	/** A fluid inside is left behind when its body speeds up and runs on when it slows down. At an even speed it feels nothing. */
	private slosh({ w, h, soft: { jerk: [x, y], held } }: Body): Push[] {
		const high = h * 2.24;
		if (!this.free || Math.hypot(x, y) < 4) return [];
		return [-0.5, 0.5].map((side) => ({ at: [0.5 + ((held?.s ?? 0) * 0.3 + side * 0.4) / 1.12, 0.5 + (side * h * 0.5) / high], velocity: [(-x / high) * (0.5 + side), (-y / high) * (0.5 - side)], radius: 0.16 * Math.sqrt(w / h) }));
	}
	/** What floats on a live fluid is a solid body in it: it pushes the fluid out of its way and leaves a wake, and at rest the fluid flows around it. */
	private stir(dt: number, drops: Drops['free']) {
		const to = this.source as (Stage<any> & { splat?(all: readonly Push[]): void }) | null, [x, y, w, h] = this.data.subarray(20, 24);
		if (!to?.splat || !w || !h) return;
		const all: Push[] = [], uv = ([i, j]: number[], dx = 0, dy = 0) => [(i + dx - x) / w, (j + dy - y) / h] as const;
		const push = (at: Push['at'], from: Push['at'], r: number, vx: number, vy: number) => {
			const speed = Math.hypot(vx, vy);
			if (speed < 4 && !to.running) return;
			all.push({ from, at, velocity: speed < 4 ? [0, 0] : [vx / h, vy / h], velocityBlend: GRIP * dt, amount: dt * 60 * Math.min(1, speed / 400), radius: r / Math.sqrt(w * h), solid: !to.options.warp });
		};
		for (const b of this.drops.bodies) {
			const { v } = b.soft, R = Math.min(b.w, b.h), s = 1 - R / b.w, t = 1 - R / b.h;
			push(uv(point(b, s, t), b.dx, b.dy), uv(point(b, -s, -t), b.dx, b.dy), R, v[0] + b.vx, v[1] + b.vy);
		}
		// Sweep the exposed tip and loose beads, including their flight back
		// to the lens. A pointer crossing bare water supplies no impulse.
		for (const d of drops) {
			if (d.k < 0 || d.r < 1 || this.drops.bodies.some(b => outside(b, d.x, d.y)[0] < -d.r)) continue;
			push(uv([d.x, d.y]), uv([d.x - dt * d.vx, d.y - dt * d.vy]), d.r, d.vx, d.vy);
		}
		if (all.length) to.splat(all);
	}

	override finish(encoder: GPUCommandEncoder, view: GPUTextureView) {
		const { source } = this, from = source?.fresh ? source.context!.getCurrentTexture() : null;
		if (from) {
			if (this.scene.width !== from.width || this.scene.height !== from.height || this.scene.format !== from.format) this.texture(from.width, from.height);
			encoder.copyTextureToTexture({ texture: from }, { texture: this.scene }, [from.width, from.height]);
		}
		super.finish(encoder, view);
	}

	protected override group(job: Job) {
		const inner = this.inner?.output ?? this.blank.createView();
		let group = this.shown.get(inner);
		if (!group) this.shown.set(inner, (group = job.bind({ 0: this.uniform, 1: this.gpu!.sampler, 2: inner, 3: this.label.createView(), 4: this.scene.createView() })));
		return group;
	}
}

/** Turns an element, or the elements in it that `bodies` picks, into liquid. The element's own background shows where WebGPU is missing. */
export function metaball(options: MetaballOptions = {}): Attach<MetaballOptions> {
	return attachable(MetaballStage, options, () => ({}));
}
