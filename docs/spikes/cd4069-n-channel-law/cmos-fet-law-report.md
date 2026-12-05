# CD4069UB-class N-channel FET: sourcing table, engine capability, and sweep-shape prototype

> Sourcing and measurement for the CD4069 N-channel law. The change it led to is `task2-report.md`, released in compiler 0.23.5. Moved here on 2026-12-05 from a worker worktree's gitignored `tmp/`; the logs, scripts and downloads it cites under `tmp/` are not committed.

- **Date**: 2026-11-28
- **Worktree**: `/home/joseph/projects/VesselDSP/core/cmos-fet-turn-on`
- **Base**: core origin/main `6993b27` ("Release 0.20.6 record: status PUBLISHED"); `git log -1` confirmed before any work. No source change was made; everything below is under `tmp/`.
- **Circuit**: `$PUP = /tmp/claude-1000/-home-joseph-orca-workspaces-workbench-nonlinear-subspace/8bb36a76-a022-48eb-aa77-e1a9b9e1e7a0/scratchpad/dispatch-cmos/pup-6.vdsp` (read-only, sha256 `dd64a7d34a0d7749b65dbcc364c8fec5452ad7152e3fe08a2f1877f4453e67c7`).
- **What this is**: sourcing + measurement, not an engine change. The request to change the registry/engine is a later owner decision.

## Scope and honesty rules used here

- Every datasheet/manual number below is one I read from a file downloaded into `tmp/downloads/` **in this session**; URL and sha256 are in the table below. The only other numbers are quoted from the coordinator's inputs, with the file and origin named.
- I did **not** decide whether any source is admissible. The registry's existing rules are quoted, and each candidate is placed against them; the owner decides.
- A blocked/unreadable source is listed as blocked. I did not paraphrase one from memory.
- The forum plot is used only through the coordinator's by-eye table (`dylan-plot-reading.md`), not as if it were a printed datasheet value.
- No parameter was tuned to make the phaser look good. Every candidate set is a row of the Part 1 tables; the one exception is explicitly labelled **SENSITIVITY ONLY**.

---

## 0. Sources downloaded this session

All files are in `tmp/downloads/`; `sha256sum *` is in `tmp/downloads/SHA256SUMS.txt`.

| Key | Document | URL | sha256 |
|---|---|---|---|
| TI-CM | Texas Instruments, `CD4069UB CMOS hex inverter`, SCHS054E, Nov 1998 – rev Jan 2019, 34 pp. | https://www.ti.com/lit/ds/symlink/cd4069ub.pdf | `f15ea92547b91f1c436b115bca1bcfcd095ad7397e7e6bd1e5b65715373ccef9` |
| REN-CM | Intersil/Renesas, `CD4069UBMS CMOS Hex Inverter`, FN3321 Rev 0.00, Dec 1992, 8 pp. | https://www.renesas.com/en/document/dst/cd4069ubms-datasheet | `8ef4028abc72fa879091d2d63ae2e32efaf0325fad5be3d75e5e34e1890d0222` |
| FSC-CM | Fairchild, `CD4069UBC Inverter Circuits`, Oct 1987 – rev Apr 2002, 7 pp. (DigiKey mirror) | https://media.digikey.com/pdf/Data%20Sheets/Fairchild%20PDFs/CD4069UBC.pdf | `3fc2f11a687f284d577406ec92e47507f2d107337a0ca74169bdd670eaa3db02` |
| ON-CM | onsemi, `Hex Inverter MC14069UB`, MC14069UB/D Rev. 12, Aug 2025, 9 pp. | https://www.onsemi.com/download/data-sheet/pdf/mc14069ub-d.pdf | `2d2ea5f77291e460796ab3b98f140a8f9aa908c32afe73331ea3d7496ff98946` |
| RCA-M | RCA Solid State Division, `COS/MOS Integrated Circuits Manual`, CMS-272, 1979, 170 pp. (Internet Archive scan) | https://archive.org/download/cms-272-rca-cosmos-manual/CMS-272-RCA-Cosmos-Manual.pdf | `cdbd47e62f2b7ace824a94da255bd5a400c580eee313d0ee4cb2ebbeb51d5eb4` |
| TI-AN | Texas Instruments, `Understanding Buffered and Unbuffered CD4xxxB Series Device Characteristics`, SCHA004, Oct 2002 (Harris 1992 / RCA ICAN-6558) | https://www.ti.com/lit/an/scha004/scha004.pdf | `365758089c2cbb45abace1faa4104bd177132a5be67a43c1a6a8fd7024667572` |
| TI-49 | Texas Instruments, `CD4049UB and CD4050B`, SCHS046L, Aug 1998 – rev Feb 2026 | https://www.ti.com/lit/ds/symlink/cd4049ub.pdf | `f198d3d0299858ff3771f73be0cfa96a95ebec0078354fa0437535ac59449369` |
| ON-49 | onsemi, `Hex Buffers MC14049UB`, MC14049UB/D Rev. 11, Mar 2022 | https://www.onsemi.com/download/data-sheet/pdf/mc14049ub-d.pdf | `5ffebc608e7f751115e8ce74c8b0021f451be499e33aaa1f3219a97c6379cfef` |
| TI-09 | Texas Instruments/Harris, `CD4009UB, CD4010B`, SCHS020C, rev Oct 2003 (scanned) | https://www.ti.com/lit/ds/symlink/cd4009ub.pdf | `1d1c975eae5e950895824f018e21e73001f6ded0c063a62dbb6b7a8291efdcce` |
| KICAD-HEF | Bordodynov `HEF4000.lib`, pinned commit `a8688952` | https://raw.githubusercontent.com/kicad-spice-library/KiCad-Spice-Library/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/sub/HEF4000.lib | `528dd8d15028c9c96b7e08db64d0aa2ce65e17b60b5cd89db746fe380bbe0a7d` |
| KICAD-4069 | Bordodynov folder `4069Ub&Xhcu04.sub`, same commit | https://raw.githubusercontent.com/kicad-spice-library/KiCad-Spice-Library/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/sub/4069Ub%26Xhcu04.sub | `bed29dd72ee518967434265fc235f657aad2d9c8aac98cd2ff8e82adcfcf11c1` |
| NXP-74 | Nexperia `74HCU04` datasheet — **BLOCKED** | https://assets.nexperia.com/documents/data-sheet/74HCU04.pdf | `17d1964931532df3f01a1eb7004c8439810dcf6fcfe9b168aea722dfbfb714c3` (417-byte Akamai HTML "Access Denied", not a PDF) |
| ST-69 | ST `HCF4069UB` datasheet — **BLOCKED/FAILED** | https://www.st.com/resource/en/datasheet/hcf4069ub.pdf | no file: curl failed with HTTP/2 stream error, empty response |

Input files (coordinator-owned, read-only):

| File | sha256 |
|---|---|
| `pup-6.vdsp` | `dd64a7d34a0d7749b65dbcc364c8fec5452ad7152e3fe08a2f1877f4453e67c7` |
| `dylan-plot-reading.md` | `dd0faabe62df3a4f3d7bc3f7d3d70b9b1eb0f7f33108135f310166c63a2ac5df` |
| `prior-sourcing-report-2026-11-27.md` | `82a002a16dc45bb0775667830080e475e0bcee5d8c9b64afa0c8a5875c4287a9` |
| `coordinator-shape-probe.ts` | `d013205efde64ef4ea6538f742ce234838a76c5ed2dd7721eed830468b6fdc1b` |
| `dylan159-4069-gds-vs-vgs-attachment-42433.png` | `35d0fef43a7a9d5120c42f6589bcddee7551585c19c3bb81b8ea7cd41902e812` |

The PNG was not re-read for values; the coordinator's table in `dylan-plot-reading.md` is the input, as instructed. The prior sourcing report was used to avoid redoing established work; the numbers that drive the candidate table (RCA 1.5 V, RCA K' table, TI/Renesas/Fairchild/onsemi IOL rows, TI Figure 4, SCHA004, the two KiCad model lines) were re-read from the downloaded files above, and the hashes match the prior report's hashes for the same documents. The other-part context rows (D15) were re-read from the downloaded TI-49, ON-49 and TI-09 files as well.

---

## 1. The engine's law (confirmed from code, needed for every arithmetic below)

The task's statement of the law is correct, for `channelLengthModulation = 0`, which is what the inverter lowering stamps:

- `packages/runtime/src/reference-runtime.ts:7895` — `const beta = stamp.transconductance;`
- `:7922` — `const driveRaw = gateSource - stamp.thresholdVolts;` (after the p-channel sign at `:7851-7861`)
- `:7978-7990` triode: `current = beta * drainSource * (2 * drive - drainSource) * (1 + lambda * drainSource)`; `gds = 2*beta*(drive - drainSource)*(1 + lambda*drainSource) + beta*drainSource*(2*drive - drainSource)*lambda`. With `lambda = 0`: **Id = beta·Vds·(2·Vov − Vds)**, **gds = 2·beta·(Vov − Vds)**.
- `:8001-8005` saturation: `current = beta * drive * drive * (1 + lambda * drainSource)`; `gds = beta*drive*drive*lambda + (dc ? 1e-12 : 0)`. With `lambda = 0`: **Id = beta·Vov²**, **gds = 0 in the transient; 1e-12 S in the operating-point pass**.
- `packages/compiler/src/lower.ts:946-949` and `:961-964` stamp `thresholdVolts: law.thresholdVolts ?? 2.0`, `transconductance: law.transconductance`, `channelLengthModulation: 0`, `subthresholdVolts: 0` on both the p and the n FET of an inverter.

So the engine's `beta` is the Shichman–Hodges coefficient `K = K'·(W/L)` in the saturation form `Id = K·Vov²`, and the triode form above. The same `beta` and `thresholdVolts` are used for both channels (see §3.3, item 3).

---

## 2. Part 1 — sourcing table

### 2.1 Threshold candidates

| # | Source and exact location | What is printed / read | Conditions | Implied engine value, arithmetic | Weaknesses |
|---|---|---|---|---|---|
| T1 | RCA `CMS-272`, printed p4 (PDF p6), §I "Threshold Voltage" — RCA-M | *"conduction starts at a point defined as the 'threshold voltage' (typically 1.5 volts for both types of devices)."* | None stated: family prose, no part number, no test current, no VDD/VDS/temperature | `thresholdVolts = 1.5` V (transcribed TYP; no midpoint). This is the value already in `cmosHexInverterNmosRecords`. | Family-level, not a CD4069UB row; 1979 Internet Archive scan (mirror); no test current; already the registry value by owner ruling 2026-11-27. |
| T2 | Renesas `CD4069UBMS`, p2 Table 1 — REN-CM | `N Threshold Voltage VNTH, VDD = 10V, ISS = −10uA: MIN −2.8, MAX −0.7 V` | VDD = 10 V, ISS = −10 µA, TA = +25 °C; Group A Subgroup 1 | Magnitude limits 0.7 V … 2.8 V; midpoint `(−2.8 + −0.7)/2 = −1.75 V`, magnitude **1.75 V** under the engine's positive Vth convention. | MIL radiation-hardened part; no document read states it shares a die/process/limits with commercial CD4069UBE; a MIN/MAX spread of 0.7–2.8 V is huge, and the midpoint is not a typical. |
| T3 | dylan159 forum measurement, freestompboxes t=32247 / p292430 / attachment 42433, **as read by eye in `dylan-plot-reading.md`** | N-series points 1.52 V → 0.25 mS, 2.22 V → 2.28 mS; straight line through that stretch | Forum bench measurement of two chips; VDS **not stated**; axis titles absent; ±0.05 V, ±0.1 mS reading uncertainty | Slope `(2.28 − 0.25) mS / (2.22 − 1.52) V = 2.90 mS/V`; zero crossing `1.52 − 0.25/2.90 = 1.434 V` → **1.43 V**. (The plot's low point, 1.20 V → ~0.03 mS ≈ 30 k, is deliberately not used for the straight-line fit.) | Hobbyist measurement read by eye; no VDS condition; only two chips; author is a handle, not a named person; not a datasheet. |
| T4 | Bordodynov `HEF4000.lib`, line 123 (KICAD-HEF) | `.model Hefn vdmos vto=1.3 kp={speed*1.1m*M} lambda=15m rs={50/speed/m} mtriode=2.5` | Not stated; LTspice VDMOS; wrong part (Philips/NXP `HEF4069UB`) | `thresholdVolts = 1.3` V (read verbatim). | Community model for a different manufacturer's 4069; VDMOS syntax; `M` is not defaulted in the `.subckt` header (`params: speed=1`), so the caller must supply it or `kp` can be 0; cross-part transfer needs an owner ruling. |
| T5 | `4069Ub&Xhcu04.sub`, lines 96-107 (KICAD-4069) | `.MODEL CD4069BN NMOS (LEVEL=1 VTO=2.1 KP=2.9M …)` | Not stated; SPICE level 1; no W/L on the `M2` instance | `thresholdVolts = 2.1` V (read verbatim). | No author/attribution in the file; not manufacturer-hosted; no revision/provenance; cannot be `community` as the loader defines it (no named author). |
| T6 | TI `CD4069UB`, Fig. 1 (p8) — TI-CM | "Minimum and Maximum Voltage Transfer Characteristics", VDD = 5/10/15 V; output falls from VDD as VIN rises | VDD = 5/10/15 V; TA not separately stated on the figure; curves are min/max die | **Not read as a threshold.** The knee is the whole-inverter switching characteristic (both devices); it moves with VDD and with the min/max die. No unambiguous NMOS VGS(th) can be extracted without the PMOS law. | Plot of the complete inverter, not a VGS(th) measurement; reading the knee is not an approved derived form. Listed so it is not mistaken for a missed source. |
| T7 | TI-CM p6, FSC-CM p2, ON-CM p3, REN-CM p2 — `VIL`/`VIH` rows | Logic input limits, e.g. TI `VIL MAX 2 V, VIH MIN 8 V at VDD = 10 V` | Logic levels | **Not a threshold candidate.** VIL/VIH are input logic guarantees, not MOS VGS(th). | Different quantity. |
| T8 | RCA `CMS-272`, printed p153 (PDF p155), Fig. 214 — RCA-M | CD4007A **p-device**: `VTH = 0.7 V (MIN), 2.0 V (TYP), 2.3 V (MAX)` | CD4007A, p-channel, conditions not printed on the figure | Not a CD4069UB NMOS candidate. | Wrong channel (p), wrong part (CD4007A). |
| T9 | Renesas `CD4049UBMS` FN3315 p3 | Same MIL `VNTH −2.8 … −0.7 V` limits as T2 | VDD = 10 V, ISS = −10 µA, +25 °C | Not a CD4069UB candidate. | Different part (CD4049UBMS), same MIL family caveat. |

**T3 arithmetic, step by step (the only threshold that needs it):**

```
slope  = (2.28e-3 − 0.25e-3) S / (2.22 − 1.52) V
       = 2.03e-3 / 0.70 = 2.90e-3 S/V = 2.90 mS/V
zero   = 1.52 − 0.25e-3 / 2.90e-3 = 1.52 − 0.0862 = 1.4338 V
beta   = slope / 2 = 1.45e-3 A/V²      (because gds = 2·beta·Vov in triode at Vds→0)
```

The `beta` from the same row is listed under D9 below; the threshold and beta are one candidate set, not independent choices.

### 2.2 Drive-strength (beta) candidates

For every row, the conversion uses the engine's triode law with the row's own VGS, VDS and an assumed Vth = 1.5 V (the RCA prose value; T2's 1.75 is shown separately in the candidate matrix). The test point is in triode because VDS < VGS − Vth at all six IOL rows.

```
beta = Id / [ VDS · (2·(VGS − Vth) − VDS) ]
```

| # | Source and exact location | Printed / read value | Conditions | Implied beta, arithmetic | Weaknesses |
|---|---|---|---|---|---|
| D1 | TI-CM p5, `IOL` row (also FSC-CM p2, ON-CM p3) | `IOL TYP 1 mA` | VIN = 5 V, VDD = 5 V, VO = 0.4 V, TA = 25 °C | `1e-3 / [0.4·(2·3.5 − 0.4)] = 1e-3/2.64 = 3.79e-4` | TYP at one high-overdrive bias; the part's own curve flattens at high Vov, so extrapolating a single square-law beta to the 1.4–1.8 V gate region is a derived form, not a printed value. |
| D2 | Same row, `IOL MIN` | `0.51 mA` | same | `0.51e-3/2.64 = 1.93e-4` | MIN is a limit, not a typical; even weaker than D1. |
| D3 | TI-CM p5-6, `IOL TYP 2.6 mA` | 2.6 mA | VIN = 10 V, VDD = 10 V, VO = 0.5 V, 25 °C | `2.6e-3/[0.5·(2·8.5 − 0.5)] = 2.6e-3/8.25 = 3.15e-4` | Same; higher Vov, more curve flattening. |
| D4 | Same row, `IOL MIN 1.3 mA` | 1.3 mA | same | `1.3e-3/8.25 = 1.58e-4` | MIN limit. |
| D5 | TI-CM p5-6, `IOL TYP 6.8 mA` | 6.8 mA | VIN = 15 V, VDD = 15 V, VO = 1.5 V, 25 °C | `6.8e-3/[1.5·(2·13.5 − 1.5)] = 6.8e-3/38.25 = 1.78e-4` | Same; the furthest extrapolation from the phaser's 1.1–1.8 V gate region. |
| D6 | Same row, `IOL MIN 3.4 mA` | 3.4 mA | same | `3.4e-3/38.25 = 8.89e-5` | MIN limit. |
| D7 | FSC-CM p2, `IOL TYP 0.88 / 2.25 / 8.8 mA` (a second commercial 4069) | 0.88 / 2.25 / 8.8 mA | VDD = 5/10/15 V, VO = 0.4/0.5/1.5 V, +25 °C | `3.33e-4`, `2.73e-4`, `2.30e-4` (same denominators as D1/D3/D5) | Second commercial vendor; no threshold row; TYP only. |
| D8 | ON-CM p3, `IOL TYP 0.88 / 2.25 / 8.8 mA` (MC14069UB) | same | same | same as D7 | Different part (Motorola MC14069UB); the owner's 2026-11-27 ruling explicitly did **not** extend the RCA prose to MC14069UB. |
| D9 | REN-CM p2, `IOL5/10/15 MIN 0.53 / 1.4 / 3.5 mA` | 0.53 / 1.4 / 3.5 mA | VDD = 5/10/15 V, VO = 0.4/0.5/1.5 V, +25 °C | `2.01e-4`, `1.70e-4`, `9.15e-5` | MIL MIN-only; no TYP; same die-identity caveat as T2. |
| D10 | RCA-M p152 (PDF p154), §XIII "MOS Design Parameters"; p153 Fig. 215(a) | `K'n TYP 8 µA/V²` (range 6/8/10); **CD4007A n-device** `W = 7.5 mil, L = 0.2 mil, K' = 8 µA/V²` | Process table; geometry printed only for CD4007A | `W/L = 7.5/0.2 = 37.5`; `K = K'·(W/L) = 8e-6 × 37.5 = 3.0e-4`; with the range, 2.25e-4 … 3.75e-4 | **Wrong device geometry**: the manual prints W/L only for CD4007A, not for CD4069UB; `mosfet.ts`'s own note says K'×W/L would need the CD4069's geometry. |
| D12 | Bordodynov `HEF4000.lib` line 123 (KICAD-HEF) | `kp={speed*1.1m*M}`, `mtriode=2.5` | VDMOS; wrong part (`HEF4069UB`) | If VDMOS `kp` is mapped to the engine's `beta`: `1.1e-3` (with speed = M = 1) | VDMOS `kp` is not the engine's beta by definition; wrong manufacturer/part; `M` default missing. |
| D13 | `4069Ub&Xhcu04.sub` lines 96-107 (KICAD-4069) | `LEVEL=1 VTO=2.1 KP=2.9M`; no W/L on the instance | SPICE level 1 | With SPICE's default W = L (W/L = 1), saturation `Id = (KP/2)(W/L)Vov²` → `beta = KP/2 = 1.45e-3` | Unattributed; default W/L assumption; the model's VTO = 2.1 is far above the measured turn-on; cannot be `community` (no named author). |
| D14 | TI-AN p11, "Typical output impedance" | `400 Ω` (buffered) / `200 Ω to 400 Ω` (unbuffered) | VDD = 5 V, VO = ±0.4 V; no VGS stated | Cannot be converted: `R = 1/[2·beta·(VGS − Vth)]` needs the VGS at which 400 Ω was measured; the table does not print it. | No bias point, no VGS, family-level; not a candidate parameter set. |
| D15 | TI-49 p5-6; ON-49 p2; TI-09 p2 | CD4049UB `IOL 2.6/3.2/8/24 mA`; MC14049UB `3.2/8/24 mA`; CD4009UB `2.6/3/8/24 mA` | VDD = 4.5/5/10/15 V, VO = 0.4/0.5/1.5 V, +25 °C | ~6× the CD4069's drive; not a CD4069 candidate | Different, buffered/stronger parts. Listed to show they were examined and are not transferable. |

**D11 (not a separate candidate set)** — TI-CM Fig. 4 (p8, "Typical Output Low (Sink) Current Characteristics") is the same curve family as D1-D6, read at saturation instead of at the IOL point: ~4.2 / ~14.2 / ~27.5 mA at VGS = 5/10/15 V, which under the saturation law gives `4.2e-3/3.5² = 3.43e-4`, `14.2e-3/8.5² = 1.97e-4`, `27.5e-3/13.5² = 1.51e-4`. It is not a separate source and is not a separate candidate set in §4.5; the distinct IOL points (D1-D6) are run instead.

The RCA manual's equation form, read from p152 and p153:

- p152 Eq. (13-3)/(13-4): triode `ID = (µε/2tox)(W/L)[2(VGS−VTH)VDS − VDS²]`, saturation `ID = (µε/2tox)(W/L)(VGS−VTH)²`; `K = K'·(W/L)`.
- p153 Eq. (13-6): `ID = K(VGS−VTH)²`. Comparing with the engine's saturation `Id = beta·Vov²` gives `beta = K = K'·(W/L)`, which is the conversion used in D10.

### 2.3 Turn-on-shape (subthresholdVolts) candidates

| # | Source and exact location | What is printed / read | Implied S, arithmetic | Weaknesses |
|---|---|---|---|---|
| S1 | No manufacturer document found | **No CD4069UB datasheet, MIL sheet, or RCA manual page read prints a subthreshold slope, a soft-knee voltage, or an `ID` vs `VGS` plot below threshold.** TI-CM, FSC-CM, ON-CM, REN-CM and RCA-M print logic limits, `IOL` rows and output characteristics only. RCA-M Fig. 3 (printed p4) is an idealized sketch with a hard `VTH` marker. | No value. | This is the central gap: the engine has a `subthresholdVolts` field, but no manufacturer source for it exists in the documents read. |
| S2 | dylan159 plot, via `dylan-plot-reading.md` | `gds ≈ 0.03 mS at Vgs 1.20 V` (~30 k), `0 at 1.05 V` (open), `0.25 mS at 1.52 V` (4.0 k) | With T3's Vth = 1.43 V and beta = 1.45e-3, solve `S·ln(1+exp((1.20−1.43)/S)) = 0.03e-3/(2·1.45e-3) = 0.010345 V` → **S = 0.1025 V**. Check: at 1.05 V, model R = 138 k (measured open); at 1.20 V, 33.3 k (measured ~30 k); at 1.52 V, 2.74 k (measured 4.0 k, model 1.46× too strong). | One-point fit; the plot only shows a gradual knee, not an exponential law; no VDS condition; by-eye data; the softplus `S` is a mathematical smoothing voltage, not a physical subthreshold swing (S = 0.1 V ≈ 230 mV/decade, far softer than a real MOSFET's ~60–100 mV/decade). |
| S3 | Bordodynov `HEF4000.lib` | `mtriode=2.5` | Not a subthreshold parameter; `mtriode` shapes the triode/saturation transition, not the below-threshold foot. No S. | Wrong part; VDMOS; no subthreshold field. |
| S4 | Nexperia `74HCU04` LEVEL=3 `mhcnen` model (KICAD-4069 lines 39-42) | `nsub=2.8e15`, `gamma=0.94`, `phi=0.65`, `theta=0.054`, etc. | These parameters imply a subthreshold behavior in SPICE level 3, but no value is printed by the manufacturer in the blocked primary file; the mirror is unattributed and the part is HC, not CD4069. | **Primary source blocked (NXP-74, 403)**; mirror is not manufacturer-hosted and has no named author; wrong part. Not a CD4069 candidate. |
| S5 | `4069Ub&Xhcu04.sub` `CD4069BN` | LEVEL=1, no subthreshold parameters | Hard cutoff; no S. | Unattributed; no shape. |

**S2 arithmetic, step by step:**

```
target drive_eff = gds / (2·beta)
                 = 0.03e-3 / (2 × 1.45e-3)
                 = 0.010345 V
solve S·ln(1 + exp((1.20 − 1.43)/S)) = 0.010345
S = 0.10254 V
```

At S = 0.10254 V the same Vth/beta also gives R(1.05) = 138 k (open), R(1.20) = 33.3 k (the measured ~30 k is at the top edge of the "useful" band), R(1.52) = 2.74 k vs the measured 4.0 k. A single S cannot fit both the 1.20 V and 1.52 V points exactly with the slope-derived beta; the fit is anchored at 1.20 V and its 1.52 V residual is shown in §4.6.

### 2.4 What the registry can hold today (basis categories and fields)

The loader's categories are `datasheet`, `derived`, `manufacturer-model`, `measured`, `community` (`packages/compiler/src/registry-data/loader.ts:106-116`). The MOSFET module's own rules (`packages/compiler/src/registry-data/mosfet.ts:1-25`) are stricter:

- `thresholdVolts`: a printed `VGS(th)` bin/range becomes one value by midpoint (form 2); a MIN-only value yields nothing.
- `transconductance`: only a printed **TYP gfs stated as the part's transconductance** transcribes directly; `gfs` is a small-signal figure at one bias, **not** the square-law beta, and is not converted. No IOL→beta, no K'×W/L, no plot-fit form is approved.
- `channelLengthModulation`, `subthresholdVolts`, gate terms: omitted for every part; no sheet prints them.
- A `community` parameter needs a named person/organisation, URL, verbatim quote, retrieval date and `whyNoBetterSource` (`loader.ts:143-157, 182-193`); a forum handle is not a named person.
- A `measured` parameter needs the owner's bench record with instrument, conditions, sample count, date, evidence path and sha256 (`loader.ts:170-181`).

| Candidate | Basis it would fall under | Registry field today |
|---|---|---|
| T1 RCA 1.5 V | `datasheet` (already recorded; owner ruling) | `thresholdVolts` — present in `cmosHexInverterNmosRecords` (`mosfet.ts:101-120`). |
| T2 Renesas VNTH midpoint | `derived` (form 2 midpoint) | `thresholdVolts` — present; the record mentions it in `derivation` but does not use it. |
| T3 forum plot threshold | `community` (`published-measurement`) only if the owner accepts a handle as the author and the by-eye table as the quote; otherwise not loadable as written | `thresholdVolts` — present. |
| T4 Bordodynov vto | `community` (`published-spice-model`), named author; cross-part transfer (HEF4069UB → CD4069UBE) needs an owner ruling | `thresholdVolts` — present. |
| T5 unattributed VTO | None: no named author, not manufacturer-hosted, so neither `community` nor `manufacturer-model` fits | `thresholdVolts` exists but is not loadable under the current rules. |
| D1-D9 IOL→beta | `derived` — but IOL→beta is **not an approved derived form** (the module note allows only a printed TYP gfs, and says gfs is not beta) | `transconductance` is in the mosfet class schema (`schema.ts:62-72`) **but `cmosHexInverterEntry` hardcodes `0.005`** (`part-catalog.ts:259`), so a record value would be ignored even if accepted. |
| D10 RCA K'×W/L | `derived` — new form; the module note explicitly says K'×W/L would need the CD4069's own geometry, which is not printed | Same `transconductance` field, same hardcoded catalog value. |
| D12 Bordodynov kp | `community` — but VDMOS `kp` is not the engine's beta by definition; owner ruling needed | Same `transconductance` field, same hardcoded catalog value. |
| D13 unattributed KP | None (no named author) | Same `transconductance` field, same hardcoded catalog value. |
| T3 forum plot beta | `community` (`published-measurement`), owner ruling needed on the by-eye table | `transconductance` in the class schema; not wired through the inverter catalog. |
| S2 forum plot S | `derived` from a `community` measurement; owner ruling needed | `subthresholdVolts` is in the mosfet class schema (`schema.ts:66`) **but not in the `inverter` law type** (`types.ts:1064-1070`), and both FET stamps hardcode `subthresholdVolts: 0` (`lower.ts:949, 964`). Not expressible today. |
| S1 no manufacturer shape | No basis: no source found | No field in the inverter law; class schema field exists but is not wired. |

---

## 3. Part 2 — what the engine can express today (code citations)

### 3.1 The registry-to-stamp path

```
cmosHexInverterNmosRecords  (packages/compiler/src/registry-data/mosfet.ts:93-123)
  partIds: ["CD4069UBE", "CD4069"]
  params: { thresholdVolts: 1.5 }        // 1.5, RCA CMS-272 p4, basis datasheet
        │
        ▼
cmosHexInverterEntry(record)             (packages/compiler/src/part-catalog.ts:235-265)
  const thresholdVolts = citedValueOf(record, "thresholdVolts");
  law: { kind: "inverter", transconductance: 0.005, thresholdVolts }
        │                                 // 0.005 is the class default, repeated by value
        ▼
registry entry `sections`                (mapped at part-catalog.ts:3800)
        │
        ▼
packageDeviceParameters(device, registry) (device-laws.ts:2978-3017)
  copies every numeric field of the matching section law into device.parameters
        │
        ▼
resolveDevice -> case "inverter"          (device-laws.ts:3806-3816)
  transconductance: device.parameters.transconductance ?? 5e-3
  thresholdVolts:  device.parameters.thresholdVolts  ?? 2.0
  biasVolts:       device.parameters.biasVolts       ?? 4.5
        │
        ▼
lower.ts case "inverter"                  (lower.ts:931-980)
  if (vdd !== undefined && gnd !== undefined)
     fet p: thresholdVolts: law.thresholdVolts ?? 2.0,
            transconductance: law.transconductance,
            subthresholdVolts: 0               // hardcoded
     fet n: same thresholdVolts, same transconductance, subthresholdVolts: 0
  else
     vccs: transconductance: law.transconductance, biasVolts: law.biasVolts ?? 4.5
```

Consequences, exactly:

1. **`thresholdVolts` does reach both FET stamps from the record.** This is the 0.23.2 change (CHANGELOG lines 15-17: compiler 0.23.2, owner ruling 2026-11-27).
2. **`transconductance` is typed and lowered, but the record's value is not read.** `cmosHexInverterEntry` sets `0.005` literally. A `transconductance` added to the record would be accepted by the loader/schema but silently ignored by the catalog. So drive strength is **only** the class default (5e-3) or a per-device document value; it is not per-part from the registry.
3. **`subthresholdVolts` cannot be set per part at all.** The `inverter` law type has only `transconductance`, `biasVolts?`, `thresholdVolts?` (`types.ts:1064-1070`); `device-laws.ts` does not read it; `lower.ts` hardcodes `0` on both stamps.
4. **The 2-terminal path is a VCCS, not a FET.** `CD4069UBE_SUB`, `CD4069_SUB`, `CD4069UBE_SUB_GATE` are a separate 2-terminal entry (`part-catalog.ts:3965-3993`) whose law carries `transconductance: 0.005, biasVolts: 4.5` and no threshold. `inverterTerminals` returns `vdd = gnd = undefined` for a 2-terminal device (`lower.ts:2464-2492`), so `lower.ts:969-978` stamps a `vccs` with a fixed 4.5 V bias. It has no threshold, no beta-vs-Vgs law, and no turn-on shape. A registry change to the 14-terminal entry will not reach a circuit that uses the sub-gate id.

### 3.2 The law `subthresholdVolts > 0` selects

`reference-runtime.ts:7922-7976`:

```
driveRaw = gateSource − thresholdVolts
subVolts = stamp.subthresholdVolts ?? 0
if (subVolts > 0) {
    x = driveRaw / subVolts
    drive = x > 40  ? driveRaw
          : x < -40 ? subVolts * exp(x)
          :           subVolts * log1p(exp(x))       // softplus, S·ln(1+e^{driveRaw/S})
} else if (driveRaw <= 0) {
    return { current: 0, gm: 0, gds: dc ? 1e-12 : 0 }   // hard cutoff
}
if (drainSource < drive) { triode: current = beta·Vds·(2·drive−Vds), gds = 2·beta·(drive−Vds) }
else                     { saturation: current = beta·drive², gds = beta·drive²·lambda + (dc ? 1e-12 : 0) }
```

- The softplus branch **replaces** `driveRaw` with a positive effective drive everywhere. It therefore **skips** the hard-cutoff return at `:7943-7976` and the `dc ? 1e-12 : 0` term in that return. A softplus device never takes the "genuinely cut off" path.
- The `dc ? 1e-12 : 0` term in the **saturation** branch at `:8004` is still reached, independently of `subVolts`, whenever `drainSource >= drive`. So the operating-point conditioning remains for a saturated channel; the transient keeps the exact derivative. The 0.20.5/0.20.6 change is exactly this split (CHANGELOG lines 3-5: the term is a continuation memory in the operating point, not a device conductance; 0.20.5 removed it everywhere and broke `moogerfooger-mf-102`, 0.20.6 restored it in the dc pass only).
- Far below threshold, `drive` is tiny; if the drain-source voltage is larger than `drive`, the device is in **saturation** and `gds = 0` (lambda = 0) apart from the dc floor. So the softplus widens the knee by roughly S but does not make the small-signal channel conductance nonzero arbitrarily far below threshold. In the phaser, Vds is ≤ 0.0204 V, so the softplus matters over the last few S of the turn-on.
- `S` is a voltage scale in the effective-overdrive smoothing. It is not a physical subthreshold swing; the engine has no surface-potential or subthreshold-current model.

### 3.3 The smallest change that would let a registry record carry drive strength and turn-on shape

No source change is made here; this is the minimal wiring, for the later owner-approved task.

1. **Drive strength (one line).** In `cmosHexInverterEntry`, replace
   `law: { kind: "inverter", transconductance: 0.005, thresholdVolts }`
   with
   `law: { kind: "inverter", transconductance: citedValueOf(record, "transconductance") ?? 0.005, thresholdVolts, subthresholdVolts: citedValueOf(record, "subthresholdVolts") ?? 0 }`.
   The rest of the `transconductance` path (`types.ts` → `device-laws.ts:3812` → `lower.ts:947, 962`) already works. The loader/schema already accept the name (`schema.ts:62-72`), so no schema or loader change is needed.
2. **Turn-on shape (three small edits).**
   - `types.ts:1064-1070`: add `readonly subthresholdVolts?: number;` to the `inverter` law.
   - `device-laws.ts:3810-3815`: add `subthresholdVolts: device.parameters.subthresholdVolts ?? 0`.
   - `lower.ts:949, 964`: replace the two `subthresholdVolts: 0` with `law.subthresholdVolts ?? 0`.
   No schema change: `subthresholdVolts` is already an allowed mosfet parameter (`schema.ts:66`).
3. **P-channel caveat (a design decision, not a wiring detail).** `lower.ts:946-947` and `:961-962` use the **same** `law.thresholdVolts` and `law.transconductance` for the p and the n stamp. The record is named `cmosHexInverterNmosRecords`, but the law has no per-channel fields. A record that states the NMOS beta would give the PMOS the same beta. In the PUP circuit the p-channel is off (its source is the floating Vdd pin), so this is invisible there; in a logic inverter with Vdd connected it is not. The owner must either accept the same values on both channels (as the threshold already does), or add `pThresholdVolts`/`pTransconductance`/`pSubthresholdVolts` (a larger change).
4. **The 2-terminal path is separate.** If the owner wants `CD4069UBE_SUB`/`CD4069_SUB` to carry the same numbers, that is a different lowering: the 2-terminal branch emits a `vccs` with `biasVolts`, not FET stamps. It cannot express a threshold, beta-vs-Vgs, or a soft knee without a law change of its own.

---

## 4. Part 3 — instrument, controls, prototype

### 4.1 The band, stated before any run

The classifier uses:

- **in band**: `500 Ω ≤ R ≤ 30 kΩ`
- **open**: `R > 100 kΩ`
- **high** (the gap the task's three categories leave): `30 kΩ < R ≤ 100 kΩ`
- **saturated low**: `R < 500 Ω`

Why this band: the author's own statement puts the trimless 4-stage design centre at 2.2 kΩ ("2.8 kΩ in parallel with the 10 kΩ fixed resistor", `dylan-plot-reading.md` line 36). A first-order all-pass phase moves most within about a decade either side of its centre; 500 Ω is 4.4× below 2.2 k and 30 k is 13.6× above it, so the band covers the phase-moving region with margin. Below 500 Ω the channel is a near-short (phase parked at the low-R end); above 30 k it is effectively open (phase parked at the high-R end). The 100 kΩ open threshold is the task's. These constants are fixed in `tmp/instrument/law.ts` and were not changed after seeing any result.

### 4.2 What the instrument measures

`tmp/instrument/record-drive.ts`:

- compile `$PUP` with `pedalPartCatalog`; take the single MNA block (`analog:0`, 52 nodes, 103 stamps, 12 FET stamps — six p, six n);
- for each BIAS in {0, 0.05, 0.10, 0.15, 0.20}: `prepare(48000)`, `setControl("BIAS", b)`, run 8 s of a 700 Hz 0.05 V sine as settle, then record 4 s of
  `Vgs = V(gate) − V(source)` and `Vds = V(drain) − V(source)` for all six n-channel stamps **from the solved node voltages after every sample** (`(runtime as any).nodeVoltages.get("analog:0")`, the same array the public `nodeVoltageSnapshot()` slices);
- write `vgs-<bias>.bin` / `vds-<bias>.bin` (Float32, row-major `[sample][stamp]`) and `drive-meta.json`.

The runtime is the TypeScript `ReferenceRuntime` (`packages/runtime/src`), not the WASM console. The gate is insulated, so the drive waveform is almost independent of the channel law; §4.3 measures how independent.

`tmp/instrument/analyse.ts` loads the five records and, for each candidate, applies the candidate's `(Vth, beta, S)` to every recorded `(Vgs, Vds)` through the same law as `law.ts`, then classifies the resulting small-signal R. `R` is `1/gds`, not `Vds/Id`; the latter would count the DC current, while the task asks for the small-signal resistance and the author's plot is a `gds` measurement.

The **centre R** is evaluated at the midpoint of each stamp's min/max Vgs over the record, with Vds = 0; the table reports the median across the six stamps (they differ by a few mV). The "drive waveform" table reports the aggregate Vgs min/max and the largest |Vds| seen.

### 4.3 Controls before trusting it

**(a) Synthetic, both directions** — `bun tmp/instrument/controls.ts`:

```
band 500..30000 ohm, open > 100000 ohm, Vth 1.5, beta 0.005
control 'must be always in band'  Vgs = Vth + 0.05, Vds = 0 -> R = 2000 ohm; [open, high, band, low] = 0.0%, 0.0%, 100.0%, 0.0%
control 'must be always open'      Vgs = Vth - 0.20, Vds = 0 -> R = Infinity; [open, high, band, low] = 100.0%, 0.0%, 0.0%, 0.0%
extra control 'always saturated low' Vgs = Vth + 0.5, Vds = 0 -> R = 200 ohm; [open, high, band, low] = 0.0%, 0.0%, 0.0%, 100.0%
```

**(b) Full-runtime patch vs replay** — patch only the six n-channel stamps in memory, run the actual circuit, and compare its fractions with the replay of the recorded drive. `bun tmp/instrument/validate-patch.ts $PUP <bias> <vth> <beta> <sub>`:

| Case | Replay (open/high/band/low) | Full runtime (open/high/band/low) | max gate difference |
|---|---|---|---|
| `plot-linear`, BIAS 0.10 | 69.5 / 1.2 / 29.2 / 0.0 % | 69.5 / 1.2 / 29.4 / 0.0 % | 0.0141 V |
| `ti-iol5-typ`, BIAS 0.10 | 81.9 / 5.3 / 12.8 / 0.0 % | 82.2 / 5.3 / 12.5 / 0.0 % | 0.0139 V |
| `plot-soft`, BIAS 0.00 | 0.0 / 0.3 / 99.7 / 0.0 % | 0.0 / 0.0 / 100.0 / 0.0 % | 0.0139 V |

The gate waveform moves by at most 0.014 V, 2.9 % of the 0.48 V swing, because the FET drain couples to the gate through the 2.2 MΩ feedback; the fractions agree within 0.6 percentage points. The replay is therefore an accurate shortcut for the candidate matrix, which is what makes 60 candidate×bias runs cheap.

**(c) Reproduce the coordinator's ordering** on the shipped law. The exact comparison points are BIAS 0 / 0.10 / 0.16 / 0.20; 0.16 was recorded separately (`record-one.ts`), and the table also shows the intermediate 0.05/0.15 points.

| BIAS | out-of-band (open+high+low), shipped law | coordinator parked (phase, 0.20.6) |
|---|---|---|
| 0.00 | 64.5 % | 60 % |
| 0.05 | 70.0 % | — |
| 0.10 | 80.4 % | 74 % |
| 0.15 | 93.4 % | — |
| 0.16 | 95.3 % (recorded separately) | 92 % |
| 0.20 | 100.0 % | 100 % (static) |

The ordering is monotonic and the 0.20 endpoint is exact. The 3–6 point offset at the lower biases is the difference between "R outside the 500 Ω–30 k band" and the coordinator's "phase within 10 % of its span at one end": near the band edges R can be in-band while the phase is already near an extreme. The instrument is directionally and ordinally consistent with the independent phase measurement; it is not the same metric.

### 4.4 Drive waveform recorded (shipped law)

| BIAS | Vgs min | Vgs max | swing | max abs Vds |
|---|---|---|---|---|
| 0.00 | 1.305 V | 1.787 V | 0.482 V | 0.0204 V |
| 0.05 | 1.225 V | 1.709 V | 0.484 V | 0.0204 V |
| 0.10 | 1.145 V | 1.631 V | 0.486 V | 0.0204 V |
| 0.15 | 1.065 V | 1.554 V | 0.489 V | 0.0204 V |
| 0.20 | 0.985 V | 1.484 V | 0.498 V | 0.0203 V |

The BIAS knob **lowers Vgs** as it is turned up: the measured Vgs range shifts down by about 0.16 V from BIAS 0 to BIAS 0.20. The NMOS source is the 4.499 V reference rail (node 3; measured with `tmp/instrument/nodes.ts` at BIAS 0.10, where the gate node 24 sat at 5.652 V). The LFO period measured from the BIAS 0.10 gate waveform is **2.245 s** by autocorrelation of a 10 ms moving average (`tmp/instrument/period.ts`; the mean-crossing estimate is 2.290 s). The 4 s record is 1.78 periods; because the drive is periodic, the fractions are the per-cycle fractions and the record length only adds a fraction of a cycle.

The shipped law's centre R at BIAS 0 is **2166 Ω**, essentially the author's 2.2 kΩ design centre; the swing is 1.305–1.787 V, so the channel is open below 1.5 V for about the lower two-fifths of the cycle and saturated low above ~1.70 V for about the top sixth. That is the owner's "sweep only in the second half of each LFO cycle": the DC centre of the swing is at the design centre, but the *law's* useful band is only ~0.2 V wide, so the useful part is the top sliver of the sine.

### 4.5 Candidate table (fractions and centre R)

Every candidate below is one of the Part 1 rows. `sens-class-beta-soft` is the **only** non-source-backed set and is labelled **SENSITIVITY ONLY** (it combines the class-default beta with the forum plot's S; it is not a proposal).

Legend: `open` = R > 100 k; `high` = 30 k–100 k; `band` = 500 Ω–30 k; `low` = R < 500 Ω. The "parked" proxy is `100 − band` (the sum of open + high + low); it is not a separate column because it is exactly the complement of the in-band fraction. Fractions are over the 4 s record (1.78 LFO periods), six stamps pooled. `centre R` is the median across stamps at the midpoint of each stamp's Vgs swing, Vds = 0.

| candidate | Vth | beta | S | BIAS | open % | high % | band % | low % | centre Vgs | centre R |
|---|---|---|---|---|---|---|---|---|---|---|
| shipped | 1.5 | 5.00e-3 | 0 | 0.00 | 52.0 | 0.4 | 35.5 | 12.0 | 1.546 | 2166 |
| shipped | 1.5 | 5.00e-3 | 0 | 0.05 | 68.0 | 0.4 | 30.0 | 1.6 | 1.467 | open |
| shipped | 1.5 | 5.00e-3 | 0 | 0.10 | 80.0 | 0.3 | 19.6 | 0.0 | 1.388 | open |
| shipped | 1.5 | 5.00e-3 | 0 | 0.15 | 93.2 | 0.3 | 6.6 | 0.0 | 1.310 | open |
| shipped | 1.5 | 5.00e-3 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| mil-vnth-mid | 1.75 | 5.00e-3 | 0 | 0.00 | 94.7 | 0.3 | 5.0 | 0.0 | 1.546 | open |
| mil-vnth-mid | 1.75 | 5.00e-3 | 0 | 0.05 | 100.0 | 0.0 | 0.0 | 0.0 | 1.467 | open |
| mil-vnth-mid | 1.75 | 5.00e-3 | 0 | 0.10 | 100.0 | 0.0 | 0.0 | 0.0 | 1.388 | open |
| mil-vnth-mid | 1.75 | 5.00e-3 | 0 | 0.15 | 100.0 | 0.0 | 0.0 | 0.0 | 1.310 | open |
| mil-vnth-mid | 1.75 | 5.00e-3 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| ti-iol5-typ | 1.5 | 3.79e-4 | 0 | 0.00 | 54.4 | 6.2 | 39.4 | 0.0 | 1.546 | 28575 |
| ti-iol5-typ | 1.5 | 3.79e-4 | 0 | 0.05 | 70.0 | 4.7 | 25.4 | 0.0 | 1.467 | open |
| ti-iol5-typ | 1.5 | 3.79e-4 | 0 | 0.10 | 81.9 | 5.3 | 12.8 | 0.0 | 1.388 | open |
| ti-iol5-typ | 1.5 | 3.79e-4 | 0 | 0.15 | 94.5 | 4.0 | 1.5 | 0.0 | 1.310 | open |
| ti-iol5-typ | 1.5 | 3.79e-4 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| ti-iol5-min | 1.5 | 1.93e-4 | 0 | 0.00 | 56.9 | 12.2 | 30.8 | 0.0 | 1.546 | 56115 |
| ti-iol5-min | 1.5 | 1.93e-4 | 0 | 0.05 | 71.9 | 9.6 | 18.6 | 0.0 | 1.467 | open |
| ti-iol5-min | 1.5 | 1.93e-4 | 0 | 0.10 | 84.0 | 9.8 | 6.2 | 0.0 | 1.388 | open |
| ti-iol5-min | 1.5 | 1.93e-4 | 0 | 0.15 | 96.1 | 3.9 | 0.0 | 0.0 | 1.310 | open |
| ti-iol5-min | 1.5 | 1.93e-4 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| ti-iol10-typ | 1.5 | 3.15e-4 | 0 | 0.00 | 54.9 | 7.5 | 37.6 | 0.0 | 1.546 | 34381 |
| ti-iol10-typ | 1.5 | 3.15e-4 | 0 | 0.05 | 70.3 | 5.7 | 24.0 | 0.0 | 1.467 | open |
| ti-iol10-typ | 1.5 | 3.15e-4 | 0 | 0.10 | 82.4 | 6.4 | 11.2 | 0.0 | 1.388 | open |
| ti-iol10-typ | 1.5 | 3.15e-4 | 0 | 0.15 | 94.8 | 5.1 | 0.0 | 0.0 | 1.310 | open |
| ti-iol10-typ | 1.5 | 3.15e-4 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| ti-iol15-typ | 1.5 | 1.78e-4 | 0 | 0.00 | 57.4 | 13.2 | 29.4 | 0.0 | 1.546 | 60843 |
| ti-iol15-typ | 1.5 | 1.78e-4 | 0 | 0.05 | 72.2 | 10.5 | 17.3 | 0.0 | 1.467 | open |
| ti-iol15-typ | 1.5 | 1.78e-4 | 0 | 0.10 | 84.4 | 10.3 | 5.3 | 0.0 | 1.388 | open |
| ti-iol15-typ | 1.5 | 1.78e-4 | 0 | 0.15 | 96.4 | 3.6 | 0.0 | 0.0 | 1.310 | open |
| ti-iol15-typ | 1.5 | 1.78e-4 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| plot-linear | 1.43 | 1.45e-3 | 0 | 0.00 | 37.4 | 1.9 | 60.8 | 0.0 | 1.546 | 2968 |
| plot-linear | 1.43 | 1.45e-3 | 0 | 0.05 | 54.5 | 1.7 | 43.9 | 0.0 | 1.467 | 9402 |
| plot-linear | 1.43 | 1.45e-3 | 0 | 0.10 | 69.5 | 1.2 | 29.2 | 0.0 | 1.388 | open |
| plot-linear | 1.43 | 1.45e-3 | 0 | 0.15 | 81.5 | 1.4 | 17.1 | 0.0 | 1.310 | open |
| plot-linear | 1.43 | 1.45e-3 | 0 | 0.20 | 94.5 | 1.0 | 4.5 | 0.0 | 1.235 | open |
| **plot-soft** | 1.43 | 1.45e-3 | 0.10254 | 0.00 | 0.0 | 0.3 | **99.7** | 0.0 | 1.546 | 2381 |
| **plot-soft** | 1.43 | 1.45e-3 | 0.10254 | 0.05 | 4.6 | 6.5 | **88.9** | 0.0 | 1.467 | 3787 |
| **plot-soft** | 1.43 | 1.45e-3 | 0.10254 | 0.10 | 15.3 | 15.8 | **68.9** | 0.0 | 1.388 | 6622 |
| **plot-soft** | 1.43 | 1.45e-3 | 0.10254 | 0.15 | 28.4 | 20.4 | **51.2** | 0.0 | 1.310 | 12493 |
| **plot-soft** | 1.43 | 1.45e-3 | 0.10254 | 0.20 | 46.8 | 16.9 | **36.3** | 0.0 | 1.235 | 24253 |
| plot-soft | 1.43 | 1.45e-3 | 0.10254 | 0.16 | 32.5 | 19.5 | 48.0 | 0.0 | — | — |
| rca-cd4007a | 1.5 | 3.00e-4 | 0 | 0.00 | 55.1 | 7.9 | 37.0 | 0.0 | 1.546 | 36100 |
| rca-cd4007a | 1.5 | 3.00e-4 | 0 | 0.05 | 70.5 | 6.0 | 23.5 | 0.0 | 1.467 | open |
| rca-cd4007a | 1.5 | 3.00e-4 | 0 | 0.10 | 82.5 | 6.8 | 10.7 | 0.0 | 1.388 | open |
| rca-cd4007a | 1.5 | 3.00e-4 | 0 | 0.15 | 94.9 | 5.1 | 0.0 | 0.0 | 1.310 | open |
| rca-cd4007a | 1.5 | 3.00e-4 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| bordodynov | 1.3 | 1.10e-3 | 0 | 0.00 | 0.9 | 3.4 | 95.7 | 0.0 | 1.546 | 1846 |
| bordodynov | 1.3 | 1.10e-3 | 0 | 0.05 | 25.1 | 2.7 | 72.1 | 0.0 | 1.467 | 2727 |
| bordodynov | 1.3 | 1.10e-3 | 0 | 0.10 | 43.6 | 2.3 | 54.1 | 0.0 | 1.388 | 5186 |
| bordodynov | 1.3 | 1.10e-3 | 0 | 0.15 | 59.8 | 2.1 | 38.1 | 0.0 | 1.310 | 47657 |
| bordodynov | 1.3 | 1.10e-3 | 0 | 0.20 | 72.7 | 1.7 | 25.6 | 0.0 | 1.235 | open |
| unattributed | 2.1 | 1.45e-3 | 0 | 0.00 | 100.0 | 0.0 | 0.0 | 0.0 | 1.546 | open |
| unattributed | 2.1 | 1.45e-3 | 0 | 0.05 | 100.0 | 0.0 | 0.0 | 0.0 | 1.467 | open |
| unattributed | 2.1 | 1.45e-3 | 0 | 0.10 | 100.0 | 0.0 | 0.0 | 0.0 | 1.388 | open |
| unattributed | 2.1 | 1.45e-3 | 0 | 0.15 | 100.0 | 0.0 | 0.0 | 0.0 | 1.310 | open |
| unattributed | 2.1 | 1.45e-3 | 0 | 0.20 | 100.0 | 0.0 | 0.0 | 0.0 | 1.235 | open |
| **SENSITIVITY ONLY** sens-class-beta-soft | 1.5 | 5.00e-3 | 0.10254 | 0.00 | 2.1 | 1.5 | 81.6 | 14.8 | 1.546 | 1034 |
| **SENSITIVITY ONLY** sens-class-beta-soft | 1.5 | 5.00e-3 | 0.10254 | 0.05 | 11.7 | 2.6 | 82.0 | 3.7 | 1.467 | 1793 |
| **SENSITIVITY ONLY** sens-class-beta-soft | 1.5 | 5.00e-3 | 0.10254 | 0.10 | 22.1 | 3.5 | 74.4 | 0.0 | 1.388 | 3381 |
| **SENSITIVITY ONLY** sens-class-beta-soft | 1.5 | 5.00e-3 | 0.10254 | 0.15 | 32.2 | 12.9 | 54.8 | 0.0 | 1.310 | 6724 |
| **SENSITIVITY ONLY** sens-class-beta-soft | 1.5 | 5.00e-3 | 0.10254 | 0.20 | 45.4 | 14.9 | 39.7 | 0.0 | 1.235 | 13459 |

**Readings of the table (facts only):**

- The shipped law's in-band fraction is 35.5 % at BIAS 0, 30.0 % at 0.05, 19.6 % at 0.10, 6.6 % at 0.15, 0 % at 0.20. The out-of-band fraction is the coordinator's parked ordering (§4.3c).
- `plot-linear` (Vth 1.43, beta 1.45e-3, hard cutoff) raises the in-band fraction to 60.8 % at BIAS 0 and 43.9 % at 0.05, but leaves 37.4 % open at BIAS 0; a hard knee alone does not give a continuous sweep.
- `plot-soft` (same Vth/beta + S = 0.10254 V) gives **99.7 % in-band at BIAS 0**, 88.9 % at 0.05, 68.9 % at 0.10, 51.2 % at 0.15, 36.3 % at 0.20, and 48.0 % at 0.16. The centre R at BIAS 0 is 2381 Ω, close to the 2.2 kΩ design centre.
- The four IOL-derived candidates and the RCA CD4007A candidate are **too weak** at the phaser's gate voltages: at BIAS 0 their centre R is 28.6 k–60.8 k, at or above the top of the band; their in-band fraction never exceeds 39.4 %, and at BIAS 0.15 it is 0–1.5 %. The TYP/MIN and 5/10/15 V rows differ from each other by up to 2×, but all are on the weak side.
- The MIL VNTH midpoint 1.75 V is above almost the whole swing; in-band is 5.0 % at BIAS 0 and 0 % above. It cannot be the fix without a different bias network.
- The unattributed 2.1 V model is off for the whole tested range (in-band 0 at every BIAS).
- `bordodynov` (Vth 1.3, beta 1.1e-3) is the other strong candidate: 95.7 % in-band at BIAS 0, 72.1 % at 0.05, 54.1 % at 0.10; it is a different part/manufacturer and a VDMOS model, so this is a fact about the numbers, not an endorsement.
- The `sens-class-beta-soft` control shows that the soft knee alone (keeping the 3.4×-too-steep class beta) raises the in-band fraction to 81.6 % at BIAS 0 and 74.4 % at 0.10, but it also pushes 14.8 % of the BIAS-0 cycle into "saturated low" and its centre R is 1034 Ω, below the design centre. It is not a source-backed set; it shows the shape term and the drive term are not interchangeable.

### 4.6 Model vs the author's measured points (independent of the phaser)

Measured R from the coordinator's by-eye table (`dylan-plot-reading.md` lines 11-25). Model R is the candidate law at Vds → 0, which is the same small-signal `gds` the author plotted. The table shows the primary `g_ds N` series and the second chip's `4069-2` points; the 1.05 V point is measured "open" (0 mS) and is excluded from the log residual.

| Vgs | measured R | shipped | plot-linear | plot-soft | ti-iol5-typ | bordodynov |
|---|---|---|---|---|---|---|
| 1.20 | 30.0 k | open | open | 33.3 k | open | open |
| 1.52 | 4.0 k | 5.0 k | 3.83 k | 2.74 k | 66.0 k | 2.07 k |
| 1.74 | 1.2 k | 417 | 1.11 k | 1.10 k | 5.50 k | 1.03 k |
| 1.95 | 625 | 222 | 663 | 662 | 2.93 k | 699 |
| 2.22 | 440 | 139 | 436 | 436 | 1.83 k | 494 |
| 2.71 | 316 | 83 | 269 | 269 | 1.09 k | 322 |
| 3.84 | 222 | 43 | 143 | 143 | 564 | 179 |
| 4.03 | 219 | 40 | 133 | 133 | 521 | 167 |
| 1.41 (4069-2) | 10.0 k | open | open | 5.60 k | open | 4.13 k |
| 1.95 (4069-2) | 625 | 222 | 663 | 662 | 2.93 k | 699 |
| 2.33 (4069-2) | 400 | 120 | 383 | 383 | 1.59 k | 441 |
| 3.33 (4069-2) | 244 | 55 | 181 | 181 | 721 | 224 |

Full residual summary (log10 R_model / R_measured over the 12 finite points; negative = model R lower than measured):

| candidate | RMS (dex) | max (dex) | worst Vgs |
|---|---|---|---|
| shipped | 0.55 | −0.74 | 4.03 |
| mil-vnth-mid | 0.47 | −0.70 | 4.03 |
| ti-iol5-typ | 0.66 | +1.22 | 1.52 |
| ti-iol5-min | 0.94 | +1.51 | 1.52 |
| ti-iol10-typ | 0.74 | +1.30 | 1.52 |
| ti-iol15-typ | 0.98 | +1.55 | 1.52 |
| plot-linear | **0.10** | −0.22 | 4.03 |
| plot-soft | **0.13** | −0.25 | 1.41 |
| rca-cd4007a | 0.76 | +1.32 | 1.52 |
| bordodynov | **0.16** | −0.38 | 1.41 |
| unattributed | 0.42 | +0.81 | 2.22 |
| sens-class-beta-soft | 0.55 | −0.74 | 4.03 |

The forum fit is the best candidate (0.10 dex RMS), with the Bordodynov model next (0.16 dex); both are under 0.2 dex. The shipped law is 0.55 dex and the IOL fits are 0.66–0.98 dex. The shipped law is too strong at 1.74 V+ (model R 2.9× low at 1.74 V, 3.2× low at 2.22 V, 5.2× low at 3.84 V) and too close at 1.52 V; its single beta cannot fit both the low-Vov and high-Vov parts of the measured curve. The plot fit also fails at 3.84–4.03 V (model 1.55–1.65× low/strong), which is the curve flattening the author's plot shows and the square law cannot represent. This residual is independent of the phaser.

The `plot-soft` numbers at 1.52 V (2.74 k vs 4.0 k) are the known cost of anchoring S at the 1.20 V point with the slope-derived beta: the soft knee slightly over-strengthens just above threshold. It is still within 0.25 dex (a factor of 1.8) at every measured point.

### 4.7 Newton iterations per sample (TypeScript reference runtime)

Command: `bun tmp/instrument/iterations.ts $PUP`. Each entry = 0.5 s settle at BIAS 0.10, then 1 s measured; the reported number is the delta of `telemetry().totalIterations / samples` over the measured second (the operating-point solve is excluded). Two tones, 0.05 V peak.

| candidate | Vth | beta | S | 1 kHz iter/sample | 8 kHz iter/sample | non-converged (1k/8k) |
|---|---|---|---|---|---|---|
| shipped | 1.5 | 5.00e-3 | 0 | 2.003 | 2.032 | 0/0 |
| mil-vnth-mid | 1.75 | 5.00e-3 | 0 | 2.002 | 2.002 | 0/0 |
| ti-iol5-typ | 1.5 | 3.79e-4 | 0 | 2.002 | 2.012 | 0/0 |
| ti-iol5-min | 1.5 | 1.93e-4 | 0 | 2.002 | 2.011 | 0/0 |
| ti-iol10-typ | 1.5 | 3.15e-4 | 0 | 2.002 | 2.011 | 0/0 |
| ti-iol15-typ | 1.5 | 1.78e-4 | 0 | 2.002 | 2.011 | 0/0 |
| plot-linear | 1.43 | 1.45e-3 | 0 | 2.002 | 2.028 | 0/0 |
| **plot-soft** | 1.43 | 1.45e-3 | 0.10254 | **2.069** | **2.754** | 0/0 |
| rca-cd4007a | 1.5 | 3.00e-4 | 0 | 2.002 | 2.011 | 0/0 |
| bordodynov | 1.3 | 1.10e-3 | 0 | 2.002 | 2.035 | 0/0 |
| unattributed | 2.1 | 1.45e-3 | 0 | 2.002 | 2.002 | 0/0 |
| **SENSITIVITY ONLY** sens-class-beta-soft | 1.5 | 5.00e-3 | 0.10254 | **2.193** | **3.200** | 0/0 |

- Every hard-cutoff candidate stays at **2.00–2.03** iterations/sample at both 1 kHz and 8 kHz.
- The softplus branch **does change the iteration count**: `plot-soft` is 2.07 at 1 kHz (+0.07) and 2.75 at 8 kHz (+0.72); the class-beta sensitivity is 2.19 and 3.20. No sample failed to converge in either case.
- So "near 2" is met by the hard-cutoff candidates; the softplus candidate is still under 2.8 at 8 kHz on this circuit but is not 2.0. The 8 kHz number is the one to watch.

### 4.8 Which other circuits would move if this part's record changed (code only)

The record `cmosHexInverterNmosRecords` has `partIds: ["CD4069UBE", "CD4069"]`; `cmosHexInverterEntry` uses `entryIdsOf(record)`, and the record has no `aliases` (`mosfet.ts:93-123`). So the full 14-terminal `sections` entry (the one with `vdd`/`gnd` and FET stamps) is keyed on exactly those two ids.

From the part catalog:

- **Would move:** any document that names `CD4069UBE` or `CD4069` and uses the 14-terminal package (or a `devices:` split of it) so that the inverter sections carry both `supplyPositive` and `supplyNegative`. The record's threshold/beta reach both the p and n stamps (see §3.3, item 3). The `sunn-beta-lead` corpus document (two CD4069UBE packages, 24 inverter stamps) is the one the CHANGELOG records as having moved when the threshold alone changed from 2 to 1.5 V (`CHANGELOG.md:15-17`).
- **Would not move:** `CD4069UBE_SUB`, `CD4069_SUB`, `CD4069UBE_SUB_GATE` — a separate 2-terminal entry (`part-catalog.ts:3965-3993`) that lowers to the VCCS path with `biasVolts: 4.5`, not FET stamps.
- **Would not move:** `MC14069UB`, `MC14069UBP`, `74HCU04`, `74HCU04N`, `74HC04`, `74HC04N` — separate entries with hardcoded `0.005` and `thresholdVolts: 2` (`part-catalog.ts:3690-3798` and `3915-3963`). The owner's 2026-11-27 ruling explicitly excluded MC14069UB and 74HCU04 from the RCA prose (`mosfet.ts:90-92`).
- **Would not move:** `CD4049`, `CD4049UBE` — separate entry at `part-catalog.ts:3534-3687`, sections of two terminals with `biasVolts: 4.5`, so the VCCS branch.
- **Would not move:** `CD4009`, `CD4009UBE`, `MC14009UB`, `MC14009UBP` — separate entry at `part-catalog.ts:3802-3912`, hardcoded `0.005`/`2`.
- **Would not move:** `CD4007`, `CD4007UB`, `CD4007UBE`, `MC14007UB`, `4007` — separate entry at `part-catalog.ts:3995-4063`, hardcoded `0.005`/`2`.
- **Would not move:** any unregistered `kind: inverter` device — it uses the class default in `device-laws.ts:3812-3814` (`5e-3`, `2.0`), which the record change does not touch.
- **Would move if the class default changed instead:** every unregistered inverter, and none of the catalog entries with explicit numbers (they repeat by value). That is a broader, less controlled change than the record change.

**Corpus caveat:** the corpus is not in this worktree, so I cannot count the documents or the circuits that use each id. The CHANGELOG's one-document history is the only corpus evidence available here; it is history, not a measurement of a beta change. The compilation of `$PUP` shows the shape of the affected path (12 FET stamps: six p, six n, all `Vth 1.5 / beta 0.005 / sub 0`).

---

## 5. Recommendation (separated from the facts; does not choose a source)

This section is deliberately not a decision. It states what the measurements do and do not support, and what the owner's choices are.

1. **The shipped shape is not a bias-setting problem.** At every BIAS in 0–0.20 the shipped law's useful band is at most ~0.2 V of gate drive; the 0.48 V LFO swing crosses it in one brief part of the cycle. The best bias is BIAS 0 (centre R 2166 Ω, 35.5 % in-band, 52.0 % open, 12.0 % saturated low); turning BIAS up lowers the gate and increases the open/parked fraction, exactly as the coordinator's parked numbers show. No bias in the tested range gives a continuous sweep with the shipped law.
2. **The threshold is not the main error.** The RCA 1.5 V is close to the author's 1.43 V zero crossing; the MIL 1.75 V is worse for this circuit, and the 2.1 V unattributed model is off the whole tested range. The dominant error is the **drive strength** (5e-3 vs the measured slope's 1.45e-3, 3.4× too strong) and the **hard knee** (no gradual turn-on).
3. **The datasheet IOL rows do not substitute for the measured low-Vov slope.** Converted under the engine's law, the commercial TYP rows imply 3.8e-4 (5 V), 3.15e-4 (10 V), 1.78e-4 (15 V); the MIN rows 1.9e-4/1.6e-4/8.9e-5. At the phaser's 1.1–1.8 V gate voltages these are roughly **4–35× too weak** across the 1.52–2.22 V measured points (the 5 V TYP row gives 66 kΩ at 1.52 V against 4 kΩ measured), and the in-band fraction never exceeds 39 %. They might be made to work with a different bias/RC network, but that is a circuit change, not a part record.
4. **The closest source match to the measured low-Vov behavior is the author's plot**: Vth ≈ 1.43 V, beta ≈ 1.45e-3, and a soft knee S ≈ 0.10 V. It gives 99.7 % in-band at BIAS 0 and a centre R of 2381 Ω (design centre 2.2 k). It is a by-eye forum measurement of two chips, with no stated VDS and a handle rather than a named author; the owner must decide whether to admit it as `community`/`measured`, commission an owner bench measurement, or use it only as a target for a later fit. Nothing in this report makes that decision.
5. **The soft knee costs iterations.** The hard-cutoff plot fit stays at 2.00–2.03 iterations/sample; the softplus fit is 2.07 at 1 kHz and 2.75 at 8 kHz (no non-convergence). If the owner's bar is "near 2" at 8 kHz, the softplus law is above it on this circuit; the hard-cutoff fit meets it but leaves 37 % of the cycle open at BIAS 0. This is the trade the owner has to see.
6. **The smallest code change is four small edits** (part-catalog `transconductance`/`subthresholdVolts` read, `inverter` law field, device-laws pass-through, two `lower.ts` substitutions), with no schema/loader change. It does not solve the p-channel question: the same values go to both stamps today, and the record is named NMOS-only. The owner should decide whether "same values on both channels" is acceptable or whether p-channel fields are needed. The 2-terminal `CD4069UBE_SUB` path is a separate VCCS lowering and would not benefit from the record change at all.
7. **Do not choose a source from this report alone.** The only candidates with a measured low-Vov match are T3/S2 (forum plot) and, numerically, T4/D12 (Bordodynov HEF4069UB); the former has no named author and no VDS condition, the latter is a different manufacturer's part in VDMOS syntax. Both need an owner ruling, and both are distinguishable by a bench measurement of one commercial CD4069UBE over VGS 0.6–2.0 V at a stated VDS.

---

## 6. Not verified / blocked

- **Nexperia `74HCU04` datasheet and `hc.zip` SPICE models: blocked.** `https://assets.nexperia.com/documents/data-sheet/74HCU04.pdf` returned a 417-byte HTML "Access Denied" (Akamai), saved as `tmp/downloads/nexperia_74hcu04.pdf`, sha256 `17d1964931532df3f01a1eb7004c8439810dcf6fcfe9b168aea722dfbfb714c3`. Not a PDF; no numbers were read from it. The `hc.zip` model archive was not retried this session (the prior report records 403); no Nexperia model line is used.
- **ST `HCF4069UB`: blocked/failed.** `https://www.st.com/resource/en/datasheet/hcf4069ub.pdf` produced an empty response (curl HTTP/2 stream error). No file, no numbers.
- **freestompboxes.org attachments: not fetched.** The site blocks automated clients and the attachments need a login. The two additional PNGs (`cmosgDS.png`, `cmosrDS.png`) were not retrieved. The only forum data used is the coordinator's by-eye table in `dylan-plot-reading.md`.
- **The author's measurement conditions are incomplete.** The plot has no axis titles and does not state VDS; the coordinator inferred the axes from the post text. The R values are by eye (±0.05 V, ±0.1 mS). The `gds` vs `R` conversion assumes VDS → 0 (the small-signal slope at the origin), which is the natural reading but is not printed.
- **The plot's two chips differ.** The `4069-2` points (1.41 V → 10 k, 1.95 → 625, 2.33 → 400, 3.33 → 244) are not a second independent part number, just a second chip of the same type; the table uses them as additional points, not as a separate source.
- **Commercial CD4069UBE has no part-specific VGS(th) row in any document read.** The MIL `CD4069UBMS` VNTH row is the only printed threshold; no document read states that the MIL and commercial dies share a threshold. The whole-inverter transfer plots (TI Fig. 1/2, Renesas Fig. 4) were not read as NMOS thresholds; they are whole-inverter switching curves.
- **The corpus is not in this worktree.** §4.8 is code-only. The CHANGELOG's `sunn-beta-lead` one-document history is the only corpus evidence; it covers the 2 → 1.5 V threshold change, not a beta or soft-knee change. I could not measure how many other documents use `CD4069UBE`/`CD4069` vs the separate sub-gate or MC14069UB/74HCU04 entries.
- **The TS reference runtime is not the WASM console.** The iteration counts are the TypeScript `ReferenceRuntime` at 48 kHz, 0.5 s settle + 1 s measured, BIAS 0.10. The coordinator's 0.20.6 measurements are on the WASM console; the CHANGELOG reports 2.0 iterations/sample on the reference runtime for the shipped PUP, which matches the shipped row here (2.003 / 2.032). The softplus iteration cost on the WASM console was not measured.
- **The softplus shape is a mathematical smoothing, not a physical subthreshold model.** S = 0.1025 V is an effective-overdrive scale fitted to one by-eye point; it is not a subthreshold swing, and the engine has no surface-potential model. The DC operating-point behavior of the softplus branch (the 1e-12 saturation floor is still applied when Vds ≥ drive) was reasoned from the code, not measured on other circuits.
- **The p-channel halves were not patched or measured.** The candidate runs patch only the six n-channel stamps. The compiled p-channel stamps stay at `Vth 1.5 / beta 0.005 / sub 0` (and are off because the Vdd pin is floating). If the owner's registry change applies the same values to both channels, the PMOS behavior in a powered logic inverter would change; that was not measured here.
- **No source for a turn-on shape exists in the documents read.** The only shape candidate is derived from the forum plot (S2). This is a gap in the literature as read, not a claim that no such document exists anywhere.

---

## 7. Appendix — exact commands and artifacts

All commands run from `/home/joseph/projects/VesselDSP/core/cmos-fet-turn-on`. `$PUP` is the read-only circuit path above.

```sh
# 1. Sourcing downloads (into tmp/downloads/; hashes in SHA256SUMS.txt)
#    TI, Renesas, Fairchild, onsemi, RCA, SCHA004, CD4049, MC14049, CD4009,
#    KiCad HEF4000.lib and 4069Ub&Xhcu04.sub. Nexperia and ST are blocked (see §6).

# 2. Record the six NMOS Vgs/Vds once per BIAS with the shipped law:
bun tmp/instrument/record-drive.ts "$PUP"
#    writes tmp/instrument/vgs-{0p00,0p05,0p10,0p15,0p20}.bin,
#           tmp/instrument/vds-*.bin, tmp/instrument/drive-meta.json

# 3. The BIAS 0.16 ordering-control record (separate one-off):
bun tmp/instrument/record-one.ts "$PUP" 0.16
#    writes vgs-0p16.bin / vds-0p16.bin; the shipped fraction is:
bun tmp/instrument/one-fraction.ts 0p16 1.5 5e-3 0
#    -> 95.1 / 0.3 / 4.7 / 0.0 % (open/high/band/low), out-of-band 95.3 %

# 4. LFO period:
bun tmp/instrument/period.ts          # 2.2447 s by autocorrelation

# 5. The candidate replay (drive waveform + fractions + centre R + residuals):
bun tmp/instrument/analyse.ts

# 6. Synthetic controls in both directions:
bun tmp/instrument/controls.ts

# 7. Full-runtime validation of a patched candidate (examples):
bun tmp/instrument/validate-patch.ts "$PUP" 0.1 1.43 0.00145 0
bun tmp/instrument/validate-patch.ts "$PUP" 0.1 1.5 0.000379 0
bun tmp/instrument/validate-patch.ts "$PUP" 0 1.43 0.00145 0.10254

# 8. Newton iterations per sample, 1 kHz and 8 kHz at BIAS 0.10:
bun tmp/instrument/iterations.ts "$PUP"
```

Artifacts:

- `tmp/downloads/` — the PDFs, text extractions (`.txt`), the two KiCad model files, `SHA256SUMS.txt`, rendered pages under `pages/`.
- `tmp/instrument/law.ts` — the runtime law + band constants, shared by the instrument and the controls.
- `tmp/instrument/record-drive.ts`, `record-one.ts`, `period.ts`, `analyse.ts`, `controls.ts`, `validate-patch.ts`, `iterations.ts`, `probe0.ts`, `nodes.ts`, `timing.ts`, `lfo-probe.ts`, `one-fraction.ts`.
- `tmp/instrument/analyse.out`, `iterations.out` — the captured outputs of the two tables.
- The report itself: `tmp/cmos-fet-law-report.md`.

No file under `packages/*/src` was modified; `git status --porcelain` is clean apart from ignored `tmp/`. No commit, push, tag, publish, merge, rebase, stash or destructive git was done. All scratch is under this worktree's `tmp/`; no process is left running.
