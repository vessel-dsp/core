// A pedal with two output jacks on the WASM console: `processBlockMulti` fills one buffer per
// declared output, and agrees with `ReferenceRuntime.processBlockMulti` on every one of them.
// Fixture: tests/fixtures/interchange/dual-output.vdsp (A = RC low-pass tap, B = RC high-pass
// tap, both with corner 1 / (2 pi * 1k * 100n) = 1591.5 Hz).
//
// Parity: the two consoles solve in double precision and agree to about 1e-16, but the WASM
// console's output is Float32 by contract, so two doubles a hair apart can round to Float32
// values one step (2^-23 relative) apart. The bound is therefore two Float32 steps relative to
// the sample plus the 1e-9 absolute bound the double-precision tests use (which covers samples near a zero crossing): at a sample of 0.06 one step
// is 3.7e-9, so 1e-9 absolute alone cannot hold at Float32.

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { compile } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { TRAPEZOID } from "./integrator";
import { WASM_SKIP_REASON, wasmBinaryPresent } from "./wasm-presence";

const SR = 48_000;
const DUAL = join(import.meta.dir, "../../../tests/fixtures/interchange/dual-output.vdsp");
const result = compile(await Bun.file(DUAL).text());
if (result.status !== "ok") throw new Error("dual-output fixture did not compile");
const program = result.program;

const sine = (freq: number, len: number) =>
	Float64Array.from({ length: len }, (_, i) => 0.1 * Math.sin((2 * Math.PI * freq * i) / SR));

function rms(b: Float32Array | Float64Array): number {
	let sum = 0;
	const start = b.length >> 1;
	for (let i = start; i < b.length; i += 1) sum += (b[i] as number) ** 2;
	return Math.sqrt(sum / (b.length - start));
}

const suite = wasmBinaryPresent ? describe : describe.skip;
if (!wasmBinaryPresent) test(`multi-output WASM console: ${WASM_SKIP_REASON}`, () => {});

async function wasm(input: Float64Array, outputCount = 2): Promise<Float32Array[]> {
	const engine = await V2WasmEngine.create(structuredClone(program));
	engine.prepare({ ...TRAPEZOID, sampleRate: SR, oversample: 1 });
	const outputs = Array.from({ length: outputCount }, () => new Float32Array(input.length));
	try {
		engine.processBlockMulti([Float32Array.from(input)], outputs);
	} finally {
		engine.destroy();
	}
	return outputs;
}

suite("a pedal with two output jacks on the WASM console", () => {
	for (const f of [100, 10_000]) {
		test(`${f} Hz: the two outputs differ the way a low-pass and a high-pass do`, async () => {
			const [a, b] = await wasm(sine(f, 8192));
			const ratio = rms(a as Float32Array) / rms(b as Float32Array);
			// The corner is 1591.5 Hz: the low-pass dominates well below it, the high-pass well above.
			if (f === 100) expect(ratio).toBeGreaterThan(5);
			else expect(ratio).toBeLessThan(0.2);
		});
	}

	test("both outputs agree with the reference runtime, sample for sample", async () => {
		// The WASM console takes Float32 input, so both consoles get the same Float32-rounded signal
		// (rounding 0.1 * sin to Float32 alone moves it by about 6e-9, which would show as a
		// difference between the consoles that is not one).
		const input = Float64Array.from(Float32Array.from(sine(700, 8192)));
		const [wa, wb] = await wasm(input);
		const ref = new ReferenceRuntime(structuredClone(program));
		ref.prepare(SR, { integrator: "trapezoid", oversample: 1 });
		const ra = new Float64Array(8192);
		const rb = new Float64Array(8192);
		ref.processBlockMulti([input], [ra, rb]);
		const worst = (w: Float32Array, r: Float64Array) => {
			let excess = 0;
			for (let i = 0; i < w.length; i += 1) {
				const ref = Math.fround(r[i] as number);
				const allowed = 2 * 2 ** -23 * Math.abs(ref) + 1e-9;
				excess = Math.max(excess, Math.abs((w[i] as number) - ref) / allowed);
			}
			return excess;
		};
		// 1 means a difference exactly at the bound.
		expect(worst(wa as Float32Array, ra)).toBeLessThanOrEqual(1);
		expect(worst(wb as Float32Array, rb)).toBeLessThanOrEqual(1);
		// Not vacuous: both outputs carry signal.
		expect(rms(wa as Float32Array)).toBeGreaterThan(1e-3);
		expect(rms(wb as Float32Array)).toBeGreaterThan(1e-3);
	});

	test("the wrong number of output buffers throws", async () => {
		await expect(wasm(sine(100, 64), 1)).rejects.toThrow(/output/);
		await expect(wasm(sine(100, 64), 3)).rejects.toThrow(/output/);
	});
});
