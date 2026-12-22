// Op-amp registry data: the datasheet-typical gain-bandwidth product and the printed
// output-swing pair, by exact part id.
// 
// **One record per datasheet row, carrying every parameter that row states.** The
// pre-registry catalog kept two parallel tables (gain-bandwidth rows, output-swing rows)
// applied by two passes; a part with both figures (OP07, TL06x) appeared in both. Merging
// them into one record per row keeps the loader's uniqueness scope meaningful -- the same
// folded id in two records is a table error and throws -- while the two stamping passes in
// `part-catalog.ts` read the same records and split entries exactly as before.
// 
// Provenance, per parameter:
// - `gainBandwidthHz`: the TYP column transcribed ("typical" here is that datasheet's own
//   TYP column for that part, never MIN or MAX, never a graph read by eye, never a registry
//   or curated-record number). Basis `datasheet`; `source` quotes the printed row.
// - `outputSwingDropHighVolts` / `outputSwingDropLowVolts`: the distance the output stops
//   short of each rail, read off the printed row (a +-VOM row states both sides at once, so
//   the pair is equal by print; the subtraction is documented in each source). Basis
//   `datasheet`: the value is a direct reading of the printed row, not a fit or a choice.
//   The judgment call -- how the pair is carried to a pedal on another supply -- stays
//   exactly where it was, in `outputSwingPrinted.translation`, untouched by this move.
// 
// - `inputBiasCurrentTypAmps` / `inputBiasCurrentMaxAmps` / `inputOffsetVoltageMaxVolts` /
//   `inputOffsetCurrentMaxAmps`: the printed TYP or MAX cell of the input-bias-current,
//   input-offset-voltage and input-offset-current rows at Ta = 25 C, **as a magnitude as
//   printed** (never MIN, never a full-temperature-range row, never a graph). Basis
//   `datasheet`; `source` quotes the printed row and the column it was read from. The TYP
//   bias current is the only one of the four that reaches a stamp, signed by the cited
//   direction below; the three MAX figures are the datasheet's tolerance ranges and feed the
//   tolerance read, not the nominal render. No record states a nominal offset voltage: its sign
//   is random from unit to unit, so a MAX magnitude cannot be a nominal value.
// - `inputBiasDirection`: which way the bias current flows at the pins, cited from the
//   datasheet's own equivalent schematic or text. `into-pin` (an NPN/NMOS-style input: current
//   from the external circuit into the pin, the stamp's positive sign), `out-of-pin` (a PNP
//   input: current into the circuit, negative), or `unsigned` (the datasheet prints a +-
//   figure or the stage cancels its own bias current, so no direction is a fact and the nominal
//   stamp carries none). Required beside every bias-current figure, TYP or MAX. A sheet that prints a
//   MAX bias current and no TYP (the Mitsubishi M5218's IIB row) states the MAX and the direction and
//   stamps no nominal current: the nominal is the printed TYP or nothing, never a fraction of the MAX.
//
// A part whose datasheet prints no TYP figure is not in `opampRegistryRecords`; it is
// listed in the matching `...Absent` list with the reason, and stays `null` at the stamp.
// Both lists live here (they are data: id lists with reasons, validated non-empty), and
// `part-catalog.ts` re-exports them under their existing names.

import type { OpampOutputSwingTranslation } from "../types";
import { foldPartId } from "../registry";
import { validateCitedParam, type CitedParam } from "./loader";

/** The printed condition a swing pair was read at, and how it is carried. */
export type OpampSwingPrinted = {
	/** The printed row's total supply, VS+ minus VS- (30 for +-15 V). */
	readonly supplyVolts: number;
	readonly loadOhms: number;
	readonly translation: OpampOutputSwingTranslation;
	/** The printed column the figure was read from. */
	readonly column: string;
};

/**
 * Which way a part's input bias current flows at the pins, with the datasheet evidence for it.
 * `unsigned` is an explicit statement that no direction is a fact for this part (a +- printed
 * figure, or an input stage that cancels its own bias current); it stamps no nominal current.
 */
export type OpampInputBiasDirection = {
	readonly direction: "into-pin" | "out-of-pin" | "unsigned";
	readonly basis: "datasheet";
	/** The page and what it shows (the input devices' symbols, or a printed sign/note quoted whole). */
	readonly source: string;
};

/**
 * Every datasheet-stated parameter for one row of part ids. A record states a
 * gain-bandwidth product, a swing pair, input-imperfection figures, or any of them; a record
 * with none is a table error. Drops are both or neither, with the printed condition exactly
 * when the pair is. A bias current, TYP or MAX, is stated with its direction, always; only a printed
 * TYP gives a nominal stamp.
 */
export type OpampRegistryRecord = {
	readonly partIds: readonly string[];
	readonly gainBandwidthHz?: CitedParam;
	readonly outputSwingDropHighVolts?: CitedParam;
	readonly outputSwingDropLowVolts?: CitedParam;
	readonly outputSwingPrinted?: OpampSwingPrinted;
	/** Printed TYP input bias current at 25 C, a magnitude in amperes. */
	readonly inputBiasCurrentTypAmps?: CitedParam;
	/** Printed MAX input bias current at 25 C, a magnitude in amperes. */
	readonly inputBiasCurrentMaxAmps?: CitedParam;
	/** Printed MAX input offset voltage at 25 C, a magnitude in volts. */
	readonly inputOffsetVoltageMaxVolts?: CitedParam;
	/** Printed MAX input offset current at 25 C, a magnitude in amperes. */
	readonly inputOffsetCurrentMaxAmps?: CitedParam;
	readonly inputBiasDirection?: OpampInputBiasDirection;
};

/** The registry names of the four printed input-imperfection magnitudes, in record order. */
export const OPAMP_INPUT_FIGURE_NAMES = [
	"inputBiasCurrentTypAmps",
	"inputBiasCurrentMaxAmps",
	"inputOffsetVoltageMaxVolts",
	"inputOffsetCurrentMaxAmps",
] as const;

/** The printed column each input-imperfection figure must quote in its `source`. */
const OPAMP_INPUT_FIGURE_COLUMN: Readonly<Record<(typeof OPAMP_INPUT_FIGURE_NAMES)[number], "TYP" | "MAX">> = {
	inputBiasCurrentTypAmps: "TYP",
	inputBiasCurrentMaxAmps: "MAX",
	inputOffsetVoltageMaxVolts: "MAX",
	inputOffsetCurrentMaxAmps: "MAX",
};

/** True when the record states any input-imperfection figure or direction. */
export function opampRecordStatesInputFigures(record: OpampRegistryRecord): boolean {
	return (
		OPAMP_INPUT_FIGURE_NAMES.some((name) => record[name] !== undefined) ||
		record.inputBiasDirection !== undefined
	);
}

/** Validate op-amp records and freeze them. Throws at module load on any violation. */
export function defineOpampRecords(
	records: readonly OpampRegistryRecord[],
): readonly OpampRegistryRecord[] {
	const seen = new Map<string, string>();
	for (const record of records) {
		const label = record.partIds.join(",") || "(no part ids)";
		if (record.partIds.length === 0) {
			throw new Error(`${label}: an op-amp record names no part ids`);
		}
		if (record.gainBandwidthHz !== undefined) {
			const cited = validateCitedParam(label, "gainBandwidthHz", record.gainBandwidthHz);
			if (!(cited.value > 0)) {
				throw new Error(
					`${label}: gainBandwidthHz must be a positive product, not ${String(cited.value)}`,
				);
			}
		}
		const high = record.outputSwingDropHighVolts;
		const low = record.outputSwingDropLowVolts;
		const printed = record.outputSwingPrinted;
		if (
			high === undefined ||
			low === undefined ||
			printed === undefined
		) {
			if (high !== undefined || low !== undefined || printed !== undefined) {
				throw new Error(
					`${label}: an op-amp output swing is a pair with its printed condition, ` +
						`both sides and the condition or none (high ${high === undefined ? "absent" : "present"}, ` +
						`low ${low === undefined ? "absent" : "present"}, ` +
						`printed ${printed === undefined ? "absent" : "present"})`,
				);
			}
		} else {
			validateCitedParam(label, "outputSwingDropHighVolts", high);
			validateCitedParam(label, "outputSwingDropLowVolts", low);
			const finitePositive = (value: number): boolean =>
				typeof value === "number" && Number.isFinite(value) && value > 0;
			if (
				!finitePositive(high.value) ||
				!finitePositive(low.value) ||
				!finitePositive(printed.supplyVolts) ||
				!finitePositive(printed.loadOhms) ||
				(printed.translation !== "constant" && printed.translation !== "proportional")
			) {
				throw new Error(
					`${label}: an op-amp output swing needs finite positive drops, supply and load ` +
						`and a translation of "constant" or "proportional"`,
				);
			}
			if (printed.column.length === 0) {
				throw new Error(`${label}: an op-amp output swing states no printed column`);
			}
		}
		// The printed input-imperfection figures: TYP/MAX magnitudes at 25 C, datasheet basis only,
		// each quoting the column it was read from, and a TYP bias current always with its direction.
		for (const name of OPAMP_INPUT_FIGURE_NAMES) {
			const figure = record[name];
			if (figure === undefined) continue;
			validateCitedParam(label, name, figure);
			if (figure.basis !== "datasheet") {
				throw new Error(
					`${label}: ${name} must be a printed datasheet cell (basis "datasheet"), not "${figure.basis}"`,
				);
			}
			if (!(figure.value > 0)) {
				throw new Error(
					`${label}: ${name} is a printed magnitude and must be positive, not ${String(figure.value)} ` +
						"(the sign of a bias current is the cited inputBiasDirection, never the value)",
				);
			}
			const column = OPAMP_INPUT_FIGURE_COLUMN[name];
			if (!figure.source.includes(column)) {
				throw new Error(
					`${label}: ${name}'s source must quote the printed row with its ${column} column`,
				);
			}
		}
		const biasTyp = record.inputBiasCurrentTypAmps;
		const biasMax = record.inputBiasCurrentMaxAmps;
		if (biasTyp !== undefined && biasMax !== undefined && biasTyp.value > biasMax.value) {
			throw new Error(
				`${label}: the printed TYP input bias current ${biasTyp.value} A exceeds the printed MAX ${biasMax.value} A`,
			);
		}
		const direction = record.inputBiasDirection;
		if (direction !== undefined) {
			if (
				direction.direction !== "into-pin" &&
				direction.direction !== "out-of-pin" &&
				direction.direction !== "unsigned"
			) {
				throw new Error(
					`${label}: inputBiasDirection must be "into-pin", "out-of-pin" or "unsigned", not ${String(direction.direction)}`,
				);
			}
			if (direction.basis !== "datasheet") {
				throw new Error(`${label}: inputBiasDirection must cite the datasheet (basis "datasheet")`);
			}
			if (typeof direction.source !== "string" || direction.source.length === 0) {
				throw new Error(`${label}: inputBiasDirection is missing its source citation`);
			}
		}
		if ((biasTyp !== undefined || biasMax !== undefined) && direction === undefined) {
			throw new Error(
				`${label}: an input bias current is stated without its direction (cite "into-pin", ` +
					'"out-of-pin" or "unsigned" from the datasheet)',
			);
		}
		if (direction !== undefined && biasTyp === undefined && biasMax === undefined) {
			throw new Error(`${label}: an input-bias direction is stated with no input bias current to sign`);
		}
		if (
			record.gainBandwidthHz === undefined &&
			high === undefined &&
			!opampRecordStatesInputFigures(record)
		) {
			throw new Error(`${label}: an op-amp record states no parameter`);
		}
		for (const id of record.partIds) {
			if (typeof id !== "string" || id.length === 0) {
				throw new Error(`${label}: an op-amp record lists an empty part id`);
			}
			const folded = foldPartId(id);
			const first = seen.get(folded);
			if (first !== undefined) {
				throw new Error(
					`${label}: duplicate op-amp part id "${id}" (already listed on ${first})`,
				);
			}
			seen.set(folded, label);
		}
	}
	return Object.freeze(records.map((record) => Object.freeze(record)));
}

/** One printed cell pair (or either one) of a bias-current row, a magnitude in amperes. */
type PrintedBias = {
	readonly typAmps?: number;
	readonly maxAmps: number;
	/** The printed row, quoted whole with its TYP and MAX cells (a blank cell is quoted as blank). */
	readonly row: string;
};

/** The printed rows of one datasheet column, quoted once and turned into the record's cited fields. */
type PrintedInputRows = {
	/** The vendored or fetched document the rows were read from, with its identifying edition. */
	readonly document: string;
	/** The page, table and conditions every row below was read under (Ta = 25 C). */
	readonly conditions: string;
	readonly bias: PrintedBias;
	readonly offsetVoltage: { readonly maxVolts: number; readonly row: string };
	readonly offsetCurrent: { readonly maxAmps: number; readonly row: string };
	readonly direction: OpampInputBiasDirection["direction"];
	/** What the sheet shows that fixes the direction (or why it cannot), quoted. */
	readonly directionSource: string;
};

/**
 * The cited input-imperfection fields of one record, built from the printed rows. Every field is a
 * `datasheet`-basis cell whose `source` is the sheet's own conditions plus the row quoted whole, the
 * convention the gain-bandwidth rows use; the loader's validation then checks each source names the
 * column it was read from.
 */
function printedInputRows(
	rows: PrintedInputRows,
): Pick<
	OpampRegistryRecord,
	| "inputBiasCurrentTypAmps"
	| "inputBiasCurrentMaxAmps"
	| "inputOffsetVoltageMaxVolts"
	| "inputOffsetCurrentMaxAmps"
	| "inputBiasDirection"
> {
	const cell = (value: number, row: string): CitedParam => ({
		value,
		basis: "datasheet",
		source: `${rows.document} ${rows.conditions}: ${row}`,
	});
	return {
		...(rows.bias.typAmps === undefined
			? {}
			: { inputBiasCurrentTypAmps: cell(rows.bias.typAmps, rows.bias.row) }),
		inputBiasCurrentMaxAmps: cell(rows.bias.maxAmps, rows.bias.row),
		inputOffsetVoltageMaxVolts: cell(rows.offsetVoltage.maxVolts, rows.offsetVoltage.row),
		inputOffsetCurrentMaxAmps: cell(rows.offsetCurrent.maxAmps, rows.offsetCurrent.row),
		inputBiasDirection: {
			direction: rows.direction,
			basis: "datasheet",
			source: `${rows.document}: ${rows.directionSource}`,
		},
	};
}

/** A symmetric swing pair read from one printed +-VOM row, with its printed condition. */
function symmetricSwing(
	dropVolts: number,
	source: string,
	printed: OpampSwingPrinted,
): Pick<
	OpampRegistryRecord,
	"outputSwingDropHighVolts" | "outputSwingDropLowVolts" | "outputSwingPrinted"
> {
	const cited = { value: dropVolts, basis: "datasheet", source } as const;
	return {
		outputSwingDropHighVolts: cited,
		outputSwingDropLowVolts: cited,
		outputSwingPrinted: printed,
	};
}

// Owner decision 2026-12-19 (shoot-the-moon real-time stall, lifting the D4 freeze of 2026-10-17 for the
// NJM4558/JRC4558 and the TL07x C-grade rows, as 2026-11-04 did for TL022): both parts' printed rows are at
// +-15 V, carried to the pedal's supply by the 'proportional' rule (the OP07 convention). With no swing the
// op-amp output reaches the supply rail, and a rail that is also circuit ground makes the solver stall: on
// pagerpedal/shoot-the-moon (JRC4558 + TL072) 26 s to render 0.9 s of audio, 0.09-0.24 s with this pair.
const NJM4558_SWING = symmetricSwing(
	1.0,
	"NJM4558/datasheets/nisshinbo-njm4558.pdf (Nisshinbo NJM4558, date code 20250303) p2, ELECTRICAL CHARACTERISTICS " +
		"(V+/V-=+-15V, Ta=25C): 'Maximum Output Voltage Swing 1 | VOM1 | RL>=10kOhm | MIN +-12 | TYP +-14 | V' (the 2 kOhm " +
		"row, VOM2, prints MIN +-10 TYP +-13). A +-VOM row states both sides at once: 15 - 14 = 1.0 V a side. The ids are " +
		"the gain-bandwidth row's (JRC4558D included, by its owner ruling). 'proportional' is the owner's decision of " +
		"2026-12-19 (the OP07 rule of 2026-10-17): the sheet prints nothing below +-15 V.",
	{
		supplyVolts: 30,
		loadOhms: 10000,
		translation: "proportional",
		column: "NJM4558, TYP, VOM1",
	},
);

const TL07XC_SWING = symmetricSwing(
	1.5,
	"TL072/datasheets/tl072.pdf (TI SLOS080W, rev Jul 2025) 5.8 DC (VS = +-15 V, TA = 25C), the legacy-die table, TL07xC rows " +
		"(TL082/TL081: TL082/datasheets/tl082.pdf, SLOS081O, the same row under TL08xC): 'VOM | Maximum peak output voltage " +
		"swing | RL = 10 kOhm | MIN +-12 | TYP +-13.5 | V' (RL >= 2 kOhm prints a MIN of +-10 only, no TYP). A +-VOM row " +
		"states both sides at once: 15 - 13.5 = 1.5 V a side. 'proportional' is the owner's decision of 2026-12-19 (the " +
		"OP07 rule of 2026-10-17): the sheet prints nothing below +-15 V.",
	{
		supplyVolts: 30,
		loadOhms: 10000,
		translation: "proportional",
		column: "TL07xC / TL08xC, TYP",
	},
);

export const opampRegistryRecords: readonly OpampRegistryRecord[] = defineOpampRecords([
	{
		partIds: ["NJM4558DD", "NJM4558D", "JRC4558D", "JRC4558", "JRC4558DD", "NJM4558M", "NJM4558E", "NJM4558V", "NJM4558L", "NJM4558"],
		...NJM4558_SWING,
		...printedInputRows({
			document: "NJM4558/datasheets/nisshinbo-njm4558.pdf (Nisshinbo NJM4558, date code 20250303)",
			conditions:
				"p2, ELECTRICAL CHARACTERISTICS (V+/V-=+-15V, Ta=25C), one column for every suffix (the D rank changes " +
				"the noise row only)",
			bias: {
				typAmps: 25e-9,
				maxAmps: 500e-9,
				row: "'Input Bias Current | IB | MIN - | TYP 25 | MAX 500 | nA'",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'Input Offset Voltage | VIO | RS<=10kOhm | MIN - | TYP 0.5 | MAX 6 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-9,
				row: "'Input Offset Current | IIO | MIN - | TYP 5 | MAX 200 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p1 EQUIVALENT CIRCUIT (1/2 Shown), read at 800 dpi: the input pair's emitter arrowheads point into the " +
				"base bars (PNP) and the emitters tie to a node fed from V+ through a PNP source, the -INPUT and +INPUT " +
				"pins on the bases, the collectors to an NPN mirror to V-. The table prints no sign and the sheet draws no " +
				"bias cancellation. The ids are the gain-bandwidth row's, including its JRC4558D ruling.",
		}),
		gainBandwidthHz: {
			value: 3e6,
			basis: "datasheet",
			source:
				"NJM4558/datasheets/nisshinbo-njm4558.pdf (Nisshinbo NJM4558, date code 20250303) p2, ELECTRICAL " +
				"CHARACTERISTICS (V+/V-=+-15V, Ta=25C): 'Gain Bandwidth Product | GB | MIN - | TYP 3 | MAX - | MHz'. " +
				"One column for every suffix; the D rank changes the noise row only. " +
				"JRC4558D is not a printed id in this sheet: it is the NJR/JRC marking of the NJM4558D per " +
				"parts/op-amps/JRC4558D.md ('NJR/JRC version. Same datasheet specs as NJM4558'; GBP 3 M), included per " +
				"owner decision 2026-10-15 because a Boss SD-1 specimen carries a chip marked 'JRC 4558D' and three " +
				"corpus packets name JRC4558D. Secondary only: the 1980s JRC databook scan prints the part as NJM4558D " +
				"under the JRC logo (p2-98). " +
				"JRC and NJM are the same manufacturer's prefixes (Japan Radio Co., later New Japan Radio, Nisshinbo Micro Devices): owner ruling 2026-10-19, supported by secondary references the owner supplied (synthcube.com/jrc4558d-op-amp-hi-perf-njm, diystompboxes.com topic 15743, groupdiy.com thread 13594): a part sold as NJM4558D is often stamped JRC 4558D. Bare JRC4558 and JRC4558DD extend the JRC4558D decision of 2026-10-15; the datasheet column is the NJM4558 one. ",
		},
	},
	{
		partIds: ["RC4558", "RC4558P", "RC4558D"],
		...printedInputRows({
			document:
				"RC4558/datasheets/rc4558-ti.pdf and RC4558P/datasheets/rc4558p-ti.pdf (TI SLOS073H, rev Oct 2024; identical " +
				"through p35)",
			conditions:
				"5.5 p6, VCC+-=+-15V, TA=25C, RL=2k, VO=0 (the 25C rows leave the TA cell blank; footnote 2 gives the full " +
				"range, 0 to 70C for RC4558 and -40 to 85C for RC4558I, so one table serves both grades)",
			bias: {
				typAmps: 80e-9,
				maxAmps: 500e-9,
				row: "'IIB | Input bias current | VO = 0V | MIN - | TYP 80 | MAX 500 | nA'",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'VOS | Input offset voltage | VO = 0V | MIN - | TYP 0.3 | MAX 6 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-9,
				row: "'IIO | Input offset current | VO = 0V | MIN - | TYP 5 | MAX 200 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p12 6.2 Functional Block Diagram: the pair's tied leads sit on a node fed from VCC+ through a source " +
				"transistor and a resistor, the collectors go to a mirror with resistors to VCC-, and the pins are on the " +
				"bases. A pair whose tied leads hang from VCC+ is PNP. The arrowheads are small filled triangles of one " +
				"shape that cannot be told apart at 1200 dpi, so PNP is read from this connectivity (the same drawing as " +
				"the legible NJM4558 and NE5532 ones), not from an arrow. The table prints no sign.",
		}),
		gainBandwidthHz: {
			value: 4e6,
			basis: "datasheet",
			source:
				"RC4558/datasheets/rc4558-ti.pdf and RC4558P/datasheets/rc4558p-ti.pdf (TI SLOS073H, rev Oct 2024; the " +
				"two are identical through p35) 5.5 p6, VCC+-=+-15V, TA=25C, RL=2k: 'GBW | Gain-bandwidth product | " +
				"f = 10kHz | TYP 4 | MHz'. Rev G printed 3 MHz; this copy (Rev H) changed it to 4.",
		},
	},
	{
		partIds: ["TL061", "TL061CP", "TL061CN", "TL062", "TL062C", "TL062CP", "TL062CN"],
		...printedInputRows({
			document: "TL062/datasheets/tl062.pdf (TI SLOS078N, rev Aug 2023)",
			conditions:
				"Table 6.7 p8, VCC+-=+-15V, RL = 10k, TA = 25C, the TL061C/TL062C/TL064C column (the C-suffixed ids are that " +
				"column; the bare TL061 and TL062 name no grade and take it too, the widest MAX: the AC, BC, I and M " +
				"columns print tighter MAX figures, and TYP is the same in every grade). The 25C IIO and IIB rows are in " +
				"pA, the full-range rows in nA and are not taken",
			bias: {
				typAmps: 30e-12,
				maxAmps: 400e-12,
				row: "'IIB | Input bias current | VO = 0, TA = 25C | TL061C, TL062C, TL064C MIN - TYP 30 MAX 400 | pA'",
			},
			offsetVoltage: {
				maxVolts: 15e-3,
				row:
					"'VIO | Input offset voltage | VO = 0, RS = 50 Ohm, TA = 25C | TL061C, TL062C, TL064C MIN - TYP 3 MAX 15 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-12,
				row: "'IIO | Input offset current | VO = 0, TA = 25C | TL061C, TL062C, TL064C MIN - TYP 5 MAX 200 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p15 8.2 Functional Block Diagram draws the input pair with MOSFET-style symbols whose arrows disagree with " +
				"the wiring, so no channel polarity is decidable from it; the tables' note says only 'Input bias currents of " +
				"an FET-input operational amplifier are normal junction reverse currents, which are temperature " +
				"sensitive' and no row prints a sign. No direction is a fact in this sheet.",
		}),
		gainBandwidthHz: {
			value: 1e6,
			basis: "datasheet",
			source:
				"TL062/datasheets/tl062.pdf (TI SLOS078N, rev Aug 2023) Table 6.7 p8 (the same row and value in Tables " +
				"6.8 p9 and 6.9 p10): 'B1 | Unity-gain bandwidth | RL = 10k, TA = 25C | TYP 1 | MHz' in every grade column.",
		},
		outputSwingDropHighVolts: {
			value: 1.5,
			basis: "datasheet",
			source:
				"TL062/datasheets/tl062.pdf (TI SLOS078N, rev Aug 2023) Table 6.7 p8, 'VCC+- = +-15 V, RL = 10 kOhm to " +
				"(VCC+ + VCC-)/2 (unless otherwise noted)': 'VOM | Maximum peak output voltage swing | RL = 10 kOhm, TA = 25C " +
				"| MIN +-10 | TYP +-13.5 | V' in both the TL06xC and the TL06xAC column (TA = full range, RL >= 10 kOhm: MIN " +
				"+-10). A +-VOM row states both sides at once: 15 - 13.5 = 1.5 V a side. The ids are the gain-bandwidth " +
				"row's, whose convention this follows. 'constant' is the owner's decision of 2026-10-17 (row 16, D3): the " +
				"sheet prints no figure below +-15 V; Figure 6-1 (VOM against |VCC+-|, RL = 10 kOhm) is a graph, and the " +
				"1.2 V that was read from it by eye (about 3.3 V at +-4.5 V) is retired because it is not printed.",
		},
		outputSwingDropLowVolts: {
			value: 1.5,
			basis: "datasheet",
			source:
				"TL062/datasheets/tl062.pdf (TI SLOS078N, rev Aug 2023) Table 6.7 p8, 'VCC+- = +-15 V, RL = 10 kOhm to " +
				"(VCC+ + VCC-)/2 (unless otherwise noted)': 'VOM | Maximum peak output voltage swing | RL = 10 kOhm, TA = 25C " +
				"| MIN +-10 | TYP +-13.5 | V' in both the TL06xC and the TL06xAC column (TA = full range, RL >= 10 kOhm: MIN " +
				"+-10). A +-VOM row states both sides at once: 15 - 13.5 = 1.5 V a side. The ids are the gain-bandwidth " +
				"row's, whose convention this follows. 'constant' is the owner's decision of 2026-10-17 (row 16, D3): the " +
				"sheet prints no figure below +-15 V; Figure 6-1 (VOM against |VCC+-|, RL = 10 kOhm) is a graph, and the " +
				"1.2 V that was read from it by eye (about 3.3 V at +-4.5 V) is retired because it is not printed.",
		},
		outputSwingPrinted: {
			supplyVolts: 30,
			loadOhms: 10000,
			translation: "constant",
			column: "TL061C/TL062C and TL061AC/TL062AC, TYP",
		},
	},
	{
		partIds: ["TL071CP", "TL071CD", "TL072CP", "TL072CD", "TL082CP"],
		...TL07XC_SWING,
		...printedInputRows({
			document:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025); " +
				"TL082CP: TL082/datasheets/tl082.pdf (TI SLOS081O, rev Sep 2025), 5.8 p14, the same numbers",
			conditions:
				"5.8 p15, Electrical Characteristics (DC) for TL07xC, TL07xAC, TL07xBC, TL07xI, TL07xM, VS = +-15V, TA = 25C, " +
				"VO = 0 V, the legacy-die table (the TL07xH table prints +- on the same rows and is a different id): the -CP " +
				"and -CD orderables are the C grade",
			bias: {
				typAmps: 65e-12,
				maxAmps: 200e-12,
				row: "'IB | Input bias current | TL07xC, TL07xAC, TL07xBC, TL07xI TYP 65 MAX 200 | pA'",
			},
			offsetVoltage: {
				maxVolts: 10e-3,
				row: "'VOS | Input offset voltage | RS = 50 Ohm | TL07xC TYP 3 MAX 10 | mV'",
			},
			offsetCurrent: {
				maxAmps: 100e-12,
				row: "'IOS | Input offset current | TL07xC TYP 5 MAX 100 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p29 7.2 Functional Block Diagram (TL082: p24) draws the input pair with MOSFET-style symbols whose arrows " +
				"disagree with the wiring, so no channel polarity is decidable; the legacy-die table prints no sign and no " +
				"note or prose states a bias direction.",
		}),
		gainBandwidthHz: {
			value: 5.25e6,
			basis: "datasheet",
			source:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025) " +
				"5.8 p15, VS=+-15V, TA=25C: 'GBW | Gain-bandwidth product | All other devices | TYP 5.25 | MHz' (the row " +
				"'All NS and PS packages; All TL07xM devices' is TYP 3). TL082CP: TL082/datasheets/tl082.pdf (SLOS081O, " +
				"rev Sep 2025) 5.8 p14, the same two rows; its Rev N entry p29: 'Increased gain bandwidth of all " +
				"non-NS/non-PS packages and non-TL08xM devices from 3 MHz to 5.25 MHz'. The -CP parts are PDIP and the " +
				"-CD parts SOIC: neither an NS/PS package nor an M device, so the 'all other devices' row applies.",
		},
	},
	{
		partIds: ["NE5532", "NE5532P", "NE5532D"],
		...printedInputRows({
			document: "NE5532/datasheets/ne5532.pdf (TI SLOS075K, rev Dec 2025)",
			conditions:
				"5.5 p4, VCC+-=+-15V, TA=25C, one set of DC rows for NE5532, NE5532A, SA5532 and SA5532A (no per-grade DC " +
				"column; the 5.6 grade columns carry slew rate and noise only)",
			bias: {
				typAmps: 200e-9,
				maxAmps: 800e-9,
				row: "'IIB | Input bias current | TA = 25C | TYP 200 | MAX 800 | nA'",
			},
			offsetVoltage: {
				maxVolts: 4e-3,
				row: "'VIO | Input offset voltage | VO = 0, TA = 25C | TYP 0.5 | MAX 4 | mV'",
			},
			offsetCurrent: {
				maxAmps: 150e-9,
				row: "'IIO | Input offset current | TA = 25C | TYP 10 | MAX 150 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p6 6.2 Functional Block Diagram, read at 600 dpi: the input pair's tied leads carry arrowheads pointing into " +
				"the base bars (PNP), fed from a current source down from VCC+, the collectors to an NPN mirror with " +
				"resistors to VCC-, IN- and IN+ on the bases. The table prints no sign and the sheet draws no bias " +
				"cancellation (the prose mentions input-protection diodes, none drawn).",
		}),
		gainBandwidthHz: {
			value: 12e6,
			basis: "datasheet",
			source:
				"NE5532/datasheets/ne5532.pdf (TI SLOS075K, rev Dec 2025) 5.5 p4, VCC+-=+-15V, TA=25C: 'B1 | Unity-gain " +
				"bandwidth | TYP 12 | MHz' (p1 Features: '12MHz Typ'; Rev K p11: 'Changed ... from 10MHz to 12MHz typ'). " +
				"The same document's prose, 6.3.1 p6 and 7.1.2.1 p8, still says 10 MHz; the characteristics table is taken.",
		},
	},
	{
		partIds: ["LM358", "LM358N", "LM358P"],
		...printedInputRows({
			document: "LM358/datasheets/lm358-ti.pdf (TI SLOS068AB, rev Oct 2024)",
			conditions:
				"5.7 p10 (LM358, LM358A), VS = 5V, TA = 25C, VO = 1.4V, the LM358 column (the LM358A column prints IB TYP -15 " +
				"MAX -100 nA and is a different id; the B/BA table 5.5 p6 is a different part). The IB rows print a minus " +
				"sign, which is dropped here into the cited direction and not kept in the magnitude",
			bias: {
				typAmps: 20e-9,
				maxAmps: 250e-9,
				row: "'IB | Input bias current | VO = 1.4 V | LM358 TYP -20 MAX -250 | nA'",
			},
			offsetVoltage: {
				maxVolts: 7e-3,
				row: "'VOS | Input offset voltage | VS = 5 V to 30 V, VCM = 0 V, VO = 1.4 V | LM358 TYP 3 MAX 7 | mV'",
			},
			offsetCurrent: {
				maxAmps: 50e-9,
				row: "'IOS | Input offset current | VO = 1.4 V | LM358 TYP 2 MAX 50 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"the IB rows print a minus sign (LM358 TYP -20, MAX -250 nA) and the signed axes of Figures 5-7 and 5-9 (p16) " +
				"tick -5 to -15 nA and -6 to -12 nA, against unsigned IOS rows: the sheet's own convention marks a current " +
				"flowing out of the pin as negative. The only schematic (p25 7.2, titled for the B/BA parts) draws PNP input " +
				"transistors with the pins on their bases, which agrees; no cancellation is drawn.",
		}),
		gainBandwidthHz: {
			value: 0.7e6,
			basis: "datasheet",
			source:
				"LM358/datasheets/lm358-ti.pdf (TI SLOS068AB, rev Oct 2024) 5.7 p10 (LM358, LM358A), VS=5V, TA=25C: " +
				"'GBW | Gain bandwidth product | TYP 0.7 | MHz'. The B/BA versions (5.5 p6) are TYP 1.2 and are different " +
				"part ids; the only PDIP orderables printed are LM358P and LM358AP.",
		},
	},
	{
		partIds: ["M5218AL", "M5218AP", "M5218AFP"],
		...printedInputRows({
			document:
				"5218/datasheets/mitsubishi-m5218.pdf (Mitsubishi M5218AL/P/FP, image scan at 300 ppi; the mitsubishi-m5218p-retroamplis.pdf " +
				"copy's table is identical)",
			conditions: "p2 (folio 2-468), ELECTRICAL CHARACTERISTICS (Ta=25C, Vcc=+-15V), Limits Min. | Typ. | Max.",
			bias: {
				maxAmps: 500e-9,
				row:
					"'Input bias current | IIB | MIN blank | TYP blank | MAX 500 | nA' (the TYP cell is empty on the page image " +
					"and the OCR layer shows only 500, under Max.: no TYP is printed, so this record stamps no nominal current)",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'Input offset voltage | VIO | Rs<=10kOhm | MIN blank | TYP 0.5 | MAX 6.0 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-9,
				row: "'Input offset current | IIO | MIN blank | TYP 5 | MAX 200 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p1 (folio 2-467) BLOCK DIAGRAM, channel-1 input stage zoomed 5x (channel 2 mirrors it): pin 2 (-) to the base " +
				"of Q1 and pin 3 (+) to the base of Q2, their emitters joined at a node fed by the collector of Q5, a PNP " +
				"whose emitter goes through R1 to +Vcc, the collectors to the Q3/Q4 mirror to -Vcc. In the 300 ppi pixel dump " +
				"the Q2 emitter arrowhead widens into the base bar (PNP) and the NPN Q4 in the same dump points away from its " +
				"base, the control in the other direction. The sheet prints no sign.",
		}),
		gainBandwidthHz: {
			value: 7e6,
			basis: "datasheet",
			source:
				"5218/datasheets/mitsubishi-m5218.pdf (Mitsubishi M5218AL/P/FP, no document number or date; image scan) " +
				"p2 (folio 2-468), Ta=25C, Vcc=+-15V: 'fT | Gain bandwidth product | TYP 7 | MHz' (p1 Features: " +
				"'fT=7MHz(typ.)'). The sheet is the A grade; the plain M5218L, P and FP ids are not on it.",
		},
	},
	{
		partIds: ["TL022", "TL022C", "TL022CP", "TL022CD", "TL022CN"],
		...printedInputRows({
			document: "TL022/datasheets/ti-tl022.pdf (TI SLOS076, Sep 1973, rev Sep 1990)",
			conditions:
				"p3, electrical characteristics at VCC+-=+-15V, TA = 25C, the TL022C column (the TL022M column prints IIB TYP " +
				"50 MAX 100, IIO TYP 5 MAX 40 and is a different id; the bare TL022 names no grade and takes the C column, " +
				"as the gain-bandwidth row does)",
			bias: {
				typAmps: 100e-9,
				maxAmps: 250e-9,
				row: "'IIB | Input bias current | VO = 0 | 25C | TL022C MIN - TYP 100 MAX 250 | nA'",
			},
			offsetVoltage: {
				maxVolts: 5e-3,
				row: "'VIO | Input offset voltage | VO = 0, RS = 50 Ohm | 25C | TL022C MIN - TYP 1 MAX 5 | mV'",
			},
			offsetCurrent: {
				maxAmps: 80e-9,
				row: "'IIO | Input offset current | VO = 0 | 25C | TL022C MIN - TYP 15 MAX 80 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p2 schematic, read at 700 and 1800 dpi: the IN- and IN+ input transistors each have an emitter arrow pointing " +
				"toward the base (PNP), the emitters at the top and the collectors running down into an NPN mirror. The " +
				"table prints no sign.",
		}),
		gainBandwidthHz: {
			value: 0.5e6,
			basis: "datasheet",
			source:
				"TL022/datasheets/ti-tl022.pdf (TI SLOS076, rev Sep 1990) p3, VCC+-=+-15V, TA=25C: 'B1 | Unity-gain " +
				"bandwidth | TL022C TYP 0.5 | TL022M TYP 0.5 | MHz'.",
		},
		outputSwingDropHighVolts: {
			value: 2.0,
			basis: "datasheet",
			source:
				"TL022/datasheets/ti-tl022.pdf (TI SLOS076, Sep 1973 rev Sep 1990) p3, electrical characteristics at VCC+- = +-15 V, TA = 25C: " +
				"'VO(PP) | Maximum peak-to-peak output voltage swing | RL = 10 kOhm | 25C | TL022C MIN 20 TYP 26 | TL022M MIN 20 TYP 26 | V' " +
				"(full range MIN 20 both grades). A peak-to-peak row states both sides at once: (30 - 26) / 2 = 2.0 V a side " +
				"(the MIN row gives (30 - 20) / 2 = 5.0 V a side). The ids are the gain-bandwidth row's, whose convention this follows. " +
				"'constant' is the TL061/TL062 convention (owner decision 2026-10-17, row 16, D3) applied to this TI low-power family: " +
				"the sheet prints no figure below +-15 V (the 'Power Dissipation With +-2-V Supplies' bullet and Figure 2 are dissipation, not swing). " +
				"Owner decision 2026-11-04: the D4 freeze is lifted for TL022 only, for the boss-oc-2 comparator stage.",
		},
		outputSwingDropLowVolts: {
			value: 2.0,
			basis: "datasheet",
			source:
				"TL022/datasheets/ti-tl022.pdf (TI SLOS076, Sep 1973 rev Sep 1990) p3, electrical characteristics at VCC+- = +-15 V, TA = 25C: " +
				"'VO(PP) | Maximum peak-to-peak output voltage swing | RL = 10 kOhm | 25C | TL022C MIN 20 TYP 26 | TL022M MIN 20 TYP 26 | V' " +
				"(full range MIN 20 both grades). A peak-to-peak row states both sides at once: (30 - 26) / 2 = 2.0 V a side " +
				"(the MIN row gives (30 - 20) / 2 = 5.0 V a side). The ids are the gain-bandwidth row's, whose convention this follows. " +
				"'constant' is the TL061/TL062 convention (owner decision 2026-10-17, row 16, D3) applied to this TI low-power family: " +
				"the sheet prints no figure below +-15 V (the 'Power Dissipation With +-2-V Supplies' bullet and Figure 2 are dissipation, not swing). " +
				"Owner decision 2026-11-04: the D4 freeze is lifted for TL022 only, for the boss-oc-2 comparator stage.",
		},
		outputSwingPrinted: {
			supplyVolts: 30,
			loadOhms: 10000,
			translation: "constant",
			column: "TL022C, TYP",
		},
	},
	{
		partIds: ["OP07CP", "OP07DP", "OP07DN"],
		gainBandwidthHz: {
			value: 0.6e6,
			basis: "datasheet",
			source:
				"OP07/datasheets/op07-ti.pdf (TI SLOS099H, rev Mar 2023) 6.5 p6, TA=25C, VS=+-15V, RL=2k, FREQUENCY " +
				"RESPONSE: 'Unity gain bandwidth | MIN 0.4 | TYP 0.6 | MHz'; footnote (1): the listed specifications apply " +
				"to OP07C and OP07D. The row has no package split.",
		},
		outputSwingDropHighVolts: {
			value: 2.2,
			basis: "datasheet",
			source:
				"OP07/datasheets/op07-ti.pdf (TI SLOS099H, rev Mar 2023) 6.5 p6 (continued table), 'at TA = 25C, VS = +-15 V, " +
				"RL = 2 kOhm connected to mid-supply, and VCM = VOUT = mid-supply (unless otherwise noted)': 'OUTPUT | Voltage " +
				"output swing | MIN +-11.5 | TYP +-12.8 | V' (the group's first row, no test condition printed beside it, so " +
				"the table's default RL = 2 kOhm applies; the TA = 0C to 70C row reads +-11 / +-12.6, RL = 10 kOhm +-12 / " +
				"+-13, RL = 1 kOhm +-12 typ); footnote (1): the listed specifications apply to OP07C and OP07D, so the bare " +
				"'OP07' id has no column. A +-VOM row states both sides at once, so the pair is equal by " +
				"print: 15 - 12.8 = 2.2 V a side. 'proportional' is the owner's decision of 2026-10-17 (row 16): the rule " +
				"was written before the RAT pin-6 reading and that reading is its held-out test; the datasheet states " +
				"nothing below +-15 V. At a 9 V pedal it gives 0.66 V a side, with a printed bracket of 2.0 V (TYP, " +
				"RL = 10 kOhm: +-13) to 3.5 V (MIN, RL = 2 kOhm: +-11.5) at 30 V.",
		},
		outputSwingDropLowVolts: {
			value: 2.2,
			basis: "datasheet",
			source:
				"OP07/datasheets/op07-ti.pdf (TI SLOS099H, rev Mar 2023) 6.5 p6 (continued table), 'at TA = 25C, VS = +-15 V, " +
				"RL = 2 kOhm connected to mid-supply, and VCM = VOUT = mid-supply (unless otherwise noted)': 'OUTPUT | Voltage " +
				"output swing | MIN +-11.5 | TYP +-12.8 | V' (the group's first row, no test condition printed beside it, so " +
				"the table's default RL = 2 kOhm applies; the TA = 0C to 70C row reads +-11 / +-12.6, RL = 10 kOhm +-12 / " +
				"+-13, RL = 1 kOhm +-12 typ); footnote (1): the listed specifications apply to OP07C and OP07D, so the bare " +
				"'OP07' id has no column. A +-VOM row states both sides at once, so the pair is equal by " +
				"print: 15 - 12.8 = 2.2 V a side. 'proportional' is the owner's decision of 2026-10-17 (row 16): the rule " +
				"was written before the RAT pin-6 reading and that reading is its held-out test; the datasheet states " +
				"nothing below +-15 V. At a 9 V pedal it gives 0.66 V a side, with a printed bracket of 2.0 V (TYP, " +
				"RL = 10 kOhm: +-13) to 3.5 V (MIN, RL = 2 kOhm: +-11.5) at 30 V.",
		},
		outputSwingPrinted: {
			supplyVolts: 30,
			loadOhms: 2000,
			translation: "proportional",
			column: "OP07C and OP07D, TYP",
		},
	},
	{
		partIds: ["NE5534", "NJM5534", "NJM5534D", "NJM5534M", "JRC5534"],
		...printedInputRows({
			document: "NJM5534D/datasheets/NE5534_TI.pdf (TI SLOS070D, rev Nov 2014)",
			conditions:
				"7.5 p5, VCC+-=+-15V, TA=25C, one column for NE5534, NE5534A, SA5534 and SA5534A. The NJM5534 ids ride this " +
				"row: the New Japan Radio scan njrc-njm5534d-page-2.png (folio 4-236, 1-bit 108 ppi) reads the same three " +
				"rows at its legible digits (VIO 0.5/4 mV, IIO 20/300 nA, IB 500/1500 nA) but several digits are degraded, " +
				"so only the TI sheet is quoted",
			bias: {
				typAmps: 500e-9,
				maxAmps: 1500e-9,
				row: "'IIB | Input bias current | VO = 0 | TA = 25C | MIN - TYP 500 MAX 1500 | nA'",
			},
			offsetVoltage: {
				maxVolts: 4e-3,
				row: "'VIO | Input offset voltage | VO = 0, RS = 50 Ohm | TA = 25C | MIN - TYP 0.5 MAX 4 | mV'",
			},
			offsetCurrent: {
				maxAmps: 300e-9,
				row: "'IIO | Input offset current | VO = 0 | TA = 25C | MIN - TYP 20 MAX 300 | nA'",
			},
			direction: "into-pin",
			directionSource:
				"p9 8.2 Functional Block Diagram, read at 500 dpi: the input pair are NPN transistors, emitter arrows " +
				"pointing away from the bases and the emitters tied at the bottom, the collectors through 12 kOhm to VCC+, " +
				"IN- and IN+ on the bases with a back-to-back pair of diode-connected transistors between them. The table " +
				"prints no sign. The NJM5534 scan's arrowheads are illegible (1-2 pixel runs), so its NPN pair is read from " +
				"connectivity alone and agrees.",
		}),
		gainBandwidthHz: {
			value: 10e6,
			basis: "datasheet",
			source:
				"NJM5534D/datasheets/NE5534_TI.pdf (TI SLOS070D, rev Nov 2014) 7.5 p5, VCC+-=+-15V, TA=25C: 'B1 | " +
				"Unity-gain bandwidth | CC = 22 pF, CL = 100 pF | TYP 10 | MHz'; and njrc-njm5534d-page-2.png (New Japan " +
				"Radio NJM5534, folio 4-236): 'Gain Bandwidth Product | GB | CC=22pF, CL=100pF | TYP 10 | MHz'. Both state " +
				"the figure with a 22 pF compensation capacitor.",
		},
	},
	{
		// Wave 1. GBW only: the output-swing pair is deliberately not typed (owner decision
		// D4, 2026-10-17, upheld by the coordinator 2026-10-18 for this wave -- see
		// `opampOutputSwingAbsent`, which this id is intentionally NOT added to).
		// Wave 4: LM833N rides the shared sections entry for open-loop gain (TI LM833-N
		// sheet SNOSBD8E prints LM833N/NOPB as the PDIP orderable of the same die with the
		// same AV 110 dB TYP) but carries its own GBW row below: the LM833-N sheet prints
		// GBW TYP 15 MHz, not this row's 16, so the gain-bandwidth pass splits the entry.
		partIds: ["LM833"],
		...printedInputRows({
			document: "LM833/datasheets/lm833-ti.pdf (TI SLOS481B, rev Oct 2014)",
			conditions: "7.5 p5, Electrical Characteristics, VCC- = -15V, VCC+ = 15V, TA = 25C",
			bias: {
				typAmps: 300e-9,
				maxAmps: 750e-9,
				row: "'IIB | Input bias current | VO = 0, VCM = 0 | TA = 25C | MIN - TYP 300 MAX 750 | nA'",
			},
			offsetVoltage: {
				maxVolts: 2e-3,
				row: "'VIO | Input offset voltage | VO = 0, RS = 10 Ohm, VCM = 0 | TA = 25C | MIN - TYP 0.15 MAX 2 | mV'",
			},
			offsetCurrent: {
				maxAmps: 150e-9,
				row: "'IIO | Input offset current | VO = 0, VCM = 0 | TA = 25C | MIN - TYP 25 MAX 150 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p13 8.2 Functional Block Diagram: the IN- and IN+ pins go to the bases of the input pair, each emitter arrow " +
				"points toward its base (PNP), and the emitters tie to a PNP current source from VCC. The table prints no sign " +
				"and no polarity note.",
		}),
		gainBandwidthHz: {
			value: 16e6,
			basis: "datasheet",
			source:
				"LM833/datasheets/lm833-ti.pdf (TI SLOS481B, rev Oct 2014) 7.6 p5, VCC+-=+-15V, TA=25C: " +
				"'GBW | Gain bandwidth product | f = 100 kHz | MIN 10 TYP 16 | MHz'. LM833N: TI " +
				"LM833-N SNOSBD8E Rev. E May 2012 prints LM833N/NOPB (PDIP) orderables; the same " +
				"table prints AV 90/110 dB and GBW 10/15 MHz for the die.",
		},
	},
	{
		// Wave 2 (JED). GBW only (D4 swing freeze stands).
		partIds: ["LF347", "LF347N"],
		gainBandwidthHz: {
			value: 3e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI LF347/LF347B Quad JFET-Input " +
				"Operational Amplifiers, SLOS013C (Mar 1987, rev Mar 2016), 6.7 Switching Characteristics " +
				"(VCC+- = +-15 V, TA = 25C): 'B1 | Unity-gain bandwidth | TYP 3 | MHz' (no MIN/MAX; " +
				"the AVD rows that set the sections gain are 6.5 LF347 MIN 25 TYP 100 and 6.6 LF347B " +
				"MIN 50 TYP 100 V/mV at VO = +-10 V, RL = 2 kOhm).",
		},
	},
	{
		// Wave 2 (JED). GBW only (D4 swing freeze stands). LF351N is the DIP orderable of the
		// same die (NS Package N08E; sheet p11 'Order Number LF351M or LF351N').
		partIds: ["LF351", "LF351N"],
		gainBandwidthHz: {
			value: 4e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): National Semiconductor LF351 Wide " +
				"Bandwidth JFET Input Operational Amplifier, DS005648 Rev. 3 (1998), AC Electrical " +
				"Characteristics (VS = +-15 V, TA = 25C): 'GBW | Gain Bandwidth Product | TYP 4 | MHz' " +
				"(no MIN/MAX; the AVOL row that sets the sections gain is MIN 25 TYP 100 V/mV at " +
				"VS = +-15 V, TA = 25C, VO = +-10 V, RL = 2 kOhm). TI publishes no LF351 sheet of its " +
				"own; National is the TI-predecessor original.",
		},
	},
	{
		// Wave 2 (JED). GBW only (D4 swing freeze stands). One family table for all three
		// packages (Powerdip L272, Minidip L272M, SO16 L272D); the B row carries no package split.
		partIds: ["L272", "L272M", "L272D"],
		gainBandwidthHz: {
			value: 350e3,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): SGS-THOMSON L272 Dual Power Operational " +
				"Amplifiers, Jan 1995, ELECTRICAL CHARACTERISTICS (Vs = 24 V, Tamb = 25C): 'B | " +
				"Gain-bandwidth Product | TYP 350 | kHz' (no MIN/MAX; the Gv rows that set the sections " +
				"gain are f = 100 Hz MIN 60 TYP 70 and f = 1 kHz TYP 50 dB). It is a power amp: the gain " +
				"is specified against frequency, and 70 dB TYP at 100 Hz is the transcribed figure.",
		},
	},
	{
		// Wave 2 (wave-1 re-open), TL07x orderable-id fill (2026-11-27). The catalog entry holds
		// every PDIP-N and SOIC-D orderable; this record covers the C-grade three (bare TL074,
		// TL074CN, TL074CD). The AC, BC and I grade orderables have their own records below and
		// are split off the entry by the gain-bandwidth pass. Every one is a P/N/D package,
		// 'all other devices' for GBW. GBW only (D4 swing freeze stands).
		partIds: ["TL074", "TL074CN", "TL074CD"],
		...printedInputRows({
			document: "TL072/datasheets/tl072.pdf (TI SLOS080W, rev Jul 2025, the TL071/TL072/TL074 sheet)",
			conditions:
				"5.8 p15, Electrical Characteristics (DC) for TL07xC, TL07xAC, TL07xBC, TL07xI, TL07xM, VS = +-15V, TA = 25C, " +
				"VO = 0 V, the legacy-die table, TL07xC rows (the C grade; the bare TL074 carries it, as the gain-bandwidth " +
				"row does)",
			bias: {
				typAmps: 65e-12,
				maxAmps: 200e-12,
				row: "'IB | Input bias current | TL07xC, TL07xAC, TL07xBC, TL07xI TYP 65 MAX 200 | pA'",
			},
			offsetVoltage: {
				maxVolts: 10e-3,
				row: "'VOS | Input offset voltage | RS = 50 Ohm | TL07xC TYP 3 MAX 10 | mV'",
			},
			offsetCurrent: {
				maxAmps: 100e-12,
				row: "'IOS | Input offset current | TL07xC TYP 5 MAX 100 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p29 7.2 Functional Block Diagram draws the input pair with MOSFET-style symbols whose arrows disagree with " +
				"the wiring, so no channel polarity is decidable; the legacy-die table prints no sign and no note or prose " +
				"states a bias direction.",
		}),
		gainBandwidthHz: {
			value: 5.25e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI TL071/TL072/TL074 JFET-Input " +
				"Operational Amplifiers, SLOS080W (Sep 1978, rev Jul 2025), 5.8 p15 (VS = +-15 V, TA = 25C): " +
				"'GBW | Gain-bandwidth product | All other devices | TYP 5.25 | MHz' (TYP-only; NS/PS " +
				"packages and M grades are TYP 3). The AOL row that sets the sections gain is 5.8 DC " +
				"(VS = +-15 V, TA = 25C, VO = 0 V): TL07xC MIN 25 TYP 200 V/mV (full-range row MIN-only 15; " +
				"AC/BC/I 50/200, M 35/200; the I full-range row is MIN-only 25).",
		},
	},
	{
		// Wave 3. GBW only (D4 swing freeze stands). The sheet prints NJM4580 variants; the
		// JRC ids rest on parts/op-amps/JRC4580.md ('JRC4580D / NJM4580D', primary local
		// datasheet this sheet, aliases JRC4580/NJM4580/NJM4580D) -- the JRC4558D precedent
		// (owner decision 2026-10-15: the NJR/JRC marking rides the NJM sheet). The gain and
		// GBW rows are rank-independent (only the noise row splits by D rank).
		partIds: ["JRC4580D", "JRC4580", "NJM4580D", "NJM4580"],
		...printedInputRows({
			document: "JRC4580/datasheets/njm4580d-njr.pdf (NJR NJM4580, Ver. 2012-09-14)",
			conditions:
				"p2, ELECTRICAL CHARACTERISTICS (V+/V-=+-15V, Ta=25C), one column for every suffix (the D rank changes the " +
				"noise row only); the JRC ids ride the NJM sheet as in the gain-bandwidth row",
			bias: {
				typAmps: 100e-9,
				maxAmps: 500e-9,
				row: "'Input Bias Current | IB | MIN - | TYP 100 | MAX 500 | nA'",
			},
			offsetVoltage: {
				maxVolts: 3e-3,
				row: "'Input Offset Voltage | VIO | RS<=10kOhm | MIN - | TYP 0.3 | MAX 3 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-9,
				row: "'Input Offset Current | IIO | MIN - | TYP 5 | MAX 200 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p1 EQUIVALENT CIRCUIT (1/2 Shown), read at 600 dpi: the input pair's emitter arrows point toward the bases " +
				"(PNP) and the emitters tie to a PNP current source from V+, the -INPUT pin on the left base and the +INPUT " +
				"pin on the right. The table prints no sign.",
		}),
		gainBandwidthHz: {
			value: 15e6,
			basis: "datasheet",
			source:
				"JRC4580/datasheets/njm4580d-njr.pdf (NJR NJM4580, Ver. 2012-09-14) p2, ELECTRICAL " +
				"CHARACTERISTICS (V+/V- = +-15 V, Ta = 25C): 'Gain Bandwidth Product GB, f = 10 kHz: " +
				"TYP 15 MHz' (no MIN/MAX; p1 Features: 'Wide GBW 15MHz typ.'). The AVD row that sets " +
				"the sections gain is on the same table: 'Voltage Gain AV, RL >= 2 kOhm, VO = +-10 V: " +
				"MIN 90 TYP 110 dB'.",
		},
	},
	{
		// Wave 3. GBW only (D4 swing freeze stands). OPA2134PA is a printed PDIP-8
		// orderable of the same die (orderable table, marking OPA2134PA); the specs are
		// family-wide with no per-orderable split.
		partIds: ["OPA2134", "OPA2134PA"],
		...printedInputRows({
			document: "OPA2134/datasheets/opa2134-ti.pdf (TI SBOS058B, Dec 1997, rev Nov 2024)",
			conditions:
				"5.7 p7, Electrical Characteristics, TA = 25C, VS = +-15V, RL = 2 kOhm, VCM = VOUT = midsupply, one column for " +
				"OPA134, OPA2134 and OPA4134 (the TA = -40 to +85C IB row prints TYP 'See Section 5.8', MAX +-5 nA and is not " +
				"taken). Every figure is printed with +-, and the magnitude is recorded",
			bias: {
				typAmps: 5e-12,
				maxAmps: 100e-12,
				row: "'IB | Input bias current(3) | MIN - TYP +-5 MAX +-100 | pA' (footnote 3: 'High-speed test at TJ = 25C')",
			},
			offsetVoltage: {
				maxVolts: 3.5e-3,
				row: "'VOS | Input offset voltage | MIN - TYP +-1 MAX +-3.5 | mV'",
			},
			offsetCurrent: {
				maxAmps: 50e-12,
				row: "'IOS | Input offset current(3) | MIN - TYP +-2 MAX +-50 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"every bias and offset figure is printed with +-. p1 says 'A true FET input stage is incorporated' and p14 " +
				"6.2.3 says 'The p-channel JFETs in the FET input stage exhibit a varying input capacitance', but the p15 " +
				"6.3 Functional Block Diagram is an op-amp symbol with a Compensation box and nothing states which way the " +
				"bias current flows, so no direction is a fact in this sheet.",
		}),
		gainBandwidthHz: {
			value: 8e6,
			basis: "datasheet",
			source:
				"OPA2134/datasheets/opa2134-ti.pdf (TI OPA2134, SBOS058B, Dec 1997, Rev. B Nov 2024) " +
				"5.7 p7, Electrical Characteristics (TA = 25C, VS = +-15 V): 'GBW Gain bandwidth " +
				"product: TYP 8 MHz' (MIN/MAX blank; p1 Features: 'Bandwidth: 8MHz'). The AOL row " +
				"that sets the sections gain is on the same table: 'AOL Open-loop voltage gain, " +
				"RL = 2 kOhm, -13.8 V <= VO <= 13.5 V: MIN 104 TYP 120 dB' (a second row at " +
				"RL = 10 kOhm reads the same 104/120).",
		},
	},
	{
		// Wave 4. GBW only (D4 swing freeze stands). LM324B prints its own labelled GBW
		// row (also 1.2 MHz) and is NOT aliased: only the plain ids that section 6.7 and
		// the operating conditions cover are listed. The B1 row is a unity-gain bandwidth,
		// which IS the gain-bandwidth product (coordinator ruling 2026-10-19), quoted with
		// the 8.3.1 sentence that states the figure for these devices.
		// Builders import round 2 (2026-12-22): LM324N is the same die in PDIP (TI orderable
		// LM324N, Package Option Addendum), so it takes this record's figure.
		partIds: ["LM324", "LM324N"],
		gainBandwidthHz: {
			value: 1.2e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI LMx24/LMx24x/LM2902 SLOS066AE " +
				"(Aug 1975, rev Sept 2025) 6.10 Operating Conditions (VCC = +-15 V, TA = 25C) p13: " +
				"'B1 | Unity-gain bandwidth | RL = 1 MOhm, CL = 20 pF | TYP 1.2 | MHz'; and 8.3.1 " +
				"Unity-Gain Bandwidth p16: 'To calculate the gain bandwidth product, multiply the " +
				"measured bandwidth of an amplifier by the measured bandwidth gain. These devices " +
				"have a high gain bandwidth of 1.2MHz.' The AVD row that sets the sections gain is " +
				"6.7 p11 (VCC = 15 V, VO = 1 V to 11 V, RL >= 2 kOhm, 25C): MIN 25 TYP 100 V/mV.",
		},
	},
	{
		// Wave 4. GBW only (D4 swing freeze stands). Coordinator standing rule 2026-10-19:
		// the bare id the datasheet names in its description takes the commercial (C)
		// grade column, disclosed; no suffixed grade is aliased. The +-5 V (10 V total)
		// table is quoted as the one closest to a 9 V pedal.
		// The quoted table IS the TLC2262C operating characteristics (SLOS177D p7),
		// so the C-suffix spelling rides this row (MXR Badass 78 U2).
		partIds: ["TLC2262", "TLC2262C"],
		gainBandwidthHz: {
			value: 0.73e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI Advanced LinCMOS Rail-To-Rail " +
				"Op Amps SLOS177D (Feb 1997, rev Mar 2001) TLC2262C operating characteristics " +
				"(VDD+- = +-5 V) p7: 'Gain-bandwidth product, f = 10 kHz, RL = 50 kOhm, CL = 100 pF, " +
				"VO(PP) = 4.6 V, AV = 1: TYP 0.73 MHz' (the VDD = 5 V table prints 0.71 MHz; quoted " +
				"is the 10 V table, closest to 9 V). The AVD row that sets the sections gain is the " +
				"same table: 'Large-signal differential voltage amplification, RL = 50 kOhm, " +
				"VO = +-4 V: MIN 80 TYP 200 V/mV'.",
		},
	},
	{
		// Wave 4. GBW only (D4 swing freeze stands).
		partIds: ["MC33174"],
		gainBandwidthHz: {
			value: 1.8e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): onsemi MC33171/D Rev. 14 Jul 2025, " +
				"AC table (VCC = +15 V, VEE = -15 V, RL to ground, TA = 25C) p4: 'Gain Bandwidth " +
				"Product (f = 100 kHz), GBW MIN 1.4 TYP 1.8 MHz'. The AVOL row that sets the sections " +
				"gain is the DC table p3: 'Large Signal Voltage Gain (VO = +-10 V, RL = 10 k), " +
				"TA = +25C: MIN 50 TYP 500 V/mV'.",
		},
	},
	{
		// Part-rows task (2026-12-01): the dual MC33172 from the same MC33171/D Rev. 14
		// (Jul 2025) sheet as MC33174 above, but read from the vendored copy at
		// parts/op-amps/MC33172/sources/onsemi-mc33172-datasheet.pdf. GBW is the AC table
		// p4 TYP 1.8 MHz; the input rows are the DC table p3 VCM = 0 V rows at +-15 V,
		// 25 C. The output-swing pair stays untyped under D4 (printed VOH/VOL rows exist
		// on p3 and are cited in `opampOutputSwingAbsent`).
		partIds: ["MC33172", "MC33172P", "MC33172PG", "MC33172D", "MC33172DG", "MC33172DR2G"],
		...printedInputRows({
			document: "parts/op-amps/MC33172/sources/onsemi-mc33172-datasheet.pdf (onsemi MC33171/D Rev. 14, July 2025)",
			conditions:
				"DC ELECTRICAL CHARACTERISTICS p3 (VCC = +15 V, VEE = -15 V, RL connected to ground, TA = +25 C), " +
				"one table for MC33171/2/4 and NCV33172/4 with no per-grade columns, VCM = 0 V rows at 25 C",
			bias: {
				typAmps: 20e-9,
				maxAmps: 100e-9,
				row: "'Input Bias Current (VCM = 0 V) | IIB | TA = +25 C: MIN - | TYP 20 | MAX 100 | nA'",
			},
			offsetVoltage: {
				maxVolts: 4.5e-3,
				row:
					"'Input Offset Voltage (VCM = 0 V) | VIO | VCC = +15 V, VEE = -15 V, TA = +25 C: MIN - | TYP 2.0 | MAX 4.5 | mV'",
			},
			offsetCurrent: {
				maxAmps: 20e-9,
				row: "'Input Offset Current (VCM = 0 V) | IIO | TA = +25 C: MIN - | TYP 5.0 | MAX 20 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"Figure 1 Representative Schematic Diagram (Each Amplifier) p2: the - and + input pins land on the " +
				"bases of a PNP pair (Q8 and Q11; each emitter arrow points into its base bar and the emitters tie to " +
				"the current-source side), the table prints IIB as an unsigned magnitude, and no bias-cancellation " +
				"network is drawn.",
		}),
		gainBandwidthHz: {
			value: 1.8e6,
			basis: "datasheet",
			source:
				"parts/op-amps/MC33172/sources/onsemi-mc33172-datasheet.pdf (onsemi MC33171/D Rev. 14, July 2025) " +
				"AC ELECTRICAL CHARACTERISTICS p4 (VCC = +15 V, VEE = -15 V, RL connected to ground, TA = +25 C): " +
				"'Gain Bandwidth Product (f = 100 kHz) | GBW | MIN 1.4 | TYP 1.8 | MAX - | MHz', one table for " +
				"MC33171/2/4 and NCV33172/4 with no per-grade columns. The AVOL row that sets the sections gain is " +
				"the DC table p3: 'Large Signal Voltage Gain (VO = +-10 V, RL = 10 k), TA = +25 C: MIN 50 TYP 500 V/mV'.",
		},
	},
	{
		// Wave 4. GBW only (D4 swing freeze stands). LM833N/NOPB is the PDIP orderable of
		// the LM833 die (TI LM833-N SNOSBD8E Rev. E May 2012) but its sheet prints its own
		// GBW TYP (15 MHz, not the LM833 sheet's 16), so it carries its own row and the
		// gain-bandwidth pass splits the shared sections entry by row.
		partIds: ["LM833N"],
		gainBandwidthHz: {
			value: 15e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI LM833-N SNOSBD8E Rev. E May 2012 " +
				"(TA = 25C, VS = +-15 V, RL = 2 kOhm), AC Electrical Characteristics: 'GBW Gain " +
				"Bandwidth Product, f = 100 kHz, MIN 10 TYP 15 MHz'; the sheet's orderables table " +
				"prints LM833N/NOPB (PDIP P|8) and the DC table prints 'AV Voltage Gain, RL = 2 kOhm, " +
				"VO = +-10 V: MIN 90 TYP 110 dB' (same 110 dB as the shared sections entry).",
		},
	},
	{
		// Wave 5. GBW only (D4 swing freeze stands). Bare dual, one family table, no
		// grades and no package split (SOIC/VSSOP/SON share the specs).
		partIds: ["OPA1678"],
		gainBandwidthHz: {
			value: 16e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI OPA1677/OPA1678/OPA1679 SBOS855E " +
				"(Jan 2017 - Dec 2022) 6.7 Electrical Characteristics (VS = +-15 V, TA = 25C, " +
				"RL = 2 kOhm, VCM = VOUT = midsupply): 'GBW Gain-bandwidth product, G = 1: TYP 16 MHz' " +
				"(no MIN/MAX; p1 Features: 'Wide gain bandwidth: 16 MHz (G = 1)'). The AOL row that " +
				"sets the sections gain is on the same table: 'AOL Open-loop voltage gain, " +
				"(V-) + 0.8 V <= VO <= (V+) - 0.8 V: MIN 106 TYP 114 dB'.",
		},
	},
	{
		// Wave 5. GBW only (D4 swing freeze stands). OPA134PA is the printed PDIP-8
		// orderable of the single OPA134 (same die, family-wide specs with no
		// per-orderable split; the OPA2134 dual precedent).
		partIds: ["OPA134PA"],
		...printedInputRows({
			document: "OPA2134/datasheets/opa2134-ti.pdf (TI SBOS058B, Dec 1997, rev Nov 2024)",
			conditions:
				"5.7 p7, Electrical Characteristics, TA = 25C, VS = +-15V, RL = 2 kOhm, VCM = VOUT = midsupply, one column for " +
				"OPA134, OPA2134 and OPA4134 with no per-orderable split (OPA134PA is the printed PDIP-8 single). Every " +
				"figure is printed with +-, and the magnitude is recorded",
			bias: {
				typAmps: 5e-12,
				maxAmps: 100e-12,
				row: "'IB | Input bias current(3) | MIN - TYP +-5 MAX +-100 | pA' (footnote 3: 'High-speed test at TJ = 25C')",
			},
			offsetVoltage: {
				maxVolts: 3.5e-3,
				row: "'VOS | Input offset voltage | MIN - TYP +-1 MAX +-3.5 | mV'",
			},
			offsetCurrent: {
				maxAmps: 50e-12,
				row: "'IOS | Input offset current(3) | MIN - TYP +-2 MAX +-50 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"every bias and offset figure is printed with +-. p14 6.2.3 says 'The p-channel JFETs in the FET input stage " +
				"exhibit a varying input capacitance', but the p15 6.3 Functional Block Diagram is an op-amp symbol with a " +
				"Compensation box and nothing states which way the bias current flows, so no direction is a fact in this " +
				"sheet.",
		}),
		gainBandwidthHz: {
			value: 8e6,
			basis: "datasheet",
			source:
				"OPA2134/datasheets/opa2134-ti.pdf (TI OPA134/OPA2134/OPA4134, SBOS058B, Dec 1997, " +
				"Rev. B Nov 2024) 5.7 p7, Electrical Characteristics (TA = 25C, VS = +-15 V): 'GBW Gain " +
				"bandwidth product: TYP 8 MHz' (MIN/MAX blank; p1 Features: 'Bandwidth: 8MHz'). The AOL " +
				"row that sets the sections gain is on the same table: 'AOL Open-loop voltage gain, " +
				"RL = 2 kOhm, -13.8 V <= VO <= 13.5 V: MIN 104 TYP 120 dB' (a second row at RL = 10 kOhm " +
				"reads the same 104/120). The orderable table prints 'OPA134PA | Active | Production | " +
				"PDIP (P) | 8'.",
		},
	},
	{
		// Wave 5. GBW only (D4 swing freeze stands). The row is printed with the G = 100
		// measurement condition; the product is transcribed as printed (20 MHz), quoted
		// with its condition. OPA604AP is named by the specs header ('OPA604AP, AU');
		// the PDIP suffix follows the Burr-Brown AP convention (the addendum lists AU
		// active; AP is the plastic-DIP orderable).
		partIds: ["OPA604AP"],
		gainBandwidthHz: {
			value: 20e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI (Burr-Brown) OPA604 SBOS019A " +
				"(Jan 1992 - Sep 2003), ELECTRICAL CHARACTERISTICS (TA = +25C, VS = +-15 V, MIN/TYP/MAX " +
				"columns): 'FREQUENCY RESPONSE | Gain-Bandwidth Product, G = 100: TYP 20 MHz'. The AOL " +
				"row that sets the sections gain is on the same table: 'OPEN-LOOP GAIN | Open-Loop " +
				"Voltage Gain, VO = +-10 V, RL = 1 kOhm: MIN 80 TYP 100 dB'.",
		},
	},
	{
		// Wave 8 (opamp batch, corpus-driven). GBW only (D4 swing freeze stands).
		// MC1458P is the PDIP orderable named on the sheet's title block (MC1458 ... D, P,
		// OR PS PACKAGE). Both grades print the same TYPS, so no grade split.
		partIds: ["MC1458P"],
		gainBandwidthHz: {
			value: 1e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI MC1458/MC1558 SLOS069C " +
				"(Feb 1971, rev Aug 2010), electrical characteristics at VCC+- = +-15 V: " +
				"'B1 | Unity-gain bandwidth | 25C | TYP 1 MHz' both grades (MIN/MAX blank) -- " +
				"a unity-gain bandwidth IS the gain-bandwidth product (coordinator ruling " +
				"2026-10-19, LM324 precedent). The AVD row that sets the sections gain is the " +
				"same table: 'Large-signal differential voltage amplification, RL >= 2 kOhm, " +
				"VO = +-10 V, 25C: MIN 20 (MC1458) / 50 (MC1558) TYP 200 V/mV'.",
		},
	},
	{
		// Wave 8 (opamp batch, corpus-driven). GBW only (D4 swing freeze stands).
		// CA3240EZ is the 8 Ld PDIP orderable in the FN1050 orderables table. Both grades
		// print the same TYPS everywhere quoted, so no grade split. The fT figure is from
		// the TYPICAL VALUES table (the guaranteed table carries no frequency row); the
		// -40-to-85C typical table's AOL 63 kV/V is disclosed and not used.
		partIds: ["CA3240EZ"],
		gainBandwidthHz: {
			value: 4.5e6,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): Renesas CA3240/CA3240A FN1050 " +
				"Rev 6.00 (Mar 2005), TYPICAL VALUES (VSUPPLY = +-15 V, TA = 25C): 'Gain Bandwidth " +
				"Product fT: TYP 4.5 MHz' both grades. The AOL row that sets the sections gain is " +
				"the guaranteed table (same supply/temp): 'Large-Signal Voltage Gain AOL, VO = " +
				"26VP-P, RL = 2 kOhm (Note 3): MIN 20 TYP 100 kV/V' both grades.",
		},
	},
	{
		// Input imperfections only (X21): no gain-bandwidth row is printed for these ids (see
		// `opampGainBandwidthAbsent`), so the record states the bias figures and nothing else.
		// uPC4558C is the vintage NEC DIP suffix and is not printed on this sheet; it rides the
		// entry's family grouping exactly as its open-loop gain does (`UPC4558.md`: family
		// evidence, not proof of that vintage's own column).
		partIds: ["uPC4558C", "uPC4558G2", "uPC4558"],
		...printedInputRows({
			document: "UPC4558/datasheets/renesas-upc258-upc4558.pdf (Renesas R03DS0145EJ0200 Rev 2.00, Feb 2025)",
			conditions:
				"p3, table 'UPC258, UPC4558 (TA = 25 C, V+- = +-15 V)', the standard grade (the DC-sorted 'UPC258(5), " +
				"UPC4558(5)' table prints tighter MAX figures and is a different orderable); uPC4558C is not an orderable " +
				"printed on this sheet and takes the family's row",
			bias: {
				typAmps: 60e-9,
				maxAmps: 500e-9,
				row: "'Input Bias Current Note 6 | IB | MIN - | TYP 60 | MAX 500 | nA'",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'Input Offset Voltage | VIO | RS <= 10 kOhm | MIN - | TYP +-0.5 | MAX +-6.0 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-9,
				row: "'Input Offset Current | IIO | MIN - | TYP +-5 | MAX +-200 | nA'",
			},
			direction: "out-of-pin",
			directionSource:
				"p3 Note 6, verbatim: 'The direction of the input bias current is the same direction that flows out from the " +
				"IC because the first stage is composed of PNP transistor.' The p2 schematic agrees: Q1 and Q2 are PNP " +
				"symbols with their emitters tied to the PNP source Q5 through R1 from V+, the pins II and IN on their bases.",
		}),
	},
	{
		// Input imperfections only (X21): the sheet prints no gain-bandwidth row.
		partIds: ["LM1458", "LM1458N"],
		...printedInputRows({
			document: "LM1458/datasheets/lm1458.pdf (TI SNOSBU4D, Apr 1998, rev Mar 2013)",
			conditions:
				"p2, Electrical Characteristics (1), VS = +-15V, TA = 25C, the LM1458 column (footnote 1 limits the LM1458 to " +
				"0 to 70C; LM1458N/NOPB is the printed PDIP orderable). The LM1558 column prints the same IB and IIO " +
				"and MAX VIO 5.0 mV",
			bias: {
				typAmps: 200e-9,
				maxAmps: 500e-9,
				row: "'Input Bias Current | TA = 25C | LM1558 MIN - TYP 200 MAX 500 | LM1458 MIN - TYP 200 MAX 500 | nA'",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'Input Offset Voltage | TA = 25C, RS <= 10 kOhm | LM1458 MIN - TYP 1.0 MAX 6.0 | mV'",
			},
			offsetCurrent: {
				maxAmps: 200e-9,
				row: "'Input Offset Current | TA = 25C | LM1458 MIN - TYP 80 MAX 200 | nA'",
			},
			direction: "into-pin",
			directionSource:
				"p3 SCHEMATIC DIAGRAM, read at 500 dpi: Q1 (non-inverting input, pins 3/5) and Q2 (inverting input, pins 2/6) " +
				"are NPN symbols with their emitter arrows pointing away from the bases, the pins on those bases, the " +
				"collectors to V+ through the Q8/Q9 PNP mirror and the emitters feeding the PNP level shifters Q3/Q4 " +
				"(arrows toward the base). The table prints no sign.",
		}),
	},
	{
		// Input imperfections only (X21). The legacy-die TL07x/TL08x C-grade rows, the same
		// numbers as the TL071CP/TL072CP/TL082CP record's. The bare ids and the C-suffixed ids
		// name no grade other than C and take that column, the widest MAX (the AC, BC, I and M
		// columns print tighter VOS figures; IB and IOS TYP and MAX are the same). TL081 is the
		// TL08x single on the SLOS081O sheet, the same C column.
		partIds: ["TL071", "TL071CN", "TL072", "TL072C", "TL072CN", "TL072D", "TL081", "TL082"],
		...TL07XC_SWING,
		...printedInputRows({
			document:
				"TL072/datasheets/tl072.pdf (TI SLOS080W, rev Jul 2025); TL082/TL081: TL082/datasheets/tl082.pdf (TI SLOS081O, " +
				"rev Sep 2025), 5.8 p14, the same numbers under 'TL08xC'",
			conditions:
				"5.8 p15, Electrical Characteristics (DC) for TL07xC, TL07xAC, TL07xBC, TL07xI, TL07xM, VS = +-15V, TA = 25C, " +
				"VO = 0 V, the legacy-die table (the TL07xH table prints +- on the same rows and is a different id), TL07xC rows",
			bias: {
				typAmps: 65e-12,
				maxAmps: 200e-12,
				row: "'IB | Input bias current | TL07xC, TL07xAC, TL07xBC, TL07xI TYP 65 MAX 200 | pA'",
			},
			offsetVoltage: {
				maxVolts: 10e-3,
				row: "'VOS | Input offset voltage | RS = 50 Ohm | TL07xC TYP 3 MAX 10 | mV'",
			},
			offsetCurrent: {
				maxAmps: 100e-12,
				row: "'IOS | Input offset current | TL07xC TYP 5 MAX 100 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p29 7.2 Functional Block Diagram (TL082: p24) draws the input pair with MOSFET-style symbols whose arrows " +
				"disagree with the wiring, so no channel polarity is decidable; the legacy-die table prints no sign and no " +
				"note or prose states a bias direction.",
		}),
	},
	{
		// Input imperfections (X21) and gain-bandwidth, TL07x orderable-id fill (2026-11-27). The I
		// grade: same IB and IOS as the C grade, a tighter MAX VOS; every id is a P/N/D package,
		// 'all other devices' for GBW.
		partIds: ["TL072IP", "TL071IP", "TL071ID", "TL072ID", "TL074IN", "TL074ID"],
		...printedInputRows({
			document:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025)",
			conditions:
				"5.8 p15, Electrical Characteristics (DC) for TL07xC, TL07xAC, TL07xBC, TL07xI, TL07xM, VS = +-15V, TA = 25C, " +
				"VO = 0 V, the legacy-die table, TL07xI rows (the -IP/-ID/-IN orderables are the I grade)",
			bias: {
				typAmps: 65e-12,
				maxAmps: 200e-12,
				row: "'IB | Input bias current | TL07xC, TL07xAC, TL07xBC, TL07xI TYP 65 MAX 200 | pA'",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'VOS | Input offset voltage | RS = 50 Ohm | TL07xI TYP 3 MAX 6 | mV'",
			},
			offsetCurrent: {
				maxAmps: 100e-12,
				row: "'IOS | Input offset current | TL07xAC, TL07xBC, TL07xI TYP 5 MAX 100 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p29 7.2 Functional Block Diagram draws the input pair with MOSFET-style symbols whose arrows disagree with " +
				"the wiring, so no channel polarity is decidable; the legacy-die table prints no sign and no note or prose " +
				"states a bias direction.",
		}),
		gainBandwidthHz: {
			value: 5.25e6,
			basis: "datasheet",
			source:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025) " +
				"5.8 p15, VS=+-15V, TA=25C: 'GBW | Gain-bandwidth product | All other devices | TYP 5.25 | MHz' (the row " +
				"'All NS and PS packages; All TL07xM devices' is TYP 3). The ids are PDIP and SOIC orderables: neither an " +
				"NS/PS package nor an M device, so the 'all other devices' row applies.",
		},
	},
	{
		// TL07x orderable-id fill (2026-11-27). The AC grade: VOS MAX 6 mV, and the
		// 'TL07xAC, TL07xBC, TL07xI' IOS row; IB is the one 65/200 pA row every non-M grade
		// shares. Every id is a P/N/D package, 'all other devices' for GBW.
		partIds: ["TL074ACN", "TL074ACD", "TL072ACP", "TL072ACD", "TL071ACP", "TL071ACD"],
		...printedInputRows({
			document:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025)",
			conditions:
				"5.8 p15, Electrical Characteristics (DC) for TL07xC, TL07xAC, TL07xBC, TL07xI, TL07xM, VS = +-15V, TA = 25C, " +
				"VO = 0 V, the legacy-die table (the TL07xH table prints +- on the same rows and is a different id): the " +
				"-ACP/-ACD/-ACN orderables are the AC grade",
			bias: {
				typAmps: 65e-12,
				maxAmps: 200e-12,
				row: "'IB | Input bias current | TL07xC, TL07xAC, TL07xBC, TL07xI TYP 65 MAX 200 | pA'",
			},
			offsetVoltage: {
				maxVolts: 6e-3,
				row: "'VOS | Input offset voltage | RS = 50 Ohm | TL07xAC TYP 3 MAX 6 | mV'",
			},
			offsetCurrent: {
				maxAmps: 100e-12,
				row: "'IOS | Input offset current | TL07xAC, TL07xBC, TL07xI TYP 5 MAX 100 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p29 7.2 Functional Block Diagram draws the input pair with MOSFET-style symbols whose arrows disagree with " +
				"the wiring, so no channel polarity is decidable; the legacy-die table prints no sign and no note or prose " +
				"states a bias direction.",
		}),
		gainBandwidthHz: {
			value: 5.25e6,
			basis: "datasheet",
			source:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025) " +
				"5.8 p15, VS=+-15V, TA=25C: 'GBW | Gain-bandwidth product | All other devices | TYP 5.25 | MHz' (the row " +
				"'All NS and PS packages; All TL07xM devices' is TYP 3). The ids are PDIP and SOIC orderables: neither an " +
				"NS/PS package nor an M device, so the 'all other devices' row applies.",
		},
	},
	{
		// TL07x orderable-id fill (2026-11-27). The BC grade: VOS MAX 3 mV, and the
		// 'TL07xAC, TL07xBC, TL07xI' IOS row; IB is the one 65/200 pA row every non-M grade
		// shares. Every id is a P/N/D package, 'all other devices' for GBW.
		partIds: ["TL074BCN", "TL074BCD", "TL072BCP", "TL072BCD", "TL071BCP", "TL071BCD"],
		...printedInputRows({
			document:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025)",
			conditions:
				"5.8 p15, Electrical Characteristics (DC) for TL07xC, TL07xAC, TL07xBC, TL07xI, TL07xM, VS = +-15V, TA = 25C, " +
				"VO = 0 V, the legacy-die table (the TL07xH table prints +- on the same rows and is a different id): the " +
				"-BCP/-BCD/-BCN orderables are the BC grade",
			bias: {
				typAmps: 65e-12,
				maxAmps: 200e-12,
				row: "'IB | Input bias current | TL07xC, TL07xAC, TL07xBC, TL07xI TYP 65 MAX 200 | pA'",
			},
			offsetVoltage: {
				maxVolts: 3e-3,
				row: "'VOS | Input offset voltage | RS = 50 Ohm | TL07xBC TYP 2 MAX 3 | mV'",
			},
			offsetCurrent: {
				maxAmps: 100e-12,
				row: "'IOS | Input offset current | TL07xAC, TL07xBC, TL07xI TYP 5 MAX 100 | pA'",
			},
			direction: "unsigned",
			directionSource:
				"p29 7.2 Functional Block Diagram draws the input pair with MOSFET-style symbols whose arrows disagree with " +
				"the wiring, so no channel polarity is decidable; the legacy-die table prints no sign and no note or prose " +
				"states a bias direction.",
		}),
		gainBandwidthHz: {
			value: 5.25e6,
			basis: "datasheet",
			source:
				"TL072/datasheets/tl072.pdf and TL071/datasheets/tl071.pdf (byte-identical; TI SLOS080W, rev Jul 2025) " +
				"5.8 p15, VS=+-15V, TA=25C: 'GBW | Gain-bandwidth product | All other devices | TYP 5.25 | MHz' (the row " +
				"'All NS and PS packages; All TL07xM devices' is TYP 3). The ids are PDIP and SOIC orderables: neither an " +
				"NS/PS package nor an M device, so the 'all other devices' row applies.",
		},
	},
	{
		// TL06x sheet, same document as the TL061/TL062 record above: the TL064C column
		// prints a TYP unity-gain bandwidth of 1 MHz. TL074's 5.25 MHz is a different
		// part and is not borrowed. The bare TL064 and the two package orderables the
		// sheet lists (TL064CN PDIP-N, TL064CD SOIC-D) take the C column.
		partIds: ["TL064", "TL064CN", "TL064CD"],
		gainBandwidthHz: {
			value: 1e6,
			basis: "datasheet",
			source:
				"TL062/datasheets/tl062.pdf (TI SLOS078N, rev Aug 2023; the one document covers the TL061, TL062 and TL064) 6.7 p8, Electrical " +
				"Characteristics for TL06xC and TL06xxC (VCC+- = +-15 V, RL = 10 kOhm, TA = 25C): " +
				"'B1 | Unity-gain bandwidth | RL = 10 kOhm, TA = 25C | TYP 1 | MHz' in the " +
				"TL061C, TL062C, TL064C column.",
		},
	},
	{
		// Builders import round 3 (2026-12-22). GBW transcribed at its printed G = 100
		// measurement condition (the OPA604AP precedent). Input figures are partial by
		// print, not by omission of effort: the sheet prints an IB TYP and a Vos MAX
		// (stated below) but no IB MAX and no IOS MAX cell, so those two fields stay
		// absent rather than taking the TYP as a MAX. The output-swing pair stays
		// untyped under D4 (see `opampOutputSwingAbsent`). OPA2604AP (PDIP) and
		// OPA2604AU (SOIC) are the printed orderables in the Package Option Addendum.
		partIds: ["OPA2604", "OPA2604AP", "OPA2604AU"],
		inputBiasCurrentTypAmps: {
			value: 100e-12,
			basis: "datasheet",
			source:
				"Fetched manufacturer sheet (no vendored copy): TI OPA2604 SBOS006A " +
				"(September 2000, revised December 2015, via DigiKey media host) 6.5 " +
				"Electrical Characteristics (at TA = 25C, VS = +-15 V) p5: 'Input bias " +
				"current, VCM = 0 V: TYP 100 | pA' (MIN and MAX cells blank; footnote (1) " +
				"'Typical performance, measured fully warmed-up')",
		},
		inputOffsetVoltageMaxVolts: {
			value: 5e-3,
			basis: "datasheet",
			source:
				"Same TI SBOS006A sheet 6.5 p5: 'Input offset voltage: TYP +-1 MAX +-5 | " +
				"mV' (the MAX magnitude is recorded; no nominal offset voltage is stated, " +
				"its sign being per-unit)",
		},
		inputBiasDirection: {
			direction: "unsigned",
			basis: "datasheet",
			source:
				"Same TI SBOS006A sheet: every input figure is printed unsigned or with " +
				"+- (IB TYP 100 pA unsigned, IOS TYP +-4 pA); p1 Simplified Schematic and " +
				"p10 7.2 Functional Block Diagram draw only an op-amp symbol with the " +
				"Distortion Rejection Circuitry box and no input devices, and the text " +
				"says only 'FET-input' (pp1, 10) without channel or sign, so no direction " +
				"is a fact in this sheet.",
		},
		gainBandwidthHz: {
			value: 20e6,
			basis: "datasheet",
			source:
				"Same TI SBOS006A sheet 6.5 p5 (at TA = 25C, VS = +-15 V): 'Gain-bandwidth " +
				"product, G = 100: TYP 20 | MHz' (MIN/MAX blank; p1 Features: 'Wide " +
				"Gain-Bandwidth: 20 MHz'). The AOL row that sets the sections gain is on " +
				"the same table: 'Open-loop voltage gain, VO = +-10 V, RL = 1 kOhm: MIN 80 " +
				"TYP 100 | dB'. OPA2604AP and OPA2604AU are the PDIP and SOIC orderables " +
				"printed in the Package Option Addendum (p24).",
		},
	},
]);

/** Op-amp ids this catalog holds whose datasheet states no TYP gain-bandwidth figure, and why. */
export const opampGainBandwidthAbsent: ReadonlyArray<{
	readonly partIds: readonly string[];
	readonly reason: string;
}> = [
	{
		// Builders import (2026-12-21): the bare spellings the kit BOMs print. They ride the NE5532 and
		// LM1458 sections (the bare-'4558' precedent: identified, house sections, no figure of their own).
		partIds: ["5532", "1458", "RC1458"],
		reason:
			"'5532' and '1458' are generic names no datasheet owns (TI prints NE5532/SA5532 and LM1458/MC1458, " +
			"each maker its own sheet), so a bare number states no FIGURE; the 4558/4559/4580 verdict.",
	},
	{
		partIds: ["uPC4558C", "uPC4558G2", "uPC4558"],
		reason:
			"UPC4558/datasheets/renesas-upc258-upc4558.pdf (Renesas R03DS0145EJ0200 Rev 2.00) prints no gain-bandwidth " +
			"row: the p3 electrical characteristics list slew rate (1.0 V/us) and no GB/GBW/fT/B1. The p4 'AV vs. f' " +
			"graph reaches 0 dB near 1.5 MHz by eye, which is not a printed figure. The registry's 3 MHz has no " +
			"support in this sheet.",
	},
	{
		partIds: ["RC4558C", "4558", "4558D", "4558DD"],
		reason:
			"RC4558C is not an orderable printed in SLOS073H, and '4558' is a generic name no datasheet owns.",
	},
	{
		partIds: ["TL071", "TL071CN", "TL072", "TL072CN", "TL072D", "TL082"],
		reason:
			"The TL07x/TL08x GBW row splits on package and grade (TYP 3 MHz for NS/PS packages and M grades, TYP 5.25 " +
			"for all other devices). These ids do not state, or the datasheet does not print for them, which row " +
			"applies.",
	},
	{
		partIds: ["TL072C"],
		reason:
			"TL072/datasheets/tl072.pdf (TI SLOS080W, Sep 1978, rev Jul 2025) 5.8 DC (VS = +-15 V, TA = 25C, " +
			"VO = 0 V): the AOL row prints 'TL07xC MIN 25 TYP 200 V/mV', so the wave-5 sections entry carries " +
			"openLoopGain 200000; but the GBW row splits 'All NS and PS packages; All TL07xM devices TYP 3 MHz' " +
			"against 'All other devices TYP 5.25 MHz', and the bare TL072C id spans both (the TL072CP PDIP " +
			"orderable takes the 5.25 row; a TL072CPS would take the 3). No single figure applies.",
	},
	{
		partIds: ["LF353", "LF353N", "LF353M", "LM741", "UA741", "uA741", "TA7504S", "TA7504", "MC33178", "MC33178P", "MC33178D", "BA718", "LM741CN"],
		reason: "No vendored datasheet for these ids. LM741CN (wave 5) rests on the fetched TI LM741 SNOSC25D orderable table, which prints no GBW row.",
	},
	{
		partIds: ["CA1458", "CA1458E", "CA1458T"],
		reason:
			"The datasheet this file cites for open-loop gain (Harris File Number 531.2) is not vendored in the " +
			"artifacts library, so no GBW row can be quoted.",
	},
	{
		partIds: [
			"M5218A", "M5218L", "M5218P", "M5218FP", "M5218",
			"M5216AL", "M5216AP", "M5216AFP", "M5216A", "M5216L", "M5216P", "M5216FP", "M5216",
			"M5281AL", "M5281AP", "M5281AFP", "M5281A", "M5281L", "M5281P", "M5281FP", "M5281",
		],
		reason:
			"The vendored Mitsubishi sheet is the M5218AL/P/FP document; the plain M5218 L/P/FP, the bare 'A' and " +
			"'M5218' ids are not printed on it, and M5216/M5281 appear in no vendored datasheet.",
	},
	{
		partIds: ["M5223L", "M5223P", "M5223FP", "M5223"],
		reason:
			"M5223AL/datasheets/m5223al-page-2.png has no gain-bandwidth row; its 'Voltage Gain vs Frequency Response' " +
			"graph reaches 0 dB near 1 MHz at VCC=15 V and near 2 MHz at VCC=30 V by eye.",
	},
	{
		partIds: ["OP07"],
		reason: "The OP07 sheet's electrical characteristics apply to OP07C and OP07D only; the bare id has no column.",
	},
	{
		partIds: ["AD712"],
		reason:
			"ADI AD712 Rev. B SPECIFICATIONS (VS = +-15 V @ TA = +25C): the frequency row reads 'Small " +
			"Signal Bandwidth 3.0 MIN 4.0 TYP MHz' (J grade; 3.4/4.0 for the other grades) with no " +
			"closed-loop gain stated and the sheet never uses the term gain-bandwidth. Mapping an " +
			"unstated-gain small-signal bandwidth onto gainBandwidthHz is an interpretation, so no " +
			"figure is transcribed; the sections entry carries the citable AOL TYP 400 V/mV alone.",
	},
	{
		partIds: ["LM1458", "LM1458N"],
		reason:
			"LM1458/datasheets/lm1458.pdf (TI SNOSBU4D, Apr 1998, Rev. D Mar 2013, ex-National) prints " +
			"no gain-bandwidth, unity-gain-frequency or frequency-response spec row at all " +
			"(full-text search finds only the Features bullet 'No Frequency Compensation Required'). " +
			"Curves must not be read by eye, so no figure is transcribed; the sections entry carries " +
			"the citable AOL TYP 160 V/mV alone (same AOL-only shape as AD712).",
	},
	{
		partIds: ["LM308", "LM308N"],
		reason:
			"Fetched manufacturer sheet (no vendored copy): TI LM108/LM208/LM308 SNOSBS5A (May 2004, " +
			"rev Sept 2011, OBSOLETE) prints no gain-bandwidth or unity-gain row: only compensation " +
			"values and open-loop response graphs (Fig. 5/6 numbers are the LM101A-boosted application " +
			"circuit's, not the LM308's). The sections entry carries the citable AOL TYP 300 V/mV " +
			"alone (same AOL-only shape as AD712). LM308N is the National TL/H/7758 (Dec 1994) p7 " +
			"order number for the same die (N08E package, p10); the same sheet prints no GBW row.",
	},
	{
		partIds: ["UA741CP"],
		reason:
			"Fetched manufacturer sheet (no vendored copy): TI uA741 SLOS094H (Nov 1970, rev Feb 2026) " +
			"prints no gain-bandwidth or unity-gain row for uA741C (the switching tables print only " +
			"rise time 0.3 us TYP, 5% overshoot, SR 0.5 V/us). The sections entry carries the citable " +
			"AOL TYP 200 V/mV alone (same AOL-only shape as AD712).",
	},
	{
		partIds: ["TL022CP2", "AK4552VT", "AK4552", "AK4552VT13", "AK4552VT8"],
		reason: "Not an op-amp datasheet part: a converter or macro shell modelled with an op-amp section.",
	},
	{
		partIds: ["TL081"],
		reason:
			"Fetched manufacturer sheet (no vendored copy): TI TL08xx SLOS081O (Feb 1977, rev " +
				"Sept 2025) splits the GBW row 'All NS and PS packages; All TL08xM devices TYP 3 MHz' " +
				"against 'All other devices TYP 5.25 MHz', and the bare TL081 id states no package or " +
				"grade (same verdict as TL072C). The sections entry carries the citable TL08xC AOL " +
				"TYP 200 V/mV (VO = 0 V).",
	},
	{
		partIds: ["CA3130EZ", "CA3130"],
		reason:
			"Fetched manufacturer sheet (no vendored copy): Renesas CA3130/CA3130A FN817 Rev 6.00 " +
				"(Aug 2005) prints no single GBW: 'Open Loop Unity Gain Crossover Frequency fT: CC = 0: " +
				"15 MHz; CC = 47pF: 4 MHz' (For Unity Gain Stability >=47pF Required) -- the figure " +
				"depends on the pedal's external compensation network, so no transcription applies. " +
				"The sections entry carries the citable Table-1 (V+ = 15 V, V- = 0 V) AOL TYP 320 kV/V " +
				"(VO = 10VP-P, RL = 2 kOhm); the +5 V typical table's 100 kV/V is disclosed and not used.",
	},
	{
		partIds: ["LM301AN"],
		reason:
			"Fetched manufacturer sheet (no vendored copy): ON Semi LM301A/LM201A LM301A/D Rev. 12 " +
				"(July 2025) prints no gain-bandwidth, unity-gain or crossover row (full-text search " +
				"finds none; only the Open-Loop Frequency Response graph). LM301AN is the PDIP-8 " +
				"orderable in its orderables table. The sections entry carries the citable AV TYP 160 " +
				"V/mV alone (same AOL-only shape as LM308).",
	},
	{
		partIds: ["4559", "JRC4559"],
		reason:
			"'4559' is a generic name no datasheet owns (the Mojo Rook transcriber's number-portion " +
				"reading; no 4559-family sheet cited -- same verdict as bare 4558). The sections entry " +
				"carries the house 100000, disclosed as unsourced (TL062/LM741-single precedent).",
	},
	{
		partIds: ["4580", "RC4580"],
		reason:
			"'4580' is a generic name no datasheet owns (the Azusa Driver transcriber's number-portion " +
				"reading; the only 4580-family sheet is the NJM4580 one the JRC4580 entry rides -- same " +
				"verdict as bare 4558). It rides that entry's sections (AOL TYP 110 dB) with no GBW " +
				"figure of its own.",
	},
];

/** Op-amp ids this catalog holds that state no output-swing pair, and why. */
export const opampOutputSwingAbsent: ReadonlyArray<{
	readonly partIds: readonly string[];
	readonly reason: string;
}> = [
	{
		// Builders import (2026-12-21): the bare spellings the kit BOMs print. They ride the NE5532 and
		// LM1458 sections (the bare-'4558' precedent: identified, house sections, no figure of their own).
		partIds: ["5532", "1458", "RC1458"],
		reason:
			"'5532' and '1458' are generic names no datasheet owns (TI prints NE5532/SA5532 and LM1458/MC1458, " +
			"each maker its own sheet), so a bare number states no FIGURE; the 4558/4559/4580 verdict.",
	},
	{
		partIds: ["OP07"],
		reason:
			"The OP07 sheet's electrical characteristics apply to OP07C and OP07D only (footnote 1); the bare id has no column.",
	},
	{
		partIds: ["MC33178", "MC33178P", "MC33178D"],
		reason:
			"No MC33178 datasheet is vendored. The registry's 1.1 V (15 - 13.9, onsemi MC33178-D at +-15 V, RL = 2 kOhm) " +
			"is carried from a citation and was never re-read here, which does not meet the printed-TYP-only rule.",
	},
	{
		partIds: ["MC33172", "MC33172P", "MC33172PG", "MC33172D", "MC33172DG", "MC33172DR2G"],
		reason:
			"parts/op-amps/MC33172/sources/onsemi-mc33172-datasheet.pdf (onsemi MC33171/D Rev. 14, July 2025) DC table " +
			"p3 (VCC = +15 V, VEE = -15 V, RL = 10 kOhm, TA = +25 C) prints 'Output Voltage Swing | VOH: MIN 13.6 | TYP " +
			"14.2 | V' and 'VOL: TYP -14.2 | MAX -13.6 | V', plus the +5 V rows. The pair is deliberately NOT typed " +
			"(owner decision D4, 2026-10-17): every figure is printed at +-15 V and almost every pedal runs at 9 V, and " +
			"typing them would move corpus packets on a supply translation that has one held-out data point.",
	},
	{
		partIds: [
			"RC4558", "RC4558P", "RC4558D",
			"uPC4558C", "uPC4558G2", "uPC4558",
			"TL072IP",
			"NE5534", "NJM5534", "NJM5534D", "NJM5534M", "JRC5534",
			"LM358", "LM358N", "LM358P",
		],
		reason:
			"A printed swing row exists in the vendored sheet (RC4558 SLOS073H 5.5 p6; uPC4558 R03DS0145EJ0200 p3, two tables and the sheet does not say which a " +
			"bare id belongs to; TL072IP, the I grade (SLOS080W 5.8); NE5534 SLOS070D 7.5 p5, peak-to-peak, constant 2.0 V a side at +-15 " +
			"V and +-18 V; LM358 SLOS068AB 5.7 p10, asymmetric and printed at 5 V and 30 V only) and is deliberately NOT typed: " +
			"owner decision D4, 2026-10-17 (lifted on 2026-12-19 for the NJM4558/JRC4558 and TL07x/TL08x C-grade records only). Every one is printed at +-15 V or more and almost every pedal runs at 9 V; typing " +
			"them would move about 25 corpus packets on a translation that has one held-out data point.",
	},
	{
		partIds: ["RC4558C", "4558", "4558D", "4558DD"],
		reason: "RC4558C is not an orderable printed in SLOS073H and '4558' is a generic name no datasheet owns.",
	},
	{
		partIds: ["NE5532", "NE5532P", "NE5532D"],
		reason: "TI SLOS075K (Dec 2025) removed the output-swing row; its revision history says so.",
	},
	{
		partIds: ["LF353", "LF353N", "LF353M", "LM741", "UA741", "uA741", "TA7504S", "TA7504", "BA718", "CA1458", "CA1458E", "CA1458T", "LM741CN"],
		reason: "No vendored datasheet for these ids. LM741CN (wave 5) carries the entry's house gain; the swing pair stays absent per the D4 freeze.",
	},
	{
		partIds: ["AD712", "LF347", "LF347N", "LF351", "LF351N", "L272", "L272M", "L272D", "TL074", "TL074CN", "TL074CD"],
		reason:
			"Wave-2 fills: the sections entries carry the citable AOL TYP and the GBW rows (all but " +
			"AD712) the product; the output-swing pair is deliberately NOT typed (owner decision D4, " +
			"2026-10-17, upheld for this wave). Printed swing rows exist (LF347 VOM +-12/+-13.5 at " +
			"RL = 10 kOhm; LF351 VO +-12/+-13.5; TL074 VOM rows) and are left untyped for the same " +
			"supply-translation reason as the 2026-10-17 list.",
	},
	{
		partIds: ["JRC4580D", "JRC4580", "NJM4580D", "NJM4580", "OPA2134", "OPA2134PA", "LM1458", "LM1458N"],
		reason:
			"Wave-3 fills: the sections entries carry the citable AOL TYP (NJM4580 110 dB, OPA2134 " +
			"120 dB, LM1458 160 V/mV) and the GBW rows (all but LM1458/N) the product; the " +
			"output-swing pair is deliberately NOT typed (owner decision D4, 2026-10-17, upheld " +
			"for this wave). Printed swing rows exist (NJM4580 VOM +-12/+-14 and +-10/+-13; OPA2134 " +
			"VO -14.5/+13.8 at RL = 10 kOhm and -13.8/+13.5 at RL = 2 kOhm; LM1458 VO +-12/+-13.5) " +
			"and are left untyped for the same supply-translation reason as the 2026-10-17 list.",
	},
	{
		partIds: ["LM308", "LM308N", "LM324", "LM324N", "UA741CP", "TLC2262", "MC33174"],
		reason:
			"Wave-4 fills: the sections entries carry the citable AOL TYP (LM308 300 V/mV, LM324 " +
			"100 V/mV, UA741CP 200 V/mV, TLC2262 200 V/mV C-grade, MC33174 500 V/mV) and the GBW rows " +
			"(LM324 1.2 MHz, TLC2262 0.73 MHz, MC33174 1.8 MHz; LM308/UA741CP print none) the product; " +
			"the output-swing pair is deliberately NOT typed (owner decision D4, 2026-10-17, upheld " +
			"for this wave). Printed swing rows exist (LM308 VOM +-13/+-14 at RL = 10 kOhm; UA741CP " +
			"VOM +-10/+-14.8 at RL = 2 kOhm; TLC2262C VO 1-4 V at VDD = 5 V; MC33174 VOH/VOL rows) " +
			"and are left untyped for the same supply-translation reason as the 2026-10-17 list.",
	},
	{
		partIds: ["OPA1678", "OPA134PA", "OPA604AP"],
		reason:
			"Wave-5 fills: the sections entries carry the citable AOL TYP (TL072C 200 V/mV C-grade, " +
			"OPA1678 114 dB, OPA134PA 120 dB, OPA604AP 100 dB) and the GBW rows (OPA1678 16 MHz, " +
			"OPA134PA 8 MHz, OPA604AP 20 MHz at G = 100; TL072C prints no single GBW figure) the " +
			"product; the output-swing pair is deliberately NOT typed (owner decision D4, 2026-10-17, " +
			"upheld for this wave). Printed swing rows exist (TL072C VOM rows; OPA1678 VO (V-)+0.8 to " +
			"(V+)-0.8; OPA134PA VO -13.8/+13.5 at RL = 2 kOhm; OPA604 output rows) and are left untyped " +
			"for the same supply-translation reason as the 2026-10-17 list.",
	},
	{
		partIds: [
			"M5218AL", "M5218AP", "M5218AFP", "M5218A", "M5218L", "M5218P", "M5218FP", "M5218",
			"M5216AL", "M5216AP", "M5216AFP", "M5216A", "M5216L", "M5216P", "M5216FP", "M5216",
			"M5281AL", "M5281AP", "M5281AFP", "M5281A", "M5281L", "M5281P", "M5281FP", "M5281",
			"M5223L", "M5223P", "M5223FP", "M5223",
		],
		reason:
			"The vendored Mitsubishi sheets are image-only or package drawings; no swing row was read, and none is claimed.",
	},
	{
		partIds: ["TL022CP2", "AK4552VT", "AK4552", "AK4552VT13", "AK4552VT8"],
		reason: "Not an op-amp datasheet part: a converter or macro shell modelled with an op-amp section.",
	},
	{
		// Builders import round 3 (2026-12-22).
		partIds: ["OPA2604", "OPA2604AP", "OPA2604AU"],
		reason:
			"Fetched manufacturer sheet (no vendored copy): TI OPA2604 SBOS006A 6.5 p5 " +
			"(at TA = 25C, VS = +-15 V) prints 'Voltage output, RL = 600 Ohm: MIN +-11 " +
			"TYP +-12 | V' (a +-12 TYP is 3.0 V a side at +-15 V); the pair is " +
			"deliberately NOT typed (owner decision D4, 2026-10-17, lifted only for the " +
			"NJM4558/JRC4558 and TL07x/TL08x C-grade records): every printed figure is " +
			"at +-15 V and almost every pedal runs at 9 V, and typing it would move " +
			"corpus packets on a supply translation that has one held-out data point.",
	},
];

/**
 * Op-amp ids this catalog holds that carry no nominal input bias current, and why. An id is here
 * when no datasheet row was read for it, when its datasheet prints no TYP bias figure, when the
 * datasheet prints no input-stage direction or prints a +- figure (a record then states the
 * magnitudes with direction `unsigned` instead, and the id is NOT listed here), or when the id is
 * not a part a datasheet owns. The reason says which; a bias current is never guessed.
 */
export const opampInputBiasAbsent: ReadonlyArray<{
	readonly partIds: readonly string[];
	readonly reason: string;
}> = [
	{
		// Builders import (2026-12-21): the bare spellings the kit BOMs print. They ride the NE5532 and
		// LM1458 sections (the bare-'4558' precedent: identified, house sections, no figure of their own).
		partIds: ["5532", "1458", "RC1458"],
		reason:
			"'5532' and '1458' are generic names no datasheet owns (TI prints NE5532/SA5532 and LM1458/MC1458, " +
			"each maker its own sheet), so a bare number states no FIGURE; the 4558/4559/4580 verdict.",
	},
	{
		partIds: ["RC4558C", "4558", "4558D", "4558DD", "4559", "JRC4559", "4580", "RC4580"],
		reason:
			"Generic names no datasheet owns, and RC4558C is not an orderable printed in SLOS073H. The 4558 family does " +
			"not agree on one figure: the NJM4558 sheet prints IB TYP 25 nA, the uPC4558 sheet 60 nA and the TI RC4558 " +
			"sheet 80 nA, so a bare '4558' has no single bias current to state (the gain-bandwidth list's verdict, and " +
			"likewise for 4559 and 4580).",
	},
	{
		partIds: [
			"M5218A", "M5218L", "M5218P", "M5218FP", "M5218",
			"M5216AL", "M5216AP", "M5216AFP", "M5216A", "M5216L", "M5216P", "M5216FP", "M5216",
			"M5281AL", "M5281AP", "M5281AFP", "M5281A", "M5281L", "M5281P", "M5281FP", "M5281",
		],
		reason:
			"The vendored Mitsubishi sheet is the M5218AL/P/FP document, whose table is stated on that record; the plain " +
			"M5218 L/P/FP, the bare 'A' and 'M5218' ids are not printed on it, and M5216/M5281 appear in no vendored " +
			"datasheet. (Even there the sheet prints no TYP bias current, so no nominal would be stamped.)",
	},
	{
		partIds: ["M5223L", "M5223P", "M5223FP", "M5223"],
		reason:
			"M5223AL/datasheets/m5223al-page-2.png is a 108-ppi 1-bit scan whose bias, offset-current and condition digits " +
			"are degraded (the IIO TYP and first MAX digit are the same broken glyph, 5 or 6; the IIB TYP first digit reads 3 " +
			"but 8 is not excluded; the condition 'VCM=?.5V' and the header's '+5V' contradict the same table's VOH and " +
			"VCM maxima). A figure that cannot be read is not transcribed. The p1 block diagram and the p4 text describe a " +
			"PNP input stage, but with no legible TYP there is nothing to sign.",
	},
	{
		partIds: ["OP07", "OP07CP", "OP07DP", "OP07DN"],
		reason:
			"OP07/datasheets/op07-ti.pdf (TI SLOS099H) 6.5 p5 prints every bias and offset figure with +- and draws an " +
			"'Input Bias Cancellation' block between the bases (7.2 p7), so no net direction is a fact and no nominal " +
			"current is stamped. The C and D grades also split the cells: OP07C prints IB TYP +-1.8 nA with no MAX, OP07D " +
			"prints MAX +-12 nA with no TYP, and the shared record cannot carry both. The bare OP07 id names no column.",
	},
	{
		partIds: ["LM833N"],
		reason:
			"The LM833N/NOPB sheet (TI LM833-N SNOSBD8E) is a fetched manufacturer sheet with no vendored copy, and its " +
			"bias rows were not read in this change; the vendored LM833 sheet is a different document with its own " +
			"figures, which an alias must not borrow.",
	},
	{
		partIds: ["LF353", "LF353N", "LF353M", "LM741", "LM741CN", "uA741", "UA741CP", "TA7504S", "TA7504", "MC33178", "MC33178P", "MC33178D", "BA718"],
		reason:
			"No vendored datasheet for these ids (the LM741, uA741 and UA741CP gain rows rest on a fetched TI sheet whose " +
			"bias rows were not read in this change). A bias current is never quoted from memory.",
	},
	{
		partIds: ["CA1458", "CA1458E", "CA1458T"],
		reason:
			"The datasheet this file cites for open-loop gain (Harris File Number 531.2) is not vendored in the artifacts " +
			"library, so no bias row can be quoted.",
	},
	{
		partIds: [
			"LM324", "LM324N", "MC33174", "MC1458P", "CA3240EZ", "TLC2262", "TLC2262C", "OPA1678", "OPA604AP", "AD712",
			"LF347", "LF347N", "LF351", "LF351N", "L272", "L272M", "L272D", "LM308", "LM308N", "LM301AN", "CA3130EZ", "CA3130",
		],
		reason:
			"Each id's gain-bandwidth or open-loop-gain row rests on a fetched manufacturer sheet with no vendored " +
			"copy, and the bias, offset-voltage and offset-current rows of those sheets were not read in this change. A " +
			"bias current is never quoted from memory; reading each sheet (and its input-stage polarity) is the step " +
			"that would move an id off this list.",
	},
	{
		partIds: ["TL022CP2", "AK4552VT", "AK4552", "AK4552VT13", "AK4552VT8"],
		reason: "Not an op-amp datasheet part: a converter or macro shell modelled with an op-amp section.",
	},
];
