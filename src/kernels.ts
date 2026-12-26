import fieldSource from './field.wgsl';
import type { Constants, Gpu, Job } from './gpu.ts';
import paintSource from './paint.wgsl';
import solveSource from './solve.wgsl';

/** Bindings each entry point reads or writes, so bind groups can be built from one table of resources. */
const USES = {
	advance: [0, 1, 2, 3, 5, 8, 13], lower: [2, 7, 8, 10, 12, 14, 18], middle: [9, 10, 11, 12, 15, 16], upper: [0, 2, 6, 7, 8, 9, 11, 12, 13, 18],
	glow: [0, 1, 3, 13, 19, 20], spread: [0, 1, 3, 13], sparks: [0, 1, 2, 3, 4, 17, 19, 20], fold: [0, 1, 2, 13, 19],
	both: [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 19, 20], bothSmall: [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 13, 19, 20], paintSmall: [0, 1, 2, 3, 6, 7, 8, 9, 10, 19, 20], carry: [0, 1, 2, 3, 4, 5, 13], paint: [0, 1, 2, 3, 6, 7, 8, 9, 10, 19, 20], fill: [0, 5], copy: [1, 3], glint: [0, 1, 2, 6]
} as const;
export type Entry = keyof typeof USES;

/** Cells around each 16x16 tile, one more than the relaxation sweeps that finish the pressure solve. */
const HALO = 5;
export const FIELD = 'rgba16float' as const;
const SOLVE = `const HALO=${HALO};${fieldSource}${solveSource}`, PAINT = fieldSource + paintSource, OVER: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };

/** One of the fluid's shaders with the given parts switched on. */
export function kernel({ job, format }: Gpu, entry: Entry, constants: Constants = {}): Job {
	const use = (code: string, targets?: GPUTextureFormat | GPUColorTargetState[], vertex?: string) => job(code, entry, USES[entry], constants, targets, vertex);
	if (entry === 'bothSmall' || entry === 'paintSmall') return use(PAINT);
	if (entry === 'both') return use(PAINT, [{ format }, { format: FIELD }]);
	if (entry === 'paint') return use(PAINT, format);
	if (entry === 'glint') return use(PAINT, [{ format, blend: { color: OVER, alpha: OVER } }], 'spark');
	return entry === 'fill' || entry === 'copy' ? use(PAINT, FIELD) : use(SOLVE);
}
