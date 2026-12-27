# navier-stokes

A 2D fluid solver for applications that already draw with [wgpu](https://docs.rs/wgpu/31/). Give it a device and its queue, then sample dye and velocity textures in your own renderer. Each step submits GPU work without a CPU readback. The [web package](https://www.npmjs.com/package/navier-stokes) uses the same WGSL solver and adds browser effects and input handling.

```sh
cargo add navier-stokes@0.2 wgpu@31
```

```rust
use navier_stokes::{Solver, Splat};

# fn simulate(device: &wgpu::Device, queue: &wgpu::Queue) -> Result<(), navier_stokes::Error> {
let solver = Solver::new(device, queue)?;
let mut fluid = solver.fluid(192, 128)?;
fluid.settings.buoyancy = 0.8;
fluid.step(1.0 / 60.0, &[Splat {
    at: [0.5, 0.85],
    velocity: [0.0, -0.35],
    dye: [1.0, 0.12, 0.02],
    heat: 0.7,
    ..Default::default()
}])?;
fluid.step(1.0 / 60.0, &[])?;
let view = fluid.dye().create_view(&Default::default());
# Ok(())
# }
```

## Using the fields

- Construct one `Solver` per device and reuse it. Default WebGPU device limits suffice. Keep a `Fluid` per independent domain. The library leaves presentation, input, timing, device errors and device loss recovery to the host.
- Use a fixed step such as 1/60 s. Split larger intervals into steps of at most 1/30 s. Apply an impulse once, or supply strokes on successive steps for a continuous source. Up to 64 splats fit in a step.
- Positions run from 0 to 1, right and down from the top left. Velocity is measured in domain heights per second. A radius of 0.03 means 3% of the geometric mean of width and height. Use radii in (0, 1], velocity components in ±1000 and dye and heat in 0–1000. Prefer small impulses. Invalid input returns an error before submission.
- Both outputs are `Rgba16Float`. The dye texture has one texel per cell. RGB holds additive concentrations and the fourth channel holds temperature. Map concentrations to display colours in the renderer and supply your own opacity. The velocity texture is one texel larger on both axes. RG holds the velocities on the left and top cell faces, BA the cell-centred vector. Sample the current textures again after each step as the buffers alternate.
- The outer wall is closed. For obstacles use `solver.masked(width, height, &mask)` with one byte per cell, top row first. Zero marks a solid cell. Any other value admits flow. Calling `reset()` clears the fields and clock while preserving the walls and settings.
- Each dimension must be 8–2048 cells. Use multiples of 8 up to 40,960 cells total. Larger grids must be multiples of 16 up to 163,840 cells total. For example, 192×128 and 512×320 both fit. The limit keeps the coarsest pressure grid within 640 cells.

The pressure solver uses a staggered velocity grid, tiled relaxation and a precomputed coarse inverse. Static walls and the coarse solve are prepared on the CPU at construction. The five GPU dispatches advance velocity, restrict pressure residuals, solve the middle level, project velocity and transport dye. Different GPUs can round differently.

## Native example

From the [source checkout](https://github.com/tommyyzhao/navier-stokes), run `cargo run --example plume -- plume.ppm` to draw two heated jets around a circular obstacle. The example needs a compute-capable GPU and saves one frame without opening a window. See [the example source](https://github.com/tommyyzhao/navier-stokes/blob/main/rust/examples/plume.rs) for texture readback.

MIT
