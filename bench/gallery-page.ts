import { gpu } from '../src/gpu.ts';
import * as presets from '../src/presets.ts';
import { Sim, isSharp } from '../src/sim.ts';
Object.assign(globalThis, { async gallery(only: string[]) {
	const g = (await gpu())!;
	g.device.onuncapturederror = (e) => console.error('GPU', e.error.message);
	document.body.style.cssText = 'margin:0;background:#777;color:#fff;font:13px sans-serif';
	const some = Object.entries(presets).filter(([name]) => only.length ? only.includes(name) : !['reveal', 'ripple', 'wake', 'cursor', 'title', 'sign'].includes(name)); // those need a page
	await Promise.all(some.map(async ([name, o]) => {
		const [w, h] = name === 'teslaValve' ? [800, 268] : [800, 500], row = document.body.appendChild(document.createElement('div')), scale = isSharp(o) ? 1 : Math.min(1, (o.detail ?? 1024) / h), size = { width: Math.round(w * scale), height: Math.round(h * scale) }, sim = new Sim(g, { seed: 7, ...o }, size.width, size.height);
		row.style.cssText = 'height:268px;white-space:nowrap'; row.append(name, document.createElement('br'));
		await sim.ready; sim.clear(); let at = 0;
		for (const seconds of [1, 4, 10]) {
			const c = row.appendChild(Object.assign(document.createElement('canvas'), { ...size, style: `width:400px;height:${h / 2}px;margin-right:6px` })), x = c.getContext('webgpu')!;
			x.configure({ device: g.device, format: g.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING });
			const off = g.device.createTexture({ size: [size.width, size.height], format: g.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING }).createView();
			for (; at < seconds * 60; at++) { const e = g.device.createCommandEncoder(), pass = e.beginComputePass(); sim.solve(pass, 1 / 60, at ? [] : o.splats ?? []); const view = at === seconds * 60 - 1 ? x.getCurrentTexture().createView() : off; sim.paint(pass, view); pass.end(); sim.finish(e, view); g.device.queue.submit([e.finish()]); if (at % 60 === 0) await g.device.queue.onSubmittedWorkDone(); }
		}
	}));
	await g.device.queue.onSubmittedWorkDone(); await new Promise((r) => setTimeout(r, 200));
	return some.length;
} });
