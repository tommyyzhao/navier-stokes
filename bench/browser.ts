import { chromium, type Browser, type Page } from 'playwright';
import { bundle } from '../build.ts';
/** Opens installed Chrome with the given modules loaded on a secure origin. */
export async function withPage<T>(entries: string[], use: (page: Page, browser: Browser) => Promise<T>, seconds = 60, scale = 1): Promise<T> {
	const code = await Promise.all((await bundle(entries, { minify: false })).map((o) => o.text()));
	const browser = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--enable-unsafe-swiftshader'] });
	const timer = setTimeout(() => { console.error('timeout'); void browser.close(); }, seconds * 1000);
	try {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
		page.on('console', (m) => console.log('[page]', m.text().slice(0, 400)));
		page.on('pageerror', (e) => console.log('[error]', String(e).slice(0, 400)));
		await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0;background:#000">' }));
		await page.goto('http://localhost/');
		for (const content of code) await page.addScriptTag({ content, type: 'module' });
		return await use(page, browser);
	} finally { clearTimeout(timer); await Promise.race([browser.close(), Bun.sleep(4000)]); } // under Bun the close event sometimes never comes
}
