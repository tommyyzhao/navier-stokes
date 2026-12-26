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

// ---- light and dark
const isDark = () => root.dataset.theme === 'dark';
/** What has to change with the theme. */
const themed: (() => void)[] = [];
const paper = () => (isDark() ? '#0c0e12' : '#f7f8fa');
/** Runs a fluid whose options depend on the theme. Dye means light on a dark page and pigment on a light one, so it starts over. */
function follow(element: HTMLElement, options: () => FluidOptions): Fluid {
	const f = fluid(options());
	f(element);
	themed.push(() => { f.set(options()); f.reset(); });
	return f;
}
/** Six glowing hues. */
const neon = (k: number) => [[k, 0, 0], [k, k, 0], [0, k, 0], [0, k, k], [0, 0, k], [k, 0, k]] as [number, number, number][];
/** A look without its dark ground, glowing on the page itself. */
const bare = (o: FluidOptions): FluidOptions => ({ ...o, background: null, bloom: o.bloom && { ...o.bloom, strength: isDark() ? o.bloom.strength : 0.3 } });
const paint = (dark: boolean) => { root.dataset.theme = dark ? 'dark' : 'light'; $('#theme').setAttribute('aria-pressed', String(dark)); };
paint(isDark());
$('#theme').onclick = () => { paint(!isDark()); localStorage.setItem('theme', isDark() ? 'dark' : 'light'); for (const f of themed) f(); };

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
const missing = follow($('#back'), () => ({
	resolution: 64, detail: 384, background: paper(), fade: 0.84, drag: 0.45, bloom: { strength: 0.2 },
	bursts: { every: 2.7, from: [0.02, 0.52], at: [0.98, 0.52], radius: 0.027, velocity: [0, 0], dyes: neon(1.5) }, pointer: { on: 'drag', dye: neon(0.42), radius: 0.018, force: 0.6 },
	obstacles: [...all('.nav, .stage:not(.free)')].map((element) => ({ type: 'element', element }) as const)
}));
void missing.ready.then((ok) => {
	if (ok) return;
	const why = !isSecureContext ? 'browsers allow WebGPU only on secure pages, and this one is open over plain http' : !navigator.gpu ? 'this browser has no WebGPU' : 'this browser found no GPU it can use';
	$('#missing').textContent = `These are still pictures: ${why}.`; $('#missing').hidden = false;
	console.info('navier-stokes demo:', why, '|', location.origin, '|', navigator.userAgent);
});

// ---- navigation
const glassy = (element: HTMLElement, o: Parameters<typeof metaball>[0]) => { const m = metaball(o); m(element); themed.push(() => m.set({})); };
glassy($('.nav'), { look: 'glass', breaks: false, strength: 0.4, bleed: 34 });
follow($('#wordmark'), () => ({ ...looks.title, swirl: 8, background: isDark() ? '#dfe5ee' : '#23262e', ink: isDark(), bloom: null, fade: isDark() ? 0.5 : 0.12, bursts: { every: 0.3, count: 3, radius: 0.09, dyes: isDark() ? ['#ff9d85', '#86d3ff', '#c3a5ff', '#8fecc0', '#ffd37a'] : undefined } }));
const sections = all('[data-chapter]'), rail = $('#rail'), chapters = $('#chapters');
for (const s of sections) for (const into of [rail, chapters]) { const a = document.createElement('a'), span = document.createElement('span'); a.href = `#${s.id}`; span.textContent = s.dataset.chapter!; a.append(span); into.append(a); }
chapters.onclick = () => chapters.hidePopover();
const sight = new IntersectionObserver((entries) => { for (const e of entries) rail.children[sections.indexOf(e.target as HTMLElement)].toggleAttribute('aria-current', e.isIntersecting); }, { rootMargin: '-50% 0px -50% 0px' });
sections.forEach((s) => sight.observe(s));

// ---- Tesla valve
const { d, viewBox } = looks.teslaValve.shape as { d: string; viewBox: number[] };
$('.valve svg').setAttribute('viewBox', viewBox.join(' '));
$('.valve path').setAttribute('d', d);
fluid(looks.teslaValve)($('#valve'));
tell('teslaValve', 'Tesla valve', 'A pulsed jet through a valve with no moving parts. The side loops send flow back on itself.', preset('teslaValve'), $('#valve'));
glassy($('#start'), { look: 'glass', material: 'jelly', breaks: false });
metaball({ material: 'jelly', gravity: 900, dark: true, inside: fluid({ resolution: 48, detail: 96, bursts: { every: 0.5, radius: 0.2, dyes: ['#1f8fff', '#36d6e7', '#7a5cff'] }, light: 0 }) })($('#explore'));
$('#copy').onclick = async () => {
	await navigator.clipboard.writeText('npm install navier-stokes');
	const path = $('#copy svg'), was = path.innerHTML;
	path.innerHTML = '<path d="M3 8.5l3.2 3.2L13 5"/>'; setTimeout(() => { path.innerHTML = was; }, 1500);
};
tell('start', 'Get started', 'Every effect is a function you attach to a canvas or to any other element.', `import { fluid } from 'navier-stokes'
import { flame } from 'navier-stokes/presets'

<canvas ref={fluid(flame)} />            // React
<canvas {@attach fluid(flame)}></canvas> // Svelte
<canvas :ref="fluid(flame)" />           // Vue
fluid(flame)(canvas)                     // JavaScript`);
$('#start').onclick = (e) => { e.stopPropagation(); show($('#start'), abouts.start); };

// ---- vessels, looks, scenes, shapes
const marble: FluidOptions = { ...looks.marbling, shape: { type: 'circle', r: 0.49 }, glass: 0.7 };
follow(card('#vessels', 'ring', 'Ring', 'Circulates between two circles.', preset('ring', 'background: null'), 'free'), () => bare(looks.ring));
follow(card('#vessels', 'frozenSwirl', 'Frozen swirl', 'One icy whirlpool that spins out and stays.', preset('frozenSwirl', 'background: null'), 'free'), () => bare(looks.frozenSwirl));
follow(card('#vessels', 'circle', 'Circle', 'Jets of every colour meet inside a round wall.', preset('circle', 'background: null'), 'free'), () => bare(looks.circle));
fluid({ ...marble, background: null })(card('#vessels', 'marble', 'Glass marble', 'Marbled inks behind thick glass. Stir it.', preset('marbling', "shape: { type: 'circle', r: 0.49 }, glass: 0.7, background: null"), 'free'));

const shown: [keyof typeof looks, string, string][] = [
	['afterglow', 'Afterglow', 'Settled clouds that glow. Stir them; they never fade.'], ['fuzzy', 'Fuzzy', 'Pastel clouds with ruffled edges.'], ['plasma', 'Plasma', 'Jets of every colour churning in the middle.'],
	['aurora', 'Aurora', 'Green and magenta ribbons, like northern lights.'], ['lavaLamp', 'Lava lamp', 'Warm blobs rising through heavy liquid.'], ['inkInWater', 'Ink in water', 'Drops sinking through dark water.'],
	['marbling', 'Marbling', 'Flat inks with sharp borders, like marbled paper.'], ['thermal', 'Thermal', 'Glowing metal that cools to violet where it is thin.'], ['paper', 'Ink on paper', 'Inks that mix like paint: yellow over blue is green.']
];
/** These glow, so they need no ground of their own. */
const floating = ['plasma', 'aurora', 'inkInWater'];
for (const [key, name, text] of shown) { const c = card('#looks', key, name, text, preset(key)); if (floating.includes(key)) follow(c, () => bare(looks[key])); else fluid(looks[key])(c); }
fluid(looks.flame)(card('#scenes', 'flame', 'Flame', 'Fire that burns at the bottom and follows the pointer.', preset('flame')));
fluid(looks.venturi)(card('#scenes', 'venturi', 'Venturi', 'Air speeds up through a pinched pipe. Colour is speed.', preset('venturi')));
fluid(looks.karman)(card('#scenes', 'karman', 'Kármán vortices', 'Eddies peel off a cylinder in the wind.', preset('karman')));
follow(card('#shapes', 'frame', 'Frame', 'A border of fluid around room for content.', preset('frame', 'background: null'), 'free'), () => bare(looks.frame));
follow(card('#shapes', 'glyph', 'Letter', 'Fluid inside any letter, word or SVG path.', preset('glyph', 'background: null'), 'free'), () => bare(looks.glyph));
const around = document.createElement('div');
around.className = 'stage'; around.id = 'around'; around.innerHTML = '<b>Just a page element</b>';
card('#shapes', 'around', 'Around an element', 'The flow finds its way around a real element, wherever the page puts it.', effect('fluid', "fluid({\n  obstacles: { type: 'element', element: 'b' },\n  open: ['left', 'right'], wind: [0.6, 0],\n  sources: [{ at: [0.02, 0.5], dye: '#f2b705', radius: 0.02 }]\n})(section)")).replaceWith(around);
abouts.around.stage = undefined;
follow(around, () => ({
	obstacles: { type: 'element', element: '#around b', pad: 2 }, open: ['left', 'right'], wind: [0.6, 0], swirl: 1, fade: 0.2, ink: !isDark(), background: isDark() ? '#14171f' : '#fff',
	sources: [0.12, 0.27, 0.42, 0.58, 0.73, 0.88].map((y, i) => ({ at: [0.02, y] as const, dye: ['#ff5a36', '#f2b705', '#12a87b', '#4d7cff', '#c86bfa', '#e8467c'][i], rate: 40, radius: 0.02 }))
}));

// ---- buttons
/** Dye over the button's own CSS background, which carries the colours of the theme. */
const small = (every: number, radius: number, fade: number, ...dyes: [number, number, number][]): FluidOptions => ({ resolution: 48, detail: 192, shape: 'box', glass: 0.6, light: 0, background: null, swirl: 8, fade, bursts: { every, radius, dyes }, pointer: { dye: dyes, radius: 0.1 } });
const fills: FluidOptions[] = [
	small(0.5, 0.1, 0.55, [0.06, 0.24, 0.48], [0.03, 0.39, 0.46], [0.28, 0.14, 0.47], [0.4, 0.1, 0.36]),
	small(0.4, 0.1, 0.45, [0.84, 0.28, 0.1], [0.94, 0.5, 0.12], [0.1, 0.42, 0.12], [0.62, 0.1, 0.1]),
	small(0.9, 0.16, 0.8, [0.1, 0.3, 0.24], [0.2, 0.14, 0.34]),
	small(0.9, 0.14, 0.8, [0.02, 0.3, 0.24], [0.26, 0.08, 0.36], [0.3, 0.16, 0.03]),
	small(0.7, 0.14, 0.7, [0.05, 0.28, 0.35], [0.36, 0.1, 0.24], [0.34, 0.24, 0.04]),
	small(0.9, 0.2, 0.8, [0.06, 0.24, 0.48], [0.03, 0.39, 0.46])
];
all('#filled button').forEach((b, i) => fluid(fills[i])(b));
tell('filled', 'fluid', 'Real fluid fills the button behind its text and answers the pointer.', effect('fluid', "fluid({ shape: 'box', glass: 0.6, bursts: { every: 0.5 } })(button)"));
const balls: Parameters<typeof metaball>[0][] = [
	{ look: 'glass', breaks: false }, { look: 'mercury', material: 'mercury', gravity: 900 },
	{ material: 'jelly', gravity: 900, dark: true, inside: fluid({ resolution: 48, detail: 96, bursts: { every: 0.5, radius: 0.2 }, light: 0 }) },
	{ look: 'gel', accent: '#2484f5', gravity: 900 }, { look: 'gel', material: 'honey', accent: '#e56822', gravity: 900 }, { look: 'mercury', pointer: 'push', emboss: false }
];
all('#balls button').forEach((b, i) => glassy(b, balls[i]));
tell('balls', 'metaball', 'Pull a button slowly until its neck fills and a drop breaks off, or swipe across it to splash. The first one stays in one piece.', effect('metaball', "metaball({ look: 'glass' })(button)\nmetaball({ look: 'mercury', material: 'mercury' })(button)\nmetaball({ inside: fluid({ resolution: 48, detail: 96 }) })(button)"));
for (const [s, o] of [['#waters button', {}], ['fieldset', { lens: 'input:checked + span' }], ['.drop', { drop: true }]] as const) { const w = water(o); w($(s)); themed.push(() => w.set({})); }
const file = $<HTMLInputElement>('.drop input');
file.onchange = () => { $('.drop b').textContent = file.files?.[0]?.name ?? 'Drop a file'; };
tell('waters', 'water', 'The element’s own background turns liquid: it ripples when pressed, flows to the chosen option and climbs towards a dragged file.', effect('water', "water()(button)\nwater({ lens: 'input:checked + span' })(fieldset)\nwater({ drop: true })(label)"));

// ---- draggable glass
const pill = (id: string, o: Parameters<typeof metaball>[0]) => metaball({ bodies: '.lens', drag: true, behind: 'img', material: 'jelly', breaks: false, dark: false, ...o })($(id));
const dyes = ['#2f7bff', '#19c3b0', '#b44cff', '#ff8a3c'], loose = "bodies: '.pill', drag: true, behind: 'img'";
pill('#several', { material: 'water' });
/** A plus gives birth to another drop, which the first one pushes away. With eight about, they all go back. */
$('#several').addEventListener('click', (e) => {
	const drop = (e.target as Element).closest<HTMLElement>('.dot'), stage = $('#several'), added = all('#several .added');
	if (!drop) return;
	if (added.length > 4) { for (const d of added) d.remove(); return; }
	const more = drop.cloneNode(true) as HTMLElement, r = drop.getBoundingClientRect(), box = stage.getBoundingClientRect(), turn = Math.random() * 2 * Math.PI;
	more.classList.add('added'); more.classList.remove('small'); more.classList.toggle('small', added.length % 2 === 0);
	more.removeAttribute('style'); Object.assign(more.style, { left: `${r.x - box.x + 12 * Math.cos(turn)}px`, top: `${r.y - box.y + 12 * Math.sin(turn)}px` });
	stage.append(more);
});
tell('several', 'Pill and drops', 'They melt together where they touch and push each other about. A plus adds a drop.', effect('metaball', `metaball({ ${loose} })(figure)`));
pill('#jelly', {});
tell('jelly', 'Jelly', 'Stays in one piece. Stretches, leans and wobbles.', effect('metaball', `metaball({\n  ${loose},\n  material: 'jelly', breaks: false\n})(figure)`));
pill('#splash', { material: 'water', breaks: true });
tell('splash', 'Water', 'Glides further, and a jolt tears drops off that find their way back.', effect('metaball', `metaball({\n  ${loose},\n  material: 'water', breaks: true\n})(figure)`));
pill('#swirl', { inside: fluid({ resolution: 64, detail: 160, swirl: 6, fade: 0.18, drag: 0.3, light: 0, bursts: { every: 0.4, radius: 0.14, dyes }, splats: [0.2, 0.4, 0.6, 0.8].map((x, i) => ({ at: [x, 0.35 + 0.3 * (i % 2)] as const, velocity: [0, i % 2 ? -1.5 : 1.5] as const, dye: dyes[i], radius: 0.13 })) }) });
tell('swirl', 'Fluid inside', 'A live fluid in the glass, left behind when it speeds up and running on when it stops.', effect('metaball', `metaball({\n  ${loose}, material: 'jelly',\n  inside: fluid({ resolution: 64, detail: 160, bursts: { every: 0.4 } })\n})(figure)`));
void $<HTMLImageElement>('#jelly img').decode().then(() => {
	fluid({ ...looks.wake, background: $<HTMLImageElement>('#jelly img') })($('#afloat canvas'));
	pill('#afloat', { behind: 'canvas' });
});
tell('afloat', 'Afloat on the picture', 'The picture is a fluid and the pill a solid body in it: it pushes the water aside and leaves a wake of eddies.', `import { fluid } from 'navier-stokes'\nimport { metaball } from 'navier-stokes/metaball'\nimport { wake } from 'navier-stokes/presets'\n\nfluid({ ...wake, background: image })(canvas)\nmetaball({ bodies: '.pill', drag: true, behind: 'canvas' })(figure)`);
follow($('#html canvas'), () => ({ background: null, ink: !isDark(), bursts: { every: 0.7, radius: 0.05 }, pointer: false }));
glass({ rim: 24 })($('#html .lens'));
jelly()($('#html .lens'));
tell('html', 'Over live HTML', 'CSS glass over any content, and the same motion for any element. Its outline stays whole: no drops and no melting.', `import { glass } from 'navier-stokes/glass'\nimport { jelly } from 'navier-stokes/jelly'\n\nglass({ rim: 24 })(panel)\njelly()(panel)`);

// ---- sticky and reveal
fluid({ ...looks.sign, background: null })($('#sticky'));
/** One stroke that shows there is something to uncover, and heals. */
const hint: FluidOptions['splats'] = [{ from: [0.3, 0.6], at: [0.7, 0.4], dye: [5, 5, 5], radius: 0.045 }];
tell('sticky', 'Sticky letters', 'Dye drifts past and stays on the letters.', `import { fluid } from 'navier-stokes'\nimport { sign } from 'navier-stokes/presets'\n\nfluid({ ...sign, background: null })(heading)`);
follow($('#veil'), () => ({ ...looks.reveal, veil: { cover: isDark() ? '#14171f' : '#ffffff', fringe: isDark() ? '#2f496c' : '#aec6f0', accent: isDark() ? '#60a5fa' : '#175cd3' }, splats: hint }));
tell('veil', 'Reveal', 'The pointer wipes the cover away and it slowly heals. What lies beneath is ordinary page content.', `import { fluid } from 'navier-stokes'\nimport { reveal } from 'navier-stokes/presets'\n\nfluid({ ...reveal, veil: { cover: '#fff', fringe: '#a9c4ef', accent: '#175cd3' } })(card)`);

const art = $<HTMLImageElement>('#art'), tile = $<HTMLImageElement>('#tile');
void Promise.all([art.decode(), tile.decode()]).then(() => {
	const box = $('#damask').getBoundingClientRect(), cloth = new OffscreenCanvas(box.width * 2, box.height * 2), c = cloth.getContext('2d')!;
	for (let y = 0; y < cloth.height; y += 330) for (let x = 0; x < cloth.width; x += 330) c.drawImage(tile, x, y, 330, 330);
	fluid({ ...looks.reveal, veil: { cover: cloth, range: [0, 4] }, splats: hint })($('#damask'));
	fluid({ ...looks.ripple, background: art, splats: [[0.2, 0.3, 2], [0.75, 0.25, 0.5], [0.5, 0.6, 4], [0.85, 0.7, 5.5], [0.15, 0.75, 1], [0.6, 0.9, 3]].map(([x, y, turn]) => ({ at: [x, y] as const, velocity: [2 * Math.cos(turn), 2 * Math.sin(turn)] as const, radius: 0.1 })) })($('#warp'));
	fluid({ ...looks.wake, background: art, splats: [{ at: [0.35, 0.5], velocity: [0, -2.4], radius: 0.07 }, { at: [0.65, 0.5], velocity: [0, 2.4], radius: 0.07 }] })($('#wake'));
});
tell('damask', 'Reveal under a cover', 'The cover can be any picture. It thins where the pointer lingers and grows back.', `import { fluid } from 'navier-stokes'\nimport { reveal } from 'navier-stokes/presets'\n\nfluid({ ...reveal, veil: { cover: image } })(card)`);

// ---- distortion
tell('warp', 'Bends with the flow', 'The picture moves with the fluid, like a reflection in water.', preset('ripple', 'background: image'), $('#warp'));
tell('wake', 'Carried by the flow', 'The flow takes the paint with it and rolls it up. Left alone, the picture finds its way back.', preset('wake', 'background: image'), $('#wake'));
if (canDrawHtml() && navigator.gpu) {
	const form = document.createElement('form');
	form.innerHTML = '<label>Your name <input name="name" autocomplete="off" size="12"></label><button>Say hello</button><output></output>';
	form.onsubmit = (e) => { e.preventDefault(); form.querySelector('output')!.value = `Hello ${new FormData(form).get('name') || 'there'}`; };
	$('#live').append(form);
	fluid({ background: form, swirl: 4, fade: 0.5, light: 0.2, refraction: 1.5, pointer: { dye: ['#0b7fd0', '#f2b705', '#d81e5b'] }, bursts: { every: 1.5, dyes: ['#0b7fd0', '#f2b705', '#d81e5b'], radius: 0.05 } })($('#live'));
	tell('live', 'Live form under dye', 'A real form drawn inside the canvas. It bends under the dye and still takes clicks and typing.', `import { canDrawHtml, fluid } from 'navier-stokes'\n\nif (canDrawHtml()) {\n  canvas.append(form)\n  fluid({ background: form })(canvas)\n}`);
} else {
	const thick = $('#live'); thick.nextElementSibling!.textContent = 'Thick dye';
	void art.decode().then(() => fluid({ background: art, refraction: 2, fade: 0.4, bursts: { every: 0.8, radius: 0.06 } })(thick));
	tell('live', 'Thick dye', 'Dye bends the picture beneath it, like coloured glass.', effect('fluid', 'fluid({ background: image, refraction: 2 })(canvas)'), thick);
}
// ---- ink and water
const sheet = ink({ dry: 'button' });
sheet($('#sheet'));
$('#sheet button').onclick = () => sheet.reset();
tell('sheet', 'Paint with water and pigment', 'Colours mix like paint and edges darken as they dry. The button stays dry.', effect('ink', "ink({ dry: 'button' })(paper)"));
water({ look: 'light', strength: 1 })($('#light'));
tell('light', 'Light through water', 'Ripples gather light over the text and keep it readable.', effect('water', "water({ look: 'light' })(card)"));
water({ look: 'enamel' })($('#enamel'));
tell('enamel', 'Enamel letters', 'Glazed letters that give under a finger.', effect('water', "water({ look: 'enamel' })(heading)"));
