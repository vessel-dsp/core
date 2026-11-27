# Release prep: core 0.19.0 / compiler 0.23.2 / runtime 0.20.3 / chain 0.1.35 / player 0.2.33 (2026-11-27, CD4069 threshold)

**Status: PUBLISHED 2026-11-27 (owner: "publish core 2002bbe and bump the pin").** Four tags live on npm,
published by CI with provenance from main `02f36a5`, one at a time, each after the previous was visible on
the registry: `compiler-v0.23.2` (run 46040563043), `runtime-v0.20.3` (46041120820), `chain-v0.1.35`
(46041855003), `player-v0.2.33` (46042688986). Checked from an empty directory: the four install with a
clean `npm ls --all` (core 0.19.0 deduped), and the published compiler compiles `sunn-beta-lead` to the
same program as this source (thresholds 1.5; the published 0.23.1 gives 2). Workbench pin moved to compiler
0.23.2 / runtime 0.20.3 the same day (uncommitted in its working tree at the time of writing); the website
still pins an older compiler and runtime and has not moved.
Prepared on branch `release-0232` of a fresh clone from local main `2002bbe` (origin main `36b0415`,
the 0.23.1 record, plus that one registry commit) plus this note and the version, pin and changelog
edits. Core 0.19.0 unchanged, not tagged; stompbox unchanged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| compiler | 0.23.1 | 0.23.2 | CD4069/CD4069UBE N-channel threshold 1.5 V for gates a document splits out of the package; `inverter` sections are now read back from the part catalog; exact core pin stays 0.19.0 |
| runtime | 0.20.2 | 0.20.3 | sources untouched; patch because the exact compiler pin moves to 0.23.2 |
| chain | 0.1.34 | 0.1.35 | exact re-pin (compiler 0.23.2, core 0.19.0, runtime 0.20.3) |
| player | 0.2.32 | 0.2.33 | no source change; exact re-pin (chain 0.1.35, compiler 0.23.2, core 0.19.0, runtime 0.20.3) |

## What changed

Commit `2002bbe`, compiler only: `registry-data/mosfet.ts` (record `cmosHexInverterNmosRecords`, parts
`CD4069UBE` and `CD4069`, `thresholdVolts` 1.5, basis `datasheet`, source a disclosed mirror of RCA CMS-272
p4 with the quoted sentence and sha256, derivation says TYP transcribed and applied by owner ruling
2026-11-27 and that the MIL FN3321 1.75 V midpoint is not used), `registry-data/index.ts`,
`part-catalog.ts` (`cmosHexInverterEntry`: six sections `[0,1,13,6]` ... `[12,11,13,6]`, law `inverter`
with `transconductance` 0.005 and the cited `thresholdVolts`; `CD4069UBE` and `CD4069` leave the lump
six-inverter entry), `device-laws.ts` (`inverter` added to `LAW_KIND_BY_DEVICE_KIND`, which is what lets
`packageDeviceParameters` fill an inverter sub-device from its package's section) and two test files
(inventory count, a describe block of four registry tests and one of three device-law tests).
`MC14069UB`, `MC14069UBP` and `74HCU04` keep the class default.

## Corpus effect (measured 2026-11-27, scratch scripts, not committed)

All 207 `.vdsp` under `artifacts` (`git ls-files '*.vdsp'`) compiled with `registry: pedalPartCatalog` on
the published compiler 0.23.1 (installed from npm into an empty directory) and on this source; program
JSON and diagnostics hashed and compared.

- 206 identical (program and diagnostics). 48 of the 206 compile to no program (the amp companion-route
  fragments) and were compared by diagnostics only, which says nothing about a program.
- 1 differs: `schematics/vessel-dsp/amps/sunn-beta-lead.vdsp`, programs differ, diagnostics the same
  (0 and 0). A leaf-by-leaf diff of the two programs: 24 paths, all `blocks.0.stamps.N.thresholdVolts`,
  2 -> 1.5. Nothing else moved, including the sparse schedules, so no `GeneratedKernels.cpp` key moves.
- An earlier check on 2026-11-27 covered only `mxr-micro-flanger` and `electro-harmonix-bad-stone` (both
  byte-identical) and was wrong to stand for the corpus: it looked in `schematics/vessel-dsp/*.vdsp` and
  missed `amps/`, where the only CD4069UBE user lives.
- Audio, Sunn Beta Lead at default controls, 220 Hz sine, 0.3 s settle then 0.5 s, last 0.25 s read, the
  reference runtime (workbench pin 0.20.1, same for both programs), no cabinet: silence control 1.6e-7 V
  rms; output fundamental ratio candidate/published at 0.02, 0.1 and 0.5 V peak input: -1.20, -1.49,
  -1.33 dB; rms 0.181 -> 0.165, 0.346 -> 0.295, 0.429 -> 0.370 V; third harmonic / fundamental 0.30 ->
  0.44 (0.02 V), 1.00 -> 1.00 (0.1 V), 1.06 -> 1.06 (0.5 V); every sample finite. This shows the amp
  still plays and moves about 1.3 dB; it does not show 1.5 V is nearer the hardware (one control
  position, one tone, no cabinet, no capture).

## Gates (run 2026-11-27 in a fresh clone, branch `release-0232`)

- `bun install --frozen-lockfile` exit 0 (after the version and pin edits); `bun run typecheck` exit 0.
- `bun run --cwd packages/runtime build:wasm` exit 0 (local emcc 6.0.4; CI uses emsdk 3.1.74), then
  `bun run build` exit 0 (`dist entrypoints ok`).
- Root `bun test`: 2798 pass / 0 fail across 177 files (2791 at 0.23.1 plus the seven new tests: four
  registry, three device-law), which includes `tests/package.test.ts` with the new changelog heading and
  its exact-pin guard.
- `git diff origin/main` outside `packages/compiler`: the `package.json` version and exact-pin lines of
  runtime, chain and player, `CHANGELOG.md`, `tests/package.test.ts` and this note; no runtime, chain or
  player source file changes.
- Not proven here: wasm byte-identity with the published runtime 0.20.2 (different toolchain, emcc 6.0.4
  against CI's 3.1.74; the runtime sources are unchanged, so CI's build is the published artifact).
  Not run: the player browser proof; the player source is unchanged and only its pins move.

## Publish order

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.2`,
`runtime-v0.20.3`, `chain-v0.1.35`, `player-v0.2.33`.
