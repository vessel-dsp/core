# Release prep: compiler 0.26.1 / runtime 0.24.1 / chain 0.1.52 / player 0.2.50 (2026-12-11, Belton BTDR-3 brick)

**Status: PREPARED, NOT YET TAGGED** (owner, 2026-12-11: "commit the core and release and then dispatch on website to deploy to staging and production").
Core 0.21.0 unchanged, not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| compiler | 0.26.0 | 0.26.1 | `BTDR-3`, `BTDR-3H`, `BTDR-3V` join the BTDR-2 brick entry in `part-catalog.ts` |
| runtime | 0.24.0 | 0.24.1 | sources untouched; patch because the exact compiler pin moves |
| chain | 0.1.51 | 0.1.52 | exact re-pin |
| player | 0.2.49 | 0.2.50 | no source change; exact re-pin |

## What changed

The Belton BTDR-3 datasheet (`belton.co.kr` `downfile.php?seq=15`, "DIGI-LOG REVERB MODULE (BTDR-3)") gives the BTDR-2's pins 1 to 6, supply
(5 V, 60 mA typ), -3 dB gain per output, 10 kOhm input, 220 Ohm output and 1.5 V peak input limit, and adds pins 7 to 10 (pot 1A, 1B, 2A, 2B), the decay
control "adjustable via 2 external resistors or 1 dual pot", designed for 10 kOhm. **It gives no decay time and no curve for those pins, so the model does not read
them: the decay is the entry's medium figure whatever the pot does.** The first use is Madbean's Ping (Tagboard Effects b30,
`pagerpedal/madbean-ping`), where the Room pot therefore does nothing. BTDR-1 is not registered. A test (`public-surface.test.ts`) compiles the BTDR-2H
fixture with each new id to the same executed model, and checks BTDR-1 still refuses.

## Gates

Filled in by the release run (typecheck, `bun test`, engine-shift on the corpus, published install, tags).
