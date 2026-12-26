/** `bun bench/leak.ts [root]`: the engine in `root` (default: this one). */
import { withPage } from './browser.ts';
const root = process.argv[2] ?? '.';
await withPage([`${root}/bench/leak-page.ts`], async (page) => { for (const n of ['stroke', 'karman', 'letters', 'fine', 'open']) console.log(root.split('/').pop(), JSON.stringify(await page.evaluate((n) => (globalThis as any).leak(n), n).catch((e) => String(e).slice(0, 200)))); }, 50);
