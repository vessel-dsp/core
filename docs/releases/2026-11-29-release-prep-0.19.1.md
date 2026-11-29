# Release prep: core 0.19.1 / compiler 0.23.6 / runtime 0.20.8 / chain 0.1.40 / player 0.2.38 (2026-11-29, net labels join by name; multi-unit packages take no lead taps)

**Status: PREPARED, not published.** Owner, 2026-11-29: "push to production and staging". Change commit `95a7916` on top of `aa3e845` (the 0.23.5 record).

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

## Publish order

Tags from main, one at a time, each after the previous is on npm: `v0.19.1`, `compiler-v0.23.6`, `runtime-v0.20.8`, `chain-v0.1.40`, `player-v0.2.38`.
