# Release prep: core 0.20.0 / compiler 0.24.0 / runtime 0.21.0 / chain 0.1.47 / player 0.2.45 (2026-12-05, PT2399 pin 6, CD4015B, CD4046B, DIP switch, failed-sample retry)

**Status: PUBLISHED 2026-12-05.** Five tags live on npm, published by CI with provenance from main `f7af00c`,
one at a time, each after the previous was visible on the registry: `v0.20.0` (core), `compiler-v0.24.0`,
`runtime-v0.21.0`, `chain-v0.1.47`, `player-v0.2.45` (runs 47564699262, 47564963976, 47565334121, 47565952131,
47566311465, all green). Checked from an empty directory: the four install with a clean `npm ls --all` (core 0.20.0
deduped). The website carries it on production (`cb1ab372`, 21:40Z, at the owner's word; rollback `c6613fee-dfe0-487c-8524-39a198845295`); API, router and blog untouched. It was on website staging only from 21:17:57Z (`8794bde7`) to 21:18:49Z, when another session's deploy from the older `main` replaced it. An earlier edit of this line said staging carried it as `1aae64a1`: that was wrong.

## Published bytes

The published core, compiler and chain are byte-identical to the tarballs the gate ran on. The published runtime
and player are NOT: their `v2_dsp.wasm` and worklet bundles differ, because CI builds the wasm with emcc 3.1.74 and
the candidate was built locally with 6.0.4. So the gate was run again with the published packages as the candidate
(`dir:` of the empty-directory install): same 235 documents, self-check PASS, **IDENTICAL 219, WITHIN-BOUND 5,
SHIFTED 10, DEGRADED 1**, the same rows, and every stimulus figure identical to the run on the local build for the 222
documents whose names match across the two runs (the 11 site templates and pedals carry another name prefix; their
verdict counts are the same). The published wasm sha256 is `2163213eb43da32c90ceccb82241e17acedf5ab72711db49c7f61261945937e5`;
the website's build carries exactly that file. Record: `~/patches-open/pt2399-release-2026-12-05/` (`published-gate/`).

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.20.0 | the DIP switch component (`SwitchKind: dip`, `Ways`, the `dipSwitch*` helpers, panel `dip` and `ways`) |
| compiler | 0.23.11 | 0.24.0 | PT2399 delay from pin 6 current; CD4015B and CD4046B laws; DIP switch per-way controls; OA1154 diode row |
| runtime | 0.20.14 | 0.21.0 | PT2399 clocked line on both consoles; CD4015B and CD4046B execute; failed-sample retry on WASM; C++ DC-transfer fix for a macro audio source across regions |
| chain | 0.1.46 | 0.1.47 | no source change; exact re-pin |
| player | 0.2.44 | 0.2.45 | no source change; exact re-pin |

## What changed

The release line is origin/main `34da27c` plus one `--no-ff` merge of `indiejoseph/pt2399-pin6-delay`
(commits `8c16ad6` and `cbac758`). Origin/main carries 21 non-merge commits (and the merges that joined them) that were never published before:
the DIP switch (`1e97c15`, `104f5a5`, `db82fb2`), the CD4015B (`29b2473`, `9a1c9bd`), the CD4046B
(`253ecaa`, `11b45c3`, `2592f3d`, `e600b81`, `f6fff33`, `8ecb91c`, `208bdfb`, `8d969be`, `5ab03a7`), the
OA1154 row (`c70a862`), the failed-sample retry (`21a8fb2`, `be8efb1`, `ef1fedd`) and test-budget edits
(`1074739`, `ffe2d03`). The owner asked for the PT2399 release at 2026-12-05 ("release it, bump the pins");
the gate then stopped it (below) and the owner chose to release the whole line with the one move accepted.

## The gate, and the one accepted move

Engine-shift (the deploy skill), live = npm compiler 0.23.11 / runtime 0.20.14 / chain 0.1.46 / player 0.2.44,
candidate = the five packed tarballs of this tree, WASM console, 235 documents (207 artifacts packets,
11 site templates, 17 community boards; 182 compile and were rendered): **IDENTICAL 219, WITHIN-BOUND 5,
SHIFTED 10, DEGRADED 1**, exit 2. The self-check passed first. Record: `~/patches-open/pt2399-release-2026-12-05/release-gate/`
(`engine-shift.txt`, `PROBE-orange-gro100.txt`, `result2.txt`, `release-prep-0.24.0.patch`).

- **DEGRADED, accepted:** `amps/orange-gro100.vdsp`. Output at 0.02 / 0.1 / 0.5 V in is 0.086 / 0.041 / 0.54 V rms
  against 6.4 / 11.7 / 15.5 V on the live engine; every block converges on both sides. Bisected: identical at the
  `runtime-v0.20.14` tag and at `64d8943`, first moves at `21a8fb2` ("a failed sample retries with the device step
  reducers off"), ends at 0.085 V on the head. It is not the PT2399 branch.
- **Why it is released anyway (the owner's choice of option c, 2026-12-05, no reason of their own given; these are
  the facts I wrote it on):** the commit that moves it was already on origin/main, reconciled there at the owner's
  direction, and is not the PT2399 change; publishing to npm does not change what vesseldsp.com serves, which stays on
  its pinned versions until the owner asks for a pin bump and a deploy, and a deploy runs this gate again. The earlier
  "amps are not supported at this stage" ruling is about ear checks, not about this gate, and is not the reason.
- **Not established:** which of the two orange-gro100 outputs is physically right; whether the retry is the
  intended change for that circuit or a defect; the cause of the eight same-program shifts (boss-bf-3 extracted
  nets candidate, boss-cs-2, boss-tr-2, dumble-overdrive-special, mxr-blue-box, boss-nf-1, boss-tw-1, boss-mt-2).
  The retry commits are the first suspects; none of the eight was bisected.
- **The two program-differs shifts** (`pt2399-delay`, `eqd-ghost-echo`) are the PT2399 change itself.

## Other checks

`bun install --frozen-lockfile`, `bun run typecheck`, `bun run --cwd packages/runtime build:wasm`, `bun run build`,
`bun run build:pages` (996 pages) and biome lint on compiler, runtime and core sources passed; `bun test`: 2994
tests across 187 files, the one failure (the release-metadata changelog heading in `tests/package.test.ts`) was
the changelog not yet written when the suite ran, and `tests/package.test.ts` alone passes (25 of 25) with it.

## Not checked

A guitar-take render of the PT2399 circuits on WASM (the 2026-12-03 lesson: the sine gates did not show the
Fuzz Bender runaway); the workbench's own `report-delay-time` and `test-v2-wasm-parity` mutation, which the pin
bump changes (the PT2399 line's `delaySeconds` is now the 1 s capacity); any website deploy.
