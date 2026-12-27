/** Type check only, against the published declarations and without WebGPU types: what a user's editor sees. */
import { fluid, type FluidOptions, type FluidGlass } from '../../dist/index.js';
import { flame, obsidian } from '../../dist/presets.js';
const options: FluidOptions = { ...flame, fade: 2 };
export const view = <canvas ref={fluid(options)} />;
// @ts-expect-error misspelt options are caught
fluid({ fadee: 1 });

const glass: FluidGlass = { thickness: 0.09, frost: 0.02, reflectivity: 0.5, refraction: 0.7 };
export const mineral = <button ref={fluid({ ...obsidian, glass })}>Obsidian</button>;
fluid({ glass: 0.6 });
// @ts-expect-error a frost radius is numeric
fluid({ glass: { frost: 'heavy' } });
