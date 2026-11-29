# Release prep: compiler 0.23.5 / runtime 0.20.7 / chain 0.1.39 / player 0.2.37 (2026-11-29, CD4069 N-channel from the author's measured chart)

**Status: PREPARED, not published.** Owner: "Admit Dylan's chart now" (2026-11-28), "C is better then E" (the gradual turn-on, by ear), then "release" (2026-11-29). Prepared in a fresh clone on branch `release-0235`, on top of `11c4562` (the change) over `6993b27` (the 0.20.6 record). Core 0.19.0 unchanged, not tagged.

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

## Not proven here

- No hardware comparison: the values come from one hobbyist's chart of two chips, read by eye.
- The P-channel is unchanged by design; its values for a powered CD4069 are still the RCA typical threshold and the class drive.
- No browser or phone measurement; no hardware ratchet.
- Wasm byte identity with CI's emcc.

## Publish order

Tags from main, one at a time, each after the previous is on npm: `compiler-v0.23.5`, `runtime-v0.20.7`, `chain-v0.1.39`, `player-v0.2.37`.
