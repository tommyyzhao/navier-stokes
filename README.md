# navier-stokes

Real-time 2D fluid simulation on the GPU. The web package adds liquid buttons, titles, reveals, watercolour and other effects to ordinary HTML. It ships as ESM with TypeScript declarations and zero runtime dependencies. The [Rust crate](https://docs.rs/navier-stokes/0.2.0/navier_stokes/) runs the same WGSL solver on a wgpu device and exposes the fields to your renderer.

## Web

```sh
npm install navier-stokes
```

Give the canvas a visible size, for example `<canvas width="640" height="360"></canvas>`. Run this in a client module on HTTPS or localhost.

```js
import { fluid } from 'navier-stokes'
import { flame } from 'navier-stokes/presets'

const canvas = document.querySelector('canvas')
const effect = fluid(flame)
const detach = effect(canvas)
// Call detach() when removing the canvas.
```

Create one effect per component instance. Keep the reference stable and call `effect.set(...)` for changes. Imports and effect creation are safe on the server. Attach after mount and leave useful content or a background visible for browsers without WebGPU. The `ready` promise resolves to `false` if the effect cannot start.

| Framework | Template |
| --- | --- |
| React 19 | `<canvas ref={effect} />` |
| Svelte 5 | `<canvas {@attach effect}></canvas>` |
| Vue 3 | `<canvas :ref="effect" />` |

You can also attach an effect directly to an HTML element. It adds a canvas behind the content, or over it for a reveal, and follows the element’s size, corners and text.

## Rust

```sh
cargo add navier-stokes@0.2 wgpu@31
```

```rust
use navier_stokes::{Solver, Splat};

// Reuse the application's wgpu device and queue.
let solver = Solver::new(&device, &queue)?;
let mut pool = solver.fluid(192, 128)?;
pool.step(1.0 / 60.0, &[Splat {
    dye: [0.05, 0.45, 1.0],
    velocity: [0.3, -0.4],
    ..Default::default()
}])?;
let dye = pool.dye().create_view(&Default::default());
```

The crate supports closed domains, static masks, strokes, heat, buoyancy and fixed steps. It returns half-float dye and velocity textures. The browser effects, DOM bindings and presets below belong to npm. See the [Rust guide](https://github.com/tommyyzhao/navier-stokes/blob/main/rust/README.md) for grid limits and the headless plume example.

## Effects

| Import | What it does | Size, gzip |
|---|---|---|
| `fluid` from `navier-stokes` | Fluid as background, title, reveal, cursor trail, sticky letters, or flowing around page elements | 28 kB |
| `metaball` from `navier-stokes/metaball` | Buttons and draggable bodies of glass, mercury or gel that reach for the pointer, wobble, melt together and shed drops | 21 kB |
| `water` from `navier-stokes/water` | Liquid buttons, switches and drop zones, light through water, enamel letters | 13 kB |
| `ink` from `navier-stokes/ink` | Paper to paint on with water and pigment | 14 kB |
| `glass` from `navier-stokes/glass` | Glass that bends the page behind it, in SVG and CSS | 2 kB |
| `jelly` from `navier-stokes/jelly` | Any element to drag, throw and shake: it stretches, leans and wobbles, in CSS | 4 kB |
| `navier-stokes/presets` | Ready-made options for `fluid` | 4 kB |

Rounded standalone sizes include shared code. The GPU effects reuse the same device and scheduler when imported from one copy of this package.

```ts
fluid(title)(h1)                                              // fluid inside the letters of a heading, in their own colour
fluid({ veil: '#1b2a49', background: null })(card)            // wipe a cover off the content
fluid({ veil: { cover: photo, fringe: 'tomato' }, background: null })(card) // the same with a photo and coloured rims
fluid(sign)(heading)                                          // dye drifts past and clings to the letters
fluid({ ...ripple, background: photo })(figure)               // a picture that bends under the pointer
fluid({ ...wake, background: photo })(canvas)                 // a picture the flow carries along, eddies and all
fluid({ obstacles: { type: 'element', element: '.card' } })(section) // flows around page elements
metaball({ look: 'mercury' })(button)
metaball({ bodies: 'button' })(toolbar)                       // neighbours melt together
metaball({ inside: fluid({ resolution: 48, detail: 96 }) })(button)
metaball({ bodies: '.pill', drag: true, behind: 'img' })(figure) // clear glass to drag and throw over a picture
metaball({ bodies: '.pill', drag: true, behind: 'canvas' })(figure) // over a live fluid: it leaves a wake
water({ lens: 'input:checked + span' })(fieldset)             // liquid flows to the chosen option
water({ look: 'light', hover: false, strength: 1 })(button) // native click, including Enter and Space
water({ look: 'light', hover: 'svg' })(button)              // also one wave on entering the icon
water({ look: 'enamel', hover: true })(heading)            // press the glaze into a raised rim within each letter
ink({ dry: 'button' })(paper)
glass()(panel)
jelly()(panel)                                                // the same panel can have both
```

With `look: 'mercury'`, the body defaults to mercury motion. Supply `material` to change its response independently. On a single metal button the text indents the reflected surface. Set `emboss: false` for ordinary page text. The oscillation rate depends on the short radius, density and surface tension. The pill is a constrained visual model with a bounded animation speed.

### Frosted glass over liquid

```ts
import { fluid } from 'navier-stokes'
import { obsidian } from 'navier-stokes/presets'

const shell = fluid(obsidian)
shell(button)
shell.set({ glass: { thickness: .09, frost: .04, refraction: .6, reflectivity: .55 } })
```

Give the button a radius, a light text colour and a dark fallback background. Its label, focus outline and click handling stay in the page. The preset starts with a seeded mineral pattern. A press stirs the liquid under the rim. Once the folds subside the button goes back to sleep.

Use `glass: {}` on any fluid to add the casing. It follows the rounded box by default. A supplied silhouette uses its own mask. The bevel refracts the simulated liquid and the frost softens it before the reflections are added. Updating these four numbers keeps the existing flow and pipelines. The numeric form, such as `glass: 0.4`, retains the original edge effect.

| Field | Default | Range |
| --- | ---: | --- |
| `thickness` | 0.09 | 0–0.25 of the shorter side |
| `frost` | 0.02 | 0–0.1 of the shorter side |
| `refraction` | 0.6 | 0–1 |
| `reflectivity` | 0.55 | 0–1 |

The separate `navier-stokes/glass` import bends page content with SVG and CSS. The fluid casing only samples the engine’s own textures.

## Control

```ts
const f = fluid({ swirl: 3 })
f(canvas)
await f.ready                        // false on an unavailable GPU or failed first draw
f.splat({ at: [0.5, 0.5], velocity: [1, 0], dye: 'tomato', radius: 0.05 })
f.set({ fade: 2 })                   // live
f.reset()                            // back to the opening
f.set({ paused: true })
f.step(1 / 60)                       // drive the mounted effect yourself
```

Buttons and paper take their colours from the page. After switching its theme, or choosing an option of a switch from a script, call `set({})` and they read it again.

All four WebGPU effects accept `maxDpr`. For example, `fluid({ ...afterglow, maxDpr: 1.5 })` caps the canvas at 1.5 pixels per CSS pixel on a 3× screen. Omit it to use the display density. The minimum cap is 0.5. This changes the pixel budget independently of the velocity grid (`resolution`) and dye grid (`detail`). A small canvas can still limit both.

On Android, the automatic loop keeps at most one animation submission outstanding and reserves another for direct contact. Calling `step` explicitly still submits immediately. WebKit shares compatible masked pipelines and can defer the resize blit until a surface first changes size. [Timing and trade-offs](https://github.com/tommyyzhao/navier-stokes/blob/main/SPRINT_REVIEW.md#glass-and-first-contact)

The WebGPU effects expose `ready`, `set` and `step`. The `ink` effect also has `dab` and `reset`. Call `inkEffect.reset()` for a blank sheet. It clears water, pigment and pending strokes. Positions run 0 to 1 from the top left. Lengths are canvas heights and velocities are heights per second, so a scene looks the same at any size.

For a ring of jets, use `bursts: { every: 1, count: 6, orbit: { r: 0.315, speed: -2.34 } }`. The jets share a radius and tangential speed. Negative speeds turn counterclockwise in screen coordinates. Set `bursts.at` to move the centre. A fixed seed repeats the angular offsets after reset. A backdrop can skip the foreground with `pointer: { on: 'drag', exclude: 'button, a, .demo' }`.

## Presets

Looks: `afterglow` `marbling` `fuzzy` `thermal` `lavaLamp` `plasma` `inkInWater` `paper` `frozenSwirl` `aurora` `circle` `frame` `ring` `glyph` `flame` `venturi` `karman` `teslaValve`

For page content: `obsidian` `reveal` `ripple` `wake` `cursor` `title` `sign`

Each preset is a plain object. Try `fluid({ ...plasma, swirl: 2 })` or run the gallery with `bun run demo`.

`afterglow` and `fuzzy` start on cream. Set `background` to the page colour for a seamless opening. The exposure halves once per second and reaches one at `fill.develop` seconds (10 for both presets). Thin folds appear first. The clock pauses off screen, `reset()` starts it over, and reduced motion shows the developed colours immediately.

`thermal` confines the flow to a pan drawn from an SVG path. Heat enters along the floor, and buoyancy drives the circulation. The gallery mounts a separate `flame` below the pan.

An embedded `fluid` receives its opening `splats` once. With `metaball({ inside, accent: '#5fe6ff' })`, moving the pointer across the surface deposits that accent. Holding still adds no dye. Dragging the body moves its contents by inertia.

## Options of `fluid`

Every option is documented in the types. The ones to know:

| | |
|---|---|
| `swirl` `drag` `viscosity` `fade` `sharpness` | How the fluid behaves and how long dye lasts |
| `splats` `sources` `bursts` `fill` `pointer` | Where dye and motion come from |
| `wind` `drift` `turbulence` `heat` `force` | What pushes it |
| `shape` `obstacles` `open` `drain` | Where it can go: circles, boxes, SVG paths, text, page elements |
| `background` `refraction` `warp` `carry` `veil` `stick` | A colour, picture or live HTML underneath, and how the dye bends, reveals or clings to it |
| `ink` | Dye absorbs light, so it mixes like paint on a light page |
| `palette` | Colour by heat, speed or brightness |
| `particles` `glass` `light` `specular` `bloom` `rays` `tone` | Finish |
| `resolution` `detail` | Cells of the simulation and of the dye along the short side. `detail: 512` halves the cost of a soft reveal |

### Replaying a stroke

Use a fixed `seed`, a stable canvas size and explicit steps. Reset rewinds the burst and brush sequences and scatters particles again on the next step. For unconstrained bursts on a mask the engine samples fluid cells. Specify `at` or a segment from `from` to `at` for a fixed emitter. Record pointer inputs and their step numbers if they need to repeat.

```ts
const f = fluid({ paused: true, seed: 47, pointer: false, background: null })
const detach = f(canvas)
if (await f.ready) {
  f.reset()
  f.splat({ at: [0.3, 0.5], dye: '#26beec', velocity: [2, -0.6] })
  for (let i = 0; i < 30; ++i) f.step(1 / 60)
}
// Call detach() on unmount.
```

### Heated dye

The Tesla valve uses `heat: { lift: 0, cooling: 0.043, emission: true }`. A source or splat with `heat: 1` emits brightly. The light falls off as the dye cools. Emission is opt-in and disabled with a palette, ink, a veil or warp. This is an artistic light response.

### Live HTML

```ts
canvas.append(form)
fluid({ background: form })(canvas)
```

The form is drawn under the dye and still takes clicks and typing. It needs HTML-in-canvas; check `canDrawHtml()` first and place the form beside the canvas otherwise.

## What it does by itself

- One shared device and one submit per device for the normal animation tick. Setup, resize, explicit steps and some redraws submit separately.
- Starts a GPU effect as it approaches the window. Its `ready` waits for that. Offscreen effects leave the frame loop. A blank, sleeping backdrop defers updates to hidden element obstacles until it wakes.
- Leaves the page its scrolling: a finger moves a fluid sideways and scrolls up and down. On `ink` it paints; give the paper `touch-action: pan-y` if the page should scroll there too.
- Shows one still picture when the visitor prefers reduced motion.
- Recovers from a lost GPU device.
- An effect that cannot be drawn says so in the console and leaves the others running.
- Browsers offer WebGPU only on https pages and on localhost. Without it, elements stay as they are, a canvas of your own shows a still picture of its look, and `ready` resolves to `false`. On Android 10 and 11 it uses the reduced WebGPU that Chrome 146 and later have there. There is no WebGL version.

Text in an element stays real text: it can be selected, read aloud and translated. A bare canvas is decoration to a screen reader; give it `role="img"` and an `aria-label` if it carries meaning.

## Speed

This historical comparison uses Chrome 159 on an M1 Max and svelte-fluid 1.10 at its shipped settings. It predates the current changes. The table gives median milliseconds per frame with the queue full, using 24 batches per engine per scene. The final two columns divide the old time by the new time using the two medians or the two fastest batches. Ratios use unrounded times.

| Scene | svelte-fluid (ms) | navier-stokes (ms) | Median ratio | Best ratio |
|---|---:|---:|---:|---:|
| Eight buttons | 5.590 | 0.287 | 19.4× | 20.5× |
| Article | 4.965 | 0.479 | 10.4× | 10.6× |
| Hero | 4.890 | 0.519 | 9.4× | 10.1× |
| Full-screen fluid | 1.563 | 0.166 | 9.4× | 9.7× |
| Fluid title | 1.617 | 0.175 | 9.2× | 9.4× |
| Plasma | 1.387 | 0.166 | 8.3× | 9.1× |
| Ink on paper | 1.890 | 0.228 | 8.3× | 9.5× |
| Cylinder wake | 1.220 | 0.160 | 7.6× | 7.8× |
| Liquid button | 0.838 | 0.117 | 7.1× | 8.4× |
| Enamel | 1.143 | 0.192 | 5.9× | 7.5× |
| Sticky letters | 0.810 | 0.159 | 5.1× | 5.1× |
| Metaball | 0.512 | 0.103 | 5.0× | 5.8× |
| Reveal | 0.720 | 0.147 | 4.9× | 4.9× |
| Distortion | 0.745 | 0.170 | 4.4× | 4.6× |
| Photo reveal | 0.723 | 0.210 | 3.4× | 3.5× |

Two page compositions reached the original 10× target on median throughput. The timer includes encoding and waiting for a batch to finish. It measures throughput. It cannot predict input latency, sustained phone performance or the cost of a cold visit. Some soft effects render at dye resolution and upscale. Eight full-screen cases use a texture as the WebGPU output. The comparison includes those design choices.

The [interaction follow-up](https://github.com/tommyyzhao/navier-stokes/blob/main/SPRINT_REVIEW.md#interaction-and-gallery) covers cold startup, input timing and three gallery arrangements. With `bun run demo` running, open `http://localhost:4321/?layout=test`. Switch while below the introduction to compare the opening chapters directly. Section links such as `#glass` work in all three.

The [Metal compilation measurements](https://github.com/tommyyzhao/navier-stokes/blob/main/SPRINT_REVIEW.md#metal-compilation-and-repeat-launches) compare five cold and five repeat launches per build in desktop WebKit. On the M1 Max the revised gallery reached a validated valve draw in a median 1.658 seconds cold and 133 ms on repeat. The interactive inlet drew its first stroke at 94 ms cold.

The [cold startup and input measurements](https://github.com/tommyyzhao/navier-stokes/blob/main/SPRINT_REVIEW.md#cold-start-and-redmi-input) separate the interactive preview, the first validated GPU draw and touch delivery on a physical Redmi. They also cover the compatibility fix for pressure reduction.

The [mobile and WebKit follow-up](https://github.com/tommyyzhao/navier-stokes/blob/main/SPRINT_REVIEW.md#mobile-and-webkit-follow-up) measures the demo on a cold visit and after visiting every section. The gallery starts effects near the viewport, keeps paintings and live forms, and releases other samples 1.2 seconds after they leave the loading area. Returning can restart those samples. Applications using the library directly keep their offscreen state until they detach the effect.

On a busy Windows GTX 1080, the prior release audit recorded 52 of 53 tests passing in both modes. The observed 4 ms gaps measured animation callbacks. The GPU could still have work queued. Desktop compatibility validation leaves real mobile GPU performance unverified.

## Limits

- At most 64 splats, bursts and sources take effect per frame, 12 liquid bodies per `metaball`, 4 paints per `ink`.
- `fade: 0` with dye, and `drift`, keep running while visible, because the picture never comes to rest.
- A picture from another site needs the `crossorigin` attribute, and its server has to allow it.
- In Next.js, use it in a client component.
- Test replay on the same GPU and browser with identical inputs and steps. Allow numerical differences across devices.
- `swirl` above about 12 keeps feeding eddies, so the fluid never comes to rest. It is capped at 200.
- `glass` bends the page only in Chromium; other browsers show frosted glass.

## How it works

Velocity lives on a staggered grid, advected with a second-order backtrace. Vorticity confinement may restore eddies that advection blurred but cannot exceed the velocities around it, and viscosity averages samples around the departure point. Pressure is one multigrid cycle per frame, started from the last frame's answer, with the coarsest grid solved exactly by an inverse worked out beforehand. Each dispatch copies a tile into workgroup memory, relaxes it and hands it on, so the web runtime can combine dye transport and painting in a four-dispatch step. A separate dye pass adds a fifth dispatch.

Effects share a compute pass where possible. Canvases up to 600,000 pixels can be painted from that pass. Larger canvases use a render pass. WebKit uses the render path at every size to avoid compiling a second Metal variant. A look without detail finer than its dye is drawn at the dye's size and moves and paints the dye in one go.

Ink moves in flux form through partly wet cells, to limit pigment loss and visible grid edges. Its colours are mixed as layers of absorbing and scattering paint in twelve bands of light.

## Development

```sh
bun install --frozen-lockfile
bun run check
bun run test                                    # needs Chrome and a GPU
bun run build
bun run demo
COMPAT=1 bun run test                           # under the rules of the reduced WebGPU that Chrome has on Android 10 and 11
bun bench/gallery.ts sheet.png [presets]
bun bench/mobile.ts 4                           # with the demo running, simulate four gallery tours on desktop Chrome
```

The [release guide](https://github.com/tommyyzhao/navier-stokes/blob/main/RELEASING.md) covers both registries, native tests and archive verification.

MIT
