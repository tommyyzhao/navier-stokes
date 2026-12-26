/** Runs the built library in real Chrome on the real GPU. `bun test`. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chromium, type Browser, type Page } from 'playwright';
import { compile, compileModule } from 'svelte/compiler';
import { bundle, wgsl } from '../build.ts';
import { Drops } from '../src/drops.ts';
import { absorbs, bands, light, over, SCATTER } from '../src/pigments.ts';
import { drift, point, push, release, soft, unrest, type Loose } from '../src/soft.ts';
import { faces, gridSize, inverse } from '../src/solver.ts';

const svelte: Bun.BunPlugin = { name: 'svelte', setup(build) {
	const js = async (path: string, how: typeof compile | typeof compileModule) => ({ loader: 'js' as const, contents: how(await Bun.file(path).text(), { generate: 'client', filename: path, dev: false }).js.code });
	build.onLoad({ filter: /\.svelte$/ }, ({ path }) => js(path, compile));
	build.onLoad({ filter: /\.svelte\.ts$/ }, ({ path }) => js(path, compileModule));
} };
let browser: Browser, code: string, frameworks: string;
beforeAll(async () => {
	code = await (await bundle(['test/page.ts']))[0].text();
	frameworks = await (await bundle(['test/frameworks/page.ts'], { plugins: [wgsl, svelte], define: { 'process.env.NODE_ENV': '"development"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }, conditions: ['browser'] }))[0].text();
	browser = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] });
}, 30_000);
afterAll(() => browser?.close(), 45_000);

/** `COMPAT=1 bun run test` gives every page the reduced WebGPU that Chrome has on Android 10 and 11, by the rules if not by the driver. */
const reduced = process.env.COMPAT ? "{ const ask = GPU.prototype.requestAdapter, make = GPUAdapter.prototype.requestDevice; GPU.prototype.requestAdapter = function (o) { return ask.call(this, { ...o, featureLevel: 'compatibility' }); }; GPUAdapter.prototype.requestDevice = function (o = {}) { return make.call(this, { ...o, requiredFeatures: [...(o.requiredFeatures ?? [])].filter((f) => f !== 'core-features-and-limits') }); }; }" : '';
async function open(options: Parameters<Browser['newPage']>[0] = {}, before = '', script = code): Promise<[Page, string[]]> {
	const page = await browser.newPage({ viewport: { width: 640, height: 400 }, ...options }), errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	page.on('console', (m) => m.type() === 'error' || m.type() === 'warning' ? errors.push(m.text().slice(0, 500)) : 0);
	await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><script>${reduced}${before}</script><style>body{margin:0}canvas{display:block;width:320px;height:200px}</style>` }));
	await page.goto('http://localhost/');
	await page.addScriptTag({ content: script, type: 'module' });
	return [page, errors];
}
/** Runs a named case from page.ts and checks nothing was logged as an error on the way. */
function check(name: string, cases: string, judge: (r: any) => void, options = {}, before = '', script = () => code) {
	test.concurrent(name, async () => {
		const [page, errors] = await open(options, before, script());
		try { judge(await page.evaluate((c) => (globalThis as any).cases[c](), cases)); expect(errors).toEqual([]); } finally { await page.close(); }
	}, 30_000);
}

check('hardly any fluid is made or lost in every kind of domain', 'divergence', (r) => {
	for (const [name, left] of Object.entries<number>(r)) expect([name, left < (name === 'text' ? 0.06 : 0.015), left]).toEqual([name, true, left]);
});
check('same seed and steps give the same picture', 'repeat', (r) => { expect(r.a).toBe(r.b); expect(r.other).not.toBe(r.a); });
check('dye never exceeds what was put in, never goes negative, never NaN', 'bounds', (r) => { expect(r.max).toBeLessThanOrEqual(r.put * 1.001); expect(r.max).toBeGreaterThan(r.put * 0.05); expect(r.min).toBeGreaterThanOrEqual(0); expect(r.bad).toBe(0); });
check('dye stays out of obstacles and outside the shape', 'solids', (r) => { expect(r.inside).toBe(0); expect(r.outside).toBe(0); expect(r.fluid).toBeGreaterThan(0); });
check('eddies settle by default, no swirl or viscosity makes speed from nothing', 'motion', (r) => { expect(r.late.rms).toBeLessThan(r.early.rms); expect(r.wild.max).toBeLessThan(12); expect(r.wilder.rms).toBeLessThan(r.wild.rms * 1.5); expect(r.honey.max).toBeLessThan(6); });
check('every preset draws a picture', 'looks', (r) => { expect(Object.keys(r).length).toBeGreaterThan(15); for (const [name, shades] of Object.entries<number>(r)) expect([name, shades > 20]).toEqual([name, true]); });
check('moving and painting in one pass gives the same picture as in two', 'special', (r) => { expect(Object.keys(r).length).toBeGreaterThan(5); for (const [name, off] of Object.entries<number>(r)) expect([name, off < 0.02, off]).toEqual([name, true, off]); });
check('dry paint holds still beside wet paint', 'steady', (r) => { expect(r.painted).toBe(true); expect(r.change).toBeLessThanOrEqual(1); });
check('a wide liquid switch stays light all over', 'wide', (r) => expect(r).toBeGreaterThan(0.97));
check('liquid takes on the new colours when the theme changes', 'theme', (r) => { expect(r.light).toBeGreaterThan(170); expect(r.dark).toBeLessThan(90); expect(r.after).toBe('rgb(34, 34, 34)'); });
check('elements keep their look until the effect can show', 'waiting', (r) => { const own = 'rgb(1, 2, 3),rgb(9, 9, 9)'; expect(r.seen).toEqual([own, own, own, own]); for (const x of r.then) expect(x).not.toBe(own); });
check('small and large elements are painted alike', 'alike', (r) => { expect(Object.keys(r).length).toBe(8); for (const [name, off] of Object.entries<number>(r)) expect([name, off < 0.01, off]).toEqual([name, true, off]); });
check('the opening picture shows on 2x screens', 'sharp', (r) => { for (const part of r) expect(part).toBeGreaterThan(0.1); }, { deviceScaleFactor: 2 });
check('yellow ink over cyan ink is green on white', 'ink', ([r, g, b]) => { expect(g).toBeGreaterThan(230); expect(Math.max(r, b)).toBeLessThan(60); });
check('dye wipes the veil off a picture; the background can be swapped live', 'veil', (r) => expect(r).toEqual({ covered: [0, 0, 255], wiped: [255, 0, 0], corner: [0, 0, 255], swapped: [0, 255, 0] }));
check('dragged glass bends what is behind it, lags, flies on when let go, stops at the edge, and is still a page element', 'drag', (r) => {
	expect(r.own).toBe('rgba(0, 0, 0, 0)'); expect(r.order).toEqual([true, '-2']);
	expect(r.middle[0]).toBeGreaterThan(240); expect(r.middle[1]).toBeLessThan(40); expect(r.middle[3]).toBe(255); expect(r.rim[3]).toBe(255); expect(r.beside[3]).toBe(0);
	expect(r.clicks).toBe(1);
	expect(r.bent).toBeGreaterThan(3); expect(r.lag).toBeGreaterThan(8); expect(r.held).toBeGreaterThan(40); expect(r.held).toBeLessThan(75); expect(r.let_go).toBeGreaterThan(r.held + 6); expect(r.glides).toBeGreaterThan(12); expect(r.glides).toBeLessThan(60); expect(r.stays).toBeLessThan(4); expect(r.far).toBeGreaterThan(330); expect(r.far).toBeLessThan(415);
	expect(r.shape).toBeLessThan(0.5); expect(r.follows).toBeLessThan(1); expect(r.arrow).toBeLessThan(-40);
	expect(r.blue[2]).toBeGreaterThan(200); expect(r.blue[0]).toBeLessThan(80); expect(r.stirred).toBeGreaterThan(2);
});
check('a body in the flow pushes it aside, sheds eddies and carries the picture along, which finds its way back; then all is at rest', 'wake', (r) => {
	expect(r.inside).toBeGreaterThan(0.7); expect(r.inside).toBeLessThan(1.1); expect(r.ahead).toBeGreaterThan(0.05); for (const x of r.beside) expect(x).toBeLessThan(-0.1); // round it and back
	expect(r.spins[0] * r.spins[1]).toBeLessThan(0); expect(Math.min(...r.spins.map(Math.abs))).toBeGreaterThan(1); // one eddy each way
	expect(r.carried).toBeGreaterThan(0.2); expect(r.busy).toBe(false); expect(r.left).toBeLessThan(0.003); expect(r.rests).toBe(true); expect(r.awake).toBe(true); expect(r.asleep).toEqual([false, false]);
});
check('any element can be jelly, and two fingers drag two bodies', 'loose', (r) => {
	expect(r.held).toBeGreaterThan(80); expect(r.held).toBeLessThan(95); expect(r.bent).toBeGreaterThan(1.02); expect(r.wall).toBeGreaterThan(230); expect(r.wall).toBeLessThan(262); expect(r.flat).toBe('matrix(1, 0, 0, 1, 0, 0)'); expect(r.arrow).toBeLessThan(-40); expect(r.own).toEqual(['', 'none', '']);
	expect(r.two[0]).toBeGreaterThan(40); expect(r.two[1]).toBeLessThan(-40); expect(r.free).toEqual([true, true]);
});
check('dye neither leaks away nor sticks, at any frame rate', 'kept', (r) => { for (const [fade, , left] of r) { expect(left).toBeGreaterThan(Math.exp(-10 * fade) - 0.06); expect(left).toBeLessThan(Math.exp(-10 * fade) + 0.04); } });
check('attached early, twice, to several elements or only for a moment, and fed nonsense, it still works and leaves nothing behind', 'life', (r) => {
	expect(r).toMatchObject({ early: [80, 'relative'], shared: ['255,0,0', '255,0,0'], one: [0, 1], both: 2, ready: true, photo: '0,255,0' });
	expect(r.left).toEqual([0, true]); expect(r.sane).toBeGreaterThan(150); expect(r.word[0]).toBe('rgba(0, 0, 0, 0)'); expect(r.word[1]).toBe('rgb(17, 34, 51)');
});
check('looks stay vivid left alone and stirred, a click shows, strokes end when let go, and drops fly past the edge of their canvas', 'seen', (r) => {
	for (const name of ['afterglow', 'fuzzy', 'marbling', 'thermal']) { const [first, alone, stirred] = r[name]; expect(first).toBeGreaterThan(30); expect(alone / first).toBeGreaterThan(0.6); expect(stirred / first).toBeGreaterThan(0.6); }
	expect(r.click).toBeGreaterThan(40); expect(r.streak).toBeLessThan(12); expect(r.drop.far).toBeGreaterThan(110); expect(r.drop.shown).toBeGreaterThan(60); expect(r.drop.wide).toBe(true); expect(r.back).toBe(232);
});
check('without motion, a dragged body goes along with the pointer and no further than the edge', 'dragStill', (r) => { expect(r.near).toBeCloseTo(50, 0); expect(r.far).toBeCloseTo(140, 0); expect(r.bent).toBe(false); expect(r.shown).toStartWith('140'); }, { reducedMotion: 'reduce' });
test('soft bodies move alike at any frame rate, keep their size, stay in the room, push each other and come to rest', () => {
	const feel = { tone: 12.5, ring: 0.3, glide: 8 }, pill = (x: number, y = 150, w = 80, h = 40): Loose => ({ x, y, w, h, r: h, hx: x, hy: y, soft: soft() });
	const run = (dt: number, bodies: Loose[], seconds: number, each?: () => void) => { for (let t = 0; t < seconds - 1e-9; t += dt) { drift(bodies, 600, 300, feel, dt); each?.(); } return bodies; };
	const thrown = [1 / 30, 1 / 60, 1 / 120].map((dt) => { const b = pill(150); push(b, 1, 0, 200, 90); run(dt, [b], 0.5); return [...b.soft.c]; });
	for (const c of thrown) c.forEach((x, i) => expect(Math.abs(x - thrown[2][i])).toBeLessThan(1));
	const hard = pill(300); hard.soft.v[0] = 4500; hard.soft.v[1] = -3000;
	let out = 0, size = 0;
	run(1 / 60, [hard], 12, () => { for (const [s, t] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const [x, y] = point(hard, s, t); out = Math.max(out, -x, x - 600, -y, y - 300); } size = Math.max(size, Math.abs(hard.soft.c[2] / 80 + hard.soft.c[5] / 40)); });
	expect(out).toBeLessThan(40); expect(size).toBeLessThan(1e-6); expect(unrest(hard.soft, 12.5)).toBeLessThan(0.05);
	const a = pill(120), b = pill(330, 150, 20, 20); a.soft.v[0] = 1600; run(1 / 60, [a, b], 2);
	expect(b.soft.c[0]).toBeGreaterThan(20); expect(b.x - a.x).toBeGreaterThan(70); // pushed on, not passed through
	for (const x of [...hard.soft.c, ...a.soft.c, ...b.soft.c]) expect(Number.isFinite(x)).toBe(true);
});
test('a dragged body gets no more out of the hand than the hand puts in', () => {
	const feel = { tone: 12.5, ring: 0.3, glide: 8 }, pill = (x: number, w = 105, h = 38): Loose => ({ x, y: 5000, w, h, r: h, hx: x, hy: 5000, soft: soft() }), go = (all: Loose[], how = feel) => drift(all, 1e4, 1e4, how, 1 / 60);
	const ease = [1, 3, 3, 9, 11.25, 11.25], moving = (b: Loose) => b.soft.v.reduce((n, v, k) => n + v * v / ease[k >> 1], 0);
	for (let k = 2; k < 12; k++) for (const [w, h] of [[105, 38], [38, 105], [32, 32]]) { // no way of wobbling makes energy
		const b = pill(5000, w, h); b.soft.v[k] = 400; const before = moving(b);
		for (let n = 0; n < 120; n++) { go([b]); expect(moving(b)).toBeLessThan(before); }
	}
	for (const s of [-0.8, 0, 0.8]) for (const [stop, wait] of [[0.5, 0], [0.85, 0], [1, 0.05], [1, 0.1], [1, 0.2]]) { // a swipe of 300 px in 0.3 s, let go on the way or after a pause
		const b = pill(5000), x0 = 5000 + s * b.w; b.soft.held = { s, t: 0, x: x0, y: 5000 }; b.soft.hand = [x0, 5000, 0, 0];
		let hand = 0, body = 0, was = x0;
		for (let t = 1 / 60; t < 0.3 * stop + wait + 1e-9; t += 1 / 60) { const u = Math.min(1, t / 0.3), x = x0 + 300 * u ** 3 * (10 - 15 * u + 6 * u * u); hand = Math.max(hand, (x - was) * 60); was = x; b.soft.held.x = x; go([b]); body = Math.max(body, b.soft.v[0]); }
		release(b.soft); const from = b.x; expect(Math.abs(b.soft.v[0])).toBeLessThanOrEqual(hand); expect(body).toBeLessThan(hand * 1.1);
		for (let n = 0; n < 240; n++) go([b]);
		if (wait) expect(Math.abs(b.x - from)).toBeLessThan(5); else { expect(b.x - from).toBeGreaterThan(20); expect(b.x - from).toBeLessThan(2.2 * b.w); }
	}
	const a = pill(4000), b = pill(4250, 32, 32), A = 4 * 105 * 38 - (4 - Math.PI) * 38 ** 2, B = Math.PI * 32 ** 2; a.soft.v[0] = 900;
	for (let n = 0; n < 60; n++) go([a, b], { ...feel, glide: 0 });
	expect(b.soft.v[0]).toBeGreaterThan(300); expect((A * a.soft.v[0] + B * b.soft.v[0]) / (A * 900)).toBeCloseTo(1, 3); // what one gains the other loses
});
check('strokes: ink never turns black, one pass hardly opens a cover, a picture bends without jerking and comes to rest', 'strokes', (r) => {
	expect(r.ink).toBeGreaterThan(120);
	expect(r.cover).toBeGreaterThan(0.01); expect(r.cover).toBeLessThan(0.12);
	const rest = r.idle[0], bend = (a: number[]) => Math.max(...a.map((v) => Math.abs(v - rest))), jerk = (a: number[]) => Math.max(...a.slice(2).map((v, i) => Math.abs(v - 2 * a[i + 1] + a[i])));
	expect(new Set(r.idle).size).toBe(1); expect(bend(r.even)).toBeGreaterThan(2); expect(bend(r.uneven) / bend(r.even)).toBeGreaterThan(0.7);
	expect(jerk(r.uneven) / bend(r.uneven)).toBeLessThan(0.15); expect(Math.abs(r.even.at(-1) - rest)).toBeLessThan(0.7);
});
check('live HTML under the dye is drawn and clickable', 'html', (r) => { if (r.supported) expect(r).toEqual({ supported: true, left: [0, 128, 255, 255], right: [0, 0, 0, 0], clicks: 1 }); else console.warn('HTML-in-canvas missing: not tested'); });
check('huge pushes stay finite', 'abuse', (r) => expect(r.bad).toBe(0));
check('remounting a canvas keeps its picture; a real unmount frees it', 'remount', (r) => expect(r).toEqual({ kept: true, running: true, freed: true }));
check('unmounting before the GPU is ready leaves nothing behind', 'early', (r) => expect(r).toEqual({ state: null }));
check('25 canvases share one device', 'many', (r) => expect(r).toEqual({ devices: 1, running: 25 }));
check('far down the page it waits, and keeps what it is told', 'far', (r) => { expect(r).toMatchObject({ before: [false, null, null], after: [true, true], more: true }); expect(r.corner[1]).toBeGreaterThan(250); expect(r.middle).toBeGreaterThan(80); });
check('buttons work scaled, keep their colour and label, rest, and let go of an edge gently', 'button', (r) => { const { most, ...rest } = r; expect(rest).toEqual({ size: [100, 30], dark: 1, red: true, rests: true, label: ['transparent', ''] }); expect(most).toBeLessThan(200); });
check('one effect that cannot be drawn leaves the others alone', 'broken', (r) => expect(r).toEqual({ shown: true, said: true }));
check('resizing keeps the picture and an unsized canvas does not grow', 'resize', (r) => { expect(r.after).toBeGreaterThan(r.before * 0.5); expect(r.size).toEqual([400, 300]); expect(r.unsized).toEqual([300, 150]); });
check('goes to sleep when the dye is gone and wakes on a splat', 'sleep', (r) => expect(r).toEqual({ asleep: true, awake: true }));
check('follows the pointer', 'pointer', (r) => expect(r.painted).toBeGreaterThan(0));
check('reduced motion shows one still', 'reduced', (r) => expect(r).toEqual({ frames: 0, painted: true }), { reducedMotion: 'reduce' });
check('without WebGPU it reports false, leaves elements alone and shows a still picture', 'unsupported', (r) => { const { middle, ...rest } = r; expect(rest).toEqual({ ready: false, state: 'unsupported', background: [10, 20, 30, 255], button: 'rgb(1, 2, 3)', kept: [true, true], corner: [0, 0, 0, 0] }); expect(middle[0]).toBeGreaterThan(150); expect(middle[3]).toBeGreaterThan(150); }, {}, 'Object.defineProperty(navigator,"gpu",{value:undefined})');
check('every effect shares one device and one submit, and leaves its element as it was', 'controls', (r) => expect(r).toEqual({ ready: Array(9).fill(true), mounted: [...Array(8).fill('running'), 'url('], devices: 1, perFrame: 1, same: Array(9).fill(true) }));
check('controls stop drawing once they have come to rest', 'rest', (r) => expect(r).toEqual({ moving: [true, true, true, true], later: [0, 0, 0, 0] }), { viewport: { width: 640, height: 900 } });
check('labels stay readable over the waves', 'contrast', (r) => { for (const c of r) expect(c).toBeGreaterThanOrEqual(4.5); });
check('ink dries without losing pigment', 'drying', (r) => { expect(r.wet).toBeGreaterThan(0.5); expect(r.dry).toBe(0); expect(Math.abs(r.kept - 1)).toBeLessThan(0.05); });

const mounted = { mounted: 'running', first: true, same: true, updated: 'running', kept: true, freed: true, devices: 1 };
check('React in StrictMode: inline ref mounts, updates in place and frees', 'react', (r) => expect(r).toEqual(mounted), {}, '', () => frameworks);
check('Vue: inline ref mounts, updates in place and frees', 'vue', (r) => expect(r).toEqual(mounted), {}, '', () => frameworks);
check('Svelte: {@attach} mounts, updates in place and frees', 'svelte', (r) => expect(r).toEqual(mounted), {}, '', () => frameworks);
test('comes back after the GPU process crashes', async () => {
	const own = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] }); // its own browser: a crash hits every page
	try {
		const page = await own.newPage({ viewport: { width: 640, height: 400 } });
		await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas>' }));
		await page.goto('http://localhost/');
		await page.addScriptTag({ content: code, type: 'module' });
		await page.evaluate(() => (globalThis as any).cases.survivor());
		await (await own.newBrowserCDPSession()).send('Browser.crashGpuProcess').catch(() => {});
		expect(await page.evaluate(() => (globalThis as any).cases.survived())).toEqual({ devices: 2, painted: true, state: 'running' });
	} finally { await own.close(); }
}, 60_000);
test('published types work without WebGPU types installed', async () => {
	const { exitCode, stdout } = await Bun.$`bun build.ts && bunx tsc -p test/frameworks`.quiet().nothrow();
	expect([exitCode, exitCode ? stdout.toString() : '']).toEqual([0, '']);
}, 60_000);
test('every canvas shape gets a grid the solver can halve down to a small exact one', () => {
	for (const resolution of [16, 64, 128, 144, 192, 256, 512]) for (const w of [1, 20, 300, 800, 1280, 3840, 8192]) for (const h of [1, 16, 90, 500, 1600, 4320]) {
		const g = gridSize(resolution, w, h);
		expect([resolution, w, h, g.w % g.unit, g.h % g.unit, (g.w / g.unit) * (g.h / g.unit) <= 640]).toEqual([resolution, w, h, 0, 0, true]);
	}
});
test('the coarsest pressure equation is solved exactly', () => {
	for (const edges of [[2, 2, 2, 2], [0, 0, 0, 0], [0, 2, 0, 0]]) {
		const w = 9, h = 7, f = faces(w, h, (x, y) => !(x === 4 && y > 1 && y < 5), edges), { stride, g } = inverse(f), b = Array.from({ length: w * h }, (_, i) => (f.k.subarray(i * 4, i * 4 + 4).some(Boolean) ? Math.sin(i * 7) : 0));
		if (!edges.some(Boolean)) { const wet = b.filter(Boolean).length, mean = b.reduce((x, y) => x + y) / wet; b.forEach((x, i) => { if (x) b[i] -= mean; }); }
		const p = b.map((_, i) => b.reduce((s, x, j) => s + g[i * stride + j] * x, 0)), left = b.map((x, i) => { const k = f.k.subarray(i * 4, i * 4 + 4), c = i % w, a = (k[0] + k[1] + k[2] + k[3]) * p[i] - (c && k[0] * p[i - 1]) - (c < w - 1 && k[1] * p[i + 1] || 0) - k[2] * (p[i - w] ?? 0) - k[3] * (p[i + w] ?? 0); return Math.min(Math.abs(a - x), Math.abs(a + x)); });
		expect([edges.join(), Math.max(...left) < 1e-4]).toEqual([edges.join(), true]);
	}
});
test('a liquid body rings out, snaps when pulled too far and forgets it', () => {
	const make = () => { const d = new Drops({ material: 'water', pointer: 'pull', strength: 1, breaks: true, gravity: 0, reach: 60 }); d.place([{ x: 100, y: 50, w: 60, h: 24, r: 24 }]); return d; };
	const pressed = make(); pressed.press(100, 30);
	let most = 0; for (let i = 0; i < 20; i++) { pressed.step(1 / 60); most = Math.max(most, ...pressed.bodies[0].a.map(Math.abs)); }
	expect(most).toBeGreaterThan(0.02);
	for (let i = 0; i < 600; i++) pressed.step(1 / 60);
	expect(pressed.step(1 / 60)).toBe(false);
	for (const dt of [1 / 144, 1 / 60, 1 / 30]) {
		const d = make(); let t = 0;
		for (; t < 2.5; t += dt) { d.pointer = { x: 150 + t * 40, y: 50, vx: 40, vy: 0 }; d.step(dt); }
		expect([dt, d.broken > 0]).toEqual([dt, true]);
		d.pointer = null; for (t = 0; t < 8; t += dt) d.step(dt);
		expect([dt, d.free.length, d.step(dt)]).toEqual([dt, 0, false]);
	}
});
test('paints mix like paint', () => {
	const white = [1, 1, 1], blue = [0.145, 0.286, 0.659], yellow = [0.906, 0.694, 0.071], mix = (a: number[], b: number[]) => light(bands(white).map((under, i) => over((absorbs(a)[i] + absorbs(b)[i]) / 2, SCATTER, under)));
	const [r, g, b] = mix(blue, yellow); expect(g).toBeGreaterThan(Math.max(r, b));
	const alone = light(bands(white).map((under, i) => over(absorbs(blue)[i], SCATTER, under))), linear = blue.map((x) => ((x + 0.055) / 1.055) ** 2.4);
	alone.forEach((x, i) => expect(Math.abs(x - linear[i])).toBeLessThan(0.02));
});
test('imports without a DOM', async () => {
	const [lib] = await bundle(['src/index.ts'], { outdir: 'node_modules/.cache/ns' });
	expect(typeof (await import(lib.path)).fluid()).toBe('function');
});
test('stays small, and controls do not bring the fluid along', async () => {
	const size = async (name: string) => { const [lib] = await bundle([`src/${name}.ts`]); return Bun.gzipSync(new Uint8Array(await lib.arrayBuffer())).length; };
	const sizes = Object.fromEntries(await Promise.all(['index', 'metaball', 'water', 'ink', 'glass', 'jelly'].map(async (n) => [n, await size(n)])));
	console.log(sizes);
	expect(sizes.index).toBeLessThan(26_500); expect(sizes.metaball).toBeLessThan(20_500); expect(Math.max(sizes.water, sizes.ink)).toBeLessThan(13_500); expect(sizes.glass).toBeLessThan(2_500); expect(sizes.jelly).toBeLessThan(4_500);
});
