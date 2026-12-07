# NE555 timer model: report

Worktree `/home/joseph/projects/VesselDSP/core/ne555-model`, branch `indiejoseph/ne555-model`, base `65aafa7`.
Task `task_b9af5c2aa633`, dispatch `ctx_8c4897255340`. Nothing pushed, no PR, no version bump, no publish, no merge.

## What changed

A new operator `timer-555` (the runtime-gate `ask` was approved, then a second `ask` approved decision A below).

| Area | Change |
|---|---|
| `packages/compiler/src/part-catalog.ts` | Registry entry `NE555` plus the TI orderable names NE555D, DR, DR1G4, DRG4, P, PE4, PS, PSR, PW, PWR. Every number carries its Table 5.5 row in a comment. |
| `packages/compiler/src/ne555.ts` (new) | Pin resolution by whole role token or package pin number, CONT wiring (driven / divider tap / named refusal), astable discharge phase, the dwell warning. |
| `packages/compiler/src/{types,device-laws,lower,compile,partition,stamp-partition,sparse-schedule}.ts` | Law and stamp types, law resolution, lowering (1 state slot), the typed `timer-dwell-below-datasheet-floor` warning, partition tables. |
| `packages/compiler/src/fixtures/circuits.ts` | `ne555Timer(options)` fixture builder. |
| `packages/runtime/src/reference-runtime.ts` | `timer-555` in `IMPLEMENTED_OPERATORS` and `applyStamp`. |
| `packages/runtime/src/cpp/{Engine.cpp,ProgramJson.cpp,include/v2/Program.h}` | The same operator on the C++/WASM console (kind, fields, supported-operator list, sparsity pattern, `applyStamp`). |
| Tests | `packages/compiler/tests/ne555.test.ts` (19), `packages/runtime/tests/ne555.test.ts` (20 incl. 4 wasm parity). |

CLAUDE.md and AGENTS.md (identical) contain **no test-naming rule**; I followed the existing `<topic>.test.ts` convention. Bun was used throughout.

Model: comparator pair + latch + discharge switch + output stage, general. RESET > TRIG > THRES priority. Thresholds are 2/3 and 1/3 of the **solved** VCC-to-GND voltage when CONT is open or only capacitor-loaded, or the solved CONT node voltage when a source holds it. Nothing reads a circuit name, description or property prose.

## Datasheet citations

Primary: TI **SLFS022K** (NA555/NE555/SA555/SE555, Sept 1973, revised March 2026). TI serves the latest revision for any revision letter; Rev I (SLFS022I) was fetched from the Wayback Machine as a cross-check.

| Fact | Where |
|---|---|
| Pin table: 1 GND, 2 TRIG, 3 OUT, 4 RESET, 5 CONT, 6 THRES, 7 DISCH, 8 VCC | Table 4-1, p.3 |
| THRES > CONT resets, TRIG < 1/2 CONT sets | Table 4-1 |
| RESET overrides TRIG overrides THRES | Table 6-1 p.13, Figure 6-1 note p.10 |
| CONT open = 2/3 VCC (10 V at 15 V, 3.3 V at 5 V typ) | Table 5.5 "CONT voltage (open circuit)", p.6; divider taps labelled in section 6.2 |
| RESET level 0.7 V typ | Table 5.5 "RESET voltage level" |
| OUT high: 13.3 V at IOH -100 mA, 12.5 V at -200 mA (VCC 15 V) | Table 5.5 "High-level output voltage"; unique line = 0.9 V behind 8 ohm |
| OUT low: 0.1 V at 10 mA, 0.4 V at 50 mA (VCC 15 V) | Table 5.5 "Low-level output voltage"; line = 0.025 V + 7.5 ohm |
| DISCH on: 0.15 V at 8 mA (VCC 5 V) | Table 5.5 "DISCH switch on-state voltage" = 18.75 ohm |
| Timing floor 10 us | Section 6.1 "10 us to hours"; section 6.3.1 comparator storage time |
| Astable tH = 0.693 (RA+RB) C, tL = 0.693 RB C | Section 6.3.2 |
| Output-stage topology (emitter-follower high side) | **TI LM555, SNAS548D (Rev D, Jan 2015), page 1 "Schematic Diagram", Q27/Q28 with Q26 as sink.** A sibling bipolar 555 its datasheet calls a direct replacement for SE555/NE555 (section 7.3.1), **not the NE555 die**. SLFS022K draws OUT only as a buffer symbol (Figure 6-1) and an "Output Drive Stage" block (section 6.2). The NE555's own internal schematic was not reachable (ST and Diodes returned 404, onsemi returned HTML). So for the NE555 the source-only high state is a topology assumption adopted on sibling-part evidence. |

Registered: NE555 and the ten orderable names above. **Not registered on purpose:** TLC555, LMC555, ICM7555 (CMOS, different die; SLFS022K itself says "consider the TLC555 CMOS Timer instead", section 6.3.2), NE555N (not in the TI packaging addendum), NA555/SA555/SE555 (other grades, not asked for). A CMOS part refuses at `device-laws` (shown by the test).

## Sub-sample decision (stated plainly)

**Chosen: a typed limitation, no event reconstruction.** Not silence, not a fudge.

- The latch is committed **once per solver step** from the previous step's converged pin voltages and held for the whole step. At factor 1 on the default (Lobatto) path that is once per host sample even though Lobatto solves two stages. At factor 2 and above it is once per sub-step.
- The discharge switch and OUT cannot change inside a step. A comparator crossing during step n takes effect at the start of step n+1, so every flip lands on a step boundary, never before.
- A phase shorter than one step is held for a whole step. At 48 kHz the step is 20.8 us at factor 1, 10.4 us at 2 and 5.2 us at 4. For a pulse of 0.69 us (below) the sampling pulse is one whole step: 30 times too wide at factor 1, 7.5 times at factor 4. The cap then overshoots below 1/3 VCC and the period is wrong.
- The Program has no sample rate, so the compiler cannot compare a phase to a step. It compares to the datasheet's own floor instead: warning `timer-dwell-below-datasheet-floor` (typed fields `device`, `dwellSeconds`, `floorSeconds`), emitted when the astable's tL = ln2 x RB x C is below 10 us.
- **Known gap:** a phase between 10 us and one solver step is quantised to whole steps with **no diagnostic at all**. I had a runtime counter for it in state slot 2 and removed it, because no public accessor reads state on the TS console, so it could not be reported. The measured errors below are the only statement of that gap.
- Measured consequence on the clean astable, 100 nF with RA = RB = 10 kohm (period 99.8 samples, the datasheet equation): factor 1 trapezoid 104.0 (+4.0 %), factor 1 default Lobatto 101.5 (+1.7 %), factor 4 100.0 (-0.15 %). Late by 4.19 steps at factor 1 and 0.75 steps at factor 4 (the resolution test); never early.

## Acceptance 1: gates

Final run on the exact tree committed (stale comment fixed, no scratch export under the repo), from the worktree root, log `tmp/gate3.log`:

| Command | Result |
|---|---|
| `bun run typecheck` (root plus control-ui, visual-effects, amp, cabinet, compiler, runtime, chain, player) | **exit 0** |
| `bun run lint` (`biome lint --diagnostic-level=error .`) | `Checked 724 files`, **`Found 101 errors`**, exit 1, **identical to the base commit** (below); none in a file I touched |
| `bun test --reporter=junit --reporter-outfile=tmp/junit3.xml` | runner's own line: **`3061 pass`, `1 fail`, `Ran 3062 tests across 190 files. [582.26s]`**, exit 1 |

The 3062 include my 39 new tests (compiler 19, runtime 20). The one failure is `release metadata > pins the current package release and changelog entry` in `tests/package.test.ts`, which **also fails on the base commit** (below).

Per package, from the runner's own JUnit report of that run:

| Package | Tests | Pass | Fail | Skip |
|---|---|---|---|---|
| `packages/compiler` | 1031 | 1031 | 0 | 0 |
| `packages/runtime` | 738 | 738 | 0 | 0 |
| `packages/core` | 15 | 15 | 0 | 0 |
| `tests/` (incl. `tests/chain`, the chain suite) | 1278 | 1277 | 1 | 0 |

The wasm-dependent tests ran, not skipped, because the locally built wasm was present (0 skips).

Base commit `65aafa7`, exported with `git archive` into a scratch directory (shared git metadata untouched), `bun install`:

- `biome lint --diagnostic-level=error .`: **Found 101 errors** on 721 files. Mine: 724 files (the three new ones), the same **101** errors, none in a file I touched (they are `docs/public/vendor/three/...` and `docs/spikes/latency/*.ts`).
- `bun test tests/package.test.ts`: 24 pass, 1 fail, `release metadata > pins the current package release and changelog entry`. The same single failure on my tree. I did not bump a version.

Lesson recorded: an export of the repo left under `tmp/` is discovered by `bun test` from the root and doubled the first post-change totals (6086 tests / 378 files, 10 failures, 9 of them in the export, which has no wasm). That was my scratch, not a regression, and the final run below has no such directory.

"No existing compiled Program changed": I compiled **214 circuits** (210 exported fixture strings and the 4 `.vdsp` files under `tests/fixtures`) with `{registry: pedalPartCatalog, ambientTemperatureC: 22}` on the base export and on my tree and compared status, SHA-256 of `emit(program).text` and warning codes. 162 compile `ok`. **Zero rows differ.**

## Acceptance 2: minimal astable (RESET high, CONT open)

`packages/runtime/tests/ne555.test.ts`, TS console pinned to the trapezoid, 48 kHz, 9 V, RA = RB = 10 kohm. Expected value is computed in the test from the datasheet equation, period = ln2 (RA + 2 RB) C. Tolerance fixed before running: **1.5 %** at 1000 steps per period or more (the error bound is about 4 steps per period from the once-per-step latch plus the trapezoid's first step after a switch, allowed up to 6, so 0.6 % at 1000 steps). **Settle criterion:** the first 3 rising edges are dropped (the capacitor starts at 0 V and must climb to 2/3 VCC, so the first high phase is longer); the window is at least 30 further periods.

| Case | Expected | Measured | Error | Window |
|---|---|---|---|---|
| C = 1 uF | 20.794 ms | 20.906 ms | +0.538 % | 30 periods, 34935 samples |
| C = 2.2 uF | 45.748 ms | 45.917 ms | +0.369 % | 30 periods, 76857 samples |
| LFO, 47 kohm / 47 kohm, 4.7 uF | 2.1770 Hz | 2.1758 Hz | -0.05 % | 11 periods, 352780 samples |
| about 1 kHz, 47 kohm / 47 kohm, 10 nF, factor 4 | 1023.19 Hz | 1018.57 Hz | -0.45 % | 56 periods, 2815 samples |

Also tested: the period does not depend on the supply (5 V and 15 V both within 1.5 %), because the thresholds are fractions of the solved supply. The 1 kHz case has tL = 0.33 ms, above the 10 us floor, and compiles with no dwell warning.

## Acceptance 3: controls both ways

- **RESET low** (held at 0 V): output max under 0.5 V and 0 rising edges in 20 periods. **Control** (RESET at VCC): output reaches above 6 V and at least 15 edges. Released at half time: no edge before, at least 7 after.
- **Wrong capacitor:** 2.2 uF over 1 uF gives a period ratio of 2.2 within 1.5 %. Negative control: the 2.2 uF circuit checked against the 1 uF equation is more than 15 % off, so the checks could not have passed by being loose.
- **CONT, source-driven both directions:** CONT = 5 V of 9 V: expected 16.642 ms (charge from CONT/2 to CONT toward VCC through RA+RB, plus ln2 RB C), measured 16.750 ms (+0.65 %); the open-CONT equation would give 20.794 ms, more than 10 % off (negative control). CONT = 7.5 V moves the period the other way (longer than open) and matches. A capacitor on CONT gives the same period as open.
- **Output stage, reusable, names no circuit** (decision A, below): a 10 kohm pull-up OUT to VCC lifts a high pin above 8.95 V while a pin with no pull-up never exceeds 8.15 V; the low level with the pull-up is **31.725 mV measured against 31.726 mV expected** (divider of the pull-up against the 0.025 V + 7.5 ohm sink rows; unloaded 25.000 mV). A diode-plus-resistor pull-up gives the same high level and a low level within the bounds. **Run against the pre-change symmetric model, 2 of these 3 tests fail** (pin 8.100 V, needed above 8.95 V) while the low-level test passes under both, which is the point.
- **Two-console parity, TS against wasm, default integrator, no pin:** factor 1: 473 against 473 rising edges, max sample difference 0.00e+0 V; factor 4: 480 against 480, 0.00e+0 V; with a pull-up on OUT: 473 against 473, 0.00e+0 V. Negative control (wasm of a 220 nF circuit against TS of 100 nF) differs by more than 1 V.
- **Not tested:** an odd latch state index. The latch is one slot read as `>= 0.5`, so the operating-point perturbation (5e-6 x n on even slots) cannot move it for any parity; the chip lowers before passives, so a fixture could not force an odd index without a second chip. The even case is the perturbed one and is covered.

## Decision A: OUT high state sources only (asked, approved with conditions)

First version: OUT was a symmetric Norton source (8.1 V behind 8 ohm), which sinks as well as sources. That made Half-a-Bitcrusher's J112 output a **perfect 1 kHz sine** (residual 0.0000 V in all six runs): the trace showed Vgs at +9 to +10 mV, so the J112 was never cut off, because Q1 (2N3906 PNP, emitter on +9 V) takes base current through R3 into 555 OUT and the model absorbed it, leaving Q1 on in both states (collector 8.9 V whether OUT was 8.098 V or 0.026 V). A bipolar totem pole's emitter-follower high side cannot sink that. After the coordinator's decision A the high state is a 1 pS floor with no current when the pin is at or above the high level; the low state is unchanged (sinks through the Table 5.5 sink rows). An external source that pulls the pin higher simply moves it there: no clamp or diode is added, since no datasheet shown has one.

**Known cost, named in the law's doc:** a piecewise switch on the previous Newton iterate's pin voltage.

| Mean Newton iterations per host sample (peak) | Factor | Before | After |
|---|---|---|---|
| Half-a-Bitcrusher, RATE 0.5 | 1 | 3.750 (5) | 9.500 (20) |
| Half-a-Bitcrusher, RATE 0.5 | 4 | 7.767 (5) | 14.167 (20) |
| Plain astable, 100 nF | 1 | 2.020 (3) | 2.039 (5) |
| Plain astable, 100 nF | 4 | 4.060 (2) | 4.120 (3) |

At RATE 1.0 the after-cost is 16.5 at factor 1 and 36.0 at factor 4 (peak 20 to 21 against a cap of 1024); the before cost at that rate was not measured. Held / unconverged-sample telemetry on every Half-a-Bitcrusher run: nonConverged 0, stalled 0, solvedButFlagged 0, nonFinite 0, operating-point failures 0, Newton-exhausted 0. Not smoothed or optimised, per the condition.

## Acceptance 4: Half-a-Bitcrusher

Source: `/home/joseph/orca/workspaces/workbench/board-ingestion/docs/community_boards/halfabitcrusher/halfabitcrusher.vdsp` (read only, copied to scratch).

**Entry used.** The brief's `packages/player/src/engine/compile-circuit.ts` does not exist in core; the website's is a one-line wrapper in the website repo. I called core's own `compile(source, { registry: pedalPartCatalog, ambientTemperatureC: 22 })` from `@vessel-dsp/compiler`: `pedalPartCatalog` is the registry, and 22 is the website's `DEFAULT_ROOM_TEMPERATURE_C`.

**Result: `status: "ok"`.** The `timer-555` stamp is lowered for U2 with CONT open (divider tap). Warnings: the typed `timer-dwell-below-datasheet-floor` for U2 (dwell **0.693 us** against the **10 us** floor), plus the existing generic notices `throw-or-winding-unwired` (SW_BYPASS_LED), `fet-law-default-parameters`, `diode-law-default-parameters`, `material-default-silicon`, `opamp-law-default-parameters`, `opamp-gain-bandwidth-default`.

**Renders.** `ReferenceRuntime.prepare(48000, { oversample })` with every other option at its default (Newton cap 1024, default input source), Bypass at its default (engaged), input a **1 kHz sine, 0.2 V peak, 1.0 s**, RATE 0.25 / 0.5 / 1.0, factor 1 (the default integrator resolves to Lobatto) and factor 4 (the highest the chooser offers; its candidates are 4 and 2). **Settle:** the first 0.1 s is discarded and the next 0.9 s (900 periods of the input) is analysed. The residual is the same in the first and second half of every window, so it had settled. The clock is read from the 555 OUT node **at solver-step resolution** (the per-step method wrapped in a scratch script; no engine change).

| Factor | RATE | 555 clock | Period (steps) | OUT high | J112 output residual after removing the 1 kHz fundamental | 1 kHz fundamental | rms (AC) |
|---|---|---|---|---|---|---|---|
| 1 | 0.25 | 9.60 kHz | 5.00 | 0.800 | 23.6 mV | 0.1944 V | 0.1395 V |
| 1 | 0.5 | 12.00 kHz | 4.00 | 0.750 | 17.8 mV | 0.1967 V | 0.1402 V |
| 1 | 1.0 | 24.00 kHz | 2.00 | 0.500 | 5.1 mV | 0.1996 V | 0.1412 V |
| 4 | 0.25 | 9.14 kHz | 21.00 | 0.952 | 24.1 mV | 0.1970 V | 0.1414 V |
| 4 | 0.5 | 12.80 kHz | 15.00 | 0.933 | 15.5 mV | 0.1985 V | 0.1412 V |
| 4 | 1.0 | 48.00 kHz | 4.00 | 0.500 | 0.0 mV | 0.1999 V | 0.1414 V |

**Is the J112 output a stair-stepped copy?** Yes on 5 of 6 runs, with the caveat below; it is clean at factor 4, RATE 1.0. Mechanism evidence: the J112 drain node moves **3.4 mV per solver step while OUT is high** (hold) against **94.3 mV per step while OUT is low** (track) at factor 1, RATE 0.25. The hold is not flat: it still moves 1.0 to 3.4 mV per step, which comes from the generic JFET and op-amp parameters (the default-parameter warnings above), not investigated. Output mean 4.5000 V (the circuit's own bias).

**Quote the instrument, and what it says about the clock.** The clock is step-limited. At RATE 1.0 it sits exactly at the step limit (period 2 steps at factor 1 = 24.00 kHz, 4 steps at factor 4 = 48.00 kHz). The hand estimates in the brief (about 13.6 kHz at 10 kohm, 25.9 kHz at 5 kohm, 253 kHz at 0 ohm) are not measurements and were not compared like for like, because which RATE position is which resistance depends on the pot taper, which I did not extract. What can be said: the real pedal's low phase is about 0.69 us and the model holds it for one whole step, so **the model does not reproduce the real clock or the real sampling-pulse width on this pedal**. That is the typed warning on U2, and it is the measured result, not a defect to tune away.

**Console the player runs:** TS against the real wasm on this packet, RATE 0.5, 1 s: max difference **2.58e-13 V** at factor 1 and **1.24e-14 V** at factor 4.

## Acceptance 5: ngspice parity

ngspice-46 is installed (`~/.local/bin/ngspice`). **No parity tooling in this repo can run a 555 reference:** nothing in core translates a `.vdsp` containing an IC into a SPICE reference (an IC has no SPICE model), and the SPICE-parity scripts live in the workbench repo, which I did not touch or run. So I wrote a **behavioural subcircuit by hand** (scratch, deleted): ideal comparator switches against 2/3 and 1/3 of VCC, a capacitor-held latch, OUT 8.1 V / 0.025 V, discharge 18.75 ohm, RA = RB = 10 kohm.

| C | ngspice behavioural period | Datasheet equation | Difference | My engine, factor 4 |
|---|---|---|---|---|
| 100 nF | 2.0836 ms | 2.0794 ms | +0.20 % | 2083.3 us |
| 220 nF | 4.5839 ms | 4.5748 ms | +0.20 % | not run |

**Limits, stated so no parity is claimed:** the reference is written by me from the same datasheet equations, so it checks the solver's integration and step resolution, not the real chip; no hardware reference exists; the comparison was only on the clean astable, not the Half-a-Bitcrusher and not the sub-step region. The +0.20 % is the discharge on-resistance and the latch capacitor's delay in the reference.

## Not measured

- Any real hardware. The evidence ceiling stays: agreement with equations and a hand-written SPICE behaviour, never the real part.
- The real J112, TL072 and 2N3906: the Half-a-Bitcrusher uses generic default parameters (the warnings above), so the hold droop and the track settling are unvalidated.
- The real NE555's high level at the milliamp loads a pedal draws: the table has no row below 100 mA and Figure 5-4 (a plot) shows a larger drop than the 0.9 V fit, so the model's high level is above the part's by a few tenths of a volt.
- That the NE555's high state cannot sink current: cited from the LM555's schematic, not the NE555's.
- The 5 V Table 5.5 output rows (not interpolated in; a 5 V pedal sees a lower low-side resistance than the table's own 5 V rows give), the THRES, TRIG, RESET and DISCH off-state currents, and the 100 ns rise and fall times: not modelled.
- Whether a footswitch position other than the default changes the Half-a-Bitcrusher output: an early probe with `setControl("Bypass", 1)` returned the same output as the default; I did not investigate that control's semantics (it is a latch-backed selector) and rendered only the default (engaged) state.
- Spectrum, aliasing content and listening quality; only a 1 kHz, 0.2 V input and 1 s per case.
- The browser worklet path and the **published** wasm bytes. I built wasm locally from the modified C++ for parity only (gitignored, not committed; it is still in `packages/runtime/src/wasm/`). The engine-shift gate on published bytes is the coordinator's.
- A phase between 10 us and one solver step: no diagnostic (see the sub-sample decision).

## Other discrepancies and decisions

1. **The CONT divider's resistance is not in SLFS022K** (Figure 6-1 draws three unlabelled resistors; the same in Rev I and the LM555). Condition 1's "resistor on CONTROL" cannot be honoured numerically: a CONT pin loaded by anything other than a source or a capacitor is a **named refusal** (`ic-not-executed`, reason `per-circuit-model-value-unresolved`), the chip compiles `open`, never defaulted. "5 k" is nowhere in the datasheet and is not assumed. Tested.
2. The output-stage fit is the unique Thevenin through two Table 5.5 rows each side, extrapolated below 100 mA (high) and not followed above 50 mA (low). This deviates from "do not fit beyond the table" in the literal sense, and is flagged in the registry comment.
3. The source-only high state is a topology assumption for the NE555 (citation above).
4. The `tmp/` scratch is deleted except this report.

## Acceptance evidence commands

Run from the worktree root:

- `bun run typecheck`, `bun run lint`, `bun test --reporter=junit --reporter-outfile=tmp/junit3.xml` (log `tmp/gate3.log`)
- `bun test packages/compiler/tests/ne555.test.ts packages/runtime/tests/ne555.test.ts`: 39 pass, 0 fail
- scratch scripts (deleted): the six renders and the cost table, `tmp/hash-all.ts` base-versus-mine, the ngspice netlists.
