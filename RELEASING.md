# Releasing navier-stokes

The npm package and the Rust crate share `src/field.wgsl` and `src/solve.wgsl`. Release both from the same clean commit. The version, license and repository must agree between `package.json` and `Cargo.toml`.

## Prepare

1. Review the public types, the two READMEs and the upgrade notes in `CHANGELOG.md`. Update the versions together. Run `cargo check` to refresh the root package entry in `Cargo.lock` and inspect the lockfile diff.
2. Use Bun, Node.js with npm, Chrome with WebGPU, Rust with Clippy and rustfmt, and a native compute adapter. The 0.2.0 candidate was checked with Bun 1.3.11 and Rust 1.100 on Apple Silicon. The crate declares Rust 1.90. The browser package is ESM.
3. Commit the candidate, then run the checks below from the repository root.

```sh
bun install --frozen-lockfile
bun run release:check
(cd release && shasum -a 256 -c SHA256SUMS)
```

The check builds the gallery types, runs Chrome in regular and compatibility modes, packs npm, inspects both file lists, installs the tarball offline and exercises every entry point with Node and strict TypeScript. It runs Clippy, rustdoc, Cargo packaging, unit and documentation tests, the native GPU regression and the plume example. Rust tests and the example run from the unpacked crate. Only a successful run writes the pair and their checksums to `release/`.

To check the optional Rust browser target, install it with `rustup target add wasm32-unknown-unknown` and run `cargo check --locked --lib --target wasm32-unknown-unknown`. This checks compilation only. The npm runtime uses browser WebGPU directly.

## Dry runs

Check the package names and registry owners again before the first publication. A dry run does not reserve a name or verify publication rights.

```sh
version=$(node -p "require('./package.json').version")
npm publish "./release/navier-stokes-$version.tgz" --dry-run --access public --registry=https://registry.npmjs.org/
cargo publish --locked --dry-run --registry crates-io
```

## Publish after approval

Use the approved commit and verified archives. Check npm authentication with `npm whoami`, confirm the crates.io account has publishing access, and keep credentials outside the repository. Push the approved source before releasing so the public documentation links resolve. In the same clean checkout as the checks, run the following commands individually, checking the result of each one.

```sh
version=$(node -p "require('./package.json').version")
(cd release && shasum -a 256 -c SHA256SUMS)
cargo publish --locked --registry crates-io
npm publish "./release/navier-stokes-$version.tgz" --access public --registry=https://registry.npmjs.org/
```

Cargo repackages the checkout when publishing. npm publishes the checked tarball directly. If only one registry succeeds, verify the published copy and retry the missing registry from the same source. Never reuse a published version for different code.

Verify a fresh installation from each public registry, check docs.rs and the npm README, then tag the exact commit as `v<version>` and push that tag. Keep the checksums with the release notes.
