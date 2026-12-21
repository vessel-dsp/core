// Isolated DC-DC converter registry data: the printed output rails by exact part id.
//
// **Rails, not a switching model.** A module such as the Traco TEC 2-0923 turns the pedal's
// 9 V into a split +/-15 V supply; the compiler stamps its two outputs as two voltage-source
// sections against the module's Common pin, exactly as a fixed regulator stamps one. The
// input pins draw nothing in the model (the module's efficiency and input current are not
// stamped), so the 9 V rail is not loaded by it.
//
// `positiveVolts` and `negativeVolts` are the nominal outputs as the sheet prints them,
// both MAGNITUDES: the negative rail is lowered as a source from Common to -Vout of
// `negativeVolts`, so no signed value is ever stamped (the signed-volts trap the -15 V
// regulator row documents does not arise). `sourceOhms` is the supply convention, not a
// part figure: the Traco sheets print load regulation as a MAX percentage (1% max, 0-100%
// load) and no output impedance, so the 1 ohm every supply stamp carries is assumed and
// marked here as such.

import { definePartData, type PartDataEntry } from "./loader";

const SUPPLY_OHMS_SOURCE =
	"SUPPLY_SOURCE_OHMS convention (device-laws.ts): 1 ohm series source impedance, not a measured part figure";
const SUPPLY_OHMS_DERIVATION =
	"ASSUMED: the Traco TEC sheets print no output impedance (load regulation is '1% max.' per output, 0-100% " +
	"load, a limit), so the module repeats the 1 ohm convention every supply stamp carries.";

function tracoRow(
	partId: string,
	document: string,
	row: string,
	volts: number,
): PartDataEntry {
	return {
		partIds: [partId],
		class: "power-converter",
		params: {
			positiveVolts: {
				value: volts,
				basis: "datasheet",
				source: `${document}, Models table 'Output 1 Vnom / Output 2 Vnom': '${row}'`,
			},
			negativeVolts: {
				value: volts,
				basis: "datasheet",
				source:
					`${document}, Models table 'Output 1 Vnom / Output 2 Vnom': '${row}' ` +
					`(Output 2 printed as -${volts} VDC; stored as its magnitude below Common)`,
			},
			sourceOhms: {
				value: 1,
				basis: "derived",
				source: SUPPLY_OHMS_SOURCE,
				derivation: SUPPLY_OHMS_DERIVATION,
			},
		},
	};
}

const TEC2 =
	"Traco Power TEC 2 Series datasheet (tracopower.com/sites/default/files/products/datasheets/tec2_datasheet.pdf, " +
	"Rev. October 8, 2026)";
const TEC3 =
	"Traco Power TEC 3 Series datasheet (tracopower.com/sites/default/files/products/datasheets/tec3_datasheet.pdf, " +
	"Rev. October 8, 2026)";

export const powerConverterRegistryRecords: readonly PartDataEntry[] = definePartData([
	tracoRow("TEC 2-0923", TEC2, "TEC 2-0923 +15 VDC 67 mA -15 VDC 67 mA 84 %", 15),
	tracoRow("TEC 2-0922", TEC2, "TEC 2-0922 +12 VDC 83 mA -12 VDC 83 mA 85 %", 12),
	tracoRow("TEC 3-0923", TEC3, "TEC 3-0923 +15 VDC 100 mA -15 VDC 100 mA 82 %", 15),
]);
