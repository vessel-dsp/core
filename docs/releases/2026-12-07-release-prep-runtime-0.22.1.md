# Release prep: runtime 0.22.1 / chain 0.1.49 / player 0.2.47 (2026-12-07, WASM hot path)

**Status: prepared, not yet published.** The owner asked "publish and website pin and deploy on staging" on 2026-12-07.
This record is updated after the publish with what was run on the published bytes.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.20.0 | 0.20.0 | unchanged |
| compiler | 0.24.0 | 0.24.0 | unchanged |
| runtime | 0.22.0 | 0.22.1 | the WASM console's nonlinear stamping writes straight into the sparse solve's slots; the output is unchanged |
| chain | 0.1.48 | 0.1.49 | no source change; exact re-pin |
| player | 0.2.46 | 0.2.47 | no source change; exact re-pin |

A patch bump: no option, export or default changes. `packages/runtime/src/cpp/Engine.cpp` and
`packages/runtime/src/cpp/include/v2/Engine.h` are the only source files that differ from 0.22.0 (1,585 insertions and
153 deletions over the two). The TS reference console is unchanged; the checks below compare the new WASM console with the
published one, not with the TS console.

## Where the change came from

An agent's uncommitted worktree (core `runtime-hot-path`, branch `feat/runtime-hot-path`, base `1690e0d`), reviewed and
traced in workbench `thoughts/shared/2026-12-07-oc2-trapezoid-cost/hot-path-review/` (`README.md`, `TRACE.md`). Its first
build (wasm `a5887d7a`) was NOT identical on the full corpus: `mxr-blue-box` WITHIN-BOUND at -188.7 dB and
`boss-bf-3-extracted-nets-candidate` SHIFTED at -31.9 dB at 0.1 V. The cause (the dense fallback stamped the nonlinear
devices a second time on the same Newton iteration, and device stamping reads and writes limiting history) is proven in
`TRACE.md`. The worktree was edited at 11:28 UTC to replay the stored operating point instead; this release is that
source (Engine.cpp sha256 prefix `ba23ec15bac2665b`, Engine.h `55d2940a05a2c202`).

## Checks on the source being released

All on a local build (emcc 6.0.4, `bun run --cwd packages/runtime build:wasm`): wasm sha256 prefix `7a879b4afc767f97`,
the same hash as the author's build, so the copy in this tree is the gated source.

- Engine-shift against the published npm runtime 0.22.0 / compiler 0.24.0 (artifacts `2ddbe674e`, clean sparse clone, 207
  documents, 159 compile and rendered): **IDENTICAL 207, WITHIN-BOUND 0, SHIFTED 0, DEGRADED 0**, self-check PASS.
- Controls moved every 1,024 samples and a supply moved mid-run, 10 packets at 1x auto, 1x trapezoid, 2x and 4x (the amp
  at 1x only): 38 of 38 outputs bit-identical against the published 0.22.0.
- Cost, OC-2, in-process, 3 alternating rounds: trapezoid at the 1 kHz 0.3 V probe 14.5-15.1 us to 8.4-8.7 us, at 220 Hz
  0.1 V 10.4-10.6 us to 5.6 us, silence 5.8-6.0 us to 2.5-2.7 us; Lobatto at the probe 30.5-31.7 us to 20.3-20.8 us.

## Run in the release tree

Clean worktree of origin/main `1690e0d` plus the two C++ files, the version files and the CHANGELOG, `bun install`, emcc 6.0.4:

- `bun run --cwd packages/runtime build:wasm`: wasm `7a879b4afc767f97`; `bun run build` (all packages, then `check:dist`)
  exit 0, `dist/wasm/v2_dsp.wasm` the same hash.
- `bun test packages/runtime/tests`: 718 pass, 0 fail (202 s). That suite includes the console-parity tests (TS reference
  against WASM), which pass with the new WASM console.
- `bun test tests/package.test.ts`: 25 pass (after the build; before it, the `dist/` read fails with ENOENT in a fresh tree).
- Full repository `bun test`: **3023 pass, 0 fail**, 188 files, 585 s, exit status read from the log line, not through a pipe.

## Not checked

The 1,585 changed lines were read at the two fallback sites and the replay function's call sites, not line by line, and
`replayHotNonlinearStampsToDense` was exercised by the corpus (two documents reach a fallback with limiting active, as far
as the traces show) rather than audited. A document that reaches a fallback with an op-amp, flip-flop or FET history the
replay does not cover would not show in a 159-program corpus unless one of them does. No guitar take, no NAM or IR path,
no browser timing, no phone. The engine-shift gate on the PUBLISHED (CI-built) wasm is run after the publish (below).

## Known limits shipped

Unchanged from 0.22.0: `ChainRuntime`'s admission cost model and the player's Auto ladder do not know factor 1 is
Lobatto; chain and player report but do not compensate the 19.5-sample latency; 43 corpus programs stay on the trapezoid.
Boss OC-2 under Lobatto at 1x sits at the real-time budget at the probe drive even after this change (20.3-20.8 us against
20.8 us, local build).

Roll-back: a published version cannot be reused. A consumer that needs 0.22.0's exact bytes pins runtime 0.22.0; the output
is unchanged on the corpus, so the only reason would be the cost.
