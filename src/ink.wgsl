// Watercolour: water and pigment on paper. Depth of water is in brush loads (1 = flooded), velocity in cells per step, y down. One dispatch per step.
struct Stroke { path: vec4f, brush: vec4f, pigment: vec4f, drag: vec4f } // from, to; radius, water, hardness; amounts; velocity
struct Look {
	size: vec2f, grid: vec2f, // CSS px; cells
	seed: f32, count: u32, dry: f32, tick: f32, // dry: 1 on the last step, when all that is left lands
	paper: vec4f, // linear; 1 when everything has to be drawn afresh
	rough: array<vec4f, 3>, // reflectance of the paper in 12 bands of light
	absorb: array<vec4f, 12>, // three per pigment
	rgb: array<vec4f, 9>, // what each band adds to linear red, green, blue
	strokes: array<Stroke, 32>,
}
@group(0) @binding(0) var<uniform> K: Look;
@group(0) @binding(1) var S: sampler;
@group(0) @binding(2) var A: texture_2d<f32>; // velocity, water, how much of the cell is wet
@group(0) @binding(3) var B: texture_2d<f32>; // pigment afloat
@group(0) @binding(4) var C: texture_2d<f32>; // pigment on the paper
@group(0) @binding(5) var sheet: texture_2d<f32>; // height of the paper, its slope, how well it drinks (0 where it stays dry)
@group(0) @binding(6) var mask: texture_2d<f32>; // r where the brush may go
@group(0) @binding(7) var newA: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var newB: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var newC: texture_storage_2d<rgba16float, write>;
@group(0) @binding(10) var film: texture_storage_2d<rgba16float, write>; // optical density of the colour, water
@group(0) @binding(11) var grain: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(12) var shown: texture_2d<f32>; // film, for drawing
@group(0) @binding(13) var<storage, read_write> guess: array<f32>; // pressure of the last step and of this one, by turns
@group(1) @binding(0) var canvas: texture_storage_2d<CANVAS, write>;

fn hash(p: vec2f) -> f32 { var q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn noise(p: vec2f) -> f32 {
	let i = floor(p); let f = p - i; let u = f * f * (3 - 2 * f);
	return mix(mix(hash(i), hash(i + vec2f(1, 0)), u.x), mix(hash(i + vec2f(0, 1)), hash(i + 1), u.x), u.y);
}
fn cloud(x: vec2f) -> f32 { var p = x; var s = 0.; var a = .5333; for (var i = 0; i < 4; i++) { s += a * noise(p); p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 17; a *= .5; } return s; }
fn tooth(p: vec2f) -> f32 { // cold-pressed paper: felt marks and short fibres that change direction as they go
	var s = 0.;
	for (var k = 0; k < 4; k++) {
		let t = 6.2832 * noise(p / 23 + f32(k) * 7.3 + K.seed); let d = vec2f(cos(t), sin(t));
		s += pow(1 - abs(2 * noise(vec2f(dot(p, d) * .16, dot(p, vec2f(-d.y, d.x)) * 1.4) + f32(k) * 31.7 + K.seed) - 1), 14);
	}
	return clamp(.86 * cloud(p / 7 + K.seed) + .05 * s + .05, 0, 1);
}
@compute @workgroup_size(8, 8) fn press(@builtin(global_invocation_id) g: vec3u) { // makes the sheet, once per size
	let n = vec2f(textureDimensions(grain)); let step = K.size / n; let p = (vec2f(g.xy) + .5) * step; let e = max(step.x, .5); let h = tooth(p);
	let open = textureSampleLevel(mask, S, p / K.size, 0).r; let drinks = clamp((.35 + 1.3 * cloud(p / 13 + K.seed * 3.1)) / 1.7, 0, 1);
	textureStore(grain, g.xy, vec4f(h, clamp(vec2f(tooth(p + vec2f(e, 0)) - h, tooth(p + vec2f(0, e)) - h) / e * .5 + .5, vec2f(0), vec2f(1)), select(open, select(0, drinks, open > .5), n.x == K.grid.x)));
}

const N = 28; const HALO = 6;
var<workgroup> v: array<u32, 784>; var<workgroup> w: array<vec2u, 784>; var<workgroup> p: array<array<f32, 784>, 2>; // velocity, packed to fit the 16 KB every GPU has; depth of the water, thirst of the paper and wet part of the cell; pressure
var<workgroup> busy: atomic<u32>;
fn vel(i: i32) -> vec2f { return unpack2x16float(v[i]); }
fn wet(i: i32) -> vec3f { return vec3f(bitcast<f32>(w[i].x), unpack2x16unorm(w[i].y)); }
fn deep(i: i32) -> f32 { return bitcast<f32>(w[i].x); }
fn at(i: vec2i) -> i32 { return (i.y + HALO) * N + i.x + HALO; }
fn gate(x: f32) -> f32 { return smoothstep(.03, .2, x); } // water only flows where the sheet is wet
// Bristles catch on the paper, so the edge is ragged. Second: how much of the cell lies inside it.
fn touch(s: Stroke, q: vec2f, h: f32, cell: f32) -> vec2f {
	let l = s.path.zw - s.path.xy; let t = clamp(dot(q - s.path.xy, l) / max(dot(l, l), 1e-6), 0, 1); let R = s.brush.x * (.9 + .25 * h); let far = length(q - s.path.xy - l * t);
	return vec2f(1 - smoothstep(s.brush.z, 1, far / R), clamp(.5 + (R - far) / cell, 0, 1));
}
fn keep(x: vec4f, r: f32) -> vec4f { // rounds up or down at random: half floats would lose drying and settling, which are smaller than their steps
	let q = bitcast<vec4f>((bitcast<vec4u>(max(x, vec4f(6.2e-5))) & vec4u(0x7f800000)) - vec4u(10 << 23)); return floor(x / q + r) * q; // exactly one step of a half float: anything less gets cut off when stored
}
fn stack(k: vec4f, s: f32, under: vec4f) -> vec4f { // Kubelka and Munk: a layer that absorbs k and scatters s over another
	let a = 1 + k / s; let b = max(sqrt(a * a - 1), vec4f(1e-3)); let e = exp(-2 * b * s); let t = (1 - e) / (1 + e); let d = a * t + b; let r = t / d; let through = 2 * b * sqrt(e) / ((1 + e) * d);
	return r + through * through * under / (1 - r * under);
}

// Levelled flow, plus water pushed from the thick middle of a wash to its thin rim: the pigment it carries darkens the edge (Curtis and others, 1997).
fn flow(c: i32) -> vec2f { return (vel(c) - .5 * vec2f(p[0][c + 1] - p[0][c - 1], p[0][c + N] - p[0][c - N]) - .175 * vec2f(deep(c + 1) - deep(c - 1), deep(c + N) - deep(c - N))) * gate(deep(c)); }

@compute @workgroup_size(16, 16) fn wash(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) index: u32) {
	let n = vec2i(K.grid); let corner = vec2i(group.xy) * 16; let cell = K.size.x / K.grid.x; let turn = u32(K.tick) & 1;
	for (var t = index; t < 784; t += 256) {
		let i = corner + vec2i(i32(t % 28), i32(t / 28)) - HALO; let j = clamp(i, vec2i(0), n - 1); let a = textureLoad(A, j, 0); let s = textureLoad(sheet, j, 0);
		var u = .94 * textureSampleLevel(A, S, (vec2f(j) + .5 - a.xy) / K.grid, 0).xy;
		var here = a.z + a.w + K.paper.w;
		for (var k = 0u; k < K.count; k++) { let f = touch(K.strokes[k], (vec2f(i) + .5) * cell, s.r, cell); u += K.strokes[k].drag.xy * f.x; here += f.y; }
		if (here > 0) { atomicStore(&busy, 1); }
		let depth = a.z / max(a.w, .001);
		v[t] = pack2x16float(u * gate(depth) * f32(s.a > 0)); w[t] = vec2u(bitcast<u32>(depth), pack2x16unorm(vec2f(s.a, a.w))); p[0][t] = guess[2 * (j.y * n.x + j.x) + i32(turn)] * .9;
	}
	let i = corner + vec2i(l.xy); let inside = all(i < n);
	if (workgroupUniformLoad(&busy) == 0) { // most of a sheet is dry most of the time
		if (inside) { textureStore(newA, i, vec4f(0)); textureStore(newB, i, textureLoad(B, i, 0)); textureStore(newC, i, textureLoad(C, i, 0)); guess[2 * (i.y * n.x + i.x) + 1 - i32(turn)] = 0; }
		return;
	}
	for (var sweep = 0; sweep < 4; sweep++) { // the old pressure is a good guess, so a few sweeps do
		workgroupBarrier();
		let k = u32(sweep & 1); let reach = HALO - 1 - sweep; let side = 16 + 2 * reach;
		for (var t = i32(index); t < side * side; t += 256) {
			let c = at(vec2i(t % side, t / side) - reach);
			p[1 - k][c] = .25 * (p[k][c - 1] + p[k][c + 1] + p[k][c - N] + p[k][c + N] - .5 * (vel(c + 1).x - vel(c - 1).x + vel(c + N).y - vel(c - N).y));
		}
	}
	workgroupBarrier();
	let c = at(vec2i(l.xy)); if (!inside) { return; }
	let own = wet(c); let here = own.x; let open = own.y > 0; let q = vec2f(i) + .5; let h = textureLoad(sheet, i, 0).r;
	let u = flow(c); let raw = textureLoad(B, i, 0); let load = raw / max(own.z, .001); var water = here * own.z; var afloat = raw; var part = own.z;
	var ring = 0.; var high = afloat / 4; var low = textureLoad(C, i, 0) / 4; // what is drawn, averaged a little: a rim is one cell wide, and would show it
	for (var k = 0; k < 8; k++) {
		let o = array<vec2i, 8>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1), vec2i(1, 1), vec2i(-1, 1), vec2i(1, -1), vec2i(-1, -1))[k]; let to = c + o.y * N + o.x; let there = wet(to); let near = clamp(i + o, vec2i(0), n - 1);
		let theirs = textureLoad(B, near, 0); let other = theirs / max(there.z, .001); high += theirs * select(1., 2., k < 4) / 16; low += textureLoad(C, near, 0) * select(1., 2., k < 4) / 16; let both = min(own.z, there.z); // pigment by wet area; the part of the border that is wet on both sides
		// Paper fibres draw water sideways, but it takes a real head to wet dry paper: edges stay put.
		let k1 = select(.2, .8, k < 4) * .055 * (own.y + there.y) * f32(open && there.y > 0); let grow = k1 * there.z * (1 - own.z) * max(there.x - .3, 0);
		let f = k1 * (both * (max(there.x - .01, 0) - max(here - .01, 0)) - own.z * (1 - there.z) * max(here - .3, 0)) + grow;
		part += grow / .3; water += f; afloat += f * select(load / max(here, .02), other / max(there.x, .02), f > 0);
		if (k < 4) { // what the flow takes from one cell it gives to the next, so nothing is made or lost
			let out = clamp(.5 * dot(u + flow(to), vec2f(o)), -.45, .45) * both; water -= out * select(there.x, here, out > 0); afloat -= out * select(other, load, out > 0);
		}
		let far = o * select(2, 3, k < 4); ring += 1 - wet(c + far.y * N + far.x).z;
	}
	let e = 1.5 / K.grid; let uv = q / K.grid; let rough = .25 * (textureSampleLevel(sheet, S, uv + e, 0).r + textureSampleLevel(sheet, S, uv - e, 0).r + textureSampleLevel(sheet, S, uv + vec2f(e.x, -e.y), 0).r + textureSampleLevel(sheet, S, uv + vec2f(-e.x, e.y), 0).r); // wider than a cell, or the edge shows the grid
	for (var k = 0u; k < K.count; k++) { let s = K.strokes[k]; let f = touch(s, q * cell, rough, cell) * f32(open); water += s.brush.y * max(f.x, .05 * f.y); afloat += s.pigment * f.x; high += s.pigment * f.x; part = max(part, f.y); }
	water = clamp(water - .0028 * (1 + 1.125 * ring) * part - 10 * K.dry, 0, 1.6) * f32(open); afloat = max(afloat, vec4f(0)); part = select(select(0, 1e-4, own.z > 2e-4), min(part, 1), water > 0); let depth = water / max(part, .001); // rims dry first; a trace marks what has just dried, for one more step
	// Pigment settles, sooner in the valleys of the paper, and all of it once the water is gone; water on top lifts a little of it again.
	var settled = textureLoad(C, i, 0); let down = afloat * clamp(vec4f(.004, .003, .004, .004) * (1 + vec4f(.9, .2, .35, .5) * (.5 - h) * 1.5) + 1 - smoothstep(0, .04, depth), vec4f(0), vec4f(1)); let up = settled * vec4f(.004, .01, .004, .004) * smoothstep(.04, .5, depth);
	afloat += up - down; settled += down - up;
	let r = hash(q + K.tick * 7.31); textureStore(newA, i, vec4f(u, keep(vec4f(water, part, 0, 0), r).xy)); guess[2 * (i.y * n.x + i.x) + 1 - i32(turn)] = p[0][c]; textureStore(newB, i, keep(afloat, r)); textureStore(newC, i, keep(settled, fract(r * 7.7)));
	var red = vec3f(0); let thick = .12 * max(dot(low, vec4f(1)), 1e-3); let thin = .12 * max(dot(high, vec4f(1)), 1e-3);
	for (var j = 0; j < 3; j++) {
		let k = mat4x4f(K.absorb[j], K.absorb[3 + j], K.absorb[6 + j], K.absorb[9 + j]); let light = stack(k * high, thin, stack(k * low, thick, K.rough[j]));
		red += vec3f(dot(K.rgb[j], light), dot(K.rgb[3 + j], light), dot(K.rgb[6 + j], light));
	}
	textureStore(film, i, vec4f(-log(max(red, vec3f(2e-3)) / K.paper.rgb), water));
}

fn smoothFilm(uv: vec2f) -> vec4f { // cubic B-spline from four samples
	let x = uv * K.grid - .5; let i = floor(x); let f = x - i; let g = 1 - f; let w0 = g * g * g / 6; let w1 = (4 - 6 * f * f + 3 * f * f * f) / 6; let w3 = f * f * f / 6; let w2 = 1 - w0 - w1 - w3;
	let a = w0 + w1; let b = w2 + w3; let s = (i - .5 + w1 / a) / K.grid; let t = (i + 1.5 + w3 / b) / K.grid;
	return a.y * (a.x * textureSampleLevel(shown, S, s, 0) + b.x * textureSampleLevel(shown, S, vec2f(t.x, s.y), 0)) + b.y * (a.x * textureSampleLevel(shown, S, vec2f(s.x, t.y), 0) + b.x * textureSampleLevel(shown, S, t, 0));
}
fn look(at: vec2f) -> vec4f {
	let t = textureLoad(sheet, vec2i(at), 0); let uv = at / vec2f(textureDimensions(sheet)); let slope = t.gb * 2 - 1; let light = normalize(vec3f(-.55, -.55, .62));
	let f = smoothFilm(uv) * t.a; let wet = smoothstep(.02, .35, f.w);
	// Grains sit in the valleys of the paper once the water no longer carries them; wet paper scatters less light.
	var c = K.paper.rgb * exp(-f.rgb * clamp(1 + (.75 - .4 * wet) * (.5 - t.r), .45, 1.8)) * (1 - .06 * wet) * (1 + .07 * (dot(normalize(vec3f(-slope * .35, 1)), light) - light.z) / light.z);
	if (wet > 0) {
		let e = 1 / K.grid; let rise = vec2f(textureSampleLevel(shown, S, uv + vec2f(e.x, 0), 0).w - textureSampleLevel(shown, S, uv - vec2f(e.x, 0), 0).w, textureSampleLevel(shown, S, uv + vec2f(0, e.y), 0).w - textureSampleLevel(shown, S, uv - vec2f(0, e.y), 0).w);
		c += .05 * wet * pow(max(dot(normalize(vec3f(-rise * 3 - slope * .15 * wet, 1)), normalize(light + vec3f(0, 0, 1))), 0), 60);
	}
	c = clamp(c, vec3f(0), vec3f(1)); return vec4f(select(1.055 * pow(max(c, vec3f(1e-9)), vec3f(1 / 2.4)) - .055, c * 12.92, c <= vec3f(.0031308)) + (fract(52.98 * fract(dot(at, vec2f(.0671, .00584)))) - .5) / 255, 1);
}
@compute @workgroup_size(8, 8) fn paint(@builtin(global_invocation_id) i: vec3u) { textureStore(canvas, i.xy, look(vec2f(i.xy) + .5)); }
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1) * 4 - 1, 1 - f32(i >> 1) * 4, 0, 1); }
@fragment fn draw(@builtin(position) at: vec4f) -> @location(0) vec4f { return look(at.xy); }
