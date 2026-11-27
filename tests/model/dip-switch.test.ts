import { describe, expect, it } from "bun:test";
import { componentDevices } from "../../packages/core/src/model/devices";
import {
	DIP_SWITCH_CLOSED_KEY,
	DIP_SWITCH_MAX_WAYS,
	dipSwitchClosedWays,
	dipSwitchDevices,
	dipSwitchTerminalNames,
	dipSwitchWayControlId,
	dipSwitchWayPins,
	dipSwitchWays,
	isDipSwitch,
	isDipSwitchKindValue,
	validateDipSwitch,
} from "../../packages/core/src/model/dip-switch";
import type {
	Component,
	PropertyValue,
} from "../../packages/core/src/model/types";
import { EMPTY_DOCUMENT } from "../../packages/core/src/model/types";
import { validateDocument } from "../../packages/core/src/model/validation";

const at = { x: 0, y: 0 };

/** A well-formed N-way DIP switch; `over` breaks it. */
function dip(ways: number, over: Partial<Component> = {}): Component {
	return {
		id: "SW1",
		kind: "switch",
		name: "SW1",
		origin: at,
		rotation: 0,
		flipped: false,
		terminals: dipSwitchTerminalNames(ways).map((name) => ({
			name,
			position: at,
		})),
		devices: dipSwitchDevices(ways),
		properties: { SwitchKind: "dip", Ways: ways },
		sourceTypeName: "Circuit.Switch",
		...over,
	};
}

const withProperties = (
	properties: Record<string, PropertyValue>,
	ways = 4,
): Component => dip(ways, { properties });

describe("DIP switch pins and ways", () => {
	it("joins way k to pin k and pin 2N+1-k, which a DIP package puts across from each other", () => {
		// KiCad SW_DIP_SPSTx02 and x12: pad 1 and pad 2N are on one row of holes, pad N and N+1 on the other.
		expect(dipSwitchWayPins(2, 1)).toEqual(["1", "4"]);
		expect(dipSwitchWayPins(2, 2)).toEqual(["2", "3"]);
		expect(dipSwitchWayPins(12, 1)).toEqual(["1", "24"]);
		expect(dipSwitchWayPins(12, 12)).toEqual(["12", "13"]);
	});

	for (let ways = 1; ways <= DIP_SWITCH_MAX_WAYS; ways++) {
		it(`${ways} way${ways === 1 ? "" : "s"}: ${2 * ways} pins, ${ways} devices that use every pin once`, () => {
			const names = dipSwitchTerminalNames(ways);
			expect(names).toHaveLength(2 * ways);
			expect(names[0]).toBe("1");
			expect(names.at(-1)).toBe(String(2 * ways));
			const devices = dipSwitchDevices(ways);
			expect(devices.map((device) => device.id)).toEqual(
				Array.from({ length: ways }, (_, index) => `way${index + 1}`),
			);
			expect(devices.every((device) => device.kind === "switch")).toBe(true);
			expect(devices.flatMap((device) => device.terminals).sort()).toEqual(
				[...names].sort(),
			);
			expect(validateDipSwitch(dip(ways))).toEqual([]);
		});
	}

	it("reads the declared list back through componentDevices like any package", () => {
		expect(componentDevices(dip(2))).toEqual([
			{ id: "way1", kind: "switch", terminals: ["1", "4"] },
			{ id: "way2", kind: "switch", terminals: ["2", "3"] },
		]);
	});
});

describe("is it a DIP switch", () => {
	for (const spelling of [
		"dip",
		"DIP",
		"DIP switch",
		"dip-switch",
		"dip_switch",
		"Dip Switch",
		"dipswitch",
	]) {
		it(`reads SwitchKind "${spelling}" as one`, () => {
			expect(isDipSwitchKindValue(spelling)).toBe(true);
			expect(isDipSwitch(withProperties({ SwitchKind: spelling }))).toBe(true);
		});
	}

	for (const other of [
		"dipole",
		"spdt",
		"toggle",
		"DIP8",
		"",
		"dip switches",
	]) {
		it(`does not read SwitchKind "${other}" as one`, () => {
			expect(isDipSwitchKindValue(other)).toBe(false);
		});
	}

	it("needs the property and the switch kind", () => {
		expect(isDipSwitchKindValue(null)).toBe(false);
		expect(isDipSwitch(withProperties({}))).toBe(false);
		expect(isDipSwitch(dip(4, { kind: "ic" }))).toBe(false);
	});
});

describe("Ways", () => {
	it("is a whole number from 1 to 12, as a number, a numeric string or a quantity", () => {
		expect(dipSwitchWays(withProperties({ Ways: 8 }))).toBe(8);
		expect(dipSwitchWays(withProperties({ Ways: "8" }))).toBe(8);
		expect(
			dipSwitchWays(
				withProperties({ Ways: { raw: "12", value: 12, unit: "" } }),
			),
		).toBe(12);
	});

	for (const bad of [0, 13, 2.5, -1, "four", "", true]) {
		it(`is not ${JSON.stringify(bad)}`, () => {
			expect(
				dipSwitchWays(withProperties({ Ways: bad as PropertyValue })),
			).toBeNull();
		});
	}

	it("is not stated at all", () => {
		expect(dipSwitchWays(withProperties({ SwitchKind: "dip" }))).toBeNull();
	});
});

describe("validating a DIP switch", () => {
	const codes = (component: Component) =>
		validateDipSwitch(component).map((issue) => issue.code);

	it("says nothing about a component that does not state SwitchKind: dip", () => {
		// Even a malformed one: the check is the DIP switch's, not a switch's.
		expect(codes(dip(4, { properties: { Ways: 99 } }))).toEqual([]);
		expect(
			codes(dip(4, { properties: { SwitchKind: "spdt" }, terminals: [] })),
		).toEqual([]);
	});

	it("refuses a missing or out-of-range Ways", () => {
		expect(codes(withProperties({ SwitchKind: "dip" }))).toEqual([
			"dip-switch-ways-invalid",
		]);
		expect(codes(withProperties({ SwitchKind: "dip", Ways: 13 }))).toEqual([
			"dip-switch-ways-invalid",
		]);
	});

	it("refuses terminals that are not 1 to 2N", () => {
		const eight = dip(4);
		expect(codes(dip(4, { terminals: eight.terminals.slice(0, 7) }))).toContain(
			"dip-switch-terminals-invalid",
		);
		const renamed = eight.terminals.map((terminal, index) =>
			index === 3 ? { ...terminal, name: "x" } : terminal,
		);
		expect(codes(dip(4, { terminals: renamed }))).toContain(
			"dip-switch-terminals-invalid",
		);
	});

	it("refuses a DIP switch that does not declare its ways: its pins would compile as one selector", () => {
		const { devices: _devices, ...bare } = dip(4);
		expect(codes(bare as Component)).toEqual(["dip-switch-devices-invalid"]);
		expect(codes(dip(4, { devices: [] }))).toEqual([
			"dip-switch-devices-invalid",
		]);
	});

	it("refuses ways joined to the wrong pins, a wrong count or a wrong kind", () => {
		const good = dipSwitchDevices(4);
		const crossed = good.map((way, index) =>
			index === 0 ? { ...way, terminals: ["1", "7"] } : way,
		);
		expect(codes(dip(4, { devices: crossed }))).toEqual([
			"dip-switch-devices-invalid",
		]);
		expect(codes(dip(4, { devices: good.slice(0, 3) }))).toEqual([
			"dip-switch-devices-invalid",
		]);
		expect(
			codes(
				dip(4, {
					devices: [
						...good,
						{ id: "way5", kind: "switch", terminals: ["1", "8"] },
					],
				}),
			),
		).toEqual(["dip-switch-devices-invalid"]);
		const resistive = good.map((way, index) =>
			index === 1 ? { ...way, kind: "resistor" as const } : way,
		);
		expect(codes(dip(4, { devices: resistive }))).toEqual([
			"dip-switch-devices-invalid",
		]);
	});

	it("accepts a way that leaves its kind to the component's", () => {
		const inherited = dipSwitchDevices(4).map(({ kind: _kind, ...way }) => way);
		expect(codes(dip(4, { devices: inherited }))).toEqual([]);
	});

	it("is part of validating a document", () => {
		const bad = { ...EMPTY_DOCUMENT, components: [dip(4, { devices: [] })] };
		expect(validateDocument(bad).map((issue) => issue.code)).toContain(
			"dip-switch-devices-invalid",
		);
		const good = { ...EMPTY_DOCUMENT, components: [dip(4)] };
		expect(
			validateDocument(good).filter((issue) =>
				issue.code.startsWith("dip-switch-"),
			),
		).toEqual([]);
	});
});

describe("ClosedWays: where each way rests", () => {
	const closedOf = (value: PropertyValue | undefined, ways = 4) =>
		dipSwitchClosedWays(
			withProperties(
				{
					SwitchKind: "dip",
					Ways: ways,
					...(value === undefined ? {} : { [DIP_SWITCH_CLOSED_KEY]: value }),
				},
				ways,
			),
			ways,
		);

	it("is `ClosedWays`", () => {
		expect(DIP_SWITCH_CLOSED_KEY).toBe("ClosedWays");
	});

	it("names a way's control for the way's address", () => {
		expect(dipSwitchWayControlId("SW1", 3)).toBe("SW1.way3");
		expect(dipSwitchWayControlId("DIP_A", 12)).toBe("DIP_A.way12");
	});

	it("is none closed when it is not stated, or empty", () => {
		expect([...closedOf(undefined).closed]).toEqual([]);
		expect([...closedOf("").closed]).toEqual([]);
		expect(closedOf("  ").invalid).toEqual([]);
	});

	it("reads a comma list, with spaces or semicolons, and a lone number", () => {
		expect([...closedOf("2,3").closed]).toEqual([2, 3]);
		expect([...closedOf("1, 4").closed]).toEqual([1, 4]);
		expect([...closedOf("1 ; 2").closed]).toEqual([1, 2]);
		expect([...closedOf(2).closed]).toEqual([2]);
	});

	it("returns an entry that is not a way instead of repairing it", () => {
		for (const bad of ["0", "5", "2,9", "a", "1.5", "-1"]) {
			expect(closedOf(bad).invalid.length).toBeGreaterThan(0);
		}
		expect(closedOf("2,9")).toEqual({ closed: new Set([2]), invalid: ["9"] });
	});

	it("is validated: a way that does not exist is an error", () => {
		const codes = (component: Component) =>
			validateDipSwitch(component).map((issue) => issue.code);
		expect(codes(withProperties({ SwitchKind: "dip", Ways: 4, ClosedWays: "2,3" }))).toEqual(
			[],
		);
		expect(codes(withProperties({ SwitchKind: "dip", Ways: 4, ClosedWays: "5" }))).toEqual(
			["dip-switch-closed-invalid"],
		);
		expect(codes(withProperties({ SwitchKind: "dip", Ways: 4, ClosedWays: "x,1" }))).toEqual(
			["dip-switch-closed-invalid"],
		);
	});
});
