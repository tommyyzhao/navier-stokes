/** Ink on paper, for looking at: fresh, dried, mixed, around a card. */
import { ink, type Dab, type InkOptions } from '../src/ink.ts';
const css = `body{margin:0;font:600 18px/1.3 Georgia,serif;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:410px} section{position:relative;color:#222} .card{position:absolute;left:200px;top:150px;width:200px;height:90px;border-radius:18px;background:#fff8;display:grid;place-items:center}`;
const cross: Dab[] = [0, 1, 2, 3].flatMap((i) => [{ x: 60, y: 60 + i * 95, to: [540, 60 + i * 95] as const, radius: 24, pigment: i, water: 1, amount: 0.3, hard: 0.5 }, { x: 110 + i * 125, y: 30, to: [110 + i * 125, 390] as const, radius: 24, pigment: i, water: 1, amount: 0.3, hard: 0.5, delay: 500 }]);
const cases: [InkOptions, Dab[], number][] = [[{ seed: 3 }, [], 60], [{ seed: 3 }, [], 700], [{ wash: false }, cross, 1200], [{ dry: '.card', seed: 9, wash: false }, [{ x: 40, y: 200, to: [560, 190], radius: 60, pigment: 2, water: 1, amount: 0.12, hard: 0.4 }, { x: 60, y: 330, to: [560, 320], radius: 30, pigment: 1, water: 0.8, amount: 0.2 }], 400]];
Object.assign(globalThis, { async show() {
	document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
	const all = cases.map(([o, dabs, steps]) => { const s = document.createElement('section'); if (o.dry) s.innerHTML = '<div class="card">Stays dry</div>'; document.body.append(s); const f = ink({ ...o, paused: true }); f(s); return { f, dabs, steps }; });
	console.log((await Promise.all(all.map((x) => x.f.ready))).join());
	for (const { f, dabs, steps } of all) { f.dab(...dabs); for (let i = 0; i < steps; i++) { f.step(1 / 60); if (i % 60 === 0) await new Promise((r) => setTimeout(r, 5)); } }
	await new Promise((r) => setTimeout(r, 500));
} });
