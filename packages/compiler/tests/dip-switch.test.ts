// A DIP switch reaches the compiler as N independent two-terminal switches, not as one selector.
// The model is core's (`packages/core/src/model/dip-switch.ts`): one `switch` component whose
// 2N pins are declared as N devices, way k over pin k and pin 2N+1-k.

import { describe, expect, it } from "bun:test";
import { compile } from "../src/compile";
import { dipSwitchCircuit } from "../src/fixtures/circuits";
import { readNetlist } from "../src/netlist";

describe("a DIP switch in the netlist", () => {
	for (const ways of [1, 2, 4, 12]) {
		it(`${ways} way${ways === 1 ? "" : "s"}: ${ways} independent two-terminal switch devices`, () => {
			const netlist = readNetlist(dipSwitchCircuit(ways));
			const switches = netlist.devices.filter((device) =>
				device.id.startsWith("SW1."),
			);
			expect(switches.map((device) => device.id)).toEqual(
				Array.from({ length: ways }, (_, index) => `SW1.way${index + 1}`),
			);
			for (const [index, device] of switches.entries()) {
				expect(device.kind).toBe("switch");
				// way k: the input node on pin k, resistor k's node on pin 2N+1-k
				expect(device.nodes).toEqual([1, 10 + index + 1]);
			}
		});
	}

	it("without its ways declared the 2N pins are one device, which is the selector the validation refuses", () => {
		const netlist = readNetlist(dipSwitchCircuit(4, { declareWays: false }));
		const switches = netlist.devices.filter((device) => device.id === "SW1");
		expect(switches).toHaveLength(1);
		expect(switches[0]?.nodes).toHaveLength(8);
	});

	it("compiles", () => {
		const compiled = compile(dipSwitchCircuit(4));
		expect(compiled.status).toBe("ok");
	});
});

describe("a DIP switch's controls: one on/off control per way", () => {
	const ways = (netlist: ReturnType<typeof readNetlist>) =>
		netlist.devices.filter((device) => device.id.startsWith("SW1."));

	it("every way is driven by its own control, named for the way's address", () => {
		const netlist = readNetlist(dipSwitchCircuit(4));
		expect(ways(netlist).map((device) => device.control)).toEqual([
			"SW1.way1",
			"SW1.way2",
			"SW1.way3",
			"SW1.way4",
		]);
		// Four controls, none for the package as a whole, each a two-position on/off.
		expect(netlist.controls.map((control) => control.id)).toEqual([
			"SW1.way1",
			"SW1.way2",
			"SW1.way3",
			"SW1.way4",
		]);
		for (const control of netlist.controls) {
			expect(control.positions).toBe(2);
		}
	});

	it("all twelve ways of a 12-way switch are adjustable, not only the first", () => {
		const netlist = readNetlist(dipSwitchCircuit(12));
		expect(netlist.controls).toHaveLength(12);
		expect(new Set(ways(netlist).map((device) => device.control)).size).toBe(12);
	});

	it("with nothing stated, every way rests open", () => {
		const netlist = readNetlist(dipSwitchCircuit(4));
		expect(netlist.controls.map((control) => control.defaultPosition)).toEqual([
			0, 0, 0, 0,
		]);
	});

	it("ClosedWays says which ways rest closed", () => {
		const netlist = readNetlist(dipSwitchCircuit(4, { closedWays: "2, 3" }));
		expect(netlist.controls.map((control) => control.defaultPosition)).toEqual([
			0, 1, 1, 0,
		]);
	});

	it("a lone number reads too (YAML writes `ClosedWays: 2` as a number)", () => {
		const source = dipSwitchCircuit(4, { closedWays: "2" }).replace(
			'ClosedWays: "2"',
			"ClosedWays: 2",
		);
		const netlist = readNetlist(source);
		expect(netlist.controls.map((control) => control.defaultPosition)).toEqual([
			0, 1, 0, 0,
		]);
	});

	it("a control the document declares for a way gives it its label, and no second control is made", () => {
		const netlist = readNetlist(
			dipSwitchCircuit(3, { wayControls: [undefined, undefined, undefined] }),
		);
		expect(netlist.controls.map((control) => [control.id, control.label])).toEqual([
			["SW1.way1", "SW1-1"],
			["SW1.way2", "SW1-2"],
			["SW1.way3", "SW1-3"],
		]);
	});

	it("a panel defaultPosition wins over ClosedWays, and the disagreement is named", () => {
		const netlist = readNetlist(
			dipSwitchCircuit(2, { closedWays: "1", wayControls: [0, undefined] }),
		);
		expect(netlist.controls.map((control) => control.defaultPosition)).toEqual([
			0, 0,
		]);
		expect(
			(netlist.warnings ?? []).filter(
				(warning) => warning.code === "control-position-disagrees",
			),
		).toHaveLength(1);
	});

	it("moves the way's own device, not another's", () => {
		const netlist = readNetlist(dipSwitchCircuit(4, { closedWays: "3" }));
		const closed = netlist.controls.filter((control) => control.defaultPosition === 1);
		expect(closed.map((control) => control.id)).toEqual(["SW1.way3"]);
		expect(ways(netlist).find((device) => device.control === "SW1.way3")?.id).toBe(
			"SW1.way3",
		);
	});

	it("still compiles, with the rest state set", () => {
		expect(compile(dipSwitchCircuit(4, { closedWays: "1,4" })).status).toBe("ok");
	});
});
