#![doc = include_str!("README.md")]
#![forbid(unsafe_code)]
#![warn(missing_docs)]

mod gpu;
mod grid;

pub use gpu::{Fluid, Solver};

/// The compute module used by both runtimes. Its internal bindings may change
/// between releases. Use [Solver] for the supported Rust API.
pub const SOLVER_WGSL: &str = concat!(
    include_str!("../src/field.wgsl"),
    "\n",
    include_str!("../src/solve.wgsl")
);

/// Maximum simultaneous strokes in one simulation step.
pub const MAX_SPLATS: usize = 64;

/// A Gaussian impulse or a continuous stroke. Coordinates run from zero
/// to one, right and down from the upper left. Values add to the field once.
#[derive(Clone, Copy, Debug)]
pub struct Splat {
    /// Centre of a point impulse or the end of a stroke.
    pub at: [f32; 2],
    /// Optional start of a stroke.
    pub from: Option<[f32; 2]>,
    /// Velocity impulse in domain heights per second.
    pub velocity: [f32; 2],
    /// Additive RGB concentrations. Values above one are allowed.
    pub dye: [f32; 3],
    /// Temperature added to the fourth channel.
    pub heat: f32,
    /// Radius as a fraction of the geometric mean of width and height.
    pub radius: f32,
}

impl Default for Splat {
    fn default() -> Self {
        Self {
            at: [0.5; 2],
            from: None,
            velocity: [0.0; 2],
            dye: [0.0; 3],
            heat: 0.0,
            radius: 0.04,
        }
    }
}

/// Controls applied at the next [Fluid::step]. They do not recompile shaders.
#[derive(Clone, Copy, Debug)]
pub struct Settings {
    /// Velocity damping rate per second, 0 to 1000.
    pub drag: f32,
    /// Dye dissipation rate per second, 0 to 1000.
    pub fade: f32,
    /// Temperature dissipation rate per second, 0 to 1000.
    pub cooling: f32,
    /// Upward acceleration per unit of heat, -1000 to 1000.
    pub buoyancy: f32,
    /// Vorticity confinement strength, 0 to 200.
    pub swirl: f32,
    /// Mix from bilinear to bounded cubic dye transport, 0 to 1.
    pub sharpness: f32,
    /// Constant acceleration in domain heights per second squared.
    pub force: [f32; 2],
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            drag: 0.2,
            fade: 0.2,
            cooling: 1.0,
            buoyancy: 0.0,
            swirl: 5.0,
            sharpness: 0.0,
            force: [0.0; 2],
        }
    }
}

/// Invalid input is rejected before any simulation state changes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Error {
    /// The grid cannot be tiled into the supported pressure levels.
    Grid,
    /// The adapter limits are below this solver's requirements.
    Limits,
    /// The number of mask bytes differs from width times height.
    Mask,
    /// The time step must be positive and no longer than 1/30 second.
    TimeStep,
    /// A setting is non-finite or out of range.
    Settings,
    /// More than [MAX_SPLATS] inputs were provided.
    TooManySplats,
    /// A stroke has a non-finite value or is outside the documented ranges.
    Splat(usize),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Grid => "grid dimensions must be 8..=2048, divisible by 8 or 16 with at most 640 coarse cells",
            Self::Limits => "device limits do not support this fluid grid or its compute pipelines",
            Self::Mask => "expected one mask byte per cell",
            Self::TimeStep => "expected 0 < dt <= 1/30 second",
            Self::Settings => "invalid fluid settings",
            Self::TooManySplats => "at most 64 splats per step",
            Self::Splat(i) => return write!(f, "invalid splat at index {i}"),
        })
    }
}
impl std::error::Error for Error {}

// Matches Params and Splat in field.wgsl. Each row is one 16-byte lane.
// count is the only u32 in Params. The shader reads its bits directly.
struct Frame {
    params: [[f32; 4]; 13],
    splats: [[f32; 16]; MAX_SPLATS],
}

impl Frame {
    fn new(
        size: [u32; 2],
        time: f32,
        dt: f32,
        s: Settings,
        input: &[Splat],
    ) -> Result<Self, Error> {
        if !(dt > 0.0 && dt <= 1.0 / 30.0) {
            return Err(Error::TimeStep);
        }
        if input.len() > MAX_SPLATS {
            return Err(Error::TooManySplats);
        }
        if ![s.drag, s.fade, s.cooling]
            .iter()
            .all(|x| (0.0..=1000.0).contains(x))
            || !(0.0..=200.0).contains(&s.swirl)
            || !(0.0..=1.0).contains(&s.sharpness)
            || ![s.force[0], s.force[1], s.buoyancy]
                .iter()
                .all(|x| x.abs() <= 1000.0)
        {
            return Err(Error::Settings);
        }
        let [w, h] = size.map(|i| i as f32);
        let aspect = w / h;
        let mut wet = [1.0f32, 1.0, 0.0, 0.0];
        let mut splats = [[0.0; 16]; MAX_SPLATS];
        for (i, p) in input.iter().enumerate() {
            let a = p.from.unwrap_or(p.at);
            let b = p.at;
            if !a.into_iter().chain(b).all(|x| (0.0..=1.0).contains(&x))
                || !p
                    .dye
                    .into_iter()
                    .chain([p.heat])
                    .all(|x| (0.0..=1000.0).contains(&x))
                || !p.velocity.iter().all(|x| x.abs() <= 1000.0)
                || !(p.radius > 0.0 && p.radius <= 1.0)
            {
                return Err(Error::Splat(i));
            }
            let r = (p.radius * aspect.sqrt()).max(1e-6);
            for (j, reach) in [r / aspect, r]
                .map(|x| x * 14.0f32.sqrt())
                .into_iter()
                .enumerate()
            {
                wet[j] = wet[j].min(a[j].min(b[j]) - reach);
                wet[j + 2] = wet[j + 2].max(a[j].max(b[j]) + reach);
            }
            splats[i] = [
                a[0],
                a[1],
                b[0],
                b[1],
                p.velocity[0],
                p.velocity[1],
                0.0,
                r,
                p.dye[0],
                p.dye[1],
                p.dye[2],
                0.0,
                p.heat,
                0.0,
                0.0,
                0.0,
            ];
        }
        let mut params = [[0.0; 4]; 13];
        params[0] = [w, h, w, h];
        params[1] = [dt, aspect, s.drag, s.fade];
        params[2] = [s.swirl, 0.0, s.cooling, s.sharpness];
        params[3] = [s.force[0], s.force[1], s.buoyancy, 0.0];
        params[5] = [0.0, time + dt, f32::from_bits(input.len() as u32), 0.0];
        params[10][2] = 1000.0;
        params[11][0] = -1.0;
        params[12] = wet;
        Ok(Self { params, splats })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn uniform_layout_and_validation() {
        let frame = |dt, input: &[Splat]| Frame::new([64, 32], 0.0, dt, Settings::default(), input);
        let s = Splat::default();
        let f = frame(0.01, &[s]).unwrap();
        assert_eq!(std::mem::size_of_val(&f.params), 208);
        assert_eq!(std::mem::size_of_val(&f.splats), 4096);
        assert_eq!(f.params[5][2].to_bits(), 1);
        assert_eq!(f.splats[0][..4], [0.5; 4]);
        assert_eq!(frame(f32::NAN, &[]).err(), Some(Error::TimeStep));
        assert_eq!(frame(0.01, &[s; 65]).err(), Some(Error::TooManySplats));
        assert_eq!(
            frame(0.01, &[Splat { radius: 0.0, ..s }]).err(),
            Some(Error::Splat(0))
        );
    }
}

#[cfg(test)]
mod readback;

#[cfg(test)]
#[test]
#[ignore = "requires a native wgpu adapter"]
fn gpu_walls_and_reset() -> Result<(), Box<dyn std::error::Error>> {
    use readback::pixels;
    let adapter =
        pollster::block_on(wgpu::Instance::default().request_adapter(&Default::default()))?;
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))?;
    let solver = Solver::new(&device, &queue)?;
    const W: usize = 72;
    const H: usize = 48;
    let mask: Vec<u8> = (0..W * H).map(|i| u8::from(i % W != W / 2)).collect();
    let mut fluid = solver.masked(W as u32, H as u32, &mask)?;
    let drive = |fluid: &mut Fluid| -> Result<_, Box<dyn std::error::Error>> {
        fluid.step(
            1. / 60.,
            &[Splat {
                at: [0.395, 0.5],
                velocity: [1., 0.],
                dye: [1., 0.25, 0.],
                heat: 0.5,
                radius: 0.022,
                ..Default::default()
            }],
        )?;
        for _ in 0..8 {
            fluid.step(1. / 60., &[])?;
        }
        pixels(&device, &queue, fluid.dye())
    };
    let first = drive(&mut fluid)?;
    assert!(first.iter().flatten().all(|x| x.is_finite()));
    assert!(first.iter().any(|c| c[0] > 0.1 && c[3] > 0.01));
    assert!(first
        .iter()
        .enumerate()
        .filter(|(i, _)| i % W >= W / 2)
        .all(|(_, c)| *c == [0.; 4]));
    let v = pixels(&device, &queue, fluid.velocity())?;
    assert!(v.iter().flatten().all(|x| x.is_finite()));
    assert!(v.iter().any(|c| c[0].abs() > 0.001));
    for row in v.as_chunks::<{ W + 1 }>().0 {
        assert_eq!(row[W / 2][0], 0.);
        assert_eq!(row[W / 2 + 1][0], 0.);
    }
    fluid.reset();
    for t in [fluid.dye(), fluid.velocity()] {
        assert!(pixels(&device, &queue, t)?
            .iter()
            .flatten()
            .all(|&x| x == 0.));
    }
    let replay = drive(&mut fluid)?;
    assert!(first
        .iter()
        .flatten()
        .zip(replay.iter().flatten())
        .all(|(a, b)| (a - b).abs() < 0.001));
    Ok(())
}
