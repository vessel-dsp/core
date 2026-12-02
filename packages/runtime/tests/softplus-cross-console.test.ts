// Cross-console parity for the softplus FET path with a floating rail.
//
// The CD4069 fixture has one inverter whose Vdd pin reaches nothing. Its N-channel stamp
// carries the owner-admitted `subthresholdVolts` 0.10254, so this exercises the softplus
// branch on a channel that is below threshold for part of the drive, while the P-channel
// stamp stays on the hard cutoff and the floating rail is touched only by switched-off
// channels. The same program must render the same audio on the TypeScript reference
// runtime and the C++/WASM console.
//
// Skips BY NAME when the compiled artifact is absent (`wasm-presence.ts`).
import { describe, expect, it } from "bun:test";
import { compile, pedalPartCatalog, type Program } from "@vessel-dsp/compiler";
import { floatingSupplyInverter } from "@vessel-dsp/compiler/fixtures/circuits";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent, WASM_SKIP_REASON } from "./wasm-presence";

const SR = 48000;
const N = 2048;

function compileFixture(): Program {
	const result = compile(floatingSupplyInverter, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(`floating-supply inverter should compile: ${result.status}`);
	}
	return result.program;
}

function tone(): Float64Array {
	const out = new Float64Array(N);
	for (let i = 0; i < N; i += 1) {
		out[i] = 0.05 * Math.sin((2 * Math.PI * 1000 * i) / SR);
	}
	return out;
}

function rms(x: ArrayLike<number>): number {
	let energy = 0;
	for (let i = 0; i < x.length; i += 1) energy += (x[i] as number) ** 2;
	return Math.sqrt(energy / x.length);
}

function relRms(a: ArrayLike<number>, b: ArrayLike<number>): number {
	let diff2 = 0;
	let b2 = 0;
	for (let i = 0; i < a.length; i += 1) {
		const d = (a[i] as number) - (b[i] as number);
		diff2 += d * d;
		b2 += (b[i] as number) ** 2;
	}
	return Math.sqrt(diff2 / a.length) / Math.max(Math.sqrt(b2 / a.length), 1e-12);
}

describe.skipIf(!wasmBinaryPresent)(
	`softplus FET cross-console parity with a floating rail${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`,
	() => {
		it("compiles the CD4069 N stamp with the admitted softplus values and the P stamp on the hard cutoff", () => {
			const program = compileFixture();
			const fets = program.blocks.flatMap((block) =>
				block.kind === "mna"
					? block.stamps.flatMap((stamp) =>
							stamp.kind === "fet" ? [stamp] : [],
						)
					: [],
			);
			expect(fets).toHaveLength(2);
			const p = fets.find((stamp) => stamp.channel === "p");
			const n = fets.find((stamp) => stamp.channel === "n");
			expect(p?.thresholdVolts).toBe(1.5);
			expect(p?.transconductance).toBe(0.005);
			expect(p?.subthresholdVolts).toBe(0);
			expect(n?.thresholdVolts).toBe(1.43);
			expect(n?.transconductance).toBe(1.45e-3);
			expect(n?.subthresholdVolts).toBe(0.10254);
		});

		it("renders the same audio on both consoles", async () => {
			const program = compileFixture();
			// The parity claim is about the softplus path; assert the compiled program
			// actually carries it before comparing the consoles.
			const nStamp = program.blocks
				.flatMap((block) =>
					block.kind === "mna"
						? block.stamps.flatMap((stamp) =>
								stamp.kind === "fet" && stamp.channel === "n" ? [stamp] : [],
							)
						: [],
				)
				.find(() => true);
			expect(nStamp?.subthresholdVolts).toBe(0.10254);
			const input = tone();

			const ts = new ReferenceRuntime(structuredClone(program));
			ts.prepare(SR, { maxNewtonIterations: 64 });
			const tsOut = ts.process(input);

			const engine = await V2WasmEngine.create(structuredClone(program));
			try {
				engine.prepare({ sampleRate: SR, maxNewtonIterations: 64 });
				const cppOut = new Float32Array(N);
				engine.processBlock(Float32Array.from(input), cppOut);

				// Agreement is not two silences.
				expect(rms(tsOut)).toBeGreaterThan(1e-6);
				expect(rms(cppOut)).toBeGreaterThan(1e-6);
				expect(relRms(cppOut, tsOut)).toBeLessThan(1e-5);
				console.log(
					`softplus cross-console RMS: TS ${rms(tsOut).toExponential(6)} V, WASM ${rms(cppOut).toExponential(6)} V, rel ${relRms(cppOut, tsOut).toExponential(3)}`,
				);
			} finally {
				engine.destroy();
			}
		});
	},
);
