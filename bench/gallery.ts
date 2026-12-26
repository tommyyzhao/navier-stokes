/** Contact sheet of every preset at three simulated times, or of the named ones. bun bench/gallery.ts out.png [name ...] */
import { withPage } from './browser.ts';
const [out, ...only] = process.argv.slice(2);
await withPage(['bench/gallery-page.ts'], async (page) => {
	const rows = await page.evaluate((only) => (globalThis as any).gallery(only), only);
	await page.setViewportSize({ width: 1230, height: rows * 268 });
	await page.screenshot({ path: out });
}, 100);
