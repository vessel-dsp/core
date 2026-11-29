# Release prep: core 0.19.1 / compiler 0.23.6 / runtime 0.20.8 / chain 0.1.40 / player 0.2.38 (2026-11-29, net labels join by name; multi-unit packages take no lead taps)

**Status: PUBLISHED 2026-11-29 (website staging and production).** Owner, 2026-11-29: "push to production and staging". Change commit `95a7916` on top of `aa3e845` (the 0.23.5 record); release commit `cd7eb08` on main. Tags pushed one at a time, each after the previous package was on npm.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.1 | `resolveConnectivity`: `named-wire` parts with one `WireName` are one net; a part that declares `devices` takes no lead taps |
| compiler | 0.23.5 | 0.23.6 | exact re-pin of core |
| runtime | 0.20.7 | 0.20.8 | exact re-pin of compiler; no source change |
| chain | 0.1.39 | 0.1.40 | exact re-pin |
| player | 0.2.37 | 0.2.38 | exact re-pin |

stompbox re-pins core in the repository and keeps 0.6.17 (not published). The other 0.19.x local-main work (CD4015B, CD4046B) is not part of this release.

## Measured before publishing

- Connectivity, old reading against new, 460 distinct `.vdsp` / `.schx` / `.asc` files: four geometric readings change (two LiveSPICE fixtures, one `.vdsp` converted from LiveSPICE, one six-stage phaser drawn with net labels), no declared node ledger changes.
- Fresh clone of the release commit's source: `bun install --frozen-lockfile`, `bun run typecheck`, `bun run --cwd packages/runtime build:wasm`, `bun run build` exit 0; `bun test` 2851 pass, 0 fail.
- Engine-shift gate (deploy skill), WASM console, published 0.23.5 / 0.20.7 / 0.1.39 / 0.2.37 against `dir:` of the packed build (local emcc 6.0.4), 219 documents (artifacts `71c2b49e0`, clean sparse clone, the website's templates and seeded pedals, and the phaser circuit), self-check PASS: **IDENTICAL 219, WITHIN-BOUND 0, SHIFTED 0, DEGRADED 0** (168 rendered, 21 of them silent on the live engine; 51 compile to no program on either side).

## Not proven here

- No hardware comparison, no browser or phone measurement, no hardware ratchet.
- Wasm byte identity with CI's emcc.

## After publishing

- npm (UTC): core 0.19.1 16:48:24, compiler 0.23.6 16:51:45, runtime 0.20.8 16:56:50, chain 0.1.40 17:00:37, player 0.2.38 17:05:51.
- Empty-directory `npm install` of the published versions resolves core 0.19.1 / compiler 0.23.6 / runtime 0.20.8 / chain 0.1.40 with a clean `npm ls`; `v2_dsp.wasm` sha256 `25c393277677255e`, the same bytes as published 0.20.7.
- Engine-shift gate on the published packages, WASM console, 219 documents (artifacts `71c2b49e0` in a clean sparse clone, the website's templates and seeded pedals, and the phaser circuit), self-check PASS both times:
  - against 0.23.5 / 0.20.7 / 0.1.39 / 0.2.37: **IDENTICAL 219, SHIFTED 0, DEGRADED 0** (only core files differ among compiler, runtime and core, so nothing needed rendering).
  - against the live production engine 0.23.3 / 0.20.4 / 0.1.36 / 0.2.34 (served wasm hash equalled that engine): **IDENTICAL 178, WITHIN-BOUND 30, SHIFTED 11, DEGRADED 0**: the ten of the 0.23.5 record plus the new phaser circuit.
- Browser player proof (headless Chromium, published and live player worklet + wasm): fails identically on both (tight bound exceeded on every leg, correlation 1.0000, audible in all windows); no leg fails only on the published one.
- Website deployed with these pins: staging `d4c12786-6ca1-4c7c-88c1-2f1b3809254d` (was `2c71cd90`), production `b68a9ccc-94b0-4a1f-ae79-83f4dd598972` (was `e8a51fbf`).
- Not proven: hardware comparison, listening, phone or Safari.

## Publish order (done)

Tags from main, one at a time, each after the previous is on npm: `v0.19.1`, `compiler-v0.23.6`, `runtime-v0.20.8`, `chain-v0.1.40`, `player-v0.2.38`.
