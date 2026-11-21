# Release prep: chain 0.1.32 / player 0.2.30 (2026-11-21, C++ IR convolver and publish-toolchain NAM build)

**Status: PREPARED (2026-11-21, in the release clone; one push of `main`, two release tags).** Owner
approval 2026-11-21: "1 to 4 go ahead" (item 4: land row 79: core commit + chain 0.1.32 / player 0.2.30
publish). Base: core `origin/main` `bc25850b500ad05ec1d42a11a70349e6692701b3` (the runtime 0.20.1
release prep). Core 0.19.0, compiler 0.23.0 and runtime 0.20.1 are unchanged and not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| compiler | 0.23.0 | 0.23.0 (unchanged) | no change; not tagged |
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| runtime | 0.20.1 | 0.20.1 (unchanged) | no change; not tagged |
| chain | 0.1.31 | 0.1.32 | the patch: NAM engine rebuilt with the publish toolchain (`-O3 -flto`), and the TypeScript IR convolver replaced by the C++/wasm one (typed boundary, rewritten node, `irEngine`, build script, package exports); the TypeScript convolver is deleted and no fallback remains |
| player | 0.2.29 | 0.2.30 | the patch: worklet and admission probe instantiate the published convolver from bytes the IR descriptor carries, `resolveIr` fetches them, `measureIrNsPerSample` runs the same engine, and a node without an engine refuses by name; exact re-pin chain 0.1.32 |

## What changed

The chain's NAM engine (`packages/chain/nam-engine/`) is rebuilt from the same pinned NeuralAmpModelerCore
source with the toolchain the publish workflow pins (emsdk **3.1.74**) and `-O3 -flto` instead of the
vendored `-Os` build. The wasm is 557,502 B (`c1196b70...`) against the vendored 420,095 B, and the glue
changes with it; this is a one-off download and compile, not a per-block cost.

The chain's cabinet/reverb node (`packages/chain/src/nodes/ir-node.ts`) no longer convolves in TypeScript.
It takes an instantiated `IrConvolverModule` (`packages/chain/src/ir-convolver.ts`, the C++ source and
`scripts/build-ir-convolver.sh` in `packages/chain/`, built with the same emsdk) and processes through it; `prepare` and `process` refuse by name when no engine was supplied. The node still
owns the player's tap policy (`prepareImpulse`: channels averaged, Web Audio convolver normalisation,
capture gain, 6 s cap with a 20 ms fade) and its two biquads, so the change is the convolution itself.

The player wires that engine end to end: the worklet reads the convolver bytes from the IR descriptor's
player-only `wasmBytes`, instantiates through `instantiateIrConvolver` (the glue is bundled by the worklet
build and the wasm is copied beside `nam-engine.wasm`), and the admission report's IR slot carries
`nsPerSample` from the same C++ engine rather than pricing a cabinet free. The browser proof gains a
correlation (>= 0.95) and an audibility gate on the cabinet leg.

No `Program`, `Stamp`, `ProgramJson.cpp` or `Program.h` change; no runtime, compiler or core change.

## Evidence

- **NAM identity (row 79):** the 3.1.74 `-O3 -flto` engine against the wasm 0.1.31 shipped (the shipped
  file itself, not a same-toolchain rebuild), all three bundled captures, chord (4 s, 192,000 samples) and
  rock take (22 s, 1,053,696 samples), through the chain's own `NamNode`: **0 differing samples on every
  row, equal FNV-1a-64**, i.e. the `Float64Array` bytes are equal. Controls disagree: a different capture
  max |delta| 0.4754 and a one-sample shift 0.3271.
- **IR exactness (rows 78 and 79):** against the TypeScript convolver 0.1.31 ships, all six IRs the player
  ships (`mesa`, `celestion`, `eminence`, `ampeg`, `plate`, `spring`) and both takes: **max |delta|
  3.89e-16 absolute** (bound 1e-15; 1.61e-14 with both biquads live at `lowCutHz 80`, `highCutHz 8000`,
  `mix 0.5`), bit-identical first 8 blocks. A planted one-sample shift is caught at **3.049e-2** (mesa)
  and **6.130e-3** (plate) against unshifted controls at 1.67e-16 / 2.22e-16. The C++ engine is
  1.24-4.44x the TypeScript one in-process, never slower.
- **Player (row 79):** `bun test tests/player packages/player/tests` **175 pass / 0 fail**; `bun test
  tests/chain tests/simulation.test.ts` **105 pass / 0 fail**; root typecheck clean; the browser proof's
  cabinet leg is **audible in 6/6 steady windows, min Pearson correlation 1.0000** against an offline
  render, 0 new overruns. The proof's legacy max-abs tightness bound (2e-3) fails on every leg, and does
  so identically on the unpatched base in the same sitting (pre-existing harness-vs-player drift, see the
  row 79 record); the correlation/audibility gate is the evidence this change adds beside it. No claim
  about the browser or real time is made by this release.
- **Published pair (this release's gate):** `@vessel-dsp/chain@0.1.31` and `@0.1.32` installed from npm;
  the three bundled captures through both published NAM engines on the chord take (`progression-guitar.wav`)
  and the bundled rock riff, bit-identical float32 with a one-sample shift control that differs; every
  shipped IR through 0.1.31's TypeScript convolver and 0.1.32's published C++ convolver with the max
  relative error and the shift control reported in the release record
  (`workbench/thoughts/shared/2026-11-21-release-row79/RESULT.md`).

## Checklist

1. Versions and exact pins bumped per the table; `tests/package.test.ts` release-metadata heading moved;
   CHANGELOG top section added.
2. Patch applied to a fresh clone of `bc25850`; the shipped wasm hashes equal the row 79 record (NAM
   `c1196b70...`, convolver `63705056...`).
3. Push `main` fast-forward only; tags `chain-v0.1.32`, then `player-v0.2.30`, one at a time, each watched
   to success and confirmed on npm before the next.
4. Published-pair exactness is the release gate and must pass outright; a planted one-sample shift in
   either the NAM input or the IR taps must differ.
