# Release prep: compiler 0.27.0 / runtime 0.25.0 / chain 0.1.54 / player 0.2.52 (2026-12-12, BTDR-3 Depth pot)

Owner, 2026-12-12: "please fix" (the Madbean Ping's Room knob did nothing), then "go" on the plan below. Core 0.21.0 unchanged, not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| compiler | 0.26.2 | 0.27.0 | `reverb-depth.ts`; comb ops carry an optional `decaySweep` (a `Program` change, so a minor) |
| runtime | 0.24.2 | 0.25.0 | both consoles read `decaySweep` (`reference-runtime.ts`; `Program.h`, `ProgramJson.cpp`, `Engine.h`, `Engine.cpp`) |
| chain | 0.1.53 | 0.1.54 | exact re-pin |
| player | 0.2.51 | 0.2.52 | exact re-pin |

## What changed

A pot or rheostat across the BTDR-3's pins 7-8 and/or 9-10 sweeps the decay of two of the four combs per gang. Source: Belton BTDR-3 datasheet, 3 pages, read 2026-12-12 from
`belton.co.kr/inc/downfile.php?seq=15&file=pdf` (saved only in a scratchpad): pins 7-10 are Pot 1A, 1B, 2A, 2B; "Reverb depth (decay) adjustable via 2 external resistors or 1 dual pot";
the application circuits draw a "DEPTH: 10kB DUAL" pot, each gang a rheostat across a pin pair. **No decay time and no curve are printed.** So:
- range 0.5 s (no resistance) to 3.2 s (10 kOhm and above): a builder's blog table (wolfewithane.com, "What's a Belton Brick reverb?"), not checked against a Belton document;
- direction (more resistance, longer decay): builders on the Madbean Ping thread (47k in parallel across each gang "took away some of the reverb"; zeroing Room stops an oscillating unit; 100k oscillates above about noon);
- the line between, and one tail driven by two gangs (each gang owns two combs): this model's choices.

Not modelled: the oscillation above 10k, a separate decay per output, a decay for a pin pair with nothing across it (it keeps 2.5 s, as does a BTDR-2).

## Gates

Typecheck 0, core suite 3127/0 (five new tests in `runtime/tests/reverb-depth.test.ts`: the sweep per gang, a gang with no pot, a brick with no pot pins unchanged, the tail lengthens with the pot, TS and WASM consoles agree).
On the Ping circuit the two consoles agree to the printed digits at seven Room settings; tail at 1.5 to 2.5 s after a noise burst: Room 0 about 1e-9 V rms, Room 0.5 3.8e-5, Room 1 3.1e-4.

Engine-shift (deploy skill, 2026-12-12): live npm compiler 0.26.2 / runtime 0.24.2 against a candidate packed from commit 9718f2f (compiler 0.27.0 + runtime 0.25.0 with the rebuilt WASM);
corpus = artifacts `.vdsp` export (artifacts HEAD 2ddbe674e, 207 files) plus the website's 36 `.vdsp` and the Ping: 246 documents, 186 compile on both, **245 IDENTICAL, 1 SHIFTED (`madbean-ping`), 0 DEGRADED**.
Self-check PASS. The Ping shifts by +0.03 dB in level with residual -43 dB at default controls: expected, it is the only circuit with a pot on those pins.
Not compared: chain and player bytes (re-pin only); the served WASM (not run against a live origin).

Rest filled in by the release run (tags, published install).
