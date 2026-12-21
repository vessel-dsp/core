// The two registry classes the builders import needed (2026-12-21): an audio transformer's turns
// ratio, read only when the document states none, and an isolated dual-rail DC-DC module stamped
// as two voltage-source sections against its Common pin.
import { describe, expect, test } from "bun:test";
import { attachDeviceLaws } from "../src/device-laws";
import { derive, transformerSecondaryWithDeclaredPort } from "../src/fixtures/circuits";
import { readNetlist } from "../src/netlist";
import { pedalPartCatalog } from "../src/part-catalog";
import { findPartRegistryData } from "../src/registry-data";
import type { DeviceLaw } from "../src/types";

function lawOf(source: string, deviceId: string): { law: DeviceLaw; nodes: readonly number[] } {
	const lawed = attachDeviceLaws(readNetlist(source, { registry: pedalPartCatalog }), pedalPartCatalog);
	const resolution = lawed.resolutions.find((r) => r.device === deviceId);
	if (!resolution || resolution.outcome !== "law") {
		throw new Error(`${deviceId}: no law (outcome ${resolution?.outcome})`);
	}
	const device = lawed.netlist.devices.find((d) => d.id === deviceId);
	return { law: resolution.law, nodes: device?.nodes ?? [] };
}

const RATIO_LINE = '      Ratio: "2"\n';
const withPartAndRatio = derive(
	transformerSecondaryWithDeclaredPort,
	RATIO_LINE,
	`${RATIO_LINE}      PartNumber: "42TL019-RC"\n`,
);
const withPartOnly = derive(transformerSecondaryWithDeclaredPort, RATIO_LINE, '      PartNumber: "42TL019"\n');
const withNeither = derive(transformerSecondaryWithDeclaredPort, RATIO_LINE, "");

describe("transformer registry ratio", () => {
	test("the record is the printed Xicon turns quotient", () => {
		const record = findPartRegistryData("42TL019-RC");
		expect(record?.class).toBe("transformer");
		expect(record?.params.turnsRatio?.value).toBeCloseTo(2000 / 390, 9);
		expect(record?.params.turnsRatio?.basis).toBe("derived");
		expect(findPartRegistryData("42TL-019")).toBe(record);
	});

	test("no ratio in the document: the registry ratio is stamped", () => {
		const { law } = lawOf(withPartOnly, "T1");
		expect(law.kind).toBe("transformer");
		if (law.kind === "transformer") expect(law.turnsRatio).toBeCloseTo(2000 / 390, 9);
	});

	test("a document ratio wins over the registry", () => {
		const { law } = lawOf(withPartAndRatio, "T1");
		if (law.kind !== "transformer") throw new Error("not a transformer law");
		expect(law.turnsRatio).toBe(2);
	});

	test("neither a ratio nor a registered part is still refused", () => {
		expect(() => lawOf(withNeither, "T1")).toThrow(/states no Ratio/);
	});
});

const terminal = (name: string, node: number, x: number) =>
	`      - name: "${name}"\n        role: pin\n        node: ${node}\n        position:\n          x: ${x}\n          y: 0\n`;
const component = (id: string, kind: string, terminals: string, properties: string, x: number) =>
	`  - id: ${id}\n    kind: ${kind}\n    name: ${id}\n    sourceTypeName: null\n    origin:\n      x: ${x}\n      y: 0\n` +
	`    rotation: 0\n    flipped: false\n    terminals:\n${terminals}    properties:\n${properties}`;

// The fixture's supply node is 3 and ground 0; the module's outputs land on 92 (+) and 93 (-).
const splitRail = (partNumber: string) =>
	derive(
		transformerSecondaryWithDeclaredPort,
		"  - id: RLOAD\n",
		component(
			"U1",
			"power-converter",
			terminal("1", 0, 500) +
				terminal("2", 3, 500) +
				terminal("3", 3, 500) +
				terminal("6", 92, 500) +
				terminal("7", 0, 500) +
				terminal("8", 93, 500),
			`      PartNumber: "${partNumber}"\n      ConverterKind: "isolated-dc-dc"\n`,
			500,
		) +
			component("RP", "resistor", terminal("a", 92, 600) + terminal("b", 0, 600), '      Resistance: "10k"\n', 600) +
			component("RN", "resistor", terminal("a", 93, 700) + terminal("b", 0, 700), '      Resistance: "10k"\n', 700) +
			"  - id: RLOAD\n",
	);

describe("power-converter registry rails", () => {
	for (const [part, volts] of [
		["TEC 2-0923", 15],
		["TEC 3-0923", 15],
		["TEC 2-0922", 12],
	] as const) {
		test(`${part} stamps +${volts} V and -${volts} V against Common`, () => {
			const source = splitRail(part);
			const positive = lawOf(source, "U1#0");
			const negative = lawOf(source, "U1#1");
			expect(positive.law).toEqual({ kind: "voltage-source", volts, sourceOhms: 1 });
			expect(negative.law).toEqual({ kind: "voltage-source", volts, sourceOhms: 1 });
			// +Vout (92) over Common (0); Common (0) over -Vout (93): the negative rail is -volts.
			expect(positive.nodes).toEqual([92, 0]);
			expect(negative.nodes).toEqual([0, 93]);
		});
	}

	test("the source impedance is the marked supply convention, not a printed figure", () => {
		const record = findPartRegistryData("TEC 2-0923");
		expect(record?.class).toBe("power-converter");
		expect(record?.params.sourceOhms?.basis).toBe("derived");
		expect(record?.params.sourceOhms?.derivation).toContain("ASSUMED");
	});
});
