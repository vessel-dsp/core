// MOSFET registry data: wave-1 discrete fill.
//
// One value per parameter; a parameter with no datasheet citation is not loadable, so it
// is omitted here and the stamp falls back to the class default (never a guess):
//
// - `thresholdVolts`: a printed VGS(th) bin or range becomes one value by its midpoint
//   (form 2, arithmetic -- a threshold is not a gain). A MIN-only VGS(th) with no MAX is a
//   limit, not a range, and yields nothing.
// - `transconductance`: the square-law Beta is NOT derived from gfs here -- gfs is a
//   small-signal figure at one bias, a different quantity. Only a printed TYP gfs stated as
//   the part's transconductance transcribes directly (basis `datasheet`); a MIN-only gfs
//   yields nothing.
// - `channelLengthModulation`, `subthresholdVolts`, gate terms: omitted for every part below.
//   No sheet in this wave prints lambda, and the insulated gate draws no current by
//   construction (gate zeros stand).
//
// This module starts empty: no vendored MOSFET sheet exists in the artifacts library, and the
// fetched sheets land here as they are verified. See the wave-1 report for the per-part
// verdicts.
//
// NOTE (method gap for later waves): a printed gfs/Yfs -- even TYP -- is a small-signal
// transconductance at one bias, NOT the square-law Beta the shared `fet` law wants
// (`current = beta * drive^2`). Converting one to the other needs the bias point, which is
// a fifth derived form the owner has not approved, so gfs never transcribes here even when
// printed. BS170 and 2N7000 therefore carry thresholdVolts only.

import { definePartData, type PartDataEntry } from "./loader";

export const mosfetRegistryRecords: readonly PartDataEntry[] = definePartData([
	{
		// transconductance omitted: the sheet's gfs TYP 200 mmhos at VDS = 10 V, ID = 250 mA
		// is small-signal gm at one bias, not square-law Beta (see module note).
		partIds: ["BS170"],
		class: "mosfet",
		params: {
			thresholdVolts: {
				value: 2.0,
				basis: "datasheet",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): Bordodynov's " +
					"Electronics lib copy of the LTspice standard library, Models/uncategorized/Bordodynovs " +
					"Electronics Lib/cmp/standard.mos line 943, card '.model BS170 VDMOS': 'VTO=1.824' = " +
					"1.824 against this record's 2 (independent published fit, registry/card ratio 1.10); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/uncategorized/Bordodynovs%20Electronics%20Lib/cmp/standard.mos#L943",
				source:
					"Fetched manufacturer sheet (no vendored copy): onsemi BS170/D, Nov 2017 Rev. 7, p2, ON " +
					"CHARACTERISTICS (Note 1: pulse test): 'Gate Threshold Voltage VGS(th), VDS = VGS, " +
					"ID = 1.0 mA: MIN 0.8 TYP 2.0 MAX 3.0 V'",
				derivation:
					"Printed VGS(th) TYP 2.0 V at VDS = VGS, ID = 1.0 mA, transcribed (no midpoint: a " +
					"TYP is already one value). The range midpoint would be 1.9; the printed TYP wins.",
			},
		},
	},
	{
		// transconductance omitted: the sheet's gfs is MIN-only 100 mS (a limit, not a value)
		// and in any case small-signal gm, not square-law Beta (see module note).
		partIds: ["2N7000"],
		class: "mosfet",
		params: {
			thresholdVolts: {
				value: 1.9,
				basis: "derived",
				corroboration:
					"KiCad-Spice-Library (github.com/kicad-spice-library/KiCad-Spice-Library, user-collected " +
					"mirror of published SPICE cards; pinned commit a8688952, read 2026-11-03): uncategorized " +
					"collection file, Models/Transistor/FET/MOS.lib line 801, card '.model 2N7000 VDMOS': " +
					"'Vto=1.6' = 1.6 against this record's 1.9 (independent published fit, registry/card " +
					"ratio 1.19); " +
					"https://github.com/kicad-spice-library/KiCad-Spice-Library/blob/a8688952bcaab19f567bc4db237b60bde03ef310/Models/Transistor/FET/MOS.lib#L801",
				source:
					"Fetched manufacturer sheet (no vendored copy): Zetex 2N7000 (now Diodes Inc), Issue 2 " +
					"Nov 1994, p1 table: 'Gate-Source Threshold Voltage VGS(th), ID = 1 mA, VDS = VGS: " +
					"MIN 0.8 MAX 3.0 V' (no TYP)",
				derivation:
					"Printed VGS(th) range 0.8-3.0 V at ID = 1 mA; arithmetic midpoint (form 2, a " +
					"threshold is not a gain): (0.8 + 3.0) / 2 = 1.9 V.",
			},
		},
	},
]);

// The N-channel half of an RCA-lineage CMOS hex inverter (CD4069UB), for the six-inverter
// `sections` entry in `part-catalog.ts`. A separate list from `mosfetRegistryRecords` on
// purpose: that list becomes discrete `fet` law entries, and these ids already own a `sections`
// entry whose gates read the values through `packageDeviceParameters`; a second entry on the
// same id would shadow it. Same class, same schema, same loader validation.
//
// Owner ruling 2026-11-28: "Admit Dylan's chart now". The three values below are the
// N-channel only; the P-channel of these ids keeps the RCA CMS-272 typical 1.5 V, the class
// transconductance 5e-3 and the hard cutoff, which `cmosHexInverterEntry` stamps as the
// inverter law's shared fields. The RCA citation for that P-channel value is in `note`
// because the record's own parameters are the N-channel values.
//
// Scope is the RCA-lineage ids below only; MC14069UB(P) (Motorola) and 74HCU04 (HC process)
// are not covered and keep the 2 V class default.
const DYLAN_CHART_URL = "https://www.freestompboxes.org/viewtopic.php?t=32247";
const DYLAN_CHART_QUOTE =
	'the 4069 N-channel goes "from infinite to few hundred ohms with Vgs from 0 to 4V or more"';
const DYLAN_CHART_WHY_NO_BETTER =
	"No manufacturer datasheet read prints an NMOS VGS(th), a square-law beta or a subthreshold " +
	"slope for the commercial CD4069UBE: TI SCHS054E, Fairchild CD4069UBC and onsemi MC14069UB " +
	"print logic VIL/VIH and IOL rows only; RCA CMS-272 prints a family-level 'typically 1.5 " +
	"volts' with no test current; the MIL CD4069UBMS VNTH limits are a 0.7-2.8 V MIN/MAX range " +
	"for a different grade; the KiCad/Bordodynov models are third-party and no manufacturer " +
	"SPICE model exists. No owner bench measurement exists yet. The owner admitted this " +
	"published bench chart on 2026-11-28.";

/** The shared citation for the three N-channel values, with a per-parameter derivation. */
function dylanChartSource(derivation: string): string {
	return (
		"Bench measurement by the circuit's author, forum handle dylan159, freestompboxes.org " +
		"topic 32247, opening post p292430 (22 Oct 2022), attachment id 42433: a chart of " +
		"drain-source conductance against gate voltage for the N and P devices of two CD4069 " +
		`chips. URL ${DYLAN_CHART_URL}. Read BY EYE from a browser screenshot by the coordinator ` +
		"on 2026-11-28 (about +-0.05 V and +-0.1 mS per point; the chart has no axis titles; x " +
		"taken as gate-source volts, y as siemens; the drain-source voltage of the measurement " +
		`is not stated). The same post, verbatim: ${DYLAN_CHART_QUOTE}. ${derivation} Owner ` +
		'ruling 2026-11-28: "Admit Dylan\'s chart now"; a bench measurement of a commercial ' +
		"CD4069UBE may replace it later."
	);
}

const DYLAN_CHART_AUTHOR =
	"dylan159 (freestompboxes.org forum handle; legal name not published)";

export const cmosHexInverterNmosRecords: readonly PartDataEntry[] = definePartData([
	{
		// Builders import round 2 (2026-12-22): CD4069UB is the TI device name for this die
		// (TI CD4069UB sheet title; CD4069UBE is its PDIP orderable) -- a package-spelling alias.
		partIds: ["CD4069UBE", "CD4069"],
		aliases: ["CD4069UB"],
		class: "mosfet",
		note:
			"N-channel values only (owner ruling 2026-11-28: \"Admit Dylan's chart now\"). The " +
			"P-channel of these ids keeps the RCA CMS-272 'typically 1.5 volts' value (owner " +
			"ruling 2026-11-27), the class transconductance 5e-3 and the hard cutoff; " +
			"`cmosHexInverterEntry` stamps those as the inverter law's shared fields, and this " +
			"note is the RCA citation for them: RCA Solid State Division, COS/MOS Integrated " +
			"Circuits Manual, CMS-272, 1979, printed p4 (PDF p6), Section I 'Threshold Voltage': " +
			"'conduction starts at a point defined as the \"threshold voltage\" (typically 1.5 " +
			"volts for both types of devices)'. Mirror: " +
			"https://archive.org/download/cms-272-rca-cosmos-manual/CMS-272-RCA-Cosmos-Manual.pdf " +
			"(sha256 cdbd47e62f2b7ace824a94da255bd5a400c580eee313d0ee4cb2ebbeb51d5eb4). The " +
			"record's own three parameters are the N-channel values; the RCA value is not one of " +
			"them.",
		params: {
			thresholdVolts: {
				value: 1.43,
				basis: "community",
				source: dylanChartSource(
					"N points used: 1.20 V -> ~0.03 mS, 1.52 V -> 0.25 mS, 2.22 V -> 2.28 mS. " +
						"Slope (2.28 - 0.25) mS / (2.22 - 1.52) V = 2.90 mS/V; zero crossing " +
						"1.52 - 0.25/2.90 = 1.43 V.",
				),
				sourceKind: "published-measurement",
				url: DYLAN_CHART_URL,
				quote: DYLAN_CHART_QUOTE,
				author: DYLAN_CHART_AUTHOR,
				retrievedDate: "2026-11-28",
				whyNoBetterSource: DYLAN_CHART_WHY_NO_BETTER,
			},
			transconductance: {
				value: 1.45e-3,
				basis: "community",
				source: dylanChartSource(
					"beta = slope / 2 = 1.45e-3 A/V^2 under the engine's triode law " +
						"(g_ds = 2*beta*(Vgs - Vth) at Vds -> 0).",
				),
				sourceKind: "published-measurement",
				url: DYLAN_CHART_URL,
				quote: DYLAN_CHART_QUOTE,
				author: DYLAN_CHART_AUTHOR,
				retrievedDate: "2026-11-28",
				whyNoBetterSource: DYLAN_CHART_WHY_NO_BETTER,
			},
			subthresholdVolts: {
				value: 0.10254,
				basis: "community",
				source: dylanChartSource(
					"Derived (not printed): the soft-knee scale 0.10254 V solves " +
						"S*ln(1 + exp((1.20 - 1.43)/S)) = 0.03e-3 / (2 * 1.45e-3).",
				),
				sourceKind: "published-measurement",
				url: DYLAN_CHART_URL,
				quote: DYLAN_CHART_QUOTE,
				author: DYLAN_CHART_AUTHOR,
				retrievedDate: "2026-11-28",
				whyNoBetterSource: DYLAN_CHART_WHY_NO_BETTER,
			},
		},
	},
]);
