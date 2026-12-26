/** The liquid controls on real page elements, for looking at. */
import { fluid } from '../src/index.ts';
import { metaball, type MetaballOptions } from '../src/metaball.ts';
const css = `body{margin:0;font:600 18px/1.3 Arial,sans-serif;display:grid;grid-template-columns:1fr 1fr 1fr 1fr;grid-auto-rows:200px}
section{display:grid;place-items:center;background:#f6f3ec repeating-linear-gradient(90deg,#f6f3ec 0 20px,#ece7da 20px 40px);color:#1a1814} section.dark{background:#0d1018;color:#eef}
button{font:inherit;color:inherit;border:0;background:#8886;border-radius:99px;padding:18px 40px;position:relative} button span{position:relative} .g{display:flex;gap:12px;padding:20px} .g i{width:54px;height:54px;border-radius:99px;display:grid;place-items:center;font-style:normal}`;
type Act = 'rest' | 'pull' | 'far' | 'press' | 'snap';
const cases: [string, MetaballOptions, Act, string?][] = [];
for (const cls of ['', 'dark']) for (const look of ['glass', 'mercury', 'gel'] as const) cases.push([look, { look }, 'rest', cls], [look, { look }, 'pull', cls]);
cases.push(['inside', { inside: fluid({ resolution: 48, detail: 96, bursts: { every: 0.3, radius: 0.2 }, light: 0 }) }, 'pull', 'dark'], ['jelly', { look: 'gel', material: 'jelly', accent: '#e8467c' }, 'press'], ['snap', { look: 'mercury', material: 'mercury' }, 'snap'], ['push', { look: 'gel', pointer: 'push' }, 'pull']);
Object.assign(globalThis, { async show() {
	document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
	const all = cases.map(([name, options, act, cls = '']) => {
		const s = document.createElement('section'); s.className = cls; s.innerHTML = `<button><span>${name}</span></button>`; document.body.append(s);
		const b = s.querySelector('button')!, m = metaball(options); m(b); return { m, b, act };
	});
	const s = document.createElement('section'); s.innerHTML = '<div class="g"><i>A</i><i>B</i><i>C</i></div>'; document.body.append(s);
	const g = metaball({ bodies: 'i', look: 'gel' }); g(s.querySelector('div')!); all.push({ m: g, b: s.querySelector('i')!, act: 'pull' });
	console.log((await Promise.all(all.map((x) => x.m.ready))).join());
	for (const { m, b, act } of all) {
		const r = b.getBoundingClientRect(), to = (x: number, y: number, type = 'pointermove') => dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerType: 'mouse', bubbles: true }));
		const wait = () => new Promise((f) => setTimeout(f, 6)), steps = async (n: number, f?: (i: number) => void) => { for (let i = 0; i < n; i++) { f?.(i); m.step(1 / 60); if (i % 4 === 0) await wait(); } };
		if (act === 'rest') await steps(5);
		if (act === 'pull') await steps(60, (i) => to(r.right - 30 + Math.min(i, 40) * 1.2, r.top + 6 - Math.min(i, 40) * 0.5));
		if (act === 'press') { to(r.left + 40, r.top + 20); to(r.left + 40, r.top + 20, 'pointerdown'); await steps(6); }
		if (act === 'snap') await steps(76, (i) => to(r.right - 30 + Math.min(i, 60) * 1.0 + Math.max(0, i - 60) * 2, r.top + 20));
		m.set({ paused: true });
		to(-500, -500);
	}
	await new Promise((f) => setTimeout(f, 200));
} });
