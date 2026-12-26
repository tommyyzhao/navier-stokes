/** Bundles the library and strips comments and indentation from WGSL. `bun build.ts`. */
import { basename } from 'node:path';
import { $, type BunPlugin } from 'bun';

export const wgsl: BunPlugin = {
	name: 'wgsl',
	setup(build) {
		build.onLoad({ filter: /\.wgsl$/ }, async ({ path }) => ({
			loader: 'text',
			contents: (await Bun.file(path).text()).replace(/\/\/.*$/gm, '').replace(/^\s+|\s+$/gm, '').replace(/\s*([{}();,=<>+*/|&:?-])\s*/g, '$1').replace(/\n+/g, ' ')
		}));
	}
};

export async function bundle(entrypoints: string[], extra: Partial<Bun.BuildConfig> = {}) {
	const result = await Bun.build({ entrypoints, format: 'esm', target: 'browser', minify: true, plugins: [wgsl], ...extra });
	if (!result.success) throw new AggregateError(result.logs);
	return result.outputs;
}

const ENTRIES = ['index', 'metaball', 'water', 'ink', 'glass', 'jelly', 'presets'];
if (import.meta.main) {
	const old = new Set(await Array.fromAsync(new Bun.Glob('*').scan('dist')).catch(() => []));
	// Split, so that entry points used together share one GPU device and one animation loop.
	for (const out of await bundle(ENTRIES.map((e) => `src/${e}.ts`), { outdir: 'dist', splitting: true, naming: { chunk: 'shared-[hash].[ext]' } })) {
		old.delete(basename(out.path));
		console.log(out.path, out.size, 'gzip', Bun.gzipSync(new Uint8Array(await out.arrayBuffer())).length);
	}
	await $`bunx tsc -p . --noEmit false --declaration --emitDeclarationOnly --stripInternal --outDir dist/types --rootDir .`;
	// Only what the entry points mention: no WebGPU types leak, so users need no extra type packages.
	for (const name of [...ENTRIES, 'attach', 'options', 'shape', 'drops', 'soft']) {
		await Bun.write(`dist/${name}.d.ts`, (await Bun.file(`dist/types/src/${name}.d.ts`).text()).replace(/(from '\.\/\w+)\.ts'/g, "$1.js'"));
	}
	for (const name of old) if (name.endsWith('.js')) await $`rm dist/${name}`; // only now, so a page being served meanwhile never finds them missing
	await $`rm -rf dist/types`;
}
