import { isLarge, type Gpu, type Job, type Table } from './gpu.ts';
import { FIELD, kernel, type Entry } from './kernels.ts';
import { DEFAULTS, isDye, wheel, type Background, type Dye, type Edge, type FluidOptions, type Resolved, type Source, type Splat, type Veil } from './options.ts';
import { rgb } from './colour.ts';
import { rasterize } from './shape.ts';
import { coarsen, faces, gridSize, inverse, pack } from './solver.ts';

const EDGES: readonly Edge[] = ['left', 'right', 'top', 'bottom'];
export const MAX_SPLATS = 64;
const SPLAT_FLOATS = 16;
/** Thickness one splat adds, and the most dye can pile up, in canvas heights. */
const DOSE = 0.06, THICKEST = 0.24;
/** Heights a stroke pulls a picture in 1/60 s, at `warp: 1`. */
const PULL = 0.07;
/** Default radius of a splat, and how many radii out it still counts (see splatWeight). */
const RADIUS = 0.04, REACH = Math.sqrt(14);
/** Texels along the short side for how far marbling has been carried. That is smooth; the marbling itself stays as sharp as the canvas. */
const FOLDS = 384;
const TONES = { none: 0, neutral: 1, agx: 2 }, BY = { dye: 0, heat: 1, speed: 2 };
/** Look uniform, in floats. */
const LOOK = 76;

/** Elements that are not already pictures are drawn as live HTML. */
export const isHtml = (b: unknown): b is HTMLElement => b instanceof HTMLElement && !(b instanceof HTMLImageElement) && !(b instanceof HTMLCanvasElement);
type Picture = Exclude<Background, string | null>;
const isPicture = (b: Background | undefined): b is Picture => b !== undefined && b !== null && typeof b !== 'string';
export const veilOf = (v: FluidOptions['veil']): Veil | undefined => (!v ? undefined : typeof v === 'object' && 'cover' in v ? v : { cover: v });

/** Whether the flow carries the background along. It is looked up just like marbling. */
const carries = (o: Resolved) => o.carry !== undefined && isPicture(o.background);
export const marbled = (o: Resolved) => Boolean((o.fill || carries(o)) && !o.embedded);

/** Sizes of a texture down to one texel. */
const levels = (w: number, h: number) => 1 + Math.floor(Math.log2(Math.max(w, h)));
const finite = (x: number) => (Number.isFinite(x) ? x : 0);

/** Whether the look has detail finer than the dye. If not, a canvas as coarse as the dye looks the same and is much cheaper. */
/** Elements of the page cover the obstacles they stand for, so nobody sees those edges. */
const edged = (o: FluidOptions) => o.obstacles && (o.obstacleColor || [o.obstacles].flat().some((s) => typeof s === 'string' || !(s.type === 'element' || (s.type === 'rect' && s.page))));
export const isSharp = (o: Resolved) => Boolean(o.embedded || o.fill || o.shape || edged(o) || o.glass || o.particles || isPicture(o.background) || isPicture(veilOf(o.veil)?.cover));

const glows = (o: FluidOptions) => (o.bloom?.strength ?? 0) > 0 || (o.rays ?? 0) > 0;

/** A splat, plus blend rates for sources. */
/** `amount` is how much of the dye, for strokes; scaling its colour instead would turn ink black. */
export type Push = Splat & { parabolic?: boolean; /** A body of that radius with an edge, and not a soft push. */ solid?: boolean; velocityBlend?: number; dyeBlend?: number; thicken?: number; amount?: number };

/** A body at rest in the fluid is a push as well, but one that lets it settle. */
export const stirs = (p: Push) => Boolean(p.dye || p.heat || p.velocity?.some(Boolean));

/** The pipelines of one look. `both` moves and paints the dye in one go; otherwise `carry` moves it and `paint` draws it. */
type Plan = Partial<Record<Entry, Job>>;

/** Fields and passes of one canvas. Knows nothing about the DOM, input or time. */
export class Sim {
	readonly grid = { w: 0, h: 0, unit: 8 };
	readonly dyeSize = { w: 0, h: 0 };
	/** Settles when everything the current look needs is compiled. */
	ready!: Promise<unknown>;
	private plan: Plan = {};
	private owned: (GPUBuffer | GPUTexture)[] = [];
	private groups = new Map<string, GPUBindGroup>();
	/** Two of everything a frame writes and draws from, used in turn, so the GPU can start on a frame while it still paints the last one. */
	private params: GPUBuffer[];
	private splats: GPUBuffer[];
	private haze: GPUTexture[] = [];
	private slot = 0;
	private lookData: GPUBuffer;
	private table: Table = {};
	private velocityTextures: GPUTexture[] = [];
	private velocity: GPUTextureView[] = [];
	private dyeTextures: GPUTexture[] = [];
	private dye: GPUTextureView[] = [];
	private pressure: GPUBuffer[] = [];
	private shelf!: GPUTexture;
	private picture!: GPUTexture;
	/** Picture on the veil. */
	private sheet!: GPUTexture;
	private cover!: GPUTexture;
	/** Marbling at rest, and how far it has been carried (see `seen` in field.wgsl). */
	private marbling!: GPUTexture;
	private folds: GPUTexture[] = [];
	private flip = 0;
	private turn = 0;
	private bend = 0;
	/** For noise only. */
	private seed: number;
	private time = 0;
	private next = 0;
	/** Seconds since something last pushed. */
	private idle = 0;
	private dots?: GPUBuffer;
	/** Upper bound on any dye value. Moving never raises it, so it shows when the picture is blank without reading it back. */
	brightest = 0;
	/** Cells with fluid in them, for bursts. */
	private wet?: Uint8Array | null;
	/** The marbling has to be drawn, again or once its shader is there. */
	private unfilled = false;

	constructor(private gpu: Gpu, private o: Resolved, private width: number, private height: number, private changed = () => {}) {
		const buffer = (size: number) => gpu.device.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.params = [0, 1].map(() => buffer(208));
		this.splats = [0, 1].map(() => buffer(MAX_SPLATS * SPLAT_FLOATS * 4));
		this.lookData = buffer(LOOK * 4);
		this.seed = (o.seed ?? Math.random() * 4096) % 4096;
		this.allocate();
	}

	private get aspect() { return this.width / this.height; }
	/** Whether the canvas is drawn in a render pass of its own. An embedded fluid has no canvas. */
	private get drawn() { return isLarge(this.width, this.height) && !this.o.embedded; }
	private get fused() { return !isSharp(this.o) && this.dyeSize.w === this.width && this.dyeSize.h === this.height; }

	/** Takes new options, a new canvas size, or both. */
	set(o: Resolved, width = this.width, height = this.height) {
		const old = this.o, same = (...keys: (keyof FluidOptions)[]) => keys.every((k) => JSON.stringify(old[k]) === JSON.stringify(o[k])) && !old.moving === !o.moving, resized = width !== this.width || height !== this.height;
		Object.assign(this, { o, width, height });
		if (resized || !same('resolution', 'detail', 'shape', 'obstacles', 'open', 'wind', 'stick') || !o.glass !== !old.glass || !o.bursts !== !old.bursts || marbled(o) !== marbled(old) || !o.fill !== !old.fill || glows(o) !== glows(old) || o.particles?.count !== old.particles?.count) this.allocate();
		else {
			if (!same('fill')) this.unfilled = true;
			if (old.background !== o.background || veilOf(old.veil)?.cover !== veilOf(o.veil)?.cover) this.loadPictures();
			this.replan();
		}
	}

	private sized() {
		const short = Math.min(Math.max(16, this.o.detail ?? (this.o.warp ? 256 : DEFAULTS.detail)), this.width, this.height), scale = short / Math.min(this.width, this.height);
		return [this.width, this.height].map((x) => Math.round(x * scale)).join();
	}

	/** Builds every size- or shape-dependent resource. Dye and motion carry over, resampled. */
	private allocate() {
		const { device } = this.gpu, { o, width, height } = this, stale = this.owned, oldDye = this.dye[this.flip], oldVelocity = this.velocity[this.turn], oldFolds = this.folds[this.bend]?.createView();
		this.owned = [];
		this.groups.clear();
		const { w, h, unit } = gridSize(o.resolution ?? DEFAULTS.resolution, width, height), [dw, dh] = this.sized().split(',').map(Number);
		Object.assign(this.grid, { w, h, unit });
		Object.assign(this.dyeSize, { w: dw, h: dh });

		const T = GPUTextureUsage, B = GPUBufferUsage;
		// Dye that compute never stores to stays compressed in GPU memory, which makes a pass over it several times cheaper.
		const field = (x: number, y: number, usage: number = T.STORAGE_BINDING, mipLevelCount = 1) => this.own(device.createTexture({ size: [x, y], mipLevelCount, format: FIELD, usage: usage | T.TEXTURE_BINDING | T.COPY_SRC | T.RENDER_ATTACHMENT }));
		const storage = (data: number | Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>, usage: number = B.STORAGE) => {
			const buffer = this.own(device.createBuffer({ size: typeof data === 'number' ? data * 4 : data.byteLength, usage: usage | B.COPY_SRC | B.COPY_DST }));
			if (typeof data !== 'number') device.queue.writeBuffer(buffer, 0, data);
			return buffer;
		};
		const mask = (x: number, y: number, format: GPUTextureFormat, source: OffscreenCanvas) => {
			const texture = this.own(device.createTexture({ size: [x, y], format, usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT }));
			device.queue.copyExternalImageToTexture({ source }, { texture, premultipliedAlpha: true }, [x, y]);
			return texture;
		};
		this.velocityTextures = [0, 1, 2].map(() => field(w + 1, h + 1)); // the third holds velocity before the pressure solve
		this.velocity = this.velocityTextures.map((t) => t.createView());
		this.dyeTextures = [0, 1].map(() => field(dw, dh, this.fused && this.drawn ? 0 : T.STORAGE_BINDING));
		this.dye = this.dyeTextures.map((t) => t.createView());
		this.pressure = [0, 1].map(() => storage(w * h));
		this.flip = this.turn = this.bend = 0;
		const folded = marbled(o), least = Math.min(1, FOLDS / Math.min(dw, dh)), [mw, mh] = folded ? [dw, dh] : [1, 1];
		this.unfilled = Boolean(o.fill);
		this.marbling = o.fill ? field(mw, mh, 0, levels(mw, mh)) : field(1, 1, 0);
		this.folds = [0, 1].map(() => field(Math.ceil(mw * least), Math.ceil(mh * least)));
		// Glow runs at a fixed small size, about 128 texels on the short side, with four halvings next to it.
		const [gw, gh] = [width, height].map((x) => Math.min(1280, Math.max(16, Math.round((x * 8) / Math.min(width, height)) * 16)));
		this.shelf = glows(o) ? field(gw * 1.5, gh) : field(1, 1);
		this.haze = [0, 1].map(() => (glows(o) ? field(gw, gh) : field(1, 1)));

		// Walls, as openness of cell faces on the fine and the middle grid, and the exact solution of the coarsest.
		const { shape, obstacles, glass, stick } = o, open = this.open(), wind = o.wind ?? DEFAULTS.wind, blows = [wind[0] > 0, wind[0] < 0, wind[1] > 0, wind[1] < 0], edges = open.map((x, i) => (x && !blows[i] ? 2 : 0));
		let fluid = (_x: number, _y: number) => true;
		if (shape || obstacles) {
			const pixels = rasterize(w * 2, h * 2, shape, obstacles, null, { read: true }).getContext('2d')!.getImageData(0, 0, w * 2, h * 2).data;
			fluid = (x, y) => { const i = (y * 2 * w * 2 + x * 2) * 4, down = w * 8; return pixels[i] + pixels[i + 4] + pixels[i + down] + pixels[i + down + 4] >= 510; };
		}
		this.wet = o.bursts && Uint8Array.from({ length: w * h }, (_, i) => Number(fluid(i % w, Math.floor(i / w))));
		const fine = faces(w, h, fluid, edges), mid = coarsen(fine, 4), coarse = coarsen(mid, unit / 4);
		// Walls that move every frame leave no time for an exact solution. The one without walls is close, and the finer grids correct it.
		const { stride, g } = inverse(o.moving ? faces(coarse.w, coarse.h, () => true, edges) : coarse);
		const level = new ArrayBuffer(32);
		new Int32Array(level).set([w / 4, h / 4, unit / 4, stride]);
		new Float32Array(level).set(edges, 4);
		const size = storage(new Float32Array(level), B.UNIFORM), coarsest = storage(stride);
		const plain = !shape && !obstacles;
		this.cover = mask(...(glass || !plain ? [width, height] : [1, 1]) as [number, number], glass ? 'rgba8unorm' : 'rg8unorm', rasterize(glass || !plain ? width : 1, glass || !plain ? height : 1, shape, obstacles, obstacles, { blur: glass ? 0.07 * height : 0 }));
		const whole = plain && !stick, C = mask(whole ? 1 : dw, whole ? 1 : dh, 'rg8unorm', rasterize(whole ? 1 : dw, whole ? 1 : dh, shape, obstacles, stick?.shape, { soft: 0.018 * dh }));
		const sparks = o.particles ? Math.min(1e6, o.particles.count ?? 4000) : 0;
		this.dots = sparks ? storage(sparks * 4, B.STORAGE | B.VERTEX) : undefined;
		// Age past the end, so the first step scatters them.
		if (this.dots) device.queue.writeBuffer(this.dots, 0, new Float32Array(sparks * 4).fill(10));
		this.table = {
			1: this.gpu.sampler, 4: C.createView(), 7: storage(w * h), 8: storage(pack(fine)), 9: storage((w * h) / 16), 10: storage((w * h) / 16),
			11: storage(pack(mid)), 12: size, 14: coarsest, 15: coarsest, 16: storage(g), 17: this.dots!, 20: this.marbling.createView()
		};
		this.loadPictures();
		this.replan();
		if (oldDye) {
			// Aspect may differ; stretching the old picture for a moment beats going blank.
			const copy = kernel(this.gpu, 'copy'), encoder = device.createCommandEncoder();
			if (copy.pipeline) for (const [from, to] of [[oldDye, this.dye[0]], [oldVelocity, this.velocity[0]], [oldFolds, this.folds[0].createView()]]) this.draw(encoder, to, copy, copy.bind({ 1: this.gpu.sampler, 3: from }));
			device.queue.submit([encoder.finish()]);
		}
		for (const x of stale) x.destroy();
	}

	private own<X extends GPUBuffer | GPUTexture>(x: X): X { this.owned.push(x); return x; }
	private open() { const { open } = this.o; return EDGES.map((e) => Number(open === true || (Array.isArray(open) && open.includes(e)))); }

	/** Reads the background and the veil again. */
	loadPictures() {
		const { o } = this, cover = veilOf(o.veil)?.cover;
		for (const t of [this.picture, this.sheet]) if (this.owned.includes(t)) { this.owned.splice(this.owned.indexOf(t), 1); t.destroy(); }
		this.sheet = this.load(cover);
		this.picture = this.load(o.background, carries(o) && !isHtml(o.background));
		this.groups.clear();
		if (carries(o)) { this.marbling = this.picture; this.table[20] = this.picture.createView(); this.marble(); }
	}

	/** `fine` prepares it for smaller copies. */
	private load(b: Background | undefined, fine = false): GPUTexture {
		const { device } = this.gpu, { width, height } = this, some = isPicture(b);
		const texture = this.own(device.createTexture({ size: some ? [width, height] : [1, 1], format: fine ? FIELD : 'rgba8unorm', mipLevelCount: fine ? levels(width, height) : 1, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT }));
		if (!some) return texture;
		if (isHtml(b)) { this.picture = texture; this.drawHtml(b); return texture; }
		const [w, h] = b instanceof HTMLImageElement ? [b.naturalWidth, b.naturalHeight] : [b.width, b.height];
		if (!w || !h) return texture;
		// Cover the canvas; the 2D canvas resamples better than one bilinear tap.
		const c = new OffscreenCanvas(width, height).getContext('2d')!, k = Math.max(width / w, height / h);
		c.imageSmoothingQuality = 'high';
		c.drawImage(b as CanvasImageSource, (width - w * k) / 2, (height - h * k) / 2, w * k, h * k);
		try { device.queue.copyExternalImageToTexture({ source: c.canvas }, { texture, premultipliedAlpha: true }, [width, height]); } catch (error) { console.error('navier-stokes: a picture from another site needs the crossorigin attribute', error); }
		return texture;
	}

	/** Copies the latest rendering of an element inside the canvas. False before the browser has painted it once. */
	drawHtml(element: HTMLElement): boolean {
		const queue = this.gpu.device.queue as GPUQueue & { drawElementImageToTexture?(from: object, to: object): void };
		try {
			queue.drawElementImageToTexture!({ source: element }, { texture: this.picture, premultipliedAlpha: true, size: [this.width, this.height] });
			return true;
		} catch { return false; }
	}

	/** Uploads the look and gets its pipelines. The old ones keep running until the new ones are compiled. */
	private replan() {
		const { o, gpu } = this, back = o.background === undefined ? DEFAULTS.background : o.background, veil = veilOf(o.veil);
		const f = new Float32Array(LOOK), carried = carries(o), plain = o.heat || o.ink || o.veil;
		// With heat the thickness channel holds temperature, so there is no surface to shade.
		const light = plain ? 0 : o.light ?? (carried ? 0 : DEFAULTS.light), specular = plain ? 0 : o.specular ?? DEFAULTS.specular, tone = TONES[o.tone ?? DEFAULTS.tone];
		f.set([this.width, this.height, this.aspect, tone]);
		if (typeof back === 'string') f.set([...rgb(back), 1], 4); else f[7] = Number(carried);
		if (o.obstacleColor) f.set([...rgb(o.obstacleColor), 1], 8);
		f.set([light, specular, o.warp ?? 0], 12);
		f.set([Number(isPicture(back)), plain || o.warp ? o.refraction ?? 0 : o.refraction ?? DEFAULTS.refraction, Number(o.ink ?? false), o.glass ?? 0], 16);
		if (veil) {
			if (typeof veil.cover === 'string') f.set([...rgb(veil.cover), 1], 20);
			if (veil.fringe) f.set([...rgb(veil.fringe), 1], 24);
			if (veil.accent) f.set([...rgb(veil.accent), 1], 28);
			f.set([...(veil.range ?? [0, 4.6]), Number(typeof veil.cover !== 'string')], 32);
		}
		f.set([...rgb(o.particles?.dye ?? 'white'), o.particles?.size ?? 0.002], 36);
		if (o.palette) {
			const { by, colors, range = [0, 1] } = o.palette, some = colors.slice(0, 8);
			f.set([some.length, BY[by], ...range], 40);
			some.forEach((c, i) => f.set(rgb(c), 44 + i * 4));
		}
		gpu.device.queue.writeBuffer(this.lookData, 0, f);

		const flags = (on: Record<string, unknown>) => Object.fromEntries(Object.entries(on).map(([k, v]) => [k, Number(Boolean(v))]));
		const bloom = (o.bloom?.strength ?? 0) > 0, rays = (o.rays ?? 0) > 0, mask = o.shape || o.obstacles, { fused } = this;
		const moving = { MASK: mask, STICK: o.stick, SHARP: (o.sharpness ?? DEFAULTS.sharpness) > 0, DRAIN: o.drain, WARP: o.warp }, MARBLED = marbled(o);
		const painting = { GLASS: o.glass, PALETTE: o.palette, SHADE: light || specular, PICTURE: isPicture(back) && !carried, VEIL: veil, MASK: mask, INK: o.ink, BLOOM: bloom, RAYS: rays, TONE: tone, WARP: o.warp, MARBLED };
		const plan: Plan = {
			advance: kernel(gpu, 'advance', flags({ STIRRED: o.heat || o.turbulence || (o.drift ?? DEFAULTS.drift) > 0 || o.fill, SWIRL: (o.swirl ?? DEFAULTS.swirl) > 0, VISCOUS: o.viscosity, OPEN: this.open().some(Boolean) })),
			lower: kernel(gpu, 'lower'), middle: kernel(gpu, 'middle'), upper: kernel(gpu, 'upper'), copy: kernel(gpu, 'copy')
		};
		if (glows(o)) Object.assign(plan, { glow: kernel(gpu, 'glow', flags({ MARBLED })), spread: kernel(gpu, 'spread') });
		if (o.fill) plan.fill = kernel(gpu, 'fill');
		if (MARBLED) plan.fold = kernel(gpu, 'fold');
		if (this.dots) Object.assign(plan, { sparks: kernel(gpu, 'sparks', flags({ MARBLED })), glint: kernel(gpu, 'glint') });
		const small = this.drawn ? '' : 'Small';
		if (fused) plan[`both${small}`] = kernel(gpu, `both${small}`, flags({ ...moving, ...painting }));
		else {
			plan.carry = kernel(gpu, 'carry', flags(moving));
			if (!o.embedded) plan[`paint${small}`] = kernel(gpu, `paint${small}`, flags(painting));
		}
		const wanted = (this.ready = Promise.all(Object.values(plan).map((j) => j.ready)));
		const use = () => { this.plan = plan; this.groups.clear(); if (this.unfilled) this.marble(); };
		if (Object.values(plan).every((j) => j.pipeline)) use();
		else void wanted.then(() => { if (this.ready === wanted) { use(); this.changed(); } });
	}

	private group(entry: keyof Plan, extra?: () => Table) {
		const id = `${entry}${this.flip}${this.turn}${this.slot}${this.bend}`;
		let group = this.groups.get(id);
		if (!group) this.groups.set(id, (group = this.plan[entry]!.bind({ ...this.table, 19: this.folds[this.bend].createView(), 0: this.params[this.slot], 5: this.splats[this.slot], ...extra?.() })));
		return group;
	}

	private run(pass: GPUComputePassEncoder, entry: Entry, x: number, y: number, extra?: () => Table) {
		pass.setPipeline(this.plan[entry]!.pipeline as GPUComputePipeline);
		pass.setBindGroup(0, this.group(entry, extra));
		pass.dispatchWorkgroups(Math.ceil(x), Math.ceil(y));
	}

	private draw(encoder: GPUCommandEncoder, view: GPUTextureView, job: Job, group: GPUBindGroup, loadOp: GPULoadOp = 'clear', vertices = 3, instances = 1) {
		const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp, storeOp: 'store' }] });
		pass.setPipeline(job.pipeline as GPURenderPipeline);
		pass.setBindGroup(0, group);
		pass.draw(vertices, instances);
		pass.end();
	}

	private write(dt: number, pushes: readonly Push[]) {
		const { o, grid, dyeSize, gpu: { device } } = this, area = Math.sqrt(this.aspect), drain = EDGES.map((e) => o.drain?.[e]);
		const f = new Float32Array(52), settling = o.opening ? Math.max(0, 1 - this.time / o.opening.seconds) : 0;
		const fade = (o.fade ?? DEFAULTS.fade) * (1 - settling) + (o.opening?.fade ?? 0) * settling;
		f.set([grid.w, grid.h, dyeSize.w, dyeSize.h, dt, this.aspect, o.drag ?? DEFAULTS.drag, fade]);
		// Keeping eddies alive would keep a picture trembling for ever.
		f.set([Math.min(200, o.swirl ?? DEFAULTS.swirl) * (this.settles ? Math.exp(-this.idle / 2) : 1), Math.sqrt(2 * (o.viscosity ?? 0) * dt) * grid.h, o.heat ? o.heat.cooling ?? 1 : fade, o.sharpness ?? DEFAULTS.sharpness], 8);
		f.set([...(o.force ?? DEFAULTS.force), o.heat?.lift ?? 0, o.particles?.life ?? 4], 12);
		f.set([o.turbulence?.strength ?? 0, o.turbulence?.size ?? 0.15, o.turbulence?.period ?? 0.5, this.seed], 16);
		f.set([o.drift ?? DEFAULTS.drift, this.time, 0, o.stick?.hold ?? 0.95], 20);
		f.set(this.open(), 24);
		f.set(drain.map((d) => d?.width ?? 0), 28);
		f.set(drain.map((d) => (d ? d.keep ** (dt * 60) : 1)), 32);
		f.set([o.bloom?.threshold ?? 0.6, o.bloom?.knee ?? 0.7, o.bloom?.strength ?? 0, o.rays ?? 0, ...(o.wind ?? DEFAULTS.wind), o.heat ? 1000 : THICKEST, o.stick?.soak ?? 2], 36);
		f.set([o.fill?.colors.length ?? 0, o.fill?.scale ?? 0.5, o.fill?.stir ?? 0, Math.exp(-this.heal * dt)], 44);
		new Uint32Array(f.buffer)[22] = pushes.length;
		const y = pushes.map((q) => (q.dye || q.heat || (o.warp && q.velocity) ? REACH * (q.radius ?? RADIUS) * area : -9)), ends = pushes.map(({ at, from = at }) => [at, from]);
		const edge = (c: 0 | 1, way: 1 | -1) => way * Math.max(-9, ...ends.flatMap((e, i) => e.map((p) => way * p[c] + (c ? y[i] : y[i] / this.aspect))));
		f.set([edge(0, -1), edge(1, -1), edge(0, 1), edge(1, 1)], 48);
		device.queue.writeBuffer(this.params[this.slot], 0, f);
		if (!pushes.length) return;
		const s = new Float32Array(pushes.length * SPLAT_FLOATS);
		pushes.forEach((q, i) => {
			s.set([...(q.from ?? q.at), ...q.at, ...(q.velocity ?? [0, 0]), q.velocityBlend ?? 0, (q.radius ?? RADIUS) * area,
				...this.pigment(q), q.dye ? q.dyeBlend ?? 0 : 0, o.heat ? q.heat ?? 0 : q.dye ? DOSE * (q.thicken ?? q.amount ?? 1) : 0, o.heat && q.heat ? q.dyeBlend ?? 0 : 0, Number(q.parabolic ?? false), Number(q.solid ?? false)], i * SPLAT_FLOATS);
		});
		device.queue.writeBuffer(this.splats[this.slot], 0, s.map(finite)); // one NaN would spread over the whole field and stay
	}

	/** Numbers the shaders add up for a dye: light it gives, with `ink` light it takes, and with `warp` how far it pulls the picture. */
	private pigment({ dye, velocity: [x, y] = [0, 0], amount }: Push): readonly number[] {
		if (this.o.warp) { const k = PULL * (amount === undefined ? 3 : amount / (Math.hypot(x, y) || 1)); return [x * k, y * k, 0]; }
		return dye ? rgb(dye).map((c) => (amount ?? 1) * (this.o.ink ? -Math.log(Math.max(0.02, c)) : c)) : [0, 0, 0];
	}

	private random() { // mulberry32
		let t = (this.seed += 0x6d2b79f5) | 0;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	}

	private burst(): Push[] {
		const b = this.o.bursts;
		if (!b || this.time < this.next) return [];
		this.next = this.time + b.every;
		return Array.from({ length: b.count ?? 1 }, () => {
			const r = () => this.random(), turn = r() * 2 * Math.PI, { w, h } = this.grid;
			let at: [number, number] = [0, 0];
			for (let i = 0; i < 24; i++) { // until it lands where there is fluid
				const k = r(), end = b.at ?? [0.1 + 0.8 * r(), 0.1 + 0.8 * r()], start = b.from ?? end;
				at = [start[0] + (end[0] - start[0]) * k, start[1] + (end[1] - start[1]) * k];
				if (this.wet?.[Math.floor(at[1] * h) * w + Math.floor(at[0] * w)]) break;
			}
			return {
				at, velocity: b.velocity ?? [2 * Math.cos(turn), 2 * Math.sin(turn)],
				dye: b.dyes?.length ? b.dyes[Math.floor(r() * b.dyes.length)] : wheel(r(), this.o.ink), radius: b.radius, heat: b.heat
			};
		});
	}

	private flow(s: Source, dt: number): Push {
		const rate = s.rate ?? 60, { time } = this, surge = s.pulse ? 0.3 + 0.7 * (0.5 - 0.5 * Math.cos((2 * Math.PI * time) / s.pulse)) ** 3 : 1;
		let dye = s.dye as Dye | undefined;
		if (!isDye(s.dye)) {
			const all = s.dye as readonly Dye[], t = time / (s.period ?? 2), i = Math.floor(t), k = t - i, from = rgb(all[i % all.length]), to = rgb(all[(i + 1) % all.length]);
			dye = [0, 1, 2].map((c) => from[c] + (to[c] - from[c]) * k) as unknown as Dye;
		}
		return { ...s, dye, velocity: s.velocity && [s.velocity[0] * surge, s.velocity[1] * surge], velocityBlend: s.velocity ? rate * dt : 0, dyeBlend: rate * dt, thicken: rate * dt };
	}

	/**
	 * Gets a frame ready: advances by `dt` seconds, or not at all when it is 0. Several fluids can share one `pass`, but each
	 * takes one frame per submit, because the settings travel ahead of the commands. False while the look is still compiling.
	 */
	solve(pass: GPUComputePassEncoder, dt: number, pushes: readonly Push[] = []): boolean {
		const { plan, grid: { w, h }, velocity, dye, pressure, shelf, haze, o, flip, turn } = this;
		if (this.compiling) return false;
		if (dt) this.time += dt;
		this.slot = 1 - this.slot;
		const all = dt ? [...pushes, ...this.burst(), ...(o.sources ?? []).map((s) => this.flow(s, dt))].slice(0, MAX_SPLATS) : [];
		this.idle = all.some(stirs) ? 0 : this.idle + dt;
		for (const s of all) this.brightest += Math.max(s.heat ?? 0, ...this.pigment(s).map(Math.abs)) * (o.stick ? 1 + (o.stick.soak ?? 2) : 1);
		this.brightest /= 1 + (o.fade ?? DEFAULTS.fade) * (1 - (o.stick ? o.stick.hold ?? 0.95 : 0)) * dt;
		this.write(dt, all);
		// The dye the last frame started from, not the one it may still be drawing. Heat, sparks and glow lag a frame, which nobody can see.
		const D = dye[1 - flip], solving = () => ({ 2: velocity[2], 6: pressure[1 - turn], 13: velocity[1 - turn], 18: pressure[turn] });
		if (dt) {
			this.run(pass, 'advance', (w + 1) / 8, (h + 1) / 8, () => ({ 2: velocity[turn], 3: D, 13: velocity[2] }));
			this.run(pass, 'lower', w / 16, h / 16, solving);
			this.run(pass, 'middle', w / 32, h / 32);
			this.run(pass, 'upper', w / 16, h / 16, solving);
			if (this.dots) this.run(pass, 'sparks', this.dots.size / 1024, 1, () => ({ 2: velocity[turn], 3: D }));
		}
		if (plan.glow) {
			this.run(pass, 'glow', haze[0].width / 16, haze[0].height / 16, () => ({ 3: D, 13: shelf.createView() }));
			this.run(pass, 'spread', haze[0].width / 8, haze[0].height / 8, () => ({ 3: shelf.createView(), 13: haze[this.slot].createView() }));
		}
		if (dt && plan.fold) {
			this.run(pass, 'fold', this.folds[0].width / 8, this.folds[0].height / 8, () => ({ 2: velocity[1 - turn], 13: this.folds[1 - this.bend].createView() }));
			this.bend = 1 - this.bend;
		}
		if (dt && plan.carry && !this.faint) {
			this.run(pass, 'carry', this.dyeSize.w / 8, this.dyeSize.h / 8, () => ({ 2: velocity[1 - turn], 3: dye[flip], 13: D }));
			this.flip = 1 - flip;
		}
		if (dt) this.turn = 1 - turn;
		return true;
	}

	/** Whether the shaders for this look and size are still on their way. */
	get compiling() { const { plan } = this; return !plan.advance || Boolean(plan.both ?? plan.bothSmall) !== this.fused || Boolean(plan.both ?? plan.paint) !== this.drawn; }

	/** No painted dye left to see. */
	private get faint() { return this.brightest < 0.5 / 255; }
	/** How fast marbling, or a picture that is carried along, finds its way back, per second. */
	private get heal() { const { o } = this; return (carries(o) ? o.carry : o.fill?.heal) ?? 0.12; }
	/** Whether there is a picture that comes to rest once nobody stirs it. */
	private get settles() { const { o } = this; return (marbled(o) || Boolean(o.warp)) && !(o.drift || o.turbulence || o.heat || [...(o.force ?? []), ...(o.wind ?? [])].some(Boolean)); }
	/** Nothing left to see, or nothing that still moves. */
	get blank() {
		const { o } = this;
		return this.faint && (marbled(o) || o.warp ? this.settles && this.idle * Math.min(o.drag ?? DEFAULTS.drag, o.warp ? o.fade ?? DEFAULTS.fade : this.heal) > 8 : true);
	}

	/** The dye itself, for effects that draw it their own way. */
	get output() { return this.dye[this.flip]; }

	private shown = (): Table => {
		const { velocity, dye, haze, flip } = this;
		return { 2: velocity[this.turn], 3: dye[flip], 6: this.lookData, 7: this.cover.createView(), 8: haze[this.slot].createView(), 9: this.picture.createView(), 10: this.sheet.createView(), 13: dye[1 - flip] };
	};
	/** Paints what solve() got ready, if the canvas is small. */
	paint(pass: GPUComputePassEncoder, target: GPUTextureView) {
		const { bothSmall, paintSmall } = this.plan, job = bothSmall ?? paintSmall;
		if (!job) return;
		pass.setBindGroup(1, job.onto(target));
		this.run(pass, bothSmall ? 'bothSmall' : 'paintSmall', this.width / 8, this.height / 8, this.shown);
		if (bothSmall) this.flip = 1 - this.flip;
	}
	/** Draws the rest: large canvases, and sparks, thousands of specks being what the rasteriser is for. */
	finish(encoder: GPUCommandEncoder, target: GPUTextureView) {
		const { both, paint, glint } = this.plan, job = both ?? paint;
		if (!job && !glint) return;
		const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: job ? 'clear' : 'load', storeOp: 'store' }, ...(both ? [{ view: this.dye[1 - this.flip], loadOp: 'clear', storeOp: 'store' } as const] : [])] });
		if (job) {
			pass.setPipeline(job.pipeline as GPURenderPipeline);
			pass.setBindGroup(0, this.group(both ? 'both' : 'paint', this.shown));
			pass.draw(3);
		}
		if (glint) { // never with `both`: sparks make a look sharp
			pass.setPipeline(glint.pipeline as GPURenderPipeline);
			pass.setBindGroup(0, this.group('glint', () => ({ 2: this.velocity[this.turn], 6: this.lookData })));
			pass.setVertexBuffer(0, this.dots!);
			pass.draw(4, this.dots!.size / 16);
		}
		pass.end();
		if (both) this.flip = 1 - this.flip;
	}

	clear() {
		const encoder = this.gpu.device.createCommandEncoder();
		for (const view of [...this.velocity, ...this.dye, ...this.folds.map((t) => t.createView())]) encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] }).end();
		for (const p of this.pressure) encoder.clearBuffer(p);
		this.time = this.next = this.idle = this.brightest = 0;
		this.gpu.device.queue.submit([encoder.finish()]);
		if (this.o.embedded) this.marble();
	}

	/** Draws the marbling at rest, and smaller copies for places where it is finely folded. An embedded fluid gives away its dye, so there it is the dye. */
	private marble() {
		const { o, o: { fill, embedded }, plan: { fill: job, copy }, marbling } = this, drawn = fill && !carries(o);
		this.unfilled = Boolean((fill || marbled(o)) && (!copy || (drawn && !job)));
		if (this.unfilled || !(fill || marbled(o))) return;
		const encoder = this.gpu.device.createCommandEncoder(), level = (baseMipLevel: number) => marbling.createView({ baseMipLevel, mipLevelCount: 1 });
		if (drawn) {
			this.write(1 / 60, fill.colors.slice(0, MAX_SPLATS).map((dye) => ({ at: [0, 0], dye })));
			this.draw(encoder, embedded ? this.dye[this.flip] : level(0), job!, this.group('fill'));
		}
		for (let i = 1; i < marbling.mipLevelCount; i++) this.draw(encoder, level(i), copy!, copy!.bind({ 1: this.gpu.sampler, 3: level(i - 1) }));
		this.gpu.device.queue.submit([encoder.finish()]);
	}

	/** The state the tests read back. */
	debug() {
		return { dye: this.dyeTextures[this.flip], velocity: this.velocityTextures[this.turn], pressure: this.pressure[this.turn] };
	}

	destroy() {
		for (const x of [...this.owned, ...this.params, ...this.splats, this.lookData]) x.destroy();
	}
}
