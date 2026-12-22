# Builder parts round 3: rows from the saved datasheets

Task `task_5ffe6cde256b`, 2026-12-22, worktree `registry-builder-parts-2`
(branch `indiejoseph/registry-builder-parts-2`, on round 1 commit `ad0b1dc`).
Inputs: `core-missing-parts/builder-parts-round2.md` (conventions and the
"not added" verdicts superseded below) and the manufacturer sheets saved by
the datasheet hunt under
`artifacts/part-datasheet-hunt/parts/` (report
`parts/datasheet-hunt-2026-12-22.md` there lists files and hosts). Every PDF
was opened here (`pdftotext`, plus page renders for the two scans); no figure
in the hunt report was trusted unverified.

Rules applied, per the task and the existing registry conventions
(`registry-data/bjt.ts` forms 1-2, `jfet.ts` form 3, `opamp.ts`):

- A figure comes from a printed TYP, or the geometric midpoint of a printed
  two-sided MIN..MAX gain bin / the arithmetic midpoint of a printed voltage
  or current range, at the stated condition, with the working shown.
- MIN-only or MAX-only figures never yield a value: that parameter is omitted
  (the stamp keeps its class default). Grade and rank figures are never
  borrowed: PN2222 is not PN2222A, 2N2907 is not 2N2907A, BC337's 16/25/40
  classification rows are not BC337, BC184C's DC bin is not BC184's.
- A BJT's polarity is structural (from the device), never a registry value:
  2N2907's row asserts no polarity.
- No version bump, no release, no push. Nothing outside the worktree edited.

Superseded round-2 verdicts: PN2222 (was "alias to PN2222A rejected"), 2N2907
(same), 2N3565 (was "no sheet obtained"), BC184 (was "only the BC184C sheet
was obtained"), BC109B (was "not added" as an alias of unbinned BC109; here it
takes its own rank row, the BC108B precedent).

## Table — the ten parts

| part | outcome | file (hunt path) | page | quoted line |
|---|---|---|---|---|
| PN2222 | **row, BF-only**: BF geometric midpoint of the bare part's own 150 mA DC bin; no IS (no VBE(on) row; VBE(sat) MAX-only) | `parts/bjts/PN2222/datasheets/onsemi-pn2222t-d.pdf` (onsemi PN2222T/D, June 2024 Rev. 4) | 2 | `hFE DC Current Gain, VCE = 10 V, IC = 150 mA, MIN 100 MAX 300` → BF 173.2050808 (150 mA disclosed, PN2222A precedent); the 0.1 mA row is MIN-only 35 |
| 2N2907 | **row, BF-only** (PNP; polarity structural): BF geometric midpoint of the bare-2N2907 row; no IS (no VBE(on) row; VBEsat MAX-only) | `parts/bjts/2N2907/datasheets/philips-2n2907-m3d125.pdf` (Philips Semiconductors, 2N2907; 2N2907A Product Specification 1997 May 30, M3D125, via circuits-diy host) | 4 | `hFE DC current gain, VCE = -10 V, 2N2907: IC = -150 mA MIN 100 MAX 300` → BF 173.2050808 (the bare -0.1/-1/-10 mA rows are MIN-only 35/50/75) |
| 2N3565 | **row, BF-only**: BF geometric midpoint of the DC bin; no IS (the sheet prints no VBE row at all) | `parts/bjts/2N3565/datasheets/nj-2n3565-scan.pdf` (New Jersey Semi-Conductor Products, Inc. 2N3565-PN3565 sheet, scan, via njsemi.com host; read visually) | 1 | `hFE DC Current Gain, IC = 1.0 mA, VCE = 10 V: MIN 150 MAX 600` → BF 300 (the dagger hFE row is MIN-only 70 at 100 uA) |
| BC337 | **row, BF-only**: BF geometric midpoint of the unbinned hFE1 row; no IS (VBE(on) MAX-only). The 16/25/40 classification rows are ranked parts and were not used | `parts/bjts/BC337/datasheets/onsemi-bc337-fsc-d.pdf` (onsemi BC337-FSC/D, April 2024 Rev. 3) | 2 | `hFE1 DC Current Gain, VCE = 1 V, IC = 100 mA, MIN 100 MAX 630` → BF 250.998008 (BC327 precedent; 100 mA disclosed; hFE2 MIN-only 60 at 300 mA) |
| 2SK117 | **row, full channel**: Vt0 arithmetic midpoint of VGS(OFF), Beta by the square law from the IDSS midpoint; \|Yfs\| TYP not used | `parts/jfets/2SK117/datasheets/toshiba-2sk117.pdf` (Toshiba 2SK117, 2003-03-25, via Reichelt CDN host) | 1 | `Gate-source cut-off voltage VGS(OFF), VDS = 10 V, ID = 0.1 uA: MIN -0.2 MAX -1.5 V` → -0.85 V; `Drain current IDSS (Note), VDS = 10 V, VGS = 0: MIN 1.2 MAX 14 mA` → 7.6 mA → Beta 1.0519031e-2 |
| BC183 | **row**: IS derived from the VBE(on) midpoint; BF is the small-signal hfe midpoint because both DC hFE rows are MIN-only (the 2N2222A/2N4401 precedent) | `parts/bjts/BC183/datasheets/fairchild-bc183.pdf` (Fairchild BC183 Rev. A, June 2007, via DigiKey media host) | 1 | `VBE(on) Base-Emitter On Voltage, VCE = 5V, IC = 2mA: MIN 0.55 MAX 0.7 V` → midpoint 0.625 V → IS 6.3312899e-14; `hfe Small Signal Current Gain, VCE = 5V, IC = 2mA, f = 1KHz: MIN 125 MAX 900` → BF 335.4101966 |
| OPA2604 | **row + catalog entry**: dual sections entry at AOL TYP 100 dB; GBW TYP 20 MHz at the printed G = 100 condition (OPA604AP precedent); IB TYP and Vos MAX magnitudes recorded with direction `unsigned` (no IB MAX / IOS MAX cells are printed, so those fields are absent, not filled); swing pair absent under D4 | `parts/op-amps/OPA2604/datasheets/ti-opa2604-sbos006a.pdf` (TI SBOS006A, September 2000, revised December 2015, via DigiKey media host) | 5 (specs), 3 (pins), 24 (orderables) | `Open-loop voltage gain, VO = +-10 V, RL = 1 kOhm: MIN 80 TYP 100 dB` → openLoopGain 100000; `Gain-bandwidth product, G = 100: TYP 20 MHz`; `Input bias current, VCM = 0 V: TYP 100 pA`; `Input offset voltage: TYP +-1 MAX +-5 mV`; swing printed but untyped: `Voltage output, RL = 600 Ohm: MIN +-11 TYP +-12 V` |
| BC184 | **row, IS-only**: IS derived from the VBE(on) midpoint; BF omitted (DC hFE MIN-only and no small-signal row printed; BC184C's bin is the C grade's and was not borrowed) | `parts/bjts/BC184/datasheets/fairchild-bc184.pdf` (Fairchild BC184 Rev. 1.0.0, September 2007, via DigiKey media host) | 2 | `VBE(on) Base-Emitter On Voltage, VCE = 5V, IC = 2mA: MIN 0.55 MAX 0.7 V` (TYP blank) → midpoint 0.625 V → IS 6.3312899e-14; `hFE` rows are MIN-only (100 at 10 uA, 130 at 100 mA) |
| 2N5172 | **row**: IS derived from the VBE(on) midpoint and BF from the DC bin, both at the printed 10 mA pulse-test bias; the small-signal hfe row at the same bias not used | `parts/bjts/2N5172/datasheets/fairchild-2n5172.pdf` (Fairchild 2N5172, 1997, via DigiKey media host) | 2 | `VBE(on) Base-Emitter On Voltage, VCE = 10 V, IC = 10 mA: MIN 0.5 MAX 1.2 V` → midpoint 0.85 V → IS 5.2556761e-17; `hFE DC Current Gain, VCE = 10 V, IC = 10 mA: MIN 100 MAX 500` → BF 223.6067977 |
| BC109B | **row** (own gain-rank entry, never an alias of unbinned BC109): BF is the printed B-rank TYP, IS from the family VBE TYP (the BC107B/BC108B precedent) | `parts/bjts/BC109B/datasheets/philips-bc107-bc108-bc109-m3d125.pdf` (Philips Semiconductors BC107/108/109 Product Specification 1997 Sep 03, M3D125, via circuits-diy host) | 4 | `hFE DC current gain, IC = 2 mA, VCE = 5 V: BC107B; BC108B; BC109B MIN 200 TYP 290 MAX 450` → BF 290 (datasheet); `VBE base-emitter voltage, IC = 2 mA, VCE = 5 V: MIN 550 TYP 620 MAX 700 mV` → IS 7.6822511e-14 |

## Notes

- **Single-parameter rows are the outcome, not a gap.** PN2222, 2N2907, 2N3565
  and BC337 are BF-only and BC184 is IS-only because their sheets' other
  figure is one-sided or absent (hat rows in the table). The omitted
  parameter keeps its class default at the stamp, exactly as the existing
  PN2222A (BF-only) and MPSA06 (IS-only) rows behave.
- **BC183's BF source.** The only two-sided gain figure on its sheet is the
  1 kHz small-signal hfe bin; it is admitted under the shipped 2N2222A /
  P2N2222A / 2N4401 precedent for sheets whose DC rows are MIN-only. Where a
  DC bin exists (2N5172, BC109B) the DC figure is used and any small-signal
  row is left alone.
- **OPA2604 input figures** are partial by print: SBOS006A p5 prints IB as a
  TYP-only cell (100 pA) and IOS as TYP-only (+-4 pA), while Vos prints
  TYP +-1 / MAX +-5 mV. The record therefore states the IB TYP and the Vos
  MAX magnitudes and omits the two MAX fields the sheet does not print;
  direction is `unsigned` (no sign anywhere, and both schematics are
  symbol-only diagrams), so no nominal bias current is stamped. Its swing
  row is printed at +-15 V and stays untyped under the D4 freeze, listed in
  `opampOutputSwingAbsent` with that reason.
- **Changed files**: `packages/compiler/src/registry-data/bjt.ts` (+PN2222,
  2N2907, 2N3565, BC337, BC183, BC184, 2N5172, BC109B), `jfet.ts` (+2SK117),
  `opamp.ts` (+OPA2604 record and swing-absent row), `part-catalog.ts`
  (OPA2604 sections entry), tests `builder-parts-round3.test.ts` (new),
  `builder-parts-round2.test.ts` (PN2222/2N2907 superseded),
  `registry-data.test.ts` (inventory counts 34->35 op-amp, 37->38 JFET,
  142->150 BJT). No `part-number.ts` change: every new id is canonical as
  printed, and PN2222 still does not fold to PN2222A.
- **Verification**: `bun run --cwd packages/compiler typecheck` clean;
  `bun test packages/compiler/tests` — 1086 pass, 0 fail.
