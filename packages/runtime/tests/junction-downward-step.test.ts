// The downward junction step in `limitJunction` (both consoles), exercised
// through a real circuit rather than the private function.
//
// Circuit: input -> 1 Mohm -> 1N4148 diode -> 100 kohm to ground, output at
// the diode cathode. The input is stepped from 0 V. At the trapezoid
// integrator the step sample is a genuine step at the solver (the Lobatto
// half-band would smear it into a ramp, so there is no walk to shorten --
// hence the explicit trapezoid pin, as in `integrator.ts`).
//
// Measured on the reference console (and, identically, on the wasm console)
// for the 0 V -> 9 V step sample, processing one sample at a time and
// reading the `totalIterations` delta:
//   - with the downward branch: 5 Newton iterations
//   - with the branch disabled: 6 Newton iterations
// The branch is Newton in the log domain for a step down from above the
// root; without it the iterate walks down the exponential at roughly one
// n*Vt per iteration. The saving here is one iteration because this small
// circuit's walk is short -- the half-a-bitcrusher clock edge, where the
// same branch saves four (20 -> 16), is the large case.
//
// Negative control: a 0 V -> 0.05 V step. The diode iterate stays below
// 4*n*Vt (~0.22 V for this stamp: n = 2.175, Vt = 25.7 mV at 25 C), so the
// branch guard (`previous > 4 * thermalVoltage`, with the scaled thermal
// voltage) cannot be entered. There is no runtime switch for the branch,
// so this guard-inert step is the control: its step-sample count was
// measured as 4 with the branch disabled as well as with it enabled, i.e.
// the old count, unchanged.
import { describe, expect, it } from "bun:test";
import { compile, pedalPartCatalog, type Program } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { TRAPEZOID } from "./integrator";
import { wasmBinaryPresent, WASM_SKIP_REASON } from "./wasm-presence";

const SR = 48_000;

const source = `schema: circuit-interchange/v3
metadata:
  name: "Junction Downward Step Fixture"
  description: "9 V step into a 1 Mohm / diode / 100 kohm leg."
  partNumber: ""
source:
  format: vdsp
  filename: junction-downward-step.vdsp
components:
  - id: JIN
    kind: jack
    name: INPUT
    sourceTypeName: Circuit.Input
    origin:
      x: -200
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: tip
        node: 1
        position:
          x: -200
          y: 0
  - id: JOUT
    kind: jack
    name: OUTPUT
    sourceTypeName: Circuit.Output
    origin:
      x: 200
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: tip
        node: 3
        position:
          x: 200
          y: 0
  - id: GND1
    kind: ground
    name: GND
    sourceTypeName: Circuit.Ground
    origin:
      x: 0
      y: -100
    rotation: 0
    flipped: false
    terminals:
      - name: terminal
        node: 0
        position:
          x: 0
          y: -100
  - id: R1
    kind: resistor
    name: R_SERIES
    sourceTypeName: Circuit.Resistor
    origin:
      x: -100
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 1
        position:
          x: -100
          y: -20
      - name: b
        node: 2
        position:
          x: -100
          y: 20
    properties:
      Resistance: "1M"
  - id: D1
    kind: diode
    name: D1
    sourceTypeName: Circuit.Diode
    origin:
      x: 0
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: anode
        role: anode
        node: 2
        position:
          x: 0
          y: -20
      - name: cathode
        role: cathode
        node: 3
        position:
          x: 0
          y: 20
    properties:
      PartNumber: 1N4148
      Description: "Signal diode under test."
  - id: R2
    kind: resistor
    name: R_LOAD
    sourceTypeName: Circuit.Resistor
    origin:
      x: 100
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 3
        position:
          x: 100
          y: -20
      - name: b
        node: 0
        position:
          x: 100
          y: 20
    properties:
      Resistance: "100k"
wires: []
`;

function compileFixture(): Program {
	const result = compile(source, {
		registry: pedalPartCatalog,
		ambientTemperatureC: 25,
	});
	if (result.status !== "ok") {
		throw new Error(`diode step fixture should compile: ${result.status}`);
	}
	return result.program;
}

/**
 * Settle at 0 V for four samples, then step to `stepVolts` for one sample.
 * Returns the Newton iteration count of the step sample alone (the
 * `totalIterations` delta across that one-sample `process()` call) and its
 * output voltage.
 */
function steppedReference(stepVolts: number): {
	stepIterations: number;
	stepOutput: number;
} {
	const runtime = new ReferenceRuntime(structuredClone(compileFixture()));
	runtime.prepare(SR, { ...TRAPEZOID, maxNewtonIterations: 64 });
	for (let i = 0; i < 4; i += 1) {
		runtime.process(new Float64Array([0]));
	}
	const before = runtime.telemetry().totalIterations;
	const output = runtime.process(new Float64Array([stepVolts]));
	return {
		stepIterations: runtime.telemetry().totalIterations - before,
		stepOutput: output[0] as number,
	};
}

async function steppedWasm(stepVolts: number): Promise<{
	stepIterations: number;
	stepOutput: number;
}> {
	const engine = await V2WasmEngine.create(structuredClone(compileFixture()));
	try {
		engine.prepare({
			sampleRate: SR,
			...TRAPEZOID,
			maxNewtonIterations: 64,
		});
		for (let i = 0; i < 4; i += 1) {
			engine.processSample(0);
		}
		const stepOutput = engine.processSample(stepVolts);
		return {
			stepIterations: engine.getLastIterationCount(),
			stepOutput,
		};
	} finally {
		engine.destroy();
	}
}

describe("downward junction step through a real diode circuit", () => {
	it("compiles the 1N4148 as the series diode between nodes 2 and 3", () => {
		const program = compileFixture();
		const diodes = program.blocks.flatMap((block) =>
			block.kind === "mna"
				? block.stamps.filter((stamp) => stamp.kind === "diode")
				: [],
		);
		expect(diodes).toHaveLength(1);
		expect(diodes[0]).toMatchObject({ anode: 2, cathode: 3, device: "D1" });
	});

	it("0 V -> 9 V step solves in 5 iterations (6 with the branch disabled)", () => {
		const { stepIterations, stepOutput } = steppedReference(9);
		// The step actually drives the leg: ~0.787 V across the 100 kohm load.
		expect(Math.abs(stepOutput - 0.78746)).toBeLessThan(1e-4);
		// Measured: 6 iterations on this sample with the branch disabled,
		// 5 with it. Assert the enabled count, and that it is the smaller one.
		expect(stepIterations).toBe(5);
		expect(stepIterations).toBeLessThan(6);
	});

	it("negative control: a 0 V -> 0.05 V step cannot enter the branch and keeps its old count of 4", () => {
		const { stepIterations, stepOutput } = steppedReference(0.05);
		expect(Math.abs(stepOutput - 0.00152)).toBeLessThan(1e-4);
		// Measured 4 with the branch disabled as well as enabled: the guard
		// (`previous > 4 * scale`, scale ~0.056 V here) is never entered, so
		// this is the pre-branch count, unchanged.
		expect(stepIterations).toBe(4);
	});
});

describe.skipIf(!wasmBinaryPresent)(
	`downward junction step, wasm console${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`,
	() => {
		it("0 V -> 9 V step solves in 5 iterations on the wasm console too (6 before)", async () => {
			const { stepIterations, stepOutput } = await steppedWasm(9);
			expect(Math.abs(stepOutput - 0.78746)).toBeLessThan(1e-4);
			expect(stepIterations).toBe(5);
			expect(stepIterations).toBeLessThan(6);
		});

		it("negative control: a 0 V -> 0.05 V step keeps its old count of 4 on the wasm console", async () => {
			const { stepIterations } = await steppedWasm(0.05);
			expect(stepIterations).toBe(4);
		});
	},
);
