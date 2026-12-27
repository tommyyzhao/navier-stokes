//! cargo run --example plume -- plume.ppm
#[path = "../readback.rs"]
mod readback;

use navier_stokes::{Solver, Splat};
use std::{
    fs::File,
    io::{BufWriter, Write},
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let output = std::env::args_os()
        .nth(1)
        .ok_or("pass an output file, e.g. plume.ppm")?;
    let adapter =
        pollster::block_on(wgpu::Instance::default().request_adapter(&Default::default()))?;
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))?;
    let solver = Solver::new(&device, &queue)?;
    const W: u32 = 256;
    const H: u32 = 192;
    // Two jets of warm dye rising around a circular obstruction.
    let mask: Vec<u8> = (0..W * H)
        .map(|i| {
            let x = (i % W) as i32 - 128;
            let y = (i / W) as i32 - 105;
            u8::from(x * x + y * y > 21 * 21)
        })
        .collect();
    let mut fluid = solver.masked(W, H, &mask)?;
    fluid.settings.buoyancy = 0.8;
    fluid.settings.sharpness = 0.8;
    fluid.settings.swirl = 12.0;
    for frame in 0..150 {
        let drift = (frame as f32 * 0.09).sin() * 0.014;
        let jets = [
            ([0.48 + drift, 0.91], [0.18, 0.032, 0.004]),
            ([0.52 + drift, 0.91], [0.004, 0.06, 0.21]),
        ]
        .map(|(at, dye)| Splat {
            at,
            dye,
            heat: 0.1,
            radius: 0.018,
            velocity: [0., -0.08],
            ..Default::default()
        });
        fluid.step(1.0 / 60.0, &jets)?;
    }
    let pixels = readback::pixels(&device, &queue, fluid.dye())?;
    let mut file = BufWriter::new(File::create(output)?);
    write!(file, "P6\n{W} {H}\n255\n")?;
    for [r, g, b, _] in pixels {
        file.write_all(&[r, g, b].map(|v| (255.0 * (1.0 - (-v).exp()).sqrt()) as u8))?;
    }
    file.flush()?;
    Ok(())
}
