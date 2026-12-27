/** Runs the built library in real Chrome on the real GPU. `bun test`. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { resolve, basename } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { compile, compileModule } from 'svelte/compiler';
import { bundle, wgsl } from '../build.ts';
import { channel, height, width } from '../demo/channel.ts';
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
check('a draggable filled lens opens with dye, injects once on hover and removes every fallback plate', 'filledLens', (r) => {
	expect(r.red).toBeGreaterThan(.85);
	expect(r.clear).toBe(0);
	expect(r.added).toBeGreaterThan(.35);
	expect(r.held).toBeCloseTo(r.added, 1);
	expect(r.plates).toEqual(Array(2).fill(['rgba(0, 0, 0, 0)', 'none']));
	expect(r.restored).toBe('rgb(255, 0, 0)');
});
check('high density buttons wait for click, cap pixels and redistribute enamel inside the glyphs', 'touch', (r) => {
	expect([r.width, r.resized]).toEqual([264, 176]);
	expect(r.beforeClick).toBe(0);
	expect(r.ripple).toBeGreaterThan(100);
	expect(r.edges).toBe(0);
	expect(r.changed).toBeGreaterThan(50);
	expect(r.hollow.low).toBeLessThan(-0.1);
	expect(r.hollow.high).toBeGreaterThan(0.1);
	expect(r.pushed.low).toBeLessThan(r.hollow.low);
	for (const sample of [r.hollow, r.pushed, r.settled]) expect(Math.abs(sample.volume)).toBeLessThan(.001);
	expect(Math.max(r.settled.high, -r.settled.low)).toBeLessThan(.01);
}, { deviceScaleFactor: 3 });
check('mobile valve stays finite and carries dye down the channel for five seconds', 'mobileValve', ({ peaks, downstream }) => {
	for (const peak of peaks) {
		expect(peak).toBeGreaterThan(.1);
		expect(peak).toBeLessThan(10);
	}
	expect(downstream).toBeGreaterThan(100);
}, { deviceScaleFactor: 2.75 });
check('Android reserves one submission for contact, coalesces excess input and resumes', 'pacedContact', (r) => {
	expect(r).toEqual([1, 2, 2, 2, 1]);
}, { userAgent: 'Android' });
check('Obsidian reflects on both axes, scatters the fill, sleeps and wakes on a press', 'casing', (r) => {
	expect([r.still, r.awake, r.moves, r.same, r.corner]).toEqual([true, true, true, true, 0]);
	expect(r.soft).toBeLessThan(r.sharp * .8);
	expect(Math.min(r.rim, r.side)).toBeGreaterThan(45);
}, { deviceScaleFactor: 2 });
check('shared Metal dispatches preserve projected velocity and transported dye', 'metalFields', ({ shared, errors }) => {
	expect(shared).toEqual([false, true, false, true]);
	for (const error of errors) expect(error).toBeLessThan(.002);
});
check('WebKit shares masked paint and preserves dye across a cold resize race', 'sharedPaint', (r) => {
	expect([r.same, r.eager, r.size]).toEqual([true, false, [244, 122]]);
	expect(r.red).toBeGreaterThan(.85);
});
check('one wave per icon entry, including its children, plus native button activation', 'iconWave', (counts) => {
	expect(counts).toEqual([0, 1, 1, 1, 1, 2, 2, 2, 3]);
});
check('Mercury cuts both a reflecting wall and a dark recess into the plus', 'engraving', (r) => {
	expect(r.material).toBe('mercury');
	expect(r.repelled).toBe(true);
	expect(r.hidden).toBe('rgba(0, 0, 0, 0)');
	expect(r.dark).toBeGreaterThan(24);
	expect(r.bright).toBeGreaterThan(2);
});
check('same seed and steps give the same picture', 'repeat', (r) => { expect(r.a).toBe(r.b); expect(r.other).not.toBe(r.a); });
check('reset scatters particles reproducibly across the fluid', 'sparks', ([first, again]) => {
	expect(first).toEqual(again);
	expect(first[1]).toBeGreaterThan(450);
});
check('Ring launches six equally spaced counterclockwise tangents, even in a wide view', 'orbit', (samples) => {
	for (const { jets, replay, rotated } of samples) {
		expect(replay && rotated).toBe(true);
		expect(jets).toHaveLength(12);
		for (const jet of jets) {
			expect(jet.r).toBeCloseTo(.315, 6);
			expect(jet.tangent).toBeCloseTo(0, 6);
			expect(jet.turn).toBeCloseTo(-2.34 * .315, 6);
			expect(jet.spacing).toBeCloseTo(.315, 6);
		}
	}
});
check('Android consumes an early pressed sample once without replaying an older move', 'rawStroke', (r) => {
	expect(r).toEqual([[[.1, .5]], [], [[.5, .9]]]);
}, { userAgent: 'Android' });
check('a swipe released before the frame paints once and cancellation discards the pending stroke', 'quickStroke', (r) => {
	expect(r).toEqual([[[.1, .9]], [], [], 0]);
});
check('random bursts reach even a one-percent-wide stroke, before and after a reshape', 'thinBursts', (r) => expect(r).toEqual([64, 64, true]));
check('reset replays seeded bursts and taps, including their heat', 'replay', ({ first, again, other }) => {
	expect(again).toEqual(first);
	expect(first[1]).toBe(true);
	expect(other[0]).not.toBe(first[0]);
});
check('dye never exceeds what was put in, never goes negative, never NaN', 'bounds', (r) => { expect(r.max).toBeLessThanOrEqual(r.put * 1.001); expect(r.max).toBeGreaterThan(r.put * 0.05); expect(r.min).toBeGreaterThanOrEqual(0); expect(r.bad).toBe(0); });
check('dye stays out of obstacles and outside the shape', 'solids', (r) => { expect(r.inside).toBe(0); expect(r.outside).toBe(0); expect(r.fluid).toBeGreaterThan(0); });
check('eddies settle by default, no swirl or viscosity makes speed from nothing', 'motion', (r) => { expect(r.late.rms).toBeLessThan(r.early.rms); expect(r.wild.max).toBeLessThan(12); expect(r.wilder.rms).toBeLessThan(r.wild.rms * 1.5); expect(r.honey.max).toBeLessThan(6); });
check('Tesla valve has a white-hot inlet, coloured filaments downstream and dye that lights up only when heated', 'tesla', (r) => {
	expect(r.inlet).toBeGreaterThan(242); expect(r.coloured).toBeGreaterThan(100);
	expect(r.cold).toBeLessThan(40); expect(r.hot).toBeGreaterThan(205);
});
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
check('a hovering tip and its pinched-off drops stir the picture without a drag', 'pinch', (r) => {
	expect(r.bare).toBeLessThan(.00001);
	expect(r.dragged).toBe(0);
	expect(r.attached).toBeGreaterThan(.01);
	expect(r.broken).toBeGreaterThan(0);
	expect(r.released).toBeGreaterThan(.01);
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
check('the heated pan circulates by buoyancy alone', 'convection', (r) => {
	expect(r.hot.up).toBeGreaterThan(.05);
	expect(r.hot.down).toBeGreaterThan(.05);
	expect(r.cold).toEqual({ up: 0, down: 0 });
});
check('exposure develops over ten seconds, looks stay vivid, clicks show and drops fly past the edge', 'seen', (r) => {
	for (const name of ['afterglow', 'fuzzy', 'marbling', 'thermal']) {
		const [first, eight, developed, alone, stirred, ground] = r[name];
		if (name === 'afterglow' || name === 'fuzzy') {
			expect(ground).toEqual([255, 250, 240, 255]);
			expect(first).toBeLessThan(1);
			expect(eight).toBeLessThan(12);
			expect(eight).toBeGreaterThan(0);
		} else expect(first).toBeGreaterThan(30);
		expect(developed).toBeGreaterThan(30);
		expect(alone / developed).toBeGreaterThan(.6);
		expect(stirred / developed).toBeGreaterThan(.6);
	}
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
check('one effect that cannot be drawn leaves the others alone', 'broken', (r) => expect(r).toEqual({ ready: false, shown: true, said: true }));
check('resizing keeps the picture and an unsized canvas does not grow', 'resize', (r) => { expect(r.after).toBeGreaterThan(r.before * 0.5); expect(r.size).toEqual([400, 300]); expect(r.unsized).toEqual([300, 150]); });
check('scrolling a blank backdrop allocates and submits nothing, then a stroke sees the new wall', 'quietScroll', (r) => {
	expect(r.idle).toEqual({ textures: 0, submits: 0, asleep: true, kept: true });
	expect(r.wall).toBe(0);
	expect(r.side).toBeGreaterThan(0.1);
});
check('goes to sleep when the dye is gone and wakes on a splat', 'sleep', (r) => expect(r).toEqual({ asleep: true, awake: true }));
check('follows the pointer', 'pointer', (r) => expect(r.painted).toBeGreaterThan(0));
check('reduced motion shows the developed still', 'reduced', (r) => expect(r).toEqual({ frames: 0, painted: true, developed: true }), { reducedMotion: 'reduce' });
check('without WebGPU it reports false, leaves elements alone and shows a still picture', 'unsupported', (r) => { const { middle, ...rest } = r; expect(rest).toEqual({ ready: false, state: 'unsupported', background: [10, 20, 30, 255], button: 'rgb(1, 2, 3)', kept: [true, true], corner: [0, 0, 0, 0] }); expect(middle[0]).toBeGreaterThan(150); expect(middle[3]).toBeGreaterThan(150); }, {}, 'Object.defineProperty(navigator,"gpu",{value:undefined})');
check('every effect shares one device and one submit, and leaves its element as it was', 'controls', (r) => expect(r).toEqual({ ready: Array(9).fill(true), mounted: [...Array(8).fill('running'), 'url('], devices: 1, perFrame: 1, same: Array(9).fill(true) }));
check('controls stop drawing once they have come to rest', 'rest', (r) => expect(r).toEqual({ moving: [true, true, true, true], later: [0, 0, 0, 0] }), { viewport: { width: 640, height: 900 } });
check('labels stay readable over the waves', 'contrast', (r) => { for (const c of r) expect(c).toBeGreaterThanOrEqual(4.5); });
check('ink dries without losing pigment', 'drying', (r) => { expect(r.wet).toBeGreaterThan(0.5); expect(r.dry).toBe(0); expect(Math.abs(r.kept - 1)).toBeLessThan(0.05); });
check('new paper clears the opening, water and delayed strokes, then accepts fresh paint', 'newSheet', (r) => {
	expect(r).toEqual({ opened: true, cleared: true, repainted: true });
});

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
test('cold inlet projects a stroke, advects it and leaves the dry walls clear', () => {
	const idle = channel(), pushed = channel();
	const ink = new Uint8ClampedArray(width * height * 4);
	pushed.stir(16, 16, 60, 0, 1);
	pushed.stir(1, 1, 0, 60, 1);
	for (let i = 0; i < 6; i++) { idle.step(1 / 60); pushed.step(1 / 60); }
	pushed.paint(ink);
	expect(Math.abs(pushed.u(18, 16) - idle.u(18, 16))).toBeGreaterThan(1);
	expect(ink[(16 * width + 20) * 4 + 3]).toBeGreaterThan(20);
	expect(ink[(width + 1) * 4 + 3]).toBe(0);
});
test('the demo responds to drops, keyboard activation, repeated files, reduced motion and Reveal strokes', async () => {
	// Run the real markup and styles against these sources, independent of dist and the dev server.
	const local: Bun.BunPlugin = { name: 'demo', setup(build) {
		build.onResolve({ filter: /^\.\.\/dist\// }, ({ path }) => ({ path: resolve('src', basename(path, '.js') + '.ts') }));
	} };
	const js = await (await bundle(['demo/main.ts'], { plugins: [wgsl, local], naming: { asset: '[name].[ext]' } }))[0].text();
	const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	try {
		await page.route('http://localhost/**', (r) => {
			const path = new URL(r.request().url()).pathname.slice(1) || 'index.html';
			return path === 'main.ts' ? r.fulfill({ contentType: 'text/javascript', body: reduced + js }) : r.fulfill({ path: resolve('demo', path) });
		});
		await page.goto('http://localhost/#buttons');
		await page.waitForSelector('.drop canvas[data-fluid=running]');
		await page.waitForSelector('#wordmark[data-fluid=running]');
		expect(await page.evaluate(() => {
			const [brand, tools] = [...document.querySelectorAll('.nav')].map((e) => e.getBoundingClientRect());
			const stroke = parseFloat(getComputedStyle(document.querySelector('#wordmark')!).webkitTextStrokeWidth);
			return brand.right < tools.left && tools.right <= innerWidth && stroke > 0 && stroke <= .5;
		})).toBe(true);
		await page.locator('#more').press('Enter');
		expect(await page.locator('#chapters a:visible').count()).toBe(9);
		await page.keyboard.press('Escape');
		await page.locator('#more').blur();
		// Entering at Buttons must not initialise the hero or the gallery below it.
		expect(await page.locator('#valve, #sheet').evaluateAll((els) => els.map((el) => el.hasAttribute('data-fluid')))).toEqual([false, false]);
		const input = page.locator('.drop input');
		const drop = await input.evaluate((el) => {
			const dt = new DataTransfer(), b = el.getBoundingClientRect();
			dt.items.add(new File(['data'], '<splash>.png'));
			const send = (type: string) => el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, clientX: b.x + 40, clientY: b.y + 70, bubbles: true, cancelable: true }));
			return [send('dragover'), document.querySelector('.drop strong')!.textContent, send('drop'), document.querySelector('.drop')!.getAnimations().length];
		});
		expect(drop).toEqual([false, 'Release to drop', false, 1]);
		expect(await page.locator('.drop strong').textContent()).toBe('<splash>.png');
		expect(await page.locator('.drop strong *').count()).toBe(0);
		await page.evaluate(() => document.querySelector('#looks')!.scrollIntoView({ behavior: 'instant' }));
		await page.waitForSelector('#looks canvas[aria-label=Afterglow][data-fluid=running]');
		const dock = page.locator('.dock');
		const top = () => dock.evaluate((el) => el.getBoundingClientRect().top);
		expect(await top()).toBeLessThan(-46);
		await page.mouse.move(100, 280);
		await page.mouse.move(100, 90);
		await page.waitForFunction(() => document.querySelector('.dock')!.getBoundingClientRect().top > -46);
		expect(await top()).toBeLessThan(0);
		await page.mouse.move(100, 2);
		await page.waitForFunction(() => document.querySelector('.dock')!.getBoundingClientRect().top > 0);
		await page.waitForFunction(() => !document.querySelector('.drop canvas[data-fluid]'));
		await page.evaluate(() => document.querySelector('#buttons')!.scrollIntoView({ behavior: 'instant' }));
		await page.waitForSelector('.drop canvas[data-fluid=running]');
		expect(await page.locator('.drop strong').textContent()).toBe('<splash>.png');
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.evaluate(() => window.scrollBy({ top: 140, behavior: 'instant' }));
		await page.locator('#balls button:last-child').press('Enter');
		expect(await top()).toBeGreaterThan(0);
		expect(await page.locator('.drop').evaluate((el) => [el.getAnimations().length, !!getComputedStyle(el).getPropertyValue('--impact')])).toEqual([0, true]);
		for (let i = 0; i < 2; i++) {
			await input.setInputFiles({ name: 'again.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') });
			expect(await page.locator('.drop strong').textContent()).toBe('again.txt');
			expect(await input.inputValue()).toBe('');
		}
		await page.emulateMedia({ reducedMotion: 'no-preference' });
		const several = page.locator('#several');
		await several.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
		await page.waitForSelector('#several[data-fluid=running]');
		const plus = several.locator('button').first();
		for (let i = 0; i < 5; i++) await plus.press('Enter');
		const bead = several.locator('.added').first();
		await bead.press('Enter');
		expect(await several.locator('.added').count()).toBe(5);
		expect(await bead.evaluate((el) => document.activeElement === el)).toBe(true);
		await page.locator('#live').evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
		await page.waitForSelector('#live canvas[data-fluid=running]');
		await page.locator('#name').fill('Ada');
		await page.locator('#live button').click();
		expect(await page.locator('#live output').textContent()).toBe('Hello, Ada!');
		await page.locator('#name').fill('Grace');
		await page.locator('#name').press('Enter');
		expect(await page.locator('#live output').textContent()).toBe('Hello, Grace!');
		const cover = page.locator('#damask');
		await cover.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
		await page.waitForSelector('#damask[data-fluid=running]');
		// Read just the overlay. Transparent in the middle, a coloured edge,
		// then opaque fabric. Sample both axes to catch an elliptical brush.
		const opening = await cover.evaluate(async (el) => {
			const c = el.querySelector('canvas')!, r = el.getBoundingClientRect();
			const ctx = new OffscreenCanvas(128, 128).getContext('2d')!;
			let data!: Uint8ClampedArray;
			// A WebGPU swap chain is clear between presentations. Wait for
			// a frame where a stroke and the opaque cloth are both present.
			for (let frame = 0; frame < 12; frame++) {
				const dx = frame % 2 ? 2 : -2;
				el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', pointerId: 1, clientX: r.x + r.width / 2 + dx, clientY: r.y + r.height / 2 }));
				await new Promise(requestAnimationFrame);
				ctx.clearRect(0, 0, 128, 128);
				ctx.drawImage(c, 64 - c.width / 2, 64 - c.height / 2);
				data = ctx.getImageData(0, 0, 128, 128).data;
				if (data[3] > 245 && data[4 * 64 * 129 + 3] < 12) break;
			}
			return [1, -1, 128, -128].map((step) => {
				let radius = 0, gold = false;
				for (let j = 0; j < 64; j++) {
					const i = 4 * (64 * 129 + step * j);
					if (data[i + 3] < 12) radius++;
					else if (data[i] > 130 && data[i] - data[i + 2] > 50) gold = true;
				}
				return { radius, gold, outer: data[4 * (64 * 129 + step * 63) + 3] };
			});
		});
		const radii = opening.map((d) => d.radius);
		// A .045 brush at this mobile size should expose a small circle.
		expect(Math.min(...radii)).toBeGreaterThan(6);
		expect(Math.max(...radii)).toBeLessThan(26);
		expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(10);
		expect(opening.every((d) => d.gold && d.outer > 245)).toBe(true);
		await page.addInitScript(() => {
			const request = GPU.prototype.requestAdapter;
			let resume!: () => void;
			const gate = new Promise<void>((resolve) => { resume = resolve; });
			GPU.prototype.requestAdapter = async function (opts) { await gate; return request.call(this, opts); };
			Object.assign(window, { resume });
		});
		await page.goto('http://localhost/?layout=test');
		await page.waitForSelector('.traces');
		expect(await page.locator('#valve').getAttribute('data-fluid')).toBeNull();
		expect(await page.locator('#jelly img').getAttribute('src')).toBeNull();
		// A tap changes the local pixel during dispatch, while the adapter
		// is still blocked. Sample alpha to avoid depending on the poster.
		const change = await page.locator('#valve').evaluate((el) => {
			const r = el.getBoundingClientRect(), ctx = document.querySelector<HTMLCanvasElement>('.traces')!.getContext('2d')!;
			const alpha = () => ctx.getImageData(135, 128, 1, 1).data[3], before = alpha();
			el.dispatchEvent(new PointerEvent('pointerdown', { buttons: 1, pointerType: 'touch', clientX: r.x + r.width * 135 / 1220, clientY: r.y + r.height * 128 / 257 }));
			return alpha() - before;
		});
		expect(change).toBeGreaterThan(100);
		await page.evaluate(() => (window as any).resume());
		await page.waitForSelector('#valve[data-fluid=running]');
		await page.waitForSelector('.traces', { state: 'detached' });
		await page.setViewportSize({ width: 1024, height: 760 });
		for (const [title, first] of [['Studio', 'buttons'], ['Colour atlas', 'looks'], ['Flow lab', 'scenes']]) {
			if (first !== 'buttons') await page.locator('.editions').getByRole('link', { name: title, exact: true }).click();
			await page.waitForSelector('#hero + #' + first);
			expect(await page.locator('#explore').getAttribute('href')).toBe('#' + first);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
			expect(await page.locator('.links a').evaluateAll(els => els.map(a => a.getAttribute('href'))))
				.toEqual(await page.locator('main section:not(#hero)').evaluateAll(els => els.map(s => '#' + s.id)));
		}
		expect(errors).toEqual([]);
	} finally { await page.close(); }
}, 45_000);
test('published types work without WebGPU types installed', async () => {
	const { exitCode, stdout } = await Bun.$`bun build.ts && bunx tsc -p test/frameworks`.quiet().nothrow();
	expect([exitCode, exitCode ? stdout.toString() : '']).toEqual([0, '']);
}, 60_000);
test('every canvas shape gets a grid the solver can halve down to a small exact one', () => {
	for (const resolution of [NaN, 16, 64, 128, 144, 192, 256, 512]) for (const w of [0, Infinity, 1, 20, 300, 800, 1280, 3840, 8192]) for (const h of [NaN, Infinity, 1, 16, 90, 500, 1600, 4320]) {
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
test('liquid oscillations scale with radius, surface tension and density', () => {
	const crest = (material: 'mercury' | 'water', radius: number) => {
		const d = new Drops({ material, strength: 1, pointer: false, gravity: 0, breaks: false, reach: 50 });
		d.place([{ x: 0, y: 0, w: 2 * radius, h: radius, r: radius }]);
		const b = d.bodies[0];
		d.press(radius, 0);
		// Measure half a period from a zero crossing, independently of amplitude.
		for (let step = 1; step <= 500; step++) { d.step(0.001); if (b.a[0] >= 0) return step; }
		throw new Error('no second crossing');
	};
	const mercury = crest('mercury', 22);
	expect(mercury / crest('water', 22)).toBeCloseTo(1.43, 1);
	expect(mercury / crest('mercury', 16)).toBeCloseTo((22 / 16) ** 1.5, 1);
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
	// Standalone gzip budgets. The fluid entry includes the native casing shader,
	// optical controls and cold resize path. GPU stages share the contact queue.
	expect(sizes.index).toBeLessThan(28_500);
	expect(sizes.metaball).toBeLessThan(21_000);
	expect(sizes.water).toBeLessThan(13_500);
	expect(sizes.ink).toBeLessThan(13_850);
	expect(sizes.glass).toBeLessThan(2_500);
	expect(sizes.jelly).toBeLessThan(4_500);
});
