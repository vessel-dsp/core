// TWO ENGINES IN ONE PROCESS, the first one having run a retry attempt.
//
// The retry ladder's last rung (pseudo-transient continuation) writes one block's unknowns
// through two shared buffers. On 508ba89 those buffers were sized in `prepare()` *before*
// `blockScratch_` was built, so they were empty, and the pseudo-transient rung wrote `size`
// doubles past a zero-length allocation: the heap was corrupted, and the next engine created in
// the same wasm module then threw from `prepare()`. That is the failure this test pins: a small
// nonlinear circuit, an iteration cap low enough that the direct solve cannot converge, so the
// ladder runs (and its last rung runs), and then a *second* engine that must prepare and render.
//
// Nothing here is a pedal: the fixture is a two-inverter CMOS stage from the compiler's own
// synthetic fixture module, and the assertions are about engine lifecycle and finiteness.

import { describe, expect, it } from "bun:test";
import { compile, pedalPartCatalog } from "@vessel-dsp/compiler";
import { floatingSupplyInverter } from "@vessel-dsp/compiler/fixtures/circuits";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { TRAPEZOID } from "./integrator";

const SAMPLE_RATE = 48_000;

/** A program whose blocks are nonlinear, so a one-iteration cap cannot converge. */
type Engine = Awaited<ReturnType<typeof V2WasmEngine.create>>;

async function createEngine(maxNewtonIterations: number): Promise<Engine> {
	const result = compile(floatingSupplyInverter, { registry: pedalPartCatalog, ambientTemperatureC: 22 });
	if (result.status !== "ok") {
		throw new Error(`fixture did not compile: ${JSON.stringify(result.reasons)}`);
	}
	const engine = await V2WasmEngine.create(result.program);
	engine.prepare({ ...TRAPEZOID, sampleRate: SAMPLE_RATE, maxNewtonIterations });
	return engine;
}

describe("engine lifecycle after a retry attempt", () => {
	it("a second engine prepares and runs after the first one's retry ladder ran", async () => {
		// One iteration is below what any nonlinear sample needs, so the direct solve fails at
		// sample 0 and the ladder runs -- including its last rung, whose buffers are the ones that
		// were empty on 508ba89.
		const first = await createEngine(1);
		for (let o = 0; o < 8; o++) {
			first.processSample(0.1 * Math.sin((2 * Math.PI * 220 * o) / SAMPLE_RATE));
		}
		expect(first.getUndampedRetryTelemetry().iterations).toBeGreaterThan(0);

		// The defect: this module has already written out of bounds, so this throws on 508ba89.
		const second = await createEngine(1024);
		const input = new Float32Array(128);
		const output = new Float32Array(128);
		for (let n = 0; n < 128; n++) input[n] = 0.1 * Math.sin((2 * Math.PI * 220 * n) / SAMPLE_RATE);
		second.processBlock(input, output);
		for (let n = 0; n < 128; n++) expect(Number.isFinite(output[n])).toBe(true);
		// and the second engine actually solved something
		expect(second.getLastIterationCount()).toBeGreaterThan(0);
	});
});
