# Release prep: compiler 0.25.0 / runtime 0.23.0 / chain 0.1.50 / player 0.2.48 (2026-12-07, NE555 timer)

**Status: PREPARED, NOT PUBLISHED.** The owner asked on 2026-12-07 to merge the NE555 branch into core main, remove its
worktree and branch, and bump the version. No tag was pushed, nothing was published to npm, no website pin or deploy was
made. The engine-shift gate on the candidate and on the published bytes is owed before any tag (see below).

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.20.0 | 0.20.0 | unchanged |
| compiler | 0.24.0 | 0.25.0 | the NE555 registry entry and the `timer-555` stamp (a `Stamp` union change, so a minor bump), the typed `timer-dwell-below-datasheet-floor` warning |
| runtime | 0.22.1 | 0.23.0 | the `timer-555` operator on both consoles (`ProgramJson.cpp` and `Program.h` change, so a minor bump) |
| chain | 0.1.49 | 0.1.50 | no source change; exact re-pin |
| player | 0.2.47 | 0.2.48 | no source change; exact re-pin |

Exact pins updated: runtime pins compiler 0.25.0; chain pins compiler 0.25.0 and runtime 0.23.0; player pins chain 0.1.50,
compiler 0.25.0 and runtime 0.23.0.

## Where the change came from

A Claude worker, dispatched from the workbench through Orca (Run `run_af2918065589`, Task `task_b9af5c2aa633`), in a core
worktree `ne555-model` on branch `indiejoseph/ne555-model`, base origin/main `65aafa7`. Commit `4812b2e` is its work; this
prep is the next commit. The worker's full report is `2026-12-07-ne555-timer-model-report.md` beside this file. The owner
approved a new runtime operator (the worker asked first, as instructed) and the source-only high output state.

## Reviewed by the coordinator (workbench session), and by what means

Verified by running or reading, not from the worker's summary:

- `bun test packages/compiler/tests/ne555.test.ts packages/runtime/tests/ne555.test.ts`: 39 pass, 0 fail.
- `bun run typecheck` on the committed tree: exit 0.
- The diff of `4812b2e` read: 16 files, additive apart from one C++ line (`"phase-locked-loop"` gaining a comma for
  `"timer-555"` in the supported-operator list); no `package.json`, lockfile or changelog touched by it.
- Mutation: with the high state made to sink in `reference-runtime.ts` (`pinAboveHigh` forced false), 3 tests fail (two
  output-stage tests and the pull-up parity case); the file was restored byte for byte.
- The Half-a-Bitcrusher circuit compiles `ok` through `compile(src, { registry: pedalPartCatalog, ambientTemperatureC: 22 })`
  with the dwell warning (0.693 us against 10 us), and the same circuit with `TLC555` is `unsupported`.
- The registered names match the registry source.

The worker's claims NOT re-run by the coordinator: the full-repository `bun test` (3061 pass, 1 fail, 3062 tests, 190 files,
582 s; the one failure is the `release metadata` test, which reads `dist/` and fails in a tree with no build), lint (101
errors, the same count on the base commit, none in a touched file), the 214-circuit before/after comparison of compile
status, program hash and warnings (zero rows differ), the ngspice behavioural reference (+0.20 % on a hand-written
subcircuit, not a parity claim), the Newton-iteration table, and the six Half-a-Bitcrusher renders.

## Known limits shipped

- **The latch commits once per solver step.** A phase shorter than a step is held for a whole step. A phase below 10 us gets
  the typed warning; a phase between 10 us and one step is quantised with no diagnostic. The Half-a-Bitcrusher's 0.69 us low
  phase is below the floor: the model clocks it at the step limit (9.6 / 12.0 / 24.0 kHz at oversample 1) and does not
  reproduce its real clock or sampling-pulse width.
- **The high output state sources only**, cited from the LM555 schematic (SNAS548D), not the NE555 die.
- **The output levels** are a fit through two Table 5.5 rows each side, extrapolated below 100 mA on the high side.
- **A resistor on CONTROL** is a named refusal; the divider resistance is not in the datasheet.
- **Cost:** the piecewise high-state switch raises Newton iterations where the high pin is loaded.
- Not modelled: the off-state leakages, the 5 V output rows, the 100 ns rise and fall times. No hardware, no listening.

## Owed before a tag

1. The full-repository `bun test` after `bun run build`, so the release-metadata test reads a `dist/`.
2. The engine-shift gate with `candidate=dir:` (local wasm) and, after the publish, on the CI-built published bytes: the
   workbench deploy skill requires it before any deploy. The worker's 214-circuit comparison is a compile comparison, not
   an engine-shift run, and does not replace it.
3. The owner's word to push, tag and publish. Tags go one package at a time, each waiting for its "Publish to npm" run.
