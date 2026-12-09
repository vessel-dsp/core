# Release prep: compiler 0.26.0 / runtime 0.24.0 / chain 0.1.51 / player 0.2.49 (2026-12-09, several inputs and outputs)

**Status: PREPARED.** The owner asked on 2026-12-09 to release the core packages to npm so the website's player can use
multi-input and multi-output pedals. Tags go one package at a time, each waiting for its "Publish to npm" run.

| package | from | to | why |
|---|---|---|---|
| core | 0.21.0 | 0.21.0 | unchanged (already published with the `audio.inputs` / `audio.outputs` format) |
| compiler | 0.25.0 | 0.26.0 | `Program.outputChannels` with `blockId` / `row`; typed germanium material; four registry rows |
| runtime | 0.23.0 | 0.24.0 | `processBlockMulti` on both consoles; two new WASM exports (a `Program` field, so a minor bump) |
| chain | 0.1.50 | 0.1.51 | `RuntimeNode.processMulti` |
| player | 0.2.48 | 0.2.49 | exact re-pin, no source change |

Exact pins: runtime pins compiler 0.26.0; chain pins compiler 0.26.0, core 0.21.0, runtime 0.24.0; player pins chain
0.1.51, compiler 0.26.0, core 0.21.0, runtime 0.24.0.

Source commits: `9215602` (multi-input format, compiler, reference runtime, WASM), `2effed3` (chain), `3007012`
(multi-output), then `407e611` and `104363c` (compiler material and registry rows).

## Checks

- `bun run typecheck`, `bun run build` (emsdk 6.0.x), `check:dist`: exit 0.
- `bun test` after the build: 3119 pass, 0 fail, 195 files (including `release metadata`).
- **Engine-shift gate**, candidate `dir:` (this tree's built compiler, runtime, chain, player) against the published
  compiler 0.25.0 / runtime 0.23.0 / chain 0.1.50 / player 0.2.48, corpus artifacts HEAD `2ddbe674e` (clean worktree) plus the
  website's `apps/api/templates` and `apps/api/pedals`, silence and 220 Hz at 0.02 / 0.1 / 0.5 V, wasm console, oversample 1:
  **IDENTICAL 218, WITHIN-BOUND 0, SHIFTED 0, DEGRADED 0**; self-check PASS; 167 compile and were rendered, 51 compared by
  diagnostics; 21 are silent on the live engine at every driven stimulus (identical means nothing for those); runtime bytes
  differ (fingerprint 287b08c0a7c76de6 against 06f17a979c56b80c). The gate renders single-input, single-output programs
  only: it does not exercise `processBlockMulti` (that is covered by `tests/multi-output.test.ts` and
  `packages/runtime/tests/v2-wasm-multi-output.test.ts`). Cost indicator: median x0.911 (one box, indicative).
- **Published.** Tags `compiler-v0.26.0`, `runtime-v0.24.0`, `chain-v0.1.51`, `player-v0.2.49`, all at `ebf50bc`, each through its
  "Publish to npm" run, one at a time (npm took a few minutes to show each version; the player's tag run refused, correctly,
  while chain was not yet visible, so the player was published by a manual `workflow_dispatch` run for `player`). The runtime
  tarball carries `processBlockMulti` and `dist/wasm/v2_dsp.wasm`.
- **Engine-shift gate on the published bytes** (`npm:compiler=0.26.0,runtime=0.24.0,chain=0.1.51,player=0.2.49` against
  `0.25.0 / 0.23.0 / 0.1.50 / 0.2.48`, same corpus and stimuli): **IDENTICAL 218, WITHIN-BOUND 0, SHIFTED 0, DEGRADED 0**;
  runtime fingerprint 287b08c0a7c76de6 against 33e50c4708fc979e (the CI-built wasm differs from the local build's); cost
  median x0.996. Same limit as above: single-channel programs only.
- Not done: the website's pins are not bumped (a separate decision, needs the website's own engine check).
