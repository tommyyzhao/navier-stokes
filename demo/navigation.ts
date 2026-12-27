// Follow the page one CSS pixel at a time on the way out. On return the
// screen edge is a much larger target than either of the glass controls.
export function dock(bar: HTMLElement) {
	// Measure the actual anchors once, in gallery order. Keep the same links
	// and tab order when the last few have to move into the overflow menu.
	const brand = bar.querySelector<HTMLElement>('.brand')!, tools = bar.querySelector<HTMLElement>('.tools')!;
	const strip = bar.querySelector<HTMLElement>('.links')!, links = [...strip.querySelectorAll('a')];
	const more = document.getElementById('more')!, menu = document.getElementById('chapters')!;
	more.hidden = false;
	const reserve = more.offsetWidth, widths = links.map(a => a.getBoundingClientRect().width);
	let shown = links.length;
	function fit() {
		const available = bar.clientWidth - brand.offsetWidth - parseFloat(getComputedStyle(bar).gap) - (tools.offsetWidth - strip.offsetWidth) - 3;
		let n = links.length, used = widths.reduce((a, b) => a + b, 0);
		if (used > available) while (n && used + reserve > available) used -= widths[--n];
		if (n !== shown) {
			menu.hidePopover();
			while (shown > n) menu.prepend(links[--shown]);
			while (shown < n) strip.insertBefore(links[shown++], more);
			more.textContent = n ? 'More' : 'Menu';
		}
		more.hidden = n === links.length;
	}
	menu.addEventListener('click', () => menu.hidePopover());
	const calm = matchMedia('(prefers-reduced-motion: reduce)');
	let last = Math.max(0, scrollY), depth = 0, travel = 0, previousY = Infinity;
	let placing = !!location.hash;
	if (placing) requestAnimationFrame(() => requestAnimationFrame(() => { placing = false; }));
	let reveal = 0, upward = 0, active = false;
	function measure() {
		fit();
		travel = bar.offsetTop + bar.offsetHeight + 44;
		depth = Math.min(depth, travel);
		paint(false);
	}
	function paint(animate: boolean) {
		const y = active || calm.matches || bar.matches(':has(:focus-visible, :popover-open)') ? 0 : -depth * (1 - reveal);
		bar.style.transition = animate && !calm.matches ? 'translate 240ms cubic-bezier(.19,.85,.24,1.12)' : 'none';
		bar.style.translate = '0 ' + y + 'px';
	}
	measure();
	const resize = new ResizeObserver(measure);
	resize.observe(bar);
	resize.observe(brand);
	calm.addEventListener('change', () => paint(false));
	addEventListener('scroll', () => {
		const y = Math.max(0, scrollY), dy = y - last;
		last = y;
		if (!dy || placing) return;
		upward = dy < 0 ? upward - dy : 0;
		if (dy > 0) {
			// A parked cursor must not pin the dock while the page scrolls.
			active = false;
			reveal = 0;
			depth = Math.min(y, travel, depth + dy);
		} else if (upward > 10 || y < 12) depth = 0;
		paint(dy < 0);
	}, { passive: true });
	addEventListener('pointermove', (event) => {
		if (event.pointerType === 'touch' || event.buttons || calm.matches) return;
		const y = event.clientY, rising = y < previousY;
		previousY = y;
		if (!depth || active) return;
		if (y < 36) {
			depth = 0;
			reveal = 0;
			paint(true);
		} else if (rising || reveal) {
			const t = Math.max(0, Math.min(1, (152 - y) / 116));
			const next = t * t * (3 - 2 * t);
			if (next !== reveal) { reveal = next; paint(true); }
		}
	}, { passive: true });
	bar.addEventListener('focusin', () => { depth = 0; reveal = 0; paint(false); });
	bar.addEventListener('pointerenter', (e) => {
		if (e.pointerType !== 'touch' && reveal) { active = true; depth = 0; paint(true); }
	});
	bar.addEventListener('pointerleave', () => { active = false; });
	// A fragment visit starts with an orientation cue, including back/forward.
	addEventListener('hashchange', () => { depth = 0; paint(true); });
}

const orders = {
	studio: ['buttons', 'glass', 'distortion', 'paper', 'reveal', 'looks', 'shapes', 'vessels', 'scenes'],
	atlas: ['looks', 'paper', 'vessels', 'reveal', 'distortion', 'glass', 'buttons', 'shapes', 'scenes'],
	lab: ['scenes', 'vessels', 'shapes', 'distortion', 'glass', 'reveal', 'paper', 'looks', 'buttons']
};

// Keep the document, tab sequence, chapter strip and Explore link in the same
// order. All three editions use the same live examples and stable deep links.
export function arrange() {
	const requested = new URLSearchParams(location.search).get('layout');
	const layout = requested === 'atlas' || requested === 'lab' ? requested : 'studio';
	const main = document.querySelector('main')!, strip = document.querySelector('.links')!;
	document.documentElement.dataset.layout = layout;
	if (layout !== 'studio') for (const id of orders[layout]) {
		main.insertBefore(document.getElementById(id)!, main.querySelector('footer'));
		strip.insertBefore(strip.querySelector('a[href="#' + id + '"]')!, strip.querySelector('button'));
	}
	document.getElementById('explore')!.setAttribute('href', '#' + orders[layout][0]);
	if (!requested || (requested !== 'test' && !Object.hasOwn(orders, requested))) return;
	const compare = document.createElement('nav');
	compare.className = 'editions';
	compare.setAttribute('aria-label', 'Compare gallery layouts');
	for (const [key, title] of [['studio', 'Studio'], ['atlas', 'Colour atlas'], ['lab', 'Flow lab'], ['', 'Exit preview']]) {
		const a = document.createElement('a');
		const url = key ? '?layout=' + key : location.pathname;
		a.href = url;
		// Compare introductions from the top and opening chapters from the gallery.
		a.onclick = () => {
			const first = orders[key as keyof typeof orders]?.[0] ?? orders.studio[0];
			a.href = url + (scrollY > innerHeight / 2 ? '#' + first : '');
		};
		a.textContent = title;
		if (key === layout) a.setAttribute('aria-current', 'page');
		compare.append(a);
	}
	document.body.append(compare);
}
