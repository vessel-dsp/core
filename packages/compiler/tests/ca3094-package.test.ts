// The CA3094 (EHX house mark EH1048) as its whole 8-pin package: an OTA driving a Darlington whose base is pin 1.
import { describe, expect, it } from "bun:test";
import { ReferenceRuntime } from "../../runtime/src/reference-runtime";
import { compile } from "../src/compile";
import { pedalPartCatalog } from "../src/part-catalog";
import type { Program } from "../src/types";

function part(id: string, kind: string, terminals: readonly (readonly [string, number])[], props: string, type = "null"): string {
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
${terminals
	.map(([name, node]) => `      - name: "${name}"\n        node: ${node}\n        position:\n          x: 0\n          y: 0`)
	.join("\n")}
    properties:
      ${props}`;
}

const ohms = (id: string, a: number, b: number, value: number) =>
	part(id, "resistor", [["a", a], ["b", b]], `Resistance:\n        raw: "${value}"\n        value: ${value}\n        unit: ""`);
const rail = (id: string, node: number, volts: number) =>
	part(id, "rail", [["t", node]], `Voltage:\n        raw: "${volts} V"\n        value: ${volts}\n        unit: V`);

/** IN = node 1, OUT = node 2, +9 V = 5, -9 V = 6, the OTA's output (pin 1) = 7, its bias pin = 8. */
function circuit(chip: string, parts: readonly string[]): string {
	return `schema: circuit-interchange/v4
audio:
  input: IN
  output: OUT
  bypass: none
metadata:
  name: "CA3094 package"
  description: ""
  partNumber: ""
source:
  format: vdsp
components:
${[
	part("IN", "jack", [["tip", 1]], "Value: JACK", "Circuit.Input"),
	part("OUT", "jack", [["tip", 2]], "Value: JACK", "Circuit.Output"),
	part("GND1", "ground", [["gnd", 0]], "Value: GND"),
	rail("VCC", 5, 9),
	rail("VEE", 6, -9),
	ohms("RBIAS", 5, 8, 150_000),
	part("CCOMP", "capacitor", [["a", 7], ["b", 0]], 'Capacitance:\n        raw: "1 nF"\n        value: 0.000000001\n        unit: F'),
	chip,
	...parts,
].join("\n")}`;
}

/** Nodes in pin order 1..8; `order` declares the pins in another order. */
function chip(name: string, nodes: readonly number[], order = [1, 2, 3, 4, 5, 6, 7, 8]): string {
	return part("IC1", "ic", order.map((pin) => [String(pin), nodes[pin - 1] as number] as const), `PartNumber: ${name}`);
}

function program(source: string): Program {
	const result = compile(source, { registry: pedalPartCatalog }) as unknown as {
		status: string;
		program: Program;
		warnings?: { code?: string }[];
		reasons?: unknown;
	};
	if (result.status !== "ok") throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	expect((result.warnings ?? []).filter((w) => w.code === "ic-not-executed")).toEqual([]);
	return result.program;
}

/** Signed gain at 100 Hz after a settle, by correlation with the input. */
function gain(source: string, peak = 0.1): number {
	const runtime = new ReferenceRuntime(program(source) as never);
	runtime.prepare(48000);
	const n = 24_000;
	const input = Float64Array.from({ length: n }, (_, i) => peak * Math.sin((2 * Math.PI * 100 * i) / 48000));
	const output = runtime.process(input as never);
	let sum = 0;
	for (let i = n - 4800; i < n; i++) sum += (output[i] ?? 0) * Math.sin((2 * Math.PI * 100 * i) / 48000);
	return (2 * sum) / 4800 / peak;
}

const FOLLOWER = [7, 2, 1, 6, 8, 2, 5, 5];

describe("CA3094 / EH1048 whole package", () => {
	it("follows at pin 6 when pin 6 is fed back to pin 2, so pin 2 inverts in source mode", () => {
		for (const name of ["CA3094", "EH1048"]) {
			expect(gain(circuit(chip(name, FOLLOWER), [ohms("RE", 2, 6, 10_000)]))).toBeCloseTo(1, 1);
		}
	});

	it("does not follow with the two inputs exchanged", () => {
		const swapped = [7, 1, 2, 6, 8, 2, 5, 5];
		expect(Math.abs(gain(circuit(chip("CA3094", swapped), [ohms("RE", 2, 6, 10_000)])) - 1)).toBeGreaterThan(0.5);
	});

	it("binds by pin number, whatever order the document declares the pins in", () => {
		const source = circuit(chip("CA3094", FOLLOWER, [8, 3, 1, 6, 2, 7, 5, 4]), [ohms("RE", 2, 6, 10_000)]);
		expect(gain(source)).toBeCloseTo(1, 1);
	});

	it("inverts at pin 8: with pin 6 held by feedback, the collector swings by the load ratio", () => {
		// Pin 6 (node 9) follows pin 3 into 10 k; the same current in 10 k from +9 V gives a gain of about -1 at pin 8.
		const source = circuit(chip("CA3094", [7, 9, 1, 6, 8, 9, 5, 2]), [
			ohms("RE", 9, 6, 20_000),
			ohms("RC", 5, 2, 10_000),
		]);
		expect(gain(source)).toBeCloseTo(-0.5, 1);
	});
});
