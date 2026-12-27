/** The browser half of fluid.test.ts. */
import { LARGE, gpu, compiling, type Gpu } from '../src/gpu.ts';
import { canDrawHtml, fluid, type FluidOptions } from '../src/index.ts';
import { glass } from '../src/glass.ts';
import { ink } from '../src/ink.ts';
import { jelly } from '../src/jelly.ts';
import { metaball, type MetaballOptions } from '../src/metaball.ts';
import * as presets from '../src/presets.ts';
import { Sim, isSharp, type Push } from '../src/sim.ts';
import { point } from '../src/soft.ts';
import { stageOf } from '../src/stage.ts';
import { water } from '../src/water.ts';

const W = 320, H = 200;
/** A busy computer draws fewer frames, so this waits for what should happen and not for a time. */
const until = async (is: () => boolean, ms = 12_000) => { for (const end = performance.now() + ms; !is() && performance.now() < end;) await wait(50); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const canvas = () => document.body.appendChild(document.createElement('canvas'));
/** Puts what a test makes side by side: effects further than a screen away do not start. */
const dense = () => { document.body.style.cssText = 'margin:0;display:flex;flex-wrap:wrap;gap:4px;align-items:flex-start'; document.head.append(Object.assign(document.createElement('style'), { textContent: 'body > * { margin: 0 !important; flex: none }' })); };

/** Dye as [r, g, b, a, ...] floats. */
const dye = (g: Gpu, sim: Sim) => texels(g, sim.debug().dye);
/** Largest displacement of a picture carried by the velocity field. */
async function displacement(g: Gpu, sim: Sim) {
	const { folds, bend } = sim as any;
	const { data } = await texels(g, folds[bend]);
	let most = 0;
	for (let i = 0; i < data.length; i += 4) most = Math.max(most, Math.hypot(data[i], data[i + 1]));
	return most;
}
async function texels(g: Gpu, texture: GPUTexture): Promise<{ w: number; h: number; data: Float16Array }> {
	const { width: w, height: h } = texture, row = Math.ceil((w * 8) / 256) * 256;
	const to = g.device.createBuffer({ size: row * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
	const e = g.device.createCommandEncoder();
	e.copyTextureToBuffer({ texture }, { buffer: to, bytesPerRow: row }, [w, h]);
	g.device.queue.submit([e.finish()]);
	await to.mapAsync(GPUMapMode.READ);
	const all = new Float16Array(to.getMappedRange()), data = new Float16Array(w * h * 4);
	for (let y = 0; y < h; y++) data.set(all.subarray((y * row) / 2, (y * row) / 2 + w * 4), y * w * 4);
	return { w, h, data };
}
function frame(g: Gpu, sim: Sim, target: GPUTextureView, pushes: readonly Push[] = [], dt = 1 / 60) {
	const e = g.device.createCommandEncoder(), pass = e.beginComputePass();
	sim.solve(pass, dt, pushes); sim.paint(pass, target); pass.end(); sim.finish(e, target);
	g.device.queue.submit([e.finish()]);
}
const target = (g: Gpu, w = W, h = H) => g.device.createTexture({ size: [w, h], format: g.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC });
async function run(options: FluidOptions, steps: number, pushes: Push[] = []) {
	const g = (await gpu())!, sim = new Sim(g, { seed: 1, ...options }, W, H), view = target(g).createView();
	await sim.ready; sim.clear();
	for (let i = 0; i < steps; i++) frame(g, sim, view, i ? [] : pushes);
	return { g, sim };
}
/** An element with one of the effects on it. */
const pixel = (c: HTMLCanvasElement, x: number, y: number) => { const two = new OffscreenCanvas(1, 1).getContext('2d')!; two.drawImage(c, -Math.floor(x * c.width), -Math.floor(y * c.height)); return [...two.getImageData(0, 0, 1, 1).data]; };
const element = (html: string, css = '') => { const e = document.createElement('div'); e.style.cssText = `width:200px;height:80px;margin:60px;${css}`; e.innerHTML = html; document.body.append(e); return e; };
const press = (e: Element, type = 'pointerdown', x = 0.3, y = 0.5) => { const b = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent(type, { clientX: b.x + x * b.width, clientY: b.y + y * b.height, bubbles: true, pointerId: 1, pointerType: 'mouse' })); };
const jets: Push[] = [
	{ at: [0.3, 0.5], velocity: [2, 0.3], dye: [1, 0.2, 0.1], radius: 0.08 },
	{ at: [0.7, 0.4], velocity: [-1.5, 0.8], dye: [0.1, 0.4, 1], radius: 0.06 }
];
const hash = (x: ArrayLike<number>) => { let h = 2166136261; for (let i = 0; i < x.length; i++) h = Math.imul(h ^ (x[i] * 4096), 16777619); return h >>> 0; };
const count = (x: ArrayLike<number>, f: (v: number) => boolean) => { let n = 0; for (let i = 0; i < x.length; i++) if (f(x[i])) n++; return n; };
/** Painted pixels of a live canvas. */
async function painted(c: HTMLCanvasElement, floor = 30) {
	await new Promise(requestAnimationFrame);
	const bitmap = await createImageBitmap(c), two = new OffscreenCanvas(c.width, c.height).getContext('2d')!;
	two.drawImage(bitmap, 0, 0);
	const { data } = two.getImageData(0, 0, c.width, c.height);
	let n = 0;
	for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) > floor) n++;
	return n;
}

let devices = 0;
const cases = {
	async filledLens() {
		const box = element('<button class="lens">+</button>', 'position:relative;width:320px;height:140px;margin:0');
		const lens = box.querySelector('button')!;
		lens.style.cssText = 'position:absolute;left:80px;top:35px;width:160px;height:70px;border-radius:36px;background:blue;box-shadow:0 1px 4px black';
		const inside = fluid({ resolution: 40, detail: 80, fade: 0, splats: [{ at: [.3, .5], dye: 'red', radius: .07 }] });
		const m = metaball({ bodies: '.lens', drag: true, paused: true, inside, accent: '#00ffff' });
		m(box); await m.ready;
		const g = (await gpu())!, sim: Sim = (stageOf(box) as any).inner;
		const peak = async (channel: number) => {
			m.step();
			const { data } = await dye(g, sim);
			let max = 0;
			for (let i = channel; i < data.length; i += 4) max = Math.max(max, data[i]);
			return max;
		};
		const red = await peak(0), clear = await peak(1);
		press(box, 'pointermove', .5, .5);
		const added = await peak(1);
		for (let i = 0; i < 12; i++) m.step();
		const held = await peak(1);
		const more = lens.cloneNode(true) as HTMLElement;
		more.style.cssText = 'position:absolute;left:10px;top:5px;width:44px;height:44px;background:red;box-shadow:0 1px 4px black';
		box.append(more);
		await until(() => more.style.boxShadow === 'none');
		const plates = [lens, more].map((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow]);
		m(null);
		await until(() => !box.querySelector('canvas'));
		return { red, clear, added, held, plates, restored: getComputedStyle(more).backgroundColor };
	},
	async touch() {
		const button = document.body.appendChild(document.createElement('button'));
		button.style.cssText = 'display:block;width:176px;height:88px;color:white;background:#061d35;border:none';
		button.textContent = 'Make a ripple';
		const title = element('Enamel', 'font:bold 48px Georgia;text-align:center;color:#b3261e;background:white;margin:0');
		const light = water({ look: 'light', hover: false, paused: true, maxDpr: 1.5 });
		const enamel = water({ look: 'enamel', hover: true, paused: true, maxDpr: 2 });
		light(button); enamel(title);
		await Promise.all([light.ready, enamel.ready]);
		const sample = (el: HTMLElement, f: typeof light) => {
			f.step(1 / 60);
			const c = el.querySelector('canvas')!, ctx = new OffscreenCanvas(c.width, c.height).getContext('2d')!;
			ctx.drawImage(c, 0, 0);
			return ctx.getImageData(0, 0, c.width, c.height).data;
		};
		const initial = sample(button, light);
		press(button, 'pointermove'); press(button, 'pointerdown');
		const waiting = sample(button, light);
		button.click();
		for (let i = 0; i < 4; i++) light.step();
		const ripple = sample(button, light);
		const rest = sample(title, enamel);
		// Touch the solid stem of the first letter. Colour alone cannot tell a
		// moving glaze from a shifting light. Measure displaced volume as well.
		const c = title.querySelector('canvas')!, row = Math.floor(c.height / 3);
		let x = 0;
		while (x < c.width && rest[4 * (row * c.width + x) + 3] < 245) x++;
		if (x === c.width) throw new Error('Missing enamel glyph');
		const contact = (type: string) => press(title, type, (x + 5) / c.width, (row + .5) / c.height);
		const { device } = (await gpu())!;
		const glaze = async () => {
			const stage = stageOf(title) as any, state: GPUBuffer = stage.state[stage.flip];
			const copy = device.createBuffer({ size: state.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
			const encoder = device.createCommandEncoder();
			encoder.copyBufferToBuffer(state, 0, copy, 0, state.size);
			device.queue.submit([encoder.finish()]);
			await copy.mapAsync(GPUMapMode.READ);
			const field = new Float32Array(copy.getMappedRange());
			let low = 0, high = 0, volume = 0;
			for (let i = 0; i < field.length; i += 2) {
				low = Math.min(low, field[i]); high = Math.max(high, field[i]); volume += field[i];
			}
			copy.destroy();
			return { low, high, volume };
		};
		contact('pointermove');
		for (let i = 0; i < 7; i++) enamel.step(1 / 60);
		const hover = sample(title, enamel), hollow = await glaze();
		let changed = 0, edges = 0;
		for (let i = 0; i < rest.length; i += 4) {
			if (Math.abs(hover[i] - rest[i]) > 5) changed++;
			if (hover[i + 3] !== rest[i + 3]) edges++;
		}
		contact('pointerdown');
		for (let i = 0; i < 8; i++) enamel.step(1 / 60);
		const pushed = await glaze();
		contact('pointerup'); contact('pointerleave');
		for (let i = 0; i < 60; i++) enamel.step(1 / 60);
		const settled = await glaze();
		const width = button.querySelector('canvas')!.width;
		light.set({ maxDpr: 1 });
		return {
			width, resized: button.querySelector('canvas')!.width,
			beforeClick: count(waiting, (x) => x > 0) - count(initial, (x) => x > 0),
			ripple: count(ripple, (x) => x > 12),
			changed, edges, hollow, pushed, settled
		};
	},
	async pacedContact() {
		// Control GPU completion without guessing how fast the host draws.
		const pending: (() => void)[] = [];
		GPUQueue.prototype.onSubmittedWorkDone = () => new Promise<undefined>((resolve) => pending.push(() => resolve(undefined)));
		const c = canvas(), f = fluid({ resolution: 48, bursts: { every: 1 } });
		f(c); await f.ready;
		const frames = async () => { for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); };
		await frames();
		const idle = pending.length;
		press(c); await frames();
		const contact = pending.length;
		press(c); press(c); await frames();
		const blocked = pending.length;
		pending.shift()?.(); await frames();
		const replay = pending.length;
		pending.shift()?.(); await frames();
		return [idle, contact, blocked, replay, pending.length];
	},
	async casing() {
		const b = document.body.appendChild(document.createElement('button'));
		b.style.cssText = 'width:142px;height:54px;border-radius:27px;padding:0;border:1px solid black;color:#fff';
		b.textContent = 'Obsidian';
		const f = fluid({ ...presets.obsidian, shape: undefined });
		f(b); await f.ready;
		await until(() => !stageOf(b)!.running);
		const c = b.querySelector('canvas')!, ctx = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!;
		const read = () => {
			f.step(0);
			ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(c, 0, 0);
			return ctx.getImageData(0, 0, c.width, c.height).data;
		};
		const rest = read(), still = !stageOf(b)!.running;
		press(b, 'pointerdown', .44);
		const awake = stageOf(b)!.running;
		f.set({ paused: true });
		for (let i = 0; i < 9; i++) f.step(1 / 60);
		const moves = hash(rest) !== hash(read());
		const sim = (stageOf(b) as any).sim;
		const surface = sim.debug().dye, job = sim.plan.paintSmall;
		f.set({ glass: { thickness: .094, frost: 0, reflectivity: 0 } });
		const clear = read();
		f.set({ glass: { thickness: .094, frost: .07, reflectivity: 0 } });
		const frosted = read();
		f.set({ glass: { thickness: .094, frost: .07, reflectivity: .9 } });
		const lit = read();
		let sharp = 0, soft = 0, rim = 0, side = 0;
		for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
			const i = 4 * (x + y * c.width);
			if (x > 60 && x < c.width - 60 && y > 17 && y < c.height - 17) {
				sharp += Math.abs(clear[i] - clear[i + 4]);
				soft += Math.abs(frosted[i] - frosted[i + 4]);
			}
			if (y < 10 && x === c.width / 2) rim = Math.max(rim, lit[i] - frosted[i]);
			if (x < 10 && y === c.height / 2) side = Math.max(side, lit[i] - frosted[i]);
		}
		return { still, awake, moves, sharp, soft, rim, side, corner: lit[3], same: job === sim.plan.paintSmall && surface === sim.debug().dye };
	},
	async metalFields() {
		// Compare both dispatch schedules on the same GPU, including a partial
		// tile, curved mask, unequal field sizes and changing ping-pong indices.
		const original = compiling.stops;
		async function sample(shared: boolean, stirred: boolean) {
			compiling.stops = shared;
			const { g, sim } = await run({
				shape: { type: 'circle', r: .48 }, resolution: 52, detail: 91,
				heat: stirred ? { lift: .12 } : undefined, viscosity: .0002, sharpness: stirred ? .5 : 0, light: 0
			}, 11, jets.map((p) => ({ ...p, heat: .5 })));
			const { advance, upper, carry } = (sim as any).plan;
			const fields = await Promise.all([texels(g, sim.debug().velocity), dye(g, sim)]);
			sim.destroy();
			return { shared: !!advance && advance === upper && advance === carry, fields };
		}
		try {
			const shared = [], errors = [];
			for (const stirred of [false, true]) {
				const a = await sample(false, stirred), b = await sample(true, stirred);
				shared.push(a.shared, b.shared);
				for (const [j, { data }] of a.fields.entries()) {
					let delta = 0, energy = 0;
					for (let i = 0; i < data.length; i++) {
						delta += (data[i] - b.fields[j].data[i]) ** 2;
						energy += data[i] ** 2;
					}
					errors.push(Math.sqrt(delta / energy));
				}
			}
			return { shared, errors };
		} finally { compiling.stops = original; }
	},
	async sharedPaint() {
		compiling.stops = true;
		const g = (await gpu())!, entries: string[] = [];
		const host = { ...g, job: ((...args) => { entries.push(args[1]); return g.job(...args); }) as Gpu['job'] };
		const options: FluidOptions = { shape: { type: 'circle', r: .48 }, resolution: 48, light: 0, background: null, fade: 0 };
		const sim = new Sim(host, options, 160, 80); await sim.ready; sim.clear();
		const { paint, advance } = (sim as any).plan, v = target(g, 160, 80);
		frame(g, sim, v.createView(), [{ at: [.5, .5], radius: .12, dye: 'red' }]);
		sim.set({ ...options, ink: true, heat: { lift: 2 }, sharpness: .45 }); await sim.ready;
		const next = (sim as any).plan, eager = entries.includes('copy');
		const same = !!paint && paint === next.paint && advance === next.advance;
		// Two sizes before the first blit compiles. Only the latest may win.
		sim.set(options, 200, 100); sim.set(options, 244, 122);
		await sim.ready;
		const result = await dye(g, sim);
		v.destroy(); sim.destroy();
		return { same, eager, size: [result.w, result.h], red: result.data[4 * (61 * 244 + 122)] };
	},
	async iconWave() {
		const b = document.body.appendChild(document.createElement('button'));
		b.innerHTML = '<svg width="40" height="40"><path d="M0 0L30 20"/></svg><span>Make a ripple</span>';
		const svg = b.querySelector('svg')!, path = b.querySelector('path')!, label = b.querySelector('span')!;
		const light = water({ look: 'light', hover: 'svg', paused: true });
		light(b); await light.ready;
		const waves = () => (stageOf(b) as any).presses.length;
		const enter = (to: Element, from: Element, pointerType = 'mouse') => {
			to.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType, relatedTarget: from }));
			return waves();
		};
		const counts = [enter(label, b), enter(svg, label), enter(path, svg)];
		press(svg, 'pointermove'); press(svg, 'pointermove', 0.8);
		counts.push(waves(), enter(label, path), enter(path, label), enter(svg, label, 'touch'));
		press(svg, 'pointerdown'); counts.push(waves());
		b.click(); counts.push(waves());
		return counts;
	},
	async engraving() {
		const button = element('+', 'font:bold 30px/44px Arial;text-align:center;width:44px;height:44px;border-radius:22px');
		const m = metaball({ look: 'mercury', pointer: 'push', paused: true });
		m(button); await m.ready;
		const c = button.querySelector('canvas')!, ctx = new OffscreenCanvas(30, 30).getContext('2d', { willReadFrequently: true })!;
		const read = () => {
			m.step(0);
			ctx.drawImage(c, 15 - c.width / 2, 15 - c.height / 2);
			return ctx.getImageData(0, 0, 30, 30).data;
		};
		const cut = read(), hidden = getComputedStyle(button).webkitTextFillColor;
		m.set({ emboss: false });
		await until(() => getComputedStyle(button).webkitTextFillColor !== hidden);
		const plain = read();
		let bright = 0, dark = 0;
		for (let i = 0; i < cut.length; i += 4) {
			const delta = cut[i + 1] - plain[i + 1];
			if (delta > 20) bright++;
			if (delta < -40) dark++;
		}
		press(button, 'pointermove', .9);
		for (let i = 0; i < 10; i++) m.step();
		const { forces, tip, bodies } = (stageOf(button) as any).drops;
		return { bright, dark, hidden, material: forces.material, repelled: tip.k < 0 && bodies[0].dx < -1 };
	},
	async divergence() {
		const out: Record<string, number> = {};
		for (const [name, o] of Object.entries<FluidOptions>({
			closed: {}, open: { open: true }, sides: { open: ['left', 'right'] }, wind: { open: true, wind: [1, 0], obstacles: { type: 'circle', r: 0.1 } },
			circle: { shape: { type: 'circle', r: 0.45 } }, ring: { shape: { type: 'circle', r: 0.48, inner: 0.2 } }, text: { shape: { type: 'text', text: 'FLUID' } }
		})) {
			const { g, sim } = await run(o, 60, jets), { w, data } = await texels(g, sim.debug().velocity);
			let left = 0, speed = 0;
			for (let y = 0; y < data.length / 4 / w - 1; y++) for (let x = 0; x < w - 1; x++) {
				const c = (y * w + x) * 4;
				left += (data[c + 4] - data[c] + data[c + w * 4 + 1] - data[c + 1]) ** 2; speed += data[c] ** 2 + data[c + 1] ** 2;
			}
			out[name] = Math.sqrt(left / speed);
			sim.destroy();
		}
		return out;
	},
	/** A 2x canvas learns its true size while the shaders compile, and may then need others. */
	async sharp() {
		const all = [{ ...presets.marbling }, { ...presets.afterglow }, { splats: [{ at: [0.5, 0.5], dye: 'red', radius: 0.3 }], fade: 0 }, { ...presets.marbling, detail: 100 }] as FluidOptions[];
		const on = all.map((o) => { const c = canvas(), f = fluid({ background: 'black', ...o }); c.style.height = '80px'; f(c); return [c, f] as const; });
		await wait(1); for (const [c] of on) c.style.height = '90px';
		await Promise.all(on.map(([, f]) => f.ready)); await wait(500);
		if (on[1][0].width !== 640) throw new Error(`canvas ${on[1][0].width} wide on a 2x screen`);
		return Promise.all(on.map(async ([c]) => (await painted(c)) / c.width / c.height));
	},
	async repeat() {
		const once = async (o: FluidOptions) => { const { g, sim } = await run(o, 90, jets); return hash((await dye(g, sim)).data); };
		return { a: await once({}), b: await once({}), other: await once({ swirl: 0 }) };
	},
	async sparks() {
		const g = (await gpu())!, sim = new Sim(g, { seed: 61, particles: { count: 512 } }, W, H), view = target(g).createView();
		await sim.ready;
		const replay = async () => {
			sim.clear();
			for (let i = 0; i < 7; i++) frame(g, sim, view, jets);
			const dots = (sim as any).dots as GPUBuffer;
			const to = g.device.createBuffer({ size: dots.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
			const e = g.device.createCommandEncoder();
			e.copyBufferToBuffer(dots, 0, to, 0, dots.size);
			g.device.queue.submit([e.finish()]);
			await to.mapAsync(GPUMapMode.READ);
			const values = new Float32Array(to.getMappedRange());
			const result = [hash(values), new Set(values.filter((_, i) => i % 4 === 0)).size];
			to.destroy();
			return result;
		};
		return [await replay(), await replay()];
	},
	async orbit() {
		const g = (await gpu())!, samples = [];
		for (const aspect of [1, 2]) {
			const sim = new Sim(g, { ...presets.ring, seed: 23, bursts: { ...presets.ring.bursts!, every: 0 } }, 240 * aspect, 240);
			await sim.ready;
			const fire = () => (sim as any).burst() as Push[];
			const a = fire(), b = fire();
			sim.clear();
			const replay = JSON.stringify(fire()) === JSON.stringify(a);
			const jets = [a, b].flatMap((pulse) => pulse.map(({ at: [u, v], velocity }, i) => {
				const x = (u - .5) * aspect, y = v - .5, [dx, dy] = velocity!;
				const [nextU, nextV] = pulse[(i + 1) % pulse.length].at;
				return { r: Math.hypot(x, y), tangent: x * dx + y * dy, turn: x * dy - y * dx, spacing: Math.hypot((u - nextU) * aspect, v - nextV) };
			}));
			samples.push({ jets, replay, rotated: a[0].at[0] !== b[0].at[0] });
			sim.destroy();
		}
		return samples;
	},
	async rawStroke() {
		const c = canvas(), f = fluid({ pointer: 'drag' });
		c.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:150px';
		f(c); await f.ready;
		const stage = stageOf(c) as any;
		const sample = (type: string, x: number, t: number) => {
			const e = new PointerEvent(type, { pointerId: 2, pointerType: 'touch', buttons: 1, clientX: x, clientY: 75, bubbles: true });
			Object.defineProperty(e, 'timeStamp', { value: t });
			c.dispatchEvent(e);
		};
		sample('pointerdown', 30, 100);
		sample('pointerrawupdate', 150, 110);
		const stroke = () => (stage.strokes(1 / 60) as Push[]).map(s => [s.from![0], s.at[0]]);
		const first = stroke();
		sample('pointermove', 105, 105); // an older report must not drag the tip back
		sample('pointermove', 135, 110); // the browser's resampled copy
		const duplicate = stroke();
		sample('pointermove', 270, 120); // still take normal moves without an early report
		return [first, duplicate, stroke()];
	},
	async quickStroke() {
		const c = canvas(), f = fluid({ pointer: 'drag' });
		c.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:150px';
		f(c); await f.ready;
		const stage = stageOf(c) as any;
		const send = (type: string, x: number) => c.dispatchEvent(new PointerEvent(type, {
			clientX: x, clientY: 75, pointerId: 2, buttons: +(type === 'pointerdown' || type === 'pointermove'), pointerType: 'touch', bubbles: true
		}));
		const end = (type: string) => {
			send('pointerdown', 30); send('pointermove', 270); send(type, 270);
			return (stage.strokes(1 / 60) as Push[]).map((s) => [s.from![0], s.at[0]]);
		};
		return [end('pointerup'), stage.strokes(1 / 60), end('pointercancel'), stage.pointer.size];
	},
	async thinBursts() {
		const g = (await gpu())!, shape = { type: 'rect' as const, x: 0.495, y: 0.25, w: 0.01, h: 0.5 };
		const sim = new Sim(g, { shape, resolution: 128, seed: 3, bursts: { every: 0, count: 64 } }, 400, 400);
		await sim.ready;
		const sample = () => (sim as any).burst() as Push[];
		const first = sample();
		sim.clear();
		const repeated = sample();
		sim.set({ shape: { ...shape, x: 0.245 }, resolution: 128, seed: 3, bursts: { every: 0, count: 64 } });
		await sim.ready;
		const onLine = (set: Push[], x: number) => set.filter(({ at: [u, v] }) => Math.abs(u - x) < 1 / 128 && v >= .25 && v <= .75).length;
		return [onLine(first, .5), onLine(sample(), .25), JSON.stringify(first) === JSON.stringify(repeated)];
	},
	async replay() {
		const g = (await gpu())!, c = canvas(), f = fluid({
			seed: 77, bursts: { every: 0.1, count: 2 }, pointer: { on: 'drag', heat: 0.75 },
			turbulence: { strength: 0.12 }, heat: { lift: 0, cooling: 1 }, background: '#000'
		});
		f(c); await f.ready;
		const stage = stageOf(c) as any;
		f.set({ paused: true });
		stage.wake = () => {};
		const replay = async () => {
			f.reset();
			f.set({ paused: false });
			const r = c.getBoundingClientRect();
			c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, buttons: 1, clientX: r.x + 63, clientY: r.y + 61 }));
			c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
			f.set({ paused: true });
			for (let i = 0; i < 21; i++) f.step();
			const { data } = await dye(g, stage.sim);
			return [hash(data), data.some((v, i) => i % 4 === 3 && v > 0.1)];
		};
		const first = await replay(), again = await replay();
		f.set({ seed: 78 });
		return { first, again, other: await replay() };
	},
	async bounds() {
		const { g, sim } = await run({ sharpness: 1, fade: 0 }, 120, [jets[0]]), { data } = await dye(g, sim);
		let max = 0, min = 0;
		for (const v of data) { max = Math.max(max, v); min = Math.min(min, v); }
		return { max, min, put: 1, bad: count(data, Number.isNaN) };
	},
	async solids() {
		const { g, sim } = await run({ shape: { type: 'circle', r: 0.45 }, obstacles: { type: 'circle', x: 0.5, y: 0.5, r: 0.12 }, fade: 0 }, 90, [{ at: [0.4, 0.5], velocity: [3, 0], dye: [1, 1, 1], radius: 0.3 }]);
		const { w, h, data } = await dye(g, sim);
		let inside = 0, outside = 0, fluid = 0;
		for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
			const r = Math.hypot((x + 0.5) / h - (0.5 * w) / h, (y + 0.5) / h - 0.5), v = data[(y * w + x) * 4];
			if (r < 0.11) inside = Math.max(inside, v); else if (r > 0.46) outside = Math.max(outside, v); else fluid = Math.max(fluid, v);
		}
		return { inside, outside, fluid };
	},
	async abuse() {
		const { g, sim } = await run({ swirl: 200, drag: 0, fade: 0, sharpness: 1 }, 120, Array.from({ length: 32 }, (_, i) => ({ at: [(i % 8) / 7, (i >> 3) / 3] as const, velocity: [1e6 * (i & 1 ? 1 : -1), 1e6], dye: [1e4, 0, 0] as const, radius: 0.1 })));
		const { data } = await dye(g, sim);
		return { bad: count(data, (v) => !Number.isFinite(v)) };
	},
	async motion() {
		const speed = async (o: FluidOptions, steps: number) => {
			const { g, sim } = await run(o, steps, jets), { data } = await texels(g, sim.debug().velocity);
			let sum = 0, max = 0;
			for (let i = 0; i < data.length; i += 4) { const s = Math.hypot(data[i], data[i + 1]); sum += s * s; max = Math.max(max, s); }
			sim.destroy();
			return { rms: Math.sqrt((sum * 4) / data.length), max };
		};
		const wind = { open: true, wind: [2, 0], obstacles: { type: 'circle', x: 0.3, r: 0.1 }, viscosity: 1e-2 } as const;
		return { early: await speed({}, 60), late: await speed({}, 400), wild: await speed({ swirl: 500, drag: 0 }, 400), wilder: await speed({ swirl: 500, drag: 0 }, 1600), honey: await speed(wind, 240) };
	},
	async grow(list: number[]) {
		const out: Record<string, number[]> = {};
		await Promise.all(list.flatMap((swirl) => [0, 0.2].map(async (drag) => {
			const { g, sim } = await run({ swirl, drag }, 1, jets), view = target(g).createView(), row: number[] = [];
			for (let i = 1; i <= 2400; i++) { frame(g, sim, view); if (i % 200 === 0) { const { data } = await texels(g, sim.debug().velocity); let s = 0; for (let k = 0; k < data.length; k += 4) s += data[k] ** 2 + data[k + 1] ** 2; if (i % 600 === 0) row.push(+Math.sqrt((s * 4) / data.length).toFixed(3)); } }
			out[`swirl ${swirl} drag ${drag}`] = row; sim.destroy();
		})));
		return out;
	},
	// Also run this case on an actual compatibility GPU. Frame counts alone
	// missed a broken tile reduction on Adreno that froze the downstream dye.
	async mobileValve() {
		const c = canvas();
		c.style.cssText = 'width:392px;height:83px';
		const f = fluid({ ...presets.teslaValve, seed: 11, paused: true, resolution: 64, detail: 84, maxDpr: 1.5, bloom: null });
		const release = f(c);
		if (!await f.ready) throw new Error('WebGPU required');
		const { gpu: g, sim } = stageOf(c) as unknown as { gpu: Gpu; sim: Sim };
		const peaks: number[] = [];
		for (let i = 1; i <= 300; i++) {
			f.step(1 / 60);
			if ([1, 2, 6, 60, 180, 300].includes(i)) {
				const { data } = await texels(g, sim.debug().velocity);
				let peak = 0;
				for (const v of data) peak = Math.max(peak, Math.abs(v));
				peaks.push(peak);
			}
		}
		const { data, w } = await dye(g, sim);
		let downstream = 0;
		for (let i = 0; i < data.length; i += 4) if (i / 4 % w > w * .6) downstream += data[i + 2];
		release(); c.remove();
		return { peaks, downstream };
	},
	async tesla() {
		// Leave the opening splats out. The sustained inlet itself must glow.
		const c = canvas(), f = fluid({ ...presets.teslaValve, seed: 704, paused: true, splats: [] });
		c.style.cssText = 'width:608px;height:128px';
		f(c); await f.ready;
		for (let i = 0; i < 120; i++) f.step(1 / 60);
		const two = new OffscreenCanvas(608, 128).getContext('2d')!;
		two.drawImage(c, 0, 0, 608, 128);
		const { data } = two.getImageData(0, 0, 608, 128);
		let inlet = 0, coloured = 0;
		for (let y = 0; y < 128; y++) for (let x = 0; x < 268; x++) {
			const i = (608 * y + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
			if (x >= 6 && x < 72 && y >= 57 && y < 74) inlet += (r + g + b) / 3;
			if (x >= 122 && g - r > 45 && b > 100) coloured++;
		}
		// At the far end, before the jet arrives, warm a cold patch without adding more dye.
		const at = [0.98, 0.38] as const;
		f.splat({ at, dye: [4, 4, 4], radius: 0.04 }); f.step();
		const cold = pixel(c, ...at)[0];
		f.splat({ at, heat: 1, radius: 0.04 }); f.step();
		const hot = pixel(c, ...at)[0];
		f(null); c.remove();
		return { inlet: inlet / (66 * 17), coloured, cold, hot };
	},
	async looks() {
		const out: Record<string, number> = {};
		for (const [name, o] of Object.entries(presets)) {
			const page = ['reveal', 'ripple', 'cursor', 'title', 'sign'].includes(name), host = page ? element('Fluid', 'width:320px;height:200px;margin:0;color:transparent;font:800 110px/200px Arial') : canvas();
			const sky = new OffscreenCanvas(256, 160), x = sky.getContext('2d')!, g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, 'red'); g.addColorStop(1, 'blue'); x.fillStyle = g; x.fillRect(0, 0, 256, 160);
			const f = fluid({ ...o, seed: 3, ...(name === 'ripple' && { background: sky }) });
			f(host); await f.ready;
			const c = host.querySelector('canvas') ?? host as HTMLCanvasElement;
			if (page) f.splat({ at: [0.5, 0.5], velocity: [1, 0.5], dye: [6, 5, 4], radius: 0.1 });
			if (o.fill?.develop) {
				for (let i = 0; i < 30 * (o.fill.develop + 4); i++) f.step(1 / 30);
			} else for (let i = 0; i < 30; i++) f.step();
			const { width, height } = c, two = new OffscreenCanvas(width, height).getContext('2d')!;
			two.drawImage(c, 0, 0);
			const { data } = two.getImageData(0, 0, width, height), shades = new Set<number>();
			for (let i = 0; i < data.length; i += 4) shades.add((data[i + 3] >> 3) << 15 | (data[i] >> 3) << 10 | (data[i + 1] >> 3) << 5 | data[i + 2] >> 3);
			out[name] = shades.size; f(null); host.remove();
		}
		return out;
	},
	async special() {
		const g = (await gpu())!, out: Record<string, number> = {};
		await Promise.all(Object.entries(presets).filter(([, o]) => !isSharp(o)).map(async ([name, o]) => {
			const shots = await Promise.all((['once', 'twice', 'drawn'] as const).map(async (how) => {
				LARGE.pixels = how === 'drawn' ? 0 : 6e5; const sim = new Sim(g, { ...o, seed: 3, particles: how === 'twice' ? { count: 0 } : null }, W, H), own = target(g); Object.defineProperty(sim, 'drawn', { value: how === 'drawn' }); await sim.ready; sim.clear();
				for (let i = 0; i < 40; i++) frame(g, sim, own.createView(), i ? [] : o.splats ?? []);
				const to = g.device.createBuffer({ size: 1280 * H, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = g.device.createCommandEncoder();
				e.copyTextureToBuffer({ texture: own }, { buffer: to, bytesPerRow: 1280 }, [W, H]); g.device.queue.submit([e.finish()]);
				await to.mapAsync(GPUMapMode.READ); sim.destroy(); return new Uint8Array(to.getMappedRange());
			}));
			// Rounding differs between a render target and a storage texture, so ask how many pixels are visibly off.
			out[name] = Math.max(...[1, 2].map((k) => count(shots[0].map((v, i) => Math.abs(v - shots[k][i])), (v) => v > 12) / shots[0].length));
		}));
		return out;
	},
	/** Dry paint beside wet paint, over four frames in a row. */
	async steady() {
		const e = element('', 'width:600px;height:200px;margin:0'), f = ink({ wash: false, paused: true }); f(e); await f.ready;
		const c = e.querySelector('canvas')!, look = () => { const two = new OffscreenCanvas(300, 200).getContext('2d')!; two.drawImage(c, 0, 0); return two.getImageData(0, 0, 300, 200).data; };
		f.dab({ x: 100, y: 100, to: [200, 110], radius: 20, pigment: 0, water: 0.2, amount: 0.3 });
		for (let i = 0; i < 700; i++) { if (i % 100 === 99) f.dab({ x: 500, y: 100, radius: 12, pigment: 2, water: 0.5 }); f.step(1 / 60); if (i % 20 === 0) await wait(2); }
		const shots = [0, 1, 2, 3].map(() => { f.step(1 / 60); return look(); });
		return { painted: count(shots[0], (v) => v < 200) > 1000, change: Math.max(...shots.slice(1).map((s) => { let most = 0; s.forEach((v, i) => { most = Math.max(most, Math.abs(v - shots[0][i])); }); return most; })) };
	},
	/** A switch far wider than its chosen option, after a while. */
	async wide() {
		const e = element('<label><input type="radio" checked><span>A</span></label>', 'width:600px;height:60px;margin:0;background:#ddd'), f = water({ lens: 'input:checked + span' }); f.set({ paused: true }); f(e); await f.ready;
		press(e, 'pointerdown', 0.7); for (let i = 0; i < 90; i++) { f.step(1 / 60); if (i % 10 === 0) await wait(2); }
		return (await painted(e.querySelector('canvas')!, 120)) / 36000;
	},
	/** A liquid button on a page that changes from light to dark: its colour before, after, and once the effect has gone. */
	async theme() {
		const sheet = document.head.appendChild(document.createElement('style')), e = element('', 'width:100px;height:40px;transition:background .2s'), f = water();
		const middle = async () => { await wait(80); f.step(1 / 60); const c = e.querySelector('canvas')!, two = new OffscreenCanvas(c.width, c.height).getContext('2d')!; two.drawImage(c, 0, 0); return two.getImageData(c.width / 2, c.height / 2, 1, 1).data[0]; };
		e.className = 'themed'; sheet.textContent = '.themed{background:#ddd;color:#111}'; f.set({ paused: true }); f(e); await f.ready;
		const light = await middle(); sheet.textContent = '.themed{background:#222;color:#eee}'; f.set({}); const dark = await middle(); f(null); for (let i = 0; i < 40 && getComputedStyle(e).backgroundColor !== 'rgb(34, 34, 34)'; i++) await wait(50); // its own transition, on a busy machine
		return { light, dark, after: getComputedStyle(e).backgroundColor };
	},
	/** Elements while their shaders are still compiling: nothing about them may have changed yet. */
	async waiting() {
		const css = 'background:rgb(1, 2, 3);color:rgb(9, 9, 9)', seen: string[] = [], look = (e: Element) => { const s = getComputedStyle(e); return [s.backgroundColor, s.getPropertyValue('-webkit-text-fill-color')].join(); }, slow = GPUDevice.prototype, { createComputePipelineAsync: c, createRenderPipelineAsync: r } = slow;
		slow.createComputePipelineAsync = async function (this: GPUDevice, x) { await wait(150); return c.call(this, x); } as typeof c; slow.createRenderPipelineAsync = async function (this: GPUDevice, x) { await wait(150); return r.call(this, x); } as typeof r;
		const all = [metaball({ look: 'mercury' }), water(), water({ look: 'enamel' }), fluid({ shape: 'text' })].map((f) => { const e = element('Label', css); f(e); return { f, e }; });
		await wait(90); for (const { e } of all) seen.push(look(e));
		await Promise.all(all.map(({ f }) => f.ready)); Object.assign(slow, { createComputePipelineAsync: c, createRenderPipelineAsync: r });
		return { seen, then: all.map(({ e }) => look(e)) };
	},
	/** The effects on elements, painted from the compute pass and drawn in a pass of their own. */
	async alike() {
		const out: Record<string, number> = {}, all: Record<string, () => any> = {
			glass: () => metaball(), mercury: () => metaball({ look: 'mercury' }), gel: () => metaball({ look: 'gel' }), inside: () => metaball({ inside: fluid({ sources: [{ at: [0.5, 0.5], dye: 'red', radius: 0.3, rate: 60 }], fade: 0 }) }), pool: () => water(), light: () => water({ look: 'light' }), enamel: () => water({ look: 'enamel' }), ink: () => ink({ seed: 2 })
		};
		for (const [name, make] of Object.entries(all)) {
			const shots: Uint8ClampedArray[] = [];
			for (const pixels of [6e5, 0]) {
				LARGE.pixels = pixels;
				const e = element('Fluid', 'font:800 60px/80px Arial;background:#2a4fc6;color:#fff;border-radius:20px'), f = make(); f.set({ paused: true }); f(e); await f.ready;
				press(e); for (let i = 0; i < 12; i++) f.step(1 / 60);
				const c = e.querySelector('canvas')!, two = new OffscreenCanvas(c.width, c.height).getContext('2d')!; two.drawImage(c, 0, 0);
				shots.push(two.getImageData(0, 0, c.width, c.height).data); f(null); await wait(20); e.remove();
			}
			LARGE.pixels = 6e5;
			const e = element('Fluid', 'width:900px;height:900px'), f = make(); f(e); await f.ready; e.style.display = 'none'; await wait(60); e.style.display = ''; await wait(60); f(null); await wait(20); e.remove();
			out[name] = count(shots[0], (v) => v > 0) < 1000 ? 1 : count(shots[0].map((v, i) => Math.abs(v - shots[1][i])), (v) => v > 12) / shots[0].length;
		}
		return out;
	},
	async ink() {
		const g = (await gpu())!, sim = new Sim(g, { ink: true, background: null, swirl: 0, fade: 0, resolution: 32 }, 64, 64);
		await sim.ready; sim.clear();
		const c = new OffscreenCanvas(64, 64), x = c.getContext('webgpu')!;
		x.configure({ device: g.device, format: g.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING });
		frame(g, sim, x.getCurrentTexture().createView(), [{ at: [0.5, 0.5], dye: '#ffff00', radius: 2 }, { at: [0.5, 0.5], dye: '#00ffff', radius: 2 }]);
		const page = new OffscreenCanvas(64, 64).getContext('2d')!; page.fillStyle = '#fff'; page.fillRect(0, 0, 64, 64); page.drawImage(c, 0, 0);
		return [...page.getImageData(32, 32, 1, 1).data.slice(0, 3)];
	},
	async veil() {
		const picture = new OffscreenCanvas(40, 40), p = picture.getContext('2d')!; p.fillStyle = 'rgb(255 0 0)'; p.fillRect(0, 0, 40, 40);
		const c = canvas(), f = fluid({ background: picture, veil: 'rgb(0 0 255)', fade: 0, paused: true, pointer: false }); f(c); await f.ready;
		const at = (x: number) => { f.step(); const two = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!; two.drawImage(c, 0, 0); return [...two.getImageData(x, 100, 1, 1).data.slice(0, 3)]; };
		const covered = at(160); f.splat({ at: [0.5, 0.5], dye: [6, 6, 6], radius: 0.1 }); at(160);
		const wiped = at(160), corner = at(4);
		f.set({ background: 'rgb(0 255 0)', veil: null }); await wait(500); const swapped = at(4);
		return { covered, wiped, corner, swapped };
	},
	/** The pointer moving over a fluid for 40 frames, and what the canvas shows after each. `on` says on which frames the mouse reports. */
	async strokes() {
		const picture = new OffscreenCanvas(320, 200), p = picture.getContext('2d')!, ramp = p.createLinearGradient(0, 0, 320, 0); ramp.addColorStop(0, 'black'); ramp.addColorStop(1, 'white'); p.fillStyle = ramp; p.fillRect(0, 0, 320, 200);
		const play = async (o: FluidOptions, frames: number, see: (px: Uint8ClampedArray) => number, on = (_: number) => true) => {
			const c = canvas(), f = fluid({ ...o, seed: 1, bursts: null }); c.style.cssText = 'position:fixed;left:0;top:0'; f(c); await f.ready;
			Object.assign(stageOf(c)!, { wake() {} }); await new Promise(requestAnimationFrame); // from here only step() moves it
			const out: number[] = [];
			for (let i = 0; i < frames; i++) {
				if (i < 40 && on(i)) dispatchEvent(new PointerEvent('pointermove', { clientX: 80 + 4 * i, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
				f.step(); const two = new OffscreenCanvas(320, 200).getContext('2d')!; two.drawImage(c, 0, 0, 320, 200); out.push(see(two.getImageData(0, 0, 320, 200).data));
			}
			f(null); c.remove(); return out;
		};
		const darkest = (px: Uint8ClampedArray) => { let low = 255; for (let i = 0; i < px.length; i += 4) low = Math.min(low, Math.max(px[i], px[i + 1], px[i + 2])); return low; };
		const open = (px: Uint8ClampedArray) => count(px.filter((_, i) => i % 4 === 0), (v) => v < 128) / 64000, grey = (px: Uint8ClampedArray) => { let s = 0; for (let x = 100; x < 220; x++) s += px[(100 * 320 + x) * 4]; return s / 120; };
		const pull = { ...presets.ripple, background: picture };
		return {
			ink: Math.min(...await play({ ink: true, background: 'white' }, 40, darkest)), cover: (await play({ ...presets.reveal, veil: 'white', background: 'black' }, 40, open)).at(-1),
			even: await play(pull, 160, grey), uneven: await play(pull, 160, grey, (i) => [0, 1, 3].includes(i % 5)), idle: await play(pull, 20, grey, () => false)
		};
	},
	async html() {
		if (!canDrawHtml()) return { supported: false };
		const c = canvas(), box = document.createElement('div');
		box.innerHTML = '<button style="all:unset;display:block;width:160px;height:200px;background:rgb(0 128 255)">x</button>';
		c.append(box);
		let clicks = 0; box.firstElementChild!.addEventListener('click', () => clicks++);
		const f = fluid({ background: box, pointer: false }); f(c); await f.ready; await wait(300);
		f.step();
		const two = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!; two.drawImage(c, 0, 0);
		(document.elementFromPoint(80, 100) as HTMLElement).click();
		return { supported: true, left: [...two.getImageData(40, 100, 1, 1).data], right: [...two.getImageData(280, 100, 1, 1).data], clicks };
	},
	async remount() {
		const c = canvas(), a = fluid({ fade: 0, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] }), stop = a(c)!;
		await a.ready; await wait(100);
		stop();
		const b = fluid({ fade: 0 }), again = b(c)!;
		await wait(100);
		const kept = (await painted(c)) > 1000, running = c.dataset.fluid === 'running';
		again(); await wait(50);
		return { kept, running, freed: c.dataset.fluid === undefined };
	},
	async survivor() {
		const real = GPUAdapter.prototype.requestDevice;
		GPUAdapter.prototype.requestDevice = function (...a) { devices++; return real.apply(this, a); };
		const f = fluid({ fade: 0, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] }); f(document.querySelector('canvas')); await f.ready; await wait(100);
	},
	async survived() {
		const c = document.querySelector('canvas')!;
		let shown = 0;
		for (let i = 0; i < 100 && !(devices > 1 && shown > 100); i++) { await wait(200); shown = await painted(c).catch(() => 0); } // a busy computer takes its time to start a new GPU process
		return { devices, painted: shown > 100, state: c.dataset.fluid };
	},
	async early() {
		const c = canvas();
		fluid()(c)!();
		await wait(1500);
		return { state: c.dataset.fluid ?? null };
	},
	async many() {
		dense();
		let devices = 0;
		const real = GPUAdapter.prototype.requestDevice;
		GPUAdapter.prototype.requestDevice = function (...a) { devices++; return real.apply(this, a); };
		const all = Array.from({ length: 25 }, () => { const c = canvas(), f = fluid(); c.style.cssText = 'width:80px;height:50px'; f(c); return { c, f }; });
		await Promise.all(all.map((x) => x.f.ready)); await wait(100);
		return { devices, running: all.filter((x) => x.c.dataset.fluid === 'running').length };
	},
	async resize() {
		const c = canvas(), f = fluid({ fade: 0, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] });
		f(c); await f.ready; await wait(100);
		const before = await painted(c);
		c.style.cssText += 'width:400px;height:300px'; await wait(200);
		const after = await painted(c), size = [c.width, c.height];
		const free = canvas(); free.style.cssText = 'width:auto;height:auto';
		const u = fluid(); u(free); await u.ready; await wait(200);
		return { before, after, size, unsized: [free.width, free.height] };
	},
	async quietScroll() {
		const c = canvas(), wall = element('', 'position:absolute;margin:0;left:24px;top:36px;width:40px;height:60px');
		const f = fluid({ background: null, obstacles: { type: 'element', element: wall }, pointer: { on: 'drag' } });
		f(c); await f.ready;
		const stage = stageOf(c) as any, g = (await gpu())!;
		await until(() => !stage.running);
		const before = stage.sim.debug().velocity;
		let textures = 0, submits = 0;
		const make = g.device.createTexture.bind(g.device), send = g.device.queue.submit.bind(g.device.queue);
		g.device.createTexture = (spec) => { textures++; return make(spec); };
		g.device.queue.submit = (jobs) => { submits++; send(jobs); };
		for (let i = 0; i < 12; i++) {
			wall.style.left = (28 + i * 10) + 'px';
			dispatchEvent(new Event('scroll'));
			await new Promise(requestAnimationFrame);
		}
		await wait(250);
		const idle = { textures, submits, asleep: !stage.running, kept: stage.sim.debug().velocity === before };
		f.splat({ at: [0.5, 0.33], dye: 'red', radius: 0.22 });
		await until(() => stage.sim.brightest > 0);
		const { data, w } = await dye(g, stage.sim);
		const red = (x: number) => data[(w * 64 + x) * 4];
		return { idle, wall: red(159), side: red(110) };
	},
	async sleep() {
		const c = canvas(), f = fluid({ fade: 60, splats: [{ at: [0.5, 0.5], dye: 'white' }] });
		let frames = 0;
		const real = GPUCanvasContext.prototype.getCurrentTexture;
		GPUCanvasContext.prototype.getCurrentTexture = function () { frames++; return real.call(this); };
		f(c); await f.ready; await wait(800);
		frames = 0; await wait(200);
		const asleep = frames === 0;
		f.splat({ at: [0.5, 0.5], dye: 'red' }); await wait(50);
		return { asleep, awake: frames > 0 };
	},
	async pointer() {
		const c = canvas(), f = fluid({ fade: 0 });
		f(c); await f.ready;
		for (let i = 0; i < 12; i++) { dispatchEvent(new PointerEvent('pointermove', { clientX: 60 + i * 15, clientY: 100, pointerId: 1, pointerType: 'mouse' })); await new Promise(requestAnimationFrame); }
		return { painted: await painted(c) };
	},
	async reduced() {
		const c = canvas(), f = fluid({ fade: 0, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] });
		f(c); await f.ready; const shot = (await painted(c)) > 100;
		const paper = canvas(), colour = fluid({ ...presets.afterglow, seed: 4 });
		colour(paper); await colour.ready;
		// A frozen initial exposure would leave a blank cream rectangle.
		colour.step(0);
		const developed = Array.from({ length: 9 }, (_, i) => pixel(paper, .1 + .1 * i, .5))
			.some(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 50);
		let frames = 0;
		const real = GPUCanvasContext.prototype.getCurrentTexture;
		GPUCanvasContext.prototype.getCurrentTexture = function () { frames++; return real.call(this); };
		await wait(200);
		return { frames, painted: shot, developed };
	},
	/** Every effect on page elements: mounts, draws, shares the device and one submit per frame, and leaves the element as it was. */
	async controls() {
		dense();
		let devices = 0, submits = 0, frames = 0;
		const real = GPUAdapter.prototype.requestDevice, submit = GPUQueue.prototype.submit;
		GPUAdapter.prototype.requestDevice = function (...a) { devices++; return real.apply(this, a); };
		const all = [
			[element('Words', 'font:bold 60px Arial;color:red'), fluid({ shape: 'text', splats: jets as never })], [element('<b>Page</b>'), fluid({ veil: '#123', background: null })],
			[element('Button', 'background:rgb(1, 2, 3);border-radius:40px'), metaball()], [element('<i style="display:inline-block;width:30px;height:30px">1</i> <i style="display:inline-block;width:30px;height:30px">2</i>'), metaball({ bodies: 'i', look: 'gel' })],
			[element('Wave', 'background:rgb(42, 79, 198);color:#fff'), water()], [element('Light'), water({ look: 'light' })], [element('Enamel', 'font:bold 50px Georgia;color:green'), water({ look: 'enamel' })],
			[element('Paper'), ink()], [element('Glass', 'border-radius:20px'), glass()]
		] as [HTMLElement, ReturnType<typeof fluid>][];
		const before = all.map(([e]) => e.outerHTML), stops = all.map(([e, f]) => f(e)!);
		const ready = await Promise.all(all.map(([, f]) => f.ready)); await wait(300);
		GPUQueue.prototype.submit = function (...a) { submits++; return submit.apply(this, a); };
		const mounted = all.map(([e]) => e.dataset.fluid ?? e.style.getPropertyValue('backdrop-filter').slice(0, 4));
		for (let i = 0; i < 10; i++) { for (const [e] of all) { press(e, 'pointermove', 0.2 + i * 0.05); press(e, 'pointerdown', 0.2 + i * 0.05); } await new Promise(requestAnimationFrame); frames++; }
		const perFrame = submits / frames;
		for (const stop of stops) stop();
		await wait(100);
		return { ready, mounted, devices, perFrame, same: all.map(([e], i) => e.outerHTML === before[i] || [e.outerHTML, before[i]]) };
	},
	/** Presses set controls moving; left alone they stop drawing. */
	async rest() {
		const all = [[element('A', 'background:#fff;border-radius:40px'), metaball()], [element('B', 'background:#2a4fc6'), water()], [element('C', 'font:bold 50px Arial'), water({ look: 'enamel' })], [element('D'), ink({ wash: false })]] as [HTMLElement, ReturnType<typeof ink>][];
		for (const [e, f] of all) { f(e); await f.ready; }
		await wait(300);
		const drawn = new Map<unknown, number>(), real = GPUCanvasContext.prototype.getCurrentTexture, counts = async (ms: number) => { drawn.clear(); await wait(ms); return all.map(([e]) => drawn.get(e.querySelector('canvas')) ?? 0); };
		GPUCanvasContext.prototype.getCurrentTexture = function () { drawn.set(this.canvas, (drawn.get(this.canvas) ?? 0) + 1); return real.call(this); };
		for (const [e] of all.slice(0, 3)) { press(e); press(e, 'pointermove', 0.4); press(e, 'pointermove', 0.45); press(e, 'pointerup'); }
		all[3][1].dab({ x: 50, y: 40, radius: 10, pigment: 0, water: 0.01 });
		const moving = await counts(300);
		press(document.documentElement, 'pointerleave', 2, 2); dispatchEvent(new PointerEvent('pointermove', { clientX: 9999, clientY: 9999, pointerId: 1, pointerType: 'mouse' }));
		await wait(5500);
		return { moving: moving.map((n) => n > 3), later: await counts(500) };
	},
	/** The least contrast between a label and the liquid behind it while waves run under it. */
	async contrast() {
		const out: number[] = [];
		for (const [fill, text, light] of [['rgb(42, 79, 198)', '#fff', 1], ['rgb(232, 229, 222)', 'rgb(26, 28, 33)', 0.0116], ['rgb(21, 26, 38)', 'rgb(233, 237, 244)', 0.84]] as const) {
			const e = element('<span style="position:relative">Label text</span>', `background:${fill};color:${text};display:grid;place-items:center;font:600 18px Arial`), f = water({ paused: true });
			f(e); await f.ready;
			const c = e.querySelector('canvas')!, two = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!, a = c.getBoundingClientRect(), b = e.querySelector('span')!.getBoundingClientRect(), k = c.width / a.width; let least = 99;
			for (let i = 0; i < 40; i++) {
				if (i % 5 === 0) press(e, 'pointerdown', 0.2 + (i % 7) * 0.1, 0.4);
				f.step(); two.clearRect(0, 0, c.width, c.height); two.drawImage(c, 0, 0);
				const { data } = two.getImageData((b.x - a.x) * k, (b.y - a.y) * k, b.width * k, b.height * k), L = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
				for (let j = 0; j < data.length; j += 4) { const l = 0.2126 * L(data[j]) + 0.7152 * L(data[j + 1]) + 0.0722 * L(data[j + 2]); least = Math.min(least, (Math.max(l, light) + 0.05) / (Math.min(l, light) + 0.05)); }
			}
			out.push(least);
		}
		return out;
	},
	async newSheet() {
		const paper = element('', 'width:300px;height:200px;margin:0'), sheet = ink({ paused: true });
		sheet(paper); await sheet.ready;
		const state = stageOf(paper) as unknown as { state: GPUTexture[][]; flip: number }, g = (await gpu())!;
		const marks = async () => {
			const fields = await Promise.all(state.state[state.flip].map((t: GPUTexture) => texels(g, t)));
			return fields.some(({ data }) => data.some(v => v !== 0));
		};
		sheet.step();
		const opened = await marks();
		sheet.dab({ x: 100, y: 100, radius: 30, pigment: 2, delay: 10 });
		sheet.reset();
		for (let i = 0; i < 30; i++) sheet.step();
		const cleared = !await marks();
		sheet.dab({ x: 120, y: 80, radius: 20, pigment: 1 });
		sheet.step();
		return { opened, cleared, repainted: await marks() };
	},
	/** Pigment on the sheet just after painting and after it has dried, and water left. */
	async drying() {
		const g = (await gpu())!, e = element('', 'width:300px;height:200px;margin:0'), f = ink({ wash: false, paused: true }); f(e); await f.ready;
		f.dab({ x: 60, y: 100, to: [240, 100], radius: 30, pigment: 1, water: 1, amount: 0.3 });
		const total = async () => { const s = stageOf(e) as any, [a, b, c] = await Promise.all(s.state[s.flip].map((t: GPUTexture) => texels(g, t))); let water = 0, paint = 0; for (let i = 0; i < b.data.length; i += 4) { water = Math.max(water, a.data[i + 2]); paint += b.data[i + 1] + c.data[i + 1]; } return { water, paint }; };
		for (let i = 0; i < 4; i++) f.step(); const wet = await total();
		for (let i = 0; i < 900; i++) { f.step(); if (i % 100 === 0) await g.device.queue.onSubmittedWorkDone(); } const dry = await total();
		return { wet: wet.water, dry: dry.water, kept: dry.paint / wet.paint };
	},
	async unsupported() {
		const c = canvas(), f = fluid({ background: 'rgb(10, 20, 30)' });
		f(c);
		const css = 'background:rgb(1, 2, 3);display:inline-grid;width:auto;height:auto', b = element('Plain', css), h = element('Plain', css), size = (e: Element) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height, e.childElementCount].join(), was = size(b);
		const m = metaball(), t = fluid({ shape: 'text' }); m(b); t(h); await m.ready; await t.ready; // a button must stay a button
		const round = canvas(), r = fluid({ shape: { type: 'circle', r: 0.4 }, background: null, splats: [{ at: [0.5, 0.5], dye: 'red', radius: 0.2 }] }); r(round); await r.ready;
		return { ready: await f.ready, state: c.dataset.fluid, background: pixel(c, 0.02, 0.02), button: getComputedStyle(b).backgroundColor, kept: [size(b) === was, size(h) === was], middle: pixel(round, 0.5, 0.5), corner: pixel(round, 0.02, 0.02) };
	},
	/** Share of the dye that is left after 10 s of stirring, by fade and frame rate. */
	async kept() {
		const total = async (g: Gpu, sim: Sim) => { const { data } = await texels(g, sim.debug().dye); let n = 0; for (let i = 0; i < data.length; i += 4) n += data[i]; return n; };
		return Promise.all([0, 0.02, 0.1].flatMap((fade) => [30, 60, 120].map(async (hz) => {
			const { g, sim } = await run({ fade, swirl: 0, drag: 0.3, sharpness: 1, detail: 128 }, 1, [{ at: [0.5, 0.5], velocity: [1, 0.4], dye: [0.7, 0, 0], radius: 0.25 }]), first = await total(g, sim), view = target(g).createView();
			for (let i = 0; i < 10 * hz; i++) { frame(g, sim, view, [], 1 / hz); if (i % 200 === 199) await g.device.queue.onSubmittedWorkDone(); }
			const last = await total(g, sim); sim.destroy(); return [fade, hz, last / first];
		})));
	},
	/** Effects far down the page cost nothing until someone scrolls there, and take what they are told until then. */
	async far() {
		let shaders = 0;
		const real = GPUDevice.prototype.createComputePipelineAsync; GPUDevice.prototype.createComputePipelineAsync = function (...a) { shaders++; return real.apply(this, a); };
		const top = canvas(), space = document.body.appendChild(document.createElement('div')), c = canvas(), d = element('Far', 'background:#fff'), one = fluid(), f = fluid({ background: '#00f', pointer: false, splats: [] }), m = metaball(); space.style.height = '4000px';
		one(top); f(c); m(d); let ran = false; void f.ready.then(() => (ran = true)); await one.ready; await wait(300);
		const before = [ran, c.dataset.fluid ?? null, d.dataset.fluid ?? null], made = shaders;
		press(d, 'pointermove', 0.5); press(d, 'pointerdown', 0.5); f.step(); m.set({ look: 'gel' }); f.set({ background: '#0f0' }); f.splat({ at: [0.5, 0.5], dye: '#f00', radius: 0.3 });
		scrollTo(0, document.body.scrollHeight); const after = [await f.ready, await m.ready]; await wait(100); f.step(0);
		return { before, after, more: shaders > made, corner: pixel(c, 0.01, 0.01), middle: pixel(c, 0.5, 0.5)[0] };
	},
	/** What a page can do to an effect: attach it early, twice, to several elements, take it away at once, feed it nonsense. */
	async life() {
		dense();
		const at = (f: { step(s: number): void }, c: HTMLCanvasElement) => { f.step(0); return pixel(c, 0.5, 0.5).slice(0, 3).join(); }, canvasOf = (e: Element) => e.querySelector('canvas')!, box = () => element('text', 'width:80px;height:40px'), blue = { background: '#00f', pointer: false, splats: [] } as const, out: Record<string, unknown> = {};
		const early = document.createElement('div'); early.style.cssText = 'width:80px;height:40px'; const e = fluid(blue); e(early); document.body.append(early); await e.ready; await wait(60);
		out.early = [canvasOf(early).getBoundingClientRect().width, getComputedStyle(early).position];
		const all = fluid({ ...blue }), [a, b] = [box(), box()], offA = all(a); all(b); await all.ready; await wait(60); all.set({ background: '#f00' }); await wait(60); out.shared = [at(all, canvasOf(a)), at(all, canvasOf(b))]; offA(); await wait(20); out.one = [a.querySelectorAll('canvas').length, b.querySelectorAll('canvas').length];
		const two = box(), was = two.getAttribute('style'), off = [fluid(blue)(two), water()(two)]; await wait(400); out.both = two.querySelectorAll('canvas').length; for (const o of off) o(); await wait(20); out.left = [two.querySelectorAll('canvas').length, two.getAttribute('style') === was];
		const quick = fluid(blue), q = box(); quick(q)(); await wait(0); quick(q); out.ready = await quick.ready;
		const c = canvas(), f = fluid({ background: '#000', pointer: false, fade: 0 }); f(c); await f.ready; f.splat({ at: [0.5, 0.5], velocity: [NaN, 0], dye: 'red', radius: 0.2 }); f.step(); f.step(); f.splat({ at: [0.5, 0.5], dye: '#0f0', radius: 0.2 }); f.step(); f.step(); out.sane = Number(at(f, c).split(',')[1]);
		const paper = new OffscreenCanvas(40, 40), p = paper.getContext('2d')!; p.fillStyle = '#0f0'; p.fillRect(0, 0, 40, 40); const photo = new Image(), late = canvas(), l = fluid({ background: photo, pointer: false }); l(late); photo.src = await new Promise<string>(async (r) => { const x = new FileReader(); x.onload = () => r(x.result as string); x.readAsDataURL(await paper.convertToBlob()); }); await l.ready; await wait(200); out.photo = at(l, late);
		const word = element('word', 'width:80px;height:40px;color:#123'), w = fluid({ shape: 'text', pointer: false }); w(word); await w.ready; const hidden = getComputedStyle(word).webkitTextFillColor; w.set({ shape: undefined }); out.word = [hidden, getComputedStyle(word).webkitTextFillColor];
		return out;
	},
	/** What the owner of the page saw at once and no test did: looks that fade to mud, clicks nobody can see, drops cut off in the air. */
	async convection() {
		const sample = async (lift: number) => {
			const { g, sim } = await run({ ...presets.thermal, heat: { ...presets.thermal.heat, lift } }, 180);
			const { w, h, data } = await texels(g, sim.debug().velocity);
			let up = 0, down = 0;
			// Cross the middle of the pan, well away from the heat sources.
			for (let y = Math.floor(h * .38); y < h * .65; y++) for (let x = 0; x < w; x++) {
				const v = data[(y * w + x) * 4 + 3];
				up = Math.max(up, -v); down = Math.max(down, v);
			}
			sim.destroy();
			return { up, down };
		};
		return { hot: await sample(7), cold: await sample(0) };
	},
	async seen() {
		const spread = (c: HTMLCanvasElement) => { const n = 32, two = new OffscreenCanvas(n, n).getContext('2d')!; two.drawImage(c, 0, 0, n, n); const d = two.getImageData(0, 0, n, n).data, L = Array.from({ length: n * n }, (_, i) => 0.21 * d[i * 4] + 0.72 * d[i * 4 + 1] + 0.07 * d[i * 4 + 2]).sort((x, y) => x - y); return L[Math.floor(0.9 * L.length)] - L[Math.floor(0.1 * L.length)]; };
		const out: Record<string, unknown> = {}, own = requestAnimationFrame; 
		for (const name of ['afterglow', 'fuzzy', 'marbling', 'thermal'] as const) {
			const c = canvas(), f = fluid({ ...presets[name], seed: 4 }); f(c); await f.ready; stageOf(c)!.wake = () => {}; await new Promise(own); f.reset();
			const r = c.getBoundingClientRect(), at = (type: string, i: number, buttons = 0) => dispatchEvent(new PointerEvent(type, { clientX: r.x + r.width * (0.5 + 0.38 * Math.sin(i / 17)), clientY: r.y + r.height * (0.5 + 0.36 * Math.sin(i / 11)), buttons, pointerId: 1, pointerType: 'mouse' }));
			for (let i = 0; i < 60; i++) f.step(); f.step(0); const first = spread(c), ground = pixel(c, .5, .5);
			const advance = (seconds: number) => { for (let i = 0; i < seconds * 30; i++) f.step(1 / 30); f.step(0); return spread(c); };
			const eight = advance(7), developed = advance(6), alone = advance(7);
			for (let i = 0; i < 300; i++) { at('pointermove', i); f.step(); } for (let i = 0; i < 300; i++) f.step(1 / 30); f.step(0); out[name] = [first, eight, developed, alone, spread(c), ground]; f(null); c.remove();
		}
		const c = canvas(), f = fluid({ background: '#fff', pointer: { on: 'drag', dye: '#7db4ff' } }); f(c); await f.ready; const r = c.getBoundingClientRect(), send = (type: string, x: number, buttons: number) => document.body.dispatchEvent(new PointerEvent(type, { clientX: r.x + r.width * x, clientY: r.y + r.height * 0.5, buttons, button: 0, pointerId: 1, pointerType: 'mouse', bubbles: true }));
		await wait(50); send('pointerdown', 0.3, 1); send('pointerup', 0.3, 0); await wait(120); f.step(0); const click = 255 - pixel(c, 0.3, 0.5)[0]; await wait(1500); send('pointerdown', 0.8, 1); send('pointerup', 0.8, 0); await wait(60); f.step(0); out.click = click; out.streak = 255 - pixel(c, 0.55, 0.5)[0];
		// A drop that is let fly shows well past the 56 px the canvas has at rest, without giving the page scroll bars.
		const e = element('Go', 'position:absolute;margin:0;left:300px;top:200px;width:120px;height:44px;border-radius:22px;padding:0'), m = metaball({ pointer: false }); m(e); await m.ready; const s = stageOf(e) as any, g = e.querySelector('canvas')!; m.set({ paused: true });
		s.drops.free.push({ x: 56 + 120 + 40, y: 56 + 22, vx: 700, vy: 0, r: 7, size: 7, k: 0, age: 0, life: 2 }); let far = 0, shown = 0;
		for (let i = 0; i < 40; i++) { m.step(1 / 60); const d = s.drops.free[0]; if (!d) break; const b = g.getBoundingClientRect(), x = b.x + d.x - 420; if (x > 110 && !shown) shown = pixel(g, d.x / b.width, d.y / b.height)[3]; far = Math.max(far, x); }
		out.drop = { far, shown, wide: document.documentElement.scrollWidth <= innerWidth }; for (let i = 0; i < 200; i++) m.step(1 / 60); out.back = Math.round(g.getBoundingClientRect().width);
		return out;
	},
	/** Glass that is dragged over a picture of red and white stripes. */
	async drag() {
		const make = async (options: MetaballOptions = {}, live = false) => {
			const box = element('', 'position:relative;width:400px;height:240px;padding:0'), stripes = document.createElement('canvas'), c = stripes.getContext('2d')!, behind = document.createElement('canvas');
			stripes.width = 400; stripes.height = 240; c.fillStyle = '#fff'; c.fillRect(0, 0, 400, 240); c.fillStyle = '#f00'; for (let x = 0; x < 400; x += 80) c.fillRect(x, 0, 40, 240);
			behind.style.cssText = 'position:absolute;inset:0;width:400px;height:240px';
			box.innerHTML = '<div class="pill" tabindex="0" style="position:absolute;left:100px;top:80px;width:160px;height:80px;border-radius:40px;background:rgb(1, 2, 3)"><button>inside</button></div>';
			box.prepend(behind);
			const f = live ? fluid({ background: '#00f', pointer: false, splats: [], fade: 0 }) : null;
			if (f) { f(behind); await f.ready; } else { behind.width = 400; behind.height = 240; behind.getContext('2d')!.drawImage(stripes, 0, 0); }
			const m = metaball({ bodies: '.pill', drag: true, behind, material: 'jelly', breaks: false, ...options });
			m(box); await m.ready;
			const pill = box.querySelector<HTMLElement>('.pill')!, glass = box.querySelector<HTMLCanvasElement>('canvas')!, r = box.getBoundingClientRect();
			const at = (x: number, y: number) => { m.step(0); const two = new OffscreenCanvas(1, 1).getContext('2d')!, k = glass.width / 400; two.drawImage(glass, -Math.floor(x * k), -Math.floor(y * k)); return [...two.getImageData(0, 0, 1, 1).data]; };
			const send = (type: string, x: number, y: number, to: EventTarget = pill) => to.dispatchEvent(new PointerEvent(type, { clientX: r.x + x, clientY: r.y + y, pointerId: 1, pointerType: 'mouse', buttons: 1, bubbles: true, cancelable: true }));
			pill.setPointerCapture = () => {};
			return { box, pill, glass, m, f, at, send, body: (stageOf(box) as any).drops.bodies[0], stage: stageOf(box)! };
		};
		const a = await make(), own = getComputedStyle(a.pill).backgroundColor, order = [a.glass !== a.box.querySelectorAll('canvas')[1], getComputedStyle(a.box.querySelectorAll('canvas')[1]).zIndex];
		a.m.set({ paused: true });
		const middle = a.at(180, 120), rim = a.at(180, 82), beside = a.at(40, 40); // 180 is on red, and so is the rim above it
		let clicks = 0; a.pill.querySelector('button')!.addEventListener('click', () => clicks++);
		const press = (x: number, y: number) => { a.send('pointerdown', x, y); a.send('pointerup', x, y, window); a.pill.querySelector('button')!.click(); };
		press(180, 120); // not dragged: a click
		await wait(10);
		a.send('pointerdown', 180, 120);
		let bent = 0, lag = 0;
		for (let i = 1; i <= 12; i++) { a.send('pointermove', 180 + i * 5, 120, window); a.m.step(1 / 60); lag = Math.max(lag, i * 5 - a.body.soft.c[0]); bent = Math.max(bent, ...[...a.body.soft.c].slice(2).map(Math.abs)); }
		const held = a.body.soft.c[0];
		a.send('pointerup', 240, 120, window); a.pill.querySelector('button')!.click(); // dragged: no click
		for (let i = 0; i < 3; i++) a.m.step(1 / 60);
		const let_go = a.body.soft.c[0];
		for (let i = 0; i < 200; i++) a.m.step(1 / 60);
		const glides = a.body.soft.c[0] - held;
		// Swiped back near its end, held still for a tenth of a second, let go: it stays.
		const from = a.body.x + 60; a.send('pointerdown', from, 120); for (let i = 1; i <= 12; i++) { a.send('pointermove', from - i * 8, 120, window); a.m.step(1 / 60); } for (let i = 0; i < 6; i++) a.m.step(1 / 60);
		const stop = a.body.soft.c[0]; a.send('pointerup', from - 96, 120, window); for (let i = 0; i < 200; i++) a.m.step(1 / 60);
		const stays = Math.abs(a.body.soft.c[0] - stop);
		a.body.soft.v[0] = 4000; let far = 0; for (let i = 0; i < 400; i++) { a.m.step(1 / 60); far = Math.max(far, point(a.body, 1, 0)[0]); }
		const shape = [...a.body.soft.c].slice(2).map(Math.abs).reduce((x, y) => Math.max(x, y)), follows = Math.abs(new DOMMatrix(getComputedStyle(a.pill).transform).e + parseFloat(a.pill.style.translate || '0') - a.body.soft.c[0] - a.body.dx);
		const before = a.body.soft.c[0]; a.pill.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); for (let i = 0; i < 120; i++) a.m.step(1 / 60);
		const arrow = a.body.soft.c[0] - before;
		// Over a live fluid: it shows its colour and stirs it.
		const b = await make({}, true); b.m.set({ paused: false }); await wait(300);
		const blue = b.at(180, 120);
		b.body.soft.v[0] = 600; let stirred = 0; const to = stageOf(b.box.querySelectorAll('canvas')[1]) as any, splat = to.splat.bind(to); to.splat = (s: unknown[]) => { stirred += s.length; splat(s); };
		b.stage.wake(); await wait(400);
		return { own, order, middle, rim, beside, clicks, bent, lag, held, let_go, glides, stays, far, shape, follows, arrow, blue, stirred, still: matchMedia('(prefers-reduced-motion: reduce)').matches };
	},
	/** Without motion it goes where the pointer goes, unbent, and no further than the edge. */
	/** Buttons as pages have them: scaled, coloured, renamed, with the mouse left lying on them. */
	async button() {
		dense();
		const out: Record<string, unknown> = {}, body = (e: Element) => (stageOf(e as HTMLElement) as any).drops.bodies[0], frames = (n: number) => new Promise<void>((r) => { const go = () => (n-- ? requestAnimationFrame(go) : r()); go(); });
		const outer = element('<button style="width:200px;height:60px;border:0;background:#c33;color:#fff;border-radius:30px">Save</button>', 'transform:scale(.5);transform-origin:0 0;width:200px'), b = outer.firstElementChild as HTMLElement, m = metaball({ breaks: false }); m(b); await m.ready;
		const data = (stageOf(b) as any).data as Float32Array; out.size = [body(b).w, body(b).h].map(Math.round); out.dark = data[3]; out.red = data[4] > 0.7 && data[5] < 0.3;
		const r = b.getBoundingClientRect(); dispatchEvent(new PointerEvent('pointermove', { clientX: r.x + 20, clientY: r.y + 15, pointerId: 1, pointerType: 'mouse' })); await wait(3500); out.rests = !stageOf(b)!.running;
		m.set({ look: 'mercury' }); await wait(500); const hidden = b.style.getPropertyValue('-webkit-text-fill-color'); m.set({ look: 'glass' }); await wait(500); out.label = [hidden, b.style.getPropertyValue('-webkit-text-fill-color')];
		const box = element('', 'position:relative;width:400px;height:240px;padding:0'); box.innerHTML = '<div class="pill" style="position:absolute;left:100px;top:80px;width:160px;height:80px;border-radius:40px"></div>';
		const d = metaball({ bodies: '.pill', drag: true, material: 'jelly', breaks: false }); d(box); await d.ready; stageOf(box)!.wake = () => {}; await frames(2);
		const pill = box.querySelector<HTMLElement>('.pill')!, at = box.getBoundingClientRect(), send = (type: string, x: number, to: EventTarget = pill) => to.dispatchEvent(new PointerEvent(type, { clientX: at.x + x, clientY: at.y + 120, pointerId: 1, pointerType: 'mouse', bubbles: true, buttons: 1 })); pill.setPointerCapture = () => {};
		send('pointerdown', 180); for (let x = 200; x <= 550; x += 25) { send('pointermove', x, window); d.step(); } for (let i = 0; i < 90; i++) d.step(); send('pointerup', 550, window); let most = 0; for (let i = 0; i < 60; i++) { d.step(); most = Math.max(most, Math.abs(body(box).soft.v[0])); } out.most = Math.round(most);
		return out;
	},
	async pinch() {
		const box = element('<div class="lens" style="position:absolute;left:80px;top:60px;width:160px;height:80px;border-radius:40px"></div>', 'position:relative;width:320px;height:200px;margin:0');
		const pool = document.createElement('canvas');
		box.prepend(pool);
		let broken = 0;
		const f = fluid({ ...presets.wake, background: new OffscreenCanvas(W, H), pointer: false, paused: true });
		const m = metaball({ bodies: '.lens', behind: pool, drag: true, strength: .56, paused: true, onbreak: n => broken += n });
		f(pool); await f.ready; m(box); await m.ready;
		const g = (await gpu())!, sim = (stageOf(pool) as any).sim;
		const hover = (x: number) => { press(box, 'pointermove', x / W); m.step(); f.step(); };
		hover(310); hover(300);
		const bare = await displacement(g, sim);
		// Dwell to fill the neck, then pull it past its reach without pressing.
		for (let i = 0; i < 18; i++) hover(248);
		for (let x = 249; x <= 273; x += 2) hover(x);
		const attached = await displacement(g, sim);
		// Isolate the wake created after release from the earlier pull.
		f.reset();
		hover(286);
		for (let i = 0; i < 8; i++) { m.step(); f.step(); }
		return { bare, attached, broken, released: await displacement(g, sim), dragged: (stageOf(box) as any).drops.bodies[0].soft.c[0] };
	},
	/** A solid body drawn through a picture that the flow carries along. */
	async wake() {
		const stripes = new OffscreenCanvas(W, H), c = stripes.getContext('2d')!; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = '#f00'; for (let y = 0; y < H; y += 20) c.fillRect(0, y, W, 10);
		const { g, sim } = await run({ background: stripes, carry: 0.7, swirl: 4, drag: 0.5 }, 1), view = target(g).createView(), R = 0.16; // of the height
		for (let i = 0; i <= 40; i++) { const x = 0.25 + (0.4 * i) / 40; frame(g, sim, view, [{ from: [x - 0.06, 0.5], at: [x + 0.06, 0.5], velocity: [0.96, 0], velocityBlend: 1, radius: R / Math.sqrt(W / H), solid: true }]); }
		const { w, h, data } = await texels(g, sim.debug().velocity), v = (x: number, y: number) => { const i = (Math.round(y * (h - 1)) * w + Math.round(x * (w - 1))) * 4; return [data[i + 2], data[i + 3]]; };
		const moved = () => displacement(g, sim);
		const spin = (y: number) => { const e = 0.02; return (v(0.45 + e, y)[1] - v(0.45 - e, y)[1]) / (2 * e * (W / H)) - (v(0.45, y + e)[0] - v(0.45, y - e)[0]) / (2 * e); };
		const out: Record<string, unknown> = { inside: v(0.65, 0.5)[0], ahead: v(0.8, 0.5)[0], beside: [v(0.65, 0.12)[0], v(0.65, 0.88)[0]], above: v(0.45, 0.42), spins: [spin(0.36), spin(0.64)], carried: await moved(), busy: sim.blank };
		for (let i = 0; i < 17 * 60; i++) frame(g, sim, view);
		out.left = await moved(); out.rests = sim.blank;
		// On a page: the glass wakes the water, and when it lies still both come to rest.
		const box = element('', 'position:relative;width:400px;height:240px;padding:0'), pool = document.createElement('canvas'); pool.style.cssText = 'position:absolute;inset:0;width:400px;height:240px'; box.innerHTML = '<div class="pill" style="position:absolute;left:100px;top:80px;width:160px;height:80px;border-radius:40px"></div>'; box.prepend(pool);
		const f = fluid({ background: stripes, carry: 6, drag: 6, pointer: false }), m = metaball({ bodies: '.pill', drag: true, behind: pool, material: 'jelly', breaks: false }); f(pool); await f.ready; m(box); await m.ready;
		const body = (stageOf(box) as any).drops.bodies[0]; body.soft.v[0] = 900; stageOf(box)!.wake(); await wait(200); out.awake = stageOf(pool)!.running; await until(() => !stageOf(pool)!.running && !stageOf(box)!.running); out.asleep = [stageOf(pool)!.running, stageOf(box)!.running];
		return out;
	},
	/** Any element as jelly, and two fingers at once. */
	async loose() {
		dense();
		const make = (html: string) => { const e = element(html, 'position:relative;width:400px;height:240px;padding:0'); e.querySelectorAll<HTMLElement>('.pill').forEach((p) => { p.setPointerCapture = () => {}; }); return e; };
		const send = (box: Element, type: string, x: number, y: number, to: EventTarget = window, pointerId = 1) => { const r = box.getBoundingClientRect(); to.dispatchEvent(new PointerEvent(type, { clientX: r.x + x, clientY: r.y + y, pointerId, pointerType: 'touch', buttons: 1, bubbles: true, cancelable: true })); };
		const pill = (x: number) => `<div class="pill" tabindex="0" style="position:absolute;left:${x}px;top:80px;width:100px;height:60px;border-radius:30px;transform:none"></div>`, place = (e: HTMLElement) => parseFloat(e.style.translate || '0');
		const box = make(pill(40)), e = box.querySelector<HTMLElement>('.pill')!, j = jelly(), stop = j(e)!, out: Record<string, unknown> = {};
		send(box, 'pointerdown', 90, 110, e); let bent = 0; for (let i = 1; i <= 15; i++) { send(box, 'pointermove', 90 + i * 6, 110); await wait(16); bent = Math.max(bent, new DOMMatrix(e.style.transform).a); }
		await wait(400); out.held = place(e); send(box, 'pointerup', 180, 110); out.bent = bent; send(box, 'pointerdown', 180, 110, e); for (let i = 1; i <= 10; i++) { send(box, 'pointermove', 180 + i * 25, 110); await wait(16); } await wait(400); send(box, 'pointerup', 430, 110); const flat = () => e.style.transform === 'matrix(1, 0, 0, 1, 0, 0)' || e.style.transform.startsWith('matrix(1.0000, 0.0000, 0.0000, 1.0000'); await until(flat);
		out.wall = place(e); out.flat = e.style.transform; e.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); await wait(300); await until(flat); out.arrow = place(e) - (out.wall as number);
		stop(); out.own = [e.style.translate, e.style.transform, e.style.cursor];
		const two = make(pill(20) + pill(240)), m = metaball({ bodies: '.pill', drag: true, material: 'jelly', breaks: false }); m(two); await m.ready; const [a, b] = two.querySelectorAll<HTMLElement>('.pill');
		send(two, 'pointerdown', 70, 110, a, 1); send(two, 'pointerdown', 290, 110, b, 2); send(two, 'pointerdown', 75, 110, a, 3); for (let i = 1; i <= 10; i++) { send(two, 'pointermove', 70, 110 + i * 5, window, 1); send(two, 'pointermove', 290, 110 - i * 5, window, 2); await wait(16); } await wait(300);
		out.two = (stageOf(two) as any).drops.bodies.map((x: any) => Math.round(x.soft.c[1])); send(two, 'pointerup', 70, 160, window, 1); send(two, 'pointerup', 290, 60, window, 2); out.free = (stageOf(two) as any).drops.bodies.map((x: any) => !x.soft.held);
		return out;
	},
	/** One effect that cannot be drawn leaves the others alone. */
	async broken() {
		const real = console.error; let said = ''; console.error = (...a) => { said += a.join(' '); };
		const splats = [{ at: [0.5, 0.5], dye: '#0f0', radius: 0.4 }] as const, bad = canvas(), good = canvas(), f = fluid(), g = fluid({ splats, fade: 0 }); f(bad); (stageOf(bad) as any).paint = (compute: () => GPUComputePassEncoder) => compute().dispatchWorkgroups(1e6);
		const ready = await f.ready; g(good); await g.ready; await wait(300); const shown = await painted(good); console.error = real;
		return { ready, shown: shown > 1000, said: said.includes('cannot be drawn') };
	},
	async dragStill() {
		const box = element('', 'position:relative;width:400px;height:240px;padding:0'); box.innerHTML = '<div class="pill" style="position:absolute;left:100px;top:80px;width:160px;height:80px;border-radius:40px"></div>';
		const m = metaball({ bodies: '.pill', drag: true }); m(box); await m.ready;
		const pill = box.querySelector<HTMLElement>('.pill')!, r = box.getBoundingClientRect(), body = (stageOf(box) as any).drops.bodies[0], send = (type: string, x: number, to: EventTarget = pill) => to.dispatchEvent(new PointerEvent(type, { clientX: r.x + x, clientY: r.y + 120, pointerId: 1, pointerType: 'mouse', buttons: 1, bubbles: true }));
		pill.setPointerCapture = () => {};
		send('pointerdown', 180); send('pointermove', 230, window);
		const near = body.soft.c[0]; send('pointermove', 900, window); send('pointerup', 900, window);
		return { near, far: body.soft.c[0], bent: [...body.soft.c].slice(2).some(Boolean), shown: pill.style.translate };
	}
};
Object.assign(globalThis, { cases });
