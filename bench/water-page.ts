/** The wave controls on real page elements, for looking at. */
import { water, type WaterOptions } from '../src/water.ts';
const css = `body{margin:0;font:600 18px/1.3 Arial,sans-serif;display:grid;grid-template-columns:1fr 1fr 1fr 1fr;grid-auto-rows:200px}
section{display:grid;place-items:center;background:#f2f0eb;color:#1a1814} section.dark{background:#0b0d12;color:#e9edf4}
button{font:inherit;color:#fff;border:0;background:#2a4fc6;border-radius:14px;padding:18px 40px} .seg{display:flex;background:#e8e5de;border-radius:99px;padding:4px} .dark .seg,.dark .zone{background:#151a26}
.seg input{position:absolute;opacity:0} .seg span{display:block;padding:12px 22px;border-radius:99px} .zone{width:240px;height:130px;border-radius:16px;display:grid;place-items:center;background:#e6e3db}
.text{padding:16px;height:200px;width:300px;box-sizing:border-box;font-weight:400} h2{font:800 74px/1 Georgia,serif;margin:0;color:#b3261e} .dark h2{color:#e9b44c} `;
const seg = '<div class="seg"><label><input type="radio" name="N" checked><span>Day</span></label><label><input type="radio" name="N"><span>Week</span></label><label><input type="radio" name="N"><span>Year</span></label></div>';
const kinds: [string, string, WaterOptions][] = [
	['<button>Press me</button>', 'button', {}], [seg, '.seg', { lens: 'input:checked + span' }], ['<div class="zone">Drop a file here</div>', '.zone', { drop: true }],
	['<div class="text">Light plays over this text without making it hard to read. Ripples start where the pointer goes and run to the edges of the page, crossing each other as they go.</div>', '.text', { look: 'light', strength: 1 }], ['<h2>Enamel</h2>', 'h2', { look: 'enamel' }]
];
Object.assign(globalThis, { async show() {
	document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
	const all = ['', 'dark'].flatMap((cls) => kinds.map(([html, pick, options], i) => {
		const s = document.createElement('section'); s.className = cls; s.innerHTML = html.replaceAll('"N"', `"${cls}${i}"`); document.body.append(s);
		const e = s.querySelector<HTMLElement>(pick)!, w = water(options); w(e); return { w, e, i };
	}));
	console.log((await Promise.all(all.map((x) => x.w.ready))).join());
	for (const { w, e, i } of all) {
		const r = e.getBoundingClientRect(), fire = (type: string, x: number, y: number, on: EventTarget = e) => on.dispatchEvent(new PointerEvent(type, { clientX: r.left + x * r.width, clientY: r.top + y * r.height, bubbles: true, pointerType: 'mouse' }));
		const run = async (n: number) => { for (let k = 0; k < n; k++) w.step(1 / 60); await new Promise((f) => setTimeout(f, 20)); };
		if (i === 0) { fire('pointerdown', 0.3, 0.6); await run(8); }
		if (i === 1) { await run(10); e.querySelectorAll<HTMLInputElement>('input')[1].click(); await new Promise((f) => setTimeout(f, 60)); await run(14); }
		if (i === 2) { const data = new DataTransfer(); data.items.add(new File(['x'], 'x.txt')); dispatchEvent(new DragEvent('dragover', { clientX: r.right - 40, clientY: r.top + 40, dataTransfer: data })); await run(40); }
		if (i === 3) { for (const [x, y] of [[0.3, 0.4], [0.7, 0.6], [0.5, 0.2]]) { fire('pointerdown', x, y); await run(9); } }
		if (i === 4) { fire('pointerdown', 0.45, 0.6); await run(20); }
		w.set({ paused: true });
	}
	await new Promise((f) => setTimeout(f, 200));
} });
