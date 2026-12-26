/** The effects on real page elements, for looking at. */
import { fluid, type FluidOptions } from '../src/index.ts';
import { picture } from './paths.ts';
const css = `body{margin:0;background:#f3efe6;color:#1a1814;font:16px/1.4 Georgia,serif;display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;padding:14px;box-sizing:border-box}
section{height:250px;border-radius:14px;overflow:hidden;background:#fff;padding:18px;box-sizing:border-box;position:relative} section.dark{background:#0b0d14;color:#eee}
h1{font:800 92px/1 Arial,sans-serif;margin:0;letter-spacing:-2px} .card{position:absolute;left:60px;top:70px;width:150px;height:90px;border-radius:18px;border:1px solid #fff6;padding:12px;box-sizing:border-box}
button{font:600 18px Arial;padding:16px 34px;border-radius:99px;border:0;color:#fff;background:#123;margin:8px}`;
const add = (html: string, options: FluidOptions, pick = 'section', cls = '') => { const s = document.createElement('section'); s.className = cls; s.innerHTML = html; document.body.append(s); const f = fluid(options); f(pick === 'section' ? s : s.querySelector(pick)); return f; };
Object.assign(globalThis, { async show() {
	document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
	const photo = new Image(); photo.src = await picture(); await photo.decode();
	const wipe = { splats: [0, 1, 2, 3, 4].map((i) => ({ from: [0.1 + i * 0.16, 0.3 + (i % 2) * 0.4] as const, at: [0.26 + i * 0.16, 0.7 - (i % 2) * 0.4] as const, velocity: [1.2, i % 2 ? 1 : -1] as const, dye: 'white', radius: 0.07 })), fade: 0.1 };
	const text = '<b>Page content</b><p>Live text under a cover that fluid wipes away. Links and buttons here keep working.</p><p>More words to read once it is gone.</p>';
	const f = [
		add(text, { ...wipe, veil: '#1b2a49', background: null }),
		add(text, { ...wipe, veil: photo, background: null }),
		add(text, { ...wipe, veil: { cover: '#f3e9d2', fringe: '#ff5a36', accent: '#ffd166' }, background: null }),
		add('<h1>Stokes</h1>', { shape: 'text', background: '#1b1140', fade: 0, bursts: { every: 0.15, count: 2, radius: 0.12 }, light: 0.2 }, 'h1'),
		add('', { stick: { shape: { type: 'text', text: 'stick', size: 0.6 } }, fade: 1.4, bursts: { every: 0.2, count: 3, radius: 0.06 } }, 'section', 'dark'),
		add('', { background: photo, warp: 0.14, swirl: 0, bursts: { every: 0.3, velocity: [1.5, 0.5], radius: 0.1, dyes: [[0, 0, 0]] } }),
		add('<div class="card">Fluid flows around this card.</div>', { obstacles: { type: 'element', element: '.card', pad: 4 }, open: ['left', 'right'], wind: [0.9, 0], swirl: 1, fade: 0.2, sources: [0.2, 0.4, 0.6, 0.8].map((y, i) => ({ at: [0.02, y] as const, dye: ['#ff5a36', '#ffd166', '#12a87b', '#4d7cff'][i], rate: 40, radius: 0.02 })), background: '#0b0d14' }, 'section', 'dark'),
		add('<button>Fluid button</button>', { shape: 'box', glass: 0.6, fade: 0.1, bursts: { every: 0.3, radius: 0.2 }, background: '#123' }, 'button'),
		add('', { ink: true, background: '#fffdf6', fade: 0, sharpness: 0.8, bursts: { every: 0.3, dyes: ['#0b7fd0', '#f2b705', '#d81e5b'], radius: 0.07 } })
	];
	console.log((await Promise.all(f.map((x) => x.ready))).join());
	for (let i = 0; i < 240; i++) { for (const x of f) x.step(1 / 60); if (i % 20 === 0) await new Promise((r) => requestAnimationFrame(r)); }
	await new Promise((r) => setTimeout(r, 400));
} });
