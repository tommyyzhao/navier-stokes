/** Type check only, against the published declarations and without WebGPU types: what a user's editor sees. */
import { fluid, type FluidOptions } from '../../dist/index.js';
import { flame } from '../../dist/presets.js';
const options: FluidOptions = { ...flame, fade: 2 };
export const view = <canvas ref={fluid(options)} />;
// @ts-expect-error misspelt options are caught
fluid({ fadee: 1 });
