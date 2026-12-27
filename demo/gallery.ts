import { fluid, type FluidOptions } from '../dist/index.js';

// The gallery has dozens of independent simulations. Most pages need only the
// engine's normal offscreen sleep, which keeps the last frame and all its fields.
export const phone = matchMedia('(pointer: coarse), (max-width: 760px)');
export const density = (limit = 2) => phone.matches ? limit : undefined;
export function tune(o: FluidOptions): FluidOptions {
	if (!phone.matches) return o;
	// Keep explicit grids for narrow channels, text and physical flow examples.
	return { ...o, maxDpr: o.maxDpr ?? (o.shape === 'text' || typeof o.glass === 'object' ? 2 : 1.5), resolution: o.resolution ?? 96, detail: Math.min(o.detail ?? (o.warp ? 256 : 320), 320) };
}

type Exhibit = {
	attach: (el: HTMLElement) => () => void;
	detach?: () => void;
	expiry?: number;
	keep: boolean;
};
const exhibits = new WeakMap<Element, Exhibit>();
// On a cold WebKit visit each uncached shader can occupy the GPU process for
// seconds. A direct link should get its own example ahead of the fixed chrome.
const order = (el: Element) => el.id === 'back' ? 3 : el.closest('nav') ? 2 : el.id === 'explore' ? 1 : 0;
// Give fully visible exhibits the first compilation slot when a scroll
// also brings a sliver of a neighbouring section into view.
const visible = new IntersectionObserver((entries) => {
	for (const { target, isIntersecting } of entries.sort((a, b) => order(a.target) - order(b.target) || b.intersectionRatio - a.intersectionRatio)) {
		const item = exhibits.get(target)!;
		clearTimeout(item.expiry);
		if (isIntersecting) {
			item.detach ??= item.attach(target as HTMLElement);
			if (item.keep) visible.unobserve(target);
		} else if (item.detach) {
			// Crossing the fold or reversing a short scroll keeps the simulation.
			item.expiry = window.setTimeout(() => {
				item.detach?.();
				item.detach = undefined;
			}, 1200);
		}
	}
}, { rootMargin: phone.matches || navigator.vendor.startsWith('Apple') ? '0px' : '96px 0px' });

// Fragment navigation happens after layout. Starting from the temporary top
// of the document would put the valve ahead of the requested section.
const placed = new Promise<void>((resolve) => {
	if (!location.hash) return resolve();
	// Avoid compiling every section along a smooth scroll from the top.
	const root = document.documentElement;
	root.style.scrollBehavior = 'auto';
	requestAnimationFrame(() => {
		document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
		requestAnimationFrame(() => { root.style.removeProperty('scroll-behavior'); resolve(); });
	});
});

export function exhibit(el: HTMLElement, attach: Exhibit['attach'], keep = false) {
	const item: Exhibit = { attach, keep };
	exhibits.set(el, item);
	// Start the opening canvas without waiting for two consecutive observer
	// deliveries. The stage still checks visibility and the gallery owns teardown.
	if (el.id === 'valve' && !location.hash && navigator.vendor.startsWith('Apple')) {
		const r = el.getBoundingClientRect();
		if (r.bottom > 0 && r.top < innerHeight) item.detach = attach(el);
	}
	void placed.then(() => visible.observe(el));
}

export const pour = (options: FluidOptions) => (el: HTMLElement) => exhibit(el, fluid(tune(options)));

// Native lazy loading may fetch images several screens ahead on a phone.
export function prepare(section: HTMLElement, run: () => void) {
	const near = new IntersectionObserver((entries) => {
		if (!entries.some(e => e.isIntersecting)) return;
		near.disconnect();
		run();
	}, { rootMargin: '240px 0px' });
	void placed.then(() => near.observe(section));
}
