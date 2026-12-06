// The Lobatto IIIA integrator as the factor-1 default: the contract both consoles hold.
//
// Claim lane: runtime formulation and cross-console agreement. What these prove: where the default engages and where
// it does not, that the two consoles run the same integrator from the same program (single block and composed),
// that the output half-band starts at the circuit's resting level, that `reset()` and a second `prepare` start clean,
// and that the integrator removes the trapezoid's frequency warping on a circuit with a known transfer function.
// What they cannot prove: that any real pedal sounds right (corpus identity is out of scope), or the rescue ladder's
// behaviour on a hard circuit (the C++ ladder is covered by the engine-shift gate, not here).
//
// Every other test that wants the trapezoid pins it with `TRAPEZOID` (`integrator.ts`); the ones that follow the
// default are the ones here and the cross-console rows that pass no pin.
import { describe, expect, it } from "bun:test";
import { compile, emptyRegistry, type Program } from "@vessel-dsp/compiler";
import {
	beltonBrickReverb,
	clippingOverdriveStage,
	emitterFollower,
	hybridDelayPedal,
	rcLowPass,
	resistorDivider,
	rlLowPass,
} from "@vessel-dsp/compiler/fixtures/circuits";
import {
	digitalDelayLineRegistry,
	fixtureRegistry,
} from "@vessel-dsp/compiler/fixtures/registry";
import { pedalPartCatalog } from "@vessel-dsp/compiler";
import { ReferenceRuntime, RuntimeError } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent, WASM_SKIP_REASON } from "./wasm-presence";
import { TRAPEZOID } from "./integrator";

const RATE = 48_000;

function programFor(source: string, registry = emptyRegistry): Program {
	const result = compile(source, { registry });
	if (result.status !== "ok") {
		throw new Error(`fixture no longer compiles: ${JSON.stringify(result.reasons ?? result)}`);
	}
	return result.program;
}

function sine(length: number, hz: number, amplitude: number): Float64Array {
	const input = new Float64Array(length);
	for (let index = 0; index < length; index += 1) {
		input[index] = amplitude * Math.sin((2 * Math.PI * hz * index) / RATE);
	}
	return input;
}

function maxDelta(a: ArrayLike<number>, b: ArrayLike<number>): number {
	let worst = 0;
	for (let index = 0; index < a.length; index += 1) {
		worst = Math.max(worst, Math.abs((a[index] as number) - (b[index] as number)));
	}
	return worst;
}

/** Least-squares amplitude of `hz` over the second half of a render, so the latency and the settle are both past. */
function amplitudeAt(output: ArrayLike<number>, hz: number): number {
	const from = Math.floor(output.length / 2);
	let cc = 0;
	let cs = 0;
	let ss = 0;
	let tc = 0;
	let ts = 0;
	for (let index = from; index < output.length; index += 1) {
		const phase = (2 * Math.PI * hz * index) / RATE;
		const cos = Math.cos(phase);
		const sin = Math.sin(phase);
		cc += cos * cos;
		cs += cos * sin;
		ss += sin * sin;
		tc += (output[index] as number) * cos;
		ts += (output[index] as number) * sin;
	}
	const det = cc * ss - cs * cs;
	return Math.hypot((tc * ss - ts * cs) / det, (cc * ts - cs * tc) / det);
}

function renderTs(program: Program, input: Float64Array, options?: object): Float64Array {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(RATE, options);
	return runtime.process(input);
}

async function renderWasm(program: Program, input: Float64Array, options?: object): Promise<Float64Array> {
	const engine = await V2WasmEngine.create(program);
	engine.prepare({ sampleRate: RATE, ...options });
	const out = new Float64Array(input.length);
	for (let index = 0; index < input.length; index += 1) {
		out[index] = engine.processSample(input[index] as number);
	}
	engine.destroy();
	return out;
}

describe("Lobatto default: where it engages (TS console)", () => {
	const qualifying = [
		["resistor divider", resistorDivider],
		["RC low-pass", rcLowPass],
		["clipping overdrive stage", clippingOverdriveStage],
	] as const;

	for (const [name, source] of qualifying) {
		it(`${name}: the default is Lobatto, with its 19.5-sample latency`, () => {
			const runtime = new ReferenceRuntime(programFor(source));
			runtime.prepare(RATE);
			expect(runtime.lobattoActive()).toBe(true);
			expect(runtime.oversampleLatency()).toBe(19.5);
		});

		it(`${name}: the pin, and any factor above 1, run the trapezoid`, () => {
			const program = programFor(source);
			const pinned = new ReferenceRuntime(program);
			pinned.prepare(RATE, TRAPEZOID);
			expect(pinned.lobattoActive()).toBe(false);
			expect(pinned.oversampleLatency()).toBe(0);
			const doubled = new ReferenceRuntime(program);
			doubled.prepare(RATE, { oversample: 2 });
			expect(doubled.lobattoActive()).toBe(false);
		});

		it(`${name}: the strict option engages it, and refuses above factor 1`, () => {
			const program = programFor(source);
			const runtime = new ReferenceRuntime(program);
			runtime.prepare(RATE, { integrator: "lobatto" });
			expect(runtime.lobattoActive()).toBe(true);
			const doubled = new ReferenceRuntime(program);
			expect(() => doubled.prepare(RATE, { integrator: "lobatto", oversample: 2 })).toThrow(RuntimeError);
		});
	}

	it("an integrator outside the closed vocabulary is refused by name, not read as the trapezoid", () => {
		const runtime = new ReferenceRuntime(programFor(rcLowPass));
		expect(() => runtime.prepare(RATE, { integrator: "lobato" as never })).toThrow(/integrator must be/);
		expect(() => runtime.prepare(RATE, { integrator: true as never })).toThrow(/integrator must be/);
	});

	it("a program with an inductor stays on the trapezoid by default and is refused by the strict option", () => {
		const program = programFor(rlLowPass);
		const byDefault = new ReferenceRuntime(program);
		byDefault.prepare(RATE);
		expect(byDefault.lobattoActive()).toBe(false);
		expect(byDefault.oversampleLatency()).toBe(0);
		const strict = new ReferenceRuntime(program);
		expect(() => strict.prepare(RATE, { integrator: "lobatto" })).toThrow(RuntimeError);
	});

	it("a second prepare on the same runtime starts from the circuit's rest, like a fresh one", () => {
		const program = programFor(clippingOverdriveStage);
		const input = sine(2_000, 440, 0.5);
		const fresh = renderTs(program, input);
		const runtime = new ReferenceRuntime(program);
		runtime.prepare(RATE);
		runtime.process(sine(3_000, 220, 0.8));
		runtime.prepare(RATE);
		expect(maxDelta(runtime.process(input), fresh)).toBe(0);
	});
});

describe("Lobatto default: what it does to the signal", () => {
	it("the output half-band starts at the resting level: a DC-biased output plays it from sample 0", () => {
		// An emitter follower is DC-coupled: its output rests at 3.8 V with no input, so a half-band that started from zero
		// would ramp up over about twenty samples.
		const program = programFor(emitterFollower);
		const silence = new Float64Array(400);
		const trapezoid = renderTs(program, silence, TRAPEZOID);
		const lobatto = renderTs(program, silence);
		// Control: the rest is far from zero, so the ramp would be seen.
		expect(Math.abs(trapezoid[0] as number)).toBeGreaterThan(3);
		expect(maxDelta(lobatto, trapezoid)).toBeLessThan(1e-3);
	});

	it("removes the trapezoid's frequency warping: 8 kHz through a 1.6 kHz RC low-pass reads the analytic gain", () => {
		const program = programFor(rcLowPass);
		const hz = 8_000;
		const input = sine(9_600, hz, 0.25);
		const analytic = 0.25 / Math.sqrt(1 + (hz / (1 / (2 * Math.PI * 10e3 * 10e-9))) ** 2);
		const trapezoidError = Math.abs(amplitudeAt(renderTs(program, input, TRAPEZOID), hz) - analytic);
		const lobattoError = Math.abs(amplitudeAt(renderTs(program, input), hz) - analytic);
		// Control: the trapezoid is measurably off here (it warps), so the comparison can fail.
		expect(trapezoidError / analytic).toBeGreaterThan(0.01);
		expect(lobattoError / analytic).toBeLessThan(0.005);
		expect(lobattoError).toBeLessThan(trapezoidError / 4);
	});
});

describe.skipIf(!wasmBinaryPresent)(`Lobatto default: the two consoles run the same integrator (${WASM_SKIP_REASON})`, () => {
	const single = [
		["resistor divider", resistorDivider],
		["RC low-pass", rcLowPass],
		["clipping overdrive stage", clippingOverdriveStage],
	] as const;

	for (const [name, source] of single) {
		it(`${name}: the WASM console defaults to Lobatto and agrees with the TS console`, async () => {
			const program = programFor(source);
			const engine = await V2WasmEngine.create(program);
			engine.prepare({ sampleRate: RATE });
			expect(engine.lobattoActive()).toBe(true);
			expect(engine.oversampleLatency()).toBe(19.5);
			engine.destroy();
			const input = sine(4_800, 330, 0.4);
			input[0] = 1;
			expect(maxDelta(renderTs(program, input), await renderWasm(program, input))).toBeLessThan(1e-9);
		});

		it(`${name}: the pin runs the trapezoid on the WASM console too`, async () => {
			const engine = await V2WasmEngine.create(programFor(source));
			engine.prepare({ sampleRate: RATE, ...TRAPEZOID });
			expect(engine.lobattoActive()).toBe(false);
			expect(engine.oversampleLatency()).toBe(0);
			engine.destroy();
		});
	}

	it("the WASM console refuses an integrator outside the closed vocabulary, and the strict option an inductor", async () => {
		const engine = await V2WasmEngine.create(programFor(rcLowPass));
		expect(() => engine.prepare({ sampleRate: RATE, integrator: "lobato" as never })).toThrow(/integrator must be/);
		engine.prepare({ sampleRate: RATE, integrator: "lobatto" });
		expect(engine.lobattoActive()).toBe(true);
		engine.destroy();
		const inductor = await V2WasmEngine.create(programFor(rlLowPass));
		expect(() => inductor.prepare({ sampleRate: RATE, integrator: "lobatto" })).toThrow();
		inductor.destroy();
	});

	it("a program with an inductor stays on the trapezoid on the WASM console, without a refusal", async () => {
		const engine = await V2WasmEngine.create(programFor(rlLowPass));
		engine.prepare({ sampleRate: RATE });
		expect(engine.lobattoActive()).toBe(false);
		engine.destroy();
	});

	it("composed blocks run once per stage on both consoles and agree: digital delay, brigade delay, reverb", async () => {
		const cases = [
			{ source: hybridDelayPedal, registry: digitalDelayLineRegistry, samples: 24_000 },
			{ source: hybridDelayPedal, registry: fixtureRegistry, samples: 24_000 },
			{ source: beltonBrickReverb, registry: pedalPartCatalog, samples: 48_000 },
		] as const;
		for (const { source, registry, samples } of cases) {
			const program = programFor(source, registry);
			const input = sine(samples, 220, 0.5);
			input[0] = 1;
			const runtime = new ReferenceRuntime(program);
			runtime.prepare(RATE);
			expect(runtime.lobattoActive()).toBe(true);
			expect(maxDelta(renderTs(program, input), await renderWasm(program, input))).toBeLessThan(1e-9);
		}
	}, 120_000);

	it("the WASM reset() puts the engine back to a fresh prepare", async () => {
		const program = programFor(clippingOverdriveStage);
		const input = sine(2_000, 440, 0.5);
		const engine = await V2WasmEngine.create(program);
		engine.prepare({ sampleRate: RATE });
		const run = () => {
			const out = new Float64Array(input.length);
			for (let index = 0; index < input.length; index += 1) {
				out[index] = engine.processSample(input[index] as number);
			}
			return out;
		};
		const first = run();
		run();
		engine.reset();
		expect(maxDelta(run(), first)).toBe(0);
		engine.destroy();
	});

	it("the WASM output half-band is primed too: a DC-biased output plays from sample 0 on both consoles", async () => {
		const program = programFor(emitterFollower);
		const silence = new Float64Array(400);
		const rest = renderTs(program, silence, TRAPEZOID);
		expect(Math.abs(rest[0] as number)).toBeGreaterThan(3);
		expect(maxDelta(await renderWasm(program, silence), rest)).toBeLessThan(1e-3);
		expect(maxDelta(await renderWasm(program, silence), renderTs(program, silence))).toBeLessThan(1e-9);
	});
});
