# Release prep: core 0.19.0 / compiler 0.23.1 / runtime 0.20.2 / chain 0.1.34 / player 0.2.32 (2026-11-26, ten registry parts)

**Status: PUBLISHED 2026-11-26 (owner: "push and release").** Four tags live on npm, published by CI
with provenance from main `859829e`, one at a time, each after the previous was visible on
the registry: `compiler-v0.23.1` (run 45864528385), `runtime-v0.20.2` (45865083379, including
its cross-console agreement step), `chain-v0.1.34` (45866138802), `player-v0.2.32`
(45866655803). Checked from the published compiler tarball in a clean install: BC639, PN200,
AC125, NTE85, 2N5484, OA91, BZX85C27, TL064, NTE778A and 1N456A resolve in the part catalog;
NTE112 and 2N2097A do not, as intended. The website still pins compiler 0.22.0 / runtime
0.19.1 / chain 0.1.29 and has not moved; moving it also pulls in the 0.23.0 op-amp bias and
offset law and the runtime/chain changes since 0.19.1/0.1.29, so it is a separate step.
Prepared 2026-11-26 on branch `indiejoseph/release-0231` from origin main `708f200`
(chain 0.1.33 / player 0.2.31 prep) plus the registry commits `12141c4`, `a48a892`,
`bd9b122`, `0ce8b8b` (the two worker branches merged) and `db8761a` (1N456A), plus this
note. Core 0.19.0 unchanged, not tagged; stompbox unchanged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| compiler | 0.23.0 | 0.23.1 | ten registry parts (data only); exact core pin stays 0.19.0 |
| runtime | 0.20.1 | 0.20.2 | sources untouched; patch because the exact compiler pin moves to 0.23.1 |
| chain | 0.1.33 | 0.1.34 | exact re-pin (compiler 0.23.1, core 0.19.0, runtime 0.20.2) |
| player | 0.2.31 | 0.2.32 | no source change; exact re-pin (chain 0.1.34, compiler 0.23.1, core 0.19.0, runtime 0.20.2) |

## What changed

Registry data in `packages/compiler/src/registry-data/` (`bjt.ts`, `jfet.ts`, `zener.ts`,
`diode.ts`, `opamp.ts`) and `part-catalog.ts` (the two multi-section chips), nothing else
in the compiler. Parts and values are listed in the CHANGELOG entry; each parameter carries
its `source` and `derivation`. Bases: BC639 BF, PN200 BF, NTE85 IS and BF, 2N5484 and OA91
`derived`; AC125 BF and BZX85C27 `datasheet`; 1N456A `community` (provisional: one
published sample, the Micro-Cap standard library card read from a pinned copy in
thecowgoesmoo/SPICEyPedals; the loader names the device at compile time). Inventory counts
in `tests/registry-data.test.ts`: opamp 31, zener 36, jfet 29, bjt 124, diode 24.
Owner decisions 2026-11-26: add 1N456A as `community`; keep OA91.

Not added: NTE112 (maximum forward voltage only), 2N2097A (no document identifies the A
suffix). A compile of either still succeeds on the class defaults with the existing
`diode-law-default-parameters` / `bjt-law-default-parameters` warning.

## Gates (run 2026-11-26 in `core/registry-diodes-opamp`, branch `indiejoseph/release-0231`)

- `bun install --frozen-lockfile` exit 0; `bun run typecheck` exit 0.
- `bun run --cwd packages/runtime build:wasm` exit 0 (local emcc 6.0.4; CI uses emsdk 3.1.74),
  then `bun run build` exit 0 (`dist entrypoints ok`). The first build attempt, run before
  the wasm step, failed on `cp: cannot stat 'src/wasm'` (the runtime build copies the wasm
  the wasm step produces); rerun in CI order passed.
- Root `bun test`: 2791 pass / 0 fail across 177 files (the compiler package alone: 924 pass
  across 40 files, which includes `tests/registry-data.test.ts` with the new inventory counts
  and `tests/package.test.ts` with the new changelog heading).
- `git diff origin/main` outside `packages/compiler`: `package.json` of runtime, chain and
  player only (the version and exact-pin lines); core, stompbox and every runtime, chain and
  player source file are unchanged. Inside the compiler: `part-catalog.ts`, five
  `registry-data/*.ts` files and `tests/registry-data.test.ts`.
- Not proven here: wasm byte-identity with the published runtime 0.20.1. The rebuilt
  `v2_dsp.wasm` (sha256 `7cd02aff...`) differs from the published one (`b657470f...`), as
  expected from a different toolchain (emcc 6.0.4 against CI's 3.1.74); the published
  artifact is the one CI builds from these unchanged sources.
- The 0.21.1 record lists two pre-existing `tests/appearance/corpus-integration.test.ts`
  failures; none occurred in this run (0 fail).

## Publish order

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.1`,
`runtime-v0.20.2`, `chain-v0.1.34`, `player-v0.2.32`.
