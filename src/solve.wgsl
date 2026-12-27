// Extra cells around each 16x16 tile, one more than the final pressure sweeps.
const HALO = 5;
struct Level { w: i32, h: i32, r: i32, row: i32, edges: vec4f } // middle grid, its cells per coarsest cell, row length of G, openness of the four edges
@group(0) @binding(6) var<storage, read_write> p: array<f32>; // pressure
@group(0) @binding(7) var<storage, read_write> b: array<f32>; // divergence
@group(0) @binding(8) var<storage, read> w: array<u32>; // face openness L R T B, 1/64 units
@group(0) @binding(9) var<storage, read_write> pm: array<f32>; // the same on the middle grid, cells 4 times larger
@group(0) @binding(10) var<storage, read_write> bm: array<f32>;
@group(0) @binding(11) var<storage, read> wm: array<u32>;
@group(0) @binding(12) var<uniform> L: Level;
@group(0) @binding(13) var out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(14) var<storage, read_write> bc: array<f32>; // coarsest grid
@group(0) @binding(15) var<storage, read> bc4: array<vec4f>;
@group(0) @binding(16) var<storage, read> G: array<vec4f>; // inverse of the coarsest equation
@group(0) @binding(17) var<storage, read_write> dots: array<vec4f>;
@group(0) @binding(18) var<storage, read> pr: array<f32>;

// The pressure passes only read exact face values. A linear scratch
// buffer avoids a texture round trip and retains full precision until projection.
@group(0) @binding(21) var<storage, read_write> tentative: array<vec2f>;

const LIMIT = 60.0;
override STIRRED = false; override SWIRL = true; override VISCOUS = false;

fn unpack(x: u32) -> vec4f { return vec4f(vec4u(x, x >> 8, x >> 16, x >> 24) & vec4u(255)) / 64; }

// ---- 1. move the velocity along itself, then every force, in one dispatch
fn turbulence(uv: vec2f) -> vec2f {
	let q = uv * vec2f(P.aspect, 1) / P.noise.y; let t = P.time / P.noise.z; let f = fract(t); let z = floor(t) + P.noise.w;
	let s = f * f * (3 - 2 * f);
	return P.noise.x * vec2f(mix(noise1(q, z), noise1(q, z + 1), s), mix(noise1(q + 57, z), noise1(q + 57, z + 1), s));
}
fn currents(uv: vec2f) -> vec2f { // curl of four travelling waves: divergence-free by construction
	let q = (uv - .5) * vec2f(P.aspect, 1) * 3.14159; let t = P.time * .24; let s = P.noise.w * .13;
	let g = vec2f(1.15, .85) * cos(dot(vec2f(1.15, .85), q) + t * .9 + s)
		+ vec2f(-.92, 1.38) * cos(dot(vec2f(-.92, 1.38), q) - t * .7 + s * 1.7)
		+ vec2f(1.78, -1.24) * .55 * cos(dot(vec2f(1.78, -1.24), q) + t * 1.3 + s * 2.3)
		+ vec2f(-1.52, -1.66) * .45 * cos(dot(vec2f(-1.52, -1.66), q) - t * 1.1 + s * 3.1);
	return .55 * vec2f(g.y, -g.x);
}
fn faceAt(q: vec2f, c: i32) -> vec2f { // where the texture keeps component c of the velocity at q
	return select(vec2f(clamp(q.x, .5, P.grid.x - .5), q.y + .5), vec2f(q.x + .5, clamp(q.y, .5, P.grid.y - .5)), c == 0) / (P.grid + 1);
}
fn face(q: vec2f, c: i32) -> f32 { return textureSampleLevel(V, S, faceAt(q, c), 0)[c]; }
fn donors(q: vec2f, c: i32) -> vec4f { // the four values face() blends
	if (c == 0) { return textureGather(0, V, S, faceAt(q, c)); } return textureGather(1, V, S, faceAt(q, c));
}
fn openFaces(i: vec2i, n: vec2i) -> vec2f { // left and top
	let inside = i < n; if (!any(inside)) { return vec2f(0); }
	let j = min(i, n - 1); let k = unpack(w[j.y * n.x + j.x]);
	return select(select(vec2f(0, k.w), vec2f(k.y, 0), inside.y), k.xz, all(inside));
}

// Spin on corners -2..9 of this tile, zero where a solid touches.
var<workgroup> spin: array<f32, 144>;
fn curl(i: vec2i, n: vec2i) -> f32 {
	if (any(i <= vec2i(0)) || any(i >= n)) { return 0; }
	let j = i.y * n.x + i.x;
	if (any(unpack(w[j]).xz == vec2f(0)) || unpack(w[j - n.x]).x == 0 || unpack(w[j - 1]).z == 0) { return 0; }
	let a = textureLoad(V, i, 0); return P.grid.y * (a.y - textureLoad(V, i - vec2i(1, 0), 0).y - a.x + textureLoad(V, i - vec2i(0, 1), 0).x);
}
// Smoothed, in tile coordinates. The filter is blind to eddies two cells wide; feeding those turns the flow into noise.
fn vort(i: vec2i) -> f32 {
	let c = (i.y + 2) * 12 + i.x + 2; let row = vec3f(.25, .5, .25);
	return dot(row, vec3f(
		dot(row, vec3f(spin[c - 13], spin[c - 12], spin[c - 11])), dot(row, vec3f(spin[c - 1], spin[c], spin[c + 1])),
		dot(row, vec3f(spin[c + 11], spin[c + 12], spin[c + 13]))));
}
// Open edges the wind blows in through are fixed at wind speed; the other open edges are held at zero pressure.
fn inflow() -> vec4f { return P.open * step(vec4f(1e-6), vec4f(P.wind.x, -P.wind.x, P.wind.y, -P.wind.y)); }
fn fixed(i: vec2i, n: vec2i, c: i32) -> f32 {
	let e = inflow(); let low = i[c] == 0; let high = i[c] == n[c];
	if (i[1 - c] >= n[1 - c] || !((low && e[2 * c] > 0) || (high && e[2 * c + 1] > 0))) { return 0; }
	let j = min(i, n - 1); return select(0., P.wind[c], w[j.y * n.x + j.x] != 0);
}
// Near open edges, damp sideways motion and backflow towards the wind so eddies leave quietly.
fn sponge(x: f32, uv: vec2f, c: i32) -> f32 {
	let e = nearEdge(uv) * P.open; let d = x - P.wind[c];
	let k = max(max(e[2 - 2 * c], e[3 - 2 * c]), select(e[2 * c + 1], e[2 * c], d > 0));
	return P.wind[c] + d * exp(-12 * P.dt * k * k);
}
@compute @workgroup_size(8, 8) fn advance(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) at: u32) { moveVelocity(g, l, at); }
fn moveVelocity(g: vec3u, l: vec3u, at: u32) {
	let i = vec2i(g.xy); let n = vec2i(P.grid); let j = vec2i(l.xy);
	if (SWIRL) { for (var t = at; t < 144; t += 64) { spin[t] = curl(i - j + vec2i(i32(t % 12), i32(t / 12)) - 2, n); } }
	workgroupBarrier();
	if (any(i > n)) { return; }
	var r = vec2f(0); let open = openFaces(i, n);
	// The bounds are already uniform. Sharing this pipeline avoids a second
	// cold velocity compile when closed controls sit beside an open flow.
	let boundary = any(P.open != vec4f(0));
	for (var c = 0; c < 2; c++) {
		if (open[c] == 0) { if (boundary) { r[c] = fixed(i, n, c); } continue; }
		let q = vec2f(i) + select(vec2f(.5, 0), vec2f(0, .5), c == 0);
		let uv = q / P.grid; let source = back(q); var x = 0.;
		if (VISCOUS) { // spreading over sqrt(2 nu dt) where the fluid came from; adding a Laplacian here at the arrival cell instead blows up beyond one cell per step
			let a = P.nu; x = .25 * (face(source + a, c) + face(source - a, c) + face(source + vec2f(a, -a), c) + face(source + vec2f(-a, a), c));
		} else { x = face(source, c); }
		if (SWIRL) { // push along the spin, but never past the four velocities just blended: restores eddies, cannot invent energy
			let t = select(vec2i(1, 0), vec2i(0, 1), c == 0); let s = t.yx;
			let o0 = vort(j); let o1 = vort(j + t);
			let along = abs(o1) - abs(o0);
			let across = .25 * (abs(vort(j + s)) + abs(vort(j + s + t)) - abs(vort(j - s)) - abs(vort(j - s + t)));
			let push = select(-1., 1., c == 0) * P.swirl / P.grid.y * along / (length(vec2f(along, across)) + 1e-3) * .5 * (o0 + o1);
			let four = donors(source, c);
			x = clamp(x + push * P.dt, min(min(four.x, four.y), min(four.z, four.w)), max(max(four.x, four.y), max(four.z, four.w)));
		}
		x /= 1 + P.drag * P.dt;
		if (P.time <= P.dt) { x += P.wind[c]; if (STIRRED && P.fill.z != 0) { x += P.fill.z * currents(uv)[c]; } } // first step: already moving
		var f = P.accel[c];
		if (STIRRED) {
			if (P.buoyancy != 0 && c == 1) { f -= P.buoyancy * (textureSampleLevel(D, S, uv, 0).a); }
			if (P.noise.x > 0) { f += turbulence(uv)[c]; }
			if (P.drift > 0) { f += P.drift * currents(uv)[c]; }
		}
		x += f * P.dt;
		if (boundary) { x = sponge(x, uv, c); }
		for (var k = 0u; k < P.count; k++) {
			let s = splats[k]; let a = splatWeight(s, uv); if (a > 0) { x = mixIn(vec3f(x), vec3f(s.v[c]), s.vk, a).x; }
		}
		r[c] = clamp(x, -LIMIT, LIMIT);
	}
	tentative[i.y * (n.x + 1) + i.x] = r;
}

// ---- pressure: sum(k * (neighbour - p)) = divergence, warm-started from the last frame, on three grids.
// Down in one step: what last frame's pressure leaves unsolved is summed onto the middle and the coarsest grid.
const N = 18;
var<workgroup> tp: array<f32, (16 + 2 * HALO) * (16 + 2 * HALO)>;
var<workgroup> tb: array<f32, (16 + 2 * HALO) * (16 + 2 * HALO)>;
var<workgroup> tk: array<u32, (16 + 2 * HALO) * (16 + 2 * HALO)>;
var<workgroup> sum: array<f32, 16>;
fn inside(c: vec2i, n: vec2i) -> bool { return all(c >= vec2i(0)) && all(c < n); }
@compute @workgroup_size(16, 16) fn lower(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) i: u32) {
	let n = vec2i(L.w, L.h) * 4;
	for (var t = i; t < N * N; t += 256) {
		let c = vec2i(g.xy) * 16 + vec2i(i32(t % N), i32(t / N)) - 1; if (inside(c, n)) { tp[t] = pr[c.y * n.x + c.x]; }
	}
	workgroupBarrier();
	let c = vec2i(g.xy) * 16 + vec2i(l.xy); let j = c.y * n.x + c.x; var r = 0.;
	if (inside(c, n) && w[j] != 0) {
		let f = j + c.y; let a = tentative[f]; let d = tentative[f + 1].x - a.x + tentative[f + n.x + 1].y - a.y;
		let k = unpack(w[j]); let t = (l.y + 1) * N + l.x + 1; b[j] = d;
		r = d - dot(k, vec4f(tp[t - 1], tp[t + 1], tp[t - N], tp[t + N]) - tp[t]);
	}
	tb[i] = r;
	workgroupBarrier();
	let q = vec2u(i % 4, i / 4); var s = 0.;
	if (i < 16) {
		for (var y = 0u; y < 4; y++) { let o = (q.y * 4 + y) * 16 + q.x * 4; s += tb[o] + tb[o + 1] + tb[o + 2] + tb[o + 3]; }
		let m = vec2i(g.xy) * 4 + vec2i(q); sum[i] = s; if (inside(m, n / 4)) { bm[m.y * L.w + m.x] = s; }
	}
	workgroupBarrier();
	let e = 4 / L.r; let z = vec2i(g.xy) * e + vec2i(q); if (i >= 16 || any(vec2i(q) >= vec2i(e)) || !inside(z, n / 4 / L.r)) { return; }
	s = 0; for (var y = 0; y < L.r; y++) { for (var x = 0; x < L.r; x++) { s += sum[(i32(q.y) * L.r + y) * 4 + i32(q.x) * L.r + x]; } }
	bc[z.y * (L.w / L.r) + z.x] = s;
}

// Smooth interpolation from cells `r` times larger. `e` points at the neighbours that take part, `a` is their share.
struct Lerp { q: vec2i, e: vec2i, a: vec2f }
fn lerp(c: vec2i, r: i32) -> Lerp { let f = (vec2f(c % r) + .5) / f32(r) - .5; return Lerp(c / r, select(vec2i(-1), vec2i(1), f > vec2f(0)), abs(f)); }
fn past(q: vec2i, j: vec2i, n: vec2i) -> f32 { // sign of the ghost past the border: pressure is zero on an open edge, level across a wall
	let low = j < vec2i(0); let high = j >= n; var s = 1.;
	if (low.x) { s *= -sign(L.edges.x); } if (high.x) { s *= -sign(L.edges.y); } if (low.y) { s *= -sign(L.edges.z); } if (high.y) { s *= -sign(L.edges.w); }
	return s;
}

// The coarsest grid is solved exactly: its pressure is G times what is left there. Then one red and one black sweep on the middle grid.
const M = 12;
var<workgroup> cp: array<f32, 64>;
var<workgroup> ck: array<bool, 64>;
var<workgroup> left: array<vec4f, 160>;
@compute @workgroup_size(8, 8) fn middle(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) i: u32) {
	let n = vec2i(L.w, L.h); let nc = n / L.r; let corner = vec2i(g.xy) * 8 / L.r - 2; let z = corner + vec2i(l.xy);
	let row = L.row / 4; for (var j = i32(i); j < row; j += 64) { left[j] = bc4[j]; }
	workgroupBarrier();
	if (inside(z, nc)) { // eight at a time, or the GPU waits for every load in turn
		let q = z.y * nc.x + z.x; let o = q * row; var s = 0.;
		for (var j = 0; j < row; j += 8) {
			let k = o + j; let a = mat4x4f(G[k], G[k + 1], G[k + 2], G[k + 3]); let c = mat4x4f(G[k + 4], G[k + 5], G[k + 6], G[k + 7]);
			s += dot(a[0], left[j]) + dot(a[1], left[j + 1]) + dot(a[2], left[j + 2]) + dot(a[3], left[j + 3]) + dot(c[0], left[j + 4]) + dot(c[1], left[j + 5]) + dot(c[2], left[j + 6]) + dot(c[3], left[j + 7]);
		}
		cp[i] = s; ck[i] = G[o + q / 4][q % 4] != 0;
	}
	workgroupBarrier();
	for (var t = i; t < M * M; t += 64) {
		let c = vec2i(g.xy) * 8 + vec2i(i32(t % M), i32(t / M)) - 2; tk[t] = 0; tp[t] = 0; tb[t] = 0; if (!inside(c, n)) { continue; }
		let j = c.y * n.x + c.x; tk[t] = wm[j]; tb[t] = bm[j]; if (wm[j] == 0) { continue; }
		let f = lerp(c, L.r); var s = 0.; var u = 0.;
		for (var m = 0; m < 4; m++) {
			var d = f.q + f.e * vec2i(m & 1, m >> 1); let v = select(1 - f.a.x, f.a.x, (m & 1) == 1) * select(1 - f.a.y, f.a.y, m > 1); let e = past(f.q, d, nc);
			d = select(d, f.q, (d < vec2i(0)) | (d >= nc)) - corner; let o = d.y * 8 + d.x;
			if (e == 0 || !ck[o]) { continue; }
			s += v * e * cp[o]; u += v;
		}
		tp[t] = select(0., s / u, u > 0);
	}
	for (var colour = 0u; colour < 2; colour++) {
		workgroupBarrier();
		let ring = colour + 1; let m = M / 2 - ring;
		for (var j = i; j < m * (M - 2 * ring); j += 64) {
			let y = ring + j / m; let t = y * M + ring + 2 * (j % m) + ((ring + y + colour) & 1);
			let k = unpack(tk[t]); let d = dot(k, vec4f(1)); if (d > 0) { tp[t] = (dot(k, vec4f(tp[t - 1], tp[t + 1], tp[t - M], tp[t + M])) - tb[t]) / d; }
		}
	}
	workgroupBarrier();
	let c = vec2i(g.xy) * 8 + vec2i(l.xy); if (all(c < n)) { pm[c.y * n.x + c.x] = tp[(l.y + 2) * M + l.x + 2]; }
}

// Back up: add the correction, relax red and black in turn, subtract the pressure gradient. Each workgroup takes 16x16
// cells plus HALO around them and relaxes on shrinking rings, so tiles agree exactly with a sweep over the whole grid.
const T = 16 + 2 * HALO;
fn correction(c: vec2i) -> f32 {
	let n = vec2i(L.w, L.h); let f = lerp(c, 4); var s = 0.; var u = 0.;
	for (var m = 0; m < 4; m++) {
		var d = f.q + f.e * vec2i(m & 1, m >> 1); let v = select(1 - f.a.x, f.a.x, (m & 1) == 1) * select(1 - f.a.y, f.a.y, m > 1); let e = past(f.q, d, n);
		d = select(d, f.q, (d < vec2i(0)) | (d >= n)); let o = d.y * n.x + d.x;
		if (e == 0 || wm[o] == 0) { continue; }
		s += v * e * pm[o]; u += v;
	}
	return select(0., s / u, u > 0);
}
@compute @workgroup_size(16, 16) fn upper(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) i: u32) { project(g, i, 256); }
// The tile is always 16 by 16. The shared pipeline assigns four cells
// per lane so that advection can keep its 8 by 8 workgroup.
fn project(g: vec3u, i: u32, lanes: u32) {
	let n = vec2i(L.w, L.h) * 4;
	for (var t = i; t < T * T; t += lanes) {
		let c = vec2i(g.xy) * 16 + vec2i(i32(t % T), i32(t / T)) - HALO; if (!inside(c, n)) { continue; } // workgroup memory starts at zero
		let j = c.y * n.x + c.x; let k = w[j]; if (k == 0) { continue; }
		tk[t] = k; tb[t] = b[j]; tp[t] = pr[j] + correction(c);
	}
	for (var ring = 1u; ring < HALO; ring++) {
		workgroupBarrier();
		let m = T / 2 - ring;
		for (var j = i; j < m * (T - 2 * ring); j += lanes) {
			let y = ring + j / m; let t = y * T + ring + 2 * (j % m) + (y & 1);
			let k = unpack(tk[t]); let d = dot(k, vec4f(1)); if (d > 0) { tp[t] = (dot(k, vec4f(tp[t - 1], tp[t + 1], tp[t - T], tp[t + T])) - tb[t]) / d; }
		}
	}
	workgroupBarrier();
	for (var lane = i; lane < 256; lane += lanes) {
		let l = vec2u(lane % 16, lane / 16);
		let c = vec2i(g.xy) * 16 + vec2i(l); if (!inside(c, n)) { continue; } let t = (l.y + HALO) * T + l.x + HALO; let x = tp[t]; let k = unpack(tk[t]);
		// Beyond an open edge the ghost is -p, which puts 0 on the face.
		let near = select(vec4f(-x), vec4f(tp[t - 1], tp[t + 1], tp[t - T], tp[t + T]), vec4<bool>(c.x > 0, (c.x < n.x - 1), c.y > 0, (c.y < n.y - 1)));
		let d = (near - x) * step(vec4f(1e-3), k); let f = c.y * (n.x + 1) + c.x; let a = tentative[f];
		let right = c + vec2i(1, 0); let below = c + vec2i(0, 1);
		let u = vec2f(a.x + d.x, tentative[f + 1].x - d.y); let v = vec2f(a.y + d.z, tentative[f + n.x + 1].y - d.w);
		p[c.y * n.x + c.x] = x;
		textureStore(out, c, half(vec4f(u.x, v.x, .5 * vec2f(u.x + u.y, v.x + v.y)), vec2u(c)));
		if (right.x == n.x) { textureStore(out, right, vec4f(u.y, 0, 0, 0)); }
		if (below.y == n.y) { textureStore(out, below, vec4f(0, v.y, 0, 0)); }
	}
}

// ---- moving the dye here instead of in the render pass, for looks whose canvas is finer than the dye
@compute @workgroup_size(8, 8) fn carry(@builtin(global_invocation_id) g: vec3u) { moveDye(g); }
fn moveDye(g: vec3u) {
	if (all(vec2f(g.xy) < P.dye)) { textureStore(out, g.xy, half(moved((vec2f(g.xy) + .5) / P.dye, vec2i(g.xy)).x, g.xy)); }
}

// ---- marbling: every place keeps count of how far its content has come, and slowly forgets it
@compute @workgroup_size(8, 8) fn fold(@builtin(global_invocation_id) g: vec3u) {
	let n = vec2f(textureDimensions(out)); if (any(vec2f(g.xy) >= n)) { return; }
	let uv = (vec2f(g.xy) + .5) / n; let q = back(uv * P.grid) / P.grid;
	textureStore(out, g.xy, half((textureSampleLevel(carried, S, q, 0) + vec4f((uv - q) * vec2f(P.aspect, 1), 0, 0)) * P.fill.w, g.xy));
}

// ---- glow and rays: one dispatch down, one back up. All sizes of the picture live side by side in one texture.
var<workgroup> tile: array<array<vec4f, 256>, 2>;
fn shelf(s: u32, n: vec2f) -> vec2f { return select(vec2f(n.x * (1.5 - exp2(1 - f32(s))), n.y * .5), select(vec2f(n.x, 0), vec2f(0), s == 0), s < 2); }
@compute @workgroup_size(16, 16) fn glow(@builtin(global_invocation_id) g: vec3u, @builtin(workgroup_id) o: vec3u, @builtin(local_invocation_index) i: u32) {
	let n = vec2f(textureDimensions(out)) / vec2f(1.5, 1); let uv = (vec2f(g.xy) + .5) / n; let e = .25 / n;
	let c = max(.25 * (emitted(seen(uv - e)) + emitted(seen(uv + e)) + emitted(seen(uv + vec2f(e.x, -e.y))) + emitted(seen(uv + vec2f(-e.x, e.y)))), vec3f(0));
	let m = top(c); let k = P.bloom.x * P.bloom.y + 1e-4; let q = clamp(m - P.bloom.x + k, 0, 2 * k);
	let x = vec4f(c * max(q * q / (4 * k), m - P.bloom.x) / max(m, 1e-4), 1 - clamp(m * 20, 0, .8));
	tile[0][i] = x; textureStore(out, g.xy, x);
	for (var s = 1u; s < 5; s++) {
		workgroupBarrier();
		let side = 16u >> s; if (i < side * side) {
		let a = vec2u(i % side, i / side); let t = a.y * 4 * side + a.x * 2; let up = (s + 1) & 1; let row = 2 * side;
		let y = .25 * (tile[up][t] + tile[up][t + 1] + tile[up][t + row] + tile[up][t + row + 1]);
		tile[s & 1][i] = y; textureStore(out, vec2u(shelf(s, n)) + o.xy * side + a, y);
		}
	}
}
fn blurred(s: u32, uv: vec2f, n: vec2f) -> vec3f { // B-spline through four bilinear taps: no boxes, however coarse the level
	let size = n * exp2(-f32(s)); let x = uv * size - .5; let i = floor(x); let f = x - i;
	let w0 = (1 - f) * (1 - f) * (1 - f) / 6; let w1 = (4 - 6 * f * f + 3 * f * f * f) / 6; let w3 = f * f * f / 6; let w2 = 1 - w0 - w1 - w3;
	let a = i - .5 + w1 / (w0 + w1); let c = i + 1.5 + w3 / (w2 + w3); let h = w0 + w1; let o = shelf(s, n); let k = 1 / (n * vec2f(1.5, 1));
	let lo = (o + clamp(a, vec2f(.5), size - .5)) * k; let hi = (o + clamp(c, vec2f(.5), size - .5)) * k;
	return mix(mix(textureSampleLevel(D, S, hi, 0), textureSampleLevel(D, S, vec2f(lo.x, hi.y), 0), h.x), mix(textureSampleLevel(D, S, vec2f(hi.x, lo.y), 0), textureSampleLevel(D, S, lo, 0), h.x), h.y).rgb;
}
@compute @workgroup_size(8, 8) fn spread(@builtin(global_invocation_id) g: vec3u) {
	let n = vec2f(textureDimensions(out)); if (any(vec2f(g.xy) >= n)) { return; } let uv = (vec2f(g.xy) + .5) / n; var c = textureLoad(D, g.xy, 0).rgb;
	for (var s = 1u; s < 5; s++) { c += blurred(s, uv, n); }
	var q = uv; let step = (q - .5) * .3 / 16; var k = P.rays; var r = textureLoad(D, g.xy, 0).a;
	for (var i = 0; i < 16; i++) { q -= step; r += textureSampleLevel(D, S, clamp(q * n, vec2f(.5), n - .5) / (n * vec2f(1.5, 1)), 0).a * k; k *= .95; }
	let light = c * P.bloom.z;
	textureStore(out, g.xy, vec4f(select(toSrgb(light), light, EMISSION), r * .7));
}

// ---- sparks: uv, age and speed of each; carried by the flow, reborn where there is dye
fn random(seed: vec3u) -> vec3f { // pcg3d
	var x = seed * 1664525 + 1013904223;
	x.x += x.y * x.z; x.y += x.z * x.x; x.z += x.x * x.y; x ^= x >> vec3u(16);
	x.x += x.y * x.z; x.y += x.z * x.x; x.z += x.x * x.y;
	return vec3f(x) / 4294967296.;
}
@compute @workgroup_size(64) fn sparks(@builtin(global_invocation_id) g: vec3u) {
	if (g.x >= arrayLength(&dots)) { return; }
	var x = dots[g.x];
	// New and reset buffers are zero. Scatter them here, without a full CPU upload.
	if (all(x == vec4f(0))) { x.z = 10; }
	let v = vel(x.xy * P.grid);
	x = vec4f(x.xy + P.dt * v / vec2f(P.aspect, 1), x.z + P.dt / P.life, length(v)); let old = x.z;
	if (old >= 1 || any(x.xy < vec2f(0)) || any(x.xy > vec2f(1)) || textureSampleLevel(C, S, x.xy, 0).r < .5) {
		var best = -1.; // of eight random places, the one with most dye
		for (var k = 0u; k < 8; k++) {
			let r = random(vec3u(g.x, bitcast<u32>(P.time + P.noise.w), k)); let d = seen(r.xy); let much = min(max(top(d.rgb), d.a), 1);
			if (much > best && textureSampleLevel(C, S, r.xy, 0).r > .5) { best = much; x = vec4f(r.xy, select(r.z, 0, old < 9), x.w); }
		}
	}
	dots[g.x] = x;
}

// Uniform across the dispatch, including every barrier in the selected phase.
@group(0) @binding(22) var<uniform> phase: u32;
@compute @workgroup_size(8, 8) fn evolve(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) i: u32, @builtin(workgroup_id) tileId: vec3u) {
	if (phase == 0) { moveVelocity(g, l, i); }
	else if (phase == 1) { project(tileId, i, 64); }
	else { moveDye(g); }
}
