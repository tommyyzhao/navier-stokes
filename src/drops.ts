/** How liquid bodies move: surface-tension ripples, a neck that follows the pointer until it snaps, and drops that fly off and are swallowed again. CSS pixels, y down. No DOM, no GPU. */
import { drift, point, settle, soft, type Soft } from './soft.ts';
import { spring } from './spring.ts';

export type Material = 'water' | 'mercury' | 'jelly' | 'honey';
interface Traits {
	/** Ripple speed, rad/s, and how fast ripples die, more so the finer they are. */
	omega: number; zeta: number; fine: number;
	/** The same for the body swaying as a whole. */
	sway: number; settle: number;
	/** How far the body leans, how wide the neck blends, how large its tip is and how far it reaches before it snaps, in body heights. */
	lean: number; blend: number; tip: number; reach: number;
	/** Ripple left by a snap, strongest ripple, how fast a slow pull fills the neck, most drops a fast swipe sheds. */
	recoil: number; most: number; fill: number; spray: number;
	/** How fast a thrown body slows down, per second. */
	glide: number;
}
// Rayleigh's l=2 mode: omega² = 8 sigma / (rho R³). A CSS pixel has no
// physical length. Calibrate time against the original water button at R=22px,
// use SI material ratios at room temperature, and bound the UI time scale.
// A pill is constrained along its length, so R is its transverse radius.
const WATER = 19, MERCURY = WATER * Math.sqrt((0.476 / 13546) / (0.0728 / 998));
const TRAITS: Record<Material, Traits> = {
	water: { omega: WATER, zeta: 0.18, fine: 1.6, sway: 17, settle: 0.42, lean: 0.84, blend: 0.58, tip: 0.38, reach: 1.65, recoil: 1.08, most: 0.25, fill: 6.2, spray: 7, glide: 6 },
	mercury: { omega: MERCURY, zeta: 0.13, fine: 1.7, sway: 16, settle: 0.41, lean: 0.48, blend: 0.41, tip: 0.33, reach: 1.08, recoil: 1.04, most: 0.18, fill: 6, spray: 4, glide: 5 },
	jelly: { omega: 13.5, zeta: 0.095, fine: 1.35, sway: 12.5, settle: 0.24, lean: 0.92, blend: 0.66, tip: 0.42, reach: 1.9, recoil: 1.42, most: 0.27, fill: 4.6, spray: 0, glide: 8 },
	honey: { omega: 9, zeta: 0.72, fine: 1.65, sway: 8.5, settle: 0.84, lean: 0.96, blend: 0.74, tip: 0.36, reach: 2.1, recoil: 0.7, most: 0.21, fill: 2.8, spray: 1, glide: 14 }
};
/** Pointer speed, px/s, above which a pull is a swipe. */
const SWIPE = 700;

export interface Box { x: number; y: number; w: number; h: number; r: number }
/** A box plus its ripples (cosine and sine parts of the 2nd to 5th harmonic) and sway. `hx`, `hy` is where the page put it; `soft` is how a body that can be dragged moves away from there. */
export interface Body extends Box { hx: number; hy: number; soft: Soft; a: Float64Array; b: Float64Array; va: Float64Array; vb: Float64Array; dx: number; dy: number; vx: number; vy: number; lost: number }
/** `k` is the width of the bridge to its neighbours: 0 a drop on its own, negative a dent. */
export interface Drop { x: number; y: number; r: number; k: number; vx: number; vy: number; size: number; age: number; life: number }
export interface Forces { material: Material; pointer: 'pull' | 'push' | false; strength: number; breaks: boolean; gravity: number; reach: number; /** The room bodies can be dragged about in, or null when they stay put. */ room?: readonly [width: number, height: number] | null; /** How far thrown bodies go, as a multiple. */ momentum?: number }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Honey and jelly are art-directed viscoelastic responses.
function frequency(t: Traits, body: Box) {
	return t === TRAITS.water || t === TRAITS.mercury
		? t.omega * clamp((22 / Math.min(body.w, body.h)) ** 1.5, 0.5, 2)
		: t.omega;
}

/** Distance from a resting body, negative inside, and the direction straight out of it. */
export function outside(b: Box, x: number, y: number): [d: number, nx: number, ny: number] {
	const px = x - b.x, py = y - b.y, r = Math.min(b.r, b.w, b.h), qx = Math.abs(px) - b.w + r, qy = Math.abs(py) - b.h + r, sx = Math.sign(px) || 1, sy = Math.sign(py) || 1;
	if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); return [l - r, (sx * qx) / l, (sy * qy) / l]; }
	return qx > qy ? [qx - r, sx, 0] : [qy - r, 0, sy];
}

export class Drops {
	bodies: Body[] = [];
	free: Drop[] = [];
	readonly tip: Drop = { x: 0, y: 0, r: 0, k: 0, vx: 0, vy: 0, size: 0, age: 0, life: 0 };
	hover = 0;
	/** Where and how fast the pointer moves, or null when it is away. */
	pointer: { x: number; y: number; vx: number; vy: number } | null = null;
	/** Drops that came loose since the last look. */
	broken = 0;
	private held = -1;
	private away = false;
	private volume = 0;
	private seed = 7;
	private before: number[] = [];
	private quiet = 0;

	constructor(public forces: Forces) {}

	/** How fast a thrown body slows down, per second. */
	get glide() { return TRAITS[this.forces.material].glide / Math.max(0.05, this.forces.momentum ?? 1); }

	/** Puts bodies at new places; those that stay keep moving. */
	place(boxes: readonly Box[]) {
		this.bodies = boxes.map((box, i) => Object.assign(this.bodies[i] ?? { a: new Float64Array(4), b: new Float64Array(4), va: new Float64Array(4), vb: new Float64Array(4), dx: 0, dy: 0, vx: 0, vy: 0, lost: 0, soft: soft() }, box, { hx: box.x, hy: box.y }));
		const { room } = this.forces;
		for (const b of this.bodies) { const { c } = b.soft; if (room) { c[0] = clamp(c[0], b.w - b.hx, Math.max(b.w, room[0] - b.w) - b.hx); c[1] = clamp(c[1], b.h - b.hy, Math.max(b.h, room[1] - b.h) - b.hy); } b.x += c[0]; b.y += c[1]; }
	}

	/** The canvas has moved under everything. */
	shift(x: number, y: number) {
		for (const b of this.bodies) { b.x += x; b.y += y; b.hx += x; b.hy += y; }
		for (const p of [this.tip, this.pointer, ...this.free]) if (p) { p.x += x; p.y += y; }
	}

	/** Takes hold of the body at a point. Its number, or -1 when there is none. */
	hold(x: number, y: number): number {
		const near = this.forces.room && this.nearest(x, y);
		if (!near || near.d > 6 || near.body.soft.held) return -1; // one finger each
		const b = near.body, s = clamp((x - b.x) / b.w, -1, 1), t = clamp((y - b.y) / b.h, -1, 1), [px, py] = point(b, s, t);
		b.soft.held = { s: clamp(s + (x - px) / b.w, -1, 1), t: clamp(t + (y - py) / b.h, -1, 1), x, y };
		b.soft.hand = [x, y, 0, 0];
		return near.i;
	}

	/** Drops that a jolt tears off: the liquid keeps going where the body no longer does. */
	private jolt(b: Body, dt: number) {
		const { soft: { v, was, held } } = b, t = TRAITS[this.forces.material], x = was[0] - v[0], y = was[1] - v[1], much = Math.hypot(x, y), R = Math.min(b.w, b.h), k = 1 - Math.exp(-16 * dt);
		if (this.forces.breaks && t.spray && much > 520 && b.lost < 0.1 && R > 14) {
			const nx = x / much, ny = y / much, sx = clamp((nx * R * 4) / b.w, -1, 1), sy = clamp((ny * R * 4) / b.h, -1, 1), count = Math.min(1 + Math.floor((much - 520) / 500), 3);
			for (let i = 0; i < count; i++) {
				const [px, py] = point(b, clamp(sx + (this.random() - 0.5) * 0.7, -1, 1), clamp(sy + (this.random() - 0.5) * 0.7, -1, 1)), size = R * (0.13 + 0.13 * this.random()), go = 0.5 + 0.3 * this.random();
				this.shed(px - nx * size, py - ny * size, v[0] + x * go - ny * much * 0.2 * (this.random() - 0.5), v[1] + y * go + nx * much * 0.2 * (this.random() - 0.5), size, 3.4);
				b.lost = clamp(b.lost + (size * size) / (b.w * b.h), 0, 0.16);
			}
			this.ripple(b, b.x + nx * b.w, b.y + ny * b.h, -0.12 * frequency(t, b));
			was[0] = v[0]; was[1] = v[1];
		} else if (much > 700 && b.soft.calm <= 0) { this.ripple(b, b.x + (x / much) * b.w, b.y + (y / much) * b.h, -0.05 * frequency(t, b) * Number(!held)); b.soft.calm = 0.15; }
		was[0] += (v[0] - was[0]) * k; was[1] += (v[1] - was[1]) * k;
	}

	private random() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }

	/** Hits a body at a point; positive pushes in. */
	ripple(body: Body, x: number, y: number, push: number) {
		const t = Math.atan2(y - body.y, ((x - body.x) * body.h) / body.w);
		[1, 0.62, 0.38, 0.22].forEach((w, i) => { body.va[i] -= push * w * Math.cos((i + 2) * t); body.vb[i] -= push * w * Math.sin((i + 2) * t); });
	}

	/** A press at a point: a dent that rings out. */
	press(x: number, y: number) {
		const near = this.nearest(x, y);
		if (!near || near.d >= 4) return false;
		this.ripple(near.body, x, y, 0.2 * frequency(TRAITS[this.forces.material], near.body));
		return true;
	}

	private nearest(x: number, y: number) {
		let best: { i: number; body: Body; d: number; nx: number; ny: number } | undefined;
		this.bodies.forEach((body, i) => { const [d, nx, ny] = outside(body, x, y); if (!best || d < best.d) best = { i, body, d, nx, ny }; });
		return best;
	}

	private shed(x: number, y: number, vx: number, vy: number, size: number, life: number) {
		if (this.free.length >= 11) return;
		this.free.push({ x, y, vx, vy, r: size, size, k: 0, age: 0, life });
		this.broken++;
	}

	private snap(body: Body, nx: number, ny: number, swipe: number) {
		const t = TRAITS[this.forces.material], { tip, pointer } = this, R = Math.min(body.w, body.h), full = this.volume;
		this.ripple(body, tip.x, tip.y, 0.24 * t.recoil * frequency(t, body) * (0.6 + 0.5 * full));
		body.vx -= nx * R * t.recoil * t.sway * 0.16;
		body.vy -= ny * R * t.recoil * t.sway * 0.16;
		if (swipe > 1) { // too fast to fill the neck: the rim sprays
			const count = Math.min(t.spray, Math.round(1 + swipe * 2.4)), speed = clamp(Math.hypot(pointer!.vx, pointer!.vy) * 0.42, 240, 900), way = Math.atan2(pointer!.vy + ny * speed * 0.6, pointer!.vx + nx * speed * 0.6);
			for (let i = 0; i < count; i++) {
				const turn = way + (this.random() - 0.5) * 0.9, v = speed * (0.6 + 0.6 * this.random());
				this.shed(tip.x, tip.y, v * Math.cos(turn), v * Math.sin(turn), 1.9 + 2.6 * this.random(), 0.7 + 0.5 * this.random());
			}
		} else { // a slow pull leaves a bead, and one more where the thread broke
			const size = Math.max(4.5, R * t.tip * 0.86 * Math.sqrt(full)), vx = nx * R * 1.9 + pointer!.vx * 0.38, vy = ny * R * 1.9 + pointer!.vy * 0.38;
			this.shed(tip.x, tip.y, vx, vy, size, 2.6);
			this.shed(tip.x - nx * size * 1.8, tip.y - ny * size * 1.8, vx * 0.35, vy * 0.35, clamp(size * 0.34, 2, 3.8), 1.2);
			body.lost = clamp(body.lost + (size * size) / (body.w * body.h), 0, 0.16);
		}
		Object.assign(tip, { r: 0, k: 0 });
		this.volume = 0;
	}

	/** Advances by `dt` seconds. False once everything is at rest. */
	step(dt: number): boolean {
		const { forces: f, tip, pointer: p } = this, t = TRAITS[f.material], held = this.bodies.some((b) => b.soft.held), found = p && f.pointer && !held ? this.nearest(p.x, p.y) : undefined, near = found && Math.hypot(found.body.soft.v[0], found.body.soft.v[1]) < 150 ? found : undefined; // nothing reaches out in flight
		let target = { x: tip.x, y: tip.y, r: 0, k: 0 }, lean = { i: -1, x: 0, y: 0 }, hover = 0;
		if (near && p) {
			const { body, d, nx, ny } = near, R = Math.min(body.w, body.h), reach = Math.min(R * t.reach * f.strength, f.reach), long = Math.hypot(p.x - body.x, p.y - body.y) || 1;
			hover = Number(d < reach);
			if (f.pointer === 'push') {
				const close = 1 - smooth(-R * 0.35, R * 1.15, d);
				if (close > 0.01) {
					target = { x: p.x, y: p.y, r: R * 0.6 * smooth(0, 0.14, close) * f.strength, k: -Math.max(0.2, R * 0.42 * close) };
					lean = { i: near.i, x: (-(p.x - body.x) / long) * R * 0.2 * close, y: (-(p.y - body.y) / long) * R * 0.2 * close };
				}
			} else {
				if (this.away && d < reach * 0.42) this.away = false;
				if (d <= reach && !this.away) {
					const stretch = clamp(d / Math.max(reach, 1e-4), 0, 1), speed = Math.hypot(p.vx, p.vy), out = smooth(-R * 0.65, R * 0.15, d), far = f.breaks ? Math.min(Math.max(d, 0), reach * 0.86) : R * 0.72 * (1 - Math.exp(-Math.max(d, 0) / R));
					if (this.held !== near.i) { this.held = near.i; if (tip.r < 0.1) Object.assign(tip, { x: p.x, y: p.y }); }
					this.volume = d > -R * 0.55 ? Math.min(1, this.volume + (dt * t.fill * (0.48 + 0.52 * stretch)) / (1 + (speed / (SWIPE * 0.7)) ** 2.4)) : this.volume * Math.exp(-4 * dt);
					const r = R * t.tip * (f.breaks ? 0.54 + 0.46 * Math.sqrt(this.volume) : 1) * (0.58 + 0.42 * out), waist = f.breaks ? 4.6 * (1 - 0.86 * smooth(0.6, 1, stretch)) : 5.5;
					// The bridge holds as long as it is wider than three times the gap.
					target = { x: d > 0 ? p.x - nx * (d - far) : p.x, y: d > 0 ? p.y - ny * (d - far) : p.y, r, k: Math.max(R * t.blend * out, Math.max(0, far - r + waist) * 3.05) };
					const by = Math.min(R * 0.34, long * t.lean * 0.22 * (1 - 0.35 * stretch)) * f.strength;
					lean = { i: near.i, x: ((p.x - body.x) / long) * by, y: ((p.y - body.y) / long) * by };
					this.ripple(body, p.x, p.y, -0.055 * stretch * frequency(t, body) ** 2 * dt);
				} else if (this.held >= 0) {
					const from = this.bodies[this.held], swipe = Math.hypot(p.vx, p.vy) / SWIPE;
					if (from && f.breaks && (this.volume > 0.3 || (swipe > 1 && t.spray))) { this.snap(from, nx, ny, this.volume > 0.3 && swipe < 1.35 ? 0 : swipe); this.away = true; }
					this.held = -1;
				}
			}
			const slow = Math.exp(-14 * dt);
			p.vx *= slow; p.vy *= slow;
		} else this.held = -1;
		if (this.held < 0) this.volume *= Math.exp(-9 * dt);
		const fast = 1 - Math.exp(-24 * dt);
		// The neck lags the hand. The fluid beneath it feels the velocity of
		// the tip itself, including the last bit of motion after a pull.
		tip.vx = (target.x - tip.x) * fast / dt;
		tip.vy = (target.y - tip.y) * fast / dt;
		for (const key of ['x', 'y', 'r', 'k'] as const) tip[key] += (target[key] - tip[key]) * fast;
		this.hover += (hover - this.hover) * (1 - Math.exp(-12 * dt));

		if (f.room) {
			for (const h of drift(this.bodies, ...f.room, { tone: t.sway, ring: t.settle * 1.25, glide: this.glide }, dt)) this.ripple(this.bodies[h.body], h.x, h.y, Math.min(0.24, h.speed / 5000) * frequency(t, this.bodies[h.body]));
			for (const b of this.bodies) this.jolt(b, dt);
		}

		this.bodies.forEach((body, i) => {
			const R = Math.min(body.w, body.h), base = frequency(t, body), to = lean.i === i ? lean : { x: 0, y: 0 };
			for (let m = 0; m < 4; m++) {
				const n = m + 2, omega = base * Math.sqrt((n * (n - 1) * (n + 2)) / 8), zeta = (t.zeta * base * (n / 2) ** t.fine) / omega, cap = t.most / (1 + 0.28 * m); // Rayleigh's frequencies of a liquid drop
				for (const [x, v] of [[body.a, body.va], [body.b, body.vb]]) {
					[x[m], v[m]] = spring(x[m], v[m], omega, zeta, dt);
					x[m] = clamp(x[m], -cap, cap);
				}
			}
			const [dx, vx] = spring(body.dx - to.x, body.vx, t.sway, t.settle, dt), [dy, vy] = spring(body.dy - to.y, body.vy, t.sway, t.settle, dt);
			Object.assign(body, { dx: clamp(dx + to.x, -R * 0.45, R * 0.45), dy: clamp(dy + to.y, -R * 0.45, R * 0.45), vx, vy, lost: body.lost * Math.exp(-4.8 * dt) });
		});
		this.free = this.free.filter((d) => {
			const drag = (0.5 + 0.0016 * Math.hypot(d.vx, d.vy)) * clamp(7 / d.size, 0.8, 3);
			let ax = -d.vx * drag, ay = -d.vy * drag + f.gravity;
			if (p) { const x = p.x - d.x, y = p.y - d.y, l = Math.hypot(x, y) || 1, pull = 2400 * f.strength * Math.exp(-l / 60) * Math.min(1, l / 20); ax += (x / l) * pull; ay += (y / l) * pull; }
			d.vx += ax * dt; d.vy += ay * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.age += dt;
			d.r = d.size * Math.sqrt(1 - smooth(0.35, 1, d.age / d.life));
			const home = this.nearest(d.x, d.y);
			d.k = d.age > 0.25 && home ? 14 * (1 - smooth(4, 20, home.d - d.r)) : 0;
			if (f.room && home) { // loose drops hang on by a thread, bounce off the walls and find their way back
				const pull = 900 * (1 - Math.exp(-3 * d.age)), wall = d.r;
				d.k = 26 * (1 - smooth(2, 26, home.d - d.r));
				d.vx -= home.nx * pull * dt; d.vy -= home.ny * pull * dt;
				if ((d.x < wall && d.vx < 0) || (d.x > f.room[0] - wall && d.vx > 0)) d.vx *= -0.6;
				if ((d.y < wall && d.vy < 0) || (d.y > f.room[1] - wall && d.vy > 0)) d.vy *= -0.6;
			}
			if (d.age > 0.25 && home && home.d < -d.r * 0.4) { this.ripple(home.body, d.x, d.y, 0.05 * frequency(t, home.body) * (d.r / 6)); return false; }
			return d.age < d.life;
		});
		// At rest is when nothing has changed for a while, not when nothing is bent: a pointer that stays, or a neighbour, may hold a body out of shape for good.
		const now = [tip.r && tip.x, tip.r && tip.y, tip.r, tip.k, this.hover * 9, this.volume * 9, ...this.bodies.flatMap((b) => [b.dx, b.dy, b.lost * b.h, ...b.soft.c, ...[...b.a, ...b.b].map((x) => x * Math.min(b.w, b.h))])];
		this.quiet = now.some((x, i) => Math.abs(x - (this.before[i] ?? 1e9)) > dt) ? 0 : this.quiet + dt;
		this.before = now;
		return this.quiet < 0.25 || this.free.length > 0;
	}

	rest() {
		for (const b of this.bodies) { for (const x of [b.a, b.b, b.va, b.vb]) x.fill(0); Object.assign(b, { dx: 0, dy: 0, vx: 0, vy: 0, lost: 0 }); settle(b.soft); }
		Object.assign(this.tip, { r: 0, k: 0 });
		this.free = []; this.hover = this.volume = 0; this.held = -1;
	}
}
