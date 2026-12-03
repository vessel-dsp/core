# Release prep: runtime 0.20.14 / chain 0.1.46 / player 0.2.44 (2026-12-03, a junction on its exponential truncation is not a solution)

**Status: PUBLISHED 2026-12-03.** Three tags live on npm, published by CI with provenance from
main `53a3f1e`, one at a time, each after the previous was visible on the registry:
`runtime-v0.20.14`, then `chain-v0.1.46` and `player-v0.2.44`.
Checked from an empty directory: the three install beside compiler 0.23.11 with a clean `npm ls --all`.
The CI-built `v2_dsp.wasm` differs in bytes from the locally built one the gate ran on; the same gate
run between that local build and the published packages reads IDENTICAL 218 of 218. On the published
WASM the Fuzz Bender take reads as it did on the candidate (the 10 s stretch: rms 0.183 V, peak 1.42 V,
0 unconverged blocks of 3750; the whole 41.6 s take: 1 unconverged block of 15614).
Nothing is deployed.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.19.1 (unchanged) | no change; not tagged |
| compiler | 0.23.11 | 0.23.11 (unchanged) | no change; not tagged |
| runtime | 0.20.13 | 0.20.14 | the convergence rule below, TypeScript console and C++/WASM |
| chain | 0.1.45 | 0.1.46 | no source change; exact re-pin (runtime 0.20.14) |
| player | 0.2.43 | 0.2.44 | no source change; exact re-pin (chain 0.1.46, runtime 0.20.14) |

## What changed

One commit, `dc8d71b` (worker branch `indiejoseph/bjt-leakage-stall`, cut from origin/main `eba8159`,
fast-forwarded onto main at the owner's word, "release", 2026-12-03).

The bjt stamp evaluates both exponentials through `min(v / Vt, JUNCTION_EXPONENT_LIMIT)` (60). Past
`60 * Vt` (about 1.55 V forward) the stamped current is flat while the stamped slope is still the
slope at the cap, so an iterate parked there can pass the step test without satisfying the
equations. Two changes, the same in both consoles:

- a bjt evaluated with a junction at or past the cap sets the limited-iterate flag, as every other
  limiter does;
- a sample whose returned iterate has a bipolar junction at or past the cap is counted as not
  converged, and that iterate is never stored as the next sample's starting state or used to advance
  reactive state.

No part number, circuit, tolerance, iteration cap or registry value is involved. No change to
`Program`, the `Stamp` union, `ProgramJson.cpp` or `Program.h`. `GeneratedKernels.cpp` does not
evaluate the bjt law and is unchanged.

The defect, on a community board circuit outside the corpus (Keeley Fuzz Bender: an AC176 biased
only by its collector-base leakage, compiler 0.23.11's law of IS 1e-6 A and leakage 7e-6 A), with
10 s of recorded guitar. Worker's trace, not re-derived by the reviewer: one sample drives the
collector 7.5 V under the base; the solve accepts both junctions parked past the cap with currents
of 1.1e20 A at a step of 5.2e-3 against a 7.5e-3 allowance; every later sample starts inside the flat
region and spends the 1024-iteration cap.

Reviewer's measurements, fresh clone at `dc8d71b`:

- TS reference runtime, the 10 s stretch in 0.1 s blocks: 0.20.13 had one block take 16.2 s; the
  candidate finishes the stretch in 15.5 s with a worst block of 220 ms. With the transistor patched
  to silicon IS and no leakage, germanium IS alone, or leakage alone, the stretch takes 12.7 / 14.5 /
  15.9 s (those three did not stall before either).
- WASM console, same stretch, 128-sample blocks: 0.20.13 finishes in 2.2 s with output rms 44 V,
  peak 76.5 V, 5 unconverged blocks of 3750 and one block of 154 ms; the candidate reads rms 0.183 V,
  peak 1.42 V, 0 unconverged, worst block 4.6 ms.
- WASM console, the whole 41.6 s take: knobs at rest 9.0 s, worst block 5.8 ms, 1 unconverged block
  of 15614; Fuzz 1 Gate 1 10.1 s, worst block 14.0 ms, 4 unconverged; Fuzz 1 Gate 0 8.6 s, worst
  block 1.0 ms, 0 unconverged. A block is 2.67 ms of audio: single blocks still run over budget on
  the review machine. Not measured in a browser.

Weak point: the new test (`reference-runtime.test.ts`) checks that one bjt stamp raises the flag at
and past the cap and not below it; it does not show a circuit recovering. The worker's attempts at a
small synthetic circuit that reproduces the parked state did not succeed.

## Corpus effect (measured 2026-12-03)

`deploy/scripts/engine-shift.ts`, live `npm:compiler=0.23.11,runtime=0.20.13,chain=0.1.45,player=0.2.43`
against a candidate holding the runtime packed (`npm pack --ignore-scripts`) from a fresh clone at
`dc8d71b` with the wasm rebuilt, beside the published compiler 0.23.11. WASM console, 48 kHz,
defaults, silence and 220 Hz at 0.02 / 0.1 / 0.5 V peak, bound -100 dB fixed before the run. Corpus:
the 207 tracked `.vdsp` of artifacts `2ddbe674e` (exported clean), the website's API templates and
pedals, and the Fuzz Bender circuit: 219 documents, 168 compile and were rendered, 51 compared by
diagnostics only, 21 of the rendered silent on live. Self-check PASS.

Verdicts: IDENTICAL 215, WITHIN-BOUND 1, SHIFTED 3, DEGRADED 0. Exit 1.

- SHIFTED `schematics/vessel-dsp/boss-tw-1.vdsp`: residual +47 dB re live in the gate's 0.3..0.8 s
  window. A 3 s render on both (0.3 s silence, then 220 Hz at 0.1 V) shows the start-up transient
  (about 3.5 V peak) in the first half second on the candidate and at 1.0..1.5 s on live; from 2.0 s
  both read 6.13e-3 V ac. Unconverged blocks: 21 of 1125 on live, 0 on the candidate.
- SHIFTED `schematics/vessel-dsp/mxr-blue-box.vdsp`: level unchanged (within 0.001 dB), residual
  -38.1 / -45.8 / -74.9 dB re live. Unconverged blocks at 0.02 V: 3 of 750 on live, 2 on the candidate.
- SHIFTED `pedals/boss-bf-3/validation/boss-bf-3-extracted-nets-candidate.vdsp`: -16.09 dB at 0.5 V
  in the gate, the other stimuli identical. NOT EXPLAINED: the reviewer's own 3 s render of it at
  0.5 V read the same on both engines to three digits. It is a validation packet of a pedal whose
  core is not modelled, and is among the packets that pass no usable audio.
- WITHIN-BOUND `schematics/vessel-dsp/electro-harmonix-bad-stone.vdsp`: residual at most -172 dB.
- The Fuzz Bender circuit reads IDENTICAL: a 220 Hz sine does not reach the parked state.

The owner was shown these verdicts and said "release" (2026-12-03).

## Gates

Release clone at origin/main `eba8159` fast-forwarded to `dc8d71b`, 2026-12-03, after the version moves:

- `bun install` exit 0 (lockfile unchanged), `bun run typecheck` exit 0, `bun run --cwd packages/runtime build:wasm` ok,
  `bun run build` exit 0, root `bun test` 2875 pass / 0 fail. `git diff --check`: clean.
- Before the version moves, in the review clone at `dc8d71b`: typecheck exit 0, root `bun test` 2875 pass / 0 fail.
