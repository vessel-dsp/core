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
import { compile, pedalPartCatalog } from "@vessel-dsp/compiler";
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
		outputRms: Math.sqrt(sum / output.length),
	};
}

describe("a cut-off FET's companion is not a memory element", () => {
	it("leaves a floating supply rail costing no iterations", () => {
		const floating = run(floatingSupplyInverter);
		const grounded = run(floatingSupplyInverterGrounded);

		// Both solve. The floating rail may take a sample of its own to settle the operating
		// point, but it must not tax every sample the way a per-iteration memory would.
		expect(grounded.nonConverged).toBe(0);
		expect(floating.nonConverged).toBe(0);
		expect(floating.meanIterations).toBeLessThanOrEqual(
			grounded.meanIterations + 1,
		);
		expect(floating.peakIterations).toBeLessThanOrEqual(
			grounded.peakIterations + 2,
		);
	});

	it("renders the same audio as the same circuit with the rail grounded", () => {
		const floating = run(floatingSupplyInverter);
		const grounded = run(floatingSupplyInverterGrounded);
		expect(floating.outputRms).toBeCloseTo(grounded.outputRms, 9);
	});
});
