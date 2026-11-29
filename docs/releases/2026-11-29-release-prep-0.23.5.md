# Release prep: compiler 0.23.5 / runtime 0.20.7 / chain 0.1.39 / player 0.2.37 (2026-11-29, CD4069 N-channel from the author's measured chart)

**Status: PUBLISHED 2026-11-29 (staging website only; production not deployed).** Owner: "Admit Dylan's chart now" (2026-11-28), "C is better then E" (the gradual turn-on, by ear), then "release" (2026-11-29). Prepared in a fresh clone on branch `release-0235`, on top of `11c4562` (the change) over `6993b27` (the 0.20.6 record); release commit `c97f1c9` on main. Tags pushed one at a time, each after the previous was on npm: `compiler-v0.23.5` (npm 09:27Z), `runtime-v0.20.7` (09:32Z), `chain-v0.1.39` (09:36Z), `player-v0.2.37` (09:40Z). Core 0.19.0 unchanged, not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | not tagged |
| compiler | 0.23.4 | 0.23.5 | per-channel `inverter` law fields; the CD4069UBE / CD4069 N-channel record (1.43 V, 1.45e-3, 0.10254 V) |
| runtime | 0.20.6 | 0.20.7 | no source change (one new cross-console test); exact compiler pin |
| chain | 0.1.38 | 0.1.39 | exact re-pin |
| player | 0.2.36 | 0.2.37 | exact re-pin |

## Source of the values

A bench chart of drain-source conductance against gate voltage for the N and P devices of two CD4069 chips, published by the author of the PUP phasers (forum handle dylan159, freestompboxes.org topic 32247, opening post p292430, 22 Oct 2022, attachment id 42433). The chart has no axis titles and does not state the drain-source voltage; its points were read by eye from a browser screenshot on 2026-11-28 (about +-0.05 V, +-0.1 mS). N points used: 1.20 V -> ~0.03 mS, 1.52 V -> 0.25 mS, 2.22 V -> 2.28 mS. Slope 2.90 mS/V, zero crossing 1.43 V, beta = slope / 2 = 1.45e-3 A/V^2 under the engine's triode law, soft-knee scale 0.10254 V from the 1.20 V point. The record carries this derivation, the author's own words ("from infinite to few hundred ohms with Vgs from 0 to 4V or more"), why no better source exists, and the owner's ruling. A bench measurement of a commercial CD4069UBE may replace it.

Sourcing report (worker, read-only, 2026-11-28; not committed): every manufacturer sheet read (TI SCHS054E, Fairchild CD4069UBC, onsemi MC14069UB, Renesas CD4069UBMS, RCA CMS-272) and two third-party SPICE models; Nexperia and ST blocked. Fit of each candidate to the author's 12 measured points: this law 0.13 dex RMS; the previous law 0.55; the datasheet output-current rows 0.66-0.98.

## Measured

- Fresh clone of `11c4562` by the coordinator: `bun install --frozen-lockfile`, `bun run typecheck`, `bun run --cwd packages/runtime build:wasm`, `bun run build` exit 0; `bun test` 2846 pass, 0 fail.
- Engine-shift gate (deploy skill), WASM console, live `npm:compiler=0.23.4,runtime=0.20.6,chain=0.1.38,player=0.2.36` against `dir:` of the packed `11c4562` build, 218 documents (artifacts `71c2b49e0` working tree with three uncommitted tracked edits, plus the website's templates and seeded pedals), self-check PASS: **IDENTICAL 217, WITHIN-BOUND 0, SHIFTED 1, DEGRADED 0**.
  `amps/sunn-beta-lead` (program differs): level +0.02 / +0.33 / +0.34 dB at 0.02 / 0.1 / 0.5 V; residual -25.1 dB silence, -23.5 / -23.2 / -5.1 dB driven. Indicative cost above 1.25x on its channel-a companion route (1.26x). Owner accepted with "release".
- Worker's measurements (not re-run by the coordinator): on the six-stage CD4069 phaser compiled with no patch, the useful 500 ohm-30 kohm band holds for 100.0 / 90.6 / 70.3 / 52.5 / 37.3 % of the LFO cycle at BIAS 0 / 0.05 / 0.10 / 0.15 / 0.20 (35.5 / 30.0 / 19.6 / 6.6 / 0 % before); TS and WASM consoles agree to 7 significant figures; 2.069 / 2.754 iterations per sample at 1 / 8 kHz; untouched inverter ids compile byte-identically; each new test fails with the change reverted.

## Gates after the version edits

In the fresh clone, with the version edits and exact pins in place: `bun install --frozen-lockfile`, `bun run typecheck`, `bun run --cwd packages/runtime build:wasm`, `bun run build` exit 0; `bun test` 2846 pass, 0 fail (after the WASM build).

## After publishing

- Empty-directory `npm install` of the four published versions resolves compiler 0.23.5, runtime 0.20.7, chain 0.1.39, core 0.19.0; wasm sha256 `25c393277677255e`, the same bytes as published 0.20.6.
- Engine-shift gate on the published packages, WASM console, 218 documents, artifacts `71c2b49e0` in a clean sparse clone (this replaces the working-tree corpus used before publishing) plus the website's templates and seeded pedals, self-check PASS both times:
  - against the live staging engine (0.23.4 / 0.20.6 / 0.1.38 / 0.2.36): **IDENTICAL 217, SHIFTED 1** (`amps/sunn-beta-lead`, figures as above), **DEGRADED 0**.
  - against the live production engine (0.23.3 / 0.20.4 / 0.1.36 / 0.2.34; served wasm hash equals that engine): **IDENTICAL 178, WITHIN-BOUND 30, SHIFTED 10, DEGRADED 0**. The ten are `sunn-beta-lead` and the nine of the 0.20.6 release record (`boss-bf-3` extracted-nets candidate -4.40 dB at 0.1 V; `boss-tr-2`, `boss-mt-2`, `boss-tw-1`, `moogerfooger-mf-102` residuals; `boss-hm-2`, `ibanez-ts808`, `pro-co-rat`, `pro-co-rat-2-v4b-op07cp` silence only).
- PUP 6 (committed fixture, published packages, WASM console under Bun, 700 Hz tone, 14 s after 8 s settle): share of time the output phase sits within 10 % of its resting end, 0.23.4 -> 0.23.5: 60 -> 5 % at BIAS 0, 74 -> 24 % at BIAS 0.10 (the page default), 92 -> 22 % at 0.16; static -> sweeping at 0.20. Real-time load with a plucked signal 33-34 % (33-35 % before), 45 % on an 8 kHz tone case (32 % before); no block over budget on 0.23.5.
- Website staging deployed with these pins: `141f245a-e57c-496c-9b95-b530f35ff777` (was `0687a9f0`). The owner's listen is still owed.

## Not proven here

- No hardware comparison: the values come from one hobbyist's chart of two chips, read by eye.
- The P-channel is unchanged by design; its values for a powered CD4069 are still the RCA typical threshold and the class drive.
- No browser or phone measurement; no hardware ratchet.
- Wasm byte identity with CI's emcc.

## Publish order (done)

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.5`, `runtime-v0.20.7`, `chain-v0.1.39`, `player-v0.2.37`.
