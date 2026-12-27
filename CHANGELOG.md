# Changelog

## 0.2.0

### Web

- Added a frosted casing to `fluid` with independent thickness, frost, refraction and reflectivity. The `obsidian` preset uses it. Numeric `glass` values still work.
- Added `maxDpr` to all four WebGPU effects, `pointer.exclude`, orbital bursts, heat emission and timed exposure for marbling.
- Improved direct touch response, WebKit pipeline reuse, Android compatibility, resize handling, device recovery and cleanup during asynchronous initialization.
- Added contact-triggered ripples on a child selector, pressure deformation in enamel, pointer dye injection in embedded fluids and wakes from deforming bodies.
- Updated the gallery, including a brighter Tesla valve inlet, file drops, live HTML, the thermal vessel and a responsive navigation bar.

### Upgrading from 0.1.0

- `ink().reset()` now clears queued strokes and leaves blank paper. Set `wash: false` for a blank first mount too. To reproduce a painting, replay its dabs.
- The mercury look now defaults to mercury motion and engraves single-button labels. Choose `material: 'water'` or `emboss: false` to override these defaults.
- Afterglow and Fuzzy gradually develop from the background. Set `develop: 0` on a copy of the preset’s `fill` object to skip the opening. The Ring, Thermal, Reveal and Tesla valve presets have new tuning. Recheck snapshots for preset-based scenes.

### Rust

- First crate release. The `wgpu` 31 host runs the shared WGSL solver on static closed domains. It exposes GPU textures for dye, heat and staggered velocity, with a headless example and native GPU regression test.

## 0.1.0

Initial browser package with framework-independent attachments, six effect factories and the presets entry point.
