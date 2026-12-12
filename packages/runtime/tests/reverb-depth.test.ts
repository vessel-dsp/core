// The BTDR-3's Depth ("Room") pot: a pot across pins 7-8 / 9-10 sweeps the reverb's decay.
//
// What this pins is the mechanism, not the brick. The datasheet states no decay time or curve
// for those pins (see `reverb-depth.ts`), so the numbers asserted here are this model's own
// choices: 0.5 s with no resistance across a pin pair, 3.2 s at the datasheet's 10 kOhm.
import { describe, expect, it } from "bun:test";
import { compile, pedalPartCatalog } from "@vessel-dsp/compiler";
import type { Program } from "@vessel-dsp/compiler";
import {
	beltonBrickReverb,
	derive,
} from "@vessel-dsp/compiler/fixtures";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent, WASM_SKIP_REASON } from "./wasm-presence";

const RATE = 48_000;

const pot = (id: string, pinA: number, pinB: number, control: string): string => `  - id: ${id}
    kind: potentiometer
    name: ${id}
    sourceTypeName: Circuit.Potentiometer
    origin:
      x: 0
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: end1
        role: end
        node: ${pinA}
        position:
          x: -20
          y: 0
      - name: wiper
        role: wiper
        node: ${pinA}
        position:
          x: 0
          y: 0
      - name: end2
        role: end
        node: ${pinB}
        position:
          x: 20
          y: 0
    properties:
      Resistance: "10k"
      ControlId: "${control}"
`;

const pinTerminal = (name: string, node: number): string => `      - name: ${name}
        role: pin
        node: ${node}
        position:
          x: 0
          y: 0
`;

/** The shell's brick as a BTDR-3 with a rheostat Depth gang across each of its pot pin pairs. */
const withDepth = (gangB: boolean): string => {
	let text = derive(beltonBrickReverb, "PartNumber: BTDR-2H", "PartNumber: BTDR-3H");
	text = derive(
		text,
		"      - name: pin6_output_1",
		pinTerminal("pin7_pot_1a", 7) +
			pinTerminal("pin8_pot_1b", 8) +
			pinTerminal("pin9_pot_2a", 9) +
			pinTerminal("pin10_pot_2b", 10) +
			"      - name: pin6_output_1",
	);
	text = derive(
		text,
		"components:\n",
		`deviceInterface:
  controls:
    - id: ROOM_A
      label: ROOM
      kind: knob
      role: control
      taper: linear
    - id: ROOM_B
      label: ROOM B
      kind: knob
      role: control
      taper: linear
components:
`,
	);
	return (
		text +
		pot("VRA", 7, 8, "ROOM_A") +
		(gangB ? pot("VRB", 9, 10, "ROOM_B") : "")
	);
};

const compileOk = (source: string): Program => {
	const result = compile(source, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(`fixture no longer compiles: ${JSON.stringify(result.reasons)}`);
	}
	return result.program;
};

const combs = (program: Program) =>
	program.blocks.flatMap((block) =>
		block.kind === "composed"
			? block.positions.flatMap((position) =>
					position.ops.flatMap((op) => (op.op === "comb" ? [op] : [])),
				)
			: [],
	);

/** One burst of noise, then silence; returns the one-second rms windows after the burst. */
const tail = (render: (input: Float64Array) => Float64Array): number[] => {
	const total = RATE * 5;
	const input = new Float64Array(total);
	let state = 99;
	for (let index = 0; index < RATE * 0.4; index += 1) {
		state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
		input[index] = 0.1 * (state / 2 ** 32 - 0.5);
	}
	const out = render(input);
	return [0.5, 1.5, 2.5].map((from) => {
		let sum = 0;
		for (let index = from * RATE; index < (from + 1) * RATE; index += 1) {
			sum += (out[index] ?? 0) ** 2;
		}
		return Math.sqrt(sum / RATE);
	});
};

const renderTs = (program: Program, a: number, b: number) => (input: Float64Array) => {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(RATE);
	runtime.setControl("ROOM_A", a);
	runtime.setControl("ROOM_B", b);
	return runtime.process(input);
};

describe("BTDR-3 Depth pot", () => {
	it("sweeps two combs per gang, from 0.5 s at no resistance to 3.2 s at 10 kOhm", () => {
		const ops = combs(compileOk(withDepth(true)));
		expect(ops.map((op) => op.decaySweep?.controlId)).toEqual([
			"ROOM_A",
			"ROOM_A",
			"ROOM_B",
			"ROOM_B",
		]);
		for (const op of ops) {
			expect(op.decaySweep?.min).toBeCloseTo(0.5, 6);
			expect(op.decaySweep?.max).toBeCloseTo(3.2, 6);
		}
	});

	it("leaves a gang with no pot across its pins on the entry's fixed decay", () => {
		const ops = combs(compileOk(withDepth(false)));
		expect(ops.map((op) => op.decaySweep?.controlId)).toEqual([
			"ROOM_A",
			"ROOM_A",
			undefined,
			undefined,
		]);
		expect(ops[2]?.decaySeconds).toBe(2.5);
	});

	it("leaves a brick with no pot pins exactly as it was", () => {
		const ops = combs(compileOk(beltonBrickReverb));
		expect(ops.every((op) => op.decaySweep === undefined)).toBe(true);
		expect(ops.every((op) => op.decaySeconds === 2.5)).toBe(true);
	});

	it("lengthens the tail as the Depth pot goes up", () => {
		const program = compileOk(withDepth(true));
		const low = tail(renderTs(program, 0, 0));
		const mid = tail(renderTs(program, 0.5, 0.5));
		const high = tail(renderTs(program, 1, 1));
		// Two seconds after the burst the three decays (0.5, 1.85 and 3.2 s) sit tens of times apart.
		expect(high[2]!).toBeGreaterThan(mid[2]! * 10);
		expect(mid[2]!).toBeGreaterThan(low[2]! * 10);
		// A gang moves only its own combs: one gang up is between both down and both up.
		const oneUp = tail(renderTs(program, 1, 0));
		expect(oneUp[2]!).toBeGreaterThan(low[2]! * 10);
		expect(oneUp[2]!).toBeLessThan(high[2]!);
	}, 60_000);

	it.skipIf(!wasmBinaryPresent)(
		`agrees between the two consoles at a mid position${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`,
		async () => {
			const program = compileOk(withDepth(true));
			const expected = tail(renderTs(program, 0.3, 0.8));
			const engine = await V2WasmEngine.create(program);
			engine.prepare({ sampleRate: RATE });
			engine.setControl("ROOM_A", 0.3);
			engine.setControl("ROOM_B", 0.8);
			const got = tail((input) => {
				const out = new Float64Array(input.length);
				for (let index = 0; index < input.length; index += 1) {
					out[index] = engine.processSample(input[index]!);
				}
				return out;
			});
			engine.destroy();
			for (let index = 0; index < expected.length; index += 1) {
				expect(Math.abs(got[index]! - expected[index]!)).toBeLessThan(
					1e-6 * Math.max(1, expected[index]! * 1e6),
				);
			}
		},
		120_000,
	);
});
