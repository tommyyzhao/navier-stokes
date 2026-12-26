import type { Attach } from './attach.ts';
import { compiling, gpu, isLarge, type Gpu, type Job } from './gpu.ts';

/** What runs on an element. Different kinds of effect can share one. */
const stages = new WeakMap<HTMLElement, Set<Stage<any>>>();
/** The first effect on an element. */
export const stageOf = (element: HTMLElement): Stage<any> | undefined => stages.get(element)?.values().next().value;
const awake = new Set<Stage<any>>();
const motion = () => matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => motion().matches;
let ticking = 0, last = 0;
/** Where compiling stops the page, effects are built one after another, so each shows as soon as it can: first those on screen. */
const line: { seen(): boolean; begin(): Promise<void> }[] = [];
let building = false;
async function build() {
	if (building) return;
	building = true;
	while (line.length) {
		await line.splice(Math.max(0, line.findIndex((x) => x.seen())), 1)[0].begin();
		await new Promise((r) => setTimeout(r, 30)); // lets the page draw one before the next stops it again
	}
	building = false;
}

/** One loop, one submit and one compute pass per frame for every effect on the page: each of those costs the browser more than a small fluid. */
function tick(now: number) {
	ticking = awake.size ? requestAnimationFrame(tick) : 0;
	const dt = Math.min(1 / 30, Math.max(1e-3, (now - last) / 1000));
	last = now;
	if (!compiling.stops || !compiling.count) render([...awake], dt);
}

export function render(all: readonly Stage<any>[], dt: number) {
	const stages = [...all].sort((a, b) => Number(Boolean(a.source)) - Number(Boolean(b.source))); // first what others look at
	for (const g of new Set(stages.map((s) => s.gpu!))) {
		const encoder = g.device.createCommandEncoder();
		let pass: GPUComputePassEncoder | undefined;
		const compute = () => (pass ??= encoder.beginComputePass()), ready = stages.filter((s) => s.gpu === g && s.solve(compute, dt));
		if (!ready.length) continue;
		const canvases = ready.map((s) => s.context!.getCurrentTexture().createView());
		for (const s of ready) s.fresh = true;
		ready.forEach((s, i) => s.paint(compute, canvases[i]));
		pass?.end();
		ready.forEach((s, i) => s.finish(encoder, canvases[i]));
		g.device.queue.submit([encoder.finish()]);
		for (const s of ready) s.fresh = false;
	}
}

/** One canvas on the page: its size, visibility, GPU and life. Effects fill in what is on it. */
export abstract class Stage<O extends { paused?: boolean }> {
	gpu: Gpu | null = null;
	context: GPUCanvasContext | null = null;
	readonly canvas: HTMLCanvasElement;
	/** True once it runs, which can be when someone scrolls there; false without WebGPU. */
	readonly ready: Promise<boolean>;
	/** The canvas of another effect that this one shows through itself, and the effect that looks at this one. */
	source: Stage<any> | null = null;
	private viewer: Stage<any> | null = null;
	/** Whether it is being drawn in the frame at hand. */
	fresh = false;
	protected readonly stop = new AbortController();
	protected gone = false;
	private seen = true;
	/** Its shaders and fields are being made, or are there. */
	private begun = false;
	/** It can be drawn, and its first frame has shown that. */
	private built = false;
	private tried = false;
	/** Called when the canvas first comes within a screen of the window. What nobody can see yet costs no memory and no shaders. */
	private arrive!: () => void;
	private near = new Promise<void>((resolve) => (this.arrive = resolve));
	private observers: { disconnect(): void }[] = [];
	private expiry?: ReturnType<typeof setTimeout>;
	/** Device pixels the canvas covers, when the browser tells. */
	private size?: readonly [number, number];
	private undo: { element?: HTMLElement; name?: string; run(): void }[] = [];
	/** Who attached it last. Only they can end it: Vue never tells the ones before that they are out. */
	private owner?: object;

	constructor(readonly element: HTMLElement, public options: O) {
		this.canvas = element instanceof HTMLCanvasElement ? element : this.insert(element);
		// Subclass fields exist only after this constructor returns.
		this.ready = Promise.resolve().then(() => this.start()).catch((error) => { console.error('navier-stokes:', error); this.restore(); this.fallback(); return false; });
	}

	/** Creates what is drawn, for a canvas that already has its size. */
	protected abstract build(gpu: Gpu): Promise<unknown>;
	/** It is about to be drawn for the first time. */
	protected first(): void {}
	/** The canvas has a new size. */
	protected abstract resized(): void;
	/** The settings changed. */
	protected abstract changed(): void;
	/** Frees what build() made. */
	protected abstract clear(): void;
	/** Advances by `dt` seconds, or not at all when it is 0. False when there is nothing to draw yet. */
	abstract solve(compute: () => GPUComputePassEncoder, dt: number): boolean;
	protected painter?: Job;
	/** What the painter reads. */
	protected readonly shown = new Map<unknown, GPUBindGroup>();
	protected group(_job: Job): GPUBindGroup { throw new Error('no painter'); }
	protected get large() { return Boolean(this.source) || isLarge(this.canvas.width, this.canvas.height); } // compute passes come first in a frame, and this must come after its source
	/** Paints a small canvas from the page's compute pass. */
	paint(compute: () => GPUComputePassEncoder, canvas: GPUTextureView): void {
		const job = this.painter;
		if (!(job?.pipeline instanceof GPUComputePipeline) || this.large) return;
		const pass = compute();
		pass.setPipeline(job.pipeline);
		pass.setBindGroup(0, this.group(job));
		pass.setBindGroup(1, job.onto(canvas));
		pass.dispatchWorkgroups(Math.ceil(this.canvas.width / 8), Math.ceil(this.canvas.height / 8));
	}
	/** Draws a large one, which then stays compressed in GPU memory. */
	finish(encoder: GPUCommandEncoder, view: GPUTextureView): void {
		const job = this.painter;
		if (!(job?.pipeline instanceof GPURenderPipeline)) return; // a small canvas can be drawn as well, until its own pipeline is there
		const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] });
		pass.setPipeline(job.pipeline);
		pass.setBindGroup(0, this.group(job));
		pass.draw(3);
		pass.end();
	}
	/** Canvas pixels per device pixel. */
	protected scale(_width: number, _height: number): number { return 1; }
	/** CSS pixels the canvas reaches past its element: on every side, or left, top, right and bottom. */
	protected get bleed(): number | readonly number[] { return 0; }
	/** Whether the canvas covers the element's content instead of lying behind it. */
	protected get over(): boolean { return false; }
	/** Reads the page again when what is written on the element changes. */
	protected reread(again: () => void) { const o = new MutationObserver(again); o.observe(this.element, { characterData: true, childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'class'] }); this.stop.signal.addEventListener('abort', () => o.disconnect()); }
	/** Listeners an effect needs; `signal` ends them. */
	protected listen(_on: AddEventListenerOptions & { signal: AbortSignal }): void {}
	/** Shown instead where WebGPU is missing. */
	protected fallback(): void {}
	/** Called when the reader asks for less motion, or no longer does. */
	protected calm(): void { this.wake(true); }

	/** Changes a style until the effect stops, or gives the element its own back when `value` is null. */
	protected style(element: HTMLElement, name: string, value: string | null) {
		const known = this.undo.findIndex((u) => u.element === element && u.name === name), old = element.style.getPropertyValue(name);
		if (value === null) { if (known >= 0) this.undo.splice(known, 1)[0].run(); return; }
		if (old === value) return;
		element.style.setProperty(name, value);
		if (known < 0) this.undo.push({ element, name, run: () => element.style.setProperty(name, old) });
	}
	/** Leaves the element as it was. */
	private restore() { for (const u of this.undo.splice(0).reverse()) u.run(); }

	private insert(element: HTMLElement) {
		const canvas = document.createElement('canvas');
		canvas.setAttribute('aria-hidden', 'true');
		this.style(element, 'isolation', 'isolate');
		element.prepend(canvas);
		this.undo.push({ run: () => canvas.remove() });
		return canvas;
	}

	/** Puts the canvas where `bleed` wants it, and gives it its pixels at once instead of when the browser reports the size. */
	protected replace() { this.place(); this.size = undefined; this.fit(); }
	private place() {
		if (this.canvas === this.element) return;
		if (['static', ''].includes(getComputedStyle(this.element).position)) this.style(this.element, 'position', 'relative'); // '' outside the document
		const b = this.bleed, [l, t, r, d] = typeof b === 'number' ? [b, b, b, b] : b;
		Object.assign(this.canvas.style, { position: 'absolute', left: `${-l}px`, top: `${-t}px`, width: `calc(100% + ${l + r}px)`, height: `calc(100% + ${t + d}px)`, maxWidth: 'none', pointerEvents: 'none', zIndex: this.over ? '1' : '-1' });
	}

	private async start(): Promise<boolean> {
		const g = await gpu(), { canvas } = this;
		if (this.gone) return false;
		// Without this a canvas that has no CSS size grows every time its pixel size is set.
		canvas.style.contain = 'size';
		canvas.style.containIntrinsicSize ||= `${canvas.width}px ${canvas.height}px`;
		if (!g) {
			this.element.dataset.fluid = 'unsupported';
			this.restore();
			this.fallback();
			return false;
		}
		this.gpu = g;
		this.place();
		this.context = canvas.getContext('webgpu')!;
		void g.device.lost.then(({ reason }) => {
			if (this.gone || reason === 'destroyed') return;
			awake.delete(this);
			this.gpu = null;
			this.built = this.tried = false;
			void this.start();
		});
		if (!this.observers.length) this.observe();
		await this.near;
		const begin = async () => {
			if (this.gone || this.gpu !== g) return;
			if (!this.begun) this.listen({ signal: this.stop.signal, passive: true });
			this.begun = true;
			this.fit();
			await this.build(g);
			if (this.gone || this.gpu !== g) return;
			this.built = true;
			this.configure();
			this.first();
			// All effects share one submit, and one that is wrong would blank the others. So its first frame is a test, on its own.
			g.device.pushErrorScope('validation');
			render([this], 0);
			const error = await g.device.popErrorScope().catch(() => null);
			if (this.gone || this.gpu !== g) return;
			if (error) { console.error('navier-stokes: this effect cannot be drawn.', error.message, this.element); this.built = false; return; }
			this.tried = true;
			this.element.dataset.fluid = 'running';
			this.wake(true);
		};
		await (compiling.stops ? new Promise<void>((done, fail) => { line.push({ seen: () => this.seen, begin: () => begin().then(done, fail) }); void build(); }) : begin());
		return !this.gone;
	}

	private observe() {
		const { canvas } = this;
		const size = new ResizeObserver(([entry]) => {
			const box = entry.devicePixelContentBoxSize?.[0];
			// With an emulated screen, as in DevTools' device mode, Chrome gives CSS pixels here. The size is then worked out in fit().
			const { width, height } = entry.contentRect, wrong = devicePixelRatio !== 1 && box && Math.abs(box.inlineSize - width) < 1 && Math.abs(box.blockSize - height) < 1;
			this.size = box && !wrong ? [box.inlineSize, box.blockSize] : undefined;
			if (this.gpu && this.fit() && this.begun) { this.resized(); this.wake(true); }
		});
		// In a task of its own: the browser may be in the middle of telling others their size, and reports an error when someone new asks then.
		setTimeout(() => { if (this.gone) return; try { size.observe(canvas, { box: 'device-pixel-content-box' }); } catch { size.observe(canvas); } });
		const sight = new IntersectionObserver((entries) => { this.seen = entries[entries.length - 1].isIntersecting; this.wake(); });
		sight.observe(canvas);
		const near = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { this.arrive(); near.disconnect(); } }, { rootMargin: '100% 0px' });
		near.observe(canvas);
		this.observers = [size, sight, near];
		motion().addEventListener('change', () => this.calm(), this.stop);
	}

	/** Matches the drawing buffer to the canvas's device pixels. True when it changed. */
	private fit(): boolean {
		const { canvas } = this, ratio = devicePixelRatio || 1, limit = this.gpu!.device.limits.maxTextureDimension2D;
		const [x, y] = this.size ?? [canvas.clientWidth * ratio, canvas.clientHeight * ratio], scale = this.scale(x, y);
		const [w, h] = [x, y].map((v) => Math.min(limit, Math.max(1, Math.round(v * scale))));
		if (canvas.width === w && canvas.height === h) return false;
		canvas.width = w;
		canvas.height = h;
		this.shown.clear();
		this.configure();
		return true;
	}
	private configure() {
		if (!this.built) return;
		const { gpu: g } = this, U = GPUTextureUsage;
		this.context!.configure({ device: g!.device, format: g!.format, alphaMode: 'premultiplied', usage: (this.large ? U.RENDER_ATTACHMENT : U.STORAGE_BINDING | U.RENDER_ATTACHMENT) | (this.viewer ? U.COPY_SRC : 0) });
	}
	/** Shows another effect's canvas, or none. */
	protected watch(at: Stage<any> | null) {
		if (this.source === at) return;
		if (this.source) this.source.viewer = null;
		this.source = at;
		if (at) { at.viewer = this; at.arrive(); at.configure(); at.wake(true); }
		if (!this.gone) { this.configure(); this.shown.clear(); }
	}

	/** A place on the page in the canvas's own CSS pixels, however the page scales or zooms it. */
	protected local(r: { x: number; y: number; width?: number; height?: number }): DOMRect { const f = this.canvas.getBoundingClientRect(), k = this.canvas.offsetWidth / (f.width || 1); return new DOMRect((r.x - f.x) * k, (r.y - f.y) * k, (r.width ?? 0) * k, (r.height ?? 0) * k); }
	/** Canvas pixels per CSS pixel. */
	protected get density() { return this.canvas.width / (this.canvas.clientWidth || 1); }

	/** Joins the page's loop when there is something to move and someone to see it. */
	wake(redraw = false) {
		if (!this.tried || this.gone) return;
		if (!this.seen || this.options.paused || still()) {
			awake.delete(this);
			if (redraw) render([this], 0);
			return;
		}
		awake.add(this);
		this.viewer?.wake();
		if (!ticking) { last = performance.now(); ticking = requestAnimationFrame(tick); }
	}
	/** Leaves the loop until something happens. */
	protected sleep() { if (!this.source?.running) awake.delete(this); }
	get running() { return awake.has(this); }

	set(options: O) {
		this.options = options;
		if (!this.gpu) { if (this.element.dataset.fluid === 'unsupported') this.fallback(); return; }
		this.place();
		this.fit();
		if (!this.begun) return;
		this.changed();
		this.wake(true);
	}

	step(seconds: number) { if (this.built) render([this], seconds); }

	/** Frameworks often unmount and remount the same element in one go, so give it a moment to come back. */
	release(by: object) { if (this.owner === by) this.expiry = setTimeout(() => this.destroy()); }
	keep(by: object) { this.owner = by; clearTimeout(this.expiry); }

	private destroy() {
		this.gone = true;
		awake.delete(this);
		stages.get(this.element)?.delete(this);
		this.stop.abort();
		for (const o of this.observers) o.disconnect();
		this.watch(null);
		if (this.begun) this.clear();
		this.arrive(); // lets go of a start that is still waiting
		this.context?.unconfigure();
		this.restore();
		delete this.element.dataset.fluid;
	}
}

/** Turns a kind of stage into a function that can be attached to elements, detached and attached again. `extra` gets the stages it runs. */
export function attachable<O extends { paused?: boolean }, S extends Stage<O>, X extends object>(Kind: new (element: HTMLElement, options: O) => S, options: O, extra: (all: ReadonlySet<S>) => X): Attach<O> & X {
	const all = new Set<S>();
	let latest: S | undefined, settle!: (ok: boolean) => void;
	const ready = new Promise<boolean>((resolve) => (settle = resolve));
	const release = (s: S) => { if (all.delete(s)) s.release(all); };
	const mount = (element: HTMLElement | null) => {
		if (!element) { if (latest) release(latest); return; } // React 18 and Vue say goodbye this way
		const there = stages.get(element) ?? new Set(), known = [...there].find((s) => s instanceof Kind) as S | undefined, mine = known ?? new Kind(element, options);
		if (known) known.set(options);
		stages.set(element, there.add(mine));
		all.add(mine); mine.keep(all);
		latest = mine;
		void mine.ready.then((ok) => { if (all.has(mine)) settle(ok); }); // one that was taken away before it started says nothing
		return () => release(mine);
	};
	return Object.assign(mount as Attach<O>, {
		ready,
		set(next: Partial<O>) { options = { ...options, ...next }; for (const s of all) s.set(options); },
		step(seconds = 1 / 60) { for (const s of all) s.step(seconds); },
		...extra(all)
	});
}
