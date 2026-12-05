# PUP 6 phaser: why Newton converges linearly, and the fix

> The fix described here (runtime 0.20.5) removed the conditioning floor everywhere and broke one circuit on the WASM console; `mf102-report.md` records the repair (runtime 0.20.6). Moved here on 2026-12-05 from a worker worktree's gitignored `tmp/`; the logs, scripts and downloads it cites under `tmp/` are not committed.

Worktree: `/home/joseph/projects/VesselDSP/core/pup-newton-convergence`
Branch: `indiejoseph/pup-newton-convergence`
Base commit: `c07767a` (`ci: stop the wasm build from blocking the Pages deploy`)
Date: 2026-11-28
Commit: `6596230` (this worktree's branch; not pushed)

## Reproduction

```
cp .../dispatch-pup/iter-probe.ts tmp/
bun tmp/iter-probe.ts .../dispatch-pup/pup-6.vdsp
```

The first table matched the dispatch table exactly (to the printed 0.1):

```
hz=1000 amp=0      iters/sample=1.0  peak=19 nonConverged=0 outRms=9.800610e-4
hz=1000 amp=0.0005 iters/sample=3.6  peak=19 nonConverged=0 outRms=1.146456e-3
hz=1000 amp=0.005  iters/sample=11.2 peak=22 nonConverged=0 outRms=6.019221e-3
hz=1000 amp=0.05   iters/sample=24.0 peak=37 nonConverged=0 outRms=5.923614e-2
hz=1000 amp=0.2    iters/sample=32.4 peak=46 nonConverged=0 outRms=2.309807e-1
hz=100  amp=0.05   iters/sample=3.9  peak=22 nonConverged=0 outRms=4.471783e-2
hz=8000 amp=0.05   iters/sample=45.4 peak=51 nonConverged=0 outRms=4.672173e-2
```

## Diagnosis (before any edit)

I added temporary, env-gated instrumentation to `ReferenceRuntime.iterate` (removed
before commit) that printed, for one sample, the per-iteration convergence delta, the
relative KCL residual, the worst node, the largest raw and post-damping step, whether a
limiter fired (`limitedBy`), the op-amp damping factor, and the relaxation state. I also
printed every p-FET stamp whose source is node 43, and node 43's stamped matrix row.
The circuit was traced at 1 kHz amp 0.05 (second sample of the sine, `elapsed=96001`).

### What the trace shows

Representative iterations (1 kHz, amp 0.05; `res` is the relative KCL residual, `delta`
the largest per-unknown step, `top5` the five largest step nodes):

```
it=1 delta=8.3503e-4 worstNode=43  res=1.081e-4 limited=false damping=1.0000e+0 relaxing=false
      top5=[43:8.35e-4 10:3.43e-9 11:3.43e-9 46:2.03e-9 47:2.01e-9]
it=2 delta=7.1574e-4 worstNode=43  res=9.272e-5 limited=false damping=1.0000e+0 relaxing=false
      top5=[43:7.16e-4 13:1.31e-10 23:1.28e-10 12:1.01e-10 21:8.05e-11]
it=3 delta=6.1349e-4 worstNode=43  res=7.949e-5 limited=false damping=1.0000e+0 relaxing=false
it=4 delta=5.2585e-4 worstNode=43  res=6.814e-5 limited=false damping=1.0000e+0 relaxing=false
it=5 delta=4.5073e-4 worstNode=43  res=5.841e-5 limited=false damping=1.0000e+0 relaxing=false
it=6 delta=3.8634e-4 worstNode=43  res=5.007e-5 limited=false damping=1.0000e+0 relaxing=false
```

Every iteration is limited by nothing, damped by nothing, and relaxed by nothing. Every
iteration moves **only** node 43; all other nodes are already within 1e-9 V of their
answer. The step and the residual both decay by the same constant factor **0.857**.

Node 43 is the CD4069's **Vdd rail**, whose pin 14 is deliberately left open. It is
touched by nothing except the six p-channel FET sources and `gmin`. Every one of those
p-FETs is cut off:

```
fet g=24 d=23 s=43 rawVgs=-5.6541 rawVds=-4.5045 vgs=-5.6541 vds=-4.5045
    conducting=false Id=0.0000e+0 gm=0.0000e+0 gds=1.0000e-12
... five more, identical ...
row43 x43=-5.845196e-3 rhs43=-2.702106e-11
      [23:-1.000e-12 28:-1.000e-12 31:-1.000e-12 34:-1.000e-12 38:-1.000e-12 41:-1.000e-12 43:7.000e-12]
```

The stamped row is

```
7e-12 * v43  -  1e-12 * sum(vdrains)  =  -1e-12 * sum(vdrains0)
|__________ seven gmin-sized entries ______|    |__ the companion's previous-vds term __|
```

The right-hand side is what reveals the mechanism. A companion stamp is built from
`I(v) ~= I0 + g*(v - v0)`. The cut-off branch returned `I0 = 0` together with
`g = gds = 1e-12`, so the companion's constant is `I0 - g*v0 = -1e-12*v0`: the off
device is not a resistor, it is a source that **holds its previous drain-source
voltage**. With the drains essentially static, the row reduces to

```
7e-12 * v43(k+1) = 6e-12 * v43(k)   ->   v43(k+1) = (6/7) v43(k)
```

which is exactly the observed 0.857 factor: six cut-off p-FETs each contribute a
"hold your previous vds" term with coefficient `gds`, and `gmin` is the seventh
coefficient. The fixed point is `v43 = 0` (from gmin), but Newton reaches it only
through that geometric contraction, so every sample spends iterations walking a
floating node down. That is the linear convergence: the per-sample input step sets how
far the drains move, which sets the starting displacement of node 43, which then needs
`log(start/tol)/log(7/6)` iterations to decay. A nearly linear signal therefore costs
tens of iterations that buy no accuracy anywhere else.

This rules out the other candidates:

* **No limiter fires.** `limited=false`, `limitedBy=null` on every iteration; the
  junction, FET gate/drain, and op-amp limiters are silent.
* **No relaxation and no op-amp damping.** `damping=1.0000e+0`, `relaxing=false` throughout.
* **The floating node is not merely badly conditioned; it is stamped with a false
  derivative.** The row above is the whole equation, and the residual decays at the same
  0.857 as the step, so the iterate is converging to a moving-in on a linear map.

## The fix

**A derivative the law does not have must not be stamped.** An off FET's law is
`I = 0`, whose derivative is also zero; a saturated FET with `lambda = 0` does not depend
on `vds`, so its `vds` derivative is zero too. Both branches carried a token `1e-12 S`
that was paired with a current the law does not draw, and that pairing is what creates
the previous-vds memory. The token conductance's stated purpose -- keeping the row
non-singular -- is already served by `GMIN_SIEMENS`, which is added to every node and
exists for exactly that case.

`packages/runtime/src/reference-runtime.ts` (mirrored in `packages/runtime/src/cpp/Engine.cpp`):

```ts
} else if (driveRaw <= 0) {
    // ... comment ...
    return { current: 0, gm: 0, gds: 0 };
}
...
gds: beta * drive * drive * lambda,     // was: + 1e-12
```

This is a device-law correction, not a circuit-specific or per-packet change. It does
not touch tolerances, iteration caps, or acceptance rules. Because it removes only a
false derivative (the cut-off current is zero either way, and the saturation current
does not depend on `vds` when `lambda = 0`), the equation set and its solutions are
unchanged; the probe confirms this below.

## A. Probe, before vs after (same command)

```
bun tmp/iter-probe.ts .../dispatch-pup/pup-6.vdsp
```

| input | before iters/sample | before peak | after iters/sample | after peak | nonConverged |
| --- | --- | --- | --- | --- | --- |
| 1 kHz amp 0 | 1.0 | 19 | **1.0** | **4** | 0 |
| 1 kHz amp 0.0005 | 3.6 | 19 | **2.0** | **4** | 0 |
| 1 kHz amp 0.005 | 11.2 | 22 | **2.0** | **4** | 0 |
| 1 kHz amp 0.05 | 24.0 | 37 | **2.0** | **4** | 0 |
| 1 kHz amp 0.2 | 32.4 | 46 | **2.0** | **4** | 0 |
| 100 Hz amp 0.05 | 3.9 | 22 | **2.0** | **4** | 0 |
| 8 kHz amp 0.05 | 45.4 | 51 | **2.0** | **4** | 0 |

Target was <= 6 for 1 kHz amp 0.05 and <= 10 for 8 kHz amp 0.05; both are 2.0, and
`nonConverged` is 0 on every row. `peak` is the largest iteration count over the whole
run (including the 2 s silence and the sine onset), so 4 is the peak for the entire render.

Raw logs: `tmp/probe-base-hi.log`, `tmp/probe-fixed-hi.log` (15 significant digits),
`tmp/probe-fixed.log`.

## B. Output unchanged

Same probe, `outRms` printed to 15 significant digits before and after. The largest
relative difference over the seven rows is **1.09e-7** (1 kHz amp 0.0005); every other
row is between 3.5e-11 and 3.4e-9. For comparison, 4 significant figures means a
relative difference below 1e-4, so this is three orders of magnitude inside the bar.

| input | before outRms | after outRms | relative diff |
| --- | --- | --- | --- |
| 1 kHz amp 0 | 9.800610162547013e-4 | 9.800609941322872e-4 | 2.26e-8 |
| 1 kHz amp 0.0005 | 1.146456213954087e-3 | 1.146456088560776e-3 | **1.09e-7** |
| 1 kHz amp 0.005 | 6.019220601683911e-3 | 6.019220578913086e-3 | 3.78e-9 |
| 1 kHz amp 0.05 | 5.923614247963983e-2 | 5.923614248171647e-2 | 3.51e-11 |
| 1 kHz amp 0.2 | 2.309806536502167e-1 | 2.309806544358791e-1 | 3.40e-9 |
| 100 Hz amp 0.05 | 4.471782757294607e-2 | 4.471782770551627e-2 | 2.97e-9 |
| 8 kHz amp 0.05 | 4.672172564985354e-2 | 4.672172571415761e-2 | 1.38e-10 |

## C. Typecheck and tests

Exit codes were captured without a pipe:

```
bun run typecheck > tmp/typecheck-final3.log 2>&1; echo exit=$?
exit=0

bun test > tmp/test-accept3.log 2>&1; echo exit=$?
exit=0
```

Final test summary (`tmp/test-accept3.log`):

```
 2840 pass
 0 fail
 649360 expect() calls
Ran 2840 tests across 178 files. [159.64s]
```

The base commit's suite, same environment (`tmp/test-base.log`):

```
 2838 pass
 0 fail
Ran 2838 tests across 177 files. [223.19s]
```

The two extra tests are the new regression test. One intermediate run of the fixed tree
hit three 5 s test timeouts (`pipeline.test.ts` Belton reverb, two `dbx-vca.test.ts`
session tests) while the whole suite ran in parallel; the same three passed when run
alone (`223 pass, 0 fail`, `tmp/slow-fixed.log`) and the final full run passed them. The
base run under the same script had no timeouts, so I attribute the difference to machine
load during parallel execution, not to the change; the final full run is clean.

I also built the wasm console (`bun run --cwd packages/runtime build:wasm`, emsdk) and
`bun run build`; both succeeded. `bun run lint` fails on four pre-existing
`noDoubleEquals` errors in vendored `docs/public/vendor/three/...` files; no diagnostic
names any changed file.

## D. Negative control for A

With the engine changes saved to `tmp/fix-engine.patch`:

```
git apply -R tmp/fix-engine.patch
bun tmp/iter-probe.ts .../dispatch-pup/pup-6.vdsp    # tmp/probe-reverted.log
git apply tmp/fix-engine.patch
```

The reverted probe reproduces the dispatch table exactly:

```
hz=1000 amp=0      iters/sample=1.0  peak=19 nonConverged=0 outRms=9.800610e-4
hz=1000 amp=0.0005 iters/sample=3.6  peak=19 nonConverged=0 outRms=1.146456e-3
hz=1000 amp=0.005  iters/sample=11.2 peak=22 nonConverged=0 outRms=6.019221e-3
hz=1000 amp=0.05   iters/sample=24.0 peak=37 nonConverged=0 outRms=5.923614e-2
hz=1000 amp=0.2    iters/sample=32.4 peak=46 nonConverged=0 outRms=2.309807e-1
hz=100     amp=0.05 iters/sample=3.9 peak=22 nonConverged=0 outRms=4.471783e-2
hz=8000    amp=0.05 iters/sample=45.4 peak=51 nonConverged=0 outRms=4.672173e-2
```

The new regression test also fails on the unpatched engine, which shows it guards the
mechanism rather than a coincidence:

```
git apply -R tmp/fix-engine.patch
bun test packages/runtime/tests/floating-rail-convergence.test.ts
(fail) ... leaves a floating supply rail costing no iterations
       Expected: <= 2.995
       Received:    15.285
1 pass, 1 fail
git apply tmp/fix-engine.patch
```

## Regression test

`packages/runtime/tests/floating-rail-convergence.test.ts`, against two new compiler
fixtures (`floatingSupplyInverter` and its derived `floatingSupplyInverterGrounded` in
`packages/compiler/src/fixtures/circuits.ts`). One CMOS inverter section has its Vdd pin
on a net with no other terminal; the test drives the input below threshold and compares
the floating-rail circuit with the same copper with the pin grounded. It asserts the
floating rail costs at most one extra mean iteration and two extra peak iterations, and
that the two render the same RMS. It names no pedal and asserts no exact count for a
named circuit; on the old law the floating variant used 15.285 iterations per sample
against the grounded variant's 2.0.

## E. What I did not do / could not verify

* **The private 142-packet corpus was not run.** This worktree does not contain the
  corpus runner or its packets. The full in-repo suite (2840 tests, including the wasm
  parity tests) passes, but I cannot state the corpus-wide effect on the other packets.
  The change removes a `1e-12 S` phantom conductance from cut-off and saturated FETs;
  any packet whose solution depended on that picoamp-level term could move slightly.
* **Cross-console audio on this circuit.** Both consoles now measure the same iteration
  profile (TS 1.0/2.0, wasm 1.0/2.0 per sample; base was 24.0 and 45.4 on both). Their
  *audio* on `pup-6` still differs: the wasm's `outRms` is within 0.10% on the signal
  rows and 0.38% on the 1 kHz silence row relative to the TS. I instrumented the C++
  build to confirm this is not a model difference -- the off p-FETs stamp
  `Id = 0, gm = 0, gds = 0`, and the floating rail is `0 V` on both consoles -- so the
  residual difference is the free-running Schmitt LFO amplifying F32-vs-F64/rounding
  differences into a different phase after 2 s of settling. Base consoles agreed
  bit-for-bit on this circuit by luck. I did not add `pup-6` to any parity corpus.
* **The saturation-branch token removal** (`gds = beta*drive^2*lambda`, dropping
  `+1e-12`) is the same correction applied to the same defect class, but I did not find
  a circuit where that branch alone caused slow convergence. It changes only the
  Jacobian (the saturation current is unchanged), and the probe's output is identical
  with and without it at the row level measured in section B.
* **The existing compiler/runtime tests** were run, not audited. I did not re-derive the
  numerical claims in the large explanatory comments in `reference-runtime.ts`; the new
  comments are confined to the FET cut-off and saturation branches.

## Files changed

* `packages/runtime/src/reference-runtime.ts` -- cut-off branch returns `gds: 0`; saturation
  branch drops the `+ 1e-12` token; both documented.
* `packages/runtime/src/cpp/Engine.cpp` -- same two edits, same reasoning.
* `packages/compiler/src/fixtures/circuits.ts` -- `floatingSupplyInverter` and
  `floatingSupplyInverterGrounded`.
* `packages/runtime/tests/floating-rail-convergence.test.ts` -- the regression test.
