import { describe, expect, it } from "bun:test";
import { attachDeviceLaws } from "../src/device-laws";
import { readNetlist } from "../src/netlist";
import { pedalPartCatalog } from "../src/part-catalog";

// A charge pump used only as a CLOCK DRIVER: its inverted output is unused and CAP+ clocks a
// diode/capacitor ladder. Synthetic netlist, no pedal: node plan below, three stages.
//   supply 1 (declared 9 V) -> D -> c1 -> D -> s1 -> D -> c2 -> D -> s2 -> D -> c3 -> D -> s3(out)
//   c1..c3 each carry a flying capacitor to the clock node (CAP+); s1..s3 a capacitor to ground.

const CLOCK = 20;
const OUT = 36;

function part(id: string, kind: string, terminals: readonly [string, string | null, number][], props: string, type: string) {
	const drawn = terminals.map(
		([name, role, node], index) => `      - name: ${name}
${role === null ? "" : `        role: ${role}\n`}        node: ${node}
        position:
          x: ${index * 10}
          y: 0`,
	);
	return `  - id: ${id}
    kind: ${kind}
    name: ${id}
    sourceTypeName: ${type}
    origin:
      x: 0
      y: 0
    rotation: 0
    flipped: false
    terminals:
${drawn.join("\n")}
    properties:
${props}
`;
}

function ladder(withPump: boolean, pump = "ICL7660S"): string {
	const parts: string[] = [
		part("RAIL", "rail", [["t", "positive", 1]], `      Voltage:\n        raw: "9V"\n        value: 9\n        unit: V`, "Circuit.Rail"),
		part("JIN", "jack", [["tip", "tip", 60], ["sleeve", "sleeve", 0]], "      Name: INPUT", "Circuit.Input"),
		part("JOUT", "jack", [["tip", "tip", 61], ["sleeve", "sleeve", 0]], "      Name: OUTPUT", "Circuit.Output"),
		part("LOAD", "resistor", [["a", "end", OUT], ["b", "end", 0]], `      Resistance: 100000`, "Circuit.Resistor"),
	];
	if (withPump) {
		parts.push(
			part(
				"U1",
				"ic",
				[
					["pin1", null, 1],
					["pin2", null, CLOCK],
					["pin3", null, 0],
					["pin4", null, 50],
					["pin5", null, 51],
					["pin6", null, 52],
					["pin7", null, 53],
					["pin8", null, 1],
				],
				`      PartNumber: ${pump}`,
				"Circuit.IC",
			),
		);
	} else {
		parts.push(part("RCLK", "resistor", [["a", "end", CLOCK], ["b", "end", 0]], `      Resistance: 1000`, "Circuit.Resistor"));
	}
	// chain nodes: 1 -> 21(c1) -> 31(s1) -> 22(c2) -> 32(s2) -> 23(c3) -> 36(s3 = OUT)
	const chain = [1, 21, 31, 22, 32, 23, OUT];
	for (let i = 0; i < 6; i++) {
		parts.push(
			part(`D${i}`, "diode", [["anode", "anode", chain[i] as number], ["cathode", "cathode", chain[i + 1] as number]], "      PartNumber: 1N5817", "Circuit.Diode"),
		);
	}
	for (const n of [21, 22, 23]) {
		parts.push(part(`CC${n}`, "capacitor", [["a", null, n], ["b", null, CLOCK]], `      Capacitance: "10u"`, "Circuit.Capacitor"));
	}
	for (const n of [31, 32, OUT]) {
		parts.push(part(`CS${n}`, "capacitor", [["a", null, n], ["b", null, 0]], `      Capacitance: "10u"`, "Circuit.Capacitor"));
	}
	const ids = [60, 61, 0, 1, 20, 21, 22, 23, 31, 32, 36, 50, 51, 52, 53];
	return `schema: circuit-interchange/v3
metadata:
  name: "Clock-driven multiplier fixture"
  description: "synthetic netlist"
  partNumber: ""
source:
  format: vdsp
  filename: multiplier.vdsp
deviceInterface:
  controls:
    - id: JIN
      label: INPUT
      kind: jack
      role: input
    - id: JOUT
      label: OUTPUT
      kind: jack
      role: output
components:
${parts.join("")}nodes:
${ids.map((id) => `  - id: ${id}\n    name: N${id}`).join("\n")}
`;
}

function rails(source: string) {
	const lawed = attachDeviceLaws(readNetlist(source), pedalPartCatalog);
	return lawed.resolutions.flatMap((resolution) => {
		if (resolution.outcome !== "law" || resolution.law.kind !== "voltage-source" || !resolution.device.startsWith("U1#")) {
			return [];
		}
		const device = lawed.netlist.devices.find((candidate) => candidate.id === resolution.device);
		return [{ nodes: device?.nodes ?? [], law: resolution.law }];
	});
}

// 1N5817 registry card (IS=870u, N=1.81, RS=81.3m) at the datasheet doubler's 10 mA.
const VF = 1.81 * 0.025852 * Math.log1p(0.01 / 870e-6) + 0.01 * 0.0813;

describe("a charge pump clocking a diode/capacitor multiplier", () => {
	it("derives the ladder output: input plus one clock swing per stage, less six diode drops", () => {
		const found = rails(ladder(true));
		expect(found.map((rail) => rail.nodes)).toEqual([[OUT, 0]]);
		expect(found[0]?.law.volts).toBeCloseTo(9 + 3 * 9 - 6 * VF, 9);
		expect(found[0]?.law.sourceOhms).toBe(60);
	});

	it("covers the MAX1044 the same way, with its derived doubler impedance", () => {
		const found = rails(ladder(true, "MAX1044"));
		expect(found.map((rail) => rail.nodes)).toEqual([[OUT, 0]]);
		expect(found[0]?.law.volts).toBeCloseTo(9 + 3 * 9 - 6 * VF, 9);
		expect(found[0]?.law.sourceOhms).toBe(71);
	});

	it("derives nothing from the same ladder when no pump drives it", () => {
		expect(rails(ladder(false))).toEqual([]);
	});
});
