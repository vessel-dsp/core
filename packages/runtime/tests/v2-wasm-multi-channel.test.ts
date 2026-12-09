// Acceptance tests for MULTI-CHANNEL audio on the WASM console (`V2WasmEngine`),
// the C++/Emscripten counterpart to `tests/multi-channel-audio.test.ts` (which covers
// the TypeScript `ReferenceRuntime`).
//
// The WASM engine now renders a multi-channel program through
// `V2WasmEngine.processBlockMulti(inputs, outputs)`:
//   - the C++ `input-source` stamp parses the optional numeric `channel` the compiler
//     emits for a multi-input program, and reads that channel's staged sample;
//   - `processBlockMulti` stages one input buffer per channel, checks the count against
//     the program's `inputChannels`, and refuses (loudly) any configuration that is not
//     the held path -- per-channel resampling / Lobatto are NOT implemented, and it would
//     rather throw than silently render one channel;
//   - only the first output buffer is written, like `ReferenceRuntime.processBlockMulti`.
//
// Tolerances: the Mini Mixer jack-drive / mute / superposition checks REUSE the exact
// checks and bounds from `tests/multi-channel-audio.test.ts` (they are qualitative or
// 1e-3-relative, far looser than the ~6e-8 Float32 rounding the WASM console adds, so no
// tolerance needed loosening). The cross-console parity check reuses the 1e-9 per-sample
// bound the existing "agrees between the two consoles" tests use; because the WASM
// `processBlockMulti` output is Float32 by contract while the reference's is Float64, the
// reference is rounded to Float32 before comparison -- the same 1e-9 tolerance, applied at
// the precision the WASM console actually produces (measured: bit-identical, max diff 0).

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { compile } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent, WASM_SKIP_REASON } from "./wasm-presence";
import { TRAPEZOID } from "./integrator";

const SR = 44_100;
const MINI_MIXER_VDSP = join(import.meta.dir, "../../../tests/fixtures/interchange/mini-mixer.vdsp");

function compileOrFail(source: string) {
	const result = compile(source);
	if (result.status !== "ok") {
		throw new Error(`fixture did not compile: ${JSON.stringify(result.reasons)}`);
	}
	return result.program;
}

function sine(freq: number, amp: number, len: number): Float64Array {
	const buffer = new Float64Array(len);
	for (let index = 0; index < len; index += 1) {
		buffer[index] = amp * Math.sin((2 * Math.PI * freq * index) / SR);
	}
	return buffer;
}

const zeros = (len: number): Float64Array => new Float64Array(len);

// Peak magnitude over the settled region (the second half), same as the reference test.
function peak(b: Float32Array | Float64Array): number {
	let p = 0;
	const start = b.length >> 1;
	for (let index = start; index < b.length; index += 1) {
		p = Math.max(p, Math.abs(b[index] as number));
	}
	return p;
}

const miniMixerProgram = compileOrFail(await Bun.file(MINI_MIXER_VDSP).text());

// Render the Mini Mixer on the WASM console. The signals are Float64 (as the reference
// test produces them); they are rounded to Float32 for the WASM, which is the precision
// `processBlockMulti` accepts. Each render gets a fresh engine so renders are isolated.
async function renderMiniMixerWasm(
	vols: readonly number[],
	signals: readonly Float64Array[],
): Promise<Float32Array> {
	const engine = await V2WasmEngine.create(structuredClone(miniMixerProgram));
	engine.prepare({ ...TRAPEZOID, sampleRate: SR, oversample: 1 });
	for (const [index, position] of vols.entries()) {
		engine.setControl(`VOL${index + 1}`, position);
	}
	const f32signals = signals.map((signal) => Float32Array.from(signal));
	const outputs = [new Float32Array(f32signals[0]?.length ?? 0)];
	engine.processBlockMulti(f32signals as Float32Array[], outputs);
	engine.destroy();
	return outputs[0] as Float32Array;
}

const suite = wasmBinaryPresent ? describe : describe.skip;
if (!wasmBinaryPresent) test(`multi-channel WASM console: ${WASM_SKIP_REASON}`, () => {});

suite("Mini Mixer on the WASM console: four input jacks drive one output", () => {
	test("each input jack drives the output, scaling with its pot", async () => {
		const N = 4096;
		for (let channel = 0; channel < 4; channel += 1) {
			const signals = [zeros(N), zeros(N), zeros(N), zeros(N)];
			signals[channel] = sine(1000, 0.2, N);
			const volsLow = [0.5, 0.5, 0.5, 0.5];
			volsLow[channel] = 0.4;
			const volsHigh = [0.5, 0.5, 0.5, 0.5];
			volsHigh[channel] = 0.8;
			const outLow = await renderMiniMixerWasm(volsLow, signals);
			const outHigh = await renderMiniMixerWasm(volsHigh, signals);
			// Non-zero: the driven jack reaches the output.
			expect(peak(outLow)).toBeGreaterThan(0);
			// Scales with its pot: a higher pot passes more signal.
			expect(peak(outHigh)).toBeGreaterThan(peak(outLow));
		}
	});

	test("VOL2 at zero with only JIN2 driven produces near-zero output", async () => {
		const N = 4096;
		const signals = [zeros(N), sine(1000, 0.2, N), zeros(N), zeros(N)];
		const out = await renderMiniMixerWasm([0.5, 0, 0.5, 0.5], signals);
		expect(peak(out)).toBeLessThan(1e-3);
	});

	test("two inputs driven together equal the sum of each driven alone", async () => {
		const N = 8192;
		const vols = [0.7, 0.6, 0.5, 0.5];
		const s0 = sine(1000, 0.2, N);
		const s1 = sine(1500, 0.15, N);
		const aloneA = await renderMiniMixerWasm(vols, [s0, zeros(N), zeros(N), zeros(N)]);
		const aloneB = await renderMiniMixerWasm(vols, [zeros(N), s1, zeros(N), zeros(N)]);
		const together = await renderMiniMixerWasm(vols, [s0, s1, zeros(N), zeros(N)]);

		let maxErr = 0;
		let maxCombined = 0;
		const start = N >> 1;
		for (let index = start; index < N; index += 1) {
			maxErr = Math.max(
				maxErr,
				Math.abs((together[index] as number) - ((aloneA[index] as number) + (aloneB[index] as number))),
			);
			maxCombined = Math.max(maxCombined, Math.abs(together[index] as number));
		}
		// Same 1e-3 RELATIVE bound as the reference test: the Mini Mixer is linear, so
		// superposition is exact in theory and the only error is the solver's convergence
		// tolerance plus Float32 rounding (~6e-8 relative), both far inside 1e-3.
		expect(maxErr / maxCombined).toBeLessThan(1e-3);
	});
});

suite("Mini Mixer: the WASM console agrees with the TypeScript console", () => {
	test("processBlockMulti matches the reference bit-for-bit at Float32 precision", async () => {
		const N = 8192;
		const vols = [0.7, 0.6, 0.5, 0.5];
		// All four jacks driven by DIFFERENT sines.
		const signals = [sine(1000, 0.2, N), sine(1500, 0.15, N), sine(800, 0.1, N), sine(2000, 0.12, N)];
		// The WASM `processBlockMulti` takes Float32; round to Float32 and feed BOTH
		// consoles the SAME values so the only difference left is the solver, not the input
		// quantization.
		const f32signals = signals.map((signal) => Float32Array.from(signal));
		const refSignals = f32signals.map((signal) => Float64Array.from(signal));

		// TypeScript reference console (Float64 out), fed the matched (Float32-rounded) inputs.
		const ref = new ReferenceRuntime(structuredClone(miniMixerProgram));
		ref.prepare(SR, { ...TRAPEZOID, oversample: 1 });
		for (const [index, position] of vols.entries()) {
			ref.setControl(`VOL${index + 1}`, position);
		}
		const refOut = new Float64Array(N);
		ref.processBlockMulti(refSignals as Float64Array[], [refOut]);

		// WASM console (Float32 out), fed the same Float32 inputs.
		const engine = await V2WasmEngine.create(structuredClone(miniMixerProgram));
		engine.prepare({ ...TRAPEZOID, sampleRate: SR, oversample: 1 });
		for (const [index, position] of vols.entries()) {
			engine.setControl(`VOL${index + 1}`, position);
		}
		const wasmOut = new Float32Array(N);
		engine.processBlockMulti(f32signals as Float32Array[], [wasmOut]);
		engine.destroy();

		// The WASM output is Float32 by contract; the reference's is Float64. Compare at the
		// precision the WASM produces: round the reference to Float32, then apply the same
		// 1e-9 per-sample bound the "agrees between the two consoles" tests use. (A direct
		// Float32-vs-Float64 comparison is dominated by the reference's own Float32 rounding,
		// ~7.4e-9 here, which would force a looser-than-1e-9 bound -- the matching this test
		// does is not looser, it is the same tolerance at matched precision. Measured: the two
		// agree to 0, bit-identical at Float32.)
		let maxErr = 0;
		const start = N >> 1;
		for (let index = start; index < N; index += 1) {
			maxErr = Math.max(
				maxErr,
				Math.abs((wasmOut[index] as number) - Math.fround(refOut[index] as number)),
			);
		}
		expect(maxErr).toBeLessThan(1e-9);
	});
});

suite("processBlockMulti refuses a wrong channel count", () => {
	test("a 4-channel program given 3 input buffers throws, naming both counts", async () => {
		const engine = await V2WasmEngine.create(structuredClone(miniMixerProgram));
		engine.prepare({ ...TRAPEZOID, sampleRate: SR, oversample: 1 });
		const N = 256;
		const threeInputs = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
		const outputs = [new Float32Array(N)];
		expect(() => engine.processBlockMulti(threeInputs as Float32Array[], outputs)).toThrow(
			/declares 4 input channel\(s\) but 3 input buffer/,
		);
		engine.destroy();
	});
});
