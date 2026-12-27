import type { Attach } from './attach.ts';
import { band, behind, linear, luminance, rgb } from './colour.ts';
import { spring } from './spring.ts';
import type { Gpu, Job } from './gpu.ts';
import { letterMask } from './shape.ts';
import { Stage, attachable, direct, still } from './stage.ts';
import source from './water.wgsl';

export type { Attach } from './attach.ts';

export interface WaterOptions {
	/** `pool`: the element's own background becomes liquid. `light`: light patterns play over its content. `enamel`: its text becomes glazed enamel that gives under a finger. */
	look?: 'pool' | 'light' | 'enamel';
	/** Selects the part inside that is chosen right now, such as `'input:checked + span'`. The liquid gathers over it and flows when it changes. */
	lens?: string;
	/** The liquid climbs towards files dragged over the page. */
	drop?: boolean;
	/** Follow the pointer (default for light). For a light button, false waits for
	 * a native click. A selector also sends one wave on entering that child. */
	hover?: boolean | string;
	/** Strength of `light`, 0..1. It never goes further than the text below stays readable. Default 0.75. */
	strength?: number;
	/** Stop the clock. `step()` still works. */
	paused?: boolean;
	/** Upper bound on canvas pixels per CSS pixel. Defaults to the display density. */
	maxDpr?: number;
}

const FLOATS = 108, SPEED = 300, REACH = 14, DECAY = 0.45, FAR = 220;
type Rect = [x: number, y: number, w: number, h: number];

class WaterStage extends Stage<WaterOptions> {
	private data = new Float32Array(FLOATS);
	private uniform!: GPUBuffer;
	private state: GPUBuffer[] = [];
	private field!: GPUTexture;
	private letters!: GPUTexture;
	private waves!: Job;
	private groups: GPUBindGroup[] = [];
	private flip = 0;
	private made = '';
	/** Font size, CSS px. */
	private presses: [x: number, y: number, height: number, width: number][] = [];
	/** Bound on how high waves still are, CSS px. */
	private energy = 0;
	private lens: Rect | null = null;
	private speed: Rect = [0, 0, 0, 0];
	private target: Rect | null = null;
	private climb = { x: 0, y: 0, now: 0, to: 0 };
	private held: number | null = null;
	private rippled = { at: -1e9, x: 0, y: 0 };
	private colours!: { fill: readonly number[]; ink: readonly number[] };
	/** Background the element was given directly, if any. */
	private own = '';

	protected override get bleed() { return this.options.look === 'light' ? 0 : 2; }
	protected override get over() { return this.options.look === 'light'; }
	private get look() { return { pool: 0, light: 1, enamel: 2 }[this.options.look ?? 'pool']; }

	protected async build(gpu: Gpu) {
		this.uniform = gpu.device.createBuffer({ size: FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.made = ''; // after a lost device everything is made again
		await this.prepare(true);
	}
	protected clear() { this.uniform.destroy(); for (const b of this.state) b.destroy(); this.field?.destroy(); this.letters?.destroy(); }
	protected resized() { void this.prepare(); }
	protected changed() {
		if (!this.options.hover && this.held === null) this.relax();
		void this.prepare();
	}

	/** The colours as the style sheet has them, before the liquid replaces them. */
	private read() {
		const { element, look } = this;
		// The page may have changed its theme since the element's own background was covered up, so uncover it for a moment.
		const { style } = element, { background, transition } = style, covered = look === 0 && Boolean(this.colours) && style.backgroundColor === 'transparent';
		if (covered) { style.transition = 'none'; style.background = this.own; }
		this.colours = { fill: behind(look === 2 ? element.parentElement : element), ink: rgb(getComputedStyle(element).color) };
		if (covered) { style.background = 'transparent'; void getComputedStyle(element).backgroundColor; style.transition = transition; }
	}
	/** Hides what the liquid replaces, once there is liquid to show. */
	private cover() {
		const { element, look } = this;
		if (look === 0 && element.style.backgroundColor !== 'transparent') { this.own = element.style.background; for (const [k, v] of [['background', 'transparent'], ['border-color', 'transparent']]) this.style(element, k, v); }
		if (look === 2) this.style(element, '-webkit-text-fill-color', 'transparent');
	}

	/** Reads the page and gets shaders and buffers for it. */
	private async prepare(first = false) {
		const { gpu, canvas, element, options: o, look, data } = this, { device } = gpu!, frame = { x: 0, y: 0, width: canvas.clientWidth, height: canvas.clientHeight }, box = this.local(element.getBoundingClientRect());
		if (!frame.width || !frame.height) return; // hidden; showing it resizes it
		this.read();
		const at = (r: DOMRect): Rect => [r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2], css = getComputedStyle(element), px = parseFloat(css.fontSize);
		const cell = Math.max(look === 2 ? 1 : 2, Math.max(frame.width, frame.height) / 512), grid = [Math.ceil(frame.width / cell), Math.ceil(frame.height / cell)], soft = look === 2;
		const { fill, ink } = this.colours, below = luminance(fill), above = luminance(ink), large = px >= 24 || (px >= 18.66 && Number(css.fontWeight) >= 700);
		const [low, high] = look === 2 ? band(above, below, large ? 3.15 : 4.73) : band(below, above, 4.73);
		data.set([frame.width, frame.height, cell, this.density, ...grid, 0, Math.min(parseFloat(css.borderTopLeftRadius) || 0, box.width / 2, box.height / 2), ...at(box)]);
		data.set(soft ? [900, 250, 45, 0] : [SPEED ** 2, (SPEED / REACH) ** 2, 2 / DECAY, 0.2], 20);
		data.set([...linear(fill), look === 1 ? this.budget(fill, ink) : 1, ...linear(ink), Number(below < 0.179), low, high, 0.12 * px * 0.72, 0], 24);
		const lines = document.createRange();
		lines.selectNodeContents(element);
		const labels = look === 0 ? [...lines.getClientRects()].map((r) => this.local(r)).filter((r) => r.width > 1 && r.width < box.width - 4).slice(0, 8) : [];
		labels.forEach((r, i) => data.set([r.left, r.top, r.right, r.bottom], 76 + i * 4));
		new Uint32Array(data.buffer)[41] = labels.length;
		const chosen = o.lens ? element.querySelector(o.lens) : null;
		this.target = chosen && at(this.local(chosen.getBoundingClientRect())).map((x, i) => (i < 2 ? x : Math.max(1, x - 5))) as Rect | null;
		if (first || !this.lens || !this.target || still()) { this.lens = this.target && [...this.target]; this.speed = [0, 0, 0, 0]; }

		const size = [grid, look, canvas.width, canvas.height].join();
		if (size !== this.made || soft) {
			this.made = size;
			for (const b of this.state) b.destroy();
			this.field?.destroy(); this.letters?.destroy();
			this.state = [0, 1].map(() => device.createBuffer({ size: grid[0] * grid[1] * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }));
			this.field = device.createTexture({ size: grid, format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
			const pixels: [number, number] = soft ? [canvas.width, canvas.height] : [1, 1];
			this.letters = device.createTexture({ size: pixels, format: 'rg8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
			if (soft) device.queue.copyExternalImageToTexture({ source: letterMask(element, canvas, Math.max(1.5, 0.085 * px) * this.density) }, { texture: this.letters, premultipliedAlpha: true }, pixels);
			this.groups = []; this.shown.clear();
		}
		const waves = gpu!.job(source, 'waves', [0, 1, 2, 3, 4, 6], { LOOK: look }), painter = gpu!.painter(this.large, source, [0, 1, 5, 6], { LOOK: look });
		await Promise.all([waves.ready, painter.ready]);
		if (this.gone) return;
		this.cover();
		if (waves !== this.waves) { this.groups = []; this.shown.clear(); }
		this.waves = waves; this.painter = painter;
		if (look === 1) this.style(canvas, 'mix-blend-mode', below < 0.179 ? 'screen' : 'normal');
		this.energy = Math.max(this.energy, 0.05);
		this.wake(true);
	}

	/** The strongest light pattern that keeps the text readable wherever it falls. */
	private budget(paper: readonly number[], ink: readonly number[]) {
		const dark = luminance(paper) < 0.179, tint = dark ? [0.8, 0.9, 1] : [0.05, 0.08, 0.16], most = Math.min(1, Math.max(0, this.options.strength ?? 0.75)) * (dark ? 0.4 : 0.34);
		const lit = (c: readonly number[], k: number) => luminance(c.map((v, i) => (dark ? v + k * tint[i] * (1 - v) : v * (1 - k) + k * tint[i])));
		const least = (k: number) => Math.min(...[0, k].flatMap((a) => [0, k].map((b) => { const x = lit(ink, a), y = lit(paper, b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); })));
		let k = most;
		while (k > 0 && least(k) < 4.6) k -= 0.01;
		return Math.max(0, k);
	}

	private press(x: number, y: number, much = 1) {
		if (still() || this.presses.length > 7) return;
		this.presses.push([x, y, 3.6 * much, Math.max(5, 2 * this.data[2])]);
		this.energy += 3.6 * much;
		this.wake();
	}
	private at(e: { clientX: number; clientY: number }) { const { x, y } = this.local({ x: e.clientX, y: e.clientY }); return { x, y, w: this.canvas.clientWidth, h: this.canvas.clientHeight }; }

	protected override listen(on: AddEventListenerOptions & { signal: AbortSignal }) {
		const { element } = this, again = () => { if (this.painter) void this.prepare(); };
		const click = () => element instanceof HTMLButtonElement && this.look === 1 && (this.options.hover === false || typeof this.options.hover === 'string');
		element.addEventListener('pointerover', (e) => {
			const { hover } = this.options;
			if (typeof hover !== 'string' || !click() || e.pointerType === 'touch' || e.buttons || still()) return;
			// Ignore stale contacts during startup. The page can give immediate
			// feedback while it waits for the first frame.
			if (element.dataset.fluid !== 'running') return;
			const child = (e.target as Element).closest(hover);
			if (!child || !element.contains(child) || (e.relatedTarget instanceof Node && child.contains(e.relatedTarget))) return;
			const r = this.local(child.getBoundingClientRect());
			this.press(r.x + r.width / 2, r.y + r.height / 2);
			direct();
		}, on);
		element.addEventListener('click', (e) => {
			if (!click() || element.dataset.fluid !== 'running') return;
			const { x, y } = e.detail ? this.at(e) : { x: this.data[8], y: this.data[9] };
			this.press(x, y, 2);
			if (!still()) direct();
		}, on);
		element.addEventListener('pointerdown', (e) => {
			if (click() || still() || this.held !== null) return;
			const { x, y } = this.at(e);
			if (this.look === 2) { this.held = e.pointerId; this.touch(x, y); } else this.press(x, y, e.pointerType === 'pen' ? 0.5 + e.pressure : 1);
			direct();
		}, on);
		element.addEventListener('keydown', (e) => { if (this.look !== 2 && !click() && !e.repeat && (e.key === ' ' || e.key === 'Enter')) { const [x, y] = this.data.subarray(8); this.press(x, y); } }, on);
		addEventListener('pointermove', (e) => {
			if (!this.seen || still() || (this.held === null && ((this.options.hover ?? this.look === 1) !== true || !(e.target instanceof Node && element.contains(e.target))))) return;
			const { x, y, w, h } = this.at(e), old = this.rippled;
			if (this.held !== null) { if (this.held === e.pointerId) { this.touch(x, y); direct(); } return; }
			if (x < 0 || y < 0 || x > w || y > h) return;
			if (this.look === 2) { if (e.pointerType !== 'touch') this.touch(x, y); return; }
			if (e.timeStamp - old.at < 60 || Math.hypot(x - old.x, y - old.y) < 10) return;
			this.rippled = { at: e.timeStamp, x, y };
			this.press(x, y, this.look === 1 ? 1.1 : 0.35);
		}, on);
		element.addEventListener('pointerleave', (e) => { if (this.held === null || e.pointerId === this.held) this.relax(); }, on);
		for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (e) => {
			if (this.held !== e.pointerId) return;
			this.held = null;
			if (end === 'pointerup' && e.pointerType === 'mouse' && this.options.hover && element.matches(':hover')) {
				const { x, y } = this.at(e);
				this.touch(x, y);
			} else this.relax();
		}, on);
		for (const end of ['change', 'input', 'focusin', 'focusout'] as const) element.addEventListener(end, again, on);
		addEventListener('reset', () => setTimeout(again), on); // the form puts its values back after this
		addEventListener('resize', again, on);
		this.reread(again);
		document.fonts.addEventListener('loadingdone', again, on);
		const file = (e: DragEvent) => {
			if (!this.options.drop || !e.dataTransfer?.types.includes('Files')) return;
			const { x, y } = this.at(e), [cx, cy, w, h] = this.data.subarray(8), away = Math.hypot(Math.max(0, Math.abs(x - cx) - w), Math.max(0, Math.abs(y - cy) - h)), t = Math.max(0, 1 - away / FAR);
			Object.assign(this.climb, { x, y, to: t * t * (3 - 2 * t) });
			this.wake(true);
		};
		const leave = () => { this.climb.to = 0; this.wake(true); };
		addEventListener('dragover', file, on);
		addEventListener('dragleave', (e) => { if (!e.relatedTarget) leave(); }, on);
		addEventListener('dragend', leave, on);
		addEventListener('drop', (e) => { if (this.climb.to === 1) { const { x, y } = this.at(e); this.press(x, y); } leave(); }, on);
	}

	// A held contact displaces the glaze more deeply than a hover.
	private touch(x: number, y: number) {
		this.data.set([x, y], 42);
		this.data[35] = this.held !== null ? 1 : .6;
		this.energy = Math.max(this.energy, .2);
		this.wake();
	}
	private relax() {
		if (!this.data[35]) return;
		this.data[35] = 0;
		this.energy = Math.max(this.energy, .2);
		this.wake();
	}
	protected override calm() {
		this.held = null;
		this.data[35] = 0;
		if (this.look === 2 && this.painter) void this.prepare();
		else this.wake(true);
	}

	solve(compute: () => GPUComputePassEncoder, dt: number): boolean {
		const { data, gpu, waves, lens, target, climb } = this;
		if (!this.painter) return false;
		const counts = new Uint32Array(data.buffer), repeat = Math.max(1, Math.ceil(dt * 60 - 0.01)), [, , , , cols, rows] = data;
		data.set(lens ?? [0, 0, 0, 0], 16);
		// A stationary pointer needs no more frames once the field settles.
		let moving = 0;
		if (lens && target && dt) for (let i = 0; i < 4; i++) {
			const [x, v] = spring(lens[i] - target[i], this.speed[i], 11, 0.8, dt);
			lens[i] = x + target[i]; this.speed[i] = v;
			moving += Math.abs(x) + Math.abs(v) / 11;
		}
		if (still()) climb.now = climb.to; else climb.now += (climb.to - climb.now) * (1 - Math.exp(-dt / 0.12));
		moving += Math.abs(climb.to - climb.now) * 9;
		data.set(lens ?? [0, 0, 0, 0], 12);
		data.set([climb.x, climb.y, climb.now < 1e-3 ? 0 : climb.now, Math.max(24, 0.6 * Math.min(data[10], data[11]) + 0.24 * Math.max(data[10], data[11]))], 36);
		data[6] = dt / repeat / 4;
		const pushes = this.presses.splice(0, 8);
		pushes.forEach(([x, y, h, w], i) => data.set([x, y, h / repeat, w], 44 + i * 4));
		counts[40] = pushes.length;
		this.energy *= Math.exp(-dt / DECAY);
		gpu!.device.queue.writeBuffer(this.uniform, 0, data);
		const pass = compute();
		for (let i = 0; i < repeat; i++) {
			const f = this.flip, group = (this.groups[f] ??= waves.bind({ 0: this.uniform, 1: gpu!.sampler, 2: this.state[f], 3: this.state[1 - f], 4: this.field.createView(), 6: this.letters.createView() }));
			pass.setPipeline(waves.pipeline as GPUComputePipeline);
			pass.setBindGroup(0, group);
			pass.dispatchWorkgroups(Math.ceil(cols / 16), Math.ceil(rows / 16));
			this.flip = 1 - f;
		}
		if (dt && this.energy < 0.02 && moving < 0.02 && !this.presses.length) this.sleep();
		return true;
	}

	protected override group(job: Job) {
		if (!this.shown.size) this.shown.set(null, job.bind({ 0: this.uniform, 1: this.gpu!.sampler, 5: this.field.createView(), 6: this.letters.createView() }));
		return this.shown.get(null)!;
	}
}

/** Liquid buttons, switches, drop zones, light patterns and enamel letters. The element keeps its own look where WebGPU is missing. */
export function water(options: WaterOptions = {}): Attach<WaterOptions> {
	return attachable(WaterStage, options, () => ({}));
}
