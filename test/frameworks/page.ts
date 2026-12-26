/** The same three moves in React (StrictMode), Vue and Svelte: mount, change an option inline, unmount. */
import { createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync, mount, unmount } from 'svelte';
import { fluid } from '../../src/index.ts';
import { createApp, h, ref } from 'vue';
import App from './App.svelte';
import { state } from './state.svelte.ts';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const live = () => { const c = document.querySelector('canvas'); return c && c.dataset.fluid; };
const lit = async () => {
	const c = document.querySelector('canvas')!, two = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!;
	await new Promise(requestAnimationFrame);
	two.drawImage(await createImageBitmap(c), 0, 0);
	return two.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[0] > 60;
};
let devices = 0;
const real = GPUAdapter.prototype.requestDevice;
GPUAdapter.prototype.requestDevice = function (...a) { devices++; return real.apply(this, a); };
async function moves(render: (fade: number) => void, stop: () => void) {
	render(0);
	for (let i = 0; i < 200 && live() !== 'running'; i++) await wait(50);
	await wait(200);
	const canvas = document.querySelector('canvas'), mounted = live(), first = await lit();
	for (let i = 0; i < 5; i++) { render(i / 100); await wait(20); }
	await wait(100);
	const same = document.querySelector('canvas') === canvas, updated = live(), kept = await lit();
	stop(); await wait(100);
	return { mounted, first, same, updated, kept, freed: canvas!.dataset.fluid === undefined, devices };
}
Object.assign(globalThis, { cases: {
	react() {
		const root = createRoot(document.body.appendChild(document.createElement('div')));
		return moves((fade) => root.render(createElement(StrictMode, null, createElement('canvas', { ref: fluid({ fade, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] }) }))), () => root.unmount());
	},
	vue() {
		const fade = ref(0), app = createApp({ render: () => h('canvas', { ref: fluid({ fade: fade.value, splats: [{ at: [0.5, 0.5], dye: 'white', radius: 0.2 }] }) as never }) });
		app.mount(document.body.appendChild(document.createElement('div')));
		return moves((x) => { fade.value = x; }, () => app.unmount());
	},
	svelte() {
		const app = mount(App, { target: document.body, props: { state } });
		return moves((fade) => { state.fade = fade; flushSync(); }, () => { void unmount(app); });
	}
} });
