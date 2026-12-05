# Release prep: compiler 0.23.11 / runtime 0.20.13 / chain 0.1.45 / player 0.2.43 (2026-12-03, germanium class default, AC176 leakage)

**Status: PUBLISHED 2026-12-03.** Four tags live on npm, published by CI with provenance from
main `4065650`, one at a time, each after the previous was visible on the registry:
`compiler-v0.23.11`, then `runtime-v0.20.13`, `chain-v0.1.45` and `player-v0.2.43`.
Checked from an empty directory: the four install with a clean `npm ls --all`. The published
compiler's `dist/part-catalog.js` is byte-identical to the candidate the gate ran on, and the published
runtime's `v2_dsp.wasm` is byte-identical to 0.20.12's.
Nothing is deployed.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.19.1 (unchanged) | no change; not tagged |
| compiler | 0.23.10 | 0.23.11 | germanium class default saturation current in the bjt builder; AC176 `leakageAmps`; the default warning's text |
| runtime | 0.20.12 | 0.20.13 | no source change; exact re-pin (compiler 0.23.11) |
| chain | 0.1.44 | 0.1.45 | no source change; exact re-pin |
| player | 0.2.42 | 0.2.43 | no source change; exact re-pin |

## What changed

One commit, `1e611d5` on main: the cherry-pick of `49e35f5` from the worker branch
`indiejoseph/germanium-class-default` onto origin/main `4a2970b`, at the owner's word ("release",
2026-12-03). The worker branch was cut from a merge of the LOCAL main, whose unreleased work is not
in this release. The cherry-pick applied without conflict.

- `GERMANIUM_SATURATION_CURRENT = 1e-6` A (`device-laws.ts`), repeated by value in the bjt builder
  (`part-catalog.ts`): the gap-fill for a record whose typed `material` is exactly `germanium` and
  that cites no `saturationCurrent`. It is a CLASS DEFAULT decided by the owner on 2026-12-03 (he
  was shown 1e-6 as a proposal and said "go ahead"), not a datasheet value. `citedParams` does not
  gain it, so `bjt-law-default-parameters` keeps naming those devices.
- AC176: `leakageAmps` 7e-6, basis datasheet, the Siemens sheet's "Kollektor-Basis-Reststrom
  (UCBO = 10 V) ICBO 7 (< 35) uA" at 25 C. The reviewer read the same scan and the same figures.

Registry effect, reproduced by the reviewer (catalog dumped at the worker's base and head): 413
entries, 48 change. All 48 are bjt records marked germanium without a cited saturation current, each
moving 1e-14 -> 1e-6 and nothing else, except AC176, which also gains the leakage and `leakageAmps`
in `citedParams`. The 5 germanium bjt records that cite a saturation current are untouched; no
uncited germanium bjt record was missed.

Limits, stated: the default is one number for every germanium transistor, and germanium varies by
more than an order of magnitude between specimens. With the default the AC176 law's own reverse
current adds about 1 uA to the cited 7 uA (the worker measured 8.009 uA collector-base current at
10 V on the TS reference runtime; not re-run by the reviewer). Leakage has no voltage or
temperature-specimen dependence beyond the ambient fold.

## Corpus effect (measured 2026-12-03)

`deploy/scripts/engine-shift.ts`, live `npm:compiler=0.23.10,runtime=0.20.12,chain=0.1.44,player=0.2.42`
against a candidate holding the compiler packed from the release clone at `1e611d5` beside the
published runtime 0.20.12 (runtime fingerprints: same bytes). WASM console, 48 kHz, defaults, silence
and 220 Hz at 0.02 / 0.1 / 0.5 V peak, bound -100 dB fixed before the run. Corpus: the 207 tracked
`.vdsp` of artifacts `2ddbe674e` (exported clean), the website's API templates and pedals, and two
community-board circuits not in the corpus (Keeley Fuzz Bender, Death By Audio Echo Dream 2): 220
documents, 169 compile on both, 51 compared by diagnostics only. 168 of the 169 compile to the same
program (identical by construction); 1 differs and was rendered. Self-check PASS.

Verdicts: IDENTICAL 219, WITHIN-BOUND 0, SHIFTED 1, DEGRADED 0. Exit 1.

- SHIFTED `keeley-fuzz-bender.vdsp` (extra, not corpus): +10.40 dB at 0.1 V, -0.31 dB at 0.5 V re
  live. Its third transistor is an AC176 biased only by collector-base leakage through the Fuzz pot;
  on 0.23.10 it sat cut off. Whether the new operating point matches a real unit is not known: no
  builder posted a voltage.

No tracked artifact and no site template or pedal changes program. Not covered: projects stored in
the site's database. One that uses an uncited germanium registry transistor will change when the
site takes this engine.

## Gates

Release clone at origin/main `4a2970b` plus `1e611d5`, 2026-12-03:

- Before the version moves: `bun install` exit 0, `bun run typecheck` exit 0, `packages/compiler`
  989 pass / 0 fail, `bun run --cwd packages/runtime build:wasm` ok (tracked wasm unchanged),
  `bun run build` exit 0.
- After the version moves: `bun install` exit 0 (lockfile unchanged), `bun run typecheck` exit 0,
  `bun run build` exit 0, root `bun test` 2874 pass / 0 fail. `git diff --check`: clean.
  The first run of the suite read 2873 pass / 1 fail: `packages/runtime/tests/pipeline.test.ts`, the
  Belton BTDR-2H outputGain test, timed out at 5085 ms against its 5000 ms budget on a loaded machine
  (the runtime is unchanged in this release); the second run, alone, passed everything in 166 s.
- Reviewer's own checks on the worker branch: the diff read (comment-only change in `types.ts`, no
  exported type changed); typecheck and the compiler suite re-run; the catalog comparison above.
