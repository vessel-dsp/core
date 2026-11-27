# Release prep: core 0.19.0 / compiler 0.23.3 / runtime 0.20.4 / chain 0.1.36 / player 0.2.34 (2026-11-27, TL07x orderable ids)

**Status: PUBLISHED 2026-11-27 (owner: "TL07x release and the alias fix").** Four tags live on npm, published by CI with provenance from
main `aab7a8a`, one at a time, each after the previous was visible on the registry: `compiler-v0.23.3` (run 46066570656), then
`runtime-v0.20.4`, `chain-v0.1.36` and `player-v0.2.34` (npm visible after about 130, 90, 90 and 200 s). Checked from an empty
directory: the four install with a clean `npm ls --all` (core 0.19.0 deduped); the published compiler 0.23.3 counts 8 stamps for
`TL074ACN` and `TL074BCN`, 10 for `TL072IP` and `TL072ACP`, and 0 for the control `TL074ACNSR`; and all 207 corpus `.vdsp` compile to the
same program and diagnostics on published 0.23.3 as on published 0.23.2. The website pin is not moved and nothing is deployed.
Prepared on branch
`release-0233` of the release clone from local main `d704875` (origin main `1b9dace`, the 0.23.2 record, plus the two registry
commits below) plus this note and the version, pin and changelog edits. Core 0.19.0 unchanged, not tagged; stompbox unchanged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| compiler | 0.23.2 | 0.23.3 | 24 TL071/TL072/TL074 DIP and SOIC orderable ids (grades C, AC, BC, I) registered; exact core pin stays 0.19.0 |
| runtime | 0.20.3 | 0.20.4 | sources untouched; patch because the exact compiler pin moves to 0.23.3 |
| chain | 0.1.35 | 0.1.36 | exact re-pin (compiler 0.23.3, core 0.19.0, runtime 0.20.4) |
| player | 0.2.33 | 0.2.34 | no source change; exact re-pin (chain 0.1.36, compiler 0.23.3, core 0.19.0, runtime 0.20.4) |

## What changed

`dc52f2e` (compiler only): `part-catalog.ts` (the 19 missing ids join the existing TL071, TL072 and TL074 sections entries; five
ids were there already), `registry-data/opamp.ts` (the C record gains `TL071CD` and `TL072CD`; the former `TL072IP`-only I record
becomes the six-id I record and gains the 5.25 MHz row; two new records carry the AC and BC grades; `TL072IP` leaves
`opampGainBandwidthAbsent`; the GBW citation is corrected to table 5.8, page 15), `tests/registry-data.test.ts` (a table over all
24 ids asserting gain-bandwidth, grade VOS maximum, IB and IOS maxima and the family sections entry; record inventory 31 -> 33).
`d704875`: reorders the `partIds` of the I, AC and BC records so the first id of each record is the one the website datasheet
generator already names a page after (`TL072IP`, so `/datasheets/tl072ip` keeps its URL; `TL074ACN`, `TL074BCN` become new pages).
Source: TI SLOS080W "TL07xx Low-Noise, FET-Input Operational Amplifiers", Sep 1978, rev Jul 2025, tables 5.8 and 5.9 (PDF pages 15 and 16).

## Corpus effect (measured 2026-11-27, scratch script, not committed)

All 207 `.vdsp` under `artifacts` at `71c2b49e0` (`git ls-files '*.vdsp'`) compiled with `registry: pedalPartCatalog` on the published
compiler 0.23.2 (installed from npm into an empty directory) and on this source; program JSON and diagnostics hashed and compared:
207 identical, 0 differ, none threw; 48 compile to no program (compared by diagnostics only, which says nothing about a program).
The corpus uses `TL071`, `TL072`, `TL072CP` and `TL072P` only, and this release touches none of them, so identical is the expected
answer. The comparison script is the one that reported the Sunn Beta Lead difference at 0.23.2, so it can return a difference.
Positive control, PUP phaser circuit with the op-amp renamed, count of 5.25 MHz stamps, published 0.23.2 -> this source:
`TL074ACN` 0 -> 8, `TL072IP` 8 -> 10, `TL074CN` 8 -> 8 (unchanged id). The harness covers TL072 and TL074 ids only; the eight TL071
ids are proved by the registry test, not by a compile.

## Gates

Run 2026-11-27 in the release clone, branch `release-0233` (log `scratchpad/rel/gates-0233.log`, not kept).

- `bun install --frozen-lockfile` exit 0 (after the version and pin edits); `bun run typecheck` exit 0.
- `bun run --cwd packages/runtime build:wasm` exit 0 (local emcc 6.0.4; CI uses emsdk 3.1.74), then `bun run build` exit 0
  (`dist entrypoints ok`).
- Root `bun test`: 2833 pass / 0 fail across 177 files (2798 at 0.23.2 plus the 35 new registry tests), which includes
  `tests/package.test.ts` with the new changelog heading and its exact-pin guard. The compiler package alone: 966 pass / 0 fail
  (931 on the parent commit), and removing one id from the registry change makes the new table test fail.
- No runtime, chain or player source file changes; `GeneratedKernels.cpp` untouched, and no program in the corpus changes, so no
  generated kernel key moves.
- Not proven here: wasm byte-identity with the published runtime 0.20.3 (different toolchain; the runtime sources are unchanged, so
  CI's build is the published artifact). Not run: the player browser proof (the player source is unchanged and only its pins move).

## Publish order

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.3`, `runtime-v0.20.4`, `chain-v0.1.36`,
`player-v0.2.34`.
