// A pedal with two output jacks renders both: tests/fixtures/interchange/dual-output.vdsp has
// output A a first-order RC low-pass tap and output B a first-order RC high-pass tap of one
// input, both with the corner fc = 1 / (2 pi R C) = 1 / (2 pi * 1k * 100n) = 1591.5 Hz.
// A first-order section's gain is 1/sqrt(1+(f/fc)^2) for the low-pass and
// (f/fc)/sqrt(1+(f/fc)^2) for the high-pass, derived here from R and C, not read off the output.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "@vessel-dsp/runtime";

const SR = 48_000;
const FC = 1 / (2 * Math.PI * 1000 * 100e-9);
const source = readFileSync(join(import.meta.dir, "fixtures/interchange/dual-output.vdsp"), "utf8");

function program() {
	const result = compile(source);
	if (result.status !== "ok") throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	return result.program;
}

function runtime() {
	const rt = new ReferenceRuntime(program());
	rt.prepare(SR, { integrator: "trapezoid", oversample: 1 });
	return rt;
}

function sine(freq: number, len: number): Float64Array {
	return Float64Array.from({ length: len }, (_, i) => 0.1 * Math.sin((2 * Math.PI * freq * i) / SR));
}

// RMS over the settled second half (a peak read off a 5-samples-per-cycle sine is not the peak).
function rms(b: Float64Array): number {
	let sum = 0;
	const start = b.length >> 1;
	for (let i = start; i < b.length; i += 1) sum += (b[i] as number) ** 2;
	return Math.sqrt(sum / (b.length - start));
}

// The trapezoid rule is the bilinear transform: an analogue corner at fc lands where
// tan(pi f / SR) = tan(pi fc / SR), so the law the solver must follow is the analogue one with the
// frequency ratio warped to tan(pi f / SR) / tan(pi fc / SR).
const warp = (f: number) => Math.tan((Math.PI * f) / SR) / Math.tan((Math.PI * FC) / SR);
const gainLow = (f: number) => 1 / Math.sqrt(1 + warp(f) ** 2);
const gainHigh = (f: number) => warp(f) / Math.sqrt(1 + warp(f) ** 2);

describe("a pedal with two output jacks", () => {
	test("the program says where each output is read", () => {
		const p = program();
		expect(p.outputChannels?.map((c) => c.id)).toEqual(["JOUTA", "JOUTB"]);
		for (const c of p.outputChannels ?? []) {
			expect(typeof c.blockId).toBe("string");
			expect(typeof c.row).toBe("number");
		}
		const [a, b] = p.outputChannels ?? [];
		expect(`${a?.blockId}:${a?.row}`).not.toBe(`${b?.blockId}:${b?.row}`);
	});

	for (const f of [100, 10_000]) {
		test(`${f} Hz: A follows the low-pass law and B the high-pass law`, () => {
			const rt = runtime();
			const input = sine(f, 8192);
			const a = new Float64Array(8192);
			const b = new Float64Array(8192);
			rt.processBlockMulti([input], [a, b]);
			const drive = rms(input);
			// Within 3 percent of the bilinear law for the corner derived from R and C.
			expect(Math.abs(rms(a) / drive / gainLow(f) - 1)).toBeLessThan(0.03);
			expect(Math.abs(rms(b) / drive / gainHigh(f) - 1)).toBeLessThan(0.03);
		});
	}

	test("the two outputs are different signals", () => {
		const rt = runtime();
		const a = new Float64Array(8192);
		const b = new Float64Array(8192);
		rt.processBlockMulti([sine(100, 8192)], [a, b]);
		expect(rms(a)).toBeGreaterThan(5 * rms(b));
	});

	test("the wrong number of output buffers throws", () => {
		const rt = runtime();
		expect(() => rt.processBlockMulti([sine(100, 64)], [new Float64Array(64)])).toThrow(/output/);
	});
});
