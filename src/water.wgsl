// A thin layer of liquid as a height field, in CSS pixels, y down. One dispatch moves the waves and prepares their slopes; one draw lights them.
struct Look {
	size: vec2f, cell: f32, density: f32, // CSS px; CSS px per cell; canvas px per CSS px
	grid: vec2f, dt: f32, radius: f32, // length of one substep, seconds
	box: vec4f, lens: vec4f, was: vec4f, // centre, half size
	wave: vec4f, // speed squared, pull back to rest, damping, share of a lens move that becomes a wave
	fill: vec4f, ink: vec4f, // linear; strength of the light pattern, whether the liquid is dark in w
	band: vec4f, // darkest and brightest allowed behind a label, relief of the letters, contact pressure
	drag: vec4f, // where files hover, how much, how far along the walls it is felt
	pushes: u32, labels: u32, pointer: vec2f,
	push: array<vec4f, 8>, label: array<vec4f, 8>, // place, height, width; corners
}
@group(0) @binding(0) var<uniform> K: Look;
@group(0) @binding(1) var S: sampler;
@group(0) @binding(2) var<storage, read> old: array<vec2f>; // height and its speed
@group(0) @binding(3) var<storage, read_write> now: array<vec2f>;
@group(0) @binding(4) var out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var field: texture_2d<f32>; // slope in yz, height and ray spread in xw
@group(0) @binding(6) var letters: texture_2d<f32>; // r the letters, g the same blurred
@group(1) @binding(0) var canvas: texture_storage_2d<CANVAS, write>;
override LOOK = 0; // 0 pool, 1 pattern of light on what lies below, 2 enamel letters

const N = 28; const HALO = 6; const WALL = 1e6;
var<workgroup> h: array<array<f32, 784>, 2>; var<workgroup> v: array<f32, 784>;

fn rounded(p: vec2f, box: vec4f, radius: f32) -> vec3f { // distance and the way out
	let q = p - box.xy; let s = select(vec2f(-1), vec2f(1), q >= vec2f(0)); let r = min(radius, min(box.z, box.w)); let e = abs(q) - box.zw + r;
	if (e.x > 0 && e.y > 0) { let l = length(e); return vec3f(l - r, s * e / l); }
	return select(vec3f(e.y - r, 0, s.y), vec3f(e.x - r, s.x, 0), e.x > e.y);
}
fn swell(p: vec2f, box: vec4f) -> vec3f { // the raised part over a chosen option, and its slope; tanh of a large number is not a number on some GPUs
	if (box.z <= 0) { return vec3f(0); }
	let d = rounded(p, box, K.radius); let t = tanh(clamp(d.x / 4.7, -9, 9)); return vec3f(.8 * (1 - t), -.8 * (1 - t * t) / 4.7 * d.yz);
}
fn at(i: vec2i) -> i32 { return (i.y + HALO) * N + i.x + HALO; }
fn flow(k: u32, c: i32, s: f32) -> f32 { let x = h[k][c]; return select(x - s, 0, x == WALL); } // waves bounce off walls

// In enamel, h is deviation from the resting glaze and v is contact
// pressure. Each face transfers the same amount in opposite directions.
// Four neighbours can each draw at most a quarter of the donor's depth.
fn transfer(k: u32, a: i32, b: i32) -> f32 {
	let x = h[k][a]; let y = h[k][b];
	if (y == WALL) { return 0.; }
	let flux = min(.22, 48 * K.dt) * ((y + v[b]) - (x + v[a]));
	return clamp(flux, -.25 * (K.band.z + x), .25 * (K.band.z + y));
}

@compute @workgroup_size(16, 16) fn waves(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) index: u32) {
	let n = vec2i(K.grid); let corner = vec2i(w.xy) * 16;
	for (var t = index; t < 784; t += 256) {
		let i = corner + vec2i(i32(t % 28), i32(t / 28)) - HALO; let p = (vec2f(i) + .5) * K.cell; var x = vec2f(WALL, 0);
		var open = all(i >= vec2i(0)) && all(i < n);
		if (open) { if (LOOK == 2) { open = textureSampleLevel(letters, S, p / K.size, 0).r > .1; } else { open = rounded(p, K.box, K.radius).x < 0; } }
		if (open) {
			x = old[i.y * n.x + i.x];
			if (LOOK == 2) {
				let q = (p - K.pointer) / max(3., K.band.z);
				x.y = 2.6 * K.band.z * K.band.w * exp(-.5 * dot(q, q));
			}
			if (K.wave.w > 0) { x.x -= K.wave.w * (swell(p, K.lens).x - swell(p, K.was).x); } // the liquid stays where it was while its resting shape moves on
			for (var k = 0u; k < K.pushes; k++) { let s = K.push[k]; let d = p - s.xy; x.x += s.z * exp(-dot(d, d) / (2 * s.w * s.w)); }
		}
		h[0][t] = x.x; v[t] = x.y;
	}
	for (var step = 0; step < 4; step++) { // every step the ring of cells that still have all neighbours shrinks by one
		workgroupBarrier();
		let k = u32(step & 1); let reach = HALO - 1 - step; let side = 16 + 2 * reach;
		for (var t = i32(index); t < side * side; t += 256) {
			let c = at(vec2i(t % side, t / side) - reach); let s = h[k][c];
			if (s == WALL) { h[1 - k][c] = WALL; continue; }
			if (LOOK == 2) {
				let delta = transfer(k, c, c - 1) + transfer(k, c, c + 1) + transfer(k, c, c - N) + transfer(k, c, c + N);
				h[1 - k][c] = (s + delta) * exp(-K.dt * 8);
				continue;
			}
			let spread = flow(k, c - 1, s) + flow(k, c + 1, s) + flow(k, c - N, s) + flow(k, c + N, s);
			let speed = (v[c] + K.dt * (K.wave.x * spread / (K.cell * K.cell) - K.wave.y * s)) / (1 + K.dt * K.wave.z); v[c] = speed; h[1 - k][c] = s + K.dt * speed;
		}
	}
	workgroupBarrier();
	let i = corner + vec2i(l.xy); let c = at(vec2i(l.xy)); if (any(i >= n)) { return; }
	var s = h[0][c]; let wall = s == WALL; now[i.y * n.x + i.x] = select(vec2f(s, v[c]), vec2f(0), wall);
	var a: array<f32, 8>; let around = array<i32, 8>(-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1);
	if (wall) { var sum = vec2f(0); for (var k = 0; k < 8; k++) { let x = h[0][c + around[k]]; if (x != WALL) { sum += vec2f(x, 1); } } s = sum.x / max(sum.y, 1); }
	for (var k = 0; k < 8; k++) { let x = h[0][c + around[k]]; a[k] = select(x, s, x == WALL); }
	let slope = vec2f(2 * (a[1] - a[0]) + a[5] - a[4] + a[7] - a[6], 2 * (a[3] - a[2]) + a[6] - a[4] + a[7] - a[5]) / (8 * K.cell);
	let e = K.cell * K.cell; let depth = select(9., 100., LOOK == 1); // how far light travels, times how much water bends it
	let xx = (2 * (a[0] + a[1] - 2 * s) + a[4] + a[5] - 2 * a[2] + a[6] + a[7] - 2 * a[3]) / (4 * e); let yy = (2 * (a[2] + a[3] - 2 * s) + a[4] + a[6] - 2 * a[0] + a[5] + a[7] - 2 * a[1]) / (4 * e);
	let xy = (a[7] - a[5] - a[6] + a[4]) / (4 * e);
	textureStore(out, i, vec4f(s, slope, (1 + depth * xx) * (1 + depth * yy) - depth * depth * xy * xy));
}

fn smoothField(p: vec2f) -> vec4f { // cubic B-spline from four samples: no facets in the highlights
	let x = p / K.cell - .5; let i = floor(x); let f = x - i; let g = 1 - f;
	let w0 = g * g * g / 6; let w1 = (4 - 6 * f * f + 3 * f * f * f) / 6; let w3 = f * f * f / 6; let w2 = 1 - w0 - w1 - w3;
	let a = w0 + w1; let b = w2 + w3; let u = (i - .5 + w1 / a) / K.grid; let t = (i + 1.5 + w3 / b) / K.grid;
	return a.y * (a.x * textureSampleLevel(field, S, u, 0) + b.x * textureSampleLevel(field, S, vec2f(t.x, u.y), 0)) + b.y * (a.x * textureSampleLevel(field, S, vec2f(u.x, t.y), 0) + b.x * textureSampleLevel(field, S, t, 0));
}
fn strip(across: f32, along: f32, half: f32, reach: f32, e: f32) -> f32 { // a long lamp: crisp across where slopes change fast, soft where they do not
	return (1 - smoothstep(half * .6 - e, half + e, abs(across))) * (1 - smoothstep(.3 * reach, reach, abs(along)));
}
struct Surface { height: f32, slope: vec2f, deep: f32, focus: f32 }
fn surface(p: vec2f) -> Surface { // waves, the raised part, the liquid climbing the wall, and what files overhead draw up
	let f = smoothField(p); let d = rounded(p, K.box, K.radius); let deep = max(-d.x, 0); let still = swell(p, K.lens);
	// The waterline is pinned to the wall, where the liquid climbs a little.
	let u = deep / 4; let pinned = 1 - exp(-u * u); let climb = .6 * exp(-deep / 1.6);
	var height = pinned * (f.x + still.x) + climb; var slope = pinned * (f.yz + still.yz) - (f.x + still.x) * u / 2 * exp(-u * u) * d.yz + climb / 1.6 * d.yz;
	if (K.drag.z > 0) { // up the nearest walls
		let lo = K.box.xy - K.box.zw; let hi = K.box.xy + K.box.zw; let wall = vec4f(p - lo, hi - p); let file = vec4f(K.drag.xy - lo, hi - K.drag.xy); let s = 2 * K.drag.w * K.drag.w;
		for (var k = 0; k < 4; k++) {
			let x = k % 2; let a = p[1 - x] - K.drag[1 - x]; let near = exp(-(a * a + file[k] * file[k]) / s); let up = 9 * K.drag.z * exp(-max(wall[k], 0) / 18); height += up * (.15 + .85 * near);
			slope[x] -= select(-1., 1., k < 2) * up * (.15 + .85 * near) / 18; slope[1 - x] -= up * .85 * near * 2 * a / s;
		}
	}
	return Surface(height, slope, d.x, 1 + pinned * (f.w - 1));
}
fn mirrored(slope: vec2f) -> vec2f { let n = normalize(vec3f(-slope.x, slope.y, 1)); return 2 * n.z * n.xy / max(2 * n.z * n.z - 1, .05); } // where in the room this spot reflects
fn luminance(c: vec3f) -> f32 { return dot(c, vec3f(.2126, .7152, .0722)); }
fn encode(c: vec3f, at: vec2f) -> vec3f { // sRGB, with a little noise against banding
	let x = clamp(c, vec3f(0), vec3f(1)); return select(1.055 * pow(max(x, vec3f(1e-9)), vec3f(1 / 2.4)) - .055, x * 12.92, x <= vec3f(.0031308)) + (fract(52.98 * fract(dot(at, vec2f(.0671, .00584)))) - .5) / 255;
}

fn look(pixel: vec2f) -> vec4f {
	let p = pixel / K.density; let dark = K.ink.w;
	if (LOOK == 1) {
		let e1 = vec2f(1 / K.density, 0); let f = smoothField(p).w; let blur = max((abs(smoothField(p + e1.xy).w - f) + abs(smoothField(p + e1.yx).w - f)) * K.density * .6, 1e-3); let bright = min(inverseSqrt(f * f + blur * blur), 12.); // light gathers where the bundle folds over
		let x = max(bright - 1, 0.); let y = x * x / (x + .25); let much = select(.7 * smoothstep(0, .8, 1 - bright), y / (y + 2.5), dark > 0);
		let e = smoothstep(vec4f(0), vec4f(28), vec4f(p, K.size - p)); let k = K.fill.w * much * e.x * e.y * e.z * e.w;
		return vec4f(select(vec3f(.05, .08, .16), vec3f(.8, .9, 1), dark > 0) * k, k);
	}
	if (LOOK == 2) {
		let uv = p / K.size;
		let t = textureSampleLevel(letters, S, uv, 0);
		if (t.r <= 0) { return vec4f(0); }
		let f = smoothField(p); let e = .75 / K.size;
		let rise = vec2f(textureSampleLevel(letters, S, uv + vec2f(e.x, 0), 0).g - textureSampleLevel(letters, S, uv - vec2f(e.x, 0), 0).g, textureSampleLevel(letters, S, uv + vec2f(0, e.y), 0).g - textureSampleLevel(letters, S, uv - vec2f(0, e.y), 0).g) / 1.5;
		let slope = rise * K.band.z + f.yz * 1.25; let n = normalize(vec3f(-slope.x, slope.y, 1)); let key = vec3f(-.472, .601, .644);
		let r = vec3f(2 * n.z * n.xy, 2 * n.z * n.z - 1); let q = r.xy / max(r.z, .05); let dk = q - key.xy / key.z; let fresnel = .04 + .96 * pow(max(1 - n.z, 0), 5);
		let hollow = (1 - .6 * smoothstep(.62, .2, t.g)) * clamp(1 + .55 * f.x / max(.1, K.band.z), .45, 1.3); // the foot of the letter sees less of the room
		let room = mix(mix(vec3f(.12, .13, .15), vec3f(.004, .005, .008), dark), mix(vec3f(.9, .92, .96), vec3f(.14, .15, .19), dark), smoothstep(-.8, .8, q.y)) + vec3f(1, .98, .95) * 4.7 * exp(-2 * dot(dk, dk));
		let steep = length(slope); let lip = exp(-pow((t.g - .62) / .1, 2)) * pow(max(dot(n.xy, normalize(key.xy)) / max(length(n.xy), 1e-4), 0), 2) * smoothstep(.05, .4, steep);
		var c = K.ink.rgb * (.12 + .88 * max(dot(n, key), 0) / key.z) * hollow * (1 - fresnel) + room * fresnel * hollow + mix(.32, .9, dark) * lip * hollow;
		let l = luminance(c); if (l > K.band.y) { c *= K.band.y / l; } if (l < K.band.x) { c = mix(c, vec3f(1), (K.band.x - l) / max(1 - l, 1e-4)); }
		return vec4f(encode(c, pixel) * t.r, t.r);
	}
	let e = vec2f(1 / K.density, 0); let here = surface(p); let cover = clamp(.5 - here.deep * K.density, 0, 1); if (cover <= 0) { return vec4f(0); }
	let height = here.height; let n = normalize(vec3f(-here.slope.x, here.slope.y, 1)); let fresnel = .0204 + .9796 * pow(max(1 - n.z, 0), 5);
	let q = mirrored(here.slope); let change = abs(mirrored(surface(p + e.xy).slope) - q) + abs(mirrored(surface(p + e.yx).slope) - q);
	let low = mix(vec3f(.55, .57, .6), vec3f(.012, .015, .03), dark); let high = mix(vec3f(.86, .88, .92), vec3f(.08, .1, .14), dark); let lamp = q.y - .3;
	let room = mix(low, high, smoothstep(-.6, .6, q.y)) + vec3f(1, .98, .95) * (mix(3, 5.5, dark) * strip(lamp, q.x + .06, .06, 1.2, change.y) * (.45 + .55 * clamp(lamp / .12 + .5, 0, 1)) + mix(2.2, 3.5, dark) * (strip(q.x + .4, q.y - .04, .018, .7, change.x) + strip(q.x - .4, q.y - .04, .018, .7, change.x)))
		+ vec3f(.9, .95, 1) * mix(.5, .8, dark) * exp(-pow((q.y + .75) / .22, 2)) * (1 - smoothstep(.4, 1.2, abs(q.x)));
	// The floor through the liquid: a slight gradient, light gathered and spread by the waves, colour taken out with depth.
	let y = clamp((p.y - K.box.y) / (2 * K.box.w) + .5, 0, 1); let gathered = min(1 / max(abs(here.focus), .167), 6) - 1;
	let glow = select(min(.3 * gathered, 0), .57 * select(gathered, gathered / (1 + .8 * gathered), gathered > 0), dark > 0);
	let clear = exp(-mix(vec3f(.18, .12, .04), vec3f(.13, .08, .02), dark) * max(height, 0));
	var c = K.fill.rgb * mix(1, .8, y) * max(1 + glow, 0) * clear + (K.fill.rgb * vec3f(.5, .62, .95) + vec3f(.02, .035, .09) * dark) * (1 - clear);
	c = c * (1 - fresnel) + room * fresnel;
	var under = 0.; for (var k = 0u; k < K.labels; k++) { let b = K.label[k]; let e = max(max(b.xy - p, p - b.zw), vec2f(0)); under = max(under, 1 - smoothstep(1, 4, length(e))); }
	let l = luminance(c); c = mix(c, select(select(c, c + K.band.x - l, l < K.band.x), c * K.band.y / l, l > K.band.y), under); // text stays readable whatever the waves do
	return vec4f(encode(c, pixel) * cover, cover);
}
@compute @workgroup_size(8, 8) fn paint(@builtin(global_invocation_id) i: vec3u) { textureStore(canvas, i.xy, look(vec2f(i.xy) + .5)); }
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1) * 4 - 1, 1 - f32(i >> 1) * 4, 0, 1); }
@fragment fn draw(@builtin(position) at: vec4f) -> @location(0) vec4f { return look(at.xy); }
