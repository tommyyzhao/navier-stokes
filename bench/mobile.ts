/**
 * bun bench/mobile.ts [rounds] [demo URL] with bun run demo already running.
 * Phone geometry on installed Chrome. Counts resource descriptors, not VRAM.
 */
import { chromium } from 'playwright';

declare global {
	interface Window { resources(): { bytes: number; peak: number; reads: number; mounted: number } }
}

const browser = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] });
try {
	const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
	await page.addInitScript(() => {
		let bytes = 0, peak = 0, reads = 0;
		const owned = new WeakMap<object, number>();
		const rect = Element.prototype.getBoundingClientRect;
		Element.prototype.getBoundingClientRect = function () { reads++; return rect.call(this); };
		function allocated<T extends object>(object: T, size: number) {
			owned.set(object, size);
			bytes += size;
			peak = Math.max(peak, bytes);
			return object;
		}
		const { createBuffer, createTexture } = GPUDevice.prototype;
		GPUDevice.prototype.createBuffer = function (d) {
			const buffer = createBuffer.call(this, d);
			return allocated(buffer, buffer.size);
		};
		GPUDevice.prototype.createTexture = function (d) {
			const t = createTexture.call(this, d);
			// Formats used in the gallery. No multisampling or texture arrays.
			const bpp = t.format === 'rgba16float' ? 8 : t.format === 'rg8unorm' ? 2 : t.format === 'r8unorm' ? 1 : 4;
			let size = 0;
			for (let i = 0; i < t.mipLevelCount; i++) size += Math.max(1, t.width >> i) * Math.max(1, t.height >> i) * bpp;
			return allocated(t, size);
		};
		for (const proto of [GPUBuffer.prototype, GPUTexture.prototype]) {
			const destroy = proto.destroy;
			proto.destroy = function () {
				bytes -= owned.get(this) ?? 0;
				owned.delete(this);
				return destroy.call(this);
			};
		}
		Object.assign(window, { resources: () => ({ bytes, peak, reads, mounted: document.querySelectorAll('[data-fluid=running]').length }) });
	});
	await page.goto(process.argv[3] || 'http://localhost:4321/');
	await page.waitForSelector('#valve[data-fluid=running]');
	const samples = await page.evaluate(async (rounds) => {
		const { resources } = window;
		const rows = [], delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
		const chapters = Array.from(document.querySelectorAll('main > section'), (s) => s.id);
		chapters.splice(chapters.indexOf('looks') + 1, 0, 'plasma');
		for (let round = 1; round <= rounds; round++) {
			for (const id of [...chapters, 'hero']) {
				const target = document.getElementById(id) ?? document.querySelector('[data-about="' + id + '"]')!.parentElement!;
				target.scrollIntoView({ behavior: 'instant' });
				await delay(id === 'hero' ? 1500 : 700);
				const start = resources();
				// Synchronous dispatch isolates handler layout reads from the next frame.
				const touch = { pointerId: 1, pointerType: 'touch', clientY: 276 };
				for (let i = 0; i < 60; i++) dispatchEvent(new PointerEvent('pointermove', { ...touch, clientX: 100 + i * 2, buttons: 1 }));
				rows.push({ round, id, ...start, readsPerMove: (resources().reads - start.reads) / 60 });
				dispatchEvent(new PointerEvent('pointerup', { ...touch, clientX: 218 }));
			}
		}
		await delay(2600);
		return { rows, end: resources(), userAgent: navigator.userAgent };
	}, Math.max(1, Number(process.argv[2]) || 1));
	console.log(JSON.stringify({ ...samples, errors }, null, 2));
	if (errors.length) process.exitCode = 1;
} finally {
	await Promise.race([browser.close(), Bun.sleep(4000)]);
}
