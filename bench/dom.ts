/** `bun bench/dom.ts out.png [page]` */
import { withPage } from './browser.ts';
const [out, entry = 'bench/dom-page.ts'] = process.argv.slice(2);
await withPage([entry], async (page) => { await page.setViewportSize({ width: 1200, height: 820 }); await page.evaluate(() => (globalThis as any).show()); await page.screenshot({ path: out }); }, 28);
