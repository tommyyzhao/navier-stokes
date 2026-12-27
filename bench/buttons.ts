/** With bun run demo running, run bun bench/buttons.ts on a hardware GPU.
 * Read each first frame before presentation clears the canvas. Labels stay in HTML. */
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] });
try {
	const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, deviceScaleFactor: 2 });
	await page.addInitScript(() => {
		const frame = GPUCanvasContext.prototype.getCurrentTexture, submit = GPUQueue.prototype.submit;
		const ready = new Set<HTMLCanvasElement>(), pending = new Set<HTMLCanvasElement>();
		const strip = document.createElement('canvas'), c = strip.getContext('2d')!;
		strip.width = 224;
		strip.height = 6 * 88;
		GPUCanvasContext.prototype.getCurrentTexture = function () {
			const el = this.canvas;
			if (el instanceof HTMLCanvasElement && el.closest('#filled') && !ready.has(el)) pending.add(el);
			return frame.call(this);
		};
		GPUQueue.prototype.submit = function (commands) {
			submit.call(this, commands);
			for (const el of pending) {
				const i = Array.from(document.querySelectorAll('#filled canvas')).indexOf(el);
				c.drawImage(el, 0, i * 88, strip.width, 88);
				ready.add(el);
			}
			pending.clear();
			if (ready.size === 6) {
				(window as any).sprite = strip.toDataURL('image/webp', .87);
				GPUCanvasContext.prototype.getCurrentTexture = frame;
				GPUQueue.prototype.submit = submit;
			}
		};
	});
	await page.goto('http://localhost:4321/#buttons');
	const sprite = await (await page.waitForFunction(() => (window as any).sprite)).jsonValue();
	await Bun.write('demo/buttons.webp', Buffer.from(sprite.split(',')[1], 'base64'));
} finally { await browser.close(); }
