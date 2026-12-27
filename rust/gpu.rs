use crate::{
    grid::{inverse, Grid},
    Error, Frame, Settings, Splat, SOLVER_WGSL,
};
use wgpu::{util::DeviceExt, BindingResource as Resource, BufferUsages as B, TextureUsages as T};

/// Compiled pipelines shared by any number of independent fluids on one device.
#[derive(Clone)]
pub struct Solver {
    device: wgpu::Device,
    queue: wgpu::Queue,
    evolve: wgpu::ComputePipeline,
    lower: wgpu::ComputePipeline,
    middle: wgpu::ComputePipeline,
}

impl Solver {
    /// Compile once per device. Supply the queue returned with that device.
    /// The default WebGPU limits suffice. Validation errors from wgpu use
    /// the host application's normal device error handler.
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Result<Self, Error> {
        let l = device.limits();
        if l.max_compute_invocations_per_workgroup < 256
            || l.max_compute_workgroup_size_x < 16
            || l.max_compute_workgroup_size_y < 16
            || l.max_compute_workgroup_storage_size < 12_288
            || l.max_storage_buffers_per_shader_stage < 7
            || l.max_storage_textures_per_shader_stage < 1
            || l.max_uniform_buffer_binding_size < 4096
            || l.max_uniform_buffers_per_shader_stage < 4
            || l.max_sampled_textures_per_shader_stage < 3
            || l.max_bindings_per_bind_group < 23
        {
            return Err(Error::Limits);
        }
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("navier-stokes"),
            source: wgpu::ShaderSource::Wgsl(SOLVER_WGSL.into()),
        });
        let pipeline = |entry, constants| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                module: &module,
                layout: None,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions {
                    constants,
                    ..Default::default()
                },
                cache: None,
            })
        };
        Ok(Self {
            device: device.clone(),
            queue: queue.clone(),
            evolve: pipeline("evolve", &[("SHARP", 1.), ("STIRRED", 1.), ("MASK", 1.)]),
            lower: pipeline("lower", &[]),
            middle: pipeline("middle", &[]),
        })
    }

    /// Create a closed rectangle, initially at rest. See [crate] for grid sizes.
    pub fn fluid(&self, width: u32, height: u32) -> Result<Fluid, Error> {
        let grid = Grid::new(width, height)?;
        self.create(&grid, vec![255; grid.width * grid.height])
    }

    /// Create a closed domain with static obstacles. The mask is row-major,
    /// top row first, with one byte per grid cell. Zero is solid, nonzero is fluid.
    pub fn masked(&self, width: u32, height: u32, mask: &[u8]) -> Result<Fluid, Error> {
        let grid = Grid::new(width, height)?;
        if mask.len() != grid.width * grid.height {
            return Err(Error::Mask);
        }
        self.create(
            &grid,
            mask.iter().map(|&x| if x == 0 { 0 } else { 255 }).collect(),
        )
    }

    fn create(&self, grid: &Grid, wet: Vec<u8>) -> Result<Fluid, Error> {
        let device = &self.device;
        let [w, h] = [grid.width as u32, grid.height as u32];
        let cells = u64::from(w) * u64::from(h);
        let dims = (grid.width / grid.scale, grid.height / grid.scale);
        let n = dims.0 * dims.1;
        let largest =
            (8 * u64::from(w + 1) * u64::from(h + 1)).max((n * n.next_multiple_of(32) * 4) as u64);
        let limits = device.limits();
        if w.max(h) + 1 > limits.max_texture_dimension_2d
            || largest > limits.max_storage_buffer_binding_size
            || largest > limits.max_buffer_size
        {
            return Err(Error::Limits);
        }

        let buffer = |label, size, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage,
                mapped_at_creation: false,
            })
        };
        let upload = |label, contents: &[u8], usage| {
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(label),
                contents,
                usage,
            })
        };
        let params = buffer("Params", 208, B::UNIFORM | B::COPY_DST);
        let inputs = buffer("Splats", 4096, B::UNIFORM | B::COPY_DST);
        let pressure = [(); 2].map(|_| buffer("pressure", 4 * cells, B::STORAGE | B::COPY_DST));
        let divergence = buffer("divergence", 4 * cells, B::STORAGE);
        let tentative = buffer(
            "tentative velocity",
            8 * u64::from(w + 1) * u64::from(h + 1),
            B::STORAGE,
        );
        let mid_pressure = buffer("middle pressure", cells / 4, B::STORAGE);
        let mid_rhs = buffer("middle residual", cells / 4, B::STORAGE);
        let [fine, mid] = [1, 4].map(|s| {
            upload(
                "faces",
                bytemuck::cast_slice(&grid.faces(&wet, s)),
                B::STORAGE,
            )
        });
        let (stride, g) = inverse(dims.0, dims.1, &grid.faces(&wet, grid.scale));
        let coarse = buffer("coarse residual", 4 * stride as u64, B::STORAGE);
        let matrix = upload(
            "coarse pressure inverse",
            bytemuck::cast_slice(&g),
            B::STORAGE,
        );
        let level = upload(
            "Level",
            bytemuck::cast_slice(&[
                w / 4,
                h / 4,
                grid.scale as u32 / 4,
                stride as u32,
                0,
                0,
                0,
                0,
            ]),
            B::UNIFORM,
        );
        let phases = [0u32, 1, 2].map(|i| upload("phase", bytemuck::bytes_of(&i), B::UNIFORM));

        let descriptor = |label, pad, format, usage| wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width: w + pad,
                height: h + pad,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
            texture_binding_view_dimension: None,
        };
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let mask = device
            .create_texture_with_data(
                &self.queue,
                &descriptor("mask", 0, wgpu::TextureFormat::R8Unorm, T::TEXTURE_BINDING),
                Default::default(),
                &wet,
            )
            .create_view(&Default::default());
        let fields = |name, pad| {
            [(); 2].map(|_| {
                device.create_texture(&descriptor(
                    name,
                    pad,
                    wgpu::TextureFormat::Rgba16Float,
                    T::TEXTURE_BINDING | T::STORAGE_BINDING | T::COPY_SRC | T::RENDER_ATTACHMENT,
                ))
            })
        };
        let velocity = fields("velocity", 1);
        let dye = fields("dye", 0);
        let v = velocity
            .each_ref()
            .map(|t| t.create_view(&Default::default()));
        let d = dye.each_ref().map(|t| t.create_view(&Default::default()));
        // Bind once for each orientation. The groups retain all resources,
        // including scratch storage that the CPU never touches again.
        let bind = |pipeline: &wgpu::ComputePipeline, bindings: &[(u32, Resource<'_>)]| {
            let entries: Vec<_> = bindings
                .iter()
                .map(|(binding, resource)| wgpu::BindGroupEntry {
                    binding: *binding,
                    resource: resource.clone(),
                })
                .collect();
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &entries,
            })
        };
        let middle = bind(
            &self.middle,
            &[
                (9, mid_pressure.as_entire_binding()),
                (10, mid_rhs.as_entire_binding()),
                (11, mid.as_entire_binding()),
                (12, level.as_entire_binding()),
                (15, coarse.as_entire_binding()),
                (16, matrix.as_entire_binding()),
            ],
        );
        let groups = [0, 1].map(|read| {
            let write = 1 - read;
            let lower = bind(
                &self.lower,
                &[
                    (7, divergence.as_entire_binding()),
                    (8, fine.as_entire_binding()),
                    (10, mid_rhs.as_entire_binding()),
                    (12, level.as_entire_binding()),
                    (14, coarse.as_entire_binding()),
                    (18, pressure[read].as_entire_binding()),
                    (21, tentative.as_entire_binding()),
                ],
            );
            let evolve = |phase: usize, vel, output| {
                bind(
                    &self.evolve,
                    &[
                        (0, params.as_entire_binding()),
                        (1, Resource::Sampler(&sampler)),
                        (2, Resource::TextureView(vel)),
                        (3, Resource::TextureView(&d[read])),
                        (4, Resource::TextureView(&mask)),
                        (5, inputs.as_entire_binding()),
                        (6, pressure[write].as_entire_binding()),
                        (7, divergence.as_entire_binding()),
                        (8, fine.as_entire_binding()),
                        (9, mid_pressure.as_entire_binding()),
                        (11, mid.as_entire_binding()),
                        (12, level.as_entire_binding()),
                        (13, Resource::TextureView(output)),
                        (18, pressure[read].as_entire_binding()),
                        (21, tentative.as_entire_binding()),
                        (22, phases[phase].as_entire_binding()),
                    ],
                )
            };
            Groups {
                advance: evolve(0, &v[read], &v[write]),
                lower,
                project: evolve(1, &v[read], &v[write]),
                carry: evolve(2, &v[write], &d[write]),
            }
        });
        Ok(Fluid {
            solver: self.clone(),
            size: [w, h],
            settings: Settings::default(),
            time: 0.0,
            read: 0,
            params,
            inputs,
            pressure,
            velocity,
            dye,
            groups,
            middle,
        })
    }
}

struct Groups {
    advance: wgpu::BindGroup,
    lower: wgpu::BindGroup,
    project: wgpu::BindGroup,
    carry: wgpu::BindGroup,
}

/// A GPU-resident simulation. Create it with [Solver::fluid] or [Solver::masked].
pub struct Fluid {
    /// Mutable physical controls. Changes take effect at the next step.
    pub settings: Settings,
    solver: Solver,
    size: [u32; 2],
    time: f32,
    read: usize,
    params: wgpu::Buffer,
    inputs: wgpu::Buffer,
    pressure: [wgpu::Buffer; 2],
    velocity: [wgpu::Texture; 2],
    dye: [wgpu::Texture; 2],
    groups: [Groups; 2],
    middle: wgpu::BindGroup,
}

impl Fluid {
    /// Current rgba16float texture, containing additive RGB dye and heat.
    /// The current texture alternates after every step. Borrow it again when drawing.
    pub fn dye(&self) -> &wgpu::Texture {
        &self.dye[self.read]
    }
    /// Current rgba16float texture, one texel wider and taller than the grid.
    /// RG are the left and top face velocities and BA the cell-centred velocity.
    pub fn velocity(&self) -> &wgpu::Texture {
        &self.velocity[self.read]
    }

    /// Advance by up to 1/30 second and submit to the shared queue. A later
    /// submission can sample the result immediately without waiting on the CPU.
    pub fn step(&mut self, dt: f32, splats: &[Splat]) -> Result<(), Error> {
        let frame = Frame::new(self.size, self.time, dt, self.settings, splats)?;
        let solver = &self.solver;
        solver
            .queue
            .write_buffer(&self.params, 0, bytemuck::cast_slice(&frame.params));
        if !splats.is_empty() {
            solver.queue.write_buffer(
                &self.inputs,
                0,
                bytemuck::cast_slice(&frame.splats[..splats.len()]),
            );
        }
        let mut encoder = solver.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            let g = &self.groups[self.read];
            let [w, h] = self.size;
            for (pipeline, group, x, y, tile) in [
                (&solver.evolve, &g.advance, w + 1, h + 1, 8),
                (&solver.lower, &g.lower, w, h, 16),
                (&solver.middle, &self.middle, w, h, 32),
                (&solver.evolve, &g.project, w, h, 16),
                (&solver.evolve, &g.carry, w, h, 8),
            ] {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, group, &[]);
                pass.dispatch_workgroups(x.div_ceil(tile), y.div_ceil(tile), 1);
            }
        }
        solver.queue.submit([encoder.finish()]);
        self.read = 1 - self.read;
        self.time += dt;
        Ok(())
    }

    /// Restore the initial empty fields and clock, keeping settings and walls.
    pub fn reset(&mut self) {
        let mut encoder = self
            .solver
            .device
            .create_command_encoder(&Default::default());
        for p in &self.pressure {
            encoder.clear_buffer(p, 0, None);
        }
        // Render clears work without the optional CLEAR_TEXTURE device feature.
        for t in self.velocity.iter().chain(&self.dye) {
            let view = t.create_view(&Default::default());
            encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
        }
        self.solver.queue.submit([encoder.finish()]);
        self.read = 0;
        self.time = 0.0;
    }
}
