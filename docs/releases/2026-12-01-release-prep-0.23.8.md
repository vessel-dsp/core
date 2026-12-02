# Release prep: compiler 0.23.8 / runtime 0.20.10 / chain 0.1.42 / player 0.2.40 (2026-12-01, MC33172, XR-2206 and LM308N rows)

**Status: PUBLISHED 2026-12-01.** Four tags live on npm, published by CI with provenance from
main `76012ca`, one at a time, each after the previous was visible on the registry:
`compiler-v0.23.8`, then `runtime-v0.20.10`, `chain-v0.1.42` and `player-v0.2.40`.
Checked from an empty directory: the four install with a clean `npm ls --all` (core 0.19.1 deduped).
Nothing is deployed.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.19.1 (unchanged) | no change; not tagged |
| compiler | 0.23.7 | 0.23.8 | MC33172 dual op-amp entry, XR-2206 presence entry, LM308N id |
| runtime | 0.20.9 | 0.20.10 | sources untouched; patch because the exact compiler pin moves to 0.23.8 |
| chain | 0.1.41 | 0.1.42 | exact re-pin (compiler 0.23.8, core 0.19.1, runtime 0.20.10) |
| player | 0.2.39 | 0.2.40 | no source change; exact re-pin (chain 0.1.42, compiler 0.23.8, core 0.19.1, runtime 0.20.10) |

## What changed

`8f45559`, a squash of the worker commit `f1949f4` and the follow-up `451eb73` from branch
`indiejoseph/part-rows-mc33172-xr2206`, moved onto origin/main `20e7417`. That branch was cut from the
local main `dc985a8`, which carries the unreleased CD4015B and CD4046B work and lacks releases 0.23.4
to 0.23.7; none of that local-only work is in this release. Files: `part-catalog.ts` (MC33172 and
XR-2206 entries), `registry-data/opamp.ts` (MC33172 record; LM308N on the LM308 lists),
`tests/registry-data.test.ts`, `tests/package-pin-binding.test.ts`. The one conflict was the record
count assertion, which is 34 op-amps + 125 BJTs on this base.

The ST `L78L05` ids the worker commit also added were dropped at the owner's word (2026-12-01);
`registry-data/regulator.ts` is unchanged from 0.23.7.

Sources (PDFs in the artifacts repo under `parts/`, branch `part-datasheets-xr2206-mc33172`):
onsemi MC33171/D Rev. 14 (July 2025) p3 for MC33172; Exar XR-2206 Rev. 1.04 (Feb 2008) p3 for the pin
names; National LM308 TL/H/7758 for LM308N.

Not checked by the reviewer: the MC33172 bias direction (read from the sheet's schematic figure by the
worker), and the citation strings on the MC33172 ids and LM308N line by line.

## Corpus effect (measured 2026-12-01, throwaway script, not committed)

All 207 tracked `.vdsp` in `artifacts` (`git ls-files '*.vdsp'`, amps included) compiled with
`registry: pedalPartCatalog` on published compiler 0.23.7 (the workbench's installed package) and on
this source; the whole result (status, program, warnings) was hashed per file: 207 identical,
0 differ, 0 threw. The corpus names no `MC33172`, `XR-2206`/`XR2206` or `LM308N`.

Positive control: `schematics/vessel-dsp/bk-butler-tube-driver.vdsp` with `TL072` replaced by
`MC33172P`. Published 0.23.7: program hash `eee56ddb83c3`, with the gain-bandwidth-default warning.
This source: program hash `e99d5f64f29a`, that warning gone. The unmodified file hashes
`eee56ddb83c3` on both.

## Gates

Run 2026-12-01 in a fresh clone at origin/main `20e7417` + `8f45559`:

- `bun install --frozen-lockfile` exit 0 before the version moves.
- `bun run typecheck` exit 0.
- `bun test packages/compiler`: 975 pass, 0 fail.
- `biome lint packages/compiler` exit 0.
- After the version moves: `bun install` exit 0 (lockfile unchanged), `bun run typecheck` exit 0,
  `bun run --cwd packages/runtime build:wasm` ok, root `bun test` 2856 pass and 1 fail. The one
  failure was `release metadata > pins the current package release and changelog entry` reading
  `packages/core/dist/index.js`, absent in a fresh clone; after `bun run build` that file's 25 tests pass.
- `git diff --check`: clean.

## Publish order

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.8`,
`runtime-v0.20.10`, `chain-v0.1.42`, `player-v0.2.40`. Core 0.19.1 is not tagged.
