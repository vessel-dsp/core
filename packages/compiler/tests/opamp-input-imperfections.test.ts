// The op-amp input bias currents and input offset voltage as typed, cited, per-part facts: how a datasheet row
// is validated when it loads, how its TYP figure and cited direction reach a stamp, how a `DeviceOverride` sets
// them, and how a part with no row lowers to a stamp byte-identical to one compiled before the fields existed.
//
// The parts here are fictional (`FIXTURE-IB-*`), so the contract is tested against a registry the test owns; the
// shipping table is checked structurally (sign follows the cited direction, unsigned and MAX-only rows stamp
// nothing), never as a membership snapshot of which parts have a row.

import { describe, expect, it } from "bun:test";
import { nonInvertingStage } from "../../runtime/tests/non-inverting-stage";
import { compile, emit } from "../src/index";
import {
	opampInputBiasAbsent,
	opampRegistryRecords,
	pedalPartCatalog,
	withDatasheetInputBias,
} from "../src/part-catalog";
import type { PartEntry, PartRegistry } from "../src/registry";
import { emptyRegistry, registryOpampInputBias } from "../src/registry";
import { defineOpampRecords, opampRecordStatesInputFigures, type OpampRegistryRecord } from "../src/registry-data/opamp";
import type { Program, Stamp } from "../src/types";

const cell = (value: number, source: string) => ({ value, basis: "datasheet" as const, source });
const typ = (value: number) => cell(value, `fixture.pdf p1, 25C: 'IIB | MIN - | TYP ${value} | MAX - | nA'`);
const max = (value: number) => cell(value, `fixture.pdf p1, 25C: 'IIB | MIN - | TYP - | MAX ${value} | nA'`);
const direction = (kind: "into-pin" | "out-of-pin" | "unsigned") => ({
	direction: kind,
	basis: "datasheet" as const,
	source: "fixture.pdf p2: the input pair as drawn",
});

const holder = (partIds: readonly string[]): PartEntry => ({
	partIds,
	declaredTypes: [],
	terminalRoleGroups: [],
	model: {
		kind: "sections",
		pinout: [null, null, null],
		sections: [
			{
				law: { kind: "ideal-opamp", railHigh: null, railLow: null, openLoopGain: 100000 },
				terminals: [0, 1, 2],
			},
		],
	},
});

const NPN_TYP = 2e-7;
const PNP_TYP = 8e-8;
const records = defineOpampRecords([
	{ partIds: ["FIXTURE-IB-NPN"], inputBiasCurrentTypAmps: typ(NPN_TYP), inputBiasDirection: direction("into-pin") },
	{
		partIds: ["FIXTURE-IB-PNP", "FIXTURE-IB-PNP-B"],
		inputBiasCurrentTypAmps: typ(PNP_TYP),
		inputBiasCurrentMaxAmps: max(5e-7),
		inputBiasDirection: direction("out-of-pin"),
	},
	{ partIds: ["FIXTURE-IB-UNSIGNED"], inputBiasCurrentTypAmps: typ(1e-11), inputBiasDirection: direction("unsigned") },
	{ partIds: ["FIXTURE-IB-MAXONLY"], inputBiasCurrentMaxAmps: max(5e-7), inputBiasDirection: direction("out-of-pin") },
]);
const entries = withDatasheetInputBias(
	[
		holder(["FIXTURE-IB-NPN"]),
		holder(["FIXTURE-IB-PNP", "FIXTURE-IB-PNP-B", "FIXTURE-IB-NONE"]),
		holder(["FIXTURE-IB-UNSIGNED"]),
		holder(["FIXTURE-IB-MAXONLY"]),
		holder(["FIXTURE-IB-ABSENT"]),
	],
	records,
	[{ partIds: ["FIXTURE-IB-ABSENT"], reason: "no datasheet row was read for this fixture id" }],
);
const registry: PartRegistry = { entries };

function opampStamps(program: Program): Array<Extract<Stamp, { kind: "ideal-opamp" }>> {
	return program.blocks.flatMap((block) =>
		block.kind === "mna"
			? block.stamps.filter((s): s is Extract<Stamp, { kind: "ideal-opamp" }> => s.kind === "ideal-opamp")
			: [],
	);
}
function build(options: Parameters<typeof nonInvertingStage>[0], reg: PartRegistry = registry) {
	const result = compile(nonInvertingStage(options), { registry: reg });
	if (result.status !== "ok") throw new Error(`stage did not compile: ${JSON.stringify(result).slice(0, 300)}`);
	return result;
}
const stage = { rfOhms: 9000, rgOhms: 1000 };
const asPackage = (partNumber: string) => nonInvertingStage({ ...stage, partNumber }).replace("kind: opamp", "kind: ic");
const override = (...parameters: ReadonlyArray<readonly [name: string, value: number]>) =>
	[
		"      DeviceOverride:",
		"        kind: measured",
		'        source: "bench"',
		'        method: "DMM"',
		'        date: "2026-11-17"',
		'        by: "Input Imperfection Tests"',
		"        parameters:",
		...parameters.flatMap(([name, value]) => [`          - name: ${name}`, `            value: ${value}`]),
	].join("\n");

describe("an op-amp record's input figures are validated as they load", () => {
	const base: OpampRegistryRecord = {
		partIds: ["FIXTURE-IB-V"],
		inputBiasCurrentTypAmps: typ(1e-7),
		inputBiasDirection: direction("out-of-pin"),
	};
	const loads = (record: OpampRegistryRecord) => () => defineOpampRecords([record]);

	it("accepts a record that states input figures and nothing else", () => {
		expect(loads(base)).not.toThrow();
		expect(opampRecordStatesInputFigures(base)).toBe(true);
	});

	it("refuses a bias current stated without its direction, and a direction with no current", () => {
		const { inputBiasDirection: _removed, ...noDirection } = base;
		expect(loads(noDirection)).toThrow("without its direction");
		const { inputBiasCurrentTypAmps: _typ, ...noCurrent } = base;
		expect(loads(noCurrent)).toThrow("no input bias current to sign");
	});

	it("refuses a signed value: the sign is the cited direction, never the magnitude", () => {
		expect(loads({ ...base, inputBiasCurrentTypAmps: typ(-1e-7) })).toThrow("must be positive");
		expect(loads({ ...base, inputBiasCurrentTypAmps: typ(0) })).toThrow("must be positive");
	});

	it("refuses a TYP above the printed MAX", () => {
		expect(loads({ ...base, inputBiasCurrentTypAmps: typ(6e-7), inputBiasCurrentMaxAmps: max(5e-7) })).toThrow(
			"exceeds the printed MAX",
		);
	});

	it("refuses a figure whose source does not quote the column it claims", () => {
		expect(loads({ ...base, inputBiasCurrentTypAmps: cell(1e-7, "fixture.pdf p1: 'IIB 100 nA'") })).toThrow("TYP column");
		expect(loads({ ...base, inputBiasCurrentMaxAmps: cell(5e-7, "fixture.pdf p1: 'IIB TYP 100'") })).toThrow("MAX column");
	});

	it("refuses a figure that is not a printed datasheet cell", () => {
		const derived = { ...typ(1e-7), basis: "derived" as const, derivation: "1e-7" };
		expect(loads({ ...base, inputBiasCurrentTypAmps: derived })).toThrow("basis");
	});

	it("refuses a direction that is not one of the three, or that cites no source", () => {
		expect(loads({ ...base, inputBiasDirection: { ...direction("out-of-pin"), source: "" } })).toThrow("source");
		expect(
			loads({ ...base, inputBiasDirection: { ...direction("out-of-pin"), direction: "sideways" as never } }),
		).toThrow("into-pin");
	});

	it("still refuses the same id on two records", () => {
		expect(() => defineOpampRecords([base, { ...base }])).toThrow("duplicate op-amp part id");
	});
});

describe("the catalog pass stamps the TYP figure signed by the cited direction", () => {
	it("stamps +TYP on both pins for an into-pin row and -TYP for an out-of-pin row", () => {
		const npn = registryOpampInputBias(registry, "FIXTURE-IB-NPN");
		expect(npn).toEqual({ plusAmps: NPN_TYP, minusAmps: NPN_TYP });
		for (const id of ["FIXTURE-IB-PNP", "FIXTURE-IB-PNP-B", "fixture-ib-pnp"]) {
			expect(registryOpampInputBias(registry, id)).toEqual({ plusAmps: -PNP_TYP, minusAmps: -PNP_TYP });
		}
	});

	it("stamps nothing for an unsigned row, a MAX-only row, an absent id, an id no row names or none at all", () => {
		for (const id of ["FIXTURE-IB-UNSIGNED", "FIXTURE-IB-MAXONLY", "FIXTURE-IB-ABSENT", "FIXTURE-IB-NONE", "NOT-IN-ANY"]) {
			expect(registryOpampInputBias(registry, id)).toBeNull();
		}
		expect(registryOpampInputBias(registry, null)).toBeNull();
		expect(registryOpampInputBias(emptyRegistry, "FIXTURE-IB-NPN")).toBeNull();
	});

	it("matches the id whole and case-folded, with no prefix, suffix or substring rule", () => {
		for (const id of ["FIXTURE-IB-NPN2", "XFIXTURE-IB-NPN", "FIXTURE-IB-", "FIXTURE-IB-NP"]) {
			expect(registryOpampInputBias(registry, id)).toBeNull();
		}
	});

	it("splits an entry whose ids have different rows, so no id changes behaviour except by gaining its own figure", () => {
		// FIXTURE-IB-PNP, -PNP-B and -NONE sat on one entry; the first two gained a figure, the third did not.
		const ids = (id: string) => entries.find((e) => e.partIds.includes(id))?.partIds;
		expect(ids("FIXTURE-IB-NONE")).toEqual(["FIXTURE-IB-NONE"]);
		expect(ids("FIXTURE-IB-PNP")).toEqual(["FIXTURE-IB-PNP", "FIXTURE-IB-PNP-B"]);
	});

	it("is loud: a record id no op-amp entry holds, an id both given a figure and absent, an in-place figure", () => {
		const one = [holder(["FIXTURE-IB-NPN"])];
		expect(() => withDatasheetInputBias(one, records, [])).toThrow("no op-amp entry holds");
		expect(() =>
			withDatasheetInputBias([holder(["FIXTURE-IB-NPN"])], [records[0] as OpampRegistryRecord], [
				{ partIds: ["FIXTURE-IB-NPN"], reason: "listed twice" },
			]),
		).toThrow("both given input-bias figures and listed absent");
		expect(() =>
			withDatasheetInputBias(
				[holder(["FIXTURE-IB-X"])],
				[],
				[{ partIds: ["FIXTURE-IB-X"], reason: "" }],
			),
		).toThrow("states no reason");
		const stated: PartEntry = {
			...holder(["FIXTURE-IB-NPN"]),
			model: {
				kind: "sections",
				pinout: [null, null, null],
				sections: [
					{
						law: { kind: "ideal-opamp", railHigh: null, railLow: null, openLoopGain: 1e5, inputBiasPlusAmps: 1e-7 },
						terminals: [0, 1, 2],
					},
				],
			},
		};
		expect(() => withDatasheetInputBias([stated], [records[0] as OpampRegistryRecord], [])).toThrow(
			"must come through the registry",
		);
	});
});

describe("the bias currents reach the stamp", () => {
	it("stamps the entry's signed TYP on a declared op-amp, and on every section of an expanded package", () => {
		const declared = opampStamps(build({ ...stage, partNumber: "FIXTURE-IB-PNP" }).program);
		expect(declared).toHaveLength(1);
		expect(declared[0]?.inputBiasPlusAmps).toBe(-PNP_TYP);
		expect(declared[0]?.inputBiasMinusAmps).toBe(-PNP_TYP);
		const result = compile(asPackage("FIXTURE-IB-NPN"), { registry });
		if (result.status !== "ok") throw new Error(`package did not compile: ${result.status}`);
		const sections = opampStamps(result.program);
		expect(sections).toHaveLength(1);
		expect(sections[0]?.inputBiasPlusAmps).toBe(NPN_TYP);
		expect(sections[0]?.inputBiasMinusAmps).toBe(NPN_TYP);
	});

	it("omits the fields, byte for byte, when no row states them: no part number, unknown, absent, unsigned, MAX-only", () => {
		const reference = emit(build(stage).program).text;
		for (const partNumber of ["FIXTURE-IB-NONE", "FIXTURE-IB-ABSENT", "FIXTURE-IB-UNSIGNED", "FIXTURE-IB-MAXONLY", "NOT-IN-ANY"]) {
			const program = build({ ...stage, partNumber }).program;
			for (const stamp of opampStamps(program)) {
				expect("inputBiasPlusAmps" in stamp).toBe(false);
				expect("inputBiasMinusAmps" in stamp).toBe(false);
				expect("inputOffsetVolts" in stamp).toBe(false);
			}
			expect(emit(program).text).toBe(reference);
		}
		expect(reference).not.toContain("inputBias");
		expect(reference).not.toContain("inputOffset");
	});

	it("never states a nominal offset voltage, whatever the part", () => {
		for (const partNumber of ["FIXTURE-IB-NPN", "FIXTURE-IB-PNP", "FIXTURE-IB-UNSIGNED"]) {
			for (const stamp of opampStamps(build({ ...stage, partNumber }).program)) {
				expect("inputOffsetVolts" in stamp).toBe(false);
			}
		}
	});
});

describe("a DeviceOverride sets the three parameters", () => {
	it("sets each on a declared op-amp, replacing the registry nominal and reporting it", () => {
		const result = build({
			...stage,
			partNumber: "FIXTURE-IB-PNP",
			extraProperties: override(
				["inputBiasPlusAmps", 1.5e-7],
				["inputBiasMinusAmps", 2.5e-7],
				["inputOffsetVolts", -0.002],
			),
		});
		const stamp = opampStamps(result.program)[0];
		expect(stamp?.inputBiasPlusAmps).toBe(1.5e-7);
		expect(stamp?.inputBiasMinusAmps).toBe(2.5e-7);
		expect(stamp?.inputOffsetVolts).toBe(-0.002);
		const notice = result.warnings.find((w) => w.code === "registry-override-applied");
		if (notice?.code !== "registry-override-applied") throw new Error("expected the override notice");
		expect(notice.items).toEqual([
			{ parameter: "inputBiasPlusAmps", overrideValue: 1.5e-7, registryValue: -PNP_TYP },
			{ parameter: "inputBiasMinusAmps", overrideValue: 2.5e-7, registryValue: -PNP_TYP },
			{ parameter: "inputOffsetVolts", overrideValue: -0.002, registryValue: null },
		]);
	});

	it("sets a part with no row, whose stamp then carries exactly the stated fields", () => {
		const stamp = opampStamps(
			build({ ...stage, partNumber: "FIXTURE-IB-NONE", extraProperties: override(["inputOffsetVolts", 0.003]) }).program,
		)[0];
		expect(stamp?.inputOffsetVolts).toBe(0.003);
		expect("inputBiasPlusAmps" in (stamp ?? {})).toBe(false);
	});

	it("an Ib = 0 override reproduces the program of a part with no row, byte for byte", () => {
		const reference = emit(build({ ...stage, partNumber: "FIXTURE-IB-NONE" }).program).text;
		const zeroed = build({
			...stage,
			partNumber: "FIXTURE-IB-PNP",
			extraProperties: override(["inputBiasPlusAmps", 0], ["inputBiasMinusAmps", 0], ["inputOffsetVolts", 0]),
		});
		expect(emit(zeroed.program).text).toBe(reference);
		// And without the override the same part really does carry a figure, so the equality is not vacuous.
		expect(emit(build({ ...stage, partNumber: "FIXTURE-IB-PNP" }).program).text).not.toBe(reference);
	});

	it("refuses a value that is not a finite number, by name", () => {
		const result = compile(
			nonInvertingStage({ ...stage, extraProperties: override(["inputBiasPlusAmps", Number.NaN]) }),
			{ registry },
		);
		expect(result.status).not.toBe("ok");
		expect(JSON.stringify(result)).toContain("inputBiasPlusAmps");
	});

	it("is not reachable on a part the registry expands into sections", () => {
		const result = compile(
			asPackage("FIXTURE-IB-NPN").replace(
				"      Description: \"Non-inverting op-amp stage, exact resistors.\"",
				`      Description: "x"\n${override(["inputBiasPlusAmps", 1e-7])}`,
			),
			{ registry },
		);
		expect(result.status).not.toBe("ok");
	});
});

describe("the shipping table's input figures are applied exactly", () => {
	const stating = opampRegistryRecords.filter(opampRecordStatesInputFigures);

	it("states input figures for some records, and the pass loaded without throwing", () => {
		// Structural, not a membership snapshot: it holds for whatever rows the table carries.
		expect(stating.length).toBeGreaterThan(0);
		expect(opampInputBiasAbsent.length).toBeGreaterThan(0);
	});

	it("answers every id of a stamping record with +/-TYP by its cited direction, and every other id with null", () => {
		for (const record of stating) {
			const direction = record.inputBiasDirection;
			const typAmps = record.inputBiasCurrentTypAmps?.value;
			for (const id of record.partIds) {
				const read = registryOpampInputBias(pedalPartCatalog, id);
				if (direction === undefined || typAmps === undefined || direction.direction === "unsigned") {
					expect(read, `${id} has no signed TYP and must stamp nothing`).toBeNull();
				} else {
					const signed = direction.direction === "into-pin" ? typAmps : -typAmps;
					expect(read).toEqual({ plusAmps: signed, minusAmps: signed });
				}
			}
		}
		for (const { partIds, reason } of opampInputBiasAbsent) {
			expect(reason.length).toBeGreaterThan(20);
			for (const id of partIds) expect(registryOpampInputBias(pedalPartCatalog, id)).toBeNull();
		}
	});

	it("gives a sibling nothing: an id no row names has no figure, whatever it resembles", () => {
		for (const record of stating) {
			for (const id of record.partIds) {
				expect(registryOpampInputBias(pedalPartCatalog, `${id}X`)).toBeNull();
				expect(registryOpampInputBias(pedalPartCatalog, `X${id}`)).toBeNull();
			}
		}
	});

	it("never lists an id both given figures and absent", () => {
		const given = new Set(stating.flatMap((record) => record.partIds.map((id) => id.toLowerCase())));
		for (const { partIds } of opampInputBiasAbsent) {
			for (const id of partIds) expect(given.has(id.toLowerCase())).toBe(false);
		}
	});

	it("cites every figure to the printed TYP or MAX column and every direction to the datasheet", () => {
		for (const record of stating) {
			expect(record.inputBiasDirection?.source.length ?? 0).toBeGreaterThan(40);
			for (const [name, column] of [
				["inputBiasCurrentTypAmps", "TYP"],
				["inputBiasCurrentMaxAmps", "MAX"],
				["inputOffsetVoltageMaxVolts", "MAX"],
				["inputOffsetCurrentMaxAmps", "MAX"],
			] as const) {
				const figure = record[name];
				if (figure === undefined) continue;
				expect(figure.basis).toBe("datasheet");
				expect(figure.source).toContain(column);
				expect(figure.value).toBeGreaterThan(0);
			}
		}
	});
});
