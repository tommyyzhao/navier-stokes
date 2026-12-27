struct Look {
	size: vec2f, aspect: f32, tone: f32, // 0 none, 1 neutral, 2 agx
	back: vec4f, // a = 0 transparent
	solid: vec4f, // obstacle colour, a = 0 off
	light: f32, specular: f32, warp: f32, emission: f32,
	padding: f32, refraction: f32, ink: f32, glass: f32,
	veil: vec4f, fringe: vec4f, accent: vec4f, // a = 0 off
	wipe: vec4f, // dye brightness where the veil starts and ends to open; whether it is a picture
	spark: vec4f, // rgb, size in heights
	palette: vec4f, // colours (0 = off), by 0 dye 1 heat 2 speed, range
	colours: array<vec4f, 8>,
	shell: vec4f, // bevel width, scatter, reflection, corner radius (-1 mask, -2 simple glass)
}
@group(0) @binding(6) var<uniform> K: Look;
@group(0) @binding(7) var E: texture_2d<f32>; // at canvas resolution: r fluid, g obstacle, b fluid blurred
@group(0) @binding(8) var B: texture_2d<f32>; // glow, rays in a
@group(0) @binding(9) var H: texture_2d<f32>; // picture or HTML under the dye, premultiplied
@group(0) @binding(10) var U: texture_2d<f32>; // picture on the veil, premultiplied
@group(0) @binding(13) var next: texture_storage_2d<rgba16float, write>; // dye for the next frame
@group(1) @binding(0) var canvas: texture_storage_2d<CANVAS, write>;

override GLASS = false; override PALETTE = false; override SHADE = false; override PICTURE = false; override VEIL = false;
override INK = false; override BLOOM = false; override RAYS = false; override TONE = false;

struct Corner { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn corner(@builtin(vertex_index) i: u32) -> Corner {
	let q = vec2f(f32(i & 1) * 2, f32(i >> 1) * 2);
	return Corner(vec4f(q.x * 2 - 1, 1 - q.y * 2, 0, 1), q);
}
// ---- marbled start: folded noise picks a colour from the palette held in splats
fn folds(q: vec2f, z: f32) -> f32 {
	var s = 0.; var a = .5; var r = q;
	for (var i = 0; i < 4; i++) { s += a * noise1(r, z + f32(i)); r = mat2x2f(.8, -.6, .6, .8) * r * 2.02 + 7.3; a *= .5; }
	return s;
}
@fragment fn fill(v: Corner) -> @location(0) vec4f {
	let z = P.noise.w; let q = v.uv * vec2f(P.aspect, 1) / P.fill.y;
	let warp = vec2f(folds(q, z), folds(q + 5.2, z + 9)); let t = folds(q + 2.2 * warp, z + 19);
	let n = f32(P.count) - 1; let x = clamp(.5 + t * 1.1, 0, 1) * n; let i = min(floor(x), max(n - 1, 0));
	let c = mix(splats[u32(i)].c, splats[u32(min(i + 1, n))].c, smoothstep(.3, .7, x - i));
	return vec4f(c, P.ceiling * (.4 + .5 * t));
}
@fragment fn copy(v: Corner) -> @location(0) vec4f { return textureSampleLevel(D, S, v.uv, 0); }

// ---- the look
fn hdr(c: vec3f) -> vec3f { return toLinear(min(c, vec3f(1))) * max(1, top(c)); }
fn neutral(x: vec3f) -> vec3f { // Khronos PBR Neutral without the toe: colours below the shoulder pass unchanged
	let m = top(x);
	if (m < .76) { return x; }
	let q = 1 - .0576 / (m - .52); return mix(x * q / m, vec3f(q), 1 - 1 / (.15 * (m - q) + 1));
}
fn agx(x: vec3f) -> vec3f {
	let i = mat3x3f(.842479062, .042328242, .042375655, .0784336, .878468636, .0784336, .079223745, .079166127, .879142974);
	let o = mat3x3f(1.19687900, -.052896852, -.052971636, -.098020881, 1.15190313, -.098043450, -.099029744, -.098961177, 1.15107367);
	let v = (clamp(log2(i * max(x, vec3f(1e-10))), vec3f(-12.47393), vec3f(4.026069)) + 12.47393) / 16.499999;
	let a = v * v; let b = a * a;
	return pow(clamp(o * (15.5 * b * a - 40.14 * b * v + 31.96 * b - 6.868 * a * v + .4298 * a + .1191 * v - .00232), vec3f(0), vec3f(1)), vec3f(2.2));
}
fn tone(c: vec3f) -> vec3f {
	// Emission and its bloom are already linear radiance, including colour above white.
	let x = select(hdr(c), c, EMISSION && K.emission > 0);
	return toSrgb(select(agx(x), neutral(x), K.tone == 1));
}
fn slope(uv: vec2f, reach: f32) -> vec2f { // of dye thickness; reach in dye texels
	let e = reach / P.dye;
	return vec2f(seen(uv + vec2f(e.x, 0)).a - seen(uv - vec2f(e.x, 0)).a, seen(uv + vec2f(0, e.y)).a - seen(uv - vec2f(0, e.y)).a) / (2 * e * vec2f(P.aspect, 1));
}
const KEY = vec3f(-.3041, -.3910, .8689);
fn ramp(x: vec4f, uv: vec2f) -> vec3f {
	let s = vec3f(top(x.rgb), x.a, length(vel(uv * P.grid)))[u32(K.palette.y)];
	let t = clamp((s - K.palette.z) / (K.palette.w - K.palette.z), 0, 1) * (K.palette.x - 1); let i = u32(t);
	return mix(K.colours[i].rgb, K.colours[min(i + 1, u32(K.palette.x) - 1)].rgb, fract(t));
}
// x is the dye at uv and g the slope of its thickness; shine is light the glass adds.
fn look(at: vec2f, uv: vec2f, x: vec4f, g: vec2f, cover: vec4f, shine: vec2f) -> vec4f {
	let k = vec2f(P.aspect, 1); var c = select(x.rgb, vec3f(0), WARP);
	if (EMISSION && K.emission > 0) { c = emitted(x); }
	if (PALETTE) { c = ramp(x, uv); }
	if (SHADE) {
		let n = normalize(vec3f(-g, 1)); let lit = max(dot(n, KEY), 0); c *= 1 - K.light + K.light * lit;
		if (K.specular > 0) { c = toSrgb(hdr(c) + K.specular * .11 * pow(max(dot(n, normalize(KEY + vec3f(0, 0, 1))), 0), 128) * lit * (1 - exp(-x.a / .06))); }
	}
	// What lies under the dye, premultiplied. It fills the shape only; solids sit on top of it.
	var under = vec4f(K.back.rgb, 1) * K.back.a;
	if (PICTURE) {
		var q = uv; if (WARP) { q -= x.xy * K.warp / k; q = 1 - abs(1 - abs(q)); } // mirrored past its edges
		if (K.refraction > 0) { q -= normalize(vec3f(-slope(uv, 5), 1)).xy * smoothstep(0, .02, x.a) * K.refraction * .08 / k; } // a wide slope, or fine dye shreds the picture
		under = textureSampleLevel(H, S, q, 0);
	}
	if (VEIL) { // the dye is not drawn; it wipes the veil away
		let t = smoothstep(K.wipe.x, K.wipe.y, top(x.rgb)); var v = K.veil; if (K.wipe.z > 0 && t < 1) { let p = textureSampleLevel(U, S, uv, 0); v = p + v * (1 - p.a); }
		if (K.fringe.a > 0) { v = mix(v, vec4f(K.fringe.rgb, 1), smoothstep(0, .15, t)); } if (K.accent.a > 0) { v = mix(v, vec4f(K.accent.rgb, 1), smoothstep(.15, .4, t)); }
		under = mix(v, under, t); c = vec3f(0);
	}
	if (MASK) { under *= min(cover.r + cover.g, 1); }
	var a = under.a;
	if (INK && K.ink > 0) { // dye holds absorbance; where nothing is underneath, look right over white
		let t = exp(-c * cover.r); let dark = 1 - min(t.r, min(t.g, t.b));
		c = under.rgb * t + (1 - under.a) * (t - 1 + dark); a += (1 - a) * dark;
	} else if (VEIL) { c = under.rgb; } else {
		if (BLOOM || RAYS) { let b = textureSampleLevel(B, S, uv, 0); if (BLOOM) { c += b.rgb; } if (RAYS) { c *= b.a; } }
		c = max(c, vec3f(0)); if (TONE && K.tone > 0) { c = tone(c); } else if (EMISSION && K.emission > 0) { c = toSrgb(c); } c = min(c, vec3f(1)) * cover.r; // the edge last, or bright dye would have a jagged one
		let own = min(top(c), 1); if (P.fill.x < 0) { c += under.rgb * (1 - own); } a = max(a, own);
	}
	// Exposure halves each second. Thin folds emerge first. At rest the
	// original fill is preserved, including over a light page.
	if (MARBLED && P.fill.x > 0) {
		let show = exp(-P.fill.x * (.52 + 4 * x.a));
		c = mix(under.rgb, c, show); a = mix(under.a, a, show);
	}
	if (MASK && K.solid.a > 0) { c = mix(c, K.solid.rgb, cover.g); a = max(a, cover.g); }
	if (GLASS) {
		// Put the reflections over the premultiplied liquid. The label stays in the DOM.
		let light = shine.x * cover.r;
		c = c * (1 - shine.y) + light * select(vec3f(.91, .96, 1), vec3f(1), K.shell.w == -2);
		a = min(max(a, light), 1);
	}
	let d = fract(52.9829189 * fract(dot(at, vec2f(.06711056, .00583715)))) - .5; // one LSB of dither hides banding
	return vec4f(clamp(c + d / 255 * a, vec3f(0), vec3f(a)), a);
}

// Moves the dye and paints it in one go, when the canvas has as many pixels as the dye.
struct Both { @location(0) colour: vec4f, @location(1) dye: vec4f }
fn moveAndLook(at: vec2f) -> Both {
	let uv = at / P.dye; let m = moved(uv, vec2i(at)); var g = vec2f(0);
	if (SHADE) { let a = textureGather(3, D, S, m.source); g = vec2f(a.y + a.z - a.x - a.w, a.x + a.y - a.z - a.w) * .5 * P.dye.y; }
	return Both(look(at, uv, m.x, g, vec4f(1, 0, 0, 0), vec2f(0)), half(m.x, vec2u(at)));
}
// How finely the marbling is folded at a place, as a power of two. Where two streams meet that is a lot within one cell of the field that carries it,
// and every cell would show as a dot, so there a coarser copy of the marbling is looked up.
fn folded(uv: vec2f) -> f32 {
	if (!MARBLED) { return 0; } let e = .5 / vec2f(textureDimensions(carried)); let x = vec2f(e.x, 0); let y = vec2f(0, e.y);
	let a = textureSampleLevel(carried, S, uv + x, 0).xy - textureSampleLevel(carried, S, uv - x, 0).xy; let b = textureSampleLevel(carried, S, uv + y, 0).xy - textureSampleLevel(carried, S, uv - y, 0).xy;
	return log2(max(1, max(length(vec2f(1, 0) - a / (2 * e.x * P.aspect)), length(vec2f(0, 1) - b / (2 * e.y)))));
}
fn justLook(at: vec2f) -> vec4f {
	var uv = at / K.size; var cover = vec4f(1, 0, 0, 0); if (MASK || GLASS) { cover = textureLoad(E, vec2i(at), 0); }
	// The space outside the mask has neither a surface nor a solid to light.
	if (MASK && cover.r + cover.g == 0) { return vec4f(0); }
	var shine = vec2f(0); let size = min(K.size.x, K.size.y);
	if (GLASS && (K.glass > 0 || K.shell.x > 0)) {
		var m: vec2f; var d: f32;
		if (K.shell.w >= 0) {
			// Analytic distance keeps the straight sides of a flush pill just as
			// sharp as the caps. A clamped texture cannot see beyond that edge.
			let r = K.shell.w * K.size.y; let p = at - K.size * .5; let q = abs(p) - K.size * .5 + r;
			let outside = max(q, vec2f(0)); let l = length(outside);
			d = r - l - min(max(q.x, q.y), 0);
			m = sign(p) * select(select(vec2f(0, 1), vec2f(1, 0), q.x > q.y), outside / max(l, .001), l > 0);
		} else {
			let e = 2 / K.size;
			let rim = vec2f(textureSampleLevel(E, S, uv - vec2f(e.x, 0), 0).b - textureSampleLevel(E, S, uv + vec2f(e.x, 0), 0).b,
				textureSampleLevel(E, S, uv - vec2f(0, e.y), 0).b - textureSampleLevel(E, S, uv + vec2f(0, e.y), 0).b);
			let normal = normalize(vec3f(rim * (.015 * K.size.y), 1));
			m = normal.xy / max(length(normal.xy), .001);
			d = (cover.b - .5) * .19 * K.size.y;
			if (K.shell.w == -2) {
				uv -= normal.xy * .12 * K.glass / vec2f(P.aspect, 1);
				shine.x = K.glass * (pow(max(dot(normal, normalize(KEY + vec3f(0, 0, 1))), 0), 90) * .5 * smoothstep(.02, .2, length(normal.xy)) + .35 * pow(1 - normal.z, 2));
			}
		}
		if (K.shell.x > 0) {
			let width = max(1., size * K.shell.x); let t = max(0., d / width);
			let bend = max(1 - t, 0.);
			uv -= m * width * K.glass * bend * (1 + bend) / K.size;
			// A dark contact edge separates a pair of reflected strips. The
			// inner surface catches the light opposite the outside surface.
			let key = dot(m, vec2f(-.65, -.76)); let a = .5 + .5 * key;
			let bands = (vec2f(t) - vec2f(.31, .79)) * vec2f(5., 6.5);
			let glints = dot(exp(-bands * bands), vec2f(.19 + .83 * a, .48 - .37 * a));
			let light = K.shell.z * (glints + .17 * a * exp(-t * .78));
			shine = vec2f(light, light + (1 - light) * .68 * bend);
		}
	}
	var g = vec2f(0); let level = max(folded(uv), log2(max(1., K.shell.y * min(P.dye.x, P.dye.y) * 1.3))); if (SHADE) { g = slope(uv, 1) * smoothstep(2.8, 1, level); }
	var dye = seenAt(uv, level);
	if (GLASS && K.shell.y > 0) {
		// Scatter only the liquid, before the sharp surface reflections.
		let e = size * K.shell.y / K.size;
		let u = e * vec2f(.91, .41); let v = e * vec2f(-.41, .91);
		dye = (2 * dye + seenAt(uv + u, level) + seenAt(uv - u, level) + seenAt(uv + v, level) + seenAt(uv - v, level)) / 6;
	}
	return look(at, uv, dye, g, cover, shine);
}
// Large canvases are drawn: the GPU compresses what it draws, and can start the next frame meanwhile. Small ones are
// written from the page's one compute pass, because a render pass of their own would cost more than their pixels.
@fragment fn both(v: Corner) -> Both { return moveAndLook(v.at.xy); }
@fragment fn paint(v: Corner) -> @location(0) vec4f { return justLook(v.at.xy); }
@compute @workgroup_size(8, 8) fn bothSmall(@builtin(global_invocation_id) i: vec3u) {
	if (any(vec2f(i.xy) >= P.dye)) { return; } let b = moveAndLook(vec2f(i.xy) + .5); textureStore(next, i.xy, b.dye); textureStore(canvas, i.xy, b.colour);
}
@compute @workgroup_size(8, 8) fn paintSmall(@builtin(global_invocation_id) i: vec3u) { textureStore(canvas, i.xy, justLook(vec2f(i.xy) + .5)); }

// ---- sparks: quads stretched along the flow
struct Glint { @builtin(position) at: vec4f, @location(0) q: vec2f, @location(1) a: f32 }
@vertex fn spark(@builtin(vertex_index) i: u32, @location(0) x: vec4f) -> Glint {
	let q = vec2f(f32(i & 1), f32(i >> 1)) * 2 - 1; let v = vel(x.xy * P.grid);
	let along = select(vec2f(1, 0), v / max(length(v), 1e-6), length(v) > 1e-3);
	let size = max(K.spark.a, 1 / K.size.y); let r = q * size * vec2f(1 + min(x.w * 3, 6), 1);
	let uv = x.xy + (along * r.x + vec2f(-along.y, along.x) * r.y) / vec2f(P.aspect, 1);
	return Glint(vec4f(uv.x * 2 - 1, 1 - uv.y * 2, 0, 1), q, sin(3.14159 * clamp(x.z, 0, 1)) * min(1, .15 + x.w * 2));
}
@fragment fn glint(v: Glint) -> @location(0) vec4f {
	let a = v.a * smoothstep(1, .2, length(v.q)); return vec4f(K.spark.rgb * a, a * top(K.spark.rgb));
}
