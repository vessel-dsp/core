# MF-102: why runtime 0.20.5's cut-off floor removal degrades the WASM console, and the repair

> The repair of `pup-convergence-report.md`'s fix, released in runtime 0.20.6. Moved here on 2026-12-05 from a worker worktree's gitignored `tmp/`; the logs, scripts and downloads it cites under `tmp/` are not committed.

Worktree: `/home/joseph/projects/VesselDSP/core/pup-newton-convergence`
Branch: `indiejoseph/pup-newton-convergence`
Base for this task: `7427847` (release prep), on top of the fix `6596230`
Repair commit: `b88ad8f`
Date: 2026-11-28

All MF-102 numbers below are **C++/WASM measurements built from this worktree's sources**
(`bun run --cwd packages/runtime build:wasm`, local emcc 6.0.4), run as
`bun tmp/mf-local-probe.ts .../moogerfooger-mf-102.vdsp 4800` (0.02 V 220 Hz sine, default controls,
128-sample blocks) or `bun tmp/mf-wasm-only.ts ... 4800`. The TS numbers are `ReferenceRuntime` on
the first 256 samples. No npm-published package was re-run.

## Reproduction

At `7427847` (0.20.5 sources, before this repair):

```
wasm: 4800 samples peak=3.61e+3 wall=16.8s | ts: 256 samples peak=3.61e+3 iters/sample=1022.8 nonConv=255 wall=42.9s
```

This matches the coordinator's published-package measurement (3.61e+3 on WASM, 20 s; TS 3.61e+3,
1022.8, 255 non-converged).

## A. The 2x2 (which edit breaks MF-102)

Both edits of `6596230` were toggled independently in **both** consoles, the wasm rebuilt each time,
and the same probes run. "Cut-off edit" is `gds 1e-12 -> 0` in the cut-off branch; "saturation edit"
is the `+1e-12` removal in the saturation branch. Logs: `tmp/mf-variant-*.log`,
`tmp/pup-variant-*.log`, and `tmp/mf-negative.log` for both-on.

| cut-off edit | saturation edit | MF-102 WASM (4800 samples) | PUP TS 1 kHz 0.05 / 8 kHz 0.05 |
|---|---|---|---|
| off | off (0.20.4) | **peak 3.94e-1, 0.1 s** | 24.0 / 45.4 |
| **on** | off | **peak 3.61e+3, 17.0 s** | **2.0 / 2.0** |
| off | **on** | **peak 3.94e-1, 0.1 s** | 24.0 / 45.4 |
| **on** | **on** (0.20.5) | **peak 3.61e+3, 16.8 s** | **2.0 / 2.0** |

**The cut-off edit is the one that breaks MF-102.** The saturation edit is neutral to both circuits.
The cut-off floor alone both fixes PUP and keeps MF-102 playing; removing it fixes PUP and breaks
MF-102. The two requirements therefore cannot be met by a plain one-branch revert: the floor that
MF-102 needs is exactly the floor PUP must lose.

## B. Why: the operating-point branch, not the transient law

The failing node is reached through the **operating-point solve**. I instrumented the C++ build
(`Engine::iterate`, temporary `V2_MF_DEBUG`, removed) and printed the first sample's per-iteration
steps, the rows of nodes 51/91/29/82, and the operating-point seed. Sample 0:

Base (0.20.4, floors present) — first sample converges in **3 iterations** and plays:

```
  row51 x=-7.681628e+08 rhs=-7.374348e+03 [0:-9.60e-06 4:-2.97e-02 50:2.97e-02 51:9.60e-06]
  row91 x=8.987038e+00 rhs=-2.573203e-12 [0:-1.00e-12 1:-6.99e-02 85:1.29e-12 91:6.99e-02]
  row29 x=2.567255e+08 rhs=1.158345e+05 [0:-4.51e-04 4:2.97e-02 29:1.00e+02 44:-2.97e-02 45:-4.47e-13 62:-1.00e+02 78:-1.00e-09]
SAMPLE 0 used=3 conv=1 ...
```

Both edits (0.20.5) — the operating-point seed is a different branch, and the first sample never
converges:

```
  row51 x=0.000000e+00 rhs=0.000000e+00 [0:-9.60e-06 51:9.60e-06]
  row91 x=0.000000e+00 rhs=0.000000e+00 [91:1.00e-12]
  row29 x=0.000000e+00 rhs=0.000000e+00 [0:-4.51e-04 29:1.00e+02 62:-1.00e+02 78:-1.00e-09]
it=0 delta=1.040e+01 worst=114 ...
  row51 x=0.000000e+00 rhs=1.760722e-09 [0:-9.60e-06 4:-4.69e-09 34:-7.81e-05 50:4.69e-09 51:9.60e-06]
it=1 delta=4.295e+09 worst=68 ...
  row51 x=1.585811e-02 rhs=-4.297728e+23 [0:-9.60e-06 4:1.72e+23 34:-2.14e+24 50:-1.72e+23 51:9.60e-06]
```

What the rows say:

- **Node 91 is the first 4049 inverter output** (`g=85 d=91 s=1` p-channel and `s=0` n-channel, and
  it is the gate of the second inverter). Its only DC elements are FET channel terminals; there is
  no resistor on it. With the floor, the operating point puts the p-channel device in the triode
  region: row 91 has a real `6.99e-02 S` channel conductance, and the node sits at `8.987 V`.
  Without either floor, the continuation lands on the other comparator state: node 85 is high, both
  channel devices are off, and row 91 is `[91:1.00e-12]` — gmin and nothing else. **That is the node
  whose equation loses its only finite conductance**, and the lost term is the off-channel
  conditioning floor.
- **Node 51 is an OTA output** (`plus=34 minus=0 bias=50 vee=4 out=51`) with only a 100 pF capacitor
  to ground. At DC its row is the capacitor (open) and gmin; in the transient the capacitor
  companion is `9.60e-06 S`. On the failing branch the OTA's bias exponential is over-driven
  (`vBiasAcross ~ 2 V`, `gBias ~ e^80`): row 51 picks up `4:1.72e+23, 34:-2.14e+24, 50:-1.72e+23`
  and the RHS `-4.30e+23`. The linear solve sends node 51 to `5.95e+21 V`, and the sample burns all
  1024 iterations. This is the *symptom*, not the first cause: the cause is that the operating point
  selected the state in which the 4049 inverter is off and the OTA bias is driven.
- The floor's role is therefore a **continuation memory**, not a device parameter: its companion is
  `g*v = g*v0`, which holds the off channel's previous `vds` while the operating point walks. In
  the transient that memory is what made PUP's floating rail relax by 6/7; in the operating-point
  continuation it is what keeps the off 4049 nodes conditioned and the branch on the solution the
  published console played.

## C. Why the consoles disagreed before the fix

Same program, same device laws, both floors present, yet C++ plays and TS does not. The difference
is the **operating-point solve**:

```
TS after 1 sample:  operatingPointFailures = 1, node51 0, node91 0
C++ (0.20.4):       direct OP pass converges, node51 = -7.68e8, node91 = 8.987
```

The TS's operating point **fails all three passes** (direct, gmin stepping, source stepping) and
starts the run from zero state; the C++'s succeeds and lands on the numerically odd but playable
branch (`node 51 = -7.68e8`, an OTA output tied only by gmin at DC). A zero start then hits the OTA
bias exponential on the first sample and never converges. This is pre-existing (0.20.4 shows it) and
is not caused by the FET floors; it is only *exposed* by them: the C++ floor is what keeps its
operating point on the branch that plays.

I tested two concrete candidates for the pre-existing difference and **both were excluded**:

- Clearing the limiter histories before the C++ continuations (the TS does this; the C++ does not):
  the C++ still plays at `3.94e-1 / 0.1 s`.
- Seeding the C++ FET limiter history `vgs` to the threshold (the TS's per-stamp default; the C++
  defaults to 0): the C++ still plays at `3.94e-1 / 0.1 s`.

So the divergence is in the operating-point continuation itself (which pass succeeds, on which
branch), not in the transient device law or the limiter seed. I did not root-cause it further; the
shipping console is the WASM one and it is repaired.

## The repair

**Keep the 1e-12 S conditioning floor in the operating-point pass and nowhere else.** Both FET
branches now return the floor only when `dc` is true:

```ts
// cut-off
return { current: 0, gm: 0, gds: dc ? 1e-12 : 0 };
// saturation
gds: beta * drive * drive * lambda + (dc ? 1e-12 : 0),
```

and the same in `Engine.cpp` (`std::make_tuple(0.0, 0.0, dc ? 1e-12 : 0.0)`, `... lambda + (dc ?
1e-12 : 0.0)`). What the term represents: an **operating-point continuation conditioning term**,
the same role `gmin` stepping plays — it keeps the Jacobian defined on off/saturated channel nodes
while the continuation walks. It is not a datasheet conductance and it is not part of the
audio-path device law; in the transient the exact derivative is used, so the PUP mechanism cannot
return. No tolerance, iteration cap, per-packet option, or circuit-specific rule changed.

The regression test now pins both directions at stamp level
(`packages/runtime/tests/floating-rail-convergence.test.ts`, synthetic four-node matrix, no pedal
name):

- a cut-off FET stamps `±1e-12 S` and the previous-`vds` RHS in the DC pass, and **zero** in the
  transient;
- a saturated FET stamps the floor in the DC pass and **zero** in the transient while its channel
  current still drives the row.

The existing solver-level test (floating rail vs grounded rail, no iteration cost, same audio) is
unchanged and still passes.

## B (results after the repair)

MF-102, WASM console, this worktree's sources, commit `b88ad8f`:

```
wasm: 4800 samples peak=3.94e-1 wall=0.1s | ts: 256 samples peak=3.61e+3 iters/sample=1022.8 nonConv=255 wall=44.4s
```

- **WASM: peak 3.94e-1, 0.1 s — back to the 0.20.4 result (within the printed precision and well
  inside the 1 % requirement), no runaway.**
- **TS: still broken.** 3.61e+3 peak, 1022.8 iterations/sample, 255 of 256 non-converged, 44.4 s.
  This is the pre-existing operating-point failure in section C; the repair does not claim to fix it.

PUP phaser TS probe after the repair (`bun tmp/iter-probe.ts .../pup-6.vdsp`,
`tmp/pup-final2.log`):

```
hz=1000 amp=0      iters/sample=1.0 peak=4 nonConverged=0 outRms=9.800612e-4
hz=1000 amp=0.0005 iters/sample=2.0 peak=4 nonConverged=0 outRms=1.146456e-3
hz=1000 amp=0.005  iters/sample=2.0 peak=4 nonConverged=0 outRms=6.019221e-3
hz=1000 amp=0.05   iters/sample=2.0 peak=4 nonConverged=0 outRms=5.923614e-2
hz=1000 amp=0.2    iters/sample=2.0 peak=4 nonConverged=0 outRms=2.309807e-1
hz=100 amp=0.05    iters/sample=2.0 peak=4 nonConverged=0 outRms=4.471783e-2
hz=8000 amp=0.05   iters/sample=2.0 peak=4 nonConverged=0 outRms=4.672173e-2
```

Every driven row is 2.0 iterations/sample and every row's output is identical to the 0.20.5 table
at the printed 7 digits except `1 kHz amp 0`, which moved from `9.800610e-4` to `9.800612e-4`
(2e-9 relative, the operating point's conditioning floor seeding the LFO a few picovolts
differently). This is far below the four-significant-figure bar, and is stated rather than hidden.

## C (gates)

Run from the worktree root after the edits, each as `cmd > tmp/<log> 2>&1; echo exit=$?` (no pipe):

| command | exit | log |
|---|---|---|
| `bun run typecheck` | 0 | `tmp/typecheck-mf.log` |
| `bun test` | 0 | `tmp/test-mf.log` |

```
 2841 pass
 0 fail
 649373 expect() calls
Ran 2841 tests across 178 files. [158.69s]
```

The one added test is the stamp-level DC/transient split above; the file now has three tests. The
full suite includes the TypeScript/C++ parity tests (wasm built from this tree).

## D. Negative control

With the repair saved to `tmp/repair-current.patch`:

```
git apply -R tmp/repair-current.patch
bun run --cwd packages/runtime build:wasm      # exit 0
bun tmp/mf-wasm-only.ts .../moogerfooger-mf-102.vdsp 4800
```

Result (`tmp/mf-negative.log`):

```
wasm: 4800 samples peak=3.61e+3 wall=17.0s
```

Reverting the repair restores the failure. Re-applying the patch and rebuilding gives
`3.94e-1 / 0.1 s` again (`tmp/mf-final2.log`).

## E. What I did not verify

- **The coordinator's npm-package probe was not re-run.** Every MF-102 claim here is a local WASM
  build from this worktree's sources, as required; the published 0.20.5 package was not installed.
- **The private 142-packet corpus was not run.** The full in-repo suite (2841 tests) passes, but the
  DC-only floor changes every FET circuit's operating-point conditioning, and its corpus-wide effect
  is not measured here.
- **No browser or phone measurement; no hardware-ratchet run; no CI-emcc byte-identity check.**
  The local wasm is emcc 6.0.4.
- **The TS console's MF-102 failure is reported, not fixed.** The operating-point divergence is
  observed (TS fails its OP and starts from zero; C++ succeeds on a branch), but the exact cause was
  not found; clearing limiter histories and seeding FET thresholds were tested and excluded.
- **The 2e-9 shift on PUP's silence row** is the only output change I measured; other circuits with
  a floating off-FET node could see a similarly tiny operating-point seed change without a transient
  iteration cost.

## Files changed

- `packages/runtime/src/reference-runtime.ts` — DC-only conditioning floor in the cut-off and
  saturation branches; exact derivative in the transient; comments carry the evidence.
- `packages/runtime/src/cpp/Engine.cpp` — the same split.
- `packages/runtime/tests/floating-rail-convergence.test.ts` — the stamp-level DC/transient test and
  the operating-point-failure assertion on the existing synthetic solver test.
