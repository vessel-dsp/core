# Release prep: core 0.19.0 / compiler 0.23.4 / runtime 0.20.5 / chain 0.1.37 / player 0.2.35 (2026-11-28, cut-off FET derivative fix)

**Status: PUBLISHED 2026-11-28, and SUPERSEDED the same day by runtime 0.20.6 / chain 0.1.38 / player 0.2.36: do not use runtime 0.20.5.** Four tags
live on npm from main `7427847` (`compiler-v0.23.4` run 46176635705, `runtime-v0.20.5` 46176976790, `chain-v0.1.37` 46177408750,
`player-v0.2.35` 46177766015; one at a time, no reruns). The deploy gate, run on the WASM console AFTER publishing, classed
`moogerfooger-mf-102` DEGRADED (runaway, 3.61e+3 V against 3.94e-1 on 0.20.4). The corpus comparison in this note was made on the
TypeScript reference runtime, where that circuit was already broken, so it could not see the regression. Nothing was deployed with
0.20.5. Record of the repair: `2026-11-28-release-prep-0.20.6.md`. Prepared on branch
`indiejoseph/pup-newton-convergence`, from base `c07767a`, on top of the fix commit `6596230`. Core 0.19.0
unchanged and not tagged; stompbox, control-ui, visual-effects, amp and cabinet unchanged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| compiler | 0.23.3 | 0.23.4 | two synthetic test fixtures added in `src/fixtures/circuits.ts`; no lowering change |
| runtime | 0.20.4 | 0.20.5 | the cut-off FET law fix, both consoles (`reference-runtime.ts` and `Engine.cpp`) |
| chain | 0.1.36 | 0.1.37 | exact re-pin only (compiler 0.23.4, core 0.19.0, runtime 0.20.5) |
| player | 0.2.34 | 0.2.35 | exact re-pin only (chain 0.1.37, compiler 0.23.4, core 0.19.0, runtime 0.20.5) |

## What changed

`6596230`: the FET law stamped a derivative its law does not have. The cut-off branch returned zero current
with a token `1e-12 S` drain-source conductance, and the saturation branch added `1e-12 S` to `gds`. A
companion stamp is built from `I ~= I0 + g*(v - v0)`, so zero current paired with a nonzero derivative is
not a small resistor: it stamps `g*v = g*v0`, a source holding the device's previous drain-source voltage.
Where switched-off channels are the only elements on a node -- a CMOS inverter package's Vdd pin left open,
as a `CD4069` used as six voltage-controlled resistors -- the iterate has no fixed point to move toward on
that node, and Newton relaxed it by a fixed factor per iteration (6/7 with six gates) instead of solving it.
Both consoles now return the exact derivative (`{current: 0, gm: 0, gds: 0}` when cut off; `gds =
beta*drive^2*lambda` in saturation), and `GMIN_SIEMENS` still conditions every node. No tolerance,
iteration cap, acceptance rule or per-packet option changed.

`compiler 0.23.4` adds only `floatingSupplyInverter` and `floatingSupplyInverterGrounded` to
`src/fixtures/circuits.ts`, the synthetic circuit the new runtime test compares. The regression test is
`packages/runtime/tests/floating-rail-convergence.test.ts`; it asserts that a floating rail costs at most one
extra mean iteration and two extra peak iterations against the same copper with the rail grounded, and that
both render the same RMS. `GeneratedKernels.cpp` is untouched (`git diff c07767a --
packages/runtime/src/cpp/GeneratedKernels.cpp` is empty), so no generated kernel key moves.

## Corpus effect (the coordinator's measurement, not re-measured here)

Old vs new reference runtime on the same compiled program, 1 s silence then 0.5 s of a 110 Hz harmonic tone
at 0.1, `artifacts` `71c2b49e0`, 207 tracked `.vdsp`, 62 programs with a fet stamp compared: **22
bit-identical; 36 differ by less than 1e-6 of their peak with equal iteration counts; 4 differ visibly**
(`boss-mt-2` 1.7 % of peak, `boss-tr-2` 5 %, `boss-bf-3-extracted-nets-candidate` 63 %, `boss-tw-1` over
100 %), and each of those four has non-converged samples on BOTH runtimes. Before their first non-converged
sample old and new agree to 2.6e-12 (mt-2), 7e-8 (tr-2) and 3.2e-6 on a 3.5 peak (tw-1); the bf-3
candidate was not traced. `moogerfooger-mf-102` hits the 1024-iteration cap on every sample before and after.
**This release is not bit-neutral.**

The phaser figures quoted in the changelog are also the coordinator's: 24.0 -> 2.0 Newton iterations per
sample at 1 kHz 0.05 and 45.4 -> 2.0 at 8 kHz 0.05 on the reference runtime, output RMS equal to 7
significant figures; per-128-block cost on the WASM console under Bun 111-659 % of the 48 kHz budget before,
28-29 % after (local emcc build, desktop, not a browser).

## Gates

Run from the worktree root on 2026-11-28, after the version, pin, changelog and test edits. Each command was
run as `cmd > tmp/gate-<name>.log 2>&1; echo exit=$?` (no pipe); the logs are in this worktree's `tmp/`.
Local emcc is 6.0.4 (`/home/joseph/projects/emsdk/upstream/emscripten` on PATH).

| gate | command | exit | result |
|---|---|---|---|
| a | `bun install --frozen-lockfile` | 0 | 5 packages installed; lockfile consistent |
| b | `bun run typecheck` | 0 | all workspaces clean |
| c | `bun run --cwd packages/runtime build:wasm` | 0 | `Build successful: src/wasm/v2_dsp.cjs and v2_dsp.wasm updated` |
| d | `bun run build` | 0 | `dist entrypoints ok` |
| e | `bun test` | 0 | 2840 pass, 0 fail, 178 files |

The `bun test` summary line (`tmp/gate-test.log`):

```
 2840 pass
 0 fail
 649360 expect() calls
Ran 2840 tests across 178 files. [161.55s]
```

That includes `tests/package.test.ts` with the new changelog heading and the exact workspace-pin guard. The
base commit ran 2838 tests; the two extra are the new regression test.

## Not proven here

- **No browser or phone measurement.** The cost figures are the coordinator's WASM-under-Bun measurement,
  not a browser render; the desktop was not varied.
- **No hardware-ratchet run.**
- **Wasm byte identity with CI's emcc is not established.** The local build used emcc 6.0.4; CI's toolchain
  can produce a different wasm binary from the same sources.
- The corpus effect is the coordinator's measurement on the same compiled programs; this worktree does not
  carry the artifacts corpus or its runner, so it was not re-measured here.

## Publish order

Tags from main, one at a time, each after the previous is visible on npm: `compiler-v0.23.4`,
`runtime-v0.20.5`, `chain-v0.1.37`, `player-v0.2.35`.
