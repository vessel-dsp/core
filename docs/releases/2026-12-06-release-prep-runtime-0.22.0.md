# Release prep: runtime 0.22.0 / chain 0.1.48 / player 0.2.46 (2026-12-06, Lobatto IIIA as the factor-1 default)

**Status: PREPARED, not published.** Four commits on branch `indiejoseph/lobatto-triangular`, base core main `32dda19`
(local main, origin/main and the branch base are the same commit, so the branch fast-forwards): the engine change
(`774dec1`), two test follow-ups (`0b4dc3c`, `ac46205`) and this release prep. Not merged to main, not pushed, no tag.
The owner asked "commit and prepare the publish" on 2026-12-06; the publish itself (merge, push, three tags) waits for
their word.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.20.0 | 0.20.0 | unchanged |
| compiler | 0.24.0 | 0.24.0 | unchanged |
| runtime | 0.21.0 | 0.22.0 | the Lobatto IIIA integrator is the factor-1 default on both consoles; `prepare({ integrator })`; WASM export `v2_engine_set_integrator` |
| chain | 0.1.47 | 0.1.48 | no source change; exact re-pin |
| player | 0.2.45 | 0.2.46 | no source change; exact re-pin |

Runtime is a minor bump: the default output at factor 1 changes for 124 of 167 corpus programs (they gain 19.5 host
samples of latency and move in level and phase), and the prepare options and a native export change.

## What changed

Commit "runtime: the Lobatto IIIA integrator is the factor-1 default; `integrator` option" (41 files, all under
`packages/runtime`): the C++ engine and the TS reference console run the same arithmetic; the prototype's name
`prototypeLobatto` became `integrator` (`"auto" | "trapezoid" | "lobatto"`, validated); the prototype's two experiment
controls (the no-rescue mode and `v2_engine_set_lobatto_accept_delta`) were removed rather than shipped; the
read-only telemetry getters stay. Both consoles prime the output half-band with the resting output level; `setSupply`
reaches the Lobatto path; the C++ clocked delay line steps its clock at the stage rate (all three were found while
porting and were never in a published build). Evidence and the measurement record: workbench
`thoughts/shared/2026-12-03-oc2-divider-slips/RESULT.md` (board-p2 row 90).

## The gate

Engine-shift (the deploy skill), WASM console. Live = npm compiler 0.24.0 / runtime 0.21.0 / chain 0.1.47 / player
0.2.45 / core 0.20.0; candidate = the tarballs packed from a clean checkout of the engine commit with the version
files of this prep (compiler 0.24.0 and runtime 0.22.0, chain and player at their live versions because their source
is unchanged), runtime fingerprint `fb7ce8ac6bf1e701` against live `8e3ddb65a40ce2db`, 18 shipped runtime files differ,
compiler bytes identical. Corpus: artifacts `2ddbe674e` (207 `.vdsp`) plus the website's 11 template and pedal files;
218 documents, 167 compile and were rendered. Self-check PASS. The served `/v2_dsp.wasm` (`2163213eb43da32c`) equals the
live engine, not the candidate.

**IDENTICAL 103, WITHIN-BOUND 2, SHIFTED 113, DEGRADED 0** (exit 1, SHIFTED). Against the gate run before the rename
and the removal of the experiment controls: 0 verdict changes, 0 program-hash changes, every level and residual field
equal in all 167 rendered rows. All 43 programs that stay on the trapezoid are IDENTICAL; all 113 SHIFTED run Lobatto
(the census, workbench `raw/lobatto-active-census.json`, taken on the earlier build with the same per-row verdicts).
Cost column (indicative, one box, sequential): candidate over live on the 113 shifted programs median 1.52, p10 1.36,
p90 2.11, max 2.35.

The five rows over 0.5 dB, all toward the 8x render: `boss-dm-3` -16.5 dB (at silence and 0.02 V; -9.3 dB at 0.5 V),
`boss-ph-3` -6.0 dB, `boss-ce-5` -3.3 dB, `mxr-distortion-plus` +2.25 dB at 0.5 V and its site template copy.
`boss-dm-3` is a decaying DC offset (the 220 Hz line reads 3.1e-4 V peak on the trapezoid, Lobatto and 8x) on a
packet that is a source shell by its own record (output about 64 dB below input, node 8 pinned, record path dead);
`boss-ph-3` renders a dead output (8x reads 2e-16 V). `RESULT.md` has both measurements.

**Owner, 2026-12-06: "i think +/- 6db is acceptable".** A view on the level shifts, not a release go-ahead. Under it
2 of the 113 are outside: `boss-dm-3` and `boss-ph-3` (at -6.02 dB), both DC only on source-shell packets.

The control build (unmodified main, same toolchain, IDENTICAL on all 218) is the earlier step's (`RESULT.md` 11c), not
rerun for this build.

## Other checks

On the clean checkout: `bun install --frozen-lockfile`; core, compiler, runtime (with `build:wasm`, emcc 6.0.4), chain
and player builds; runtime, chain and player typechecks exit 0. Runtime suite: 718 pass, 0 fail (716 before the
rename plus two tests for the closed `integrator` vocabulary).

**Full repository `bun test` on the clean checkout: 3023 pass, 0 fail, exit 0** (188 files, 543 s, the exit status read
directly, not through a pipe). Making the default Lobatto broke tests that the runtime suite does not contain, and the
first full run found them: 7 failures. Six read the output against an oracle or take a phase and had assumed zero
latency: two in `tests/temperature-parity.test.ts` (against ngspice), three DipTrace merge-tone cases and the package-pin
round-4 tone anchor. Each now reads `oversampleLatency()` and shifts the oracle or adds the delay back to the phase, so
they still run the default engine; none was pinned to the trapezoid (`0b4dc3c`). The seventh was PT2399 pin 6 A3 timing
out at 7.6 s, given a 120 s ceiling like its siblings. The next full run failed 6 different tests, all "timed out after
5000ms": PT2399 pin 6 A2 and five package-pin table cases, which took 5.7 to 6.7 s inside the full run and 2.3 s at
most when the file runs alone (those five had passed in the first run, so this is load-dependent). The cause of the
2.5 to 3 times slowdown inside the full run was not isolated; the default engine's higher cost on a loaded shared box
is the candidate, not shown. `ac46205` raises those timeouts (a ceiling, not a budget) and the rerun is the 3023 / 0
above. Consumers of this release that align a render to an oracle must do the same.

`bun run lint` exits 1 with 101 errors, all in files this change does not touch (vendored chain engines, docs spikes,
two player sources); lint scoped to `packages/runtime` is clean.

**Player browser proof** (`packages/player/scripts/player-proof.ts`, headless Chromium 153, the installed 1243 shell):
it FAILS on the published engine too, so it is a failure already present on live and not caused by this change. On both
builds every pedal leg reads an aligned distance of 2.75e-3 to 4.0e-3 against a 2.0e-3 bound, with correlation 1.0000,
audible 6 of 6 windows and a constant-looking error. Leg by leg (candidate / live, `tightMax`): buffer 3.98e-3 /
3.98e-3, fuzz 4.03e-3 / 4.00e-3, buffer plus IR 2.79e-3 / 2.84e-3, buffer plus NAM 3.79e-3 / 2.75e-3 (one window); the
phase90 harvest leg is admission-refused on both (7031 ns against 7188 ns measured, budget 5208 ns). New overruns: 0, 0,
1, 1 candidate against 0, 0, 0, 6 live, one loaded box. Cause of the live failure not investigated. The proof does not
print the oversample factor per leg, so it cannot show that Lobatto ran in the browser; read it as "the new wasm and
worklet load and play, with the same numbers as live".

## Not checked

A worklet scoreboard or any browser timing of the new default (Lobatto costs about 1.5 to 1.9 times the old 1x, and
the Auto ladder is untouched); a guitar-take render under Lobatto on WASM (the 2026-12-03 lesson: sine gates missed a
runaway); any website deploy; the published wasm, which CI builds with emcc 3.1.74 and which differed from the local
build last release (so the gate must be run again on the published packages).

## Known limits shipped

`ChainRuntime`'s admission cost model and the player's Auto ladder do not know factor 1 is now Lobatto (Auto can still
pick 2x where Lobatto at 1x is better and cheaper); chain and player report but do not compensate the 19.5-sample
latency; the exponential-truncation rule of the bipolar law is not applied inside the Lobatto solve; 43 corpus programs
stay on the trapezoid (pre-eliminated blocks, inductors, spring tanks); `boss-tr-2`'s M5218AL solver regression
(`RESULT.md` 11b); the control-timing divergence between the consoles (a control moved between `prepare()` and the
first sample reads 9.9e-4 V apart on an op-amp LFO fixture, 1e-6 mid-stream; cause not isolated).

## To publish (owner's word first), one step at a time

1. Fast-forward local main to this branch, push main, confirm `git rev-parse HEAD == origin/main` and the three
   package versions. The release-prep commit must be on main before any tag (a tag at an older commit fails the
   "tag matches package version" gate).
2. Tags `runtime-v0.22.0`, then `chain-v0.1.48`, then `player-v0.2.46`, annotated, one at a time: `gh run watch`, then
   poll `npm view` until the version prints before the next tag.
3. From an empty directory install the three, `npm ls --all` clean.
4. Run the engine-shift gate again with the published packages as the candidate (`dir:` of that install): the CI wasm
   differs from the local build, so the verdict must be read on the published bytes.
5. Workbench: pin runtime 0.22.0 (compiler stays 0.24.0), `bun install --frozen-lockfile`, `bun run generate:catalogs`,
   `bun run build:v2-worklet`.
6. The website pin and deploy are separate and are gated: the player's Auto ladder and the `ChainRuntime` cost model come
   first, then the deploy skill's gate against production's own engine, a worklet scoreboard reading, and the owner's word.

Roll-back: a published version cannot be reused. A consumer that needs the old behaviour passes
`prepare({ integrator: "trapezoid" })`; a release that changes the default back would be runtime 0.22.1.
