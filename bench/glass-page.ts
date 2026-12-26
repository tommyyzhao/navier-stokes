/** Glass over a photo and over a fluid. */
import { glass } from '../src/glass.ts';
import { fluid } from '../src/index.ts';
import { picture } from './paths.ts';
Object.assign(globalThis, { async show() {
	document.body.style.cssText = `margin:0;font:600 20px Arial;height:820px;background:url(${await picture()}) 0 0/600px`;
	document.body.innerHTML = '<div id=f style="position:absolute;left:600px;top:0;width:600px;height:820px"></div>' + [['60px', '60px', '320px', '120px', '60px'], ['80px', '260px', '220px', '220px', '28px'], ['680px', '80px', '340px', '130px', '65px'], ['760px', '320px', '240px', '240px', '120px']].map(([l, t, w, h, r]) => `<div class=g style="position:absolute;left:${l};top:${t};width:${w};height:${h};border-radius:${r};background:#fff2;box-shadow:0 8px 30px #0005,inset 0 0 0 1px #fff6;display:grid;place-items:center;color:#fff">Glass</div>`).join('');
	const f = fluid({ fade: 0.2, bursts: { every: 0.2, count: 2 }, splats: [{ at: [0.5, 0.5], velocity: [3, 0], dye: 'orange', radius: 0.1 }] }); f(document.querySelector<HTMLElement>('#f')); await f.ready;
	document.querySelectorAll<HTMLElement>('.g').forEach((e, i) => glass({ blur: i === 1 ? 2 : 0 })(e));
	await new Promise((r) => setTimeout(r, 2500));
} });
