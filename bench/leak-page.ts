/** Fluid created or lost per step: divergence left after the pressure solve, relative to the speed of the flow. */
import { gpu } from '../src/gpu.ts';
import { karman } from '../src/presets.ts';
import { Sim } from '../src/sim.ts';
import { path } from './paths.ts';
const SCENES: Record<string, object> = { stroke: {}, karman, letters: { shape: { type: 'text', text: 'Fluid', size: 0.7 } }, fine: { resolution: 256 }, open: { open: true, swirl: 0 } };
Object.assign(globalThis, { async leak(name: string) {
	const g = (await gpu())!, { device } = g, W = 1600, H = 1000, sim = new Sim(g, { seed: 1, detail: 256, ...SCENES[name] } as never, W, H) as any, rows: number[][] = [];
	await sim.ready; sim.clear();
	const target = device.createTexture({ size: name === 'stroke' || name === 'open' || name === 'fine' ? [W, H] : [W, H], format: g.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING }).createView(), { w, h } = sim.grid;
	const read = async (texture: GPUTexture) => {
		const bytes = Math.ceil(((w + 1) * 8) / 256) * 256, to = device.createBuffer({ size: bytes * (h + 1), usage: 9 }), c = device.createCommandEncoder();
		c.copyTextureToBuffer({ texture }, { buffer: to, bytesPerRow: bytes }, [w + 1, h + 1]); device.queue.submit([c.finish()]); await to.mapAsync(1);
		const v = new Float16Array(to.getMappedRange().slice(0)); to.destroy(); return (x: number, y: number, k: number) => v[(y * bytes) / 2 + x * 4 + k];
	};
	for (let i = 1; i <= 200; i++) {
		const e = device.createCommandEncoder(), [x, y] = path(i * 2), [a, b] = path(i * 2 - 2), push = name === 'karman' ? [] : [{ from: [a, b], at: [x, y], velocity: [(x - a) * 96, (y - b) * 60], velocityBlend: 1.2, dye: [0.2, 0.2, 0.2], radius: 0.04 }];
		const p = e.beginComputePass(); sim.solve(p, 1 / 60, push); sim.paint(p, target); p.end(); sim.finish(e, target);
		device.queue.submit([e.finish()]);
		if (i < 40 || i % 8) continue;
		const v = await read(sim.debug().velocity); let div = 0, speed = 0, worst = 0;
		for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = v(x + 1, y, 0) - v(x, y, 0) + v(x, y + 1, 1) - v(x, y, 1); div += d * d; worst = Math.max(worst, Math.abs(d)); speed += v(x, y, 0) ** 2 + v(x, y, 1) ** 2; }
		rows.push([Math.sqrt(div / w / h), worst, Math.sqrt(speed / w / h)]);
	}
	const mean = (k: number) => rows.reduce((s, r) => s + r[k], 0) / rows.length; sim.destroy();
	return { scene: name, grid: `${w}x${h}`, 'leak %': +((mean(0) / mean(2)) * 100).toFixed(3), 'worst %': +((mean(1) / mean(2)) * 100).toFixed(2), rms: +mean(2).toFixed(3) };
} });
