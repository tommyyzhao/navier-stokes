struct Body { box: vec4f, a: vec4f, b: vec4f, more: vec4f, lean: vec4f, bend: vec4f, last: vec4f } // centre, half size; ripples; corner radius, extra size, focus, spare; how a dragged body is out of shape, see soft.ts
struct Drop { at: vec4f, v: vec4f } // place, radius, bridge; velocity, mercury
struct Look {
	size: vec2f, density: f32, dark: f32, // CSS pixels; canvas pixels per CSS pixel
	accent: vec4f, light: vec4f, // where the pointer bends the light, whether there is a label, bridge between bodies
	bodies: u32, drops: u32, sway: vec2f, // how far the label has moved
	lens: vec4f, scene: vec4f, // rim width, bend, fringes; place of the picture behind
	body: array<Body, 12>, drop: array<Drop, 12>,
}
@group(0) @binding(0) var<uniform> K: Look;
@group(0) @binding(1) var S: sampler;
@group(0) @binding(2) var inner: texture_2d<f32>; // dye of the fluid inside
@group(0) @binding(3) var label: texture_2d<f32>; // r the text, g the same blurred
@group(0) @binding(4) var scene: texture_2d<f32>; // what clear glass bends
@group(1) @binding(0) var canvas: texture_storage_2d<CANVAS, write>;
override LOOK = 0; // 0 glass, 1 mercury, 2 gel, 3 fluid, 4 clear glass
override SOFT = false; override DYE = false; // whether bodies are dragged about; whether a fluid moves inside

// Every shape gives its distance in x and which way is out in yz, so nothing is evaluated twice for a slope.
fn blend(a: vec3f, b: vec3f, k: f32) -> vec3f { // smooth minimum: bridges shapes closer than k/3
	let h = max(k - abs(a.x - b.x), 0) / max(k, 1e-4); let near = select(b, a, a.x < b.x); let far = select(a, b, a.x < b.x);
	return vec3f(near.x - h * h * h * k / 6, mix(near.yz, far.yz, .5 * h * h));
}
struct Rest { q: vec2f, x: vec2f, y: vec2f } // a place in the body at rest, and what a step sideways and a step down there became
fn rest(p: vec2f, b: Body) -> Rest {
	let k = p - b.box.xy; if (!SOFT) { return Rest(k, vec2f(1, 0), vec2f(0, 1)); }
	let one = 1 / b.box.zw; let far = vec2f(1.3); var q = k; var u = vec2f(0);
	for (var i = 0; i < 5; i++) { u = clamp(q * one, -far, far); q = k - (b.lean.xy * u.x + b.lean.zw * u.y + b.bend.xy * u.x * u.y + b.bend.zw * (u.x * u.x - 1. / 3) + b.last.xy * (u.y * u.y - 1. / 3)); }
	let near = select(vec2f(0), one, abs(q * one) < far); // further out nothing is bent any more
	return Rest(q, vec2f(1, 0) + (b.lean.xy + b.bend.xy * u.y + 2 * b.bend.zw * u.x) * near.x, vec2f(0, 1) + (b.lean.zw + b.bend.xy * u.x + 2 * b.last.xy * u.y) * near.y);
}
fn solid(p: vec2f, b: Body) -> vec3f {
	if (SOFT) { // most of a wide canvas is nowhere near, however far the body leans
		let e = abs(p - b.box.xy) - b.box.zw - .4 * min(b.box.z, b.box.w) - 1.7 * (abs(b.lean.xy) + abs(b.lean.zw) + abs(b.bend.xy) + abs(b.bend.zw) + abs(b.last.xy)); let far = max(e.x, e.y);
		if (far > 60) { return vec3f(far, 0, 1); }
	}
	let now = rest(p, b); let q = now.q; let s = select(vec2f(-1), vec2f(1), q >= vec2f(0)); let r = b.more.x; let e = abs(q) - b.box.zw + r; var d = vec3f(0);
	if (e.x > 0 && e.y > 0) { let l = length(e); d = vec3f(l - r, s * e / l); } else if (e.x > e.y) { d = vec3f(e.x - r, s.x, 0); } else { d = vec3f(e.y - r, 0, s.y); }
	// Ripples run around the outline: powers of a unit vector give cos and sin of its multiples without trigonometry.
	let R = min(b.box.z, b.box.w); let u = vec2f(q.x * b.box.w / b.box.z, q.y); let l = length(u); let z = select(vec2f(1, 0), u / l, l > 1e-4);
	let z2 = vec2f(z.x * z.x - z.y * z.y, 2 * z.x * z.y); let z3 = vec2f(z2.x * z.x - z2.y * z.y, z2.x * z.y + z2.y * z.x);
	let z4 = vec2f(z2.x * z2.x - z2.y * z2.y, 2 * z2.x * z2.y); let z5 = vec2f(z4.x * z.x - z4.y * z.y, z4.x * z.y + z4.y * z.x);
	d.x -= smoothstep(0, max(R * .32, 4), l) * R * (dot(b.a, vec4f(z2.x, z3.x, z4.x, z5.x)) + dot(b.b, vec4f(z2.y, z3.y, z4.y, z5.y))) + b.more.y;
	if (SOFT) { // slopes turn with the body, and distances grow and shrink with it
		let g = vec2f(now.y.y * d.y - now.x.y * d.z, now.x.x * d.z - now.y.x * d.y) / max(now.x.x * now.y.y - now.x.y * now.y.x, .15); let l = max(length(g), .3);
		d = vec3f(d.x / l, g / l);
	}
	return d;
}
fn tear(p: vec2f, o: Drop) -> vec3f { // round at rest, trailing a tail when fast
	// A detached bead rounds up on its own capillary time scale. Do not
	// stretch the small mercury satellites into streaks just because they fly.
	let speed = length(o.v.xy); let s = smoothstep(24, 760, speed) * mix(1., .35 * smoothstep(0, 6, o.at.z), o.v.z); let tail = -o.v.xy / max(speed, 1e-3) * o.at.z * 1.6 * s; let q = p - o.at.xy;
	let t = clamp(dot(q, tail) / max(dot(tail, tail), 1e-4), 0, 1); let e = q - tail * t; let l = max(length(e), 1e-4);
	return vec3f(l - o.at.z * mix(1 - .14 * s, 1 - .78 * s, t), e / max(l, o.at.z * .7)); // flat on top, or its middle shows as a crease
}
fn field(p: vec2f) -> vec3f {
	var d = vec3f(1e4, 0, 1);
	for (var i = 0u; i < K.bodies; i++) { d = blend(d, solid(p, K.body[i]), K.light.w); }
	for (var i = 0u; i < K.drops; i++) {
		let o = K.drop[i]; let e = tear(p, o);
		if (o.at.w < 0) { let c = blend(-d, e, -o.at.w); d = -c; } else { d = blend(d, e, o.at.w); }
	}
	return d;
}
fn studio(r: vec3f) -> vec3f { // a bright room with a dark horizon: what liquid metal and glass reflect. y points up here
	let mid = mix(vec3f(.74, .78, .84), vec3f(.26, .3, .38), K.dark); let y = clamp(r.y + .24, -1, 1); // flat metal reflects the bright side
	var c = select(mix(mid * .56, mix(vec3f(.86, .83, .78), vec3f(.32, .35, .42), K.dark), pow(max(-y, 0), .75)), mix(mid, mix(vec3f(.97, .985, 1.02), vec3f(.78, .85, .96), K.dark), pow(max(y, 0), .65)), y > 0);
	let h = (y + .06) / .17; c = mix(c, mix(vec3f(.11, .13, .17), vec3f(.04, .05, .08), K.dark), .86 * exp(-h * h));
	let a = (r.x + .26 - K.light.x * .22) * 1.45; let b = (r.x - .52) * 2.1; let key = max(dot(r, normalize(vec3f(-.34 + K.light.x * .28, .68 + K.light.y * .18, .65))), 0);
	return c + vec3f(1.06, 1.05, 1.03) * (.62 * smoothstep(.16, .62, y) * exp(-a * a) + .85 * pow(key, 22)) + vec3f(.82, .9, 1.02) * .28 * smoothstep(-.55, -.18, y) * exp(-b * b);
}
fn behind(p: vec2f) -> vec3f { return textureSampleLevel(scene, S, clamp((p - K.scene.xy) / K.scene.zw, vec2f(0), vec2f(1)), 0).rgb; }
fn snell(t: f32) -> f32 { // how far a round rim bends light inwards, by depth into it, 0..1: glass.ts has the same curve
	let x = 1 - max(t, .004); let h = pow(1 - x * x * x * x, .25); let a = atan(pow(x / h, 3)); return tan(a - asin(sin(a) / 1.5)) * (.6 + h) / .97694;
}
fn over(a: vec4f, b: vec4f) -> vec4f { return a + b * (1 - a.a); }

fn look(at: vec2f) -> vec4f {
	let p = at / K.density; let f = field(p); let d = f.x; let clear = LOOK == 4; let soft = select(mix(9.5, 12, K.dark), 15, clear);
	if (d > soft * 2.2) { return vec4f(0); }
	let aa = .75 / K.density; let inside = smoothstep(aa, -aa, d);
	var focus = 0.; var R = 1e3; var near = 1e4; var home = vec4f(0); var mine = 0u;
	for (var i = 0u; i < K.bodies; i++) { let b = K.body[i]; let e = max(abs(p.x - b.box.x) - b.box.z, abs(p.y - b.box.y) - b.box.w); if (e < near) { near = e; R = min(b.box.z, b.box.w); focus = b.more.z; home = b.box; mine = i; } }
	// The shadow falls 3 px down; a first-order step from here is all a blur needs.
	let below = d - select(3.2, 8, clear) * f.z; let shade = exp(-max(below, 0) / soft) * smoothstep(soft * 2.2, -1.5, below) * select(mix(select(.14, .24, LOOK == 1), select(.34, .44, LOOK == 1), K.dark), .4, clear) * (1 - inside);
	var under = vec4f(mix(vec3f(.12, .1, .08), vec3f(0, 0, .02), K.dark) * shade, shade);
	if (focus > 0) { let ring = smoothstep(aa, -aa, abs(d - 3) - 1.05) * .92; under = over(vec4f(mix(vec3f(.14, .44, .95), vec3f(.46, .74, 1), K.dark) * ring, ring), under); }
	if (inside <= 0) { return under; }

	let g = vec2f(f.y, -f.z); let depth = max(-d, 0); let rim = 1 - clamp(depth / clamp(R * .64, 5, 24), 0, 1);
	var n = normalize(vec3f(g * (pow(rim, 1.32) * 1.28 + .14 * (1 - smoothstep(0, R * .9, depth))), 1));
	let key = normalize(normalize(vec3f(-.36 + K.light.x * .35, .68 + K.light.y * .25, .66)) + vec3f(0, 0, 1)); let fill = normalize(normalize(vec3f(.48, -.66, .56)) + vec3f(0, 0, 1));
	let fresnel = .04 + .96 * pow(max(1 - n.z, 0), 3.3); let dome = sqrt(1 - pow(1 - clamp(depth / R, 0, 1), 2)); let accent = K.accent.rgb;
	let lip = pow(rim, 2.2) * smoothstep(-.12, .89, dot(g, vec2f(-.41, .87))); let edge = smoothstep(2.4, 0, depth);
	var cavity = 0.;
	if (LOOK == 1) {
		// Detached drops have their own radius of curvature. Flatten the crown
		// on a constrained pill so its horizon falls below the lettering.
		for (var i = 0u; i < K.drops; i++) {
			let o = K.drop[i].at; let gap = distance(p, o.xy) - o.z;
			if (o.w >= 0 && gap < near) { R = max(o.z, .01); near = gap; }
		}
		let q = pow(1 - clamp(depth / R, 0, 1), mix(1., 1.75, smoothstep(6, 18, R)));
		n = normalize(vec3f(g * q, sqrt(max(.012, 1 - q * q))));
	}
	if (LOOK == 1 && K.light.z > 0) { // text pressed into the metal
		let sheet = vec2f(textureDimensions(label)) / K.density; let uv = (p - K.sway) / sheet; let e = .8 / sheet; let t = textureSampleLevel(label, S, uv, 0);
		let h = vec2f(textureSampleLevel(label, S, uv + vec2f(e.x, 0), 0).g - textureSampleLevel(label, S, uv - vec2f(e.x, 0), 0).g, textureSampleLevel(label, S, uv - vec2f(0, e.y), 0).g - textureSampleLevel(label, S, uv + vec2f(0, e.y), 0).g);
		// Red is coverage, green is a rounded height profile. For a recess
		// the normal tilts towards the ink. Both walls reflect the same room.
		n = normalize(n + vec3f(h * .94, 0)); cavity = t.r;
	}
	let shine = max(dot(n, key), 0); let spec = pow(shine, 34); let broad = pow(shine, 7); let back = pow(max(dot(n, fill), 0), 14); let room = studio(vec3f(2 * n.z * n.xy, 2 * n.z * n.z - 1));
	var c = vec3f(0); var a = 1.;
	if (LOOK == 0) {
		let along = dot(g, vec2f(.75, .66)); let rainbow = vec3f(smoothstep(-.2, .85, along), .35 * (1 - abs(along)), smoothstep(-.2, .85, -along)) * pow(rim, 1.55) * .44;
		let own = .45 * K.accent.a; let wash = mix(mix(vec3f(.99, .985, .975), accent, .14 + own), mix(vec3f(.18, .22, .3), accent, .22 + own), K.dark); let glow = pow(rim, 1.4) * smoothstep(-.2, .85, dot(g, vec2f(.45, -.82))) * .55;
		c = wash * (.62 + .38 * broad) + room * (.28 + .58 * fresnel) + rainbow + vec3f(1, .99, .97) * (spec * .95 + lip * .82 + glow * .52 + back * .22);
		c = mix(c, mix(vec3f(.28, .25, .22), vec3f(.88, .93, 1), K.dark), edge * mix(.28, .36, K.dark));
		let clear = mix(.24, .3, K.dark); a = clamp(clear + (.86 - clear) * pow(rim, 1.45) + spec * .52 + lip * .42 + edge * .35, clamp(K.lens.w, 0., .96), .96);
	} else if (LOOK == 1) {
		let metal = mix(vec3f(.9, .92, .96), accent, .06);
		let grazing = pow(max(1 - n.z, 0), 5);
		c = room * mix(metal, vec3f(1), grazing);
		let glint = pow(rim, 2.6) * smoothstep(0, .9, dot(g, vec2f(-.38, .88)));
		c = mix(c, vec3f(.09, .1, .13), pow(max(1 - n.z, 0), 2.4) * .46 * (1 - glint)) + spec * .64 + glint * .62 + back * .19;
		c *= 1 - .66 * cavity;
		c = clamp(c, vec3f(0), vec3f(1)); c = mix(c, c * c * (3 - 2 * c), .24);
	} else if (LOOK == 2) { // light is absorbed on its way through the gel, and gathers at the far rim
		let base = max(accent, vec3f(.06)); let through = exp(-((1 - base) * 1.45 + .18) * (.45 + 1.15 * dome));
		c = mix(base * 1.18, base * .52 + through * .55, dome) * (.86 + .22 * broad) + mix(base, vec3f(1), .55) * pow(rim, 1.15) * smoothstep(-.3, .9, dot(g, vec2f(.42, -.84))) * .62 + room * fresnel * .55 + spec * .92 + lip * .65 + back * .18;
		a = min(.76 + .16 * dome + spec * .12 + fresnel * .1, .96);
	} else if (LOOK == 4) { // the rim bends what is behind, blue more than red
		let wide = min(K.lens.x, R * .95); let bent = -f.yz * snell(min(depth / wide, 1)) * step(depth, wide) * min(depth, 1) * wide * K.lens.y; let o = K.lens.z;
		c = vec3f(behind(p + bent * (1 - o)).r, behind(p + bent).g, behind(p + bent * (1 + o)).b);
		if (DYE) {
			let b = K.body[mine]; let uv = clamp(rest(p, b).q / (2 * b.box.zw * 1.12) + .5 + vec2f(-n.x, n.y) * .04 * rim, vec2f(.01), vec2f(.99)); let dye = textureSampleLevel(inner, S, uv, 0).rgb; let top = max(dye.r, max(dye.g, dye.b));
			c = mix(c, dye / max(1, top), clamp(top * 1.25, 0, .88));
		}
		c = mix(c * (1 - .16 * pow(rim, 3)), max(room, vec3f(.4)), fresnel * .5) + vec3f(1, .99, .97) * (spec * .75 + lip * .5 + back * .16 + pow(rim, 2) * smoothstep(-.1, .95, dot(g, vec2f(.42, -.84))) * .22);
		c = mix(c, vec3f(1), edge * .3);
	} else {
		let uv = clamp((p - home.xy) / (2 * home.zw * 1.12) + .5 + vec2f(-n.x, n.y) * (.048 * rim + .012), vec2f(.01), vec2f(.99)); let dye = textureSampleLevel(inner, S, uv, 0).rgb;
		let glass = mix(mix(vec3f(.95, .93, .9), accent, .18), mix(vec3f(.09, .11, .16), accent, .22), K.dark); let much = clamp(max(dye.r, max(dye.g, dye.b)) * 1.6, 0, 1);
		c = mix(mix(glass, dye / max(1, max(dye.r, max(dye.g, dye.b))), much), room, fresnel * .42) + vec3f(1, .99, .97) * (spec * .82 + lip * .72 + back * .2);
		c = mix(c, mix(vec3f(.24, .22, .2), vec3f(.88, .94, 1), K.dark), edge * .28); a = min(.84 + .14 * rim + spec * .12, .98);
	}
	return over(vec4f(clamp(c, vec3f(0), vec3f(1)) * a, a) * inside, under);
}
@compute @workgroup_size(8, 8) fn paint(@builtin(global_invocation_id) i: vec3u) { textureStore(canvas, i.xy, look(vec2f(i.xy) + .5)); }
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1) * 4 - 1, 1 - f32(i >> 1) * 4, 0, 1); }
@fragment fn draw(@builtin(position) at: vec4f) -> @location(0) vec4f { return look(at.xy); }
