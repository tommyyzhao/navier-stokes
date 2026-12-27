import type { Attach } from './attach.ts';
import { behind, linear, rgb } from './colour.ts';
import type { Gpu, Job } from './gpu.ts';
import source from './ink.wgsl';
import { RGB, absorbs, bands, light } from './pigments.ts';
import { rasterize, resolve } from './shape.ts';
import { Stage, attachable, direct, still } from './stage.ts';

export type { Attach } from './attach.ts';

export interface InkOptions {
	/** Colour of the paper. Default: the element's own background, or a warm white. */
	paper?: string;
	/** Up to four paints. */
	pigments?: readonly string[];
	/** `size` is the radius in CSS px, `water` how loaded the brush is, `pigment` which paint; without it the paint changes after every pause. */
	brush?: { size?: number; water?: number; pigment?: number };
	/** Selects elements inside this one that stay dry. Water gathers around them when they get focus. */
	dry?: string;
	/** Starts with a painted stroke and a bloom. Default true. */
	wash?: boolean;
	seed?: number;
	/** Stop the clock. `step()` still works. */
	paused?: boolean;
	/** Upper bound on canvas pixels per CSS pixel. Defaults to the display density. */
	maxDpr?: number;
}
/** A touch of the brush, in CSS px from the element's top left corner. */
export interface Dab { x: number; y: number; to?: readonly [x: number, y: number]; radius: number; pigment: number; amount?: number; water?: number; hard?: number; drag?: readonly [x: number, y: number]; /** Steps of 1/60 s to wait. */ delay?: number }
export interface Ink extends Attach<InkOptions> {
	dab(...dabs: Dab[]): void;
	/** A clean sheet. */
	reset(): void;
}

const PIGMENTS = ['#2549a8', '#e7b112', '#b8325a', '#2e8a5a'], STROKES = 108, FLOATS = STROKES + 512, STEP = 1 / 60, EVAPORATES = 0.0028;

function random(seed: number) { let s = (seed * 2654435761) % 2147483647 || 1; return () => (s = (s * 48271) % 2147483647) / 2147483647; }

/** A stroke and a bloom for the first presentation only. */
function opening(w: number, h: number, count: number, seed: number): Dab[] {
	const r = random(seed + 1), phase = r() * 6.28, high = 0.62 + 0.2 * r(), tilt = 0.08 + 0.12 * r(), size = Math.min(1, Math.max(0.4, Math.min(w, h * 1.6) / 900)), n = 40, out: Dab[] = [];
	const at = (t: number): [number, number] => [w * (0.1 + 0.8 * t), h * (high + 0.1 * Math.sin(t * 5.2 + phase) - tilt * t)];
	for (let i = 0; i < n; i++) {
		const press = Math.sin(Math.PI * Math.min(1, (i / n) * 1.15)) * 0.75 + 0.2, [x, y] = at(i / n), radius = (8 + 20 * press) * size, much = Math.min((0.8 * w) / n, 2 * radius) / (5 * size);
		out.push({ x, y, to: at((i + 1) / n), radius, water: (0.12 + 0.12 * press) * much, amount: 0.05 * press * much, pigment: 0, drag: [2.2, 0], hard: 0.55 });
	}
	const x = w * (0.2 + 0.6 * r()), y = h * (0.3 + 0.4 * r()), big = Math.max(30, Math.min(w, h) * (0.18 + 0.06 * r())), pigment = Math.min(1, count - 1);
	out.push({ x, y, radius: big * 0.55, water: 0.8, amount: 0.08, pigment, hard: 0.3, delay: 20 });
	for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + r() * 0.6, d = big * (0.35 + r() * 0.3); out.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, radius: big * (0.3 + r() * 0.2), water: 0.55, amount: 0.056, pigment, hard: 0.3, delay: 20 }); }
	return out;
}

class InkStage extends Stage<InkOptions> {
	private data = new Float32Array(FLOATS);
	/** Settings and picture of this step and of the last, so that the next step need not wait until this one is drawn. */
	private uniforms: GPUBuffer[] = [];
	private state: GPUTexture[][] = [];
	private films: GPUTexture[] = [];
	private sheet!: GPUTexture;
	private small!: GPUTexture;
	/** Pressure, only ever a first guess for the next step. */
	private guess!: GPUBuffer;
	private jobs!: { press: Job; wash: Job };
	private groups: GPUBindGroup[] = [];
	private flip = 0;
	private due: Dab[] = [];
	private firstSheet = true;
	/** Steps until everything has dried. */
	private wet = 0;
	private time = 0;
	private tick = 0;
	/** Steps that have to draw all of the sheet: one for each picture. */
	private dirty = 2;
	private boxes = '';
	private brushes = new Map<number, { x: number; y: number }>();
	private pan = 0;
	private last = 0;

	private get paints() { return (this.options.pigments?.length ? this.options.pigments : PIGMENTS).slice(0, 4); }

	protected async build(gpu: Gpu) {
		if (getComputedStyle(this.element).touchAction === 'auto') this.style(this.element, 'touch-action', 'pinch-zoom'); // a finger paints; give the element `pan-y` to let it scroll the page as well
		this.uniforms = [0, 1].map(() => gpu.device.createBuffer({ size: FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
		const press = gpu.job(source, 'press', [0, 1, 6, 11]), wash = gpu.job(source, 'wash', [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 13]);
		await Promise.all([press.ready, wash.ready, this.picture().ready]);
		if (this.gone || this.gpu !== gpu) return;
		this.jobs = { press, wash };
		this.reset(this.firstSheet && this.options.wash !== false);
	}
	protected clear() { for (const t of [...this.uniforms, ...this.state.flat(), ...this.films, this.sheet, this.small, this.guess]) t?.destroy(); }
	protected changed() { this.resized(); }
	/** The shader that draws the paper at its size. The one before keeps drawing until it is there. */
	private picture() {
		const job = this.gpu!.painter(this.large, source, [0, 1, 5, 12]);
		void job.ready.then(() => { if (job !== this.painter) { this.painter = job; this.shown.clear(); this.dirty = 2; this.wake(true); } });
		return job;
	}

	/** Reads the page, and makes paper and fields for its size. What is painted stays where it is. */
	protected resized() {
		if (!this.jobs) return;
		void this.picture();
		const { gpu, canvas, element, options: o, data, paints } = this, { device } = gpu!, w = canvas.clientWidth, h = canvas.clientHeight, cell = Math.max(3, Math.max(w, h) / 512), grid: [number, number] = [Math.max(8, Math.round(w / cell)), Math.max(8, Math.round(h / cell))];
		const own = getComputedStyle(element).backgroundColor, paper = rgb(o.paper ?? (/, 0\)$|^transparent$/.test(own) ? '#f4ecdc' : own)), rough = bands(paper), white = light(rough), paperLight = linear(paper);
		data.set([w, h, ...grid, (o.seed ?? 1) % 97, 0, 0, 0, ...paperLight, 0, ...rough]);
		paints.forEach((p, i) => data.set(absorbs(rgb(p)), 24 + i * 12));
		// Bare paper must come out as exactly the colour asked for.
		RGB.forEach((row, i) => data.set(row.map((x) => (x * paperLight[i]) / white[i]), 72 + i * 12));
		for (const u of this.uniforms) device.queue.writeBuffer(u, 0, data);
		const T = GPUTextureUsage, make = (size: number[], format: GPUTextureFormat) => device.createTexture({ size, format, usage: T.TEXTURE_BINDING | T.STORAGE_BINDING | T.COPY_SRC | T.COPY_DST });
		const dry = o.dry ? [...element.querySelectorAll(o.dry)].map((e) => resolve({ type: 'element', element: e }, element, canvas)) : [], boxes = JSON.stringify([dry, canvas.width, canvas.height, ...grid, data[4]]);
		if (boxes === this.boxes) return void (this.dirty = 2);
		const old = this.state[this.flip], encoder = device.createCommandEncoder();
		if (!old || old[0].width !== grid[0] || old[0].height !== grid[1]) {
			const next = [0, 1].map(() => [0, 1, 2].map(() => make(grid, 'rgba16float')));
			old?.forEach((t, i) => encoder.copyTextureToTexture({ texture: t }, { texture: next[0][i] }, [Math.min(t.width, grid[0]), Math.min(t.height, grid[1])]));
			for (const t of this.films) t.destroy();
			this.films = [0, 1].map(() => make(grid, 'rgba16float'));
			this.guess?.destroy();
			this.guess = device.createBuffer({ size: grid[0] * grid[1] * 8, usage: GPUBufferUsage.STORAGE });
			for (const t of this.state.flat()) device.queue.onSubmittedWorkDone().then(() => t.destroy());
			this.state = next; this.flip = 0; this.wet = Math.max(this.wet, 2);
		}
		this.boxes = boxes;
		this.sheet?.destroy(); this.small?.destroy();
		this.sheet = make([canvas.width, canvas.height], 'rgba8unorm'); this.small = make(grid, 'rgba8unorm');
		const mask = device.createTexture({ size: [canvas.width, canvas.height], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
		device.queue.copyExternalImageToTexture({ source: rasterize(canvas.width, canvas.height, null, dry, null) }, { texture: mask, premultipliedAlpha: true }, [canvas.width, canvas.height]);
		const pass = encoder.beginComputePass();
		pass.setPipeline(this.jobs.press.pipeline as GPUComputePipeline);
		for (const t of [this.sheet, this.small]) { pass.setBindGroup(0, this.jobs.press.bind({ 0: this.uniforms[0], 1: gpu!.sampler, 6: mask.createView(), 11: t.createView() })); pass.dispatchWorkgroups(Math.ceil(t.width / 8), Math.ceil(t.height / 8)); }
		pass.end();
		device.queue.submit([encoder.finish()]);
		mask.destroy();
		this.groups = []; this.shown.clear(); this.dirty = 2;
	}

	reset(wash = false) {
		this.firstSheet = false; // New sheet can arrive while the shaders are compiling.
		this.brushes.clear();
		this.due = [];
		if (!this.jobs) return;
		for (const t of this.state.flat()) t.destroy();
		this.state = []; this.boxes = '';
		this.resized();
		if (wash) this.due = opening(this.canvas.clientWidth, this.canvas.clientHeight, this.paints.length, this.options.seed ?? 1);
		this.wet = 2;
		if (still()) for (let i = 0; i < 640 && (this.wet || this.due.length); i++) this.step(STEP);
		this.wake(true);
	}
	protected override calm() { this.wake(true); }

	dab(dabs: readonly Dab[]) {
		this.due.push(...dabs.slice(0, 512 - this.due.length).map((d) => ({ ...d })));
		this.wake();
	}

	protected override listen(on: AddEventListenerOptions & { signal: AbortSignal }) {
		const { element } = this;
		element.addEventListener('pointerdown', (e) => this.move(e), on);
		element.addEventListener('pointermove', (e) => this.move(e), on);
		for (const end of ['pointerleave', 'pointerup', 'pointercancel'] as const) element.addEventListener(end, (e) => this.brushes.delete(e.pointerId), on);
		element.addEventListener('focusin', (e) => {
			const dry = this.options.dry && (e.target as Element).closest(this.options.dry);
			if (!dry || still()) return;
			const r = dry.getBoundingClientRect(), f = this.canvas.getBoundingClientRect(), [x, y, X, Y] = [r.left - f.left - 5, r.top - f.top - 5, r.right - f.left + 5, r.bottom - f.top + 5], pigment = this.pan % this.paints.length;
			this.dab([[x, Y, X, Y], [x, y, x, Y], [X, y, X, Y], [x, y, X, y]].map(([a, b, c, d], i) => ({ x: a, y: b, to: [c, d], radius: 14 - 2 * i, water: 0.4 - 0.07 * i, amount: 0.12 - 0.03 * i, pigment, hard: 0.4, delay: i * 8 })));
		}, on);
		document.fonts.addEventListener('loadingdone', () => { this.resized(); this.wake(true); }, on);
	}

	private move(e: PointerEvent) {
		const { size = 23, water = 1, pigment } = this.options.brush ?? {}, f = this.canvas.getBoundingClientRect();
		if (still() || this.options.paused || !this.jobs) return;
		if (this.last && e.timeStamp - this.last > 700) this.pan++;
		this.last = e.timeStamp;
		const press = e.pointerType === 'pen' ? Math.min(1, Math.max(0.15, e.pressure || 0.5)) : e.pointerType === 'mouse' ? (e.buttons ? 0.6 : 0.25) : 0.5, radius = (size / 23) * (7 + 16 * press), all = e.getCoalescedEvents?.() ?? [];
		for (const { clientX, clientY } of all.length ? all : [e]) {
			const at = { x: clientX - f.x, y: clientY - f.y }, from = this.brushes.get(e.pointerId);
			this.brushes.set(e.pointerId, at);
			if (!from) continue;
			const dx = at.x - from.x, dy = at.y - from.y, length = Math.hypot(dx, dy);
			if (!length || length > 200) continue;
			// As much as a row of touches a third of a radius apart would leave.
			const much = Math.min(length, 2 * radius) / (radius * 0.3);
			this.dab([{ ...from, to: [at.x, at.y], radius, water: (0.09 + 0.12 * press) * water * much, amount: 0.05 * press * much, pigment: pigment ?? this.pan % this.paints.length, drag: [dx * 0.12 * much, dy * 0.12 * much], hard: 0.55 }]);
			if (e.buttons) direct();
		}
	}

	solve(compute: () => GPUComputePassEncoder, dt: number): boolean {
		const { data, gpu, jobs } = this;
		if (!jobs) return false;
		this.time = Math.min(this.time + dt, 2 * STEP);
		if ((!dt || this.time < STEP * 0.95) && !this.dirty) return dt === 0;
		const cell = data[0] / data[2], ready: Dab[] = [], wait: Dab[] = [];
		if (dt) {
			this.time = Math.max(0, this.time - STEP);
			for (const d of this.due) if ((d.delay ?? 0) <= 0 && ready.length < 32) ready.push(d); else wait.push(Object.assign(d, { delay: (d.delay ?? 0) - 1 }));
			this.due = wait;
			for (const d of ready) this.wet = Math.max(this.wet, Math.ceil((Math.min(1.6, (d.water ?? 0.2) * 4 + 0.3)) / EVAPORATES) + 30);
			this.wet = Math.max(this.wet - 1, wait.length ? 2 : 0);
		}
		ready.forEach((d, i) => {
			const amount = [0, 0, 0, 0], pull = Math.hypot(...(d.drag ?? [0, 0])) / cell, soft = pull > 3 ? 3 / pull / cell : 1 / cell;
			amount[Math.min(3, Math.max(0, d.pigment))] = d.amount ?? 0.1;
			data.set([d.x, d.y, ...(d.to ?? [d.x, d.y]), d.radius, d.water ?? 0.2, d.hard ?? 0.2, 0, ...amount, (d.drag?.[0] ?? 0) * soft, (d.drag?.[1] ?? 0) * soft, 0, 0], STROKES + i * 16);
		});
		new Uint32Array(data.buffer)[5] = ready.length;
		data[6] = Number(dt > 0 && this.wet === 0); // the last step lands what is left, so sleeping paper holds no water
		data[11] = Number(this.dirty > 0);
		data[7] = this.tick = (this.tick + 1) % 1000;
		const f = this.flip;
		gpu!.device.queue.writeBuffer(this.uniforms[f], 0, data);
		const [a, b] = [this.state[f], this.state[1 - f]].map((s) => s.map((t) => t.createView()));
		this.groups[f] ??= jobs.wash.bind({ 0: this.uniforms[f], 1: gpu!.sampler, 2: a[0], 3: a[1], 4: a[2], 5: this.small.createView(), 7: b[0], 8: b[1], 9: b[2], 10: this.films[f].createView(), 13: this.guess });
		const pass = compute();
		pass.setPipeline(jobs.wash.pipeline as GPUComputePipeline);
		pass.setBindGroup(0, this.groups[f]);
		pass.dispatchWorkgroups(Math.ceil(data[2] / 16), Math.ceil(data[3] / 16));
		this.flip = 1 - f;
		this.dirty = Math.max(0, this.dirty - 1);
		if (dt && !this.wet && !this.due.length) this.sleep();
		return true;
	}

	protected override group(job: Job) {
		const last = 1 - this.flip;
		if (!this.shown.has(last)) this.shown.set(last, job.bind({ 0: this.uniforms[last], 1: this.gpu!.sampler, 5: this.sheet.createView(), 12: this.films[last].createView() }));
		return this.shown.get(last)!;
	}
}

/** Paper to paint on with water and ink, behind an element's content. */
export function ink(options: InkOptions = {}): Ink {
	return attachable(InkStage, options, (all) => ({ dab(...dabs: Dab[]) { for (const s of all) s.dab(dabs); }, reset() { for (const s of all) s.reset(); } }));
}
