# Release prep: runtime 0.20.6 / chain 0.1.38 / player 0.2.36 (2026-11-28, repair of 0.20.5; compiler 0.23.4 and core 0.19.0 unchanged)

**Status: PUBLISHED 2026-11-28 (owner: "Publish fix, deploy staging", "Fix only, patch release").** Three tags live on npm from main
`47bb620`, one at a time: `runtime-v0.20.6` (run 46184931846), `chain-v0.1.38` (46185475011), `player-v0.2.36` (46185974671); no
reruns. The player tarball answered 404 for about five minutes after `npm view` showed the version (registry lag). Checked from an
empty directory: `npm i @vessel-dsp/player@0.2.36` and `npm ls --all` clean (compiler 0.23.4, core 0.19.0, runtime 0.20.6, chain
0.1.38); published wasm sha256 `25c393277677255e`. The engine-shift gate re-run on the PUBLISHED packages reads the same as the
pre-publish run below: IDENTICAL 178, WITHIN-BOUND 31, SHIFTED 9, DEGRADED 0. Website: pins moved and deployed to STAGING only
(`cd4f0edc`); production not touched. Prepared in a fresh clone on branch `release-0206`, on top of `b88ad8f` (the repair) over
`7427847` (the 0.20.5 release prep). Compiler 0.23.4 and core 0.19.0 are unchanged and not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | not tagged |
| compiler | 0.23.4 | 0.23.4 (unchanged) | no source change; not tagged |
| runtime | 0.20.5 | 0.20.6 | the FET conditioning term kept in the operating-point pass only, both consoles |
| chain | 0.1.37 | 0.1.38 | exact re-pin (runtime 0.20.6) |
| player | 0.2.35 | 0.2.36 | exact re-pin (chain 0.1.38, runtime 0.20.6) |

## Why

Runtime 0.20.5 (`6596230`) removed the token 1e-12 S drain-source conductance from the FET law's cut-off and saturation branches
everywhere, which fixed a floating-rail slowdown (a CD4069 with its Vdd pin open relaxed by 6/7 per Newton iteration). The deploy
gate then found `moogerfooger-mf-102` DEGRADED on the C++/WASM console: peak 3.61e+3 V against 3.94e-1 on 0.20.4, every block
non-converged. Reproduced on the published npm packages by the coordinator.

Worker diagnosis (`tmp/mf102-report.md` in the worktree, not committed; the 2x2 and the node rows are the worker's measurements, the
before/after end states were re-measured by the coordinator):

- 2x2 over the two edits, WASM, 4800 samples of 0.02 V 220 Hz: only the cut-off edit breaks MF-102 (cut-off on: 3.61e+3, about 17 s;
  cut-off off: 3.94e-1, 0.1 s; the saturation edit changes neither circuit).
- Mechanism: the first `4049` inverter output has only FET channel terminals on it at DC. With the term, the operating point puts
  its p-channel in triode and the node at 8.99 V; without it the continuation lands on the state where both channels are off and
  the node's row is `gmin` alone, an OTA bias exponential is over-driven on the first sample, and the solve never recovers.
- The two consoles disagreed on this circuit before any of this: the TypeScript reference runtime's operating point fails all
  three passes on MF-102 on 0.20.4 and starts from zero state. That is not fixed here.

## The repair (`b88ad8f`)

Both FET branches return the 1e-12 S term only when the stamp is evaluated for the operating-point pass (`dc`), and the exact
derivative in the transient, in `reference-runtime.ts` and `Engine.cpp`. The term is a continuation conditioning term, like `gmin`
stepping, not a device conductance. Operating points are therefore what 0.20.4 computed; the transient no longer carries the
previous-vds memory that slowed the floating rail. The regression test (`packages/runtime/tests/floating-rail-convergence.test.ts`)
gains the operating-point direction.

## Measured by the coordinator on this build (fresh clone, local emcc 6.0.4)

- Six-stage CD4069 phaser (community circuit, not a corpus packet), TS reference runtime, 1 s of sine after 2 s of silence:
  2.0 iterations per sample on every driven row (1 kHz at 0.0005 / 0.005 / 0.05 / 0.2, 100 Hz and 8 kHz at 0.05), peak 4,
  non-converged 0, output RMS equal to 0.20.4 to 7 significant figures (0.20.4: 24.0 at 1 kHz 0.05, 45.4 at 8 kHz 0.05).
- The same circuit on the WASM console under Bun, 128-sample blocks, 8 s after 4 s warm-up: 28-29 % of the 2.667 ms budget with
  signal at six control states, no block over budget (0.20.4: 111-659 %). Desktop, not a browser.
- `moogerfooger-mf-102` on the WASM console: peak 3.94e-1, 0.1 s for 4800 samples. On the TS reference runtime: still 3.61e+3,
  1022.8 iterations per sample (unchanged from 0.20.4).

## Engine-shift gate (deploy skill, full corpus, WASM console), run BEFORE publishing

Live `npm:compiler=0.23.3,runtime=0.20.4,chain=0.1.36,player=0.2.34` against this build packed into a directory
(`dir:`), 218 documents (artifacts `71c2b49e0` working tree, three uncommitted tracked edits: `boss-oc-2`,
`dallas-arbiter-fuzz-face-ac128`, `jim-dunlop-cry-baby-gcb-95`; plus the website's templates and seeded pedals), 167 rendered,
21 silent on live. Self-check PASS. **IDENTICAL 178, WITHIN-BOUND 31, SHIFTED 9, DEGRADED 0** (exit 1 = shifted).

| packet | what moved (level vs live; residual re live) |
|---|---|
| `boss-bf-3-extracted-nets-candidate` | -4.40 dB at 0.1 V; residual -1.9 dB at 0.1 V, +2.9 dB at 0.5 V |
| `boss-tr-2` | level within 0.02 dB; residual -35.8 / -33.4 / -43.5 dB at 0.02 / 0.1 / 0.5 V |
| `boss-mt-2` | level 0.00 dB; residual -43.6 dB in silence, -62 to -65 dB driven |
| `boss-tw-1` | residual -19.3 dB in silence, -65.8 / -79.6 / -93.6 dB driven |
| `moogerfooger-mf-102` | exact at 0.02 and 0.1 V; residual -66.7 dB at 0.5 V |
| `boss-hm-2`, `ibanez-ts808`, `pro-co-rat`, `pro-co-rat-2-v4b-op07cp` | silence only: -99.1, -99.6, -88.4, -69.0 dB; driven below -160 dB |

The same gate on published 0.20.5 read IDENTICAL 178, WITHIN-BOUND 30, SHIFTED 9, DEGRADED 1 (`moogerfooger-mf-102`).
The first four rows have non-converged samples on the TS reference runtime before and after (coordinator's sample-by-sample
trace on 0.20.4 against 0.20.5: equal to 2.6e-12, 7e-8 and 3.2e-6 until the first failed sample for mt-2, tr-2 and tw-1; the
bf-3 candidate was not traced).

## Gates

Run 2026-11-28 by the coordinator in a fresh clone of the worktree branch (`b88ad8f`, then branch `release-0206` with the version
edits), each as `cmd > log 2>&1; echo exit=$?`, local emcc 6.0.4.

| gate | command | exit | result |
|---|---|---|---|
| a | `bun install --frozen-lockfile` | 0 | before and after the version edits |
| b | `bun run typecheck` | 0 | before and after |
| c | `bun run --cwd packages/runtime build:wasm` | 0 | on `b88ad8f` (the version edits touch no C++) |
| d | `bun run build` | 0 | `dist entrypoints ok`, before and after |
| e | `bun test` | 0 | 2841 pass, 0 fail, before and after (includes `tests/package.test.ts` with the new heading and the exact-pin guard) |

`GeneratedKernels.cpp` is untouched since `c07767a`. The engine-shift gate above ran on the packed `b88ad8f` build, before the
version edits; those change `package.json` files only.

## Not proven here

- No browser or phone measurement of any circuit.
- No hardware-ratchet run; `boss-tr-2` has a hardware capture and moves at -33 to -44 dB re live.
- Wasm byte identity with CI's emcc.
- The gate reads default controls, one tone and silence.

## Publish order

Tags from main, one at a time, each after the previous is visible on npm: `runtime-v0.20.6`, `chain-v0.1.38`, `player-v0.2.36`.
