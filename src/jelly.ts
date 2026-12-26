/** Makes any element loose: drag it, throw it, shake it. It stretches, leans and wobbles, as far as CSS transforms can show that, and its outline stays whole. */
import type { Attach } from './attach.ts';
import { drift, point, release, settle, soft, unrest, type Loose } from './soft.ts';

export type { Attach } from './attach.ts';

export interface JellyOptions {
	/** How far it glides when thrown: 1 is about its own length after a quick swipe, 0 leaves it where it is let go. */
	momentum?: number;
	/** How stiff it is, in wobbles: 1 is jelly, 2 firm rubber. */
	firm?: number;
	paused?: boolean;
}

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** It stays inside the element it is positioned in, and keeps its place when `set` or the page changes. With `tabindex="0"` the arrow keys move it too. */
export function jelly(options: JellyOptions = {}): Attach<JellyOptions> {
	const live = new Map<HTMLElement, { stop(): void; step(dt: number): void }>(), stop = (e: HTMLElement) => { live.get(e)?.stop(); live.delete(e); };
	const mount = (e: HTMLElement | null) => {
		if (!e) { for (const x of [...live.keys()]) stop(x); return; }
		if (live.has(e)) return () => stop(e);
		const room = (e.offsetParent ?? e.parentElement) as HTMLElement, { style } = e, names = ['translate', 'transform', 'touch-action', 'user-select', 'cursor'], was = names.map((n) => style.getPropertyValue(n)), on = new AbortController();
		const body: Loose = { x: 0, y: 0, w: 1, h: 1, r: 1, hx: 0, hy: 0, soft: soft() }, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches, { c, v } = body.soft, tone = () => 12.5 * (options.firm ?? 1), glide = () => 8 / Math.max(0.05, options.momentum ?? 1);
		let last = 0, frame = 0;
		const measure = () => { // the page may have moved it since
			const w = e.offsetWidth / 2, h = e.offsetHeight / 2, hx = e.offsetLeft + w, hy = e.offsetTop + h;
			Object.assign(body, { w, h, hx, hy, x: hx + c[0], y: hy + c[1], r: Math.max(2, Math.min(w, h, parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0)) });
		};
		const step = (dt: number) => {
			if (still()) { settle(body.soft); c.fill(0, 2); c[0] = Math.min(Math.max(c[0], body.w - body.hx), room.clientWidth - body.w - body.hx); c[1] = Math.min(Math.max(c[1], body.h - body.hy), room.clientHeight - body.h - body.hy); } else drift([body], room.clientWidth, room.clientHeight, { tone: tone(), ring: 0.3, glide: glide() }, dt);
			if (unrest(body.soft, tone()) < 0.3) settle(body.soft);
			style.translate = `${c[0].toFixed(2)}px ${c[1].toFixed(2)}px`;
			style.transform = `matrix(${[1 + c[2] / body.w, c[3] / body.w, c[4] / body.h, 1 + c[5] / body.h].map((x) => x.toFixed(4))}, 0, 0)`;
		};
		const tick = (now: number) => { step(Math.min(1 / 30, Math.max(1e-3, (now - last) / 1000))); last = now; frame = unrest(body.soft, tone()) && !still() ? requestAnimationFrame(tick) : 0; };
		const go = () => { if (frame || options.paused) return; measure(); last = performance.now(); frame = requestAnimationFrame(tick); };
		const at = (p: PointerEvent) => { const r = room.getBoundingClientRect(), k = room.offsetWidth / (r.width || 1); return { x: (p.clientX - r.x) * k - room.clientLeft, y: (p.clientY - r.y) * k - room.clientTop }; };
		e.addEventListener('pointerdown', (p) => {
			if (p.button || body.soft.held || (p.target as Element).closest('input, select, textarea, [contenteditable]')) return;
			measure();
			const start = at(p), [x, y] = point(body, 0, 0), from = [c[0] - start.x, c[1] - start.y], done = new AbortController(), signal = AbortSignal.any([done.signal, on.signal]);
			let moved = false;
			body.soft.held = { s: (start.x - x) / body.w, t: (start.y - y) / body.h, ...start };
			body.soft.hand = [start.x, start.y, 0, 0];
			style.cursor = 'grabbing';
			addEventListener('pointermove', (m) => {
				if (m.pointerId !== p.pointerId) return;
				const now = at(m);
				if (!moved && Math.hypot(now.x - start.x, now.y - start.y) > 4) { moved = true; e.setPointerCapture(p.pointerId); } // not before, or a link inside would never be clicked
				Object.assign(body.soft.held!, now, { at: m.timeStamp });
				if (still()) { c[0] = from[0] + now.x; c[1] = from[1] + now.y; }
				go();
			}, { signal });
			for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (u) => {
				if (u.pointerId !== p.pointerId) return;
				done.abort(); release(body.soft); style.cursor = 'grab';
				if (moved) { const no = (x: Event) => { x.preventDefault(); x.stopPropagation(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, { capture: true })); }
				go();
			}, { signal });
			go();
		}, on);
		e.addEventListener('keydown', (k) => {
			const way = k.target === e && ARROWS[k.key];
			if (!way) return;
			k.preventDefault();
			for (const i of [0, 1]) if (still()) c[i] += way[i] * 24; else v[i] += way[i] * Math.min(3000, 56 * glide()); // the same way at any momentum
			go();
		}, on);
		for (const [n, x] of [['touch-action', 'none'], ['user-select', 'none'], ['cursor', 'grab']]) style.setProperty(n, x);
		live.set(e, { step(dt) { measure(); step(dt); }, stop() { on.abort(); cancelAnimationFrame(frame); names.forEach((n, i) => style.setProperty(n, was[i])); } });
		return () => stop(e);
	};
	return Object.assign(mount as Attach<JellyOptions>, { ready: Promise.resolve(true), set(next: Partial<JellyOptions>) { options = { ...options, ...next }; }, step(seconds = 1 / 60) { for (const x of live.values()) x.step(seconds); } });
}
