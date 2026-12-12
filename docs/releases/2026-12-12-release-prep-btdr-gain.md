# Release prep: compiler 0.26.2 / runtime 0.24.2 / chain 0.1.53 / player 0.2.51 (2026-12-12, Belton brick gain)

**Status: PREPARED, NOT YET TAGGED** (owner, 2026-12-12: "release 0.26.2 and deploy to staging"). Core 0.21.0 unchanged, not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| compiler | 0.26.1 | 0.26.2 | `outputGain` of the BTDR-2 / BTDR-3 entry 0.9205 -> 0.2389 (commit 19c880b) |
| runtime | 0.24.1 | 0.24.2 | sources untouched; patch because the exact compiler pin moves |
| chain | 0.1.52 | 0.1.53 | exact re-pin |
| player | 0.2.50 | 0.2.51 | no source change; exact re-pin |

## What changed

The brick's broadband voltage gain read +8.72 dB on core's own reference runtime (DC-coupled `beltonBrickReverb`, white noise) against the datasheet's -3 dB.
0.9205 was calibrated on 2026-08-28 (workbench c9fc2b07: -3 dB divided by the then-kernel's -2.28 dB intrinsic gain) and the figure drifted when the kernel
changed (echo-density tables, composition) with no test on it. New value 0.2389 = 0.9205 x 10^(-11.72/20); the new test reads within 0.5 dB of -3 dB.
The WASM console agrees: every brick reading falls by 11.72 dB, resistor and empty-output controls do not move.

Not changed: output 2 carries a copy of output 1 (`couple.ts`, written for BBD taps); the datasheet's application page feeds the two outputs to separate channels,
so a real brick probably has two different outputs (about 3 dB at the Madbean Ping's summing node). No datasheet figure to build a second signal from.
The BTDR-3 decay pins 7-10 are still not read.

## Gates

Engine-shift (2026-12-12, deploy skill, full corpus: artifacts HEAD 2ddbe674e .vdsp export, 207 files, plus website templates and pedals and the Ping and Ghost Echo;
live npm compiler 0.26.1 / runtime 0.24.1, candidate = packed compiler of 19c880b + runtime 0.24.1; self-check PASS; served wasm equals both):
220 documents, 171 compile on both, 168 identical by construction, 3 rendered, **3 SHIFTED, 0 DEGRADED**:
`belton-brick-reverb` (+0.17..+0.20 dB, residual -20..-25 dB), `eqd-ghost-echo` (-2.77 dB), `madbean-ping` (-0.31 dB), all at default controls.
Typecheck 0, runtime suite 748/0, Belton tests 8/8. Chain and player bytes were not compared (re-pin only).

Rest filled in by the release run (tags, published install).
