// Space: uv is 0..1 with the origin top-left, y down (as in the DOM). Lengths are canvas heights,
// velocities are heights per second, so nothing depends on grid size.
// Grid: staggered. Texel (i,j) of V holds u on the LEFT face and v on the TOP face of cell (i,j) in xy, and the
// velocity at the middle of the cell in zw. V is one texel larger than the grid so the right and bottom faces exist too.

struct Params {
	grid: vec2f, dye: vec2f,
	dt: f32, aspect: f32, drag: f32, fade: f32,
	swirl: f32, nu: f32, cool: f32, sharp: f32, // nu: reach of viscosity in one step, cells
	accel: vec2f, buoyancy: f32, life: f32, // life of sparks, seconds
	noise: vec4f, // acceleration, scale, correlation time, seed
	drift: f32, time: f32, count: u32, hold: f32, // hold: share of its fading that dye is spared where it sticks
	open: vec4f, edgeWidth: vec4f, edgeKeep: vec4f, // left, right, top, bottom; keep is per step
	bloom: vec3f, rays: f32, // threshold, knee, strength
	wind: vec2f, ceiling: f32, soak: f32, // ceiling of dye alpha; soak: extra dye taken up where it sticks
	fill: vec4f, // exposure (-1 when disabled), scale, stir, share of the folds that is left after a step
	wet: vec4f, // corners of the box new dye lands in, uv
}
struct Splat {
	a: vec2f, b: vec2f, // capsule in uv
	v: vec2f, vk: f32, r: f32, // velocity, blend rate (0 = add), Gaussian radius in heights
	c: vec3f, ck: f32, // colour, blend rate (0 = add)
	h: f32, hk: f32, parabolic: f32, solid: f32, // dye alpha: heat, or thickness when there is no heat; whether it is a body with an edge
}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var S: sampler;
@group(0) @binding(2) var V: texture_2d<f32>;
@group(0) @binding(3) var D: texture_2d<f32>;
@group(0) @binding(4) var C: texture_2d<f32>; // at dye resolution: r where fluid may be, g where dye sticks
@group(0) @binding(5) var<uniform> splats: array<Splat, 64>;
@group(0) @binding(19) var carried: texture_2d<f32>; // how far what is at a place has been carried, in heights
@group(0) @binding(20) var marbling: texture_2d<f32>; // the marbling as it was before anything moved

// ---- velocity at any place, in cells
fn vel(q: vec2f) -> vec2f { return textureSampleLevel(V, S, clamp(q, vec2f(.5), P.grid - .5) / (P.grid + 1), 0).zw; }
fn back(q: vec2f) -> vec2f { // where the fluid at q was one step ago; a single Euler step spirals vortices outwards
	let k = P.dt * P.grid.y; return q - k * vel(q - .5 * k * vel(q));
}

fn splatWeight(s: Splat, uv: vec2f) -> f32 {
	let k = vec2f(P.aspect, 1); let q = (uv - s.a) * k; let l = (s.b - s.a) * k;
	let t = clamp(dot(q, l) / max(dot(l, l), 1e-9), 0, 1);
	let d = q - l * t; let e = 2 * t - 1;
	if (dot(d, d) > 14 * s.r * s.r) { return 0; } // under a millionth
	if (s.solid > 0) { let e = 1.5 / P.grid.y; return smoothstep(s.r + e, s.r - e, length(d)); }
	return exp(-dot(d, d) / (s.r * s.r)) * select(1., 1 - e * e, s.parabolic > 0);
}
fn mixIn(x: vec3f, value: vec3f, k: f32, g: f32) -> vec3f { return select(x + g * value, mix(x, value, 1 - exp(-k * g)), k > 0); }
fn nearEdge(uv: vec2f) -> vec4f { // 1 on each edge, 0 past its band
	return 1 - smoothstep(vec4f(0), max(P.edgeWidth, vec4f(1e-4)), vec4f(uv.x, 1 - uv.x, uv.y, 1 - uv.y));
}
fn hash(q: vec3f) -> f32 { var x = fract(q * .1031); x += dot(x, x.zyx + 31.32); return fract((x.x + x.y) * x.z) * 2 - 1; }
fn noise1(q: vec2f, z: f32) -> f32 {
	let i = floor(q); let f = fract(q); let s = f * f * (3 - 2 * f);
	return mix(mix(hash(vec3f(i, z)), hash(vec3f(i + vec2f(1, 0), z)), s.x), mix(hash(vec3f(i + vec2f(0, 1), z)), hash(vec3f(i + 1, z)), s.x), s.y);
}
// A 16-bit texture cuts off what does not fit, so dye and motion would leak away, 60 times a second. Rounding would hold on to dye that fades slowly.
// Going up or down by chance is right on average, and leaves alone what already fits.
fn half(x: vec4f, i: vec2u) -> vec4f { let r = ((i.x * 1664525 + i.y * 1013904223) ^ bitcast<u32>(P.time * 1.7)) * 2654435769; return bitcast<vec4f>((bitcast<vec4u>(x) + (r >> 19)) & vec4u(0xffffe000)); }
fn top(c: vec3f) -> f32 { return max(c.r, max(c.g, c.b)); }
fn toLinear(c: vec3f) -> vec3f { return select(pow((c + .055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(.04045)); }
fn toSrgb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(1e-9)), vec3f(1 / 2.4)) - .055, max(c, vec3f(0)) * 12.92, c <= vec3f(.0031308)); }

// Parts a look does not use are compiled out: drivers run both sides of these branches otherwise, at 3 to 4 times the cost.
override MASK = false; override SHARP = false; override STICK = false; override DRAIN = false; override WARP = false; // with WARP the dye is a pull, in heights to the right and down, and can be negative
fn dye(uv: vec2f) -> vec4f { return textureSampleLevel(D, S, uv, 0); }
// Marbling is looked up where it came from. Moving its colours instead would blend them, and after a while of stirring all of it is one brown.
override MARBLED = false;
fn seenAt(uv: vec2f, level: f32) -> vec4f { // painted dye and the marbling below it, or a coarser copy of that
	let x = dye(uv); if (!MARBLED) { return x; }
	let q = uv - textureSampleLevel(carried, S, uv, 0).xy / vec2f(P.aspect, 1); return x + textureSampleLevel(marbling, S, 1 - abs(1 - abs(q)), level); // mirrored past the edges
}
fn seen(uv: vec2f) -> vec4f { return seenAt(uv, 0); }

// Thermal emission is light, never more dye. Glow and paint see the same excitation, with no extra pass.
// Normalised T = (1 + 5 * heat) / 6. A Boltzmann factor exp(5 * (1 - 1/T)) keeps cool filaments
// visible after mixing. This is an artistic response curve, not a calibrated emission spectrum.
override EMISSION = false;
fn emitted(x: vec4f) -> vec3f {
	if (!EMISSION) { return x.rgb; }
	let h = clamp(x.a, 0, 1);
	return x.rgb * exp(25 * (h - 1) / (1 + 5 * h));
}

// ---- moving the dye: advect, inject, fade
fn cubic(D: texture_2d<f32>, q: vec2f) -> vec4f { // Catmull-Rom clamped to the four donors: crisp, cannot ring
	let t = vec2f(textureDimensions(D)); let x = q * t - .5; let i = floor(x); let f = x - i; let s = 1 / t;
	let w0 = f * (-.5 + f * (1 - .5 * f)); let w1 = 1 + f * f * (-2.5 + 1.5 * f);
	let w2 = f * (.5 + f * (2 - 1.5 * f)); let w3 = f * f * (-.5 + .5 * f);
	let m = w1 + w2; let c0 = (i - .5) * s; let c1 = (i + .5 + w2 / m) * s; let c2 = (i + 2.5) * s;
	let r = (textureSampleLevel(D, S, vec2f(c1.x, c0.y), 0) * m.x * w0.y + textureSampleLevel(D, S, vec2f(c0.x, c1.y), 0) * w0.x * m.y + textureSampleLevel(D, S, c1, 0) * m.x * m.y
		+ textureSampleLevel(D, S, vec2f(c2.x, c1.y), 0) * w3.x * m.y + textureSampleLevel(D, S, vec2f(c1.x, c2.y), 0) * m.x * w3.y) / (m.x * m.y + m.x * (w0.y + w3.y) + m.y * (w0.x + w3.x));
	let j = vec2i(i); let e = vec2i(t) - 1;
	let a = textureLoad(D, clamp(j, vec2i(0), e), 0); let b = textureLoad(D, clamp(j + vec2i(1, 0), vec2i(0), e), 0);
	let c = textureLoad(D, clamp(j + vec2i(0, 1), vec2i(0), e), 0); let d = textureLoad(D, clamp(j + 1, vec2i(0), e), 0);
	return clamp(r, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
struct Moved { x: vec4f, source: vec2f }
fn moved(uv: vec2f, i: vec2i) -> Moved {
	var cover = 1.; var grip = 0.;
	if (MASK || STICK) { let c = textureLoad(C, i, 0); if (MASK) { cover = c.r; } if (STICK) { grip = c.g; } }
	if (cover <= 0) { return Moved(vec4f(0), uv); }
	var q = back(uv * P.grid) / P.grid; if (STICK) { q = mix(q, uv, grip); } // the flow does not move dye that clings
	if (MASK && textureSampleLevel(C, S, q, 0).r < .5) { q = uv; } // never pull emptiness out of a wall
	var x = dye(q); if (SHARP && P.sharp > 0) { x = mix(x, cubic(D, q), P.sharp); }
	x /= 1 + vec4f(vec3f(P.fade), P.cool) * P.dt * (1 - grip * P.hold);
	if (STICK) { x *= min(1, (.15 + grip) / (.15 + textureSampleLevel(C, S, q, 0).g)); } // dye piles up there, and would flood the rest when stirred. A ratio, so the size of a step does not show
	if (all(uv > P.wet.xy) && all(uv < P.wet.zw)) { for (var k = 0u; k < P.count; k++) { // looking at every splat from every pixel would cost more than the rest
		let s = splats[k]; var a = splatWeight(s, uv); if (a == 0) { continue; } a *= 1 + grip * P.soak;
		x = vec4f(mixIn(x.rgb, s.c, s.ck, a), mixIn(x.aaa, vec3f(s.h), s.hk, a).x);
	} }
	if (DRAIN) { let keep = mix(vec4f(1), P.edgeKeep, nearEdge(uv)); x *= keep.x * keep.y * keep.z * keep.w; }
	return Moved(clamp(x * smoothstep(0, .5, cover), vec4f(vec3f(select(0., -1000., WARP)), 0), vec4f(vec3f(1000), P.ceiling)), q);
}
