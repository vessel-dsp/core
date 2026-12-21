// Audio transformer registry data: the turns ratio by exact part id.
//
// **Used only where the document is silent.** The transformer law takes its ratio from the
// document's own `Ratio` (or a typed impedance pair); a registry row supplies `turnsRatio`
// only for a transformer that names its part number and states no ratio, so a document's
// own ratio always wins (`device-laws.ts`, `case "transformer"`).
//
// The ratio is the maker's printed TURNS, primary over secondary: the law states
// V_primary = ratio * V_secondary, which is Np/Ns. The impedance columns give
// sqrt(Zp/Zs) instead, which differs from the turns quotient on these small EI-14 parts
// (42TL019: sqrt(10000/600) = 4.08 against 2000/390 = 5.13), and the turns are the
// quantity the law means. Winding DC resistance is printed per winding and the law holds
// one figure for every winding, so it is not carried here (the stamp stays ideal unless the
// document states its own `windingResistanceOhms`).
//
// Source: the Xicon 42TL series sheet as Mouser publishes it (Mouser Electronics catalog
// page, 'Date Revised: 6/23/06', SPECIFICATIONS table 'Mouser Stock No. | Impedance (ohm)
// Pri. Sec. | Resistance (ohm) Pri. Sec. | Turns Pri. Sec.'), fetched from a third-party
// mirror (https://www.ece.ucsb.edu/~ilan/Classes/ECE2A_F2010/Labs/Datasheets/Mouser%20TL002%20Audio%20XFMR.pdf);
// an original maker's sheet on a third-party host is still `datasheet` provenance. The kit
// BOMs print the bare stock number without the '-RC' suffix ('42TL019', '42TL-019'), which
// folds to the same id as the printed '42TL019' stem the table's '42TL019-RC' carries.
// The 42TM series, LT44, TY-141P and LM-NP-1001 are not on this sheet and have no row.

import { definePartData, type PartDataEntry } from "./loader";

const XICON =
	"Xicon 42TL series sheet (Mouser Electronics catalog page, Date Revised 6/23/06), SPECIFICATIONS " +
	"table 'Mouser Stock No. | Impedance (ohm) Pri. Sec. | Resistance (ohm) Pri. Sec. | Turns Pri. Sec.'";

function xiconRow(stock: string, row: string, primaryTurns: number, secondaryTurns: number): PartDataEntry {
	const ratio = primaryTurns / secondaryTurns;
	return {
		partIds: [stock, stock.replace(/-RC$/u, "")],
		class: "transformer",
		params: {
			turnsRatio: {
				value: Number(ratio.toPrecision(10)),
				basis: "derived",
				source: `${XICON}: '${row}'`,
				derivation:
					`Printed turns Pri. ${primaryTurns}, Sec. ${secondaryTurns}; the law's ratio is Np/Ns ` +
					`(V_primary = ratio * V_secondary): ${primaryTurns} / ${secondaryTurns} = ${ratio.toPrecision(10)}.`,
			},
		},
	};
}

export const transformerRegistryRecords: readonly PartDataEntry[] = definePartData([
	xiconRow("42TL019-RC", "42TL019-RC 10K 600 450 100 2000 390", 2000, 390),
	xiconRow("42TL002-RC", "42TL002-RC 10K 2K 500 200 2100 600", 2100, 600),
	xiconRow("42TL021-RC", "42TL021-RC 4K 600 148 64 1320 440", 1320, 440),
	xiconRow("42TL022-RC", "42TL022-RC 1.5K 600 125 55 930 540", 930, 540),
	xiconRow("42TL218-RC", "42TL218-RC 10K 10K 715 583 1840 1840", 1840, 1840),
]);
