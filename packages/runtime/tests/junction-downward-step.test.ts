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

// ---------------------------------------------------------------------------
// Phase B: the same downward log step for a FET's gate softplus junction.
//
// Small replica of half-a-bitcrusher's J112 gate network: a stiff 4.5 V
// source node (its op-amp output there), a 1 Mohm gate resistor from the
// gate to that source node, and a 1N4148 diode from the gate to the stepped
// node (the input jack, stepped 0 V -> 9 V here). The FET's drain is tied
// to its source, as in the traced circuit (vds ~ 0). Trapezoid again: the
// Lobatto half-band smears the step, so there is no walk to shorten there.
//
// Measured (reference console, and identically on wasm): the 0 -> 9 V step
// sample takes 11 Newton iterations with the gate branch disabled and 7
// with it (pre-registered thresholds: previous within onset +/- 3*scale,
// downward step over 0.3*scale, delta capped at 0.999, clip at
// previous - 12*scale). The settled gate output is 4.51269445567652 V
// either way.
//
// MOSFET control: the same circuit with a 2N7000 (gateSaturationCurrent
// == 0, so the branch code cannot run). Measured during development on
// three wasm builds (unmodified, phase A, phase B): 5 iterations on the
// step sample and bit-identical outputs on all three.

const gateCircuitSource = (kind: string, sourceType: string, part: string): string => `schema: circuit-interchange/v3
metadata:
  name: "Gate Junction Downward Step Fixture"
  description: "JFET gate network stepped 0 V to 9 V."
  partNumber: ""
source:
  format: vdsp
  filename: gate-junction-step.vdsp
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
        node: 2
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
  - id: BT1
    kind: battery
    name: SUPPLY
    sourceTypeName: Circuit.Battery
    origin:
      x: -300
      y: 200
    rotation: 0
    flipped: false
    terminals:
      - name: positive
        role: positive
        node: 3
        position:
          x: -300
          y: 180
      - name: negative
        role: negative
        node: 0
        position:
          x: -300
          y: 220
    properties:
      Voltage: "4.5"
  - id: D1
    kind: diode
    name: D1
    sourceTypeName: Circuit.Diode
    origin:
      x: -100
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: anode
        role: anode
        node: 2
        position:
          x: -100
          y: -20
      - name: cathode
        role: cathode
        node: 1
        position:
          x: -100
          y: 20
    properties:
      PartNumber: 1N4148
      Description: "Gate clamp diode to the stepped node."
  - id: RG
    kind: resistor
    name: RG
    sourceTypeName: Circuit.Resistor
    origin:
      x: -20
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 2
        position:
          x: -20
          y: -20
      - name: b
        node: 3
        position:
          x: -20
          y: 20
    properties:
      Resistance: "1M"
  - id: Q1
    kind: ${kind}
    name: Q1
    sourceTypeName: ${sourceType}
    origin:
      x: 100
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: gate
        role: gate
        node: 2
        position:
          x: 100
          y: -20
      - name: drain
        role: drain
        node: 3
        position:
          x: 100
          y: 0
      - name: source
        role: source
        node: 3
        position:
          x: 100
          y: 20
    properties:
      PartNumber: ${part}
      Description: "Device under test."
wires: []
`;

function compileGateCircuit(kind: string, sourceType: string, part: string): Program {
	const result = compile(gateCircuitSource(kind, sourceType, part), {
		registry: pedalPartCatalog,
		ambientTemperatureC: 25,
	});
	if (result.status !== "ok") {
		throw new Error(`gate fixture should compile: ${result.status}`);
	}
	return result.program;
}

/** Settle at 0 V for four samples, then step to 9 V; report the step sample. */
function steppedGateReference(program: Program): {
	stepIterations: number;
	stepOutput: number;
} {
	const runtime = new ReferenceRuntime(structuredClone(program));
	runtime.prepare(SR, { ...TRAPEZOID, maxNewtonIterations: 64 });
	for (let i = 0; i < 4; i += 1) {
		runtime.process(new Float64Array([0]));
	}
	const before = runtime.telemetry().totalIterations;
	const output = runtime.process(new Float64Array([9]));
	return {
		stepIterations: runtime.telemetry().totalIterations - before,
		stepOutput: output[0] as number,
	};
}

async function steppedGateWasm(program: Program): Promise<{
	stepIterations: number;
	stepOutput: number;
}> {
	const engine = await V2WasmEngine.create(structuredClone(program));
	try {
		engine.prepare({ sampleRate: SR, ...TRAPEZOID, maxNewtonIterations: 64 });
		for (let i = 0; i < 4; i += 1) {
			engine.processSample(0);
		}
		const stepOutput = engine.processSample(9);
		return { stepIterations: engine.getLastIterationCount(), stepOutput };
	} finally {
		engine.destroy();
	}
}

describe("downward gate-junction step through a real JFET circuit", () => {
	it("compiles the J112 with a conducting gate softplus junction", () => {
		const program = compileGateCircuit("jfet", "Circuit.Jfet", "J112");
		const fets = program.blocks.flatMap((block) =>
			block.kind === "mna"
				? block.stamps.filter((stamp) => stamp.kind === "fet")
				: [],
		);
		expect(fets).toHaveLength(1);
		expect(fets[0]).toMatchObject({
			gate: 2,
			drain: 3,
			source: 3,
			gateSaturationCurrent: 1e-5,
			gateOnsetVolts: 0.5,
			gateScaleVolts: 0.06,
		});
	});

	it("0 V -> 9 V step solves in 7 iterations (11 with the gate branch disabled)", () => {
		const program = compileGateCircuit("jfet", "Circuit.Jfet", "J112");
		const { stepIterations, stepOutput } = steppedGateReference(program);
		expect(Math.abs(stepOutput - 4.51269445567652)).toBeLessThan(1e-6);
		expect(stepIterations).toBe(7);
		expect(stepIterations).toBeLessThan(11);
	});

	it("MOSFET control: gateSaturationCurrent == 0 keeps its old count of 5", () => {
		const program = compileGateCircuit("mosfet", "Circuit.MOSFET", "2N7000");
		const fets = program.blocks.flatMap((block) =>
			block.kind === "mna"
				? block.stamps.filter((stamp) => stamp.kind === "fet")
				: [],
		);
		expect(fets).toHaveLength(1);
		expect(fets[0]?.gateSaturationCurrent).toBe(0);
		const { stepIterations, stepOutput } = steppedGateReference(program);
		expect(Math.abs(stepOutput - 4.51863367492769)).toBeLessThan(1e-6);
		// Measured 5 on the unmodified, phase A and phase B wasm builds, with
		// bit-identical outputs: the branch lives inside
		// `gateSaturationCurrent > 0` and cannot run here.
		expect(stepIterations).toBe(5);
	});
});

describe.skipIf(!wasmBinaryPresent)(
	`downward gate-junction step, wasm console${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`,
	() => {
		it("JFET 0 V -> 9 V step solves in 7 iterations on wasm too (11 before)", async () => {
			const program = compileGateCircuit("jfet", "Circuit.Jfet", "J112");
			const { stepIterations, stepOutput } = await steppedGateWasm(program);
			expect(Math.abs(stepOutput - 4.51269445567652)).toBeLessThan(1e-6);
			expect(stepIterations).toBe(7);
			expect(stepIterations).toBeLessThan(11);
		});

		it("MOSFET control keeps 5 iterations on wasm", async () => {
			const program = compileGateCircuit("mosfet", "Circuit.MOSFET", "2N7000");
			const { stepIterations, stepOutput } = await steppedGateWasm(program);
			expect(Math.abs(stepOutput - 4.51863367492769)).toBeLessThan(1e-6);
			expect(stepIterations).toBe(5);
		});
	},
);

// ---------------------------------------------------------------------------
// Phase C: both downward branches are transient-only. In a DC operating-point
// pass (direct, gmin stepping and source stepping alike) neither branch may
// run, so the operating point is the unmodified build's operating point.
// Neither console exposes an operating-point iteration count, so this asserts
// the operating-point voltages themselves, measured on the unmodified wasm
// build (and, for the reference, on the settled zero-input solution):
//
//   diode circuit (input at its operating-point value 0 V): every node ~0 V.
//   gate circuit: gate node 0.30292632649147 V, source node
//   4.49999580292602 V on wasm. With the DC gate removed (both branches run
//   in the operating-point solve again), the wasm gate node shifts to
//   0.302926322564354 V -- 3.9e-9 V away, outside the 1e-9 tolerance below.
//   That removal was demonstrated by a scratch edit during development (the
//   test fails, then the edit was restored); it is not a runtime switch.
//
// The transient gains asserted above (diode step 5 < 6, gate step 7 < 11)
// still hold with the gate in place -- that is the other half of the
// property: off in DC, on in the transient.

describe("DC operating point takes the unmodified branches-off solution", () => {
	it("reference: settled zero-input voltages for the diode and gate circuits", () => {
		const diode = new ReferenceRuntime(structuredClone(compileFixture()));
		diode.prepare(SR, { ...TRAPEZOID, maxNewtonIterations: 64 });
		for (let i = 0; i < 4; i += 1) diode.process(new Float64Array([0]));
		const diodeVolts = diode.nodeVoltageSnapshot()[0]?.voltages ?? [];
		for (const v of diodeVolts) expect(Math.abs(v)).toBeLessThan(1e-12);

		const gateProgram = compileGateCircuit("jfet", "Circuit.Jfet", "J112");
		const gate = new ReferenceRuntime(structuredClone(gateProgram));
		gate.prepare(SR, { ...TRAPEZOID, maxNewtonIterations: 64 });
		for (let i = 0; i < 4; i += 1) gate.process(new Float64Array([0]));
		const gateVolts = gate.nodeVoltageSnapshot()[0]?.voltages ?? [];
		// Gate node (2) and stiff source node (3), measured with the DC gate
		// in place. Loose tolerance: the reference and wasm operating-point
		// solves differ in their last digits (~4e-9) regardless of branches.
		expect(Math.abs((gateVolts[2] ?? 0) - 0.30292632256409668)).toBeLessThan(1e-7);
		expect(Math.abs((gateVolts[3] ?? 0) - 4.4999958029260201)).toBeLessThan(1e-7);
	});
});

describe.skipIf(!wasmBinaryPresent)(
	`DC operating point, wasm console${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`,
	() => {
		async function operatingPoint(program: Program): Promise<number[]> {
			const engine = await V2WasmEngine.create(structuredClone(program));
			try {
				engine.prepare({ sampleRate: SR, ...TRAPEZOID, maxNewtonIterations: 64 });
				const volts: number[] = [];
				program.blocks.forEach((block, blockIndex) => {
					if (block.kind !== "mna") return;
					for (let node = 0; node < block.nodeCount; node += 1) {
						volts.push(engine.getOperatingPointNode(blockIndex, node));
					}
				});
				return volts;
			} finally {
				engine.destroy();
			}
		}

		it("diode circuit operating point is the unmodified all-zero solution", async () => {
			const volts = await operatingPoint(compileFixture());
			expect(volts).toHaveLength(4);
			for (const v of volts) expect(Math.abs(v)).toBeLessThan(1e-12);
		});

		it("gate circuit operating point matches the unmodified build to 1e-9 V", async () => {
			const volts = await operatingPoint(
				compileGateCircuit("jfet", "Circuit.Jfet", "J112"),
			);
			expect(volts).toHaveLength(4);
			expect(Math.abs(volts[1] ?? 0)).toBeLessThan(1e-12);
			// Fails (3.9e-9 V shift) if either downward branch is allowed back
			// into the DC operating-point solve.
			expect(Math.abs((volts[2] ?? 0) - 0.30292632649147)).toBeLessThan(1e-9);
			expect(Math.abs((volts[3] ?? 0) - 4.49999580292602)).toBeLessThan(1e-9);
		});
	},
);
