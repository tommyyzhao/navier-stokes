import { density, exhibit } from './gallery.ts';
import { fluid, type Splat } from '../dist/index.js';

// Each button is a pipette. Two inks per impact leave the vortices easy to see.
const inks = [
	['#16d3ff', '#3067ff'], ['#ff6831', '#ffb615'], ['#34eab4', '#20aad5'],
	['#1bb8a5', '#ab5aed'], ['#ff4888', '#8347ff'], ['#48a6ff', '#7254ff'], ['#deedff', '#69b4eb']
];

export function fileSplash(zone: HTMLElement) {
	const canvas = zone.querySelector('canvas')!, input = zone.querySelector('input')!, vessel = zone.querySelector('label')!;
	const title = zone.querySelector('strong')!, status = zone.querySelector('output')!;
	const still = matchMedia('(prefers-reduced-motion: reduce)');
	const pool = fluid({
		maxDpr: density(1.5), seed: 47, resolution: 96, detail: 256, pointer: false, background: '#04122e',
		fill: { colors: ['#061636', '#07113a', '#093274', '#235fc4', '#1288a7', '#52bbbb'], scale: 0.68, stir: 1, heal: 0.85 },
		drag: 1.3, swirl: 7, fade: 1.25, sharpness: 0.8, light: 0.3, specular: 0.55
	});
	// While the GPU warms up, keep a static mark and only the latest impact.
	// An old file must never splash over a newer selection or after a remount.
	let pending: Parameters<typeof inject> | undefined;
	const mounted = new MutationObserver(() => {
		const impact = pending;
		pending = undefined;
		if (impact && canvas.dataset.fluid === 'running' && !still.matches) {
			vessel.style.removeProperty('--impact');
			inject(...impact);
		}
	});
	exhibit(canvas, (element) => {
		mounted.observe(element, { attributes: true, attributeFilter: ['data-fluid'] });
		const stop = pool(element);
		return () => { mounted.disconnect(); pending = undefined; stop(); };
	});
	let wobble: Animation | undefined, name = '', last = -Infinity;
	function hit(x: number, y: number, ink: number, force: number, seed = ink) {
		const live = !still.matches && canvas.dataset.fluid === 'running';
		// An immediate, static mark is also feedback while shaders are pending.
		if (live) vessel.style.removeProperty('--impact');
		else vessel.style.setProperty('--impact', `radial-gradient(circle at ${100*x}% ${100*y}%, ${inks[ink][0]}, ${inks[ink][1]}88 12%, transparent 30%)`);
		pending = undefined;
		if (still.matches) return;
		if (live) inject(x, y, ink, force, seed);
		else if (!canvas.dataset.fluid) pending = [x, y, ink, force, seed];
		recoil(x, force);
	}
	function inject(x: number, y: number, ink: number, force: number, seed: number) {
		const aspect = canvas.clientWidth / canvas.clientHeight, strokes: Splat[] = [];
		// A uniform radial impulse would be projected away as pressure. Alternating
		// tangential jets leave pairs of counter-rotating eddies after projection.
		for (let i = 0; i < 12; i++) {
			// Break the symmetry reproducibly. Each file has its own crown.
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
			const angle = Math.PI * i / 6 + ink + (seed / 2 ** 32 - 0.5) * 0.35, sign = i % 2 ? 1 : -1;
			const a = Math.cos(angle), b = Math.sin(angle), r = (0.14 + (seed & 255) / 2400) * force;
			const u = x + a * r / aspect, v = y + b * r;
			if (u < 0 || u > 1 || v < 0 || v > 1) continue;
			strokes.push({
				at: [u, v], velocity: [(a * 3 - b * sign * 2) * force, (b * 3 + a * sign * 2) * force],
				dye: inks[ink][i % 2], radius: 0.082 / Math.sqrt(aspect)
			});
		}
		pool.splat(...strokes);
	}
	function recoil(x: number, force: number) {
		wobble?.cancel();
		const tilt = (x - 0.5) * force * 3;
		wobble = vessel.animate([0, 1, -0.64, 0.38, -0.19, 0.08, 0].map((k) => {
			const squeeze = 1 + k * 0.045 * force;
			return { transform: `translateY(${k * force * 9}px) rotate(${k * tilt}deg) scale(${squeeze}, ${1 / squeeze})`, easing: 'ease-in-out' };
		}), 720);
	}
	still.addEventListener('change', () => { pending = undefined; wobble?.cancel(); });
	const label = (over = false) => {
		zone.toggleAttribute('data-over', over);
		title.textContent = over ? 'Release to drop' : name || 'Drop a file';
	};
	const accept = (file: File, x: number, y: number) => {
		name = file.name;
		label();
		status.value = `Added ${name} to the dye pool.`;
		let hash = 0;
		for (const c of name) hash = (Math.imul(31, hash) + c.charCodeAt(0)) >>> 0;
		hit(x, y, hash % inks.length, Math.min(1.65, 0.9 + Math.log2(1 + file.size / 1024) * 0.06), hash);
	};
	input.onchange = () => {
		const file = input.files?.[0];
		if (file) accept(file, 0.5, 0.48);
		input.value = ''; // selecting the same file again is another impact
	};
	const position = (e: DragEvent) => {
		const r = zone.getBoundingClientRect(), limit = (v: number) => Math.max(0, Math.min(1, v));
		return [limit((e.clientX - r.left) / r.width), limit((e.clientY - r.top) / r.height)] as const;
	};
	zone.ondragover = (e) => {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
		if (!zone.hasAttribute('data-over')) label(true);
		if (still.matches || canvas.dataset.fluid !== 'running' || e.timeStamp - last < 75) return;
		last = e.timeStamp;
		pool.splat({ at: position(e), velocity: [0, -0.9], dye: '#1984a3', radius: 0.04 });
	};
	zone.ondragleave = (e) => { if (!zone.contains(e.relatedTarget as Node | null)) label(); };
	zone.ondrop = (e) => {
		e.preventDefault();
		label();
		const file = e.dataTransfer?.files[0];
		if (file) accept(file, ...position(e));
	};
	return (x: number, ink: number) => {
		status.value = 'Dye added to the pool.';
		hit(x, 0.32, ink, 1);
	};
}
