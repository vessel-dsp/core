# Task 2 report — CD4069 N-channel values in the engine (N-channel only, unpublished)

> The CD4069 N-channel values, released in compiler 0.23.5. Sourcing is in `cmos-fet-law-report.md`. Moved here on 2026-12-05 from a worker worktree's gitignored `tmp/`; the logs, scripts and downloads it cites under `tmp/` are not committed.

- **Date**: 2026-11-29
- **Branch / commit**: `indiejoseph/cmos-fet-turn-on` at `11c4562804479c32d71984145b60f94e361d8953` (one commit; base `6993b27`).
- **Circuit**: `$PUP = /tmp/claude-1000/-home-joseph-orca-workspaces-workbench-nonlinear-subspace/8bb36a76-a022-48eb-aa77-e1a9b9e1e7a0/scratchpad/dispatch-cmos/pup-6.vdsp` (read-only).
- **Basis**: owner ruling 2026-11-28 "Admit Dylan's chart now"; prefers the gradual turn-on (C = `plot-soft`). Values exactly `thresholdVolts 1.43`, `transconductance 1.45e-3`, `subthresholdVolts 0.10254`, N-channel only.

## 1. What changed

One commit, nine files, under `packages/compiler` and one runtime test:

- `packages/compiler/src/types.ts` — the `inverter` law gains optional `nThresholdVolts`, `nTransconductance`, `nSubthresholdVolts`. Absent fields keep the shared values, so every existing inverter entry is unchanged.
- `packages/compiler/src/lower.ts` — the NMOS `fet` stamp reads the N overrides with the shared values as fallback; the PMOS stamp is untouched (`thresholdVolts`/`transconductance` shared, `subthresholdVolts: 0`).
- `packages/compiler/src/device-laws.ts` — the inverter resolution passes the N overrides through. The pre-merge device parameters are kept so a document that states `thresholdVolts`/`transconductance`/`subthresholdVolts` itself still applies to both channels, as before.
- `packages/compiler/src/part-catalog.ts` — `cmosHexInverterEntry` sets the P-channel constants (1.5 V, 5e-3, hard cutoff) and the N overrides from the record. It now requires all three N parameters; `citedParams` is the three N parameters the record states.
- `packages/compiler/src/registry-data/mosfet.ts` — the CD4069UBE/CD4069 record carries the three N-channel values with the chart citation and the owner ruling. The P-channel RCA citation is in the record `note`; the record's own parameters are the N-channel values.
- Tests: `registry-data.test.ts`, `device-laws.test.ts`, `lower.test.ts` updated; `packages/runtime/tests/softplus-cross-console.test.ts` added.
- No change to `packages/runtime/src`, `Program.h`, `ProgramJson.cpp`, the `fet` stamp shape, version, CHANGELOG, or release record.

### Record basis: `community` / `published-measurement`

The loader's existing categories are `datasheet`, `derived`, `manufacturer-model`, `measured`, `community`. The chart is a published bench measurement by a named author, so `community` with `sourceKind: "published-measurement"` is the truthful fit; the author is recorded as `dylan159 (freestompboxes.org forum handle; legal name not published)`, not as a legal name and not as the literal string "forum". The `source` carries the URL, the verbatim post text, the by-eye conditions (±0.05 V, ±0.1 mS, no axis titles, VDS not stated), the per-parameter derivation, and the owner ruling. `subthresholdVolts` is a one-parameter softplus fit to the same measurement, and its `source` says "Derived (not printed)" — the `community` basis describes the underlying measurement, the same way the existing NKT275 record carries derived IS/hFE values under `community`.

The P-channel's RCA CMS-272 citation (owner ruling 2026-11-27) remains in the record `note`, with the printed p4 sentence and the mirror URL/sha256. It is not a parameter of the record because the record's parameters are the N-channel values; the catalog entry's comment points at the note. The owner's N-channel values supersede the RCA 1.5 V for the N-channel only.

## 2. Measurement A — instrument on `$PUP`, compiled, no in-memory patch

Commands (run from the worktree):

```
bun tmp/instrument/record-drive.ts "$PUP"          # exit 0
bun tmp/task2/measure-compiled.ts "$PUP"           # exit 0
```

`record-drive.ts` compiles the circuit with `pedalPartCatalog`, runs 8 s settle + 4 s record at 48 kHz with a 700 Hz 0.05 V input at BIAS 0/0.05/0.10/0.15/0.20, and records the six NMOS `Vgs`/`Vds` from the solved node voltages after every sample. `measure-compiled.ts` compiles again, reads the N stamp parameters from the program (no patch), and classifies the recorded samples with those actual values. The compiled N stamps printed:

```
vth: 1.43, beta: 0.00145, sub: 0.10254   (all six)
```

| BIAS | open % | high % | in-band % | low % | centre Vgs | centre R | Task 1 plot-soft band % | difference |
|---|---|---|---|---|---|---|---|---|
| 0.00 | 0.0 | 0.0 | **100.0** | 0.0 | 1.546 | 2377 Ω | 99.7 | +0.3 |
| 0.05 | 3.4 | 6.1 | **90.6** | 0.0 | 1.467 | 3776 Ω | 88.9 | +1.7 |
| 0.10 | 14.1 | 15.6 | **70.3** | 0.0 | 1.388 | 6592 Ω | 68.9 | +1.4 |
| 0.15 | 27.3 | 20.1 | **52.5** | 0.0 | 1.310 | 12471 Ω | 51.2 | +1.3 |
| 0.20 | 46.0 | 16.7 | **37.3** | 0.0 | 1.232 | 24903 Ω | 36.3 | +1.0 |

**Result:** two rows are within 1 percentage point (0.00, 0.20); the middle three are 1.3–1.7 points outside. **Explanation, not a law difference:** the Task 1 `plot-soft` rows were a replay on the *shipped-law* drive recording; the compiled softplus FET changes the drain-to-gate feedback through the 2.2 MΩ R9, so the gate waveform moves by at most 0.01395 V (RMS 0.0038–0.0048 V across the five biases) and the fractions shift at the band edges. Task 1's full-runtime validation at BIAS 0 already showed 100.0 % in-band against the 99.7 % replay, matching the compiled value here; the same self-consistent drive shift explains the other rows. The N stamp values are exactly the admitted ones, and the centre R at BIAS 0 is 2377 Ω against the 2.2 kΩ design centre.

The per-bias max/RMS `|ΔVgs|` between the shipped-law recording and the compiled recording:

| BIAS | max abs ΔVgs | RMS ΔVgs |
|---|---|---|
| 0.00 | 0.013950 V | 0.004746 V |
| 0.05 | 0.013951 V | 0.004815 V |
| 0.10 | 0.013947 V | 0.004480 V |
| 0.15 | 0.013942 V | 0.004214 V |
| 0.20 | 0.013938 V | 0.003813 V |

## 3. Measurement B — Newton iterations and cross-console RMS

Command:

```
bun tmp/task2/measure-b.ts "$PUP"                  # exit 0
```

Each input: 0.5 s settle + 1 s measured at 48 kHz, BIAS 0.10, 0.05 V peak. The TS column is `ReferenceRuntime`; the WASM column is the worktree-built C++ console, with **one `processBlock` call per array** (the same call shape as the existing cross-console tests). Iterations are the delta of `totalIterations / samples` over the measured second.

| tone | TS iter/sample | TS RMS (V) | WASM iter/sample | WASM RMS (V) | relative RMS |
|---|---|---|---|---|---|
| 1 kHz | 2.069 | 0.04042166 | 2.069 | 0.04042166 | 1.990e-7 |
| 8 kHz | 2.754 | 0.05381816 | 2.754 | 0.05381816 | 5.488e-8 |

**Result:** the two consoles agree to 7 significant figures in output RMS (relative RMS 2.0e-7 and 5.5e-8) and to 3 decimal places in iterations per sample. The softplus N stamp costs about 0.72 iterations/sample at 8 kHz on this circuit (2.754 vs 2.03 for the shipped hard-cutoff law), with zero non-converged samples.

**Call-shape observation (not a FET-law difference):** a 128-sample `processBlock` loop on the same program differs from the TS reference by 2.85 % RMS at 1 kHz (2.853e-2), and other block sizes differ by up to 1.32 (block 16384). The one-block call matches to 2e-7. This is the C++ block-boundary behaviour on this LFO circuit, not the FET values; the coordinator's engine-shift gate should keep its existing call shape and compare before/after on the same shape. The new cross-console test uses the one-block shape, like the existing parity tests.

## 4. Measurement C — byte identity of untouched inverter ids

The "before" capture was taken **before any edit** (`tmp/task2/capture-before.ts`, exit 0), then the same script after the edit (`tmp/task2/capture-after.ts`, exit 0). Both compile a synthetic `floatingSupplyInverter` document with one inverter section and derive the part id; 4-terminal ids use the 4-terminal document, the 2-terminal `_SUB` ids use a 2-terminal document. The program is stringified with a BigInt replacer and sha256'd.

```
python3 tmp/task2/compare-hashes.py    # exit 0, prints ALL EQUAL
```

All 19 untouched ids are unchanged:

| group | ids | before = after |
|---|---|---|
| 4-terminal | 4007, MC14069UB, MC14069UBP, 74HCU04, 74HCU04N, CD4009, CD4009UBE, MC14009UB, MC14009UBP, CD4007, CD4007UB, CD4007UBE, MC14007UB, UNREGISTERED_INVERTER | `9524e6c87f1d40242e6c1f6d38bbabe691a90b79dbbfbcaca2a51d0006b1925b` |
| 2-terminal (`_SUB` / CD4049) | CD4049, CD4049UBE, CD4069UBE_SUB, CD4069_SUB, CD4069UBE_SUB_GATE | `c8e14b675b77b49801b2e11cceb13906b96ae38feb575d9560b88e14dec3cd30` |

The CD4069/CD4069UBE entry is the only one that changes; the `UNREGISTERED_INVERTER` (class default 2 V / 5e-3 / hard cutoff) is unchanged. The new lowering test also asserts the MC14069UB package still lowers to 2.0 / 0.005 / 0 on both channels.

## 5. Measurement D — install, typecheck, WASM, build, full test

Each command's exit code was captured directly (no pipe):

| command | exit | evidence |
|---|---|---|
| `bun install --frozen-lockfile` | 0 | `tmp/task2/bun-install.log` ("5 packages installed") |
| `bun run typecheck` | 0 | `tmp/task2/typecheck.log` (all nine package typechecks) |
| `bun run --cwd packages/runtime build:wasm` | 0 | `tmp/task2/final-build-wasm.log` ("Build successful") |
| `bun run build` | 0 | `tmp/task2/build.log` ("dist entrypoints ok") |
| `bun test` | 0 | `tmp/task2/final-bun-test.log` |

Full `bun test` summary line:

```
2846 pass
0 fail
649560 expect() calls
Ran 2846 tests across 179 files. [155.88s]
```

The targeted compiler/runtime run (before the full suite) was `1617 pass, 0 fail` at exit 0 (`tmp/task2/compiler-runtime-tests.log`).

## 6. Softplus branch vs the `dc ? 1e-12 : 0` conditioning term

Code citations:

- TS: `packages/runtime/src/reference-runtime.ts:7922-7976` (cutoff/softplus) and `:8001-8005` (saturation gds).
- C++: `packages/runtime/src/cpp/Engine.cpp:4066-4103` (`forward`), same branch structure.

With `subthresholdVolts > 0` and `Vgs` far below threshold:

1. `driveRaw = Vgs − Vth` is negative; the softplus branch does **not** take the hard-cutoff return. It computes `drive = S·ln(1 + exp(driveRaw/S))` (guarded at |x| > 40), which is small but positive.
2. If `Vds < drive` (triode), the current is `β·Vds·(2·drive − Vds)` and `gds = 2β(drive − Vds)` in **both** the operating-point and transient passes; the `dc` flag has no effect in this branch.
3. If `Vds ≥ drive` (saturation), the current is `β·drive²` and `gds = β·drive²·λ + (dc ? 1e-12 : 0)`. With `λ = 0` the operating point gets the 1e-12 S conditioning floor and the transient gets 0. The cutoff branch's own `dc ? 1e-12 : 0` is skipped for a softplus device; the saturation floor is not.
4. The P stamp keeps `subthresholdVolts = 0`, so far below threshold it takes the hard-cutoff return `(0, 0, dc ? 1e-12 : 0)` in both consoles.

Numeric example (N stamp: Vth 1.43, β 1.45e-3, S 0.10254):

| Vgs | driveRaw | softplus drive | Vds | branch | Id | gm | gds OP / transient |
|---|---|---|---|---|---|---|---|
| 0.50 V | −0.930 V | 1.180e-5 V | 0.01 V | saturation | 2.020e-13 A | 3.423e-8 S | 1e-12 / 0 |
| 0.50 V | −0.930 V | 1.180e-5 V | 1e-6 V | triode | 3.278e-14 A | 2.900e-9 S | 3.133e-8 / 3.133e-8 |
| 1.00 V | −0.430 V | 1.536e-3 V | 0.01 V | saturation | 3.422e-9 A | 4.455e-6 S | 1e-12 / 0 |
| 1.00 V | −0.430 V | 1.536e-3 V | 1e-6 V | triode | 4.453e-12 A | 2.900e-9 S | 4.452e-6 / 4.452e-6 |

The softplus device is never "genuinely cut off": it has a tiny nonzero DC current and, in triode, a finite small-signal conductance. In saturation its small-signal gds is 0 in the transient (open), with the 1e-12 S floor only in the operating point. The two consoles implement the same branch structure; the new cross-console test on the floating-rail fixture reads TS RMS `3.210951e-2 V` and WASM `3.210951e-2 V`, relative `3.709e-8`, exit 0.

## 7. Tests and mutation checks

New/updated tests:

- `registry-data.test.ts` — record values 1.43/1.45e-3/0.10254, basis `community`, `published-measurement`, author/URL/source/derivation; section laws carry the N overrides and the unchanged P values; MC14069UB/74HCU04 have no N overrides; `citedParams` is the three N parameters.
- `device-laws.test.ts` — the resolved CD4069/CD4069UBE law has P 1.5/0.005 and N 1.43/1.45e-3/0.10254; MC14069UB stays 2/0.005 with no N overrides; a document-stated threshold/transconductance/subthreshold applies to both channels.
- `lower.test.ts` — one CD4069 package lowers to p `1.5/0.005/0` and n `1.43/1.45e-3/0.10254`; an MC14069UB package lowers to `2/0.005/0` on both.
- `softplus-cross-console.test.ts` — the compiled N stamp is asserted to be 1.43/1.45e-3/0.10254; the floating-rail fixture renders the same audio on both consoles (TS/WASM RMS 3.210951e-2 V, relative 3.709e-8).

Mutation checks (each mutation applied to the worktree, tests run, then the file restored from `tmp/task2/backup/`):

| mutation | command | exit | failing test(s) |
|---|---|---|---|
| record values reverted to 1.5 / 5e-3 / 0 | `bun test registry-data device-laws lower softplus-cross-console` | 1 | 6 fail: record values/source, resolved law, lowered N stamps, both cross-console tests |
| threshold source reverted to a datasheet citation | `bun test registry-data` | 1 | 1 fail: "keeps the cited record's source naming the chart, the handle and the by-eye derivation" |
| catalog N overrides removed | `bun test registry-data device-laws lower softplus-cross-console` | 1 | 5 fail: record section N values, resolved law, lowered N stamps, both cross-console tests |
| lowering N overrides removed | `bun test lower softplus-cross-console` | 1 | 3 fail: lowered N stamps, both cross-console tests |
| MC14069UB entry given N overrides | `bun test lower registry-data` | 1 | 2 fail: MC14069UB neutrality test, MC14069UB section-law test |

After restoring all files, the targeted four-file run is `214 pass, 0 fail` at exit 0, and the full suite is `2846 pass, 0 fail` at exit 0. The mutation logs are `tmp/task2/mutation-m*.log`; the backups are `tmp/task2/backup/` (scratch only, never committed).

## 8. What I did not verify (E)

- **The corpus is not in this worktree.** I cannot run the coordinator's 207-document engine-shift gate, and I cannot count which documents use CD4069UBE/CD4069 vs the untouched ids. The byte-identity check covers the synthetic fixture for each untouched id, not the corpus. The coordinator should run the full WASM engine-shift gate on `11c4562` before anything is published.
- **The `sunn-beta-lead` history is not re-measured.** The CHANGELOG records that the 2 → 1.5 V threshold change moved that one document; the new beta/shape change is a larger move and was not measured against it here.
- **No publication artifacts.** No version bump, CHANGELOG entry, release record, push, tag, publish, merge, rebase, stash, or destructive git. The commit is local only.
- **The P-channel was not changed or re-measured.** The P stamps in the compiled circuit are 1.5/0.005/0; the record's `n*` overrides are N-only. A part with a connected Vdd would still get the P-channel's 1.5/0.005/0; that is the pre-existing behavior and the owner has not ruled on the P-channel.
- **The 2-terminal `CD4069UBE_SUB` / `CD4069_SUB` paths are unchanged.** They lower to the VCCS branch (`biasVolts 4.5`), not FET stamps, so the new record does not reach them. The byte-identity check includes them.
- **The softplus `S` is a mathematical smoothing, not a physical subthreshold model.** The record says it is derived, not printed; the engine has no surface-potential model.
- **Cross-console block-size parity is not claimed.** The one-block call shape matches to 7 significant figures; a 128-sample `processBlock` loop differs by 2.85 % RMS at 1 kHz. That is the C++ block-boundary behavior on this LFO circuit, not the FET values; the coordinator's gate should keep its existing call shape.
- **The `bun run build` and `bun test` runs built the local dist and WASM artifacts.** `dist/` and `packages/runtime/src/wasm/` are gitignored and not in the commit; nothing under `tmp/` is committed.

## 9. Appendix — exact commands and artifacts

All commands run from `/home/joseph/projects/VesselDSP/core/cmos-fet-turn-on`; `$PUP` is the read-only circuit path above. Exit codes were captured with `cmd > log 2>&1; echo "exit=$?"` (no pipe).

```
# before capture (run first, before any edit)
bun tmp/task2/capture-before.ts                         # exit 0 -> tmp/task2/before.json

# after the edit
bun tmp/task2/capture-after.ts                          # exit 0 -> tmp/task2/after.json
python3 tmp/task2/compare-hashes.py                     # exit 0 -> ALL EQUAL

# measurement A
bun tmp/instrument/record-drive.ts "$PUP"               # exit 0
bun tmp/task2/measure-compiled.ts "$PUP"                # exit 0

# measurement B
bun tmp/task2/measure-b.ts "$PUP"                       # exit 0

# cross-console test
bun test packages/runtime/tests/softplus-cross-console.test.ts   # exit 0, 2 pass

# final checks
bun install --frozen-lockfile                           # exit 0
bun run typecheck                                       # exit 0
bun run --cwd packages/runtime build:wasm               # exit 0
bun run build                                           # exit 0
bun test                                                # exit 0, 2846 pass / 0 fail

# commit
git commit -F -                                          # 11c4562 (one commit, 9 files)
```

Artifacts: `tmp/task2/` — `before.json`, `after.json`, `before-captured.json`, `after.json`, `before.log`, `after.log`, `measure-compiled.log`, `measure-b.log`, `block-size-probe.log`, `softplus-cross-console.log`, `final-bun-test.log`, `final-build-wasm.log`, `build.log`, `typecheck.log`, `bun-install.log`, `mutation-m*.log`, `backup/` (the five source files used for the mutation restore). The committed change is `11c4562`; the working tree is clean.
