# Pico

This directory contains the ESM build of `@isograph/pico-js`, its TypeScript declarations, and their source maps. The JavaScript source map includes the original TypeScript. Isograph marked the package private at the pinned revision. The adjacent `LICENSE` contains the MIT license. [Isograph source at 26644a43047ed42869f6b347c6da9c0580e497a8](https://github.com/isographlabs/isograph/tree/26644a43047ed42869f6b347c6da9c0580e497a8/libs/pico-js)

To reproduce the files, check out that revision in Isograph and build the package.

```sh
pnpm install --frozen-lockfile
pnpm --filter @isograph/pico-js compile-libs
```

Copy `index.mjs`, `index.d.mts`, and their source maps from `libs/pico-js/dist/` to this directory's `dist/`. The SHA-256 of `index.mjs` is `91d553d8945188ab3f7a1c446dae39ea4e39936db0fd097b983862e8fdb0ff27`.
