# Release prep: compiler 0.23.7 / runtime 0.20.9 / chain 0.1.41 / player 0.2.39 (2026-11-29, BC550B registry row)

**Status: PUBLISHED 2026-11-29.** Four tags live on npm, published by CI with provenance from
main `ca401f3`, one at a time, each after the previous was visible on the registry:
`compiler-v0.23.7`, then `runtime-v0.20.9`, `chain-v0.1.41` and `player-v0.2.39`.
Checked from an empty directory: the four install with a clean `npm ls --all` (core 0.19.1 deduped).
The workbench pin is not moved and nothing is deployed.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.19.1 (unchanged) | no change; not tagged |
| compiler | 0.23.6 | 0.23.7 | BC550B BJT row (shared family IS, B-bin BF 300) |
| runtime | 0.20.8 | 0.20.9 | sources untouched; patch because the exact compiler pin moves to 0.23.7 |
| chain | 0.1.40 | 0.1.41 | exact re-pin (compiler 0.23.7, core 0.19.1, runtime 0.20.9) |
| player | 0.2.38 | 0.2.39 | no source change; exact re-pin (chain 0.1.41, compiler 0.23.7, core 0.19.1, runtime 0.20.9) |

## What changed

`483b660` (worker, branch `indiejoseph/bc550b-row`, cherry-picked here; committed, not pushed upstream at prep time):
`registry-data/bjt.ts` (new `BC550B` record: IS 1.6350012e-14, same family VBE(on) derivation as `BC549B`;
BF 300, printed B-bin hFE 200-450 geometric midpoint; corroboration is the Zetex-authored
KiCad-Spice-Library `.MODEL BC550B NPN` card at pinned commit a8688952 line 370, BF 400, ratio 0.75),
`tests/registry-data.test.ts` (record inventory expectations).
Release prep (this worktree): the four `package.json` versions and exact pins, `CHANGELOG.md` heading,
`tests/package.test.ts` pinned heading, and this record.

Source: onsemi BC550/D family sheet (Feb 2026 Rev. 6), p2 hFE CLASSIFICATION table 'B: 200 ~ 450' and
VBE(on) row; card MFG=ZETEX via the KiCad-Spice-Library mirror (user-collected mirror of published
SPICE cards; the registry basis stays `derived`, same as `BC549B`).

## Corpus effect (measured 2026-11-29, throwaway script `/tmp/opencode/corpus-cmp/cmp2.ts`, not committed)

All 159 `.vdsp` under `artifacts/schematics` compiled with `registry: pedalPartCatalog` on published
compiler 0.23.6 (npm install into an empty directory) and on this source: 159 identical, 0 differ,
0 threw; 4 compile to no program and were compared by their diagnostics only. The corpus names no
`BC550B` (it names `BC550C` and `2N5133`), so identical is the expected answer.

Positive controls in the player lane (`registry: pedalPartCatalog`):
- LPB-1 with Q1 renamed `2N5133` -> `BC550B`: BJT stamp IS 1.6350012e-14, BF 300 (this source);
  published 0.23.6 compiles the same renamed document with the class defaults (IS 1e-14, BF 100),
  i.e. unregistered-unknown.
- Stock LPB-1 (`2N5133`): this source and published agree (IS 1e-14, BF 220).
- With the default registry (no `pedalPartCatalog`), both compilers agree bit-identically too
  (everything falls back to class defaults there, including stock `2N5133`).

A first comparison run without `pedalPartCatalog` (159 identical, 52 no-program) was discarded as the
wrong lane: it proved only that the default registry is untouched, which says nothing about the
player. The numbers above are the player-lane rerun.

## Gates

Run 2026-11-29 in this worktree (detached HEAD over origin/main 175747e + cherry-picked 483b660):

- `bun install` exit 0 (lockfile updated for the four version moves).
- `bun run typecheck` exit 0 (three `tsc --noEmit` projects).
- Root `bun test`: all pass except `release metadata > pins the current package release and changelog
  entry`, which fails until this prep's CHANGELOG heading and test edit land (that failure is the
  prep's own tripwire, not a regression). The 5 `agrees between the two consoles` failures seen
  before the wasm build were the missing `src/wasm/v2_dsp.cjs` in this fresh worktree
  (`Cannot find module './wasm/v2_dsp.cjs'`); after `bun run --cwd packages/runtime build:wasm`
  (local build ok) they pass.
- `git diff --check`: clean (run before commit).

## Publish order

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.7`, `runtime-v0.20.9`,
`chain-v0.1.41`, `player-v0.2.39`. Core 0.19.1 is not tagged.
