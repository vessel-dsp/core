// Diode registry data: wave-3 manufacturer-model fill.
//
// One value per parameter; a parameter with no allowed-source citation is not loadable,
// so it is omitted here and the stamp gap-fills the class default (never a guess):
//
// - `saturationCurrent` + `emissionCoefficient`: transcribed from the manufacturer's own
//   SPICE/PSpice model card (`basis: "manufacturer-model"`), IS and N as printed.
// - `seriesResistance`: the card's ohmic RS, which is the quantity the engine's diode
//   law stamps (unlike the dynamic impedance at breakdown, which is never mapped).
// - `thermalVoltage`: omitted throughout (kT/q at room temperature, not a per-part
//   figure); the stamp keeps 0.025852 V.
// - `breakdownVolts`: omitted throughout (the stamp keeps the no-knee 0; a knee belongs
//   to class `zener` and the existing `zenerLaw` path, not here). CJO/M/VJ/TT/BV/IBV
//   have no schema field and are never mapped.
//
// Wave-1/2 verdict (empty by verdict, not by omission) is superseded for the eleven
// parts below plus 1N914: every entry was read from a manufacturer-published model file
// in this run. The only datasheet-derived entry is OA91 at the end (form 4 met by the
// Mullard March 1968 sheet's printed TYP points); the older rows have none.
// Typed aliases: one -- `1S-188FM` on the
// 1S188FM record below is the hyphenated spelling the BOSS OC-2 service notes print
// for these same diodes (legend row L, Ge symbol); a `DI_` model-name prefix would
// not be an equivalence claim, and no file below states one.
//
// MEASURED ENTRIES (first landed 2026-10-20): the `measured` basis in `loader.ts`
// is for the owner's bench values -- generic LED colour defaults and the diodes with
// no manufacturer model (1N34A, 1N60P, D9E, D9K, BAT85S carry community records above;
// 1N4148's community record was replaced by the owner's bench pair below, per the
// owner's 2026-10-20 ruling). Each measured IS+n cites the committed measurement JSON
// (schema `vesseldsp.junction-default-measurement.v1`, `perDevice` `isEngine`/`nEngine`
// pooled over every sample at the engine VT 0.025852 V) with instrument, conditions,
// sample count, date, repo-relative path and sha256; see `led-measurement.html` and
// its README. The remaining diodes are unmeasured.
//
// Plausibility disclosures (transcribed as printed, not fitted): 1N5817 IS 870 uA lands
// the 1 mA Vf at ~7 mV (a high-current fit, weak at low current); BAT43 N 4.995 lands
// the 1 mA Vf at ~95 mV; B340A N 0.775 is below unity. The loader checks shape and
// provenance, never plausibility; the Vf table in the wave-3 report shows each model.

// Wave-4 community fill (provisional `community` basis, decided 2026-10-19 option B)
// plus the DEC-sheet 1N60/1N60P datasheet pair found during the wave-4 search.
//
// A `community` value is one published sample, not a measurement of the part: the
// compiler names every device that runs on one (`registry-provisional-value`), and
// adding a datasheet, manufacturer-model or measured record for the same parameter of
// the same part throws until the community record is removed. An original-manufacturer
// datasheet hosted on a third-party site is still `datasheet` (the DEC sheet below).

import { definePartData, type PartDataEntry } from "./loader";

const ST_BAT46_PAGE = "https://www.st.com/en/diodes-and-rectifiers/bat46.html";
const ST_ZIP_CAUTION =
	"Owner download /home/joseph/projects/VesselDSP/tmp/st_signal_schottky_diodes_pspice_models_v4.zip " +
	"sha256 5b256603d6d12fa9957aa6d149d3762e2fd623eff37a50aa67a4fb4499e6f197, inner file " +
	"ST_SIGNAL_SCHOTTKY_V8.LIB header 'Revision 8.0, DEC 2021' (CRLF; `.MODEL` lines continue on `+` lines). " +
	"The same zip is listed on the BAT41 product page (https://www.st.com/en/diodes-and-rectifiers/bat41.html).";
const DIODES_SPICE_INDEX = "https://www.diodes.com/design/tools/spice-models";
const DIODES_BUNDLE_CAUTION =
	"Owner download /home/joseph/projects/VesselDSP/tmp/Schottky (.5A and Above).spice.txt " +
	"sha256 648628e3ed53cfcda631fee8cdc3a49de0d85be99962a3e6e6fc0c3aff57d493.";

const NEXPERIA_BAT85_PAGE =
	"https://www.nexperia.com/products/diodes/schottky-diodes-and-rectifiers/schottky-diodes-and-rectifiers-if-lt-1-a/BAT85.html";
const NEXPERIA_BAT85_FILE = "https://assets.nexperia.com/documents/spice-model/BAT85.txt";
// The card as the owner pasted it (the Nexperia server refuses scripted downloads), with the
// trailing blanks after each `+ ` line removed.
const NEXPERIA_BAT85_LINE =
	".MODEL BAT85 D\n+ IS = 2.076E-7\n+ N = 1.023\n+ BV = 33\n+ IBV = 10E-6\n+ RS = 2.326\n" +
	"+ CJO = 1.21E-11\n+ VJ = 0.1319\n+ M = 0.2904\n+ EG = 0.69\n+ XTI = 2";
const NEXPERIA_BAT85_CAUTION =
	"Owner-pasted copy of the Nexperia model file saved at " +
	"/home/joseph/projects/VesselDSP/tmp/nexperia-BAT85-spice-model-owner-paste-2026-10-20.txt " +
	"sha256 77d17ba226543aacb38c338d9f59b675030ebb3a3447969a43edccbdc783b887 (file header " +
	"'BAT85 / Nexperia / Schottky barrier diode, IFmax 200mA, VRmax 30V, VFmax 400mV @ IF 10mA, " +
	"IRmax 2uA @ VR 25V', package SOD68, simulator SPICE2). The `.SUBCKT BAT85 1 2` wraps the diode " +
	"with `R1 1 2 5.416E+7`, which the card says 'does not reflect physical devices' and is a " +
	"reverse-mode aid; it is not mapped, nor are BV/IBV/CJO/VJ/M/EG/XTI.";

const BAT85S_WHY_NO_BETTER_SOURCE =
	"Vishay publishes no SPICE model for the BAT85S (its datasheet, document 85513 Rev. 2.2 " +
	"07-Nov-2024, sha256 0152851a68f60cce52ba39846c00860c71ebfdf878b89a893255abc6d55ce050, lists " +
	"3D models, marking, parametric search and order samples only) and prints MAX-only forward " +
	"voltages (240 mV at 0.1 mA, 320 at 1, 400 at 10, 500 at 30, 800 at 100), so no two-typical " +
	"form-4 pair exists. No document found states that the BAT85S is the Nexperia BAT85; what is " +
	"shared is the printed limits (VR 30 V, IF 200 mA, VF max 400 mV at 10 mA, IR max 2 uA at " +
	"25 V). Provisional on that basis, and checked only against the Vishay maxima.";

export const diodeRegistryRecords: readonly PartDataEntry[] = definePartData([
	{
		// ST small-signal Schottky, DO-35 (exact part id; the Minimelf/SOD-323/SOD-523/
		// SOD-123 FILM lines in the same file are package variants, not registered).
		partIds: ["BAT41"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 10e-9,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 124, card '.MODEL " +
					"BAT41 D': 'IS=10.000E-9' = 1e-08 against this record's 1e-08 (identical figure -- a " +
					"mirror of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L124",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO-35 card:\n` +
					".MODEL BAT41 D\n+ IS=10.000E-9 N=1.4402 RS=.12219 IKF=291.59E-6 EG=.69 CJO=3.5613E-12\n+ M=.49981 VJ=.36559 ISR=2.0076E-9 FC=0.5 NR=4.9950 TT=0  XTI=2",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT41 D\n+ IS=10.000E-9 N=1.4402 RS=.12219 IKF=291.59E-6 EG=.69 CJO=3.5613E-12\n+ M=.49981 VJ=.36559 ISR=2.0076E-9 FC=0.5 NR=4.9950 TT=0  XTI=2",
			},
			emissionCoefficient: {
				value: 1.4402,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 124, card '.MODEL " +
					"BAT41 D': 'N=1.4402' = 1.44 against this record's 1.44 (identical figure -- a mirror of " +
					"the cited card or the same printed number, so a transcription check, not an independent " +
					"witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L124",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO-35 card:\n` +
					".MODEL BAT41 D\n+ IS=10.000E-9 N=1.4402 RS=.12219 IKF=291.59E-6 EG=.69 CJO=3.5613E-12\n+ M=.49981 VJ=.36559 ISR=2.0076E-9 FC=0.5 NR=4.9950 TT=0  XTI=2",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT41 D\n+ IS=10.000E-9 N=1.4402 RS=.12219 IKF=291.59E-6 EG=.69 CJO=3.5613E-12\n+ M=.49981 VJ=.36559 ISR=2.0076E-9 FC=0.5 NR=4.9950 TT=0  XTI=2",
			},
			seriesResistance: {
				value: 0.12219,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 124, card '.MODEL " +
					"BAT41 D': 'RS=.12219' = 0.1222 against this record's 0.1222 (identical figure -- a " +
					"mirror of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L124",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO-35 card:\n` +
					".MODEL BAT41 D\n+ IS=10.000E-9 N=1.4402 RS=.12219 IKF=291.59E-6 EG=.69 CJO=3.5613E-12\n+ M=.49981 VJ=.36559 ISR=2.0076E-9 FC=0.5 NR=4.9950 TT=0  XTI=2",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT41 D\n+ IS=10.000E-9 N=1.4402 RS=.12219 IKF=291.59E-6 EG=.69 CJO=3.5613E-12\n+ M=.49981 VJ=.36559 ISR=2.0076E-9 FC=0.5 NR=4.9950 TT=0  XTI=2",
			},
		},
	},
	{
		// ST small-signal Schottky, DO-35.
		partIds: ["BAT46"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 15.896e-6,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 154, card '.MODEL " +
					"BAT46 D': 'IS=15.896E-6' = 1.59e-05 against this record's 1.59e-05 (identical figure -- " +
					"a mirror of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L154",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO-35 card:\n` +
					".MODEL BAT46 D\n+ IS=15.896E-6 N=2.3964 RS=7.7928E-3 IKF=5.4695E-3 EG=.69 CJO=11.684E-12\n+ M=.5 VJ=.36094 ISR=10.010E-21 FC=0.5 NR=4.9950 TT=0 XTI=2",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT46 D\n+ IS=15.896E-6 N=2.3964 RS=7.7928E-3 IKF=5.4695E-3 EG=.69 CJO=11.684E-12\n+ M=.5 VJ=.36094 ISR=10.010E-21 FC=0.5 NR=4.9950 TT=0 XTI=2",
			},
			emissionCoefficient: {
				value: 2.3964,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 154, card '.MODEL " +
					"BAT46 D': 'N=2.3964' = 2.396 against this record's 2.396 (identical figure -- a mirror " +
					"of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L154",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO-35 card:\n` +
					".MODEL BAT46 D\n+ IS=15.896E-6 N=2.3964 RS=7.7928E-3 IKF=5.4695E-3 EG=.69 CJO=11.684E-12\n+ M=.5 VJ=.36094 ISR=10.010E-21 FC=0.5 NR=4.9950 TT=0 XTI=2",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT46 D\n+ IS=15.896E-6 N=2.3964 RS=7.7928E-3 IKF=5.4695E-3 EG=.69 CJO=11.684E-12\n+ M=.5 VJ=.36094 ISR=10.010E-21 FC=0.5 NR=4.9950 TT=0 XTI=2",
			},
			seriesResistance: {
				value: 7.7928e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 154, card '.MODEL " +
					"BAT46 D': 'RS=7.7928E-3' = 0.007793 against this record's 0.007793 (identical figure -- " +
					"a mirror of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L154",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO-35 card:\n` +
					".MODEL BAT46 D\n+ IS=15.896E-6 N=2.3964 RS=7.7928E-3 IKF=5.4695E-3 EG=.69 CJO=11.684E-12\n+ M=.5 VJ=.36094 ISR=10.010E-21 FC=0.5 NR=4.9950 TT=0 XTI=2",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT46 D\n+ IS=15.896E-6 N=2.3964 RS=7.7928E-3 IKF=5.4695E-3 EG=.69 CJO=11.684E-12\n+ M=.5 VJ=.36094 ISR=10.010E-21 FC=0.5 NR=4.9950 TT=0 XTI=2",
			},
		},
	},
	{
		// ST small-signal Schottky, DO35. N 4.995 is the printed fit value (see module note).
		partIds: ["BAT43"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 480.77e-6,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 144, card '.MODEL " +
					"BAT43 D': 'IS=480.77E-6' = 0.0004808 against this record's 0.0004808 (identical figure " +
					"-- a mirror of the cited card or the same printed number, so a transcription check, not " +
					"an independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L144",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO35 card:\n` +
					".MODEL BAT43 D IS=480.77E-6 N=4.9950 RS=40.150E-3 IKF=20.507\n+ EG=.69 XTI=2 CJO=13.698E-12 M=.50005 VJ=.38464 ISR=10.010E-21\n+ FC=0.5 NR=4.9950 TT=0",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT43 D IS=480.77E-6 N=4.9950 RS=40.150E-3 IKF=20.507\n+ EG=.69 XTI=2 CJO=13.698E-12 M=.50005 VJ=.38464 ISR=10.010E-21\n+ FC=0.5 NR=4.9950 TT=0",
			},
			emissionCoefficient: {
				value: 4.995,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 144, card '.MODEL " +
					"BAT43 D': 'N=4.9950' = 4.995 against this record's 4.995 (identical figure -- a mirror " +
					"of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L144",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO35 card:\n` +
					".MODEL BAT43 D IS=480.77E-6 N=4.9950 RS=40.150E-3 IKF=20.507\n+ EG=.69 XTI=2 CJO=13.698E-12 M=.50005 VJ=.38464 ISR=10.010E-21\n+ FC=0.5 NR=4.9950 TT=0",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT43 D IS=480.77E-6 N=4.9950 RS=40.150E-3 IKF=20.507\n+ EG=.69 XTI=2 CJO=13.698E-12 M=.50005 VJ=.38464 ISR=10.010E-21\n+ FC=0.5 NR=4.9950 TT=0",
			},
			seriesResistance: {
				value: 40.15e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 144, card '.MODEL " +
					"BAT43 D': 'RS=40.150E-3' = 0.04015 against this record's 0.04015 (identical figure -- a " +
					"mirror of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L144",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO35 card:\n` +
					".MODEL BAT43 D IS=480.77E-6 N=4.9950 RS=40.150E-3 IKF=20.507\n+ EG=.69 XTI=2 CJO=13.698E-12 M=.50005 VJ=.38464 ISR=10.010E-21\n+ FC=0.5 NR=4.9950 TT=0",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT43 D IS=480.77E-6 N=4.9950 RS=40.150E-3 IKF=20.507\n+ EG=.69 XTI=2 CJO=13.698E-12 M=.50005 VJ=.38464 ISR=10.010E-21\n+ FC=0.5 NR=4.9950 TT=0",
			},
		},
	},
	{
		// ST small-signal Schottky, DO35.
		partIds: ["BAT48"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 263.91e-9,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 174, card '.MODEL " +
					"BAT48 D': 'IS=263.91E-9' = 2.639e-07 against this record's 2.639e-07 (identical figure " +
					"-- a mirror of the cited card or the same printed number, so a transcription check, not " +
					"an independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L174",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO35 card:\n` +
					".MODEL BAT48 D IS=263.91E-9 N=1.0966 RS=.4109 IKF=29.589E-3\n+ EG=.69 XTI=2 CJO=29.800E-12 M=.50094 VJ=.41054 ISR=90.294E-9\n+ FC=0.5 NR=4.9949 TT=0",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT48 D IS=263.91E-9 N=1.0966 RS=.4109 IKF=29.589E-3\n+ EG=.69 XTI=2 CJO=29.800E-12 M=.50094 VJ=.41054 ISR=90.294E-9\n+ FC=0.5 NR=4.9949 TT=0",
			},
			emissionCoefficient: {
				value: 1.0966,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 174, card '.MODEL " +
					"BAT48 D': 'N=1.0966' = 1.097 against this record's 1.097 (identical figure -- a mirror " +
					"of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L174",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO35 card:\n` +
					".MODEL BAT48 D IS=263.91E-9 N=1.0966 RS=.4109 IKF=29.589E-3\n+ EG=.69 XTI=2 CJO=29.800E-12 M=.50094 VJ=.41054 ISR=90.294E-9\n+ FC=0.5 NR=4.9949 TT=0",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT48 D IS=263.91E-9 N=1.0966 RS=.4109 IKF=29.589E-3\n+ EG=.69 XTI=2 CJO=29.800E-12 M=.50094 VJ=.41054 ISR=90.294E-9\n+ FC=0.5 NR=4.9949 TT=0",
			},
			seriesResistance: {
				value: 0.4109,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/uncategorized/spice_complete/diode_ST.lib line 174, card '.MODEL " +
					"BAT48 D': 'RS=.4109' = 0.4109 against this record's 0.4109 (identical figure -- a mirror " +
					"of the cited card or the same printed number, so a transcription check, not an " +
					"independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/spice_complete/diode_ST.lib#L174",
				source:
					`ST product page ${ST_BAT46_PAGE}. ` +
					`${ST_ZIP_CAUTION} DO35 card:\n` +
					".MODEL BAT48 D IS=263.91E-9 N=1.0966 RS=.4109 IKF=29.589E-3\n+ EG=.69 XTI=2 CJO=29.800E-12 M=.50094 VJ=.41054 ISR=90.294E-9\n+ FC=0.5 NR=4.9949 TT=0",
				modelFileUrl: ST_BAT46_PAGE,
				modelLine:
					".MODEL BAT48 D IS=263.91E-9 N=1.0966 RS=.4109 IKF=29.589E-3\n+ EG=.69 XTI=2 CJO=29.800E-12 M=.50094 VJ=.41054 ISR=90.294E-9\n+ FC=0.5 NR=4.9949 TT=0",
			},
		},
	},
	{
		// Diodes Inc Schottky barrier rectifier. The bundle copy is identical to the
		// single file; the exact-part single file is cited.
		partIds: ["1N5817"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/Diode/DIODE2.lib line 125, " +
			"card '.model 1N5817 D': 'Is=31.7u' = 3.17e-05, ltwiki Standard.* mirror): this record's " +
			"0.00087 is 27x above it; not corroborated, kept as cited because the two are different " +
			"fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 870e-6,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/270/1N5817.spice.txt " +
					"(Diodes Inc 1N5817.spice.txt, MANIFEST sha256 " +
					"98e1fc5c0bfe70520852736011a4066e903c037497363da1b2a60d6b0fb4ca33, " +
					"identical card in the owner bundle Schottky (.5A and Above).spice.txt). Card lines:\n" +
					".MODEL DI_1N5817 D  ( IS=870u RS=81.3m BV=20.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.81 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/270/1N5817.spice.txt",
				modelLine:
					".MODEL DI_1N5817 D  ( IS=870u RS=81.3m BV=20.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.81 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.81,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 125, card '.model 1N5817 D': 'N=1.373' = " +
					"1.373 against this record's 1.81 (independent published fit, registry/card ratio 1.32); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L125",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/270/1N5817.spice.txt " +
					"(Diodes Inc 1N5817.spice.txt, MANIFEST sha256 " +
					"98e1fc5c0bfe70520852736011a4066e903c037497363da1b2a60d6b0fb4ca33, " +
					"identical card in the owner bundle Schottky (.5A and Above).spice.txt). Card lines:\n" +
					".MODEL DI_1N5817 D  ( IS=870u RS=81.3m BV=20.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.81 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/270/1N5817.spice.txt",
				modelLine:
					".MODEL DI_1N5817 D  ( IS=870u RS=81.3m BV=20.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.81 TT=4.32u )",
			},
			seriesResistance: {
				value: 81.3e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 125, card '.model 1N5817 D': 'Rs=.051' = " +
					"0.051 against this record's 0.0813 (independent published fit, registry/card ratio " +
					"1.59); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L125",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/270/1N5817.spice.txt " +
					"(Diodes Inc 1N5817.spice.txt, MANIFEST sha256 " +
					"98e1fc5c0bfe70520852736011a4066e903c037497363da1b2a60d6b0fb4ca33, " +
					"identical card in the owner bundle Schottky (.5A and Above).spice.txt). Card lines:\n" +
					".MODEL DI_1N5817 D  ( IS=870u RS=81.3m BV=20.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.81 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/270/1N5817.spice.txt",
				modelLine:
					".MODEL DI_1N5817 D  ( IS=870u RS=81.3m BV=20.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.81 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc Schottky barrier rectifier; bundle-only in hand (same index-page
		// citation as 1N5819; the DI_1N5818 card sits two cards below DI_1N5817 in the
		// owner bundle). Corpus: (project NetPort scan names 1N5818 once, DO-41).
		partIds: ["1N5818"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 263e-6,
				basis: "manufacturer-model",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_1N5818 D  ( IS=263u RS=73.1m BV=30.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.90 TT=4.32u )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_1N5818 D  ( IS=263u RS=73.1m BV=30.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.90 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.9,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 126, card '.model 1N5818 D': 'N=1.373' = " +
					"1.373 against this record's 1.9 (independent published fit, registry/card ratio 1.38); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L126",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_1N5818 D  ( IS=263u RS=73.1m BV=30.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.90 TT=4.32u )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_1N5818 D  ( IS=263u RS=73.1m BV=30.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.90 TT=4.32u )",
			},
			seriesResistance: {
				value: 73.1e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 126, card '.model 1N5818 D': 'Rs=.051' = " +
					"0.051 against this record's 0.0731 (independent published fit, registry/card ratio " +
					"1.43); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L126",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_1N5818 D  ( IS=263u RS=73.1m BV=30.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.90 TT=4.32u )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_1N5818 D  ( IS=263u RS=73.1m BV=30.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.90 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc Schottky barrier rectifier; bundle-only in hand (same index-page citation as 1N5819).
		partIds: ["1N5819"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/uncategorized/Bordodynovs " +
			"Electronics Lib/cmp/standard.dio line 146, card '.MODEL 1N5819_ D': 'IS=1.65E-05' = " +
			"1.65e-05, Bordodynov's Electronics lib copy of the LTspice standard library): this " +
			"record's 3.9e-07 is 42x below it; not corroborated, kept as cited because the two are " +
			"different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 390e-9,
				basis: "manufacturer-model",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_1N5819 D  ( IS=390n RS=0.115 BV=40.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.70 TT=4.32u )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_1N5819 D  ( IS=390n RS=0.115 BV=40.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.70 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.7,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 146, card '.MODEL 1N5819_ D': 'N=1.41' = 1.41 " +
					"against this record's 1.7 (independent published fit, registry/card ratio 1.21); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L146",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_1N5819 D  ( IS=390n RS=0.115 BV=40.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.70 TT=4.32u )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_1N5819 D  ( IS=390n RS=0.115 BV=40.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.70 TT=4.32u )",
			},
			seriesResistance: {
				value: 0.115,
				basis: "manufacturer-model",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_1N5819 D  ( IS=390n RS=0.115 BV=40.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.70 TT=4.32u )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_1N5819 D  ( IS=390n RS=0.115 BV=40.0 IBV=1.00m\n+ CJO=203p  M=0.333 N=1.70 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc Schottky; bundle-only in hand (same index-page citation as 1N5819).
		// N 0.775 is the printed fit value (see module note).
		partIds: ["B340A"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 9.9e-9,
				basis: "manufacturer-model",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_B340A D  ( IS=9.90n RS=14.0m BV=40.0 IBV=500u\n+ CJO=464p  M=0.333 N=0.775 TT=7.20n )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_B340A D  ( IS=9.90n RS=14.0m BV=40.0 IBV=500u\n+ CJO=464p  M=0.333 N=0.775 TT=7.20n )",
			},
			emissionCoefficient: {
				value: 0.775,
				basis: "manufacturer-model",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_B340A D  ( IS=9.90n RS=14.0m BV=40.0 IBV=500u\n+ CJO=464p  M=0.333 N=0.775 TT=7.20n )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_B340A D  ( IS=9.90n RS=14.0m BV=40.0 IBV=500u\n+ CJO=464p  M=0.333 N=0.775 TT=7.20n )",
			},
			seriesResistance: {
				value: 14e-3,
				basis: "manufacturer-model",
				source:
					`Manufacturer SPICE index ${DIODES_SPICE_INDEX}. ` +
					`${DIODES_BUNDLE_CAUTION} Card lines:\n` +
					".MODEL DI_B340A D  ( IS=9.90n RS=14.0m BV=40.0 IBV=500u\n+ CJO=464p  M=0.333 N=0.775 TT=7.20n )",
				modelFileUrl: DIODES_SPICE_INDEX,
				modelLine:
					".MODEL DI_B340A D  ( IS=9.90n RS=14.0m BV=40.0 IBV=500u\n+ CJO=464p  M=0.333 N=0.775 TT=7.20n )",
			},
		},
	},
	{
		// Diodes Inc rectifier diode; the exact-part single file is cited (the G file
		// covers only a part id that says G and is not registered here).
		partIds: ["1N4001"],
		class: "diode",
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/Diode/DIODE2.lib line 107, " +
			"card '.model 1N4001 D': 'Is=14.11n' = 1.411e-08, ltwiki Standard.* mirror): this " +
			"record's 7.69e-11 is 183x below it; not corroborated, kept as cited because the two are " +
			"different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 76.9e-12,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/80/1N4001.spice.txt " +
					"(Diodes Inc 1N4001.spice.txt, MANIFEST sha256 " +
					"577be751162947cd5e3c6e6c9bf91f7f0815cbcda92330a29df18da268ad2118). Card lines:\n" +
					".MODEL DI_1N4001 D  ( IS=76.9p RS=42.0m BV=50.0 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/80/1N4001.spice.txt",
				modelLine:
					".MODEL DI_1N4001 D  ( IS=76.9p RS=42.0m BV=50.0 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.45,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 107, card '.model 1N4001 D': 'N=1.984' = " +
					"1.984 against this record's 1.45 (independent published fit, registry/card ratio 0.73); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L107",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/80/1N4001.spice.txt " +
					"(Diodes Inc 1N4001.spice.txt, MANIFEST sha256 " +
					"577be751162947cd5e3c6e6c9bf91f7f0815cbcda92330a29df18da268ad2118). Card lines:\n" +
					".MODEL DI_1N4001 D  ( IS=76.9p RS=42.0m BV=50.0 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/80/1N4001.spice.txt",
				modelLine:
					".MODEL DI_1N4001 D  ( IS=76.9p RS=42.0m BV=50.0 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
			seriesResistance: {
				value: 42e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 107, card '.model 1N4001 D': 'Rs=33.89m' " +
					"= 0.03389 against this record's 0.042 (independent published fit, registry/card ratio " +
					"1.24); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L107",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/80/1N4001.spice.txt " +
					"(Diodes Inc 1N4001.spice.txt, MANIFEST sha256 " +
					"577be751162947cd5e3c6e6c9bf91f7f0815cbcda92330a29df18da268ad2118). Card lines:\n" +
					".MODEL DI_1N4001 D  ( IS=76.9p RS=42.0m BV=50.0 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/80/1N4001.spice.txt",
				modelLine:
					".MODEL DI_1N4001 D  ( IS=76.9p RS=42.0m BV=50.0 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc rectifier diode; fetched whole in this run (one request, no scanning).
		partIds: ["1N4002"],
		class: "diode",
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/Diode/DIODE2.lib line 108, " +
			"card '.model 1N4002 D': 'Is=14.11n' = 1.411e-08, ltwiki Standard.* mirror): this " +
			"record's 7.69e-11 is 183x below it; not corroborated, kept as cited because the two are " +
			"different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 76.9e-12,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/407/1N4002.spice.txt " +
					"(fetched 2026-10-19 in this run, sha256 " +
					"a487113aa51562c46cd0b3f2b824b8ee8be4bd505d111230bc9a154e13f7a2f1). Card lines:\n" +
					".MODEL DI_1N4002 D  ( IS=76.9p RS=42.0m BV=100 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/407/1N4002.spice.txt",
				modelLine:
					".MODEL DI_1N4002 D  ( IS=76.9p RS=42.0m BV=100 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.45,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 108, card '.model 1N4002 D': 'N=1.984' = " +
					"1.984 against this record's 1.45 (independent published fit, registry/card ratio 0.73); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L108",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/407/1N4002.spice.txt " +
					"(fetched 2026-10-19 in this run, sha256 " +
					"a487113aa51562c46cd0b3f2b824b8ee8be4bd505d111230bc9a154e13f7a2f1). Card lines:\n" +
					".MODEL DI_1N4002 D  ( IS=76.9p RS=42.0m BV=100 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/407/1N4002.spice.txt",
				modelLine:
					".MODEL DI_1N4002 D  ( IS=76.9p RS=42.0m BV=100 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
			seriesResistance: {
				value: 42e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 108, card '.model 1N4002 D': " +
					"'Rs=33.89E-3' = 0.03389 against this record's 0.042 (independent published fit, " +
					"registry/card ratio 1.24); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L108",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/407/1N4002.spice.txt " +
					"(fetched 2026-10-19 in this run, sha256 " +
					"a487113aa51562c46cd0b3f2b824b8ee8be4bd505d111230bc9a154e13f7a2f1). Card lines:\n" +
					".MODEL DI_1N4002 D  ( IS=76.9p RS=42.0m BV=100 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/407/1N4002.spice.txt",
				modelLine:
					".MODEL DI_1N4002 D  ( IS=76.9p RS=42.0m BV=100 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc rectifier diode; fetched whole in this run (one request, no scanning).
		partIds: ["1N4004"],
		class: "diode",
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/uncategorized/Bordodynovs " +
			"Electronics Lib/cmp/standard.dio line 1375, card '.MODEL 1N4004 D': 'IS=5.86E-06' = " +
			"5.86e-06, Bordodynov's Electronics lib copy of the LTspice standard library): this " +
			"record's 7.69e-11 is 76203x below it; not corroborated, kept as cited because the two " +
			"are different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 76.9e-12,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/339/1N4004.spice.txt " +
					"(fetched 2026-10-19 in this run, sha256 " +
					"abd809fc674fcc61430437c3476e97f4b54349d1780a5b281186c1e355eb232a). Card lines:\n" +
					".MODEL DI_1N4004 D  ( IS=76.9p RS=42.0m BV=400 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/339/1N4004.spice.txt",
				modelLine:
					".MODEL DI_1N4004 D  ( IS=76.9p RS=42.0m BV=400 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.45,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 1375, card '.MODEL 1N4004 D': 'N=1.70' = 1.7 " +
					"against this record's 1.45 (independent published fit, registry/card ratio 0.85); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L1375",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/339/1N4004.spice.txt " +
					"(fetched 2026-10-19 in this run, sha256 " +
					"abd809fc674fcc61430437c3476e97f4b54349d1780a5b281186c1e355eb232a). Card lines:\n" +
					".MODEL DI_1N4004 D  ( IS=76.9p RS=42.0m BV=400 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/339/1N4004.spice.txt",
				modelLine:
					".MODEL DI_1N4004 D  ( IS=76.9p RS=42.0m BV=400 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
			seriesResistance: {
				value: 42e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 1375, card '.MODEL 1N4004 D': 'RS=4.22E-02' = " +
					"0.0422 against this record's 0.042 (independent published fit, registry/card ratio " +
					"1.00); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L1375",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/339/1N4004.spice.txt " +
					"(fetched 2026-10-19 in this run, sha256 " +
					"abd809fc674fcc61430437c3476e97f4b54349d1780a5b281186c1e355eb232a). Card lines:\n" +
					".MODEL DI_1N4004 D  ( IS=76.9p RS=42.0m BV=400 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/339/1N4004.spice.txt",
				modelLine:
					".MODEL DI_1N4004 D  ( IS=76.9p RS=42.0m BV=400 IBV=5.00u\n+ CJO=39.8p  M=0.333 N=1.45 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc rectifier diode; fetched whole in this run (one request, no scanning).
		// Corpus: Fulltone Robin Trower OD.
		partIds: ["1N4005"],
		class: "diode",
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/uncategorized/Bordodynovs " +
			"Electronics Lib/cmp/standard.dio line 126, card '.MODEL D1N4005 D': 'IS=5.86E-06' = " +
			"5.86e-06, Bordodynov's Electronics lib copy of the LTspice standard library): this " +
			"record's 7.69e-11 is 76203x below it; not corroborated, kept as cited because the two " +
			"are different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 76.9e-12,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/408/1N4005.spice.txt " +
					"(Diodes Inc 1N4005.spice.txt, fetched 2026-10-28 in this run, sha256 " +
					"4ec4209b0e04e12191a30538a71c43f128207749cc9d631bb15661b910fcec59). Card lines:\n" +
					".MODEL DI_1N4005 D  ( IS=76.9e-12 RS=42e-3 BV=600 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/408/1N4005.spice.txt",
				modelLine:
					".MODEL DI_1N4005 D  ( IS=76.9e-12 RS=42e-3 BV=600 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.45,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 126, card '.MODEL D1N4005 D': 'N=1.70' = 1.7 " +
					"against this record's 1.45 (independent published fit, registry/card ratio 0.85); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L126",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/408/1N4005.spice.txt " +
					"(Diodes Inc 1N4005.spice.txt, fetched 2026-10-28 in this run, sha256 " +
					"4ec4209b0e04e12191a30538a71c43f128207749cc9d631bb15661b910fcec59). Card lines:\n" +
					".MODEL DI_1N4005 D  ( IS=76.9e-12 RS=42e-3 BV=600 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/408/1N4005.spice.txt",
				modelLine:
					".MODEL DI_1N4005 D  ( IS=76.9e-12 RS=42e-3 BV=600 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
			seriesResistance: {
				value: 42e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 126, card '.MODEL D1N4005 D': 'RS=4.22E-02' = " +
					"0.0422 against this record's 0.042 (independent published fit, registry/card ratio " +
					"1.00); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L126",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/408/1N4005.spice.txt " +
					"(Diodes Inc 1N4005.spice.txt, fetched 2026-10-28 in this run, sha256 " +
					"4ec4209b0e04e12191a30538a71c43f128207749cc9d631bb15661b910fcec59). Card lines:\n" +
					".MODEL DI_1N4005 D  ( IS=76.9e-12 RS=42e-3 BV=600 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/408/1N4005.spice.txt",
				modelLine:
					".MODEL DI_1N4005 D  ( IS=76.9e-12 RS=42e-3 BV=600 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc rectifier diode; fetched whole in this run (one request, no scanning).
		// Corpus: EQD Chelsea.
		partIds: ["1N4006"],
		class: "diode",
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/uncategorized/Bordodynovs " +
			"Electronics Lib/cmp/standard.dio line 127, card '.MODEL D1N4006 D': 'IS=5.86E-06' = " +
			"5.86e-06, Bordodynov's Electronics lib copy of the LTspice standard library): this " +
			"record's 7.69e-11 is 76203x below it; not corroborated, kept as cited because the two " +
			"are different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 76.9e-12,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/342/1N4006.spice.txt " +
					"(Diodes Inc 1N4006.spice.txt, fetched 2026-10-28 in this run, sha256 " +
					"62ce9d97c1e7c39ea0e3e6af3987f8e1f4463cdb2826e656630f9fbf5d08c8ed). Card lines:\n" +
					".MODEL DI_1N4006 D  ( IS=76.9e-12 RS=42e-3 BV=800 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/342/1N4006.spice.txt",
				modelLine:
					".MODEL DI_1N4006 D  ( IS=76.9e-12 RS=42e-3 BV=800 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.45,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 127, card '.MODEL D1N4006 D': 'N=1.70' = 1.7 " +
					"against this record's 1.45 (independent published fit, registry/card ratio 0.85); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L127",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/342/1N4006.spice.txt " +
					"(Diodes Inc 1N4006.spice.txt, fetched 2026-10-28 in this run, sha256 " +
					"62ce9d97c1e7c39ea0e3e6af3987f8e1f4463cdb2826e656630f9fbf5d08c8ed). Card lines:\n" +
					".MODEL DI_1N4006 D  ( IS=76.9e-12 RS=42e-3 BV=800 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/342/1N4006.spice.txt",
				modelLine:
					".MODEL DI_1N4006 D  ( IS=76.9e-12 RS=42e-3 BV=800 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
			seriesResistance: {
				value: 42e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 127, card '.MODEL D1N4006 D': 'RS=4.22E-02' = " +
					"0.0422 against this record's 0.042 (independent published fit, registry/card ratio " +
					"1.00); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L127",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/342/1N4006.spice.txt " +
					"(Diodes Inc 1N4006.spice.txt, fetched 2026-10-28 in this run, sha256 " +
					"62ce9d97c1e7c39ea0e3e6af3987f8e1f4463cdb2826e656630f9fbf5d08c8ed). Card lines:\n" +
					".MODEL DI_1N4006 D  ( IS=76.9e-12 RS=42e-3 BV=800 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/342/1N4006.spice.txt",
				modelLine:
					".MODEL DI_1N4006 D  ( IS=76.9e-12 RS=42e-3 BV=800 IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
		},
	},
	{
		// Diodes Inc rectifier diode; the exact-part single file is cited.
		partIds: ["1N4007"],
		class: "diode",
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/Diode/DIODE2.lib line 109, " +
			"card '.model 1N4007 D': 'IS=7.02767n' = 7.028e-09, ltwiki Standard.* mirror): this " +
			"record's 7.69e-11 is 91x below it; not corroborated, kept as cited because the two are " +
			"different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 76.9e-12,
				basis: "manufacturer-model",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/396/1N4007.spice.txt " +
					"(Diodes Inc 1N4007.spice.txt, MANIFEST sha256 " +
					"f69508c4e201d3d7cb11a4bb10719c116e064792da627510adb5020a1254d9). Card lines:\n" +
					".MODEL DI_1N4007 D  ( IS=76.9p RS=42.0m BV=1.00k IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/396/1N4007.spice.txt",
				modelLine:
					".MODEL DI_1N4007 D  ( IS=76.9p RS=42.0m BV=1.00k IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
			emissionCoefficient: {
				value: 1.45,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 109, card '.model 1N4007 D': 'N=1.80803' " +
					"= 1.808 against this record's 1.45 (independent published fit, registry/card ratio " +
					"0.80); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L109",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/396/1N4007.spice.txt " +
					"(Diodes Inc 1N4007.spice.txt, MANIFEST sha256 " +
					"f69508c4e201d3d7cb11a4bb10719c116e064792da627510adb5020a1254d9). Card lines:\n" +
					".MODEL DI_1N4007 D  ( IS=76.9p RS=42.0m BV=1.00k IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/396/1N4007.spice.txt",
				modelLine:
					".MODEL DI_1N4007 D  ( IS=76.9p RS=42.0m BV=1.00k IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
			seriesResistance: {
				value: 42e-3,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 109, card '.model 1N4007 D': " +
					"'RS=0.0341512' = 0.03415 against this record's 0.042 (independent published fit, " +
					"registry/card ratio 1.23); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L109",
				source:
					"Manufacturer model file https://www.diodes.com/spice/download/396/1N4007.spice.txt " +
					"(Diodes Inc 1N4007.spice.txt, MANIFEST sha256 " +
					"f69508c4e201d3d7cb11a4bb10719c116e064792da627510adb5020a1254d9). Card lines:\n" +
					".MODEL DI_1N4007 D  ( IS=76.9p RS=42.0m BV=1.00k IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
				modelFileUrl: "https://www.diodes.com/spice/download/396/1N4007.spice.txt",
				modelLine:
					".MODEL DI_1N4007 D  ( IS=76.9p RS=42.0m BV=1.00k IBV=5.00u\n+ CJO=26.5p  M=0.333 N=1.45 TT=4.32u )",
			},
		},
	},
	{
		// Central Semiconductor 1N914: LICENSE LIMIT -- the file header forbids
		// re-selling/redistributing the model and modifying it, so the full card is NOT
		// copied into this repo and only the two fragments carrying the mapped values are
		// quoted as the model line. RS is therefore NOT mapped here (the stamp keeps the
		// class 1.0 ohm against the card's RS .33636); IS and N are.
		partIds: ["1N914"],
		class: "diode",
		note:
			"License limit: Central Semiconductor header forbids re-selling, re-distributing " +
			"or modifying the model, so only the IS/N fragments are quoted and the full card is " +
			"not vendored. RS .33636 is disclosed but not mapped (stamp keeps class 1.0 ohm). " +
			"Owner stance to confirm.",
		params: {
			saturationCurrent: {
				value: 6.2229e-9,
				basis: "manufacturer-model",
				source:
					"Central Semiconductor, LLC model, item 1N914, Rev A, date 12/07/11 " +
					"(header '*SRC=1N914;1N914;Diodes;Si;100V 150mA 4.0ns  Central Semi'). " +
					"Per-file page not recorded by the owner; owner file " +
					"/home/joseph/projects/VesselDSP/tmp/1N914.LIB sha256 " +
					"3b9a0db01f2d6ce870a43e07493aa9f4ffd2cb93a858223b5dcbc0d827087413 " +
					"(35 lines, CRLF). Central Semiconductor, LLC is the author (see header). " +
					"Manufacturer site https://www.centralsemi.com/ for host validity. " +
					"Quoted fragments (license limit, full card not copied): IS=6.2229E-9 N=1.9224",
				modelFileUrl: "https://www.centralsemi.com/",
				modelLine: "IS=6.2229E-9 N=1.9224",
			},
			emissionCoefficient: {
				value: 1.9224,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 98, card '.model 1N914 D': 'N=1.752' = " +
					"1.752 against this record's 1.922 (independent published fit, registry/card ratio 1.10); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L98",
				source:
					"Central Semiconductor, LLC model, item 1N914, Rev A, date 12/07/11 " +
					"(header '*SRC=1N914;1N914;Diodes;Si;100V 150mA 4.0ns  Central Semi'). " +
					"Per-file page not recorded by the owner; owner file " +
					"/home/joseph/projects/VesselDSP/tmp/1N914.LIB sha256 " +
					"3b9a0db01f2d6ce870a43e07493aa9f4ffd2cb93a858223b5dcbc0d827087413 " +
					"(35 lines, CRLF). Central Semiconductor, LLC is the author (see header). " +
					"Manufacturer site https://www.centralsemi.com/ for host validity. " +
					"Quoted fragments (license limit, full card not copied): IS=6.2229E-9 N=1.9224",
				modelFileUrl: "https://www.centralsemi.com/",
				modelLine: "IS=6.2229E-9 N=1.9224",
			},
		},
	},
	{
		// Owner bench 2026-10-20 (measured basis, first `measured` diode record): two
		// 1N4148 of unrecorded maker, UNI-T UT107 DC volts, 10 mV effective count.
		// Two anchor currents only (means of two diodes): 1.9705 mA at 0.645 V and
		// 15.611 mA at 0.775 V. The IS+n pair holds only between those two currents;
		// the 15.6 mA anchor sits above the bench page's 4 to 15 mA window. Two
		// currents cannot separate n from series resistance: n 2.17 is above the
		// published 1N4148-family models (1.75 to 2.07), and an n = 1.752 alternative
		// (IS 1.446e-9, Rs 2.66 ohm) reproduces both anchors and reads -29/-18/-6/+4
		// mV from this pair at 0.1/0.3/1/10 mA (pair minus alternative). No
		// seriesResistance is stated: the fit assumed the engine's 1.0 ohm diode
		// default, so the stamp must run at 1.0 ohm. thermalVoltage stays omitted
		// (0.025852 default, which is what the fit used).
		partIds: ["1N4148"],
		class: "diode",
		note:
			"Owner bench 2026-10-20 (measured by Joseph Cheng, the project owner), two " +
			"samples, maker unrecorded, two currents: the " +
			"IS+n pair (2.124272112914455e-8, 2.17468223817758) holds only between 1.97 " +
			"and 15.6 mA, and the 15.6 mA anchor sits above the page's 4 to 15 mA window. " +
			"Two currents cannot separate n from series resistance (n 2.17 is above the " +
			"published 1N4148-family 1.75 to 2.07; the n = 1.752 alternative above " +
			"reproduces both anchors). The superseded community card (LTspice " +
			"Standard.dio IS 2.52 nA, N 1.752, RS 0.568) reads 0.4796/0.5295/0.5844/0.6938 V " +
			"at 0.1/0.3/1/10 mA against this pair's 0.4755/0.5375/0.6059/0.7443 V; the " +
			"bench read +29 mV at 1.97 mA and +58 mV at 15.6 mA above it. Cross-check " +
			"deltas (reference minus this record, stamped values with RS, at 1 mA / 10 mA): " +
			"vs Central 1N914 (IS 6.2229n, N 1.9224, class RS 1.0) -9.2 / -24.2 mV; vs " +
			"Diodes Inc 1N4148W (IS 10.4n, N 2.07, RS 51.5m, bundle reference, " +
			"unregistered) +8.2 / -6.6 mV; vs Diodes Inc MMBD914 (IS 126n, N 2.60, RS " +
			"0.14, bundle reference, unregistered, SOT-23 die) -2.2 / +15.4 mV " +
			"(coordinator ruling 2026-10-19 stands: MMBD914 is a different die).",
		params: {
			saturationCurrent: {
				value: 2.124272112914455e-8,
				basis: "measured",
				source:
					"Owner bench 2026-10-20 (measured by Joseph Cheng, the project owner), two " +
					"1N4148 of unrecorded maker, UNI-T UT107 " +
					"(DC volts, effective count 10 mV: every voltage was entered to 0.01 V, " +
					"range not recorded). USB 5 V breadboard shield measured 4.99 V; 2.2 kohm " +
					"and 270 ohm resistors as typed, exactly nominal, probably not metered " +
					"(kit tolerance 1 %); room 20 C. Anchors 1.9705 mA at 0.645 V and 15.611 mA " +
					"at 0.775 V (means of two diodes); 2 samples; evidence " +
					"packet-study/led-default/measurements/2026-10-20-led-default.json sha256 " +
					"72abc43aa3d562351212dd6045e4bbf1914cf4e660dfe0e4288644c7f1f7b37a, schema " +
					"vesseldsp.junction-default-measurement.v1 perDevice isEngine/nEngine pooled " +
					"over every sample at the engine VT 0.025852 V.",
				measurementInstrument:
					"UNI-T UT107 (DC volts, effective count 10 mV: every voltage was entered " +
					"to 0.01 V, range not recorded)",
				measurementConditions:
					"USB 5 V breadboard shield measured 4.99 V; 2.2 kohm and 270 ohm resistors " +
					"as typed, exactly nominal, probably not metered (kit tolerance 1 %); room " +
					"20 C; two 1N4148 of unrecorded maker; anchors 1.9705 mA at 0.645 V and " +
					"15.611 mA at 0.775 V (means of two diodes)",
				measurementSampleCount: 2,
				measurementDate: "2026-10-20",
				measurementEvidencePath:
					"packet-study/led-default/measurements/2026-10-20-led-default.json",
				measurementEvidenceSha256:
					"72abc43aa3d562351212dd6045e4bbf1914cf4e660dfe0e4288644c7f1f7b37a",
			},
			emissionCoefficient: {
				value: 2.17468223817758,
				basis: "measured",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 99, card '.model 1N4148 D': 'N=1.752' = " +
					"1.752 against this record's 2.175 (independent published fit, registry/card ratio 1.24); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L99",
				source:
					"Owner bench 2026-10-20 (measured by Joseph Cheng, the project owner), same " +
					"sitting and fit as the saturationCurrent " +
					"record (one two-point fit at the engine's 1.0 ohm diode default and VT " +
					"0.025852 V; IS depends exponentially on n, so both digits ship as fitted). " +
					"Evidence packet-study/led-default/measurements/2026-10-20-led-default.json " +
					"sha256 72abc43aa3d562351212dd6045e4bbf1914cf4e660dfe0e4288644c7f1f7b37a.",
				measurementInstrument:
					"UNI-T UT107 (DC volts, effective count 10 mV: every voltage was entered " +
					"to 0.01 V, range not recorded)",
				measurementConditions:
					"USB 5 V breadboard shield measured 4.99 V; 2.2 kohm and 270 ohm resistors " +
					"as typed, exactly nominal, probably not metered (kit tolerance 1 %); room " +
					"20 C; two 1N4148 of unrecorded maker; anchors 1.9705 mA at 0.645 V and " +
					"15.611 mA at 0.775 V (means of two diodes)",
				measurementSampleCount: 2,
				measurementDate: "2026-10-20",
				measurementEvidencePath:
					"packet-study/led-default/measurements/2026-10-20-led-default.json",
				measurementEvidenceSha256:
					"72abc43aa3d562351212dd6045e4bbf1914cf4e660dfe0e4288644c7f1f7b37a",
			},
		},
	},
	{
		// Wave 4 community. Germanium point-contact card from Bordodynov's published LTspice
		// collection (the author's own lib.zip, verified in this run). Provisional single
		// sample. Vf implied (with the mapped RS 6.5): 0.253 V at 1 mA, 0.406 V at 10 mA.
		// The same file carries an alternate 1N34A_ card (IS 0.2u, N 1.3, RS 7: 0.293 V at
		// 1 mA, 0.434 V at 10 mA, deltas +40/+27 mV, inside the gate); the exact-id card is
		// registered. No datasheet prints two typical (If,Vf) points (Central Germanium
		// Diodes PDF: VF MAX 1.0 V at 5 mA, single point).
		partIds: ["1N34A"],
		class: "diode",
		material: "germanium", // the cited record identifies a germanium junction (factory sheet / Ge card / measured Ge).
		params: {
			saturationCurrent: {
				value: 2.6e-6,
				basis: "community",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 97, card '.MODEL 1N34A D': 'IS=2.6u' = " +
					"2.6e-06 against this record's 2.6e-06 (identical figure -- a mirror of the cited card or " +
					"the same printed number, so a transcription check, not an independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L97",
				source:
					"Bordodynov's Electronics public LTspice collection, lib.zip " +
					"http://bordodynov.ltwiki.org/lib.zip (sha256 " +
					"dfaae06ebeaf2a37b0a493f60067728f0f1bb80ac0f8b1f5f7a27d4250a6ea9b, " +
					"lib/cmp/standard.dio line 137, read 2026-10-19; site greeting: 'Hello this is " +
					"Bordodynov's Electronics web page. I made my collection of models and examples " +
					"for LTspice publicly available.'). Verbatim card:\n" +
					".MODEL 1N34A D(IS=2.6u RS=6.5 N=1.6 CJO=0.8p EG=0.67 BV=75 IBV=1m Type=GePunctualContact)",
				sourceKind: "published-spice-model",
				url: "http://bordodynov.ltwiki.org/lib.zip",
				quote:
					".MODEL 1N34A D(IS=2.6u RS=6.5 N=1.6 CJO=0.8p EG=0.67 BV=75 IBV=1m Type=GePunctualContact)",
				author: "Bordodynov (Bordodynov's Electronics)",
				retrievedDate: "2026-10-19",
				whyNoBetterSource:
					"Manufacturer sheets checked and insufficient (Central Semiconductor Germanium " +
					"Diodes PDF via DigiKey: VF MAX 1.0 V at 5 mA, single MAX point; generic " +
					"TME-hosted sheet the same). The TI E2E forum thread quoting Germanium.LIB and " +
					"the LTspice group 01.08.2017 post attribute the file to Bordodynov; the LTwiki " +
					"Standard.dio HTML rendering carries the same card text (BV/IBV variant). " +
					"Point-contact fit, BV=75 (not the TME sheet's 65 V).",
			},
			emissionCoefficient: {
				value: 1.6,
				basis: "community",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 97, card '.MODEL 1N34A D': 'N=1.6' = 1.6 " +
					"against this record's 1.6 (identical figure -- a mirror of the cited card or the same " +
					"printed number, so a transcription check, not an independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L97",
				source:
					"Bordodynov's Electronics lib.zip http://bordodynov.ltwiki.org/lib.zip " +
					"(lib/cmp/standard.dio line 137, read 2026-10-19). Verbatim card:\n" +
					".MODEL 1N34A D(IS=2.6u RS=6.5 N=1.6 CJO=0.8p EG=0.67 BV=75 IBV=1m Type=GePunctualContact)",
				sourceKind: "published-spice-model",
				url: "http://bordodynov.ltwiki.org/lib.zip",
				quote:
					".MODEL 1N34A D(IS=2.6u RS=6.5 N=1.6 CJO=0.8p EG=0.67 BV=75 IBV=1m Type=GePunctualContact)",
				author: "Bordodynov (Bordodynov's Electronics)",
				retrievedDate: "2026-10-19",
				whyNoBetterSource:
					"Same search as the IS record: the card's N is read directly, no datasheet pair.",
			},
			seriesResistance: {
				value: 6.5,
				basis: "community",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): ltwiki " +
					"Standard.* mirror, Models/Diode/DIODE2.lib line 97, card '.MODEL 1N34A D': 'RS=6.5' = " +
					"6.5 against this record's 6.5 (identical figure -- a mirror of the cited card or the " +
					"same printed number, so a transcription check, not an independent witness); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Diode/DIODE2.lib#L97",
				source:
					"Bordodynov's Electronics lib.zip http://bordodynov.ltwiki.org/lib.zip " +
					"(lib/cmp/standard.dio line 137, read 2026-10-19). Verbatim card:\n" +
					".MODEL 1N34A D(IS=2.6u RS=6.5 N=1.6 CJO=0.8p EG=0.67 BV=75 IBV=1m Type=GePunctualContact)",
				sourceKind: "published-spice-model",
				url: "http://bordodynov.ltwiki.org/lib.zip",
				quote:
					".MODEL 1N34A D(IS=2.6u RS=6.5 N=1.6 CJO=0.8p EG=0.67 BV=75 IBV=1m Type=GePunctualContact)",
				author: "Bordodynov (Bordodynov's Electronics)",
				retrievedDate: "2026-10-19",
				whyNoBetterSource:
					"Same search as the IS record: the card's ohmic RS is the engine's series " +
					"resistance quantity.",
			},
		},
	},
	{
		// Wave 4 datasheet (form 4), found during the community search: the DEC factory
		// sheet prints two typical (If,Vf) points for 1N60. The Bordodynov community card
		// for 1N60 (RS=50.0559, EG=1.11 on a type=germanium card) is NOT registered: its
		// 50-ohm RS reads 0.96 V at 10 mA and its bandgap is silicon, so the card is
		// corrupt as a low-current model; the datasheet derivation below replaces it.
		partIds: ["1N60"],
		class: "diode",
		material: "germanium", // the cited record identifies a germanium junction (factory sheet / Ge card / measured Ge).
		note:
			"saturationCurrent disagrees with KiCad-Spice-Library (Models/uncategorized/Bordodynovs " +
			"Electronics Lib/cmp/standard.dio line 65, card '.MODEL 1N60 D': 'IS=1.37773u' = " +
			"1.378e-06, Bordodynov's Electronics lib copy of the LTspice standard library): this " +
			"record's 3.695e-05 is 27x above it; not corroborated, kept as cited because the two are " +
			"different fits with their own emission coefficients, flagged for a bench check.",
		params: {
			saturationCurrent: {
				value: 3.6952e-5,
				basis: "derived",
				source:
					"DEC 1N60, 1N60P GERMANIUM DIODES factory sheet (manufacturer DEC, via " +
					"radiolocman third-party host, p1, read visually) ELECTRICAL CHARACTERISTICS, " +
					"'VF Forward Voltage: IF = 1 mA: 1N60 TYP 0.32 MAX 0.5 V; IF = 30 mA: 1N60 TYP " +
					"0.65 MAX 1.0 V' (the 1N60P columns read 0.24/0.5 at 1 mA and 0.65/1.0 at 200 mA)",
				derivation:
					"Two printed typical (If,Vf) points (form 4): (1 mA, 0.32 V) and (30 mA, 0.65 V). " +
					"n = (0.65 - 0.32) / (Vt * ln(30)) = 0.33 / (0.025852 * 3.4012) = 3.7531; " +
					"IS = 1e-3 / exp(0.32 / (3.7531 * 0.025852)) = 3.6952e-5 A. No RS row is " +
					"printed, so the stamp keeps the class 1.0 ohm (Vf implied: 0.321 V at 1 mA, " +
					"0.553 V at 10 mA).",
			},
			emissionCoefficient: {
				value: 3.7531,
				basis: "derived",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 65, card '.MODEL 1N60 D': 'N=2' = 2 against this " +
					"record's 3.753 (independent published fit, registry/card ratio 1.88); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L65",
				source:
					"DEC 1N60, 1N60P GERMANIUM DIODES factory sheet (via radiolocman, p1): same two " +
					"typical points, 1N60 (0.32 V at 1 mA; 0.65 V at 30 mA)",
				derivation:
					"n = (0.65 - 0.32) / (Vt * ln(30/1)) = 3.7531 (form 4; a fit value, disclosed -- " +
					"the BAT43 N 4.995 precedent).",
			},
		},
	},
	{
		// Wave 4 datasheet (form 4): the DEC sheet's 1N60P columns (0.24 V at 1 mA, 0.65 V
		// at 200 mA, both TYP). No community card for 1N60P was found, so no provisional
		// record competes.
		partIds: ["1N60P"],
		class: "diode",
		material: "germanium", // the cited record identifies a germanium junction (factory sheet / Ge card / measured Ge).
		params: {
			saturationCurrent: {
				value: 4.4984e-5,
				basis: "derived",
				source:
					"DEC 1N60, 1N60P GERMANIUM DIODES factory sheet (manufacturer DEC, via " +
					"radiolocman third-party host, p1, read visually) ELECTRICAL CHARACTERISTICS, " +
					"'VF Forward Voltage: IF = 1 mA: 1N60P TYP 0.24 MAX 0.5 V; IF = 200 mA: 1N60P " +
					"TYP 0.65 MAX 1.0 V'",
				derivation:
					"Two printed typical (If,Vf) points (form 4): (1 mA, 0.24 V) and (200 mA, 0.65 V). " +
					"n = (0.65 - 0.24) / (Vt * ln(200)) = 0.41 / (0.025852 * 5.2983) = 2.9933; " +
					"IS = 1e-3 / exp(0.24 / (2.9933 * 0.025852)) = 4.4984e-5 A. No RS row is " +
					"printed (stamp keeps class 1.0 ohm; Vf implied: 0.241 V at 1 mA, 0.428 V at 10 mA).",
			},
			emissionCoefficient: {
				value: 2.9933,
				basis: "derived",
				source:
					"DEC 1N60, 1N60P GERMANIUM DIODES factory sheet (via radiolocman, p1): same two " +
					"typical points, 1N60P (0.24 V at 1 mA; 0.65 V at 200 mA)",
				derivation:
					"n = (0.65 - 0.24) / (Vt * ln(200/1)) = 2.9933 (form 4; a fit value, disclosed).",
			},
		},
	},
	{
		// Nexperia BAT85 (ex-Philips), SOD68/DO-34, now discontinued. Vf implied by IS/N/RS:
		// 0.227 V at 1 mA, 0.308 V at 10 mA (the card's own header prints VF max 400 mV at 10 mA).
		partIds: ["BAT85"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 2.076e-7,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 880, card '.MODEL BAT85 D': 'IS=2.117E-07' = " +
					"2.117e-07 against this record's 2.076e-07 (independent published fit, registry/card " +
					"ratio 0.98); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L880",
				source:
					`Nexperia BAT85 product page ${NEXPERIA_BAT85_PAGE}, model file ${NEXPERIA_BAT85_FILE}. ` +
					`${NEXPERIA_BAT85_CAUTION} Card:\n${NEXPERIA_BAT85_LINE}`,
				modelFileUrl: NEXPERIA_BAT85_FILE,
				modelLine: NEXPERIA_BAT85_LINE,
			},
			emissionCoefficient: {
				value: 1.023,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 880, card '.MODEL BAT85 D': 'N=1.016' = 1.016 " +
					"against this record's 1.023 (independent published fit, registry/card ratio 1.01); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L880",
				source:
					`Nexperia BAT85 product page ${NEXPERIA_BAT85_PAGE}, model file ${NEXPERIA_BAT85_FILE}. ` +
					`${NEXPERIA_BAT85_CAUTION} Card:\n${NEXPERIA_BAT85_LINE}`,
				modelFileUrl: NEXPERIA_BAT85_FILE,
				modelLine: NEXPERIA_BAT85_LINE,
			},
			seriesResistance: {
				value: 2.326,
				basis: "manufacturer-model",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.dio line 880, card '.MODEL BAT85 D': 'RS=2.637' = 2.637 " +
					"against this record's 2.326 (independent published fit, registry/card ratio 0.88); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.dio#L880",
				source:
					`Nexperia BAT85 product page ${NEXPERIA_BAT85_PAGE}, model file ${NEXPERIA_BAT85_FILE}. ` +
					`${NEXPERIA_BAT85_CAUTION} Card:\n${NEXPERIA_BAT85_LINE}`,
				modelFileUrl: NEXPERIA_BAT85_FILE,
				modelLine: NEXPERIA_BAT85_LINE,
			},
		},
	},
	{
		// JED's BAT85S (Vishay, DO-35). PROVISIONAL: the Nexperia BAT85 card is used for it.
		// The two are not claimed equal. The card's implied values sit inside the Vishay BAT85S
		// printed maxima at all five printed forward points (0.164 V at 0.1 mA vs max 0.240;
		// 0.227 at 1 mA vs 0.320; 0.308 at 10 mA vs 0.400; 0.384 at 30 mA vs 0.500; 0.579 at
		// 100 mA vs 0.800), the card's reverse current at 25 V (IS plus 25 V / R1, 0.67 uA) sits
		// under the printed 2 uA, and its capacitance at 1 V (6.5 pF) under the printed 10 pF.
		// That shows the card is not contradicted, nothing more. Replace with a Vishay or
		// bench-measured record when one exists (a measured IS+n for this part would throw the
		// community records out, per the loader).
		partIds: ["BAT85S"],
		class: "diode",
		material: "schottky", // the cited manufacturer card prints EG=.69 (applied card for BAT85S).
		params: {
			saturationCurrent: {
				value: 2.076e-7,
				basis: "community",
				source:
					`Nexperia BAT85 SPICE model ${NEXPERIA_BAT85_FILE} (product page ${NEXPERIA_BAT85_PAGE}), ` +
					`applied to the Vishay BAT85S. ${NEXPERIA_BAT85_CAUTION} Verbatim line: + IS = 2.076E-7`,
				sourceKind: "published-spice-model",
				url: NEXPERIA_BAT85_FILE,
				quote: "+ IS = 2.076E-7",
				author: "Nexperia (model of its own BAT85, not of the Vishay BAT85S)",
				retrievedDate: "2026-10-20",
				whyNoBetterSource: BAT85S_WHY_NO_BETTER_SOURCE,
			},
			emissionCoefficient: {
				value: 1.023,
				basis: "community",
				source:
					`Nexperia BAT85 SPICE model ${NEXPERIA_BAT85_FILE} (product page ${NEXPERIA_BAT85_PAGE}), ` +
					`applied to the Vishay BAT85S. ${NEXPERIA_BAT85_CAUTION} Verbatim line: + N = 1.023`,
				sourceKind: "published-spice-model",
				url: NEXPERIA_BAT85_FILE,
				quote: "+ N = 1.023",
				author: "Nexperia (model of its own BAT85, not of the Vishay BAT85S)",
				retrievedDate: "2026-10-20",
				whyNoBetterSource: BAT85S_WHY_NO_BETTER_SOURCE,
			},
			seriesResistance: {
				value: 2.326,
				basis: "community",
				source:
					`Nexperia BAT85 SPICE model ${NEXPERIA_BAT85_FILE} (product page ${NEXPERIA_BAT85_PAGE}), ` +
					`applied to the Vishay BAT85S. ${NEXPERIA_BAT85_CAUTION} Verbatim line: + RS = 2.326`,
				sourceKind: "published-spice-model",
				url: NEXPERIA_BAT85_FILE,
				quote: "+ RS = 2.326",
				author: "Nexperia (model of its own BAT85, not of the Vishay BAT85S)",
				retrievedDate: "2026-10-20",
				whyNoBetterSource: BAT85S_WHY_NO_BETTER_SOURCE,
			},
		},
	},
	{
		// Owner bench 2026-10-28 (measured basis): 1S188FM germanium point-contact
		// diodes, two samples (D10 and D11 of Boss OC-2 JP 07556, Taiwan ~1999),
		// UNI-T UT107, four currents each from 30 uA to 0.92 mA with the in-circuit
		// 47k parallel path corrected. Pooled IS+n+Rs fit at the engine VT 0.025852 V
		// (arithmetic means of the per-sample refits: D10 5.89e-6/1.0813/44.6,
		// D11 4.96e-6/1.0759/47.1). Anchors: 0.182/0.188 V at 0.92 mA, 0.052/0.056 V
		// at 30 uA. Three parameters from four points per diode, so n and Rs are
		// correlated and the 300k point is interval-carried: the row is anchored
		// from ~87 uA up, and extrapolation below ~30 uA is unvalidated. Rs carries
		// ~40 mV of 182 mV at the top point (kept, not defaulted). thermalVoltage
		// stays omitted (0.025852 default, which is what the refit used).
		// Alias 1S-188FM: the hyphenated spelling the BOSS OC-2 service notes print
		// for these same diodes (legend row L: D10-D11 1S-188FM with the Ge symbol;
		// the matcher folds hyphens anyway, so this records the observed spelling).
		// Deliberately NOT aliased: 1SS-188FM (boss-ds-2 D14/D15). The DS-2 source
		// prints it in the silicon-prefix family beside 1SS-133 with no Ge mark,
		// while the OC-2 legend distinguishes Ge 1S-188FM from silicon 1SS133;
		// Datasheet4U has no 1SS188 or 1S188FM page either way. Giving the DS-2
		// clip pair a 182 mV Ge knee on a spelling guess would re-voice that pedal,
		// so it keeps the silicon default (loudly, per diode-law-default-parameters)
		// until a DS-2 unit is measured.
		partIds: ["1S188FM"],
		aliases: ["1S-188FM"],
		class: "diode",
		material: "germanium", // the cited record identifies a germanium junction (factory sheet / Ge card / measured Ge).
		params: {
			saturationCurrent: {
				value: 5.4e-6,
				basis: "measured",
				source:
					"Owner bench 2026-10-28 (measured by Joseph Cheng, the project owner), " +
					"D10 and D11 (1S188FM) of Boss OC-2 JP 07556 in circuit with the board " +
					"unpowered, UNI-T UT107 (V_D on the 2 V range, 1 mV; V_R on the 20 V " +
					"range, 10 mV); 9 V alkaline at 9.52 V start and end; series R metered " +
					"(10.07k, 47.2k, 98.3k, 0.30 M); 18 C; 47k parallel path (R45 through " +
					"the conducting Q8) corrected; fit 30 uA to 0.92 mA, max log residual " +
					"0.007 (upper three points); 2 samples; pooled IS+n+Rs refit at the " +
					"engine VT 0.025852 V (per-sample D10 5.89e-6/1.0813/44.6, D11 " +
					"4.96e-6/1.0759/47.1; row is the arithmetic mean); evidence " +
					"packet-study/boss-oc-2/capture/d10-iv/2026-10-28-d10-d11-iv.json sha256 " +
					"a28f4ad8df940a8df98490600956eeeb207693cd907444a4709117db0ea75b7a.",
				measurementInstrument:
					"UNI-T UT107, 3.5 digit; V_D on the 2 V range (1 mV), V_R on the " +
					"20 V range (10 mV)",
				measurementConditions:
					"18 C; 9 V alkaline at 9.52 V; series R metered (10.07k, 47.2k, " +
					"98.3k, 0.30 M); in circuit with the board unpowered; 47k parallel " +
					"path (R45 through the conducting Q8) corrected; fit 30 uA-0.92 mA",
				measurementSampleCount: 2,
				measurementDate: "2026-10-28",
				measurementEvidencePath:
					"packet-study/boss-oc-2/capture/d10-iv/2026-10-28-d10-d11-iv.json",
				measurementEvidenceSha256:
					"a28f4ad8df940a8df98490600956eeeb207693cd907444a4709117db0ea75b7a",
			},
			emissionCoefficient: {
				value: 1.079,
				basis: "measured",
				source:
					"Owner bench 2026-10-28, same sitting and pooled refit as the " +
					"saturationCurrent record (IS+n+Rs together at the engine VT " +
					"0.025852 V; per-sample n 1.0813/1.0759, row is the mean). Evidence " +
					"packet-study/boss-oc-2/capture/d10-iv/2026-10-28-d10-d11-iv.json " +
					"sha256 a28f4ad8df940a8df98490600956eeeb207693cd907444a4709117db0ea75b7a.",
				measurementInstrument:
					"UNI-T UT107, 3.5 digit; V_D on the 2 V range (1 mV), V_R on the " +
					"20 V range (10 mV)",
				measurementConditions:
					"18 C; 9 V alkaline at 9.52 V; series R metered (10.07k, 47.2k, " +
					"98.3k, 0.30 M); in circuit with the board unpowered; 47k parallel " +
					"path (R45 through the conducting Q8) corrected; fit 30 uA-0.92 mA",
				measurementSampleCount: 2,
				measurementDate: "2026-10-28",
				measurementEvidencePath:
					"packet-study/boss-oc-2/capture/d10-iv/2026-10-28-d10-d11-iv.json",
				measurementEvidenceSha256:
					"a28f4ad8df940a8df98490600956eeeb207693cd907444a4709117db0ea75b7a",
			},
			seriesResistance: {
				value: 45.9,
				basis: "measured",
				source:
					"Owner bench 2026-10-28, same sitting and pooled refit as the " +
					"saturationCurrent record (per-sample Rs 44.6/47.1 ohm, row is the " +
					"mean; Rs carries ~40 mV of 182 mV at the 0.92 mA anchor). Evidence " +
					"packet-study/boss-oc-2/capture/d10-iv/2026-10-28-d10-d11-iv.json " +
					"sha256 a28f4ad8df940a8df98490600956eeeb207693cd907444a4709117db0ea75b7a.",
				measurementInstrument:
					"UNI-T UT107, 3.5 digit; V_D on the 2 V range (1 mV), V_R on the " +
					"20 V range (10 mV)",
				measurementConditions:
					"18 C; 9 V alkaline at 9.52 V; series R metered (10.07k, 47.2k, " +
					"98.3k, 0.30 M); in circuit with the board unpowered; 47k parallel " +
					"path (R45 through the conducting Q8) corrected; fit 30 uA-0.92 mA",
				measurementSampleCount: 2,
				measurementDate: "2026-10-28",
				measurementEvidencePath:
					"packet-study/boss-oc-2/capture/d10-iv/2026-10-28-d10-d11-iv.json",
				measurementEvidenceSha256:
					"a28f4ad8df940a8df98490600956eeeb207693cd907444a4709117db0ea75b7a",
			},
		},
	},
	{
		// Mullard OA91 germanium diode, DO-7 (March 1968 factory sheet). First
		// datasheet-derived diode pair in the file: the sheet prints three TYP forward
		// points, so form 4 is met without a community card. The low-current pair
		// (0.1 mA, 10 mA) is used; the 30 mA row is not, because the sheet prints no
		// series-resistance row and the no-RS two-point fit cannot carry it. The
		// Bordodynov card below is a three-parameter fit to the same curve (Rs 65.98);
		// it is recorded in the note, never used as the value.
		partIds: ["OA91"],
		class: "diode",
		material: "germanium", // the cited sheet heads the part 'GERMANIUM DIODE'.
		note:
			"The sheet's 30 mA TYP point (2.1 V) is not reproduced by the no-RS two-point " +
			"fit (model 1.473 V at 30 mA); the sheet prints no series-resistance row. " +
			"Bordodynov's published card (http://bordodynov.ltwiki.org/lib.zip, " +
			"lib/cmp/standard.dio line 86) is a three-parameter fit to the same diode " +
			"(Is=19.43u, N=2.986, Rs=65.98): its N sits below this record's no-RS fit " +
			"because the card carries Rs 65.98. Recorded as an alternative fit, not used.",
		params: {
			saturationCurrent: {
				value: 4.4367e-5,
				basis: "derived",
				source:
					"Mullard OA91 GERMANIUM DIODE factory sheet (March 1968, p1, scanned; read " +
					"visually), CHARACTERISTICS (Tamb = 25 °C): 'IF = 0.1 mA VF typ. 0.18 0.1 to " +
					"0.25'; 'IF = 10 mA VF typ. 1.2 0.65 to 1.9'; 'IF = 30 mA VF typ. 2.1 1.0 to " +
					"3.3' V. Saved as oa91-mullard-1968.pdf (OCR transcription: " +
					"oa91-mullard-1968-ocr.txt).",
				derivation:
					"Two printed typical (If,Vf) points (form 4): (0.1 mA, 0.18 V) and (10 mA, " +
					"1.2 V). n = (1.2 - 0.18) / (Vt * ln(10/0.1)) = 1.02 / (0.025852 * 4.605170) " +
					"= 8.5676; IS = 1e-4 / exp(0.18 / (8.5676 * 0.025852)) = 4.4367e-5 A. No RS " +
					"row is printed, so the stamp keeps the class 1.0 ohm; the implied 30 mA Vf " +
					"is 1.473 V against the printed TYP 2.1 V (disclosed in the note).",
			},
			emissionCoefficient: {
				value: 8.5676,
				basis: "derived",
				source:
					"Mullard OA91 GERMANIUM DIODE factory sheet (March 1968, p1, scanned; read " +
					"visually), CHARACTERISTICS (Tamb = 25 °C): same two typical points, OA91 " +
					"(0.18 V at 0.1 mA; 1.2 V at 10 mA). Saved as oa91-mullard-1968.pdf (OCR " +
					"transcription: oa91-mullard-1968-ocr.txt).",
				derivation:
					"n = (1.2 - 0.18) / (Vt * ln(10/0.1)) = 8.5676 (form 4; a fit value, " +
					"disclosed -- the 1N60 N 3.7531 precedent).",
			},
		},
	},
]);
