# Release prep: runtime 0.20.1 / chain 0.1.31 / player 0.2.29 (2026-11-21, eliminated-background cache)

**Status: PREPARED (2026-11-21, in the release clone; one push of `main`, three release tags).** Owner
approval 2026-11-21: "land row 77" (core commit + runtime publish + pin bump). Base: core `origin/main`
`68f08d006aa2b426fb8b4ac6aa6d13a9d44b1518` (the 0.23.0 release record, one doc-only commit on the
`runtime-v0.20.0` tag commit `11a83385`). Core 0.19.0 and compiler 0.23.0 unchanged and not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| compiler | 0.23.0 | 0.23.0 (unchanged) | no change; not tagged |
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| runtime | 0.20.0 | 0.20.1 | the eliminated-background cache patch (`Engine.cpp`, `include/v2/Engine.h`); exact compiler pin 0.23.0 stays; the AOT kernel table is regenerated for two artifacts schedules (below) |
| chain | 0.1.30 | 0.1.31 | exact re-pin runtime 0.20.1 |
| player | 0.2.28 | 0.2.29 | exact re-pin chain 0.1.31, runtime 0.20.1 |

## What changed

The eliminated block's dense linear background matrix is kept across samples of a control generation
instead of being rebuilt every sample. `Engine::iterateEliminated` now calls `buildLinearBackground`
with a `matrixCurrent` flag: on a standard audio pass whose control generation has not moved, the RHS
alone is rebuilt and the non-constant linear stamps write their matrix cells into a discard buffer
(cleared before use, so it cannot grow); the matrix copy and those writes are skipped. The per-sample
`emptySolution` allocation is preallocated in `prepare`. `setControl`, `reset`, `setSupply`, DC and
gmin-stepping paths still rebuild. No `Program`, `Stamp`, `ProgramJson.cpp` or `Program.h` change.

The claim, as measured in the row's own record (workbench board-p2 row 77,
`thoughts/shared/2026-11-20-elim-background-row77/RESULT.md`): **exact (output and iteration counts
unchanged), Klon 2x about 5.5-6.4 % cheaper in-process, the corpus median about 4.5 % across the 22
eliminated programs.** No claim about the browser or real time.

## Evidence

- **Exactness (row 77's gate, 132 renders):** all 22 eliminated packets (23 blocks) x 3 inputs (1 kHz
  0.3 V sine, progression-guitar chord 40-44 s at 0.3 V peak, rock riff) x 1x and 2x, with a
  mid-render knob move on every run: output bit-identical **132/132**, per-sample iteration counts
  identical **132/132**, total iterations and non-converged counts equal in all 132, 21,120,000 host
  samples compared. Four controls caught their planted defect (dropped input RHS, dropped capacitor
  RHS, stale cache across a knob move, stale cache without one).
- **Cost, in-process wasm on the pinned logical CPU:** Klon Centaur 2x 14,135 -> 13,364 ns/host
  (5.45 %) on the chord and 13,219 -> 12,376 (6.37 %) on the riff; paired medians 5.90 % / 6.39 %,
  20 of 22 pairs favouring the patched build. Corpus median **4.53 %** across 88 eliminated cells
  (1x 4.01 %, 2x 5.32 %); the non-eliminated HM-2/OC-2 controls stay at -0.01 %.
- **Kernel table:** regenerated with compiler 0.23.0 over a clean `git archive` of artifacts HEAD
  `73c2b49e0` (124 pedals + 23 amps): **137 kernels from 554 scheduled blocks (414 below the 64-op
  floor)**, against the committed table's 137 / 556 / 416. Two fingerprints out, two in, attributed to
  the artifacts commits since the 0.23.0 table build (`b9dd49ba1`): `dod-envelope-filter-440-vintage-green`
  `analog:0` gains `0xc3644271` (258 ops; its 240-op `analog:1` is gone) and
  `marshall-guvnor-drivemaster` `analog:0` moves `0x63f80258` -> `0x0df7380e` (284 ops; its 8-op
  `analog:1` is gone); `boss-tr-2`'s part-name-only commit moves no schedule. Both changed blocks run
  the eliminated path, where no kernel is consulted (0 kernel solves in either arm). Control: the same
  compiler over the 0.23.0 release corpus `b9dd49ba1` reproduces the committed table **byte-identically**
  (137 / 556 / 416). Kernels-on vs kernels-off is output-bit- and iteration-identical on both moved
  packets (192,000 host samples each, chord 1x, knob move at midpoint) and on a `boss-oc-2` positive
  control whose kernel solves go 465,051 -> 0 with identical output.
- **Local gates in the release clone (patched tree, patched `packages/runtime/src/wasm/v2_dsp.wasm`
  `7cd02affc56e5add7d995238bb8e96a22cc602e27336c31515c34d28df66af35`, emsdk 6.0.4, not the published
  toolchain):** `tests/package.test.ts` 25 pass / 0; runtime `bun test tests` **643 pass / 0 fail**
  (631,512 expect calls, 87.5 s); chain + player root tests **277 pass / 0**; root `bun run typecheck`
  exit 0; `bun install --frozen-lockfile` no lockfile change.
- **Gate 9 (player-proof): NOT PASSED, four tightness legs.** Patched: buffer 2.96e-3, fuzz 4.03e-3,
  ir 2.82e-3, nam 2.76e-3 against the 2e-3 bar; base `68f08d0`, same machine and same minutes:
  3.97e-3, 4.03e-3, 2.82e-3, 2.76e-3. `consoleDelta` identical to all digits on every leg in both arms
  (3.01e-8, 5.22e-8, 4.33e-8, 2.04e-7; phase90 9.76e-2), oracle scale 1.0000, 0 new overruns on all
  four gated legs in both arms. This is the pre-existing harness-vs-player drift recorded at 0.19.0
  (patched/control 2.94/2.91e-3, 4.03/4.03e-3, 2.82/2.82e-3, 3.79/3.79e-3) and 0.19.1, ruled PROCEED
  on consoleDelta then and again 2026-11-21. phase90 was chooser-refused at 6172 ns in the patched arm
  (counted as a pass) and ran in the base arm (PASS); a load-dependent admission decision, not an
  output difference. **Not** a passed gate, and no real-time or browser claim is made.

## Checklist

1. Versions and exact pins bumped per the table; `tests/package.test.ts` heading expectation moved;
   CHANGELOG top section added.
2. Kernel table regenerated over the clean artifacts HEAD extract and committed in the release commit.
3. Push `main` fast-forward only; tags `runtime-v0.20.1`, `chain-v0.1.31`, `player-v0.2.29` one at a
   time, each watched to success and confirmed on npm before the next.
4. Published-pair exactness (0.20.0 vs 0.20.1, npm installs) is the release gate and must pass outright;
   a planted 1e-6 V input perturbation must differ.
