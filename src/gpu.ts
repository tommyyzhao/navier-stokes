export type Constants = Record<string, number>;
export type Table = Record<number, GPUBuffer | GPUTextureView | GPUSampler>;
/** A pipeline that may still be compiling, and how to bind resources to it. */
export interface Job { pipeline?: GPUComputePipeline | GPURenderPipeline; readonly ready: Promise<unknown>; bind(table: Table): GPUBindGroup; /** Group 1: the canvas that `CANVAS` stands for in the shader. */ onto(canvas: GPUTextureView): GPUBindGroup }

/** Canvases with more pixels than this are cheaper to draw than to write from a compute pass (M1 Max: about 40 µs for the pass against 60 µs per million pixels). */
export const LARGE = { pixels: 6e5 };
// On WebKit a storage-texture write adds a second expensive Metal translation
// to a sampling shader. Share the render variant across all canvas sizes.
export const isLarge = (width: number, height: number) => compiling.stops || width * height > LARGE.pixels;

export interface Gpu {
	device: GPUDevice;
	format: GPUTextureFormat;
	sampler: GPUSampler;
	/**
	 * One shader with the given parts switched on, compiled once per page, off the main thread. `uses` lists the
	 * bindings of `entry`, and `targets` is what it draws to, if it draws.
	 */
	job(code: string, entry: string, uses: readonly number[], constants?: Constants, targets?: GPUTextureFormat | GPUColorTargetState[], vertex?: string): Job;
	/** A shader's picture: its `draw` for a large canvas, its `paint` for a small one. */
	painter(large: boolean, code: string, uses: readonly number[], constants?: Constants): Job;
}

/** Shaders on their way. Safari compiles one at a time, and stops the page when a canvas is set up or shown meanwhile. */
export const compiling = { count: 0, stops: Boolean(globalThis.navigator?.vendor?.startsWith('Apple')) };

let shared: Promise<Gpu | null> | undefined;

/** One device and one set of pipelines per page. Resolves to null when WebGPU is unavailable. */
export function gpu(): Promise<Gpu | null> {
	return (shared ??= open().catch((error) => {
		console.error('navier-stokes:', error);
		return null;
	}));
}

async function open(): Promise<Gpu | null> {
	// Chrome on Android 10 and 11 has only a reduced WebGPU, which has to be asked for by name. Where there is more, this gets more.
	const adapter = await globalThis.navigator?.gpu?.requestAdapter({ featureLevel: 'compatibility' });
	if (!adapter) return null;
	const device = await adapter.requestDevice({
		requiredFeatures: (['core-features-and-limits', 'bgra8unorm-storage'] as GPUFeatureName[]).filter((f) => adapter.features.has(f)),
		requiredLimits: { maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 128 } // the reduced kind promises less, but the phones can do it
	});
	device.lost.then(() => (shared = undefined));
	const format = device.features.has('bgra8unorm-storage') ? navigator.gpu.getPreferredCanvasFormat() : 'rgba8unorm', jobs = new Map<string, Job>(), modules = new Map<string, GPUShaderModule>();
	const gpu: Gpu = {
		device, format,
		sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }),
		job(code, entryPoint, uses, constants = {}, targets, vertex = 'corner') {
			const key = entryPoint + JSON.stringify([constants, targets]) + code, known = jobs.get(key);
			if (known) return known;
			let module = modules.get(code);
			if (!module) {
				// Chrome's compatibility backend on the Redmi lost the second
				// half of 256-lane tiles after a single shared-memory barrier.
				// Fence both memory spaces there. Core WebGPU keeps the lean path.
				let source = code.replaceAll('CANVAS', format);
				if (!device.features.has('core-features-and-limits'))
					source = source.replaceAll('workgroupBarrier();', 'storageBarrier();workgroupBarrier();');
				modules.set(code, (module = device.createShaderModule({ code: source })));
			}
			const pipeline: Promise<GPUComputePipeline | GPURenderPipeline> = targets
				? device.createRenderPipelineAsync({
					layout: 'auto', vertex: { module, entryPoint: vertex, buffers: vertex === 'spark' ? [{ arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }] : [] }, primitive: { topology: vertex === 'corner' ? 'triangle-list' : 'triangle-strip' },
					fragment: { module, entryPoint, constants, targets: typeof targets === 'string' ? [{ format: targets }] : targets }
				})
				: device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint, constants } });
			compiling.count++;
			const made: Job = {
				ready: pipeline.then((p) => { made.pipeline = p; }).finally(() => { compiling.count--; }),
				bind: (table) => device.createBindGroup({
					layout: made.pipeline!.getBindGroupLayout(0),
					entries: uses.map((binding) => { const r = table[binding]; return { binding, resource: r instanceof GPUBuffer ? { buffer: r } : r }; })
				}),
				onto: (resource) => device.createBindGroup({ layout: made.pipeline!.getBindGroupLayout(1), entries: [{ binding: 0, resource }] })
			};
			jobs.set(key, made);
			return made;
		},
		painter: (large, code, uses, constants) => gpu.job(code, large ? 'draw' : 'paint', uses, constants, large ? format : undefined)
	};
	return gpu;
}
