# What earns a place in a fluid interface?

Sprint review · 26 December 2026 · release base `eae727e` (0.1.0)

**Keep the shared WebGPU runtime. Treat the next release as a reliability and interaction release.** The strongest work in the rewrite is how several independent effects share a device and a frame. The weakest part is the connection between an action, a physical consequence and an application state. A user can learn more from one off-centre drop than from a gallery of twelve controls running on timers.

The release also made stronger claims than the measurements justify. Two of fifteen historical comparisons clear 10× on median throughput. The most important open questions are time to first useful interaction, physical drag latency and energy on real phones. The new microbenchmarks below only cover their named paths.

## What changed in this sprint

### Make the action visible

The previous file input accepted a name and left little evidence of the impact. The three isolated water examples gave their actions no lasting consequence. The two rows of buttons now feed one marbled vessel. Users can try a material without giving the page a file. The native file input supports keyboard activation and choosing the same file twice. The name and size alone control colour, irregularity and bounded force. The file stays local. The first file in a drop is used. The filename is written as text, and a live region reports the result.

The point of contact drives two responses. Twelve jets put momentum and dye into the solver. The tangential component alternates sign so that projection leaves counter-rotating eddies. A purely radial source would lose much of its outward velocity to pressure projection. The container compresses, tilts and rebounds around the hit. Its deformation uses a short animation with reciprocal scale factors. It is an authored cue. The dye is advected. Reduced motion preserves the filename and a static colour mark. No file needs to leave the browser to demonstrate an impact.

The page backdrop waits for direct input. The wordmark and small samples keep their own animation. Two separate glass surfaces hold the brand and the navigation. Removing the duplicate contents menu and dot rail leaves one set of chapter anchors. The live text sits under the fluid's coverage mask, so a theme-coloured exterior stroke survives even when the dye changes. This restores the characteristic outline. The old component's adaptive distance-field contrast calculation is still a separate capability.

### Make a material prediction before adjusting its appearance

For the lowest deforming mode of a free, nearly spherical drop, ω² = 8σ / (ρR³). At equal radius, mercury's greater density outweighs its higher surface tension. The model therefore predicts a **longer** period. The engine uses near-room-temperature reference values in SI units, 0.476 and 13,546 for mercury, 0.0728 and 998 for water. The undamped frequency ratio is about 0.69. See the [oscillating-drop relation](https://link.springer.com/article/10.1007/s10765-020-2608-z), [mercury drop-weight measurements](https://www.sciencedirect.com/science/article/abs/pii/0021979772900203), [NIST density tables](https://www.nist.gov/system/files/documents/calibrations/pmc-2.pdf#page=20) and [IAPWS water reference](https://iapws.org/public/documents/CH-L9/Surf-H2O-2014.pdf#page=4).

A constrained pill uses its short half-width as R. Time is calibrated to the existing 22 CSS px water control, with a 0.5–2× radius multiplier. Damping, breakup, neck length and the plate shape remain design choices. A real free liquid would smooth out a permanent engraving. Here the glyph imposes a depression. The renderer samples a softened height mask, differentiates it in both axes, and perturbs the reflection normal. Sharp coverage controls cavity shading. Tests compare the engraved and plain GPU outputs for brighter **and** darker pixels, and check the measured period at two radii. This still needs an optical fit against [measurements of liquid mercury](https://journals.aps.org/prb/abstract/10.1103/PhysRevB.23.5246) before anyone describes it as spectrally accurate.

### Restore the Tesla inlet without bleaching the whole valve

The original preset carried colour and heat. The rewrite lost the coupling between them. A hot inlet needs more emitted light, while filaments farther down the valve need room to separate. The opt-in `heat.emission` path applies the same temperature response to direct paint and bloom using the existing heat channel. It needs no extra pass. The test requires an inlet above 242/255, downstream colour and a difference between hot and cold dye. The full path now fits the phone viewport. These are optical checks. A demonstration of rectification would also need [forward and reverse pressure–flow measurements and pulsed trials](https://www.nature.com/articles/s41467-021-23009-y).

## What the tests had missed

| Fault | Consequence | Change and evidence |
|---|---|---|
| The repeatability test drove fixed jets without a random burst. Brush colours and spin used uncontrolled randomness. | Replaying after reset changed the field. Taps lost their heat. | Separate brush and burst sequences, rewind them on reset, keep the noise coordinate stable, and pass tap heat. A scripted burst and tap failed on the release and now repeat. |
| After 24 misses the random emitter used a dry location. | Narrow strokes lost most of their impulses. | Choose wet cell centres. After eight misses, index the wet cells once for that mask. Invalidate on geometry change and rewind. Fixed points and line emitters keep their specified geometry. |
| Spark ages survived reset. Initial setup uploaded an array filled with sentinel values. | Old particles survived a replay. The largest setup allocated and uploaded 16 MB of sentinels. | Use the GPU's zeroed buffer and a reset clear. Test the particle positions and ages after two scripted runs. This removes the upload. Particle storage itself still costs 16 bytes per particle. |
| A failed validation could resolve `ready` as true. Device-loss callbacks held detached surfaces. | A broken element could lose its original appearance or stay reachable. | Balance the validation scope even when drawing throws, restore and release failed stages, and use weak references for device loss. Exercise failure beside a working surface and force a GPU process restart. Long-run heap retention still needs a soak test. |
| An invalid resolution could keep the grid search running forever. | One bad option could hang every surface. | Bound zero and non-finite inputs and exercise extreme aspect ratios against the coarse-grid limit. |
| Scrolling moved invisible walls in an empty backdrop. | Repeated rasterisation, allocation and GPU submission before the first stroke. | Defer the work until wake. A regression checks that the next stroke sees the wall's new position. Active, visible obstacles still need work. |

## What was measured

**Blank backdrop.** In hardware Chrome on the M1 Max, one 960 × 600 backdrop, one element obstacle, resolution 64, detail 384, bloom enabled. After settling, scroll 12 times by 10 px, two animation callbacks apart. Count API calls through the trailing rebuild. The release created 130 buffers and 195 textures and submitted 25 times. The working tree produced zero of each in that interval. This excludes the rest of the gallery and the cost of the first subsequent interaction.

**Burst placement.** On the Moto CPU, run both implementations against the same 128 × 128 binary mask with two columns wet for 64 rows. Use seeds 1–256, 64 requested impulses each. Count a hit if the centre falls in a wet cell. The metric covers placement only.

| Thin stroke | Release | Working tree |
|---|---:|---:|
| Valid centres out of 16,384 | 4,160 | 16,384 |
| PRNG draws per valid centre | 254.70 | 3.13 |
| First 64 requests, median µs | 80.77 | 29.98 |
| Subsequent 64 requests, median µs | 78.02 | 18.34 |

Timing uses 21 paired runs after five warmups, reversing order on alternate runs. Each measurement averages 48 fresh batches or 240 warm batches. The mask already exists. An eager index made the first solid-mask batch slower, so it was discarded. The final solid-mask control hit every request in both versions, with first batches at 24.00 and 20.90 µs. Phone clocks vary. The robust result is placement accuracy. The roughly 81× reduction in random draws per valid sparse hit translated to about 4.3× wall-clock throughput per warm batch. A different mask or a line emitter can behave differently.

**Cost of the changes.** Standalone Bun 1.3.11 gzip sizes rose from 26,226 to 26,968 bytes for fluid and from 20,264 to 20,668 for metaballs. Those two regression ceilings rose by 500 bytes each to 27,000 and 21,000. The other ceilings are unchanged. This buys the functionality and checks above at a real download cost. The fluid entry now has little headroom. Separate feature-specific code only if the saved bytes outweigh new imports and cold-start work.

## What the sprint actually proved about speed

I recomputed conventional medians from the 720 batch records in the corrected 25 December run. At 24 batches per arm the median is the average of the two middle observations. The original notes used the upper middle observation. The [README](README.md#speed) now shows all 15 scenes and fastest-batch ratios alongside medians. The earlier run with undersized DPR 2 canvases is invalid. The corrected run measured a pre-release tree. It does not time these edits.

- **The win is composition.** Eight controls reached 19.4× on median throughput. The article reached 10.4× and the hero 9.4×. The fastest-batch gate passes for those three pages. Each isolated effect falls below 10×. A photo reveal is about 3.4× on medians.
- **The original harness measures capacity.** Old batches have 10 or 20 frames, new batches 40. The new arm draws some soft effects at dye resolution, and eight full-screen cases target a texture. Include the compositor, first visible response and a matched-resolution arm in the next run. Keep the shipped-settings comparison too.
- **Coverage has holes.** The busy GTX 1080 run on an earlier commit passed 52 of 53 checks in each mode. Four-millisecond callback intervals establish scheduling cadence. GPU completion is a separate measurement. A loaded WebKit run took 13–20 seconds to start the visible glass effects after a cold jump. The compatibility suite runs under desktop Chrome validation. The follow-up below adds WebKit and Moto measurements. Physical mobile GPU timing and a fresh Windows run remain open.

## Mobile and WebKit follow-up

### What the visitor sees

The gallery now enters at the requested chapter. The valve uses a 25 KB WebP rendered from its own flow at step 260, seed 11. The image stays visible during compilation. A direct link to Glass starts the draggable pills first. The blank page backdrop and fixed navigation wait behind the exhibits. The two glass housings keep a smoked finish at night. Dye in the wordmark sits on transparent pixels inside the stroke.

Afterglow and Fuzzy now use the simulation clock and the preset’s `fill.develop` setting. They start on the page colour. Reduced motion shows the settled picture immediately. The Distortion notes describe displacement, coordinate advection, refraction and the return rates. Enamel transfers material between adjacent cells under pressure, keeping the original letter contours. Light through water responds to native button activation, including Enter and Space, plus one wave per pointer entry into the icon. A CSS ring covers activation before the GPU is ready. The two Reveal examples share a brush with a transparent centre and a coloured fringe. Its radius of 0.045 gives a nominal area 14.8% larger than the original 0.042 brush.

### Startup on macOS WebKit

Each cold visit used a freshly compiled WKWebView host with a nonpersistent data store on the M1 Max, 390 × 844 CSS pixels at 2×. A warm visit reused that executable. Times start at navigation and end at the first validated draw reporting `data-fluid="running"`. They exclude any delay between submission and display. Baseline means the working tree at the start of this follow-up. Each cell is one observed run.

| Effect and entry route | Previous cold | Revised cold | Revised warm |
| --- | ---: | ---: | ---: |
| Tesla valve on the home page | 12.59 s | 5.76 s | 0.17 s |
| Pill and drops via Glass | 8.87 s | 1.02 s | 0.17 s |
| Afloat via Glass | 12.66 s | 7.01 s | 0.34 s |

The valve still image loaded at 29 ms in the cold run. That is the image load event. The first twelve canvas draws took 5.93 s from navigation for the valve and 1.19 s for Pill and drops. In an intermediate build with only a 30 ms scheduling gap, those twelfth draws took 12.76 s and 6.64 s. In the revised queue a first build over 200 ms gets 300 ms to move before the next build. The heuristic applies only to the serial Apple path.

**Later compilations still interrupt animation.** The blank backdrop on the home page started at 14.96 s, previously 5.64 s. The ordinary links remain usable while their glass is pending. In an experiment that submitted GPU work during compilation, the longest gap between browser animation callbacks reached 5.85 s. Restoring the guard kept all callback gaps below 80 ms in both final cold runs. A responsive document can still contain a paused simulation.

### A long gallery visit

Chrome 159 on the M1 Max used a touch viewport of 390 × 844 at 3×. The tour visits each chapter, dispatches 60 synthetic pressed pointer moves per stop, returns to the hero and waits for cleanup. Run `bun bench/mobile.ts 4` against the running demo. The instrument measures declared GPU buffer and texture sizes less explicit destruction. It excludes swapchains, driver allocations, pipeline caches and browser image memory. MB are decimal.

| Measurement | Previous | Revised |
| --- | ---: | ---: |
| Initial tracked allocations | 97.45 MB | 22.67 MB |
| Peak on one tour | 489.03 MB | 72.90 MB |
| Retained on return | 481.22 MB | 27.97 MB |
| Bounding rectangle reads per pressed move on return | 52 | 9 |

Four consecutive tours ended at 27.97 MB each, peaking at 78.19 MB. The demo limits soft fields to 1.5× and text, glass and the valve to 2× on narrow or coarse-pointer screens. It lowers default grid sizes while respecting explicit velocity grids. It releases examples 1.2 s after leaving the loading area. Samples can restart on return. The painting and live form stay mounted, and the file name lives in the DOM. These are explicit choices for the gallery. The public library preserves sleeping fields and uses native density unless given `maxDpr`.

**Input latency remains open.** Two runs per build sampled 32 synthetic moves each, four milliseconds after an animation callback. We timed dispatch to queue completion of the next frame containing the valve. On entry the median moved from 13.3 to 15.0 ms. After visiting other chapters it moved from 17.3 to 14.1 ms. The corresponding 95th percentiles moved from 15.7 to 19.9 ms and 19.8 to 20.5 ms. These mixed observations include scheduling and instrumentation. Physical touch and display presentation still need an external reference.

### Hardware coverage

On a physical Moto running Linux Chromium without GPU access, three visits per build forced the no-WebGPU path using local production bundles. The median time to the last initial fallback status went from 1,125 to 523 ms. Mounted fallbacks fell from 55 to 9 and the corresponding bare canvas backing area from 7.80 to 0.98 megapixels. A forced software WebGPU run timed out. Android Chrome on the Redmi could not be driven from its background shell. These results leave mobile GPU throughput, thermal stability and iOS Safari unverified.

The normal and compatibility Chrome runs each passed 61 tests. The separate package build, published-type consumer and strict source, demo and mobile benchmark type checks ran on the Moto. The standalone fluid module measured 26,987 bytes gzipped against its existing 27,000-byte limit.

## Interaction and gallery

### What merits the first screen

After the valve, Studio leads with Liquid controls. Tapping an example colours the shared file target, making the outcome easy to compare. Glass in motion follows, then refraction, paper, masks, colour, boundaries, orbit and the flow experiments. Section headings and sample names carry the page. The sample popovers hold the code and technical notes. The alternate Colour atlas pairs wide washes with a tighter collection of pigments. Flow lab puts a tall plume beside the converging channel and cylinder wake. Use `?layout=test` to switch among these on the real gallery. Switching below the fold lands at the next design’s opening chapter. Document and keyboard order, the chapter strip and Explore all follow that choice.

The dock travels with a downward scroll. An upward scroll of more than 10 CSS pixels recalls it on touch or desktop. Moving a free pointer up through the top 152 pixels attracts it continuously, with a latch inside 36 pixels. A drag crossing the edge leaves it alone. Keyboard focus brings it back and reduced motion keeps it still. The small header type is an 800-weight instance of the bundled Geist font. Uniting overlapping contours before applying the stroke eliminates internal lines without covering the dye or the counters. Rebuild the subset with `python3 bench/wordmark.py`. Its licence is in `demo/fonts/OFL.txt`.

Ring uses one angular offset per pulse, six equally spaced jets, radius 0.315 heights, speed 2.34 heights/s counterclockwise. For angle θ, its displacement in simulation space is r(cos θ, sin θ) and its velocity is s(−sin θ, cos θ). The dot product vanishes and the signed cross product is rs for all six. Only the horizontal position needs an aspect conversion for UVs. Tests check the first and next pulse, wide and square views and seeded replay. The still fallback uses the same geometry.

### Startup and input measurements

These measurements start from the preceding mobile pass. In a 390 × 844 macOS WKWebView on the M1 Max, the earlier home route requested 20 pipelines. The revised route requests 10. Open and closed flows share the velocity kernel through the existing boundary uniform. On Apple browsers, the gallery omits bloom on the valve and backdrop, shares sharp dye transport with the wordmark and gives Explore a tinted glass surface in place of its own embedded simulation. The published valve preset retains bloom. A new shader can still interrupt an animation. While a drag continues, secondary starts wait for quiet, with a 1.2 s cap.

In the final fresh-host run, the poster loaded at 34 ms. At 419 ms a 2D canvas began tracing the sampled field, producing 127 frames before teardown. A pointer can stir those traces. This preview uses a 76 × 16 velocity sample from the same simulation step as the poster. It cannot solve pressure or update the recorded field. It skips reduced motion and unsupported browsers. A warm visit that finishes within 240 ms of mounting skips the allocation. Rebuild the two assets with `bun bench/inlet.ts`. Only that offline capture reads back a field.

The live valve passed its first validated draw at **4.63 s**, previously **5.76 s**. The twelfth draw was at 4.80 s. The backdrop, last of the initially mounted effects, started at **6.73 s**, previously **14.96 s**. Equivalent fresh-host trials ranged from 4.48 to 4.63 s for the valve and 6.73 to 7.19 s for the backdrop. Shared Metal caches can survive a new host. In particular, a 4 ms glass pipeline in the final run was clearly warm. Treat these as measured runs on this machine, with no guarantee for iOS. The warm valve drew at 342 ms in the last trial.

A pressed stroke now goes straight to its contact point. Hover keeps the easing. A deferred task coalesces contact events across surfaces and can submit the next shared frame early. The animation callback consumes that interval if the task wins. Releasing a quick swipe preserves one final segment. Cancellation discards it. Foreground interaction can exclude the underlying canvas.

Hardware Chrome on the same Mac used the production bundles, 390 × 844 CSS pixels, 3×. Two sessions per build, in alternating order, sampled 32 synthetic touch moves each at 1, 5, 9 and 13 ms after animation callbacks. The measured endpoint was the first queue submission including the valve, followed by completion of that queue's work. All 256 samples completed. The table gives median and 95th percentile in milliseconds.

| Visit | Previous submit | New submit | Previous completion | New completion |
| --- | ---: | ---: | ---: | ---: |
| Initial | 10.75 / 18.7 | 0.4 / 1.1 | 15.25 / 24.7 | 2.7 / 8.5 |
| Return | 9.3 / 19.3 | 0.4 / 1.4 | 14.5 / 24.1 | 4.1 / 13.6 |

Warm native WebKit, 64 moves, had median queue completion of 6 ms and a 95th percentile of 12 ms. These measurements exclude hardware input sampling, browser event delivery before dispatch, compositing and scanout. They do not establish finger-to-display latency or sustained frame rate.

Two Chrome tours using `bun bench/mobile.ts 2` tracked 18.77 MB initially, 73.04 MB at peak and 24.07 MB on return. Each synthetic backdrop move on return caused seven rectangle reads. These are resource descriptors. The physical Moto ran the static fallback in Linux Chromium with the GPU disabled. Initial fallback effects fell from nine to seven, and bare canvas pixels from 983,730 to 868,530. Three visits per build had median last-fallback times of 424 and 468 ms respectively. No startup speedup was demonstrated on that path.

Both normal and compatibility Chrome runs passed 63 checks apiece. Package and consumer type checks ran separately on the Moto. The shared input scheduler and orbital bursts bring standalone gzip sizes to 27,347 bytes for fluid and 13,640 bytes for ink. Their budgets increased by 500 and 250 bytes respectively. The other four limits stayed fixed. The poster and tracer code belong to the demo only.

## Release decisions and next experiments

1. **Keep first contact immediate.** Render the ordinary DOM and a meaningful static state while compiling. Prioritise the effect under the pointer, then the viewport. Capture cold and warm request-to-first-pixel times separately for loading the hero and entering a deep link. Drop a file during compilation, deny storage, navigate away and back, and force device loss. A late result must never replace the user's last choice. A cold drop now leaves an immediate mark. The latest impact plays when the pool becomes available, unless the sample has been released or motion is reduced.
2. **Measure the hand, the simulation and the displayed frame on one clock.** Record touch, pen, trackpad and keyboard traces including release, scroll takeover and cancellation. Use a high-speed camera with a visible input reference for physical latency. Separate event age, queue delay, deliberate inertia and actual presentation. Compare errors on small targets and near edges as in [Jota and colleagues' direct-touch experiments](https://www.tactuallabs.com/papers/howFastIsFastEnoughCHI13.pdf). The current animation tick caps elapsed time at 1/30 s. A slow frame changes elapsed simulation time. Test a bounded accumulator against that behaviour before changing the default. A fast flick should not become a different gesture on a slower screen.
3. **Make sleep and memory page-level properties.** One loop and device per loaded module graph are worth keeping. Multiple bundled copies can still create multiple hosts. Many surfaces still install global pointer listeners, keep resources after leaving view, or animate on a timer. Trace 1, 8 and 25 surfaces over a full scroll and return. Count rect reads, CPU and GPU allocations, submits, resident bytes and energy after settling. Next prototype a shared pointer router with per-frame geometry snapshots. Cache obstacle topology separately from the dye and velocity fields. Include a first-stroke budget so work deferred from scrolling cannot turn into an input hitch.
4. **Validate uncertainty with ensembles.** Capture spatial coverage, residual divergence, dye mass, peak speed, halo contrast, wake circulation and decay over many seeds at 30, 60 and 120 steps per second. Compare quantiles across devices and exact replay on the same backend. Add a paired sparse-line test. The point/line path still uses bounded retries and can intersect solid cells. The shader noise coordinate also has fewer distinct values than the CPU seed. Include long, thin and disconnected masks where a coarse pressure cell can join separate channels. Test the final glyph after CSS composition at fractional zoom, including dark, high-contrast and fallback modes.
5. **Keep the public API small.** The single attachment and plain presets already work across React, Vue and Svelte. Preserve the water API even though the weak examples are gone. Give each shipped example an executable snippet, a useful fallback and an observable user action. The file example's popover shows a minimal injection. The [full interaction](demo/file-splash.ts) includes the crown and recoil. For packaging, compare the packed tarball with the exports and compile each example in a clean consumer. A native host should earn its place through an actual native integration or a measured CPU bottleneck. A second runtime, worker, pass-graph ABI or framework package would each need its own parity and lifecycle tests.

## Where to start the next design pass

Start with raw observations that could falsify the design. Use the original [drop impact recordings](https://victor-lherm.com/en/posts/2020/11/gfm/) to trace crown radius, asymmetry and collapse over time. Compare those to the dye footprint after pressure projection. Use measured optics and a moving strip light to follow the highlight on both walls of a pressed glyph. Use the Tesla flow experiments to compare streaklines through the side channels under reversed forcing. Capture actual fingers overshooting a target, people backing out of a drop and keyboard users repeating one. No usability study was conducted in this sprint.

Three prototypes would answer distinct questions. First, let a user reverse the valve at equal forcing and watch two tracer pulses cross marked stations. Second, let them pull a bead from a colour button into the pool, cancel it by returning to the source and dispense the same amount with Enter. Third, use a thin moving reflection across the Mercury recess to reveal focus while preserving an ordinary focus ring. For each one, hide the explanatory label during the first trial. Record whether the user predicts the consequence, completes the action and can undo it. Remove anything that adds motion without improving the result.

## Glass and first contact

### What gives the button depth

The former Obsidian had a dark contact edge, a narrow return reflection and a low-contrast, smoky fill. The rewrite differentiated a blurred mask at the edge of a tightly cropped canvas. Clamp-to-edge sampling loses the slope along the straight sides of a pill. Increasing the highlight strength alone mostly brightens the caps.

The object form of `fluid({ glass: {} })` computes the signed distance and outward normal of a rounded box at each pixel. Its two reflections face opposite directions. The bevel bends the liquid towards the interior and darkens its edge. A prefiltered sample and four offset taps scatter the liquid before the highlights and the native label are drawn. An irregular silhouette still uses a blurred mask and so has less precise bevel width. Neither path samples unrelated DOM content. The numeric option keeps the old edge treatment.

`obsidian` and the five other fills share the optics. Thickness, frost, refraction and reflectivity occupy uniforms. Adjusting them preserves the velocity field, dye and pipelines. The rounded box needs no extra mask blur. An unstirred fill sleeps after its opening draw. A press on its own button stirs it while foreground controls remain excluded from background splats.

The controls also have a 15,830-byte WebP sheet of the six actual first frames without labels. Regenerate it with `bun bench/buttons.ts` against the local demo after changing the fills. It loads when the row mounts. A cold native WebKit capture showed the complete row at 553 ms with zero live canvases. The sheet finished loading at 119 ms on localhost. On a separate direct visit, the first button became live at 4.87 s and all six at 5.32 s. On the Redmi the file was absent on the opening screen, present while the row was compiling and removed from the rendered styles after startup. The sheet does not simulate motion.

### Cold WebKit

Each cell below is seconds from navigation to the stage reporting a validated first draw. Each visit used a separately compiled, nonpersistent WKWebView host on an M1 Max at 390 × 844 CSS pixels and 2× density. Both production bundles were supplied as self-contained HTML, in the order old, new, new, old, old, new. The first build was the working tree at the start of this sprint. These measurements preceded the button preview sheet and final border handling. Timings cover the opening viewport, excluding the rest of the gallery.

| Cold host | Valve before | Valve after | All opening effects before | All opening effects after |
| --- | ---: | ---: | ---: | ---: |
| 1 | 5.291 | 4.316 | 9.075 | 5.548 |
| 2 | 5.873 | 3.546 | 8.908 | 4.747 |
| 3 | 3.941 | 5.914 | 6.746 | 7.982 |
| Median | 5.291 | 4.316 | 8.908 | 5.548 |

The opening workload went from ten pipeline requests to seven. The valve, wordmark and backdrop use compatible masked shader variants on WebKit. A uniform selects each finish. The demo omits backdrop lighting there. The first resize that needs a blit compiles it on demand and keeps the old textures until the newest size can copy them. A pending compilation no longer consumes an undrawn stroke. A warm repeat of the local page reached the live valve at 195 ms and the complete opening at 451 ms. Sixty-four scripted moves reached queue completion in 2 ms at the median and 3 ms at p95 on that visit.

Three pairs cannot establish a reliable startup bound. The slowest revised valve still took nearly six seconds. A synchronous pipeline experiment blocked the page, and combining the pressure stages or trimming inactive shader source did not give consistent savings. Those experiments were discarded. The next comparison should isolate the cost of the first two shader modules on physical iOS devices with cold and warm caches.

### Redmi input

Redmi K20 Pro Premium, Android 11, Chrome 159, Qualcomm WebGPU adapter, 392 × 744 CSS pixels at 2.75×. The same two production builds ran in alternating order over USB in one local Chrome tab. Each of two visits per build sampled 32 pressed pointer moves on the valve, then another 32 on return from the buttons. Dispatch offsets cycled through 1, 5, 9 and 13 ms after an animation callback. Quantiles use nearest rank across 128 moves per build. No input timed out.

| Time from synthetic dispatch | Before median | After median | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| Submit a frame containing the valve | 2.3 ms | 2.0 ms | 3.9 ms | 5.9 ms |
| Finish the submitted GPU work | 138.6 ms | 36.9 ms | 181.3 ms | 46.6 ms |

The important change was the age of the work reaching the GPU. The mobile demo now requests 96 velocity cells along the short side of the valve, caps its density at 1.5× and omits the separate bloom passes. The desktop preset keeps its higher settings. The gallery waits for actual visibility on small screens. The Android scheduler allows one outstanding animation frame and one additional submission for direct contact. Excess events accumulate into the next stroke. A busy GPU can delay submission, as the higher p95 in the first row shows.

The valve drew roughly 30 frames per second in both versions. The revised page often received 60 animation callbacks per second. Counting callbacks alone would have overstated throughput. Queue completion excludes physical touch sampling, event delivery before dispatch, composition and display scanout. The Android policy still needs checking on faster phones and high-refresh panels.

### Verification and cost

Both the normal and compatibility hardware Chrome runs passed 67 checks. Separate source, package, consumer, demo and capture-script type checks ran on the Moto. The new checks cover actual reflection strength on straight and curved edges, transparent corners, frosted detail attenuation, preserved simulation resources, sleeping and waking, a cold resize race and contact under controlled GPU backpressure.

On the same Moto toolchain, the standalone fluid entry grew from 27,031 to 28,065 bytes gzip. The shared scheduler added 106 bytes to ink. The Mac toolchain measured 28,453 and 13,758 bytes respectively. The limits now allow 28,500 bytes for fluid and 13,850 for ink, up from 27,500 and 13,750. The other four limits are unchanged. The WebP sheet belongs only to the demo.

## Surface interaction and exposure

The gallery now gives both image distortion methods the same opening stroke. In Afloat, only the moving body stirs the water. Adding a drop at capacity reuses the oldest eligible bead and preserves keyboard focus. The flat fallback behind Explore is gone once the moving glass is visible. An embedded fluid accepts its initial dye and adds the accent once per new hover sample.

Three checks exercise the underlying fields.

- Enamel has a depression under the pointer and a raised rim within the same glyph. The GPU test verifies opposing height changes, near-zero net displacement, a deeper response under pressure, recovery after release and unchanged alpha along the outline.
- With seed 4, the 90th to 10th percentile luminance spread at eight simulation seconds was 2.93 levels for Afterglow and 2.51 for Fuzzy on a 255-level scale. At fourteen seconds the spreads were 180.21 and 44.39. Reduced motion skips the opening exposure.
- Thermal uses a closed SVG path with an uneven heat source near the base. The test detects ascent and return flow midway up the pan. With buoyancy disabled, velocity there is zero. The five flames share a separate simulation below the pan. The burner and pan do not exchange energy across their canvases.

Hardware Chrome on the Mac passed all 70 checks. Its WebGPU compatibility mode passed all 69 applicable checks, with the already verified package type check excluded. The standalone fluid entry measured 28,448 bytes gzip. A 390 CSS pixel viewport covered the transparent smoke fallback. A separate browser run with WebGPU disabled confirmed form submission. These checks do not establish a new phone or WebKit performance baseline.

## Cold start and Redmi input

**The 10× target remains open for full WebGPU startup.** Measure a usable first interaction separately from completion of the Metal pipelines. Both matter. The opening page requests about 147 kB instead of 420 kB of gzip bodies at phone size, including HTML and excluding the favicon and headers. The gallery requests the Bosch painting and decodes the patterned cover near their respective sections. A direct link to Refraction loads its own source.

### Fresh WebKit hosts

The M1 Max ran two rounds of four visits per build in alternating pairs, each in a newly compiled, nonpersistent WKWebView host at 390 × 844 CSS pixels and 2× density. The production site used individual assets, gzip, localhost and no HTTP caching. Each repeat used the same host executable with a new process. The table reports the last round on macOS WebKit, using the complete build including the Android input change. They do not estimate an iPhone over a mobile network.

| Time from navigation | Earlier build | Revised |
| --- | ---: | ---: |
| Poster load event | 24 ms | 24 ms |
| First overlay draw issued | 341 ms | 145 ms |
| Validated valve draw, cold | 4,354 ms | 3,537 ms |
| All opening effects, cold | 5,664 ms | 4,657 ms |
| Validated valve draw, repeat | 183 ms | 212 ms |
| All opening effects, repeat | 423 ms | 267 ms |

The first round measured 4.55 to 2.91 s for the cold valve, 5.94 to 3.91 s for all seven effects and 369 to 90 ms for the overlay. Two extra launches of the last build took 3.96 and 3.98 s to reach the valve. This variation is too large to use the fastest run as a target. On repeat visits the first valve draw got about 30 ms slower in the last round. The whole opening finished about 156 ms earlier. Once running, WebKit queue completion showed no consistent improvement. In the last round, medians across the cold hosts were 5.5 ms for both builds and across the repeat hosts were 4.5 ms before and 6 ms after, using 24 scripted moves per visit.

The old overlay drew streaks through a fixed field. The new 152 × 32 grid starts with a measured velocity field, moves momentum, projects it against the channel walls and transports dye. It runs in the demo only, over the poster. The mask is packed with the poster by `bun bench/inlet.ts`. Waiting for a first canvas readback had cost roughly 100 ms in a separate probe. The overlay pauses out of view, respects reduced motion and stays interactive while WebKit compiles the glass after the first valve draw. The full solver starts from the preset and any queued strokes. It does not import the entire temporary field, so the patterns can change at handoff.

On three additional cold hosts per build a scripted tap during compilation changed the sampled canvas pixel after 16, 24 and 32 ms before, and 2, 2 and 4 ms after. The new path writes dye during dispatch. These are readbacks of the 2D layer. Screen presentation still depends on the compositor. The longest early animation callback gap reached 166 ms in the first comparison and 157 ms in the last. An improvement in the first draw time does not guarantee a smooth first quarter second.

The pressure passes now read the two tentative face velocities from a linear buffer. Each pair uses the same eight bytes as the former four-component half-float texel and retains full precision up to projection. Empty parts of the final mask skip lighting and refraction. The startup scheduler no longer inserts a 30 ms wait for every cached surface. The cold valve ranged from 2.83 to 3.83 s in the two paired comparisons. The shader compiler still accounts for most of that time. Retesting on physical iOS hardware remains important.

### A drawing valve can still be broken

On the USB-connected Redmi with Android 11 and Chrome 159, the original solver produced ordinary frame counts but lost the flow. Comparing the first step on the phone and Mac showed matching tentative velocity and divergence to within 0.000001. The first mismatch was the reduction from the fine to the middle pressure grid. The lower half of some workgroups contributed zero. By step six the velocity texture reached 65,504. By step 300 it contained 35,295 nonfinite components in the sampled run.

A smaller workgroup or an additional barrier made the same inputs work on this device. The compatibility path now fences storage as well as workgroup memory. That solution kept the original tiling and performed better than the smaller groups here. The core path is unchanged by the workaround. The new `mobileValve` hardware case checks velocity magnitude at six steps and dye transport beyond 60% of the channel. On the Redmi the largest sampled absolute component was 4.81 and the last was 1.94, with about 3,209 units of blue dye downstream. The previous reading was effectively zero. Desktop compatibility mode alone had missed this failure.

### Latency on a working solver

The comparison build includes only the synchronization fix on top of the old page. Both builds ran locally served production assets on the same phone, at 392 × 744 CSS pixels and 2.75× density. The Android gallery uses 64 cells on the short axis for velocity and 84 for dye, keeps the channel silhouette at 1.5× CSS density and limits the tiny wordmark separately. Explore uses the glass material without a second embedded solver. These settings are local to the gallery.

In two visits per build, Chrome received three horizontal touch drags of 32 moves per visit via its input protocol. All 192 moves per build reached a valve submission, with no cancelled gestures. The new listener takes pressed samples from `pointerrawupdate` when available on Android and ignores a later copy of the same or older sample. Ordinary moves still work. The initial event timestamp through GPU queue completion fell from **55.1 to 35.1 ms** at the median and **64.2 to 43.7 ms** at p95. In a separate comparison with the same phone settings, enabling early input alone reduced that median from 42.7 to 36.5 ms. The timestamps include browser dispatch delay. Neither measurement includes the physical digitizer or display scanout.

A separate script dispatched pressed moves 1, 5, 9 and 13 ms after animation callbacks. It made three visits per build with 32 moves on arrival and 32 after scrolling to Controls and back. Over these 192 moves, median dispatch to submission fell from 2.4 to 1.4 ms, and dispatch to queue completion fell from 40.8 to 18.9 ms. The latter p95 fell from 48.5 to 23.9 ms. The first GPU valve on these repeated navigations took 396 ms before and 361 ms after. The phone stayed in a running Chrome process. This is a reload comparison, not a measurement of starting Chrome with empty device caches.

The gallery tour used one device, reached the deferred glass, distortion and mask examples and returned to the opening without a reported error. Chrome passed 73 checks in normal mode and 72 in compatibility mode, where the already tested package check is skipped. The standalone fluid entry is 28,488 bytes gzipped. The CPU channel and its packed field are demo assets and add nothing to a library import.

## Metal compilation and repeat launches

On the M1 Max, the first validated valve draw took **1.658 s cold and 133 ms on repeat**. This recovers the earlier warm regression on this machine. A cold visit still spends about 1.5 seconds waiting for the first pipelines. The interactive inlet covers that interval.

| Median from navigation | Before | Revised |
| --- | ---: | ---: |
| Cold poster load | 23 ms | 17 ms |
| Cold inlet overlay, first stroke issued | 127 ms | 94 ms |
| Cold valve, validated draw | 3,210 ms | 1,658 ms |
| Cold opening, seven effects validated | 4,279 ms | 2,289 ms |
| Repeat valve, validated draw | 189 ms | 133 ms |
| Repeat opening, seven effects validated | 238 ms | 191 ms |

Each column uses five new WKWebView host executables on macOS 27.2.1, with an immediate second launch of each executable for the repeat measurement. The two production builds ran in alternating order from local HTTP, 390 × 844 CSS pixels at 2×, with a nonpersistent website data store. A fresh executable isolates shader caching on this setup. Cold valve times ranged from 3,010 to 3,545 ms before and 1,622 to 1,717 ms after. The repeat ranges were 153–222 and 104–139 ms. These are small samples on one Mac. The validation marker follows a submitted frame and its WebGPU error scope. Screen presentation can be later.

### Where the time went

A minimal cold compute pipeline with a buffer took 67 ms in an isolated run. Sampling a texture took 428 ms, writing one took 387 ms, and sampling and writing together took 807 ms. Even a tiny kernel paid most of the cost. Changing the order of compilation did little. On the actual page the median wait for the valve's first set of pipelines fell from 2,942 to 1,479 ms.

WebKit now uses one compute entry point for velocity advection, projection and dye transport when dye and display are separate. A uniform selects the operation. The dispatches still run in order with the lower and middle pressure solves between advection and projection. The 16 × 16 projection tile uses four cells per lane on that path. A render pass handles the canvas at every size, so the opening uses four valve pipelines and one additional glass pipeline. Other browsers retain the size threshold and separate kernels.

The repeat launch spent most of its time before the pipeline requests. The gallery can attach the visible opening valve immediately on WebKit and still let the stage check visibility. Fragment links retain the normal placement and observation sequence. Packing the face weights now writes a single typed array without allocating a four-element array per cell. Median time to the first pipeline request fell from 169 to 115 ms on repeat. Deferring the inlet animation delayed visible movement in the trial, so it still starts immediately.

### The next section on a cold visit

In an intermediate build a jump from the opening to the centre of the stove let a partially visible neighbouring canvas take the first compilation slot. Different sharpness and forcing settings also caused three separate translations of the same solver. Fully visible exhibits now take priority within each gallery group. The valve, pan and flame share a pipeline using the existing numerical controls for sharpness, buoyancy, noise and drift.

A diagnostic jump took 5.04 seconds for the pan and 6.77 seconds for the flame in the intermediate build. Two jumps with the new ordering and shared shader took 0.48 and 0.65 seconds for the pan, 2.44 and 3.01 seconds for the flame. The flame still waits for its bloom shaders. These are individual traces from the same layout, separate from the five launch pairs.

### Correctness and responsiveness

On native WebKit, reading back velocity and dye after eleven identical steps gave zero relative error between the separate and shared schedules, both with and without buoyancy and sharpening. The five-second valve check stayed finite and transported dye through the channel. A separate synthetic press during compilation changed the inlet pixel's alpha from 0 to 218 within 4 ms. Across 240 scripted moves per build after startup, dispatch to submission held at a median 1 ms and dispatch to queue completion moved from 4 to 5 ms. Queue completion p95 moved from 12 to 13 ms. A separate check with 384 moves per build across four repeat visits found the same median 5 ms and p95 13 ms on both builds. Neither measure includes hardware input or display scanout.

The Chrome suite passed 76 checks and the compatibility run passed 75, excluding the duplicate package check. The standalone fluid entry is 28,469 bytes gzipped. The responsive dock kept its links clear of the theme control at 21 widths from 320 to 1,232 CSS pixels. The watercolour reset clears queued strokes as well as the simulation, and the Afloat test measures a wake from both attached and detached tips without moving the lens.
