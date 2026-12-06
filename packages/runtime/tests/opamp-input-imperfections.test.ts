// The op-amp stamp's input bias currents and input offset voltage reach the solver, on both consoles.
//
// Every expected value is a closed form of the circuit, never a snapshot of what the engine prints and
// never an ngspice number or a capture. A non-inverting stage with exact resistors, +-9 V rails and the
// class-default open-loop gain A = 1e5 settles to
//
//   Vo = (Ib- + k (V+ + Vos)) / (1/Rf + k/A),   k = 1/Rf + 1/Rg,   V+ = -Ib+ * Rp,
//
// where Ib is the current drawn INTO a pin (the stamp's positive sign) and Rp is the resistor between the
// input source and the + pin (zero: the source is stiff and absorbs the + bias current). For A -> infinity
// and Rp = 0 this is the textbook shift Ib- * Rf, and for Ib = 0 it is G * Vos with G = 1 + Rf/Rg.
//
// **What this proves and what it does not.** It proves each stamp field is read by the console, with the
// stated sign, in the operating point and (for the offset) in the transient, that a stiff node hides a bias
// current as it must, that a bias current on the + pin is cancelled by Rp = Rf || Rg as the textbook says, and
// that the two consoles agree to the operation. It does not prove a part's datasheet values (see
// `registry-data.test.ts`) or that a real specimen behaves so. The stage is tiny, so a Schur-eliminated block
// is not exercised here: that path is covered by the two-console parity run on the corpus movers.
//
// **Mutation control.** Flip the bias sign in one console and every sign case below fails on that console and
// the cross-console case fails; this was run by hand when the change landed (see the spike log).

import { describe, expect, it } from "bun:test";
import { compile, emptyRegistry, type Program } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { nonInvertingStage, type StageOptions } from "./non-inverting-stage";
import { WASM_SKIP_REASON, wasmBinaryPresent } from "./wasm-presence";
import { TRAPEZOID } from "./integrator";

const RATE = 48_000;
const A = 1e5;
const CASE_TIMEOUT_MS = 120_000;
/** Steady state: a few milliseconds is many time constants of every stage here. */
const DC_SAMPLES = 4800;

type Fields = {
	inputBiasPlusAmps?: number;
	inputBiasMinusAmps?: number;
	inputOffsetVolts?: number;
};

/** The compiled stage with the stamp fields set directly: the consoles' contract, independent of how a value is sourced. */
function stage(options: StageOptions, fields: Fields): Program {
	const result = compile(nonInvertingStage(options), { registry: emptyRegistry });
	if (result.status !== "ok") throw new Error(`stage did not compile: ${JSON.stringify(result).slice(0, 300)}`);
	const program = result.program;
	return {
		...program,
		blocks: program.blocks.map((block) =>
			block.kind === "mna"
				? { ...block, stamps: block.stamps.map((s) => (s.kind === "ideal-opamp" ? { ...s, ...fields } : s)) }
				: block,
		),
	} as Program;
}

type Render = (program: Program, input: Float64Array) => Promise<Float64Array> | Float64Array;

function renderTs(program: Program, input: Float64Array, pin: object = TRAPEZOID): Float64Array {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(RATE, { ...pin, oversample: 1 });
	return runtime.process(input);
}
async function renderWasm(program: Program, input: Float64Array, pin: object = TRAPEZOID): Promise<Float64Array> {
	const engine = await V2WasmEngine.create(program);
	engine.prepare({ ...pin, sampleRate: RATE, oversample: 1 });
	const out = new Float64Array(input.length);
	for (let i = 0; i < input.length; i += 1) out[i] = engine.processSample(input[i] ?? 0);
	engine.destroy();
	return out;
}

const silence = (n = DC_SAMPLES) => new Float64Array(n);
const sine = (amplitude: number, hz: number, n: number, dc = 0): Float64Array =>
	Float64Array.from({ length: n }, (_, i) => dc + amplitude * Math.sin((2 * Math.PI * hz * i) / RATE));
const last = (out: ArrayLike<number>) => out[out.length - 1] as number;

/** The closed form above. */
function predicted(o: { rf: number; rg: number; rp?: number; ibPlus?: number; ibMinus?: number; vos?: number }): number {
	const k = 1 / o.rf + 1 / o.rg;
	const vPlus = -(o.ibPlus ?? 0) * (o.rp ?? 0);
	return ((o.ibMinus ?? 0) + k * (vPlus + (o.vos ?? 0))) / (1 / o.rf + k / A);
}
const near = (measured: number, expected: number, relative = 1e-4, absolute = 2e-5) =>
	Math.abs(measured - expected) <= Math.max(relative * Math.abs(expected), absolute);

function suite(name: string, render: Render, skip: boolean, reason = "") {
	describe.skipIf(skip)(`${name}: input bias current and offset voltage reach the solver${reason ? ` (${reason})` : ""}`, () => {
		it("a bias current on the - pin shifts the output by Ib * Rf, in the stated direction", async () => {
			for (const ib of [100e-9, -100e-9, 1e-6, -1e-6]) {
				const out = last(await render(stage({ rfOhms: 1e6, rgOhms: 1e3 }, { inputBiasMinusAmps: ib }), silence()));
				const expected = predicted({ rf: 1e6, rg: 1e3, ibMinus: ib });
				expect(near(out, expected), `Ib- ${ib}: read ${out}, predicted ${expected}`).toBe(true);
				// The textbook value, to the open-loop-gain error: 1 % here (1 + 1001 / A).
				expect(Math.abs(out / (ib * 1e6) - 1)).toBeLessThan(0.011);
				expect(Math.sign(out)).toBe(Math.sign(ib));
			}
		}, CASE_TIMEOUT_MS);

		it("a bias current on a stiff + node is absorbed by the source and moves nothing", async () => {
			const out = last(await render(stage({ rfOhms: 1e6, rgOhms: 1e3 }, { inputBiasPlusAmps: 1e-6 }), silence()));
			expect(Math.abs(out)).toBeLessThan(1e-9);
		}, CASE_TIMEOUT_MS);

		it("a + bias current through a series resistor shifts the output by the closed form", async () => {
			const options = { rfOhms: 99_000, rgOhms: 1000, plusSeriesOhms: 1000 };
			for (const ib of [500e-9, -500e-9]) {
				const out = last(await render(stage(options, { inputBiasPlusAmps: ib }), silence()));
				const expected = predicted({ rf: 99_000, rg: 1000, rp: 1000, ibPlus: ib });
				expect(near(out, expected), `Ib+ ${ib}: read ${out}, predicted ${expected}`).toBe(true);
				expect(Math.sign(out)).toBe(-Math.sign(ib));
			}
		}, CASE_TIMEOUT_MS);

		it("equal bias on both pins cancels when Rp = Rf || Rg, and does not without it", async () => {
			const both = { inputBiasPlusAmps: 500e-9, inputBiasMinusAmps: 500e-9 };
			const compensated = last(
				await render(stage({ rfOhms: 99_000, rgOhms: 1000, plusSeriesOhms: 990 }, both), silence()),
			);
			const bare = last(await render(stage({ rfOhms: 99_000, rgOhms: 1000 }, both), silence()));
			expect(near(bare, predicted({ rf: 99_000, rg: 1000, ibMinus: 500e-9 }))).toBe(true);
			expect(Math.abs(bare)).toBeGreaterThan(0.04);
			expect(Math.abs(compensated)).toBeLessThan(2e-5);
			expect(Math.abs(compensated)).toBeLessThan(Math.abs(bare) / 1000);
		}, CASE_TIMEOUT_MS);

		it("an offset voltage shifts a non-inverting stage by G * Vos, in the stated direction", async () => {
			for (const vos of [2e-3, -2e-3, 20e-3]) {
				const out = last(await render(stage({ rfOhms: 9000, rgOhms: 1000 }, { inputOffsetVolts: vos }), silence()));
				const expected = predicted({ rf: 9000, rg: 1000, vos });
				expect(near(out, expected), `Vos ${vos}: read ${out}, predicted ${expected}`).toBe(true);
				expect(Math.abs(out / (10 * vos) - 1)).toBeLessThan(0.001);
			}
		}, CASE_TIMEOUT_MS);

		it("an unrailed follower outputs in + Vos, sample for sample", async () => {
			const options = { rfOhms: 1, rgOhms: 1, follower: true, rails: false };
			const input = sine(0.1, 1000, 960);
			for (const vos of [3e-3, -3e-3]) {
				const out = await render(stage(options, { inputOffsetVolts: vos }), input);
				for (let i = 10; i < input.length; i += 1) {
					expect(Math.abs((out[i] as number) - ((input[i] as number) + vos))).toBeLessThan(1e-9);
				}
			}
			const bare = await render(stage(options, {}), input);
			for (let i = 10; i < input.length; i += 1) {
				expect(Math.abs((bare[i] as number) - (input[i] as number))).toBeLessThan(1e-9);
			}
		}, CASE_TIMEOUT_MS);

		it("an offset is exactly an input shift through the saturating, dynamic railed branch", async () => {
			// G = 100 with a 0.05 V sine: the output reaches +-8 V, into the tanh band, the step limiter and
			// the pole's history. The offset must enter every one of them as the differential does, so the
			// whole waveform equals the one from a stage with no offset and a DC-shifted input.
			const options = { rfOhms: 99_000, rgOhms: 1000 };
			const vos = 0.03;
			const withOffset = await render(stage(options, { inputOffsetVolts: vos }), sine(0.05, 440, 2400));
			const shifted = await render(stage(options, {}), sine(0.05, 440, 2400, vos));
			// The first samples are skipped: a DC-shifted input starts from rest and ramps in over a few
			// samples (the stage's own start-up, 1.69 V against 3.00 V at sample 0), which is the input's
			// history, not the offset's. By sample 200 the two have converged to the operation.
			let peak = 0;
			for (let i = 200; i < withOffset.length; i += 1) {
				peak = Math.max(peak, Math.abs(withOffset[i] as number));
				expect(Math.abs((withOffset[i] as number) - (shifted[i] as number))).toBeLessThan(1e-8);
			}
			expect(peak).toBeGreaterThan(7); // it really reached the nonlinear region, so the check could fail
		}, CASE_TIMEOUT_MS);

		it("an offset is exactly an input shift when the stage swings rail to rail through the differential band", async () => {
			// Vos = 0.5 V on a G = 100 stage with a 0.6 V sine: the effective input runs -0.1 V to 1.1 V, so
			// the output spends most of the cycle pinned at a rail and dives to the other near the trough. The
			// real differential sits far beyond the linear band, where the step limiter's clamp and the
			// history decide whether a converged solve is damped forever; they must read the same corrected
			// differential as the row does, or this waveform departs from the shifted-input one.
			const options = { rfOhms: 99_000, rgOhms: 1000 };
			const vos = 0.5;
			const withOffset = await render(stage(options, { inputOffsetVolts: vos }), sine(0.6, 440, 2400));
			const shifted = await render(stage(options, {}), sine(0.6, 440, 2400, vos));
			let high = 0;
			let low = 0;
			for (let i = 200; i < withOffset.length; i += 1) {
				high = Math.max(high, withOffset[i] as number);
				low = Math.min(low, withOffset[i] as number);
				// Two different Newton paths to one answer: they agree to the solver's tolerance (3.7e-8 V
				// measured at worst here), not to the operation, so 1e-6 V on a 9 V swing.
				expect(Math.abs((withOffset[i] as number) - (shifted[i] as number))).toBeLessThan(1e-6);
			}
			expect(high).toBeGreaterThan(8.5);
			expect(low).toBeLessThan(-5); // both rails reached, so every branch of the limiter was in play
		}, CASE_TIMEOUT_MS);

		it("renders explicit zeros exactly as absent fields: the default is the value, not a second behaviour", async () => {
			const options = { rfOhms: 99_000, rgOhms: 1000, plusSeriesOhms: 990 };
			const input = sine(0.05, 440, 1200);
			const absent = await render(stage(options, {}), input);
			const zeros = await render(
				stage(options, { inputBiasPlusAmps: 0, inputBiasMinusAmps: 0, inputOffsetVolts: 0 }),
				input,
			);
			expect(Array.from(zeros)).toEqual(Array.from(absent));
		}, CASE_TIMEOUT_MS);
	});
}

suite("TS console", renderTs, false);
suite("WASM console", renderWasm, !wasmBinaryPresent, WASM_SKIP_REASON);

describe.skipIf(!wasmBinaryPresent)(`the two consoles agree on input imperfections${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`, () => {
	it("a railed dynamic stage with both bias currents and an offset matches to the operation", async () => {
		const program = stage(
			{ rfOhms: 99_000, rgOhms: 1000, plusSeriesOhms: 1000 },
			{ inputBiasPlusAmps: -80e-9, inputBiasMinusAmps: -80e-9, inputOffsetVolts: 0.01 },
		);
		const input = sine(0.04, 440, 2400);
		const ts = renderTs(program, input, {});
		const wasm = await renderWasm(program, input, {});
		let worst = 0;
		for (let i = 0; i < input.length; i += 1) worst = Math.max(worst, Math.abs((ts[i] as number) - (wasm[i] as number)));
		expect(worst).toBeLessThan(1e-9);
		// Not a vacuous match: the imperfections are doing something in this program.
		const bare = renderTs(stage({ rfOhms: 99_000, rgOhms: 1000, plusSeriesOhms: 1000 }, {}), input);
		let moved = 0;
		for (let i = 0; i < input.length; i += 1) moved = Math.max(moved, Math.abs((ts[i] as number) - (bare[i] as number)));
		expect(moved).toBeGreaterThan(0.5);
	}, CASE_TIMEOUT_MS);
});
