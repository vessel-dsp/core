# Builder parts round 2: aliases and cited rows

Task `task_a139b8094121`, 2026-12-22, worktree `registry-builder-parts`
(branch `indiejoseph/registry-builder-parts`). Inputs:
`artifacts/tmp/builders-unified/core-candidates.md` (50 parts with local data,
then 45 spelling-variant pairs), `unsupported-parts.md` beside it, and the first
pass in `core/core-missing-parts/missing-parts-report.md` (read first; its
"no row" verdicts are not redone except where a new source below answers them).

Rules applied, per the task and the existing registry conventions
(`registry-data/bjt.ts` forms 1-2, `jfet.ts` form 3, loader validation):

- **Alias** only for the same silicon under the manufacturer's own naming:
  package / tape / RoHS suffix, maker prefix, or a device stem whose orderable
  the catalog already keys on. Grade, rank and voltage letters are **not**
  aliases (they change figures); each such pair is rejected below with the
  reason, or takes its own row where a sheet prints its figures.
- **Row** only where a manufacturer (or original-manufacturer) document prints
  or bounds each figure. The artifacts `.md` notes were treated as pointers,
  never as sources (their generic values, e.g. `IS 1e-12`, were not used).
  Local PDFs in `artifacts/parts/` and documents linked from the notes were
  downloaded into this worktree's untracked `tmp/dl/`; fetched sheets are cited
  by maker, document, page and quoted figure, following the existing rows.
  MIN-only / MAX-only figures never yield a value (existing convention).
- No version bump, no release, no push. Nothing outside the worktree edited.

Projects counts are from `core-candidates.md` (first list) and its variant list.

## Table 1 — first-list parts (50)

| part | projects | outcome | source (file or URL, page, quoted figure) |
|---|---|---|---|
| MPSA13 | 48 | not added: Darlington. MIN-only hFE / MAX-only VBE(on) (first-pass verdict stands); the BJT law is a single transistor and no Darlington auto-detection exists in `packages/compiler/src` (grep: no `darlingtonStages`), so the catalog cannot express it | first-pass report §3; onsemi MPSA13/D via the note's link |
| 1N270 | 35 | not added: no manufacturer sheet in local holdings; notes carry distributor/prose values only and the README's linked Vishay document is the 1N4148 sheet. No citable (If,Vf) pair for an IS/n derivation | `artifacts/parts/diodes/1N270/README.md` (link `vishay.com/docs/81857/1n4148.pdf`) |
| PN2222 | 23 | not added: alias to PN2222A rejected (grade letter, explicit task example). onsemi prints PN2222A only; the note links the PN2222A sheet | first-pass report §1a; note link `onsemi.com/.../2n2222a-d.pdf` |
| 2N3565 | 20 | not added: the note's onsemi URL returns the onsemi documentation landing page (no 2N3565 sheet obtained); the note's hFE range is uncited | note link `onsemi.com/pub/Collateral/2N3565-D.PDF` (landing page fetched 2026-12-22) |
| 2N2907 | 20 | not added: alias to 2N2907A rejected (grade). onsemi prints 2N2907A only | first-pass report §1a; note link `p2n2907a-d.pdf` |
| 1N34 | 15 | not added: the only local source is a community compact-model file (pedalkernel `diode.mod`); no manufacturer sheet or figures. (1N34A has its own measured row; the bare number is a different grade.) | `artifacts/parts/diodes/1N34/README.md` |
| CA3130 | 12 | **alias** to the existing CA3130EZ entry (bare device stem; added to that entry's `partIds`, the GBW/bias absent lists, and `part-number.ts`) | Intersil FN817 (fetched `tmp/dl/ca3130.pdf`, experimentalistsanonymous host) p1 pinout/ordering (`CA3130E` PDIP) and p2 Table 1: `Large-Signal Voltage Gain AOL: CA3130 MIN 50 TYP 320 kV/V` and the same row for CA3130A — the entry's 320000 is the printed TYP for the bare column too |
| OC71 | 9 | not added: the note's Fairchild link is dead (HTML error page fetched); no manufacturer sheet obtained; note values are generic | note link `fairchildsemi.com/datasheets/OC71.pdf` |
| BC108C | 9 | **row**: IS derived, BF = printed TYP 520 (C rank). Alias to BC108 rejected (rank) | Philips BC107/108/109 Product Specification 1997 Sep 03 (M3D125, via third-party host, fetched `tmp/dl/philips-bc107.pdf`) p4: `BC108C; BC109C MIN 420 TYP 520 MAX 800` at IC=2mA/VCE=5V; `VBE MIN 550 TYP 620 MAX 700 mV` → IS 7.6822511e-14 |
| 2N404A | 8 | not added: onsemi URL returns landing page; no sheet obtained | note link `onsemi.com/pub/Collateral/2N404A-D.PDF` |
| BC184 | 7 | not added: only the BC184C (C-grade) Fairchild sheet was obtained (via silicon-ark host); it prints no bare-BC184 figures to transfer | Fairchild BC184C Rev. A1 (2002) p1 fetched `tmp/dl/fairchild-bc184b.pdf`: title `BC184C` only |
| BC107 | 7 | **row**: IS derived, BF geometric midpoint of the printed range | Philips M3D125 p2 QUICK REFERENCE: `hFE BC107 MIN 110 MAX 450` (IC=2mA, VCE=5V) → 222.4859546; p4 VBE TYP 0.62 V → IS 7.6822511e-14 |
| LM301 | 7 | not added: an LM301AN entry already exists (A grade, gain TYP 160 V/mV). TI SNOSBS0D and onsemi LM301A/D print LM301A only; the bare stem is not covered by those figures, so no alias | TI SNOSBS0D (local `lm301-lm101a-n.pdf`) title `LM101A-N, LM201A-N, LM301A-N`; onsemi LM301A/D Rev. 12 ordering `LM301AN` (fetched `tmp/dl/onsemi-lm301a.pdf`) |
| BAS33 | 5 | not added: Vishay sheet prints VF MAX-only (1.0 V at 100 mA) plus a characteristic graph; no printed TYP pair exists for the IS/n derivation (graphs are never read by eye here) | `artifacts/parts/diodes/BAS33/datasheets/bas33-vishay.pdf` (Vishay doc 85541) p2 ELECTRICAL CHARACTERISTICS |
| CD4046 | 5 | **alias** to the existing CD4046B entry (bare stem; the CD4047 entry already lists the bare stem beside CD4047B) | catalog entry cites TI CD4046B SCHS043B; local note `logic-timing/CD4046/README.md` points at `cd4046b.pdf` |
| BC560 | 5 | not added: onsemi BC559/D prints ratings for BC559/BC560 but DC hFE rows for BC559 and the B/C ranks only — no bare-BC560 hFE row exists to cite (BC550/D mentions BC560 only as the complement's name) | onsemi BC559/D Rev. 3 (fetched `tmp/dl/onsemi-bc559d.pdf`) p2 ON CHARACTERISTICS |
| 1N400X | 5 | not added: not a part number (family wildcard as printed in BOMs) | — |
| BC108B | 5 | **row**: IS derived, BF = printed TYP 290 (B rank) | Philips M3D125 p4: `BC107B; BC108B; BC109B MIN 200 TYP 290 MAX 450`; VBE TYP 0.62 V → IS 7.6822511e-14 |
| 2SK246 | 4 | **row**: Vt and Beta derived from the printed unbinned ranges | Toshiba 2SK246 (2001-05-31, scan in `artifacts/parts/jfets/2SK246/datasheets/toshiba-2sk246.pdf`) p1: `VGS(OFF) MIN -0.7 MAX -6.0 V` → -3.35 V; `IDSS MIN 1.2 MAX 14 mA` (ranks Y/GR/BL in the note) → Beta 7.6e-3/3.35² = 6.77211e-4 |
| CD4040 | 4 | not added: 12-stage counter — the catalog has no counter law to key a row on (CD4015's shift-register entry is a different device); building the model is out of scope for a registry row | note cites TI CD4040B SCHS030D |
| LM567 | 4 | not added: tone decoder — no catalog model exists for it | note cites National LM567/LM567C (1999) |
| 2N6027 | 3 | not added: programmable UJT — eta is set by the external divider, so the UJT class's intrinsic eta+Rbb row cannot express it | note cites onsemi 2N6027A/D |
| 1N4003 | 3 | not added: the family sheet prints a single VF TYP point (0.93 V at 1.0 A, all types); no pair for an IS/n derivation, and no 1N4003 manufacturer model is in local holdings (the existing 1N4001/4002 rows rest on Diodes Inc model files) | `artifacts/parts/diodes/1N4007/datasheets/1n4007.pdf` (onsemi 1N4007/D) ELECTRICAL CHARACTERISTICS |
| BC173 | 3 | **row**: IS and BF derived from the printed ranges | Micro Electronics BC171/172/173 sheet (scan, `artifacts/parts/bjts/BC173/datasheets/micro-electronics-bc171-bc172-bc173.pdf`) p1: `VBE(on) BC173 MIN 0.55 MAX 0.7 V` at IC=2mA/VCE=5V → IS 6.3312899e-14; `hFE MIN 110 MAX 800` → 296.6479395 |
| BC239 | 3 | not added: first-pass verdict stands — onsemi BC237/D prints no bare-BC239 DC hFE row (wave-4 comment in `bjt.ts`); the note itself records the same gap | onsemi BC237/D (local `onsemi-bc237-d.pdf`) p2 |
| LM317 | 3 | not added: adjustable regulator — the fixed-`volts` regulator class cannot express a divider-set output; needs a model, not a row | note cites TI LM317 |
| PN4393 | 2 | **row**: Vt and Beta derived (PN prefix row) | Vishay Siliconix 2N/PN/SST4391 Series, doc 70241 S-04028 Rev. F (fetched `tmp/dl/pn4393-dk.pdf` via DigiKey host; the note's Vishay doc number 87444 is a Schottky rectifier, not this part) p1 `2N/PN/SST4393 VGS(off) -0.5 to -3 V`, p2 `IDSS PN 4393 MIN 5 MAX 60 mA` → Vt -1.75 V, Beta 1.0612245e-2 |
| LM4558 | 2 | not added: no LM4558 sheet exists at the note's TI link (404 fetched; first-pass: not a maker part number under this spelling) | note link `ti.com/lit/ds/symlink/lm4558.pdf` (404) |
| 1N914B | 2 | not added: B grade. The onsemi sheet's 914B VF row is a single MIN/MAX point at 5 mA (0.62–0.72 V) — no pair for IS/n. Alias to 1N914 rejected (grade) | `artifacts/parts/diodes/1N914/datasheets/onsemi-1n914.pdf` ELECTRICAL CHARACTERISTICS |
| 2N5459 | 2 | not added: the linked onsemi family sheet covers 2N5457/2N5458 only; it prints no 2N5459 figures | onsemi 2N5457/D (fetched `tmp/dl/onsemi-2n5457d.pdf`) p2 OFF/ON CHARACTERISTICS |
| BC558 | 2 | not added: not printed on the BC559/D sheet (BC559/BC560 only); BC550/D mentions it only as a complement name — no electrical row to cite | onsemi BC559/D p1; BC550/D p1 |
| 2N5306 | 2 | not added: Darlington (same model limit as MPSA13; hFE 7000–70000 is a two-junction figure) | note cites Fairchild 2N5306 Rev. B1 |
| 2N2484 | 2 | **row**: IS and BF derived | Semicoa 2N2484 Rev. F (2002, fetched `tmp/dl/semicoa-2n2484.pdf` via third-party host — the note's link) p2: `VBE MIN 0.5 MAX 0.7 V` at IC=100uA → IS 8.3261401e-15; `hFE5 MIN 250 MAX 800` at IC=1mA → 447.2135955 |
| 1N916 | 2 | not added: bare 1N916 on the onsemi sheet is VF MAX-only at 10 mA; the ranged row printed is the 916B grade's. No pair for IS/n | onsemi 1N914/D ELECTRICAL CHARACTERISTICS (`914 / 916 / 4148 IF=10mA MAX 1.0 V`) |
| CD4093 | 2 | not added: quad Schmitt NAND — the catalog's CMOS gate entry is hex *inverters* only; a NAND model would be new law work, not a row | note cites TI CD4093B SCHS115D |
| BC108A | 2 | **row**: IS derived, BF = printed TYP 180 (A rank) | Philips M3D125 p4: `BC107A; BC108A MIN 110 TYP 180 MAX 220`; VBE TYP 0.62 V → IS 7.6822511e-14 |
| 2N5008 | 1 | not added: the linked onsemi sheet URL returns the landing page; no figures obtained | note link `p2n5008-d.pdf` |
| 2SD352 | 1 | not added: the note's source is a distributor listing (Jotrin), not a manufacturer document; no sheet obtained | `artifacts/parts/bjts/2SD352.md` |
| 1N575A | 1 | not added: the note's linked Vishay document (88501) is a bridge rectifier (B40C1500G), not 1N575A; no figures obtained | `vishay.com/doc?88501` fetched 2026-12-22 |
| 1N5229 | 1 | **row**: breakdownVolts = printed NOM 4.3 V | Vishay 1N5221–1N5267 doc 85588 Rev. 2.4 (local `vishay-1n5221-1n5267-zener-datasheet.pdf`) p2: `1N5229 4.3` under `VZ at IZT1 NOM.` (IZT1 = 20 mA); bare id printed in the PART NUMBER column |
| BC170 | 1 | not added: the sheet prints A/B/C group hFE rows only (no unbinned row) and no VBE(on) (VBEsat MAX-only 0.7 V at forced beta) — no unbinned figure to cite | `artifacts/parts/bjts/BC170/datasheets/silicon-ark-bc170-generic.pdf` (scan) p28 Characteristics |
| 2N2614 | 1 | not added: hFE is MIN-only (100 min, JEDEC generic listing); MIN-only never derives BF under the registry rules (the note itself warns against averaging the floor) | `artifacts/parts/bjts/2N2614.md` evidence table |
| CD4015 | 1 | **alias** to the existing CD4015B entry (bare stem, same pattern as CD4046/CD4047) | catalog entry cites TI CD4015B SCHS025D; note cites the same sheet |
| BC237B | 1 | **row**: IS derived, BF = printed TYP 290 | onsemi BC237/D Rev. 4 (local `onsemi-bc237-d.pdf`) p2: `VBE(on) MIN 0.55 TYP 0.62 MAX 0.7 V` at IC=2mA → IS 7.6822511e-14; `hFE BC237B MIN 200 TYP 290 MAX 460` |
| BC557 | 1 | not added: same as BC558 (not on the BC559/D sheet) | onsemi BC559/D p1 |
| 1N4747A | 1 | **row**: breakdownVolts = printed TYP 20 V | onsemi 1N4728A–1N4758A (1N4736AT/D Rev. 10, local `1n4742a-onsemi.pdf`) p2: `1N4747A: VZ MIN 19 TYP 20 MAX 21 V @ IZ = 12.5 mA` |
| 2N5953 | 1 | **row**: Vt and Beta derived (the 2N5952 row's sibling column on the same sheet) | Central Semiconductor 2N5949 Series R1 2018-04-25 (local `2N5949_SERIES.pdf`) p1: `VGS(OFF) 2N5953 MIN 0.8 MAX 3.0 V` → -1.9 V; `IDSS MIN 2.5 MAX 5.0 mA` → Beta 1.0387812e-3 |
| MN3006 | 1 | not added: BBD macro construction (stage count/clock law) is not a registry-data row — there is no BBD parameter class; not attempted | note cites Panasonic MN3000 series |
| MN3012 | 1 | not added: multi-tap BBD with built-in clock generator — same limit as MN3006 | note cites Panasonic MN3000 series |

## Table 2 — spelling-variant pairs (45)

Accepted = alias added in `part-number.ts` **and** in the target's catalog
entry `partIds` (or record `aliases` for MPSA06G/CD4069UB/LM386N), so the
spelling resolves on both the identification path and the law path.

| variant → target | projects | outcome | source / reason |
|---|---|---|---|
| PN2222→PN2222A | 23 | not added: grade letter changes figures (VCEO 30 V vs 40 V, different hFE bins); task's explicit example | onsemi prints PN2222A only (first pass) |
| 2N2907→2N2907A | 20 | not added: grade letter (task example) | onsemi prints 2N2907A only |
| 1N34→1N34A | 15 | not added: grade letter (task example); 1N34A's row is a bench measurement of the A grade | `registry-data/diode.ts` 1N34A record |
| 2SK30→2SK30A | 12 | not added: grade letter (task example); 2SK30A's channel deliberately stays class-default (wave-1 verdict in `jfet.ts`) | `registry-data/jfet.ts` header |
| BC108C→BC108 | 9 | not added as alias: C is a gain rank — own row instead (Table 1) | Philips M3D125 p4 rank rows |
| LM386N→LM386 | 8 | **alias** | TI LM386 SNAS545D Device Information p1: orderables `LM386N-1/-3/-4 PDIP` — LM386N is the stem + N package code (fetched `tmp/dl/ti-lm386.pdf`) |
| JRC4559→4559 | 6 | **alias** | JRC maker prefix: the NJM4559 sheet is JRC's (catalog 4559-entry comment, "the JRC NJM4558/NJM4559 sheet"); bare 4559 already rides that entry with no figure of its own |
| BC109B→BC109 | 6 | not added: B is a gain rank; the unbinned BC109 row is a different (family) figure. No B-rank row was in this pass's first list | Philips M3D125 p4 rank rows |
| BC108B→BC108 | 5 | not added as alias: B rank — own row instead (Table 1) | Philips M3D125 p4 |
| CD4049UB→CD4049 | 4 | **alias** | TI CD4049UB sheet title is the device name; `CD4049UBE` is its PDIP orderable, already in the entry (fetched `tmp/dl/ti-cd4049ub.pdf`) |
| TL072P→TL072 | 3 | not added: TI prints `TL072CP` (C grade + P package), not the bare-P stem (first-pass verdict stands); dropping the C drops the grade | TI TL072 Package Option Addendum (fetched `tmp/dl/ti-tl072.pdf`): `TL072CP PDIP (P)` |
| CD4047BE→CD4047 | 3 | **alias** | TI CD4047B Package Option Addendum: `CD4047BE PDIP (N)` orderable printed (fetched `tmp/dl/ti-cd4047b.pdf`) |
| CD4066BE→CD4066 | 3 | **alias** | TI CD4066B addendum: `CD4066BE PDIP (N)` printed (fetched `tmp/dl/ti-cd4066b.pdf`) |
| BC547C→BC547 | 3 | not added: C is a gain rank (420–800 class); BC547's row is the unbinned family figure | onsemi BC550/D p2 hFE CLASSIFICATION |
| BC547A→BC547 | 3 | not added: A is a gain rank (110–220) | onsemi BC550/D p2 |
| 1N456→1N456A | 2 | not added: A grade letter; bare 1N456 figures are not printed by the cited sheets (1N456A's own row is a community card) | `registry-data/diode.ts` 1N456A record |
| RC4580→4580 | 2 | **alias** | Maker prefix on the generic number that already rides the NJM4580 entry (wave-8 comment there); same pattern as RC4558* in the 4558 entry |
| 1N914B→1N914 | 2 | not added: B grade (tighter VF limits on the onsemi sheet) | onsemi 1N914/D ELECTRICAL CHARACTERISTICS |
| BC108A→BC108 | 2 | not added as alias: A rank — own row instead (Table 1) | Philips M3D125 p4 |
| 4558D→4558 | 2 | **alias** | D = DIP package suffix (`NJM4558D` orderable in the same entry; catalog 4559 comment: "suffix is package") |
| 1N4743→1N4743A | 1 | not added: A tolerance grade; onsemi prints 1N4743A only (first-pass verdict) | onsemi 1N4736AT/D p2 |
| CD4049BE→CD4049 | 1 | **alias** | B-series + E (PDIP) suffixes on the CD4049 stem the entry already lists; same suffix pattern as CD4047BE/CD4066BE above |
| LM324N→LM324 | 1 | **alias** (also added to LM324's GBW record and absent lists) | TI LM324 addendum: `LM324N PDIP (N)` orderable printed (fetched `tmp/dl/ti-lm324.pdf`) |
| 2SC828Q→2SC828 | 1 | not added: Q is a gain rank (130–260 of the 130–520 range) | `registry-data/bjt.ts` 2SC828 record (Panasonic databook p293) |
| TL062P→TL062 | 1 | not added: TI prints `TL062CP`, not bare-P (same verdict as TL072P) | TI TL062 addendum (fetched `tmp/dl/ti-tl062.pdf`) |
| 4558DD→4558 | 1 | **alias** | DD package suffix (`NJM4558DD` in the same entry) |
| BF244→BF244A | 1 | not added: A grade letter with its own (narrower) VGS(off) specification; no sheet fetched prints the bare number covered by the A figures | — |
| LM324A→LM324 | 1 | not added: A grade — TI specifies LM324A separately (its own electrical table, §6.9) with tighter offset figures | TI LM324 SLOS066AE §6.9 (fetched `tmp/dl/ti-lm324.pdf`) |
| RC1458→1458 | 1 | **alias** | Maker prefix on the generic number that already rides the LM1458 entry (first-pass bare-1458 verdict) |
| LM308A→LM308 | 1 | not added: A grade letter (tighter grade specification) | — |
| 2SC828A→2SC828 | 1 | not added: A is a gain classification on the Panasonic sheet, not a package suffix | `registry-data/bjt.ts` 2SC828 record |
| MPSA06G→MPSA06 | 1 | **alias** (record `aliases`) | G = onsemi Pb-free/RoHS suffix per its ordering tables (e.g. `BC237BG` in the BC237/D sheet fetched locally) |
| TC1044SZPA→TC1044S | 1 | not added: the ZPA letters' meaning could not be verified — no Microchip TC1044 sheet was obtainable (ww1.microchip.com returns a bot-wall page); catalog orderables are TC1044SCPA/EPA/etc. | fetch attempted 2026-12-22 |
| TL071P→TL071 | 1 | not added: TI prints `TL071CP` (same verdict as TL072P) | TI TL071 addendum (fetched `tmp/dl/ti-tl071.pdf`) |
| BC559B→BC559 | 1 | not added: B is a gain rank (200–460 class row) | onsemi BC559/D p2 |
| BC548C→BC548 | 1 | not added: C is a gain rank | onsemi BC550/D p2 classification |
| LM358L→LM358 | 1 | not added: the `L` letter's meaning is not documented in the fetched TI LM358 sheet (orderables are LM358P/PSR/PW…); unverified suffix, not added | TI LM358 addendum (fetched `tmp/dl/ti-lm358.pdf`) |
| CD4047N→CD4047 | 1 | not added: TI's PDIP orderable for this device is CD4047BE (its package code is N, but the printed spelling is BE); no sheet fetched prints `CD4047N` | TI CD4047B addendum |
| CD4007B→CD4007 | 1 | **alias** | B-series suffix in TI's CMOS device naming (CD4047B/CD4066B sheets fetched); entry already lists CD4007UB/CD4007UBE spellings |
| CD4069UB→CD4069 | 1 | **alias** (record `aliases`) | TI CD4069UB sheet title is the device name; `CD4069UBE` (in the record) is its PDIP orderable (fetched `tmp/dl/ti-cd4069ub.pdf`) |
| TL074P→TL074 | 1 | not added: TI prints `TL074CPW…` orderables, not bare-P (same verdict as TL072P) | TI TL074 addendum (fetched `tmp/dl/ti-tl074.pdf`) |
| NE5532N→NE5532 | 1 | not added: TI prints `NE5532P` (PDIP P); no sheet fetched prints the N spelling for this device | TI NE5532 addendum (fetched `tmp/dl/ti-ne5532.pdf`) |
| CD4069N→CD4069 | 1 | not added: same verdict as CD4047N — TI prints the UB device name + UBE orderable, not an N spelling | TI CD4069UB sheet |
| 2N3906S→2N3906 | 1 | not added: the `S` suffix's meaning (package? grade?) is not documented in any sheet fetched for this pass; unverified, not added | — |
| TL072S→TL072 | 1 | not added: TI prints `TL072CPS` (SO package), not the bare-S stem | TI TL072 addendum |

## Notes

- **MPSA13 (task flag).** The artifacts note claims the compiler auto-detects
  Darlingtons from the part number. It does not: `grep -rni darlington
  packages/compiler/src` finds only comment mentions (CA3094's integral
  Darlington, a tube schematic description), and no `darlingtonStages` symbol
  exists. MPSA13/MPSA14/2N5306 therefore stay unresolved rather than taking a
  single-transistor row with a two-junction Vbe. Building Darlington support
  is model work outside this task.
- **Fetched sheets** (untracked `tmp/dl/` in this worktree, cited as fetched
  manufacturer sheets with no vendored copy, per existing convention):
  Philips BC107/108/109 (M3D125), onsemi BC559/D, onsemi 2N5457/D (no 5459
  row), onsemi LM301A/D, Semicoa 2N2484 Rev. F, Vishay Siliconix PN4393 family
  (doc 70241 via DigiKey host), Intersil CA3130 FN817, TI TL071/TL072/TL074/
  TL062/LM324/LM358/NE5532/CD4047B/CD4066B/CD4069UB/CD4049UB/LM386 addenda.
- **Changed files**: `packages/compiler/src/registry-data/bjt.ts` (+BC107,
  BC108A/B/C, BC173, BC237B, 2N2484; MPSA06G alias), `jfet.ts` (+2SK246,
  2N5953, PN4393), `zener.ts` (+1N4747A, 1N5229), `poweramp.ts` (LM386N alias),
  `mosfet.ts` (CD4069UB alias), `opamp.ts` (LM324N GBW record; absent-list
  spellings), `part-catalog.ts` (entry `partIds` spellings), `part-number.ts`
  (canonical aliases), new test `packages/compiler/tests/builder-parts-round2.test.ts`.
