// Charge-pump registry data: one switched-capacitor model per part family.
//
// **Loss and slope, not a rail.** Each record carries the numbers the per-circuit
// derivation reads: `sourceOhms` (the inverter's load-dependent slope -- output resistance at
// the datasheet's printed test condition) and `chargePumpLossVolts` (the fixed open-circuit
// shortfall below ideal inversion). The rail itself is derived per circuit from the input
// node (`pumpDerivation` in device-laws.ts: `-(inputVolts) - sign * chargePumpLossVolts`),
// so the entry's `volts: 0` stays an unused placeholder in `part-catalog.ts` code and is
// NOT a parameter here. The pin wiring (BOOST vs NC on pin 1, FBSD/SHDN variants) stays
// in code with the entry skeletons for the same reason the regulator wiring does.
//
// **A pump can also be wired as the datasheet's positive-voltage doubler**, and the
// derivation models that as one fixed section at `2 x VIN - VF(DA) - VF(DB)`. Its series
// impedance is a *different* printed figure from the inverter's -- printed for the doubler
// circuit, at its own condition -- so it is carried as `doublerSourceOhms`, present only
// where the family's own datasheet states one. A family without it gets no doubler
// derivation rather than borrowing the inverter's slope:
//   - ICL7660, ICL7660A (Intersil FN3072 p10), ICL7660S (Renesas FN3179 p10): 60 ohm at
//     V+ = 5 V, IOUT = 10 mA -- covered.
//   - TC1044S: DS21348A has no positive-doubling circuit at all -- not covered.
//   - LT1054: SLVS033G Figure 20 draws the doubler and prints only
//     `VOUT ~= 2VIN - (VL + 2VDiode)`, no doubler source impedance -- not covered.
//   - TC7662B, LTC1144: their datasheets could not be retrieved and read at this
//     change (403 / timeouts), so no figure is claimed -- not covered.
//   - MAX1044: Maxim 19-4667 Rev 3 (6/19) p10 draws the doubler (Figure 9) and says only that it
//     'has higher output impedances resulting from the use of a common charge-pump driver',
//     with no ohm figure, so the figure is DERIVED, not printed (see the MAX1044 record).
// 
// Provenance: transcribed at stage 1 from the datasheet rows the pre-registry entry
// comments quote (document, page, condition). Basis `datasheet` throughout: every value
// is a printed TYP row, and the MAX column the sheet prints alongside is quoted in the
// source so the choice is checkable.

import { definePartData, type PartDataEntry } from "./loader";

export const chargePumpRegistryRecords: readonly PartDataEntry[] = definePartData([
	{
		partIds: ["TC1044S", "TC1044SCPA", "TC1044SCOA", "TC1044SEPA", "TC1044SEOA", "TC1044SIJA", "TC1044SMJA"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 60,
				basis: "datasheet",
				source:
					"Microchip DS21348A (2001) p2 electrical characteristics: output resistance 60 TYP / " +
					"100 MAX ohm at IOUT = 20 mA, V+ = 5 V, COSC = 0, 25 C. The p4 worked example reads " +
					"'a nearly ideal voltage source in series with 70 ohm ... for -10 mA at +5 V, -4.3 V'.",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Microchip DS21348A p2: open-circuit conversion 99-99.9% at RL = infinity, so the loss " +
					"term is 0 and the rail is ideal inversion plus the series resistance.",
				derivation: undefined,
			},
		},
		note:
			"Ordering codes are DS21348A p1 printings (SCPA = commercial PDIP); bare 'TC1044' is not " +
			"printed there and is not covered. Pin 1 is BOOST here and NC on the ICL7660: the 8-pin " +
			"parts are NOT pin-identical.",
	},
	{
		partIds: ["ICL7660", "ICL7660CPA", "ICL7660CPAZ", "ICL7660CBA", "ICL7660CBAZ", "7660CPA", "7660CPAZ", "7660CBA", "7660CBAZ"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 55,
				basis: "datasheet",
				source:
					"Intersil FN3072 Rev 7.00 pp2-3 and Fig 7 curve slope, 55 ohm; the Thevenin model is an " +
					"ideal -V+ source in series with ROUT (p7 Fig 13B: 'the voltage source has a value of " +
					"-V+'), and the RO formula (p7: ~= 2*RSW + 1/(fPUMP*C1) + 4*ESR_C1 + ESR_C2, RSW ~23 " +
					"ohm at 25 C/5 V) reduces to the printed row at the test-circuit values. 100 MAX alongside.",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Intersil FN3072 p3: open-circuit conversion 97/99.9%, so the loss term is 0.",
				derivation: undefined,
			},
			doublerSourceOhms: {
				value: 60,
				basis: "datasheet",
				source:
					"Intersil FN3072 Rev 7.00 p10, 'Positive Voltage Doubling' (Figure 19): 'The source " +
					"impedance of the output (VOUT) will depend on the output current, but for V+ = 5V " +
					"and an output current of 10mA it will be approximately 60 ohm.' Printed as a " +
					"round number with no MAX column; the inverter's own row (55 TYP at 20 mA) is a " +
					"different figure for a different circuit, which is why this is its own parameter.",
				derivation: undefined,
			},
		},
		note:
			"Part ids are the datasheet title plus the p2 ordering table (CPA/CBA, Z = Pb-free) and the " +
			"package markings the same table prints. The S-suffixed codes live in the ICL7660S record " +
			"(FN3179), whose pin 1 is BOOST, not NC.",
	},
	{
		partIds: ["ICL7660A", "ICL7660ACPA", "ICL7660ACPAZ", "ICL7660ACBA", "ICL7660ACBAZ", "ICL7660AIBA", "ICL7660AIBAZ", "7660ACPA", "7660ACPAZ", "7660ACBA", "7660ACBAZ", "7660AIBA", "7660AIBAZ"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 60,
				basis: "datasheet",
				source:
					"Intersil FN3072 (same sheet as the ICL7660), A-model columns: supply 1.5-12.0 V, " +
					"output resistance 60 TYP / 100 MAX ohm at 20 mA, 25 C (p3 five-volt table; 120 max " +
					"0-70 C, 120 max -40-85 C).",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Intersil FN3072: open-circuit conversion 99/99.9%, so the loss term is 0.",
				derivation: undefined,
			},
			doublerSourceOhms: {
				value: 60,
				basis: "datasheet",
				source:
					"Intersil FN3072 Rev 7.00 p10, 'Positive Voltage Doubling' (Figure 19, which covers " +
					"the ICL7660A alongside the ICL7660): 'The source impedance of the output (VOUT) " +
					"will depend on the output current, but for V+ = 5V and an output current of 10mA " +
					"it will be approximately 60 ohm.' A printed round number with no MAX column; the " +
					"A-model's inverter row (60 TYP at 20 mA) is a different circuit's figure.",
				derivation: undefined,
			},
		},
	},
	{
		// Builders import (2026-12-21): bare 7660S joins as the top line of the printed marking
		// ('7660S CPAZ', FN3179 ordering table). Microchip's TC7660S and TI's TL7660 are other
		// makers' parts with their own sheets and are NOT carried by this spelling's evidence.
		partIds: ["ICL7660S", "ICL7660SCPA", "ICL7660SCPAZ", "7660SCPA", "7660SCPAZ", "7660S"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 60,
				basis: "datasheet",
				source:
					"Renesas FN3179 Rev 7.01 p3: output resistance 60 TYP / 100 MAX ohm at IOUT = 20 mA, " +
					"V+ = 5 V, OSC free-running, 25 C (120 max 0-70 C).",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Renesas FN3179 p3: open-circuit conversion 99/99.9% at RL = infinity, so the loss " +
					"term is 0.",
				derivation: undefined,
			},
			doublerSourceOhms: {
				value: 60,
				basis: "datasheet",
				source:
					"Renesas FN3179 Rev 7.01 p10, 'Positive Voltage Doubling' (Figure 18): 'The source " +
					"impedance of the output (VOUT) will depend on the output current, but for V+ = 5V " +
					"and an output current of 10mA it will be approximately 60 ohm.' A printed round " +
					"number with no MAX column; the inverter's own row (60 TYP at 20 mA, p3) is a " +
					"different circuit's figure even where the two happen to be equal.",
				derivation: undefined,
			},
		},
		note:
			"Part ids from the FN3179 ordering table (ICL7660SCPA marked 'no longer available', " +
			"ICL7660SCPAZ marking '7660S CPAZ'); the bare marking folds covered as printed-marking aliases.",
	},
	{
		partIds: ["TC7662B", "TC7662BCPA", "TC7662BEPA", "TC7662BCOA", "TC7662BEOA", "7662"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 65,
				basis: "datasheet",
				source:
					"Microchip DS20001469B pp3-4: output resistance 65 TYP / 100 MAX ohm at IOUT = 20 mA, " +
					"0-70 C, V+ = 5 V, OSC free-running (120 max -40-85 C).",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Microchip DS20001469B p4: open-circuit conversion 99/99.9% at RL = infinity, so the " +
					"loss term is 0.",
				derivation: undefined,
			},
		},
		note:
			"Bare '7662' is NOT printed in the document and is covered ONLY because " +
			"moogerfooger-mf-102 declares exactly that PartNumber on a charge-pump-inverter shell whose " +
			"declared roles fit the inverter use (V+ in, GND, negative out); without it the packet would " +
			"refuse. An explicit, documented exception to the sibling rule, not a precedent: the family " +
			"doc is authoritative for the 7662 function and pinout, and the shell carries its own role " +
			"evidence.",
	},
	{
		partIds: ["LT1054", "LT1054C", "LT1054CP", "LT1054CPE4", "LT1054I"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 10,
				basis: "datasheet",
				source:
					"TI SLVS033G p5: output resistance 10 TYP / 15 MAX ohm as the dVO/dIO slope from 10 to " +
					"100 mA (fn5).",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0.35,
				basis: "datasheet",
				source:
					"TI SLVS033G p5 + fn4: voltage loss VCC - |VO| 0.35 TYP / 0.55 MAX V at 10 mA (1.1/1.6 V " +
					"at 100 mA), device as inverter with pins 1, 6, 7 unconnected, CI = CO = 100 uF " +
					"tantalum. The slope resistance rides separately on sourceOhms.",
				derivation: undefined,
			},
		},
		note:
			"Not the 7660 pin order: pin 1 is FB/SD (shutdown/error-amp input) and pin 6 is VREF " +
			"(2.5 V reference output), so the part is footprint-compatible but not a drop-in substitute. " +
			"Shutdown (100 uA typ with FB/SD = 0 V, pp5, 12) is not modelled; normal operation assumed.",
	},
	{
		partIds: ["LTC1144", "LTC1144CN8", "LTC1144IN8", "LTC1144CS8", "LTC1144IS8"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 56,
				basis: "datasheet",
				source:
					"Linear Technology 1144fa p3: output resistance 56 TYP / 100 MAX ohm at V+ = 15 V, " +
					"IL = 20 mA, 10 kHz, 25 C (120/140 max full-temp; 90/250-300 at 5 V/3 mA/4 kHz).",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Linear Technology 1144fa p3: open-circuit conversion 97.0/99.9% at RL = infinity, so " +
					"the loss term is 0.",
				derivation: undefined,
			},
		},
		note:
			"No LV pin and no low-voltage mode split (supply 2-18 V). Shutdown (8 uA typ with SHDN = 0 V) " +
			"is not modelled; normal operation assumed.",
	},
	{
		partIds: ["MAX1044", "MAX1044CPA", "MAX1044CSA", "MAX1044EPA", "MAX1044ESA"],
		class: "charge-pump",
		params: {
			sourceOhms: {
				value: 65,
				basis: "datasheet",
				source:
					"Maxim 19-4667 Rev 1 p2 EC: output resistance 65 TYP / 100 MAX ohm at IL = 20 mA, " +
					"fOSC = 5 kHz, LV open, 25 C, V+ = 5 V, BOOST open (worked example p8: ~50 ohm typ at " +
					"5 V with 10 uF pump caps, -4.5 V out at 10 mA).",
				derivation: undefined,
			},
			chargePumpLossVolts: {
				value: 0,
				basis: "datasheet",
				source:
					"Maxim 19-4667 p2: open-circuit conversion 97.0/99.9% at RL = infinity, so the loss " +
					"term is 0.",
				derivation: undefined,
			},
			doublerSourceOhms: {
				value: 71,
				basis: "derived",
				source:
					"Maxim 19-4667 Rev 3 (6/19) p10, 'Positive Voltage Doubler' (Figure 9): the doubler 'has " +
					"higher output impedances resulting from the use of a common charge-pump driver', no " +
					"figure printed. The Intersil ICL7660 doubler figure is Intersil FN3072 Rev 7.00 p10: " +
					"60 ohm at V+ = 5 V, IOUT = 10 mA (see the ICL7660 record).",
				derivation:
					"The same 19-4667 table prints the inverter output resistance of both parts at IL = " +
					"20 mA, fOSC = 5 kHz, V+ = 5 V, 25 C: MAX1044 65 ohm TYP, ICL7660 55 ohm TYP. The ICL7660's " +
					"printed doubler figure (60 ohm) is scaled by that ratio: 60 x 65 / 55 = 70.9, " +
					"rounded to 71 ohm. An estimate: the sheet states no doubler figure for the MAX1044, " +
					"and the sheet says the doubler is higher than the inverter, so it is not a bound.",
			},
		},
		note:
			"Maxim's own ICL7660 rows (55/100 ohm) stay with the ICL7660 record. Bare 'MAX1044S' is not " +
			"printed and not covered.",
	},
]);
