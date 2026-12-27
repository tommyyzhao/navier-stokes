/** Bundles the library and strips comments and indentation from WGSL. `bun build.ts`. */
import { basename } from 'node:path';
import { $, type BunPlugin } from 'bun';

// Reuse the same short local names in unrelated WGSL functions. Strip
// comments first so braces in documentation can't affect the scan.
function shorten(source: string) {
	const code = source.replace(/\/\/.*$/gm, '');
	let result = '', start = 0;
	for (const fn of code.matchAll(/\bfn\s+\w+[^{]*\{/g)) {
		const from = fn.index + fn[0].indexOf('(');
		let end = fn.index + fn[0].length;
		for (let depth = 1; depth && end < code.length; end++) {
			if (code[end] === '{') depth++;
			if (code[end] === '}') depth--;
		}
		const body = code.slice(from, end), words = new Set(body.match(/\b\w+\b/g));
		const free = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(c => !words.has(c));
		const names = new Map<string, string>();
		const reserved = new Set([...body.matchAll(/\b(\w+)\s*\(|@builtin\((\w+)\)/g)].map(m => m[1] ?? m[2]));
		// Parameter and local declarations only. Member accesses, including
		// swizzles, and host-facing entry points keep their own namespace.
		for (const [, name] of [...fn[0].matchAll(/\b(\w{2,})\s*:/g), ...body.matchAll(/\b(?:let|var)\s+(\w{2,})/g)])
			if (free.length && !names.has(name) && !reserved.has(name)) names.set(name, free.shift()!);
		result += code.slice(start, from) + body.replace(/(?<![.@])\b\w+\b/g, word => names.get(word) ?? word);
		start = end;
	}
	return result + code.slice(start);
}

// Each module is field + one of solve or paint. Give shared helpers
// identical short names in both. Keep entry points and overrides public.
const files = ['field', 'solve', 'paint'].map((name) => `${import.meta.dir}/src/${name}.wgsl`);
async function kernels() {
	const sources = await Promise.all(files.map((file) => Bun.file(file).text()));
	const code = sources.join('\n').replace(/\/\/.*$/gm, ''), names = new Map<string, string>();
	const used = new Set(code.match(/\b\w+\b/g));
	let id = 0;
	for (const [, name] of code.matchAll(/(?:^|[};])\s*fn\s+(\w+)\s*\(/g)) {
		let short: string;
		do short = 'z' + (id++).toString(36); while (used.has(short));
		names.set(name, short);
	}
	// Members longer than a swizzle are private to our WGSL structs. Only
	// rename their declarations and member accesses, never host overrides.
	const members = new Map<string, string>();
	for (const [, body] of code.matchAll(/\bstruct\s+\w+\s*\{([^}]*)\}/g)) {
		for (const [, name] of body.matchAll(/\b(\w{5,})\s*:/g))
			if (!members.has(name)) {
				let short: string;
				do short = 'm' + (id++).toString(36); while (used.has(short));
				members.set(name, short);
			}
	}
	return new Map(files.map((file, i) => [file, shorten(sources[i])
		.replace(/\b\w+(?=\s*\()/g, (word) => names.get(word) ?? word)
		.replace(/\bstruct\s+\w+\s*\{[^}]*\}/g, (body) => body.replace(/\b\w+(?=\s*:)/g, word => members.get(word) ?? word))
		.replace(/\.(\w{5,})\b/g, (_, word) => '.' + (members.get(word) ?? word))]));
}

export const wgsl: BunPlugin = {
	name: 'wgsl',
	setup(build) {
		let modules: ReturnType<typeof kernels> | undefined;
		build.onLoad({ filter: /\.wgsl$/ }, async ({ path }) => {
			const code = files.includes(path) ? (await (modules ??= kernels())).get(path)! : shorten(await Bun.file(path).text());
			return { loader: 'text', contents: code.replace(/^\s+|\s+$/gm, '').replace(/\s*([{}();,=<>+*/|&:?-])\s*/g, '$1').replace(/\n+/g, ' ') };
		});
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
		old.delete(`${name}.d.ts`);
		await Bun.write(`dist/${name}.d.ts`, (await Bun.file(`dist/types/src/${name}.d.ts`).text()).replace(/(from '\.\/\w+)\.ts'/g, "$1.js'"));
	}
	for (const name of old) if (name.endsWith('.js') || name.endsWith('.d.ts')) await $`rm dist/${name}`; // only now, so a page being served meanwhile never finds them missing
	await $`rm -rf dist/types`;
}
