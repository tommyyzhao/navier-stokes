/** Bodies that can be held, thrown and squeezed. A body moves in six ways at once: as a whole, stretching or leaning along and across, twisting, and bending along and across. CSS pixels, y down. No DOM, no GPU. */

export interface Soft {
	/** How far each way has gone, x and y of six ways; the first is where the whole body is, seen from its resting place. */
	c: Float64Array;
	v: Float64Array;
	/** The point it is held by, -1..1 across the body, and where that point should be. */
	held: { s: number; t: number; x: number; y: number; at?: number; was?: number } | null;
	/** Where that was a frame ago, and how fast it goes. */
	hand: [x: number, y: number, vx: number, vy: number];
	/** Its speed a moment ago, to tell a jolt. */
	was: [number, number];
	calm: number;
	/** How much its speed changed in the last step: what a liquid in it feels. */
	jerk: [number, number];
}
export interface Loose { x: number; y: number; w: number; h: number; r: number; hx: number; hy: number; soft: Soft }
export interface Feel {
	/** Wobble in rad/s and how fast it dies, how fast a thrown body slows down per second. */
	tone: number; ring: number; glide: number;
}
/** A body met an edge or another body: where, and how fast. */
export interface Hit { body: number; x: number; y: number; speed: number }

export const soft = (): Soft => ({ c: new Float64Array(12), v: new Float64Array(12), held: null, hand: [0, 0, 0, 0], was: [0, 0], calm: 0, jerk: [0, 0] });

const ways = (s: number, t: number) => [1, s, t, s * t, s * s - 1 / 3, t * t - 1 / 3];
/** How easily each way gives: one over its mean square across the body. */
const EASE = [1, 3, 3, 9, 11.25, 11.25];
/** How stiff each way is, and how far it goes before it gets much stiffer, in body heights. */
const TONE = [0, 1, 1, 1.5, 1.7, 1.7], ROOM = [1, 0.42, 0.3, 0.26, 0.26, 0.2];
/** How fast a held point closes in on the hand, and how fast the rest of the body stops swinging about it, per second. */
const GRIP = 60, SWING = 50;
/** Brings a slow body to a stop instead of letting it creep: the speed, in px/s, at which this slows it as much as the glide does. */
const CREEP = 20;
/** How much of a blow an edge and another body swallow, per second. */
const WALL = 80, MEET = 90;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Where a point of the body is, and how fast it moves. */
export function point(b: Loose, s: number, t: number): [x: number, y: number, vx: number, vy: number] {
	const k = ways(s, t), { c, v } = b.soft, sum = (a: Float64Array, axis: number) => k.reduce((n, x, i) => n + x * a[2 * i + axis], 0);
	return [b.hx + s * b.w + sum(c, 0), b.hy + t * b.h + sum(c, 1), sum(v, 0), sum(v, 1)];
}

/** Pushes at a point of the body. The rest follows as far as it must. */
export function push(b: Loose, s: number, t: number, x: number, y: number) {
	ways(s, t).forEach((k, i) => { b.soft.v[2 * i] += x * k * EASE[i]; b.soft.v[2 * i + 1] += y * k * EASE[i]; });
}
/** What a spring and a damper at a point give in `dt`, however stiff they are: worked out from where the push itself will lead. */
const firm = (s: number, t: number, stiff: number, damp: number, dt: number) => dt / (1 + ways(s, t).reduce((n, k, i) => n + k * k * EASE[i], 0) * dt * (damp + stiff * dt));

/** Points around the outline that can touch an edge. */
const outline = ({ w, h, r }: Loose) => {
	const a = 1 - r / w, b = 1 - r / h, i = 1 - (0.293 * r) / w, j = 1 - (0.293 * r) / h;
	return [[1, 0], [0, 1], [1, b], [a, 1], [i, j]].flatMap(([s, t]) => [[s, t], [-s, t], [s, -t], [-s, -t]]);
};

/** The shortest way between two bodies: from a to b, the distance, and the point on each. */
function between(a: Loose, b: Loose) {
	const core = (o: Loose, x: number, y: number): [number, number] => [clamp(x, o.x - o.w + o.r, o.x + o.w - o.r), clamp(y, o.y - o.h + o.r, o.y + o.h - o.r)];
	let p = core(a, b.x, b.y), q = core(b, ...p);
	p = core(a, ...q); q = core(b, ...p);
	const x = q[0] - p[0], y = q[1] - p[1], l = Math.hypot(x, y) || 1, on = (o: Loose, [px, py]: [number, number], k: number) => [clamp((px + (k * x * o.r) / l - o.x) / o.w, -1, 1), clamp((py + (k * y * o.r) / l - o.y) / o.h, -1, 1)];
	return { gap: l - a.r - b.r, nx: x / l, ny: y / l, a: on(a, p, 1), b: on(b, q, -1) };
}
const area = (b: Loose) => 4 * b.w * b.h - (4 - Math.PI) * b.r ** 2;

/** Moves all bodies by `dt` seconds between the walls of a `width` x `height` room. */
export function drift(bodies: readonly Loose[], width: number, height: number, feel: Feel, dt: number): Hit[] {
	const hits: Hit[] = [], steps = Math.max(1, Math.ceil(dt * 360)), d = dt / steps, hit = (body: number, x: number, y: number, speed: number) => {
		const b = bodies[body].soft;
		if (speed > 160 && b.calm <= 0) { hits.push({ body, x, y, speed }); b.calm = 0.12; }
	};
	const rims = bodies.map(outline), pressed = bodies.map(() => 1), before = bodies.map(({ soft: { v } }) => [v[0], v[1]]);
	for (const { soft: { held, hand } } of bodies) if (held) {
		// By frame, not by event: a mouse reports unevenly and in bunches.
		const k = 1 - Math.exp(-40 * dt), took = Math.max(dt, Math.min(1, ((held.at ?? 0) - (held.was ?? held.at ?? 0)) / 1000)); held.was = held.at;
		hand[2] += ((held.x - hand[0]) / took - hand[2]) * k; hand[3] += ((held.y - hand[1]) / took - hand[3]) * k;
		hand[0] = held.x; hand[1] = held.y;
	}
	for (let n = 0; n < steps; n++) {
		bodies.forEach((b, i) => {
			const { c, v, held } = b.soft, [, , handX, handY] = b.soft.hand, R = Math.min(b.w, b.h), speed = Math.hypot(v[0], v[1]), thin = (0.24 * speed) / (speed + 1300) / (speed * speed || 1); // drawn out along its way
			const xx = thin * (v[0] ** 2 - v[1] ** 2), xy = thin * 2 * v[0] * v[1], rest = [0, 0, b.w * xx, b.w * xy * 0.5, b.h * xy * 0.5, -b.h * xx];
			for (let k = 2; k < 12; k++) {
				const way = k >> 1, x = c[k] - (rest[k] ?? 0), far = (x / (ROOM[way] * R)) ** 2, more = 1 + far + far * far, tone = feel.tone * TONE[way];
				v[k] = (v[k] - tone * tone * more * x * d) / (1 + 2 * feel.ring * tone * Math.sqrt(more) * d + tone * tone * more * d * d);
			}
			if (held) {
				// Without overshoot, and with half the hand's speed fed forward: that makes it trail the hand and never overtake it.
				const [x, y, vx, vy] = point(b, held.s, held.t), stiff = GRIP * GRIP, damp = 2 * GRIP, k = firm(held.s, held.t, stiff, damp, d), give = R * 0.35, goX = clamp(held.x, (1 + held.s) * b.w - give, width - (1 - held.s) * b.w + give), goY = clamp(held.y, (1 + held.t) * b.h - give, height - (1 - held.t) * b.h + give), still = 1 - Math.exp(-SWING * d);
				push(b, held.s, held.t, k * (stiff * (goX - x) + damp * (handX / 2 - vx)), k * (stiff * (goY - y) + damp * (handY / 2 - vy)));
				v[0] += (handX - v[0]) * still; v[1] += (handY - v[1]) * still;
			} else { const slow = Math.max(0, Math.exp(-feel.glide * d) - (pressed[i] * CREEP * feel.glide * d) / (speed || 1)); v[0] *= slow; v[1] *= slow; }
			pressed[i] = 1;
			for (const [s, t] of rims[i]) {
				const [x, y, vx, vy] = point(b, s, t), px = Math.max(0, -x) - Math.max(0, x - width), py = Math.max(0, -y) - Math.max(0, y - height);
				if (!px && !py) continue;
				pressed[i] = 0; // free to spring back, or it would stay squashed
				const stiff = 6000, damp = WALL, k = firm(s, t, stiff, damp, d), toX = k * (stiff * px - damp * vx), toY = k * (stiff * py - damp * vy);
				push(b, s, t, px * toX > 0 ? toX : 0, py * toY > 0 ? toY : 0); // a wall pushes and never pulls
				hit(i, x, y, Math.max(-Math.sign(px) * vx, -Math.sign(py) * vy));
			}
		});
		bodies.forEach((a, i) => bodies.slice(i + 1).forEach((b, m) => {
			const { gap, nx, ny, a: p, b: q } = between(a, b);
			if (gap > 16) return;
			// They like to touch, and give way when pressed together.
			const [x, y, vx, vy] = point(a, p[0], p[1]), [, , ux, uy] = point(b, q[0], q[1]), near = (ux - vx) * nx + (uy - vy) * ny, deep = gap + 7, stiff = deep < 0 ? 900 : 70, damp = deep < 0 ? MEET : 3, k = firm(p[0], p[1], stiff, damp, d) * (stiff * clamp(deep, -30, 12) + damp * near), A = area(a), B = area(b), less = Math.min(A, B);
			push(a, p[0], p[1], (k * nx * less) / A, (k * ny * less) / A);
			push(b, q[0], q[1], (-k * nx * less) / B, (-k * ny * less) / B);
			if (gap < 0) hit(A < B ? i : i + 1 + m, x, y, -near);
		}));
		for (const b of bodies) {
			const { c, v } = b.soft;
			// Longer is thinner. The two weigh the same, so this is the shortest way back: any other would add energy.
			for (const a of [c, v]) { const e = (a[2] / b.w + a[5] / b.h) / (b.w ** -2 + b.h ** -2); a[2] -= e / b.w; a[5] -= e / b.h; }
			const fast = Math.hypot(v[0], v[1]) / 5000;
			if (fast > 1) { v[0] /= fast; v[1] /= fast; }
			for (let k = 0; k < 12; k++) c[k] += v[k] * d;
			b.x = b.hx + c[0]; b.y = b.hy + c[1];
			b.soft.calm -= d;
		}
	}
	bodies.forEach(({ soft: { v, jerk } }, i) => { jerk[0] = v[0] - before[i][0]; jerk[1] = v[1] - before[i][1]; });
	return hits;
}

/** How much is still going on, about in pixels. */
export const unrest = ({ c, v, held }: Soft, tone: number) => c.reduce((n, x, k) => n + (k > 1 ? Math.abs(x) : 0), 0) + v.reduce((n, x) => n + Math.abs(x), 0) / tone + Number(Boolean(held));
/** Lets go. A body leaves no faster than the hand that threw it, however it was swinging. */
export function release(b: Soft) {
	const { v, hand } = b, most = Math.hypot(hand[2], hand[3]), speed = Math.hypot(v[0], v[1]);
	if (b.held && speed > most) { v[0] *= most / speed; v[1] *= most / speed; }
	b.held = null;
}
/** Settles at once, where it is. */
export function settle(b: Soft) { b.c.fill(0, 2); b.v.fill(0); b.was = [0, 0]; b.jerk = [0, 0]; }
