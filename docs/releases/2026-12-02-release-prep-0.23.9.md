# Release prep: compiler 0.23.9 / runtime 0.20.11 / chain 0.1.43 / player 0.2.41 (2026-12-02, reverb tank rejects input DC)

**Status: PUBLISHED 2026-12-02.** Four tags live on npm, published by CI with provenance from
main `ffe18cb`, one at a time, each after the previous was visible on the registry:
`compiler-v0.23.9`, then `runtime-v0.20.11`, `chain-v0.1.43` and `player-v0.2.41`.
Checked from an empty directory: the four install with a clean `npm ls --all` (core 0.19.1 deduped).
The CI-built `v2_dsp.wasm` differs in bytes from the locally built one the gate ran on; the same gate
run between that local build and the published packages reads IDENTICAL 219 of 219.
Nothing is deployed.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.19.1 (unchanged) | no change; not tagged |
| compiler | 0.23.8 | 0.23.9 | comments and type documentation only (`device-laws.ts`, `part-catalog.ts`, `types.ts`); programs unchanged |
| runtime | 0.20.10 | 0.20.11 | the `comb` primitive's input coupling, TypeScript console and C++/WASM |
| chain | 0.1.42 | 0.1.43 | exact re-pin (compiler 0.23.9, core 0.19.1, runtime 0.20.11) |
| player | 0.2.40 | 0.2.41 | no source change; exact re-pin (chain 0.1.43, compiler 0.23.9, core 0.19.1, runtime 0.20.11) |

## What changed

`7fc2fb4` and `fe4c790` (worker branch `indiejoseph/reverb-brick-dc-block`, cut from origin/main
`aa4e780`, fast-forwarded onto main at the owner's word 2026-12-02).

Every composed `comb` op now takes its input through a one-pole high-pass at 5 Hz
(`REVERB_DC_BLOCK_HZ`, the same figure in both consoles). The filter's state is set from the first
sample the comb sees after prepare/reset, so a level the input rests at gives zero from the first
sample. The `comb` op is emitted by the `digital-reverb-module` macro (Belton `BTDR-2`, `BTDR-2H`)
and by `declared-program.ts`, so it applies to both. No change to `Program`, the `Stamp` union,
`ProgramJson.cpp` or `Program.h`.

The defect: a Schroeder feedback comb has gain `1 / (1 - g)` at 0 Hz, about 68 at the brick's 2.5 s
decay. A community layout (EQD Ghost Echo, not in the corpus) drives the brick's input pin straight
from an op-amp resting at 4.86 V; the brick's output node settled at +305.76 V on a 9 V circuit and
the output was 0.000 V rms from 1.0 s on.

The 5 Hz corner is a modelling choice. The BTDR-2 datasheet states no input coupling capacitor and
no frequency response. That a real brick blocks DC at its input is an inference from a 5 V part and
from how pedals wire it, not a cited fact.

## Corpus effect (measured 2026-12-02)

`deploy/scripts/engine-shift.ts`, live `npm:compiler=0.23.8,runtime=0.20.10,chain=0.1.42,player=0.2.40`
against a candidate packed (`npm pack --ignore-scripts`) from a fresh clone at `fe4c790` with the wasm
rebuilt, WASM console, 48 kHz, defaults, silence and 220 Hz at 0.02 / 0.1 / 0.5 V peak, bound
-100 dB fixed before the run. Corpus: the 207 tracked `.vdsp` of artifacts `2ddbe674e` (exported
clean), the website's API templates and pedals, and the Ghost Echo circuit: 219 documents, 168
compile and were rendered, 51 compared by diagnostics only, 21 of the rendered silent on live (a
shift cannot show there). Self-check PASS.

Verdicts: IDENTICAL 217, WITHIN-BOUND 0, SHIFTED 1, DEGRADED 1. Exit 2.

- SHIFTED `schematics/vessel-dsp/belton-brick-reverb.vdsp`: +5.96 / +5.07 / +4.92 dB re live. A 6 s
  render on the WASM console (220 Hz, 0.1 V) reads, over 1..2 s, 5.2e-12 V ac rms on live and
  0.0417 V on the candidate: live was silenced by the same defect after a start-up transient, and
  the gate's 0.3..0.8 s window caught that transient. The candidate's output also carries a mean of
  0.034 V beside 0.042 V ac. Not investigated; the packet's record says the datasheet prints no
  op-amp rails.
- DEGRADED `eqd-ghost-echo.vdsp` ("output collapsed"): live's output in that window is the DC
  runaway this release removes (0.242 V rms with silence in), so the collapse is the fix. The owner
  was told and said "release" (2026-12-02). Over 1..2 s at DEPTH 0.5, 220 Hz 0.15 V: 0.000 V rms on
  live, 0.102 V on the candidate, TypeScript and WASM alike; silence in gives 0.0000 V.

Known and not changed here: Ghost Echo at DEPTH 1 grows from about 0.15 V rms to the rails over
about 18 s (worker's 20 s render; attributed by the worker to the circuit's own feedback path, not
re-checked by the reviewer). On 0.20.10 the DC defect masked it.

## Gates

Fresh clone at origin/main `fe4c790`, 2026-12-02:

- Before the version moves: `packages/compiler` 975 pass / 0 fail and `packages/runtime` 651 pass /
  0 fail (run in the worker's worktree at `fe4c790`).
- After the version moves: `bun install` exit 0, `bun run typecheck` exit 0,
  `bun run --cwd packages/runtime build:wasm` ok (tracked wasm unchanged), `bun run build` exit 0,
  root `bun test` 2860 pass / 0 fail.
- `git diff --check`: clean.

Worker claims not re-run by the reviewer: the new DC test fails on `aa4e780` at 301.11 V; with no DC
on the input the level moves by at most 0.011 dB at 82 Hz, 220 Hz and 1 kHz.
