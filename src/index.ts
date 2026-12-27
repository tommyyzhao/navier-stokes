import type { Attach } from './attach.ts';
import type { Gpu } from './gpu.ts';
import { DEFAULTS, isDye, wheel, type Dye, type FluidOptions, type Resolved, type Splat, type Vec2 } from './options.ts';
import { resolve, type Shape } from './shape.ts';
import { rgb } from './colour.ts';
import { Sim, isHtml, isSharp, jets, stirs, veilOf, type Push } from './sim.ts';
import { Stage, attachable, direct, pace, render, still } from './stage.ts';
import { paintStill } from './still.ts';

export type { Background, Bursts, Dye, Edge, FluidGlass, FluidOptions, PointerOptions, Source, Splat, Stick, Vec2, Veil } from './options.ts';
export type { Shape } from './shape.ts';
export type { Attach } from './attach.ts';

export interface Fluid extends Attach<FluidOptions> {
	splat(...splats: Splat[]): void;
	/** Clears the picture and paints `splats` again. */
	reset(): void;
	/** @internal Runs it inside another effect. */
	embed(gpu: Gpu, width: number, height: number): Embedded;
}
/** @internal */
export type Embedded = Pick<Sim, 'ready' | 'solve' | 'output' | 'blank' | 'destroy'>;

class FluidStage extends Stage<FluidOptions> {
	private sim: Sim | null = null;
	private queue: Push[] = [];
	private pointer = new Map<number, { at: Vec2; from: Vec2; hue: number; pressed: boolean; raw?: number; ended?: boolean }>();
	/** Shapes that follow the page, as last drawn. */
	private outline = '';
	private scrolled = false;
	private settled?: ReturnType<typeof setTimeout>;
	/** Whether dye takes light away. */
	private ink = false;

	protected override scale(width: number, height: number) { return isSharp(this.options) ? 1 : Math.min(1, (this.options.detail || DEFAULTS.detail) / Math.min(width, height)); }
	protected override get over() { return Boolean(this.options.veil); }
	protected override fallback() { if (this.element === this.canvas) paintStill(this.canvas, this.resolved()); }

	protected async build(gpu: Gpu) {
		this.html();
		// Without motion the picture is one that was let run for a while, so a new look has to run again.
		this.sim = new Sim(gpu, this.resolved(), this.canvas.width, this.canvas.height, () => { if (still()) this.reset(); else this.wake(true); });
		do await this.sim.ready; while (this.sim.compiling && !this.gone); // a new size may need other shaders
		if (!this.gone) this.dress();
	}
	protected override first() {
		const early = this.queue;
		this.reset(true);
		this.queue.push(...early);
		// Start with the opening dye visible even if the next shader stalls the clock.
		return !this.options.paused && !still() && this.queue.length ? 1 / 60 : 0;
	}
	/** What the element itself has to change for the effect. */
	private dress() {
		const { shape, stick, splats, bursts, sources } = this.options;
		// Letters that dye only sticks to stay as they are unless some comes by itself: they would be missing until someone paints them.
		this.style(this.element, '-webkit-text-fill-color', shape === 'text' || (stick?.shape === 'text' && (splats || bursts || sources)) ? 'transparent' : null);
		if (this.options.pointer !== false && getComputedStyle(this.element).touchAction === 'auto') this.style(this.element, 'touch-action', 'pan-y'); // a finger moves the fluid sideways and the page up and down
	}
	protected clear() { this.sim?.destroy(); clearTimeout(this.settled); }
	protected resized() { this.changed(); }
	protected changed() {
		this.html();
		this.dress();
		this.sim?.set(this.resolved(), this.canvas.width, this.canvas.height);
	}

	/** The options with shapes that name parts of the page replaced by what those look like now. */
	private resolved(moving = false): Resolved {
		const o = this.options, one = (s: Shape | readonly Shape[] | undefined) => s && [s].flat().map((x) => resolve(x, this.element, this.canvas));
		const shape = one(o.shape ?? (typeof o.glass === 'object' ? 'box' : undefined)), obstacles = one(o.obstacles), stick = o.stick && { ...o.stick, shape: one(o.stick.shape)! };
		this.outline = JSON.stringify([shape, obstacles, stick]);
		// Behind a page's own content the page shows through; letters start out in the colour they had.
		const own = o.background === undefined && this.element !== this.canvas, letters = (own && o.shape === 'text' && getComputedStyle(this.element).color) || null; // '' outside the document
		this.ink = o.ink ?? Boolean(letters && rgb(letters).reduce((sum, c, i) => sum + c * [0.21, 0.72, 0.07][i], 0) > 0.3); // glowing dye would not show on light letters
		return { ...o, background: own ? letters : o.background, ink: this.ink, shape, obstacles, stick, moving };
	}
	/** Redraws shapes taken from the page when it has scrolled, reflowed or changed its text. */
	private follow() {
		if (!this.sim || this.gone) return;
		this.scrolled = false;
		const old = this.outline, next = this.resolved(true);
		if (this.outline === old) return;
		this.sim.set(next, this.canvas.width, this.canvas.height);
		this.wake(true);
		clearTimeout(this.settled);
		this.settled = setTimeout(() => this.changed(), 200);
	}

	/** Lets an element inside the canvas be laid out, clicked and drawn under the dye. */
	private html() {
		// Pictures that are still loading come in when they are there.
		for (const p of [this.options.background, veilOf(this.options.veil)?.cover]) if (p instanceof HTMLImageElement && !p.naturalWidth) p.addEventListener('load', () => { this.sim?.loadPictures(); this.wake(true); }, { once: true, signal: this.stop.signal });
		const { canvas, options: { background } } = this;
		if (!isHtml(background) || background.hasAttribute('drawable') || !canDrawHtml()) return;
		canvas.setAttribute('content', 'drawable');
		background.setAttribute('drawable', '');
		// It is drawn at canvas size, so it has to be laid out at canvas size for clicks to land where things look.
		Object.assign(background.style, { boxSizing: 'border-box', width: '100%', height: '100%' });
		(canvas as HTMLCanvasElement & { updateElementGeometry(e: Element, o: object): void }).updateElementGeometry(background, { canvasTransform: new DOMMatrix() });
		canvas.addEventListener('paint', () => {
			const now = this.options.background;
			if (isHtml(now) && this.sim?.drawHtml(now) && !this.running) render([this], 0);
		}, { signal: this.stop.signal });
	}

	protected override listen(on: AddEventListenerOptions & { signal: AbortSignal }) {
		// On the window, so a background still reacts under the page's content.
		// On Android the touch sample often arrives a frame ahead of the
		// corresponding pointermove. Consume each sample just once.
		if (pace) addEventListener('pointerrawupdate', (e) => this.move(e as PointerEvent, true), on);
		addEventListener('pointermove', (e) => this.move(e), on);
		addEventListener('pointerdown', (e) => this.press(e), on);
		addEventListener('pointerup', (e) => {
			// A whole swipe can arrive in one task. Consume its last segment once.
			const stroke = this.pointer.get(e.pointerId);
			if (stroke && (e.pointerType !== 'mouse' || this.follows === 'drag')) {
				if (stroke.from === stroke.at) this.pointer.delete(e.pointerId);
				else stroke.ended = true;
			}
		}, on);
		addEventListener('pointercancel', (e) => this.pointer.delete(e.pointerId), on);
		document.documentElement.addEventListener('pointerleave', () => this.pointer.clear(), on);
		let due = 0;
		const later = () => { due ||= requestAnimationFrame(() => { due = 0; this.follow(); }); };
		addEventListener('scroll', () => {
			const o = this.options;
			// A sleeping, unpainted backdrop has no visible walls. Defer the
			// layout reads, rasterisation and pressure rebuild until the next stroke.
			if (!this.running && this.sim?.blank && o.obstacles && !isSharp(o) && !o.palette) this.scrolled = true;
			else if (o.obstacles || o.shape || o.stick) later();
		}, { ...on, capture: true });
		addEventListener('resize', later, on);
		document.fonts.addEventListener('loadingdone', later, on);
		if (this.element === this.canvas) return;
		const text = new MutationObserver(later);
		text.observe(this.element, { subtree: true, characterData: true, childList: true });
		on.signal.addEventListener('abort', () => text.disconnect());
	}

	override wake(redraw = false) {
		if (this.scrolled) this.follow();
		super.wake(redraw);
	}

	private get follows() { const p = this.options.pointer ?? 'move'; return typeof p === 'object' ? p.on ?? 'move' : p; }
	private get brush() { const p = this.options.pointer; return typeof p === 'object' ? p : {}; }

	private move(e: PointerEvent, raw = false) {
		const on = this.follows;
		if (!this.seen || !on || !this.sim || this.options.paused || ((raw || on === 'drag') && !e.buttons) || still()) return;
		const old = this.pointer.get(e.pointerId);
		if (old?.raw && e.timeStamp <= old.raw && e.type === 'pointermove') return;
		const { exclude } = this.brush;
		if (exclude && (e.target as Element).closest?.(exclude)) { this.pointer.delete(e.pointerId); return; }
		const box = this.canvas.getBoundingClientRect();
		const at: Vec2 = [(e.clientX - box.x) / box.width, (e.clientY - box.y) / box.height];
		// A little margin lets strokes enter and leave cleanly.
		if (Math.abs(at[0] - 0.5) > 0.6 || Math.abs(at[1] - 0.5) > 0.6) { this.pointer.delete(e.pointerId); return; }
		if (!old || old.ended) { this.pointer.set(e.pointerId, { at, from: at, hue: this.sim.random('brush'), pressed: e.buttons > 0 }); return; }
		if (raw) old.raw = e.timeStamp;
		old.pressed = e.buttons > 0;
		old.at = at;
		this.wake();
		if (e.buttons) direct();
	}

	/** A press leaves a swirl, so a click does something you can see. Not on top of a control, which has its own answer. */
	private press(e: PointerEvent) {
		if (!this.seen || e.button || !this.sim || !this.follows || this.options.paused || still()) return;
		const before = this.pointer.get(e.pointerId);
		if (before) before.from = before.at; // a stroke starts here, not where the last one ended
		this.move(e);
		const s = this.pointer.get(e.pointerId);
		const control = (e.target as Element).closest?.('a, button, input, select, textarea, label, [contenteditable]');
		if (!s || this.options.warp || (control && control !== this.element)) return;
		const { radius = 0.035, force = 1, heat } = this.brush, turn = this.sim.random('brush') * 2 * Math.PI;
		s.from = s.at;
		this.queue.push({ at: s.at, velocity: [1.2 * force * Math.cos(turn), 1.2 * force * Math.sin(turn)], dye: this.colour(s.hue), heat, radius: radius * 1.6 });
		this.wake();
		direct();
	}
	/** What the pointer paints with, 0..1 through its colours. */
	private colour(hue: number) {
		const { dye } = this.brush, all = dye === undefined ? undefined : isDye(dye) ? [dye] : dye;
		return all ? all[Math.floor(hue * all.length)] ?? undefined : wheel(hue, this.ink, 0.4);
	}

	/** One stroke each towards where the pointers are. Direct strokes reach the contact point. Hover eases over uneven mouse reports. */
	private strokes(dt: number): Push[] {
		const o = this.brush, aspect = this.canvas.width / this.canvas.height, out: Push[] = [];
		for (const [id, s] of this.pointer) {
			if (s.ended) this.pointer.delete(id);
			const left = [s.at[0] - s.from[0], s.at[1] - s.from[1]], k = s.pressed || Math.hypot(...left) < 5e-4 ? 1 : 1 - Math.exp(-50 * dt), d: Vec2 = [left[0] * k, left[1] * k], length = Math.hypot(d[0] * aspect, d[1]);
			if (!length) continue;
			const from = s.from, to: Vec2 = k === 1 ? s.at : [from[0] + d[0], from[1] + d[1]];
			const stirs = o.hover !== undefined && !s.pressed, radius = o.radius ?? 0.035, force = stirs ? o.hover! : o.force ?? 1;
			// Dye by distance travelled, so slow and fast strokes and any frame rate paint alike. Covers and pictures give way with time instead: a quick pass only thins them.
			const amount = this.options.veil || this.options.warp ? dt * 60 * Math.min(1, length / 0.004) : Math.min(1, length / (radius * Math.sqrt(aspect)));
			s.hue = (s.hue + length * 0.15) % 1;
			out.push({ from, at: to, velocity: [(d[0] / dt) * aspect * force, (d[1] / dt) * force], velocityBlend: 1.2 * Math.min(1, dt * 60), dye: stirs ? undefined : this.colour(s.hue), amount, radius, heat: o.heat && o.heat * amount });
			s.from = to;
		}
		return out;
	}

	/** Takes in what happened since the last frame and moves the fluid. */
	solve(compute: () => GPUComputePassEncoder, dt: number): boolean {
		const { sim } = this;
		if (!sim || sim.compiling) return false;
		if (!dt) return sim.solve(compute(), 0);
		const pushes = [...this.queue.splice(0, 32), ...this.strokes(dt)];
		if (!this.queue.length && !pushes.some(stirs) && sim.blank) this.sleep();
		return sim.solve(compute(), dt, pushes);
	}
	override paint(compute: () => GPUComputePassEncoder, canvas: GPUTextureView) { this.sim!.paint(compute(), canvas); }
	override finish(encoder: GPUCommandEncoder, canvas: GPUTextureView) { this.sim!.finish(encoder, canvas); }

	splat(splats: readonly Splat[]) {
		this.queue.push(...splats);
		this.wake();
	}

	reset(opening = false) {
		if (!this.sim) return;
		this.sim.clear(still());
		if (!opening) this.pointer.clear();
		const { splats, bursts, sources, fill, background } = this.options;
		// A canvas that was told nothing opens with a few colours of its own instead of staying black.
		const hello = () => jets({ every: 0, count: 6, radius: .08, orbit: { r: .3, speed: 2 } }, 1, 0);
		this.queue = [...(splats ?? (bursts || sources || fill || background !== undefined || this.element !== this.canvas ? [] : hello()))];
		// Reduced motion gets one settled still instead of an animation.
		if (still() && (this.queue.length || sources?.length || bursts || fill || !this.sim.blank || this.options.particles || this.options.palette))
			for (let i = 0; i < 90; i++) this.step(1 / 60);
		this.wake(true);
	}
	protected override calm() { this.reset(); }
}

/** Whether `background` can be an element inside the canvas. Where it cannot, put the page content next to the canvas instead. */
export function canDrawHtml(): boolean {
	return typeof GPUQueue !== 'undefined' && 'drawElementImageToTexture' in GPUQueue.prototype;
}

/** Fluid on a canvas, or behind the content of any other element. */
export function fluid(options: FluidOptions = {}): Fluid {
	return attachable(FluidStage, options, (all) => ({
		splat(...splats: Splat[]) { for (const s of all) s.splat(splats); },
		reset() { for (const s of all) s.reset(); },
		embed: (gpu: Gpu, width: number, height: number) => new Sim(gpu, { ...options, embedded: true }, width, height)
	}));
}
