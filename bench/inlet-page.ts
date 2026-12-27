import { fluid } from '../src/index.ts';
import { teslaValve } from '../src/presets.ts';
import type { Sim } from '../src/sim.ts';
import { stageOf } from '../src/stage.ts';

export async function capture() {
	const canvas = document.querySelector('canvas')!, f = fluid({ ...teslaValve, paused: true, seed: 11 });
	f(canvas);
	if (!await f.ready) throw new Error('The poster needs WebGPU');
	for (let i = 0; i < 260; i++) f.step(1 / 60);
	f.step(0);
	const picture = canvas.toDataURL('image/webp', .9);
	const stage = stageOf(canvas)!, { device } = stage.gpu!;
	const texture = (stage as unknown as { sim: Sim }).sim.debug().velocity;
	const w = texture.width - 1, h = texture.height - 1, row = Math.ceil(w * 8 / 256) * 256;
	const to = device.createBuffer({ size: row * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
	const encoder = device.createCommandEncoder();
	encoder.copyTextureToBuffer({ texture }, { buffer: to, bytesPerRow: row }, [w, h]);
	device.queue.submit([encoder.finish()]);
	await to.mapAsync(GPUMapMode.READ);
	const velocity = new Float16Array(to.getMappedRange()), data = new Int8Array(76 * 16 * 2);
	for (let j = 0; j < 16; j++) for (let i = 0; i < 76; i++) {
		let u = 0, v = 0, count = 0;
		for (let y = Math.floor(j * h / 16); y < Math.floor((j + 1) * h / 16); y++)
			for (let x = Math.floor(i * w / 76); x < Math.floor((i + 1) * w / 76); x++) {
				const p = y * row / 2 + x * 4;
				u += velocity[p + 2]; v += velocity[p + 3]; count++;
			}
		const encode = (s: number) => Math.max(-127, Math.min(127, Math.round(s * 40 / count)));
		const p = (j * 76 + i) * 2;
		data[p] = encode(u); data[p + 1] = encode(v);
	}
	to.destroy();
	// One bit per cell keeps the cold CPU path free of canvas readbacks.
	const { d, viewBox } = teslaValve.shape as { d: string; viewBox: number[] };
	const mask = new Uint8Array(152 * 32 / 8);
	const ctx = new OffscreenCanvas(152, 32).getContext('2d')!;
	ctx.scale(152 / viewBox[2], 32 / viewBox[3]);
	ctx.fill(new Path2D(d), 'evenodd');
	const rgba = ctx.getImageData(0, 0, 152, 32).data;
	for (let i = 0; i < 152 * 32; i++) if (rgba[4 * i + 3] >= 128) mask[i >> 3] |= 1 << (i & 7);
	return { picture, mask: btoa(String.fromCharCode(...mask)), field: btoa(String.fromCharCode(...new Uint8Array(data.buffer))) };
}
