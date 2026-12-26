# navier-stokes

Real-time fluid for the web: backgrounds, titles, reveals, liquid buttons, watercolour. Every effect is one function. No framework, no dependencies, WebGPU only.

```sh
npm install navier-stokes
```

```tsx
import { fluid } from 'navier-stokes'
import { flame } from 'navier-stokes/presets'

<canvas ref={fluid(flame)} />            // React
<canvas {@attach fluid(flame)}></canvas> // Svelte 5
<canvas :ref="fluid(flame)" />           // Vue
const stop = fluid(flame)(canvas)        // plain JavaScript
```

It works on a canvas or on any other element. On an element it adds a canvas of its own behind the content, or over it for a reveal, and follows its size, corners and text. Changing options updates the running effect; it does not restart it.

## Effects

| Import | What it does | Size, gzip |
|---|---|---|
| `fluid` from `navier-stokes` | Fluid as background, title, reveal, cursor trail, sticky letters, or flowing around page elements | 26 kB |
| `metaball` from `navier-stokes/metaball` | Buttons and draggable bodies of glass, mercury or gel that reach for the pointer, wobble, melt together and shed drops | 20 kB |
| `water` from `navier-stokes/water` | Liquid buttons, switches and drop zones, light through water, enamel letters | 13 kB |
| `ink` from `navier-stokes/ink` | Paper to paint on with water and pigment | 13 kB |
| `glass` from `navier-stokes/glass` | Glass that bends the page behind it, in SVG and CSS | 2 kB |
| `jelly` from `navier-stokes/jelly` | Any element to drag, throw and shake: it stretches, leans and wobbles, in CSS | 4 kB |
| `navier-stokes/presets` | Ready-made options for `fluid` | 4 kB |

Sizes include the 6 kB that the GPU effects share, so two of them cost less than the sum.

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
water({ look: 'enamel' })(heading)
ink({ dry: 'button' })(paper)
glass()(panel)
jelly()(panel)                                                // the same panel can have both
```

## Control

```ts
const f = fluid({ swirl: 3 })
f(canvas)
await f.ready                        // true once it runs, false where WebGPU is missing
f.splat({ at: [0.5, 0.5], velocity: [1, 0], dye: 'tomato', radius: 0.05 })
f.set({ fade: 2 })                   // live
f.reset()                            // back to the opening
fluid({ paused: true }).step(1 / 60) // drive the clock yourself
```

Buttons and paper take their colours from the page. After switching its theme, or choosing an option of a switch from a script, call `set({})` and they read it again.

Every effect has `ready`, `set` and `step`; `ink` also has `dab` and `reset`. Positions run 0 to 1 from the top left. Lengths are canvas heights and velocities are heights per second, so a scene looks the same at any size.

## Presets

Looks: `afterglow` `marbling` `fuzzy` `thermal` `lavaLamp` `plasma` `inkInWater` `paper` `frozenSwirl` `aurora` `circle` `frame` `ring` `glyph` `flame` `venturi` `karman` `teslaValve`

For page content: `reveal` `ripple` `wake` `cursor` `title` `sign`

Each is a plain object: `fluid({ ...plasma, swirl: 2 })`. `bun run demo` shows them all.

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

### Live HTML

```ts
canvas.append(form)
fluid({ background: form })(canvas)
```

The form is drawn under the dye and still takes clicks and typing. It needs HTML-in-canvas; check `canDrawHtml()` first and place the form beside the canvas otherwise.

## What it does by itself

- One GPU device, one animation loop and one submit per frame for everything on the page.
- Starts an effect when it comes within one screen of the window; its `ready` waits for that. Stops off screen, and once nothing moves.
- Leaves the page its scrolling: a finger moves a fluid sideways and scrolls up and down. On `ink` it paints; give the paper `touch-action: pan-y` if the page should scroll there too.
- Shows one still picture when the visitor prefers reduced motion.
- Recovers from a lost GPU device.
- An effect that cannot be drawn says so in the console and leaves the others running.
- Browsers offer WebGPU only on https pages and on localhost. Without it, elements stay as they are, a canvas of your own shows a still picture of its look, and `ready` resolves to `false`. On Android 10 and 11 it uses the reduced WebGPU that Chrome 146 and later have there. There is no WebGL version.

Text in an element stays real text: it can be selected, read aloud and translated. A bare canvas is decoration to a screen reader; give it `role="img"` and an `aria-label` if it carries meaning.

## Speed

Milliseconds per frame with the queue kept full, on an M1 Max in Chrome 159, against svelte-fluid 1.10 (WebGL) at its shipped settings:

| | svelte-fluid | navier-stokes | |
|---|---|---|---|
| Page of 6 liquid and 2 metaball buttons | 5.44 | 0.27 | 20.5x |
| Article: reveal, sticky letters, paper, 2 liquid buttons | 4.84 | 0.45 | 10.6x |
| Hero: full-screen fluid, fluid title, 3 metaball buttons | 4.75 | 0.47 | 10.1x |
| Full-screen fluid with bloom and rays | 1.53 | 0.16 | 9.7x |
| Ink on paper | 1.69 | 0.18 | 9.5x |
| Fluid title | 1.56 | 0.17 | 9.4x |
| Liquid button | 0.78 | 0.09 | 8.4x |
| Flow past a cylinder | 1.19 | 0.15 | 7.8x |
| Enamel letters | 1.08 | 0.14 | 7.5x |
| Metaball button | 0.45 | 0.08 | 5.8x |
| Sticky letters | 0.78 | 0.15 | 5.1x |
| Reveal | 0.70 | 0.14 | 4.9x |
| Picture bending with the flow | 0.73 | 0.16 | 4.6x |
| Reveal under a photo | 0.71 | 0.20 | 3.5x |

This is capacity: how many frames fit. A single light effect gains least, because Chrome alone takes 0.06 to 0.10 ms for any WebGPU frame. At a fixed 480 frames per second a full-screen fluid keeps the GPU busy 0.40 ms per frame instead of 0.66, in its lowest clock state instead of its highest.

The table is for a free GPU. While another program keeps the GPU busy with compute work, such as training a model, the lead shrinks: on the same M1 Max the full-screen fluid was typically 2.3x faster and the article page 7x.

The only other GPU tried, a GTX 1080 on Windows, was busy like that the whole time. There the page of buttons was 15x faster, the hero and article 3x to 6x, small elements and paper 2x to 5x, and full-screen effects between 0.8x and 2x, a reveal under a photo being the slowest. An empty WebGPU frame already took Chrome 0.4 ms on that machine, about as long as the lighter effects. The demo page, with 56 effects on it, still drew a frame every 4 ms there.

In Safari's engine on macOS every look draws correctly, but its frame times are not measured. It compiles shaders one at a time, so on a first visit to the demo page the first effect shows after 5 s and the others follow about one a second, those on screen first. The tests pass on Apple and NVIDIA GPUs. Others, Firefox and real phones are untested.

## Limits

- At most 64 splats, bursts and sources take effect per frame, 12 liquid bodies per `metaball`, 4 paints per `ink`.
- `fade: 0` with dye, and `drift`, keep running while visible, because the picture never comes to rest.
- A picture from another site needs the `crossorigin` attribute, and its server has to allow it.
- In Next.js, use it in a client component.
- The same seed and steps repeat exactly on one GPU, not across GPUs.
- `swirl` above about 12 keeps feeding eddies, so the fluid never comes to rest. It is capped at 200.
- `glass` bends the page only in Chromium; other browsers show frosted glass.

## How it works

Velocity lives on a staggered grid, advected with a second-order backtrace. Vorticity confinement may restore eddies that advection blurred but cannot exceed the velocities around it, and viscosity is an average around the departure point, so both stay stable at any setting. Pressure is one multigrid cycle per frame, started from the last frame's answer, with the coarsest grid solved exactly by an inverse worked out beforehand. Each dispatch copies a tile into workgroup memory, relaxes it and hands it on, so a whole step takes four.

All effects on a page record into one compute pass. Canvases up to 600,000 pixels are painted from that pass; larger ones are drawn in a render pass of their own, which keeps them compressed in memory. A look without detail finer than its dye is drawn at the dye's size and moves and paints the dye in one go.

Ink moves in flux form through partly wet cells, so no pigment is made or lost and edges do not show the grid. Its colours are mixed as layers of absorbing and scattering paint in twelve bands of light.

## Development

```sh
bun install
bun run check
bun run test                                    # needs Chrome and a GPU
bun run build
bun run demo
COMPAT=1 bun run test                           # under the rules of the reduced WebGPU that Chrome has on Android 10 and 11
bun bench/gallery.ts sheet.png [presets]
```

MIT
