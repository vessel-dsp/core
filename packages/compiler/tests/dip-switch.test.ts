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
