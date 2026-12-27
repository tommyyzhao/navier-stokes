// Build and verify both registry archives. This command never publishes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const run = (tool, args, options = {}) => execFileSync(tool, args, { stdio: 'inherit', ...options });
const output = (tool, args) => execFileSync(tool, args, { encoding: 'utf8' }).trim();
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const clean = () => assert.equal(output('git', ['status', '--porcelain']), '', 'Commit or set aside pending source changes first');
clean();
const head = output('git', ['rev-parse', 'HEAD']);
const pkg = read('package.json');
const metadata = JSON.parse(output('cargo', ['metadata', '--no-deps', '--locked', '--format-version', '1']));
const [crate] = metadata.packages;
assert.equal(crate.name, pkg.name);
assert.equal(crate.version, pkg.version);
assert.equal(crate.license, pkg.license);
assert.equal(crate.repository, pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''));
const id = pkg.name + '-' + pkg.version;
const files = [id + '.tgz', id + '.crate'];
const work = mkdtempSync(join(tmpdir(), 'navier-release-'));
const target = metadata.target_directory;
const env = { ...process.env, CARGO_TARGET_DIR: target };

function inspect(archive, prefix, expected, allowChunks = false) {
	const paths = output('tar', ['-tzf', join(work, archive)]).split(/\r?\n/);
	const remaining = new Set(expected);
	for (const path of paths) {
		assert(path.startsWith(prefix + '/'), 'Unexpected archive path ' + path);
		const relative = path.slice(prefix.length + 1);
		if (allowChunks && /^dist\/shared-[a-z0-9_-]+\.js$/i.test(relative)) continue;
		assert(remaining.delete(relative), 'Unexpected archive file ' + relative);
	}
	assert.deepEqual([...remaining], [], 'Missing files in ' + archive + ' ' + [...remaining].join(', '));
	console.log(archive, paths.length, 'files');
}

function web() {
	run('bun', ['run', 'check']);
	run('bun', ['run', 'build']);
	run('bun', ['run', 'check:demo']);
	run('bun', ['run', 'test'], { env: { ...env, COMPAT: '' } });
	run('bun', ['run', 'test'], { env: { ...env, COMPAT: '1' } });
	run('npm', ['pack', '--silent', '--ignore-scripts=false', '--pack-destination', work]);
	const entries = Object.values(pkg.exports).flatMap(({ types, default: js }) => [js.slice(2), types.slice(2)]);
	inspect(files[0], 'package', ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE', ...entries,
		...['attach', 'drops', 'options', 'shape', 'soft'].map(name => 'dist/' + name + '.d.ts')], true);

	// No workspace resolution, ambient type packages or network for the consumer.
	const cwd = join(work, 'app');
	mkdirSync(cwd);
	writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
	run('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--no-save', join(work, files[0])], { cwd });
	const installed = read(join(cwd, 'node_modules', pkg.name, 'package.json'));
	assert.equal(installed.version, crate.version);
	assert.deepEqual(installed.dependencies ?? {}, {});
	copyFileSync('scripts/consumer.mjs', join(cwd, 'consumer.mjs'));
	run(process.execPath, ['consumer.mjs'], { cwd });
	writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({
		compilerOptions: { allowJs: true, checkJs: true, strict: true, noEmit: true, types: [], target: 'ES2022', module: 'NodeNext' },
		files: ['consumer.mjs']
	}));
	run(resolve('node_modules/.bin/tsc'), ['-p', '.'], { cwd });
}

function native() {
	run('cargo', ['fmt', '--all', '--check']);
	run('cargo', ['clippy', '--locked', '--all-targets', '--', '-D', 'warnings']);
	run('cargo', ['doc', '--locked', '--no-deps'], { env: { ...env, RUSTDOCFLAGS: '-Dwarnings' } });
	run('cargo', ['package', '--locked']);
	const src = join(target, 'package', id);
	copyFileSync(src + '.crate', join(work, files[1]));
	inspect(files[1], id, ['.cargo_vcs_info.json', 'Cargo.lock', 'Cargo.toml', 'Cargo.toml.orig', 'LICENSE',
		'rust/README.md', 'rust/lib.rs', 'rust/gpu.rs', 'rust/grid.rs', 'rust/readback.rs', 'rust/examples/plume.rs',
		'src/field.wgsl', 'src/solve.wgsl']);
	const vcs = read(join(src, '.cargo_vcs_info.json'));
	assert.equal(vcs.git.sha1, head);
	assert(!vcs.git.dirty);
	const opts = { cwd: src, env };
	run('cargo', ['test', '--locked'], opts);
	run('cargo', ['test', '--locked', '--lib', '--', '--ignored'], opts);
	const frame = join(work, 'plume.ppm');
	run('cargo', ['run', '--locked', '--example', 'plume', '--', frame], opts);
	const ppm = readFileSync(frame);
	const header = 'P6\n256 192\n255\n';
	assert.equal(ppm.length, header.length + 256 * 192 * 3);
	assert.equal(ppm.toString('ascii', 0, header.length), header);
	const pixels = ppm.subarray(header.length);
	assert(pixels.some(x => x > 100) && pixels.some(x => x < 10), 'Unexpected plume output');
}

try {
	web();
	native();
	clean();
	assert.equal(output('git', ['rev-parse', 'HEAD']), head);
	const hashes = files.map(file => createHash('sha256').update(readFileSync(join(work, file))).digest('hex') + '  ' + file);
	mkdirSync('release', { recursive: true });
	for (const file of files) copyFileSync(join(work, file), join('release', file));
	writeFileSync('release/SHA256SUMS', hashes.join('\n') + '\n');
	console.log('Verified', id, 'at', head, 'in release/');
} finally {
	rmSync(work, { recursive: true, force: true });
}
