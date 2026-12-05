# Release prep: compiler 0.23.10 / runtime 0.20.12 / chain 0.1.44 / player 0.2.42 (2026-12-03, charge pump behind a series diode, positive doubler)

**Status: PUBLISHED 2026-12-03.** Four tags live on npm, published by CI with provenance from
main `435055c`, one at a time, each after the previous was visible on the registry:
`compiler-v0.23.10`, then `runtime-v0.20.12`, `chain-v0.1.44` and `player-v0.2.42`.
Checked from an empty directory: the four install with a clean `npm ls --all` (core 0.19.1 deduped).
The published compiler's `dist/device-laws.js` is byte-identical to the candidate the gate ran on, and
the published runtime's `v2_dsp.wasm` is byte-identical to 0.20.11's.
Nothing is deployed.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.1 | 0.19.1 (unchanged) | no change; not tagged |
| compiler | 0.23.9 | 0.23.10 | the charge-pump derivation (`device-laws.ts`), the registry field `chargePumpDoublerSourceOhms` and its value on the ICL7660, ICL7660A and ICL7660S records |
| runtime | 0.20.11 | 0.20.12 | no source change; exact re-pin (compiler 0.23.10) |
| chain | 0.1.43 | 0.1.44 | no source change; exact re-pin |
| player | 0.2.41 | 0.2.42 | no source change; exact re-pin |

## What changed

One commit, `30c529e` on main: the cherry-pick of `3f5637e` from the worker branch
`indiejoseph/pump-doubler` onto origin/main `9bde2e0`, at the owner's word ("release it", 2026-12-03).
The worker branch was cut from a merge of the LOCAL main, which holds unreleased work (DIP switch,
CD4015B, CD4046B, OA1154, runtime retry changes); none of that is in this release. The cherry-pick
applied without conflict.

- **Rule A, supply through one series diode.** A pump whose supply-input node has no declared
  voltage, fed by exactly one diode (not an LED, not a zener) from a node with a declared positive
  voltage, reads that voltage minus the diode's nominal drop: the forward voltage its own stamped
  law gives at 10 mA. Zero or several such diodes: unchanged (`no-input`).
- **Rule B, positive doubler.** By connectivity and pin roles only: CAP+ on a node with the pump and
  one capacitor; the capacitor's other node holding it, a diode from the supply input (cathode there)
  and a second diode (anode there); the second diode's cathode node gets a `voltage-source` section
  `2 x VIN - VF - VF` with `chargePumpDoublerSourceOhms`. The ICL7660, ICL7660A and ICL7660S records only (the three whose datasheet the figure was read
  from); MAX1044, TC1044S, TC7662B, LT1054 and LTC1144 carry no doubler figure and do not get rule B.
- Source for the doubler: Renesas FN3179 (ICL7660S/ICL7660A), "Positive Voltage Doubling", pp.10-11,
  read by the reviewer: output "(2V+) - (2VF)", source impedance "approximately 60" ohm at 5 V, 10 mA.

Limits, stated: the derived rail is a fixed source set at compile time. No ripple, no oscillator, and
the pump draws no current from its supply node, so behind a series diode that node floats near the
rail it is fed from (9.84 V read on one 9 V board) instead of sitting one drop below it. The nominal
drop uses the diode's registry law at 10 mA whatever the real load (1N5817: 0.119 V).

## Corpus effect (measured 2026-12-03)

`deploy/scripts/engine-shift.ts`, live `npm:compiler=0.23.9,runtime=0.20.11,chain=0.1.43,player=0.2.41`
against a candidate holding the compiler packed (`npm pack --ignore-scripts`) from the release clone at
`30c529e` beside the published runtime 0.20.11 (runtime fingerprints: same bytes). WASM console,
48 kHz, defaults, silence and 220 Hz at 0.02 / 0.1 / 0.5 V peak, bound -100 dB fixed before the run.
Corpus: the 207 tracked `.vdsp` of artifacts `2ddbe674e` (exported clean), the website's API templates
and pedals, and two community-board circuits that are not in the corpus (Keeley Fuzz Bender, Death By
Audio Echo Dream 2): 220 documents, 169 compile on both, 51 compared by diagnostics only. 167 of the
169 compile to the same program on both engines (identical by construction); 2 differ and were
rendered. Self-check PASS.

Verdicts: IDENTICAL 219, WITHIN-BOUND 0, SHIFTED 1, DEGRADED 0. Exit 1.

- SHIFTED `keeley-fuzz-bender.vdsp` (extra, not corpus): +7.90 dB at 0.1 V, +3.82 dB at 0.5 V re
  live. This is the change the release is for: a MAX1044 behind a series 1N5817 was compiled as open
  and the op-amps' negative supply fell back to the circuit-wide supply; it now reads -8.88 V
  (TS reference runtime, 2 s settle).
- `dba-echo-dream-2.vdsp` (extra): program differs (doubler rail now derived), output IDENTICAL at
  defaults. Its op-amp (MC33172P) is not executed for another reason, so this says little.

No tracked artifact and no site template or pedal changes program.

## Gates

Release clone at origin/main `9bde2e0` plus `30c529e`, 2026-12-03:

- Before the version moves: `bun install` exit 0, `bun run typecheck` exit 0, `packages/compiler`
  983 pass / 0 fail, `bun run --cwd packages/runtime build:wasm` ok (tracked wasm unchanged).
- After the version moves: `bun install` exit 0 (lockfile unchanged), `bun run typecheck` exit 0,
  `bun run build` exit 0, root `bun test` 2868 pass / 0 fail.
- `git diff --check`: clean.
- Reviewer's own checks on the worker branch before the cherry-pick: the derivation diff read; FN3179
  read for the doubler formula and the 60 ohm figure (the plain ICL7660 record's figure was not
  re-read against its own sheet).

Worker claims not re-run by the reviewer: the tests T1-T3 failing before the change; a 1 kohm load
solve. Not compared with a switched simulation or hardware.
