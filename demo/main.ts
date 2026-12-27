import garden from './garden.webp' with { type: 'file' };
import resting from './buttons.webp' with { type: 'file' };
import { traceInlet } from './inlet.ts';
import { arrange, dock } from './navigation.ts';
import { density, exhibit, phone, pour, prepare, tune } from './gallery.ts';
import { fileSplash } from './file-splash.ts';
import { glass } from '../dist/glass.js';
import { canDrawHtml, fluid, type FluidOptions, type Fluid } from '../dist/index.js';
import { ink } from '../dist/ink.js';
import { jelly } from '../dist/jelly.js';
import { metaball } from '../dist/metaball.js';
import * as looks from '../dist/presets.js';
import { water } from '../dist/water.js';

const $ = <E extends HTMLElement>(s: string) => document.querySelector<E>(s)!;
const all = <E extends HTMLElement>(s: string) => [...document.querySelectorAll<E>(s)];
const root = document.documentElement;
const apple = navigator.vendor.startsWith('Apple');
const android = /Android/.test(navigator.userAgent) && phone.matches;
arrange();
dock($('.dock'));

// ---- light and dark
const isDark = () => root.dataset.theme === 'dark';
/** What has to change with the theme. */
const themed: (() => void)[] = [];
const paper = () => (isDark() ? '#0c0e12' : '#f7f8fa');
/** Runs a fluid whose options depend on the theme. Dye means light on a dark page and pigment on a light one, so it starts over. */
function follow(element: HTMLElement, options: () => FluidOptions): Fluid {
	const f = fluid(tune(options()));
	exhibit(element, f, element.id === 'wordmark');
	themed.push(() => { f.set(tune(options())); f.reset(); });
	return f;
}
/** Six glowing hues. */
const neon = (k: number) => [[k, 0, 0], [k, k, 0], [0, k, 0], [0, k, k], [0, 0, k], [k, 0, k]] as [number, number, number][];
/** A look without its dark ground, glowing on the page itself. */
const bare = (o: FluidOptions): FluidOptions => ({ ...o, background: null, bloom: o.bloom && { ...o.bloom, strength: isDark() ? o.bloom.strength : 0.3 } });
const paint = (dark: boolean) => { root.dataset.theme = dark ? 'dark' : 'light'; $('#theme').setAttribute('aria-pressed', String(dark)); };
paint(isDark());
$('#theme').onclick = () => {
	paint(!isDark());
	try { localStorage.setItem('theme', root.dataset.theme!); } catch { /* Keep it for this visit. */ }
	for (const f of themed) f();
};

// ---- what a label tells
type About = { name: string; text: string; code: string; stage?: HTMLElement };
const abouts: Record<string, About> = {};
const preset = (key: string, more = '') => `import { fluid } from 'navier-stokes'\nimport { ${key} } from 'navier-stokes/presets'\n\nfluid(${more ? `{ ...${key}, ${more} }` : key})(canvas)`;
const effect = (from: string, code: string) => `import { ${from} } from 'navier-stokes${from === 'fluid' ? '' : `/${from}`}'\n\n${code}`;
const tell = (id: string, name: string, text: string, code: string, stage?: HTMLElement) => { abouts[id] = { name, text, code, stage }; };
const about = $('#about');
let open: { label: HTMLElement; about: About } | undefined;
function show(label: HTMLElement, a: About) {
	about.querySelector('strong')!.textContent = a.name; about.querySelector('p')!.textContent = a.text; about.querySelector('pre')!.textContent = a.code;
	$('#full').hidden = !a.stage; $('#take').textContent = 'Copy code';
	(about.showPopover as (o: { source: HTMLElement }) => void).call(about, { source: label }); // Tab goes on into it from the label
	const r = label.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = about, below = r.bottom + 8 + h < innerHeight;
	Object.assign(about.style, { left: `${Math.max(14, Math.min(innerWidth - w - 14, r.x + r.width / 2 - w / 2))}px`, top: `${below ? r.bottom + 8 : Math.max(8, r.y - h - 8)}px` });
	label.setAttribute('aria-expanded', 'true');
	open = { label, about: a };
}
about.addEventListener('toggle', (e) => { if ((e as ToggleEvent).newState === 'closed') open?.label.setAttribute('aria-expanded', 'false'); });
/** The label whose note was open when the press began: pressing it closes the note, and the click must not open it again. */
let pressed: Element | undefined;
const labelOf = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-about]');
addEventListener('pointerdown', () => { pressed = about.matches(':popover-open') ? open?.label : undefined; }, true);
document.addEventListener('click', (e) => { const label = labelOf(e); if (label && label !== pressed) show(label, abouts[label.dataset.about!]); pressed = undefined; });
// A stroke through the background would mark the text it passes.
addEventListener('mousedown', (e) => { if (!(e.target as Element).closest('a, button, input, label, form, h1, h2, h3, p, pre, code, b, [tabindex]')) { e.preventDefault(); (document.activeElement as HTMLElement).blur(); } });
addEventListener('scroll', () => about.hidePopover(), { passive: true });
$('#take').onclick = async () => { await navigator.clipboard.writeText(open!.about.code); $('#take').textContent = 'Copied'; };
$('#full').onclick = () => { about.hidePopover(); void open!.about.stage!.requestFullscreen(); };

function card(grid: string, id: string, name: string, text: string, code: string, className = '') {
	const figure = document.createElement('figure'), canvas = document.createElement('canvas'), label = document.createElement('button');
	canvas.className = `stage ${className}`; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', name);
	label.className = 'label'; label.dataset.about = id; label.textContent = name;
	figure.append(canvas, label);
	$(`${grid} .grid`).append(figure);
	tell(id, name, text, code, canvas);
	return canvas;
}

// ---- the page itself
const backdrop = follow($('#back'), () => ({
	resolution: 64, detail: 384, light: apple ? 0 : undefined, background: paper(), fade: 0.84, drag: 0.45, bloom: apple ? null : { strength: 0.2 },
	pointer: { on: 'drag', exclude: '.stage, .valve, .rows, nav, a, button, form', dye: neon(0.42), radius: 0.018, force: 0.6 },
	obstacles: [...all('.nav, .stage:not(.free)')].map((element) => ({ type: 'element', element }) as const)
}));
void backdrop.ready.then((ok) => {
	if (ok) return;
	const why = !isSecureContext ? 'browsers allow WebGPU only on secure pages, and this one is open over plain http' : !navigator.gpu ? 'this browser has no WebGPU' : 'this browser found no GPU it can use';
	$('#missing').textContent = `Static preview — ${why}.`; $('#missing').hidden = false;
	console.info('navier-stokes demo:', why, '|', location.origin, '|', navigator.userAgent);
});

// ---- navigation
const glassy = (element: HTMLElement, o: Parameters<typeof metaball>[0]) => { const m = metaball({ maxDpr: density(), ...o }); exhibit(element, m, element.classList.contains('nav')); themed.push(() => m.set({})); };
for (const part of all('.nav')) glassy(part, { look: 'glass', breaks: false, strength: 0.4, bleed: 34, accent: '#697587' });
follow($('#wordmark'), () => ({
	...looks.title, seed: 909, sharpness: apple ? 0.5 : 0, resolution: android ? 24 : 48, maxDpr: android ? 1.5 : undefined, detail: android ? 56 : 192, swirl: 8, drag: 0.14, fade: 0.28, bloom: null,
	background: null, ink: !isDark(), light: 0,
	bursts: { every: 1.1, count: 3, radius: 0.08, dyes: ['#ff9470', '#62b6ff', '#b995ff', '#6fe7c2', '#ffd37a'] },
	splats: ['#326cf5', '#09c6d0', '#7d44ee', '#ff536d', '#ff9f15', '#4875ec', '#26c99c'].map((dye, i) =>
		({ at: [(i + 0.5) / 7, 0.52], velocity: [0.6, i % 2 ? 0.6 : -0.6], dye, radius: 0.14 }))
}));
const links = all<HTMLAnchorElement>('.links a');
// A thin line through the viewport picks one chapter, even in a tall window.
// Percent margins on an IntersectionObserver resolve against the width.
let sight: IntersectionObserver;
function chapters() {
	sight?.disconnect();
	const inset = Math.max(0, Math.floor(innerHeight / 2) - 1);
	sight = new IntersectionObserver((entries) => {
		for (const { target, isIntersecting } of entries) {
			const link = links.find((a) => a.hash === '#' + target.id)!;
			if (!isIntersecting) { link.removeAttribute('aria-current'); continue; }
			for (const a of links) a.removeAttribute('aria-current');
			link.setAttribute('aria-current', 'location');
		}
	}, { rootMargin: `-${inset}px 0px` });
	for (const a of links) sight.observe($(a.hash));
}
chapters();
addEventListener('resize', chapters);

// ---- Tesla valve
const { d, viewBox } = looks.teslaValve.shape as { d: string; viewBox: number[] };
$('.valve svg').setAttribute('viewBox', viewBox.join(' '));
$('.valve path').setAttribute('d', d);
exhibit($('#valve'), (canvas) => {
	const valve = fluid({
		...looks.teslaValve, maxDpr: density(1.5),
		// Keep the silhouette at canvas resolution. Use separate budgets for
		// pressure and dye in the long, shallow mobile channel.
		resolution: android ? 64 : phone.matches ? 96 : looks.teslaValve.resolution,
		detail: android ? 84 : looks.teslaValve.detail,
		bloom: apple || phone.matches ? null : looks.teslaValve.bloom
	});
	const finish = traceInlet(canvas, d), detach = valve(canvas);
	// On WebKit the glass compiler pauses GPU submissions again after
	// the first draw. Keep the interactive overlay through that pause.
	void valve.ready.then((ok) => {
		if (ok && apple) void backdrop.ready.then(finish);
		else finish();
	});
	return () => { finish(); detach(); };
});
tell('teslaValve', 'Tesla valve', 'The inlet pulses. Temperature controls emission, so the dye keeps its colour as the glow fades.', preset('teslaValve'), $('#valve'));
glassy($('#start'), { look: 'glass', material: 'jelly', breaks: false });
// Share the glass pipeline while WebKit's GPU process is compiling. A
// second, embedded solver here would pause the visible valve for seconds.
glassy($('#explore'), apple || android ? { look: 'glass', material: 'jelly', dark: true, opacity: .96, breaks: false } : { material: 'jelly', gravity: 900, dark: true, inside: fluid({ resolution: 48, detail: 96, bursts: { every: 0.5, radius: 0.2, dyes: ['#1f8fff', '#36d6e7', '#7a5cff'] }, light: 0 }) });
$('#copy').onclick = async () => {
	await navigator.clipboard.writeText('npm install navier-stokes');
	const path = $('#copy svg'), was = path.innerHTML;
	path.innerHTML = '<path d="M3 8.5l3.2 3.2L13 5"/>'; setTimeout(() => { path.innerHTML = was; }, 1500);
};
tell('start', 'Get started', 'Every effect is a function you attach to a canvas or to any other element.', `import { fluid } from 'navier-stokes'
import { flame } from 'navier-stokes/presets'

const canvas = document.createElement('canvas')
document.body.append(canvas)
fluid(flame)(canvas)`);
$('#start').onclick = (e) => { e.stopPropagation(); show($('#start'), abouts.start); };

// ---- vessels, looks, scenes, shapes
follow(card('#vessels', 'ring', 'Ring', 'Six jets strike the same orbit once a second. Each points along the tangent, keeping the flow turning counterclockwise.', preset('ring', 'background: null'), 'free'), () => bare(looks.ring));
follow(card('#vessels', 'frozenSwirl', 'Frozen swirl', 'High drag slows the flow while the dye persists.', preset('frozenSwirl', 'background: null'), 'free'), () => bare(looks.frozenSwirl));
follow(card('#vessels', 'circle', 'Circle', '', preset('circle', 'background: null'), 'free'), () => bare(looks.circle));

const shown: [keyof typeof looks, string, string?][] = [
	['afterglow', 'Afterglow', 'An exponential fall in exposure reveals the folded pigment. Bloom collects light above unit brightness.'], ['fuzzy', 'Fuzzy', 'Thinner folds emerge first as the opening exposure falls.'], ['plasma', 'Plasma'],
	['aurora', 'Aurora'], ['lavaLamp', 'Lava lamp'], ['inkInWater', 'Ink in water'],
	['marbling', 'Marbling'], ['paper', 'Ink on paper', 'The solver mixes pigments by absorbance.']
];
/** These glow, so they need no ground of their own. */
const floating = ['plasma', 'aurora', 'inkInWater'];
for (const [key, name, text = ''] of shown) {
	const c = card('#looks', key, name, text, preset(key));
	if (looks[key].fill?.develop) follow(c, () => ({ ...looks[key], background: paper() }));
	else if (floating.includes(key)) follow(c, () => bare(looks[key]));
	else pour(looks[key])(c);
}
// Both fields use the pan's SVG coordinates. Air has 20 extra units below
// the pan, and its pressure solve uses the drawn sidewalls and base.
pour(looks.thermal)($('#thermal'));
const pan = $('#stove .pan').getAttribute('d')!;
const burner = { ...looks.flame, background: null, resolution: 88, detail: 192, particles: null,
	obstacles: { type: 'path', d: pan, viewBox: [0, 0, 320, 200], fit: 'fill' },
	open: ['top', 'bottom'],
	sources: [.21, .355, .5, .645, .79].map((x, i) => ({
		...looks.flame.sources![0], from: [x - .024, .98], at: [x + .024, .98], pulse: .7 + .23 * i, radius: .029
	}))
} satisfies FluidOptions;
pour(burner)($('#flame'));
tell('thermal', 'Thermal convection', 'Hot gas splits at the pan and curls up the sides. Inside, a separate heat source drives the circulation as warmer liquid rises and cools.', `import { fluid } from 'navier-stokes'
import { thermal, flame } from 'navier-stokes/presets'

fluid(thermal)(panCanvas)
const sources = [.21, .355, .5, .645, .79].map((x, i) => ({
  ...flame.sources[0], from: [x - .024, .98],
  at: [x + .024, .98], pulse: .7 + .23 * i, radius: .029
}))
fluid({
  ...flame, sources, background: null, particles: null,
  open: ['top', 'bottom'],
  obstacles: { type: 'path', d: '${pan}',
    viewBox: [0, 0, 320, 200], fit: 'fill' }
})(burnerCanvas)`, $('#stove'));
pour(looks.venturi)(card('#scenes', 'venturi', 'Venturi', 'Colour encodes flow speed.', preset('venturi')));
pour(looks.karman)(card('#scenes', 'karman', 'Kármán vortices', 'Eddies peel off a cylinder in the wind.', preset('karman')));
follow(card('#shapes', 'frame', 'Frame', '', preset('frame', 'background: null'), 'free'), () => bare(looks.frame));
follow(card('#shapes', 'glyph', 'Letter', 'Fluid inside any letter, word or SVG path.', preset('glyph', 'background: null'), 'free'), () => bare(looks.glyph));
const around = document.createElement('div');
around.className = 'stage'; around.id = 'around'; around.innerHTML = '<b>Obstacle</b>';
card('#shapes', 'around', 'Around an element', 'The solver reads the obstacle’s position and shape from the DOM.', effect('fluid', "fluid({\n  obstacles: { type: 'element', element: 'b' },\n  open: ['left', 'right'], wind: [0.6, 0],\n  sources: [{ at: [0.02, 0.5], dye: '#f2b705', radius: 0.02 }]\n})(section)")).replaceWith(around);
abouts.around.stage = undefined;
follow(around, () => ({
	obstacles: { type: 'element', element: '#around b', pad: 2 }, open: ['left', 'right'], wind: [0.6, 0], swirl: 1, fade: 0.2, ink: !isDark(), background: isDark() ? '#14171f' : '#fff',
	sources: [0.12, 0.27, 0.42, 0.58, 0.73, 0.88].map((y, i) => ({ at: [0.02, y] as const, dye: ['#ff5a36', '#f2b705', '#12a87b', '#4d7cff', '#c86bfa', '#e8467c'][i], rate: 40, radius: 0.02 }))
}));

// ---- buttons
// Shared optics, with the scattering and pigment chosen for each material.
const cast = (colors: string[], frost: number, seed: number): FluidOptions => ({
	...looks.obsidian, seed, background: colors[0], fill: { colors, scale: .6, heal: 2.25 },
	glass: { frost, reflectivity: .63 }
});
const fills = [
	cast(['#c6dce4', '#f4f9fd', '#b2d5e1', '#e0ecf0', '#adbbd1'], .022, 11),
	cast(['#271416', '#9c3117', '#3e150e', '#1b1012', '#dc5616'], .028, 9),
	cast(['#b1e1e4', '#e6e9fa', '#b7ccd7', '#d9c2ea', '#ffecff'], .074, 94),
	looks.obsidian,
	cast(['#1a3454', '#682942', '#403784', '#136966', '#69385c'], .017, 57),
	cast(['#93baef', '#dcedff', '#98d7f4', '#c3cbff'], .018, 28)
];
$('#filled').style.setProperty('--sheet', `url("${resting}")`);
all('#filled button').forEach((b, i) => pour(fills[i])(b));
tell('filled', 'Fluid fills', 'Frost scatters the dye under the glass. Thickness sets the bevel width as a fraction of the shorter side.', `import { fluid } from 'navier-stokes'
import { obsidian } from 'navier-stokes/presets'

fluid({
  ...obsidian,
  glass: { thickness: .094, frost: .026,
    refraction: .64, reflectivity: .55 }
})(button)`);
const balls: Parameters<typeof metaball>[0][] = [
	{ look: 'glass', breaks: false }, { look: 'mercury', gravity: 900 },
	{ material: 'jelly', gravity: 900, dark: true, inside: fluid({ resolution: 48, detail: 96, bursts: { every: 0.5, radius: 0.2 }, light: 0 }) },
	{ look: 'gel', accent: '#2484f5', gravity: 900 }, { look: 'gel', material: 'honey', accent: '#e56822', gravity: 900 }, { look: 'mercury', pointer: 'push' }
];
all('#balls button').forEach((b, i) => glassy(b, balls[i]));
tell('balls', 'metaball', 'The engraved drop repels the pointer. The other surfaces follow it.', effect('metaball', "metaball({ look: 'mercury', pointer: 'push' })(button)"));
const splash = fileSplash($('.vial'));
for (const [row, inks] of [['#filled', [0, 1, 2, 3, 4, 5]], ['#balls', [5, 6, 4, 0, 1, 6]]] as const) {
	all<HTMLButtonElement>(row + ' button').forEach((b, i) => {
		b.onclick = () => {
			const box = b.getBoundingClientRect(), bath = $('.vial').getBoundingClientRect();
			splash(Math.max(0.08, Math.min(0.92, (box.left + box.width / 2 - bath.left) / bath.width)), inks[i]);
		};
	});
}
tell('impact', 'File splash', 'The name determines the colour and the file size sets the impulse. The file itself is never read.', effect('fluid', `const pool = fluid({ background: null, pointer: false })
pool(canvas)
zone.ondragover = e => e.preventDefault()
zone.ondrop = e => {
  e.preventDefault()
  if (!e.dataTransfer.files.length) return
  const r = canvas.getBoundingClientRect()
  const x = (e.clientX - r.left) / r.width
  const y = (e.clientY - r.top) / r.height
  pool.splat({ at: [x, y], dye: '#42cfff',
    velocity: [0, -2], radius: 0.12 })
}`));

// ---- draggable glass
const pill = (id: string, o: Parameters<typeof metaball>[0]) => glassy($(id), { bodies: '.lens', drag: true, behind: 'img', material: 'jelly', breaks: false, dark: false, ...o });
const dyes = ['#2f7bff', '#19c3b0', '#b44cff', '#ff8a3c'], loose = "bodies: '.lens', drag: true, behind: 'img'";
pill('#several', { material: 'water' });
// Keep the population bounded. Reuse an older bead without removing the
// button that was just activated or taking focus away from the keyboard.
const beads: HTMLElement[] = [];
let births = 0;
$('#several').addEventListener('click', (e) => {
	const drop = (e.target as Element).closest<HTMLElement>('.dot');
	if (!drop) return;
	const stage = $('#several'), origin = drop.getBoundingClientRect(), turn = ++births * 2.399963;
	const recycled = beads.length >= 5 && beads.splice(beads.findIndex((b) => b !== drop && b !== document.activeElement), 1)[0];
	const more = recycled || (drop.cloneNode(true) as HTMLElement);
	// A reused body keeps its own displacement from its CSS origin.
	const previous = recycled ? more.getBoundingClientRect() : stage.getBoundingClientRect();
	const x = more.offsetLeft + origin.left - previous.left, y = more.offsetTop + origin.top - previous.top;
	if (recycled) more.classList.toggle('small');
	else {
		more.removeAttribute('style');
		more.classList.add('added');
		more.classList.toggle('small', births % 2 === 1);
		stage.append(more);
	}
	more.style.left = (x + 12 * Math.cos(turn)) + 'px';
	more.style.top = (y + 12 * Math.sin(turn)) + 'px';
	beads.push(more);
});
tell('several', 'Pill and drops', 'Each drop has its own mass. The outlines merge while the bodies continue moving independently.', effect('metaball', `metaball({ ${loose} })(figure)`));
pill('#jelly', {});
tell('jelly', 'Jelly', '', effect('metaball', `metaball({\n  ${loose},\n  material: 'jelly', breaks: false\n})(figure)`));
pill('#splash', { material: 'water', breaks: true });
tell('splash', 'Water', '', effect('metaball', `metaball({\n  ${loose},\n  material: 'water', breaks: true\n})(figure)`));
pill('#swirl', { accent: '#5fe6ff', inside: fluid({
	resolution: 64, detail: 160, swirl: 6, fade: .48, drag: .65, light: 0,
	splats: dyes.map((dye, i) => ({
		at: [(i + 1) / 5, i % 2 ? .65 : .35], velocity: [0, i % 2 ? -1.5 : 1.5], dye, radius: .13
	}))
}) });
tell('swirl', 'Fluid inside', 'Motion across the surface adds dye. Acceleration of the body drives the liquid by inertia.', `import { fluid } from 'navier-stokes'
import { metaball } from 'navier-stokes/metaball'

metaball({
  ${loose}, material: 'jelly',
  accent: '#5fe6ff', breaks: false,
  inside: fluid({
    resolution: 64, detail: 160, swirl: 6, fade: .48, drag: .65,
    splats: ${JSON.stringify(dyes)}.map((dye, i) => ({
      at: [(i + 1) / 5, i % 2 ? .65 : .35],
      velocity: [0, i % 2 ? -1.5 : 1.5], dye, radius: .13
    }))
  })
})(figure)`);
// Share the painting even on a direct link to a later section.
const art = new Image();
function painting(section: string, ready?: () => void) {
	prepare($(section), () => {
		for (const img of all<HTMLImageElement>(section + ' [data-painting]')) img.src = garden;
		if (!ready) return;
		if (!art.src) art.src = garden;
		void art.decode().then(ready, () => {}); // leave the HTML fallback on a failed download
	});
}
painting('#glass', () => {
	$('#afloat').style.setProperty('--painting', `url("${art.src}")`);
	pour({ ...looks.wake, pointer: false, background: art })($('#afloat canvas'));
	pill('#afloat', { behind: 'canvas', material: 'water', breaks: true, strength: .56 });
});
tell('afloat', 'Afloat', 'The moving tip and detached drops each contribute velocity to the fluid beneath the lens.', `import { fluid } from 'navier-stokes'\nimport { metaball } from 'navier-stokes/metaball'\nimport { wake } from 'navier-stokes/presets'\n\nfluid({ ...wake, pointer: false, background: image })(canvas)\nmetaball({ bodies: '.lens', drag: true, behind: 'canvas',\n  strength: .56, breaks: true })(figure)`);
glass({ rim: 24 })($('#html .lens'));
jelly()($('#html .lens'));
tell('html', 'Over live HTML', 'The lens refracts live HTML. Browsers without backdrop filtering show frosted glass.', `import { glass } from 'navier-stokes/glass'\nimport { jelly } from 'navier-stokes/jelly'\n\nglass({ rim: 24 })(panel)\njelly()(panel)`);

// ---- sticky and reveal
pour({ ...looks.sign, background: null })($('#sticky'));
const range = [.28, .62] as const;
const revealCode = (cover: string, fringe: string, accent: string) => `import { fluid } from 'navier-stokes'
import { reveal } from 'navier-stokes/presets'

fluid({
  ...reveal,
  veil: { cover: ${cover}, range: [0.28, 0.62],
    fringe: '${fringe}', accent: '${accent}' }
})(card)`;
tell('sticky', 'Sticky letters', '', `import { fluid } from 'navier-stokes'\nimport { sign } from 'navier-stokes/presets'\n\nfluid({ ...sign, background: null })(heading)`);
follow($('#veil'), () => ({ ...looks.reveal, veil: { range, cover: isDark() ? '#192332' : '#e1eaf7', fringe: isDark() ? '#2f496c' : '#aec6f0', accent: isDark() ? '#60a5fa' : '#175cd3' } }));
tell('veil', 'Reveal', 'The mask changes opacity. The image beneath it remains ordinary HTML.', revealCode("'#e1eaf7'", '#aec6f0', '#175cd3'));

const damask = $('#damask');
painting('#reveal');
prepare(damask, () => {
	const tile = $<HTMLImageElement>('#tile');
	tile.loading = 'eager';
	void tile.decode().then(() => {
		damask.style.setProperty('--cloth', `url("${tile.src}")`);
		const box = damask.getBoundingClientRect(), cloth = new OffscreenCanvas(box.width * 2, box.height * 2), c = cloth.getContext('2d')!;
		for (let y = 0; y < cloth.height; y += 330) for (let x = 0; x < cloth.width; x += 330) c.drawImage(tile, x, y, 330, 330);
		pour({ ...looks.reveal, veil: { cover: cloth, range, fringe: '#b78643', accent: '#ffe6a4' } })(damask);
	}, () => {});
});
painting('#distortion', () => {
	// A common opening stroke makes displacement and advection comparable.
	const splats = [{ from: [.18, .62], at: [.8, .38], velocity: [1.8, -.7], radius: .066 }] as const;
	for (const [id, look] of [['warp', looks.ripple], ['wake', looks.wake]] as const)
		pour({ ...look, background: art, splats })($('#' + id));
});
tell('damask', 'Reveal under a cover', 'The two range values set where the fabric starts to fade and where it disappears completely.', revealCode('image', '#b78643', '#ffe6a4'));

// ---- distortion
tell('warp', 'Bends with the flow', 'Each stroke writes a two-channel displacement field. The shader offsets the image by that field × 0.1, mirrors the edges and lets the offset fade at 2.2 per second.', preset('ripple', 'background: image'), $('#warp'));
tell('wake', 'Carried by the flow', 'The solver advects image coordinates with the velocity field, rolling the picture into eddies. Filtered mip levels soften tight folds. Carry sets the return rate to 0.7 per second.', preset('wake', 'background: image'), $('#wake'));
// Smoke builds from continuous wisps along the floor. In browsers without
// HTML-in-canvas the same smoke sits on a transparent, click-through layer.
const form = $<HTMLFormElement>('#live form'), room = $<HTMLCanvasElement>('#live canvas');
const live = canDrawHtml() && !!navigator.gpu;
const greeting = $<HTMLOutputElement>('#live output'), name = $<HTMLInputElement>('#name');
form.onsubmit = (event) => {
	event.preventDefault();
	greeting.value = 'Hello, ' + (name.value.trim() || 'there') + '!';
};
name.oninput = () => { greeting.value = ''; };
const smoke = (): FluidOptions => {
	const ink = !isDark(), dye = ink ? '#878787' : '#7b7b7b';
	return tune({
		seed: 832, ink, background: live ? form : null, refraction: .32,
		resolution: 88, swirl: 4, sharpness: .48, drag: .85, fade: .21,
		heat: { lift: 1.85, cooling: .85 }, turbulence: { strength: .24, size: .16, period: .94 },
		pointer: { dye: null, radius: .054, force: .55 },
		sources: [.09, .3, .74, .93].map((x, i) => ({
			at: [x, .975], velocity: [i % 2 ? -.04 : .04, -.09], pulse: 2 + i * .68,
			radius: i % 2 ? .027 : .044, heat: .45, dye, rate: 7
		}))
	});
};
exhibit(room, (el) => {
	if (live) room.append(form);
	const effect = fluid(smoke()), detach = effect(el);
	void effect.ready.then((ok) => {
		if (!ok && live) {
			room.before(form);
			room.removeAttribute('content');
			form.removeAttribute('drawable');
		}
	});
	themed.push(() => { effect.set(smoke()); effect.reset(); });
	return detach;
}, true);
tell('live', 'Live form under dye', live ? 'The browser draws the live form into a texture. The slope of the smoke layer shifts the sample point. Focus and typing stay with the HTML controls.' : 'This browser composites transparent smoke over a native HTML form. Heat and buoyancy drive the wisps.', effect('fluid', `${live ? 'canvas.append(form)' : "canvas.style.pointerEvents = 'none'"}
fluid({
  background: ${live ? 'form' : 'null'}, ink: true,
  heat: { lift: 1.85, cooling: .85 },
  fade: .21, refraction: .32,
  sources: [{ at: [.2, .975], heat: .45,
    dye: '#878787', rate: 7, radius: .04 }]
})(canvas)`));

// ---- ink and water
const sheet = ink({ dry: 'button', maxDpr: density(1.5) });
exhibit($('#sheet'), sheet, true);
glassy($('#sheet button'), { look: 'glass', material: 'jelly', breaks: false, bleed: 22 });
$('#sheet button').onclick = () => sheet.reset();
tell('sheet', 'Watercolour', 'Pigments mix by absorption. A pause between strokes changes the pigment.', `import { ink } from 'navier-stokes/ink'
import { metaball } from 'navier-stokes/metaball'

const sheet = ink({ dry: 'button' })
sheet(paper)
metaball({ look: 'glass', material: 'jelly', breaks: false })(button)
button.onclick = () => sheet.reset()`);
const light = water({ look: 'light', hover: 'svg', strength: 1, maxDpr: density(1.5) });
const enamel = water({ look: 'enamel', hover: true, maxDpr: density() });
const surface = $('#light');
exhibit(surface, light);
// Keep activation visible during cold compilation and without WebGPU.
function fallbackWave(x: number, y: number) {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	const wave = document.createElement('i');
	wave.className = 'ripple';
	wave.style.left = x + 'px';
	wave.style.top = y + 'px';
	surface.append(wave);
	wave.animate([{ transform: 'scale(0.04)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], 730).onfinish = () => wave.remove();
}
surface.addEventListener('click', (e) => {
	if (surface.dataset.fluid === 'running') return;
	const box = surface.getBoundingClientRect();
	fallbackWave(e.detail ? e.clientX - box.x : box.width / 2, e.detail ? e.clientY - box.y : box.height / 2);
});
const icon = surface.querySelector('svg')!;
icon.addEventListener('pointerenter', (e) => {
	if (e.pointerType === 'touch' || e.buttons || surface.dataset.fluid === 'running') return;
	const box = surface.getBoundingClientRect(), r = icon.getBoundingClientRect();
	fallbackWave(r.x + r.width / 2 - box.x, r.y + r.height / 2 - box.y);
});
exhibit($('#enamel'), enamel);
themed.push(() => enamel.set({}));
tell('light', 'Light through water', 'The bright lines are caustics, where the curved surface concentrates light.', effect('water', "water({ look: 'light', hover: 'svg', strength: 1 })(button)"));
tell('enamel', 'Enamel letters', 'Pressure pushes enamel out of the contact patch into a raised rim. The glaze flows back as the pressure lifts.', effect('water', "water({ look: 'enamel', hover: true })(heading)"));
