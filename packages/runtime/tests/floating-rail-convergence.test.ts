// The cut-off FET's companion stamp, as a convergence contract.
//
// A FET whose gate is below threshold carries no channel current. Its stamp must therefore
// carry no current and no derivative -- `I = 0`, `dI/dv = 0`. Pairing zero current with a
// token `gds` is not a harmless conditioning fudge: a companion stamp linearises
// `I ~= I0 + g*(v - v0)`, so `{I0: 0, g: g}` stamps `g*v = g*v0`, a source holding the
// device's previous drain-source voltage. Where an off channel is the only element touching
// a net -- a CMOS inverter's Vdd pin left unconnected, which is how a CD4069 is driven as a
// voltage-controlled resistor -- that pseudo-memory makes Newton relax the net by a fixed
// factor per iteration instead of solving it.
//
// The fixture is synthetic and the assertion compares the same copper with the pin grounded,
// so nothing here is a count for a named pedal: the contract is that a floating rail costs
// the solve nothing.

import { describe, expect, it } from "bun:test";
import { compile, type Program, type Stamp, pedalPartCatalog } from "@vessel-dsp/compiler";
import {
	floatingSupplyInverter,
	floatingSupplyInverterGrounded,
} from "@vessel-dsp/compiler/fixtures/circuits";
import { ReferenceRuntime } from "../src/reference-runtime";

const SAMPLE_RATE = 48_000;
const SETTLE_SAMPLES = 4_800;
const WINDOW_SAMPLES = 200;
const INPUT_AMPLITUDE = 0.5;

type Run = {
	readonly meanIterations: number;
	readonly peakIterations: number;
	readonly nonConverged: number;
	readonly operatingPointFailures: number;
	readonly outputRms: number;
};

function run(source: string): Run {
	const result = compile(source, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(
			`fixture did not compile: ${JSON.stringify(result.reasons)}`,
		);
	}
	const runtime = new ReferenceRuntime(result.program);
	runtime.prepare(SAMPLE_RATE);
	runtime.process(new Float64Array(SETTLE_SAMPLES));
	const before = runtime.telemetry();
	const input = new Float64Array(WINDOW_SAMPLES);
	for (let index = 0; index < input.length; index += 1) {
		input[index] =
			INPUT_AMPLITUDE * Math.sin((2 * Math.PI * 1000 * index) / SAMPLE_RATE);
	}
	const output = runtime.process(input);
	const after = runtime.telemetry();
	let sum = 0;
	for (const value of output) {
		sum += value * value;
	}
	return {
		meanIterations:
			(after.totalIterations - before.totalIterations) / input.length,
		peakIterations: after.peakIterations,
		nonConverged: after.nonConvergedSamples - before.nonConvergedSamples,
		operatingPointFailures: after.operatingPointFailures,
		outputRms: Math.sqrt(sum / output.length),
	};
}

/**
 * One FET stamp into a four-node matrix, so the device's own contribution to the
 * operating-point and transient systems can be read directly. Nodes: 0 ground, 1 gate,
 * 2 drain, 3 source. This is the smallest form of the FAILURE the two passes must differ
 * on: a cut-off channel carries no current, so its only conditioning contribution is the
 * operating-point floor, and it must not contribute one to the transient.
 */
function stampFet(
	dc: boolean,
	solution: readonly number[],
): { matrix: number[][]; rhs: number[] } {
	const stamp: Stamp = {
		kind: "fet",
		gate: 1,
		drain: 2,
		source: 3,
		channel: "n",
		thresholdVolts: 2,
		transconductance: 0.005,
		channelLengthModulation: 0,
		subthresholdVolts: 0,
		gateSaturationCurrent: 0,
		gateOnsetVolts: 0,
		gateScaleVolts: 1,
	};
	const runtime = new ReferenceRuntime({
		blocks: [],
		controls: [],
		order: [],
	} as unknown as Program);
	const inner = runtime as unknown as {
		sampleRate: number;
		applyStamp: (
			stamp: Stamp,
			matrix: number[][],
			rhs: number[],
			block: unknown,
			dt: number,
			state: number[],
			solution: readonly number[],
			input: number,
			dc: boolean,
			sourceScale: number,
			blockIndex: number,
		) => void;
	};
	inner.sampleRate = SAMPLE_RATE;
	const size = 4;
	const matrix = Array.from({ length: size }, () =>
		new Array<number>(size).fill(0),
	);
	const rhs = new Array<number>(size).fill(0);
	const block = {
		kind: "mna",
		id: "fet-floor-test",
		nodeCount: 4,
		auxCount: 0,
		stamps: [stamp],
	};
	inner.applyStamp(
		stamp,
		matrix,
		rhs,
		block,
		1 / SAMPLE_RATE,
		new Array<number>(8).fill(0),
		solution,
		0,
		dc,
		1,
		0,
	);
	return { matrix, rhs };
}

describe("a cut-off FET's companion is not a memory element", () => {
	it("leaves a floating supply rail costing no iterations", () => {
		const floating = run(floatingSupplyInverter);
		const grounded = run(floatingSupplyInverterGrounded);

		// Both solve. The floating rail may take a sample of its own to settle the operating
		// point, but it must not tax every sample the way a per-iteration memory would.
		expect(grounded.operatingPointFailures).toBe(0);
		expect(floating.operatingPointFailures).toBe(0);
		expect(grounded.nonConverged).toBe(0);
		expect(floating.nonConverged).toBe(0);
		expect(floating.meanIterations).toBeLessThanOrEqual(
			grounded.meanIterations + 1,
		);
		expect(floating.peakIterations).toBeLessThanOrEqual(
			grounded.peakIterations + 2,
		);
	});

	it("keeps the conditioning floor in the operating point, not in the transient", () => {
		// Gate 0 V, drain 5 V, source 0 V: off. The drain-source term is the only thing
		// that can condition a floating node, and it belongs to the operating-point
		// continuation alone.
		const cutOff = [0, 0, 5, 0];
		const dc = stampFet(true, cutOff);
		const transient = stampFet(false, cutOff);
		expect(dc.matrix[2]?.[3]).toBe(-1e-12);
		expect(dc.matrix[3]?.[3]).toBe(1e-12);
		// The floor is a continuation memory, not a resistor: it carries the previous
		// drain-source voltage on the right-hand side (5 V across, 1e-12 S).
		expect(dc.rhs[2]).toBe(5e-12);
		expect(dc.rhs[3]).toBe(-5e-12);
		expect(transient.matrix[2]?.[3]).toBe(0);
		expect(transient.matrix[3]?.[3]).toBe(0);
		expect(transient.rhs[2]).toBe(0);
		expect(transient.rhs[3]).toBe(0);

		// Saturated (gate 5 V, drain 5 V, source 0 V, drive 3 V): the channel current
		// does not depend on vds with lambda 0, so the operating-point pass needs the
		// same conditioning floor; the transient keeps only the true law and is driven
		// by the channel current alone.
		const saturated = [0, 5, 5, 0];
		const dcSaturated = stampFet(true, saturated);
		expect(dcSaturated.matrix[2]?.[2]).toBeGreaterThanOrEqual(1e-12);
		const transientSaturated = stampFet(false, saturated);
		expect(transientSaturated.matrix[2]?.[2]).toBe(0);
		expect(transientSaturated.rhs[2]).not.toBe(0);
	});

	it("renders the same audio as the same circuit with the rail grounded", () => {
		const floating = run(floatingSupplyInverter);
		const grounded = run(floatingSupplyInverterGrounded);
		expect(floating.outputRms).toBeCloseTo(grounded.outputRms, 9);
	});
});
