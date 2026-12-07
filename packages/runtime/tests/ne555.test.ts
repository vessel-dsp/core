// The xx555 timer executes: a 555 astable oscillates at the period the datasheet's own equations
// give, RESET and CONT act as the datasheet says, and the two consoles agree.
//
// Sources, all TI SLFS022K (NA555/NE555/SA555/SE555, Rev K): the astable equations of section
// 6.3.2 (tH = 0.693 (RA + RB) C, tL = 0.693 RB C, so the period is 0.693 (RA + 2 RB) C), and the
// comparator levels of Table 4-1 (THRES > CONT and TRIG < 1/2 CONT, CONT open = 2/3 VCC). The
// expected values below are computed from those equations in this file, never from the model, and
// the CONT-driven period is the same RC charging law integrated between the two stated levels.
//
// Tolerance, fixed before running. The latch commits once per solver step and the trapezoid's
// first step after a switch uses the old phase's current, so each period carries a bounded
// number of steps of error: at most 4 per period from those two effects, and up to 6 is allowed
// here. The period tests therefore use at least 1000 steps per period, where 6 steps is 0.6 %,
// and a 1.5 % tolerance. The resolution test below checks the step bound itself, and that the
// error is one-sided (the flip lands late, never early).
//
// Every test that can pass vacuously has a negative control: a wrong capacitor, RESET held high,
// a CONT value that is not open, and a wasm run of a different circuit.

import { describe, expect, it } from "bun:test";
import { compile, pedalPartCatalog } from "@vessel-dsp/compiler";
import type { Program } from "@vessel-dsp/compiler";
import { ne555Timer } from "@vessel-dsp/compiler/fixtures/circuits";
import type { Ne555FixtureOptions } from "@vessel-dsp/compiler/fixtures/circuits";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent } from "./wasm-presence";
import { TRAPEZOID } from "./integrator";

const FS = 48000;
const PERIODS_MEASURED_MINIMUM = 30;

/** SLFS022K section 6.3.2: tH = ln 2 (RA + RB) C, tL = ln 2 RB C. */
function astablePeriod(raOhms: number, rbOhms: number, cFarads: number): number {
	return Math.LN2 * (raOhms + 2 * rbOhms) * cFarads;
}

/**
 * The same circuit with CONT held at `controlVolts`: the capacitor charges from CONT/2 to CONT
 * through RA + RB toward VCC, and discharges from CONT to CONT/2 through RB toward ground. The
 * discharge term is ln 2 whatever CONT is; the charge term is not.
 */
function astablePeriodControlled(
	supplyVolts: number,
	controlVolts: number,
	raOhms: number,
	rbOhms: number,
	cFarads: number,
): number {
	const charge =
		(raOhms + rbOhms) *
		cFarads *
		Math.log((supplyVolts - controlVolts / 2) / (supplyVolts - controlVolts));
	return charge + rbOhms * cFarads * Math.LN2;
}

function fixture(overrides: Partial<Ne555FixtureOptions> = {}): Program {
	const result = compile(
		ne555Timer({
			name: "NE555 runtime fixture",
			supplyVolts: 9,
			raOhms: 10000,
			rbOhms: 10000,
			cFarads: 1e-6,
			observe: "out",
			...overrides,
		}),
		{ registry: pedalPartCatalog },
	);
	if (result.status !== "ok") {
		throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	}
	return result.program;
}

type Options = { readonly oversample?: number; readonly pinTrapezoid?: boolean };

function prepared(program: Program, options: Options): ReferenceRuntime {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(FS, {
		...(options.pinTrapezoid === false ? {} : TRAPEZOID),
		...(options.oversample === undefined ? {} : { oversample: options.oversample }),
		maxNewtonIterations: 64,
		inputSourceOhms: 0,
	});
	return runtime;
}

/** One run, a block at a time through the reference console. */
function render(
	program: Program,
	samples: number,
	options: Options = {},
	inputAt: (sample: number) => number = () => 0,
): Float64Array {
	const runtime = prepared(program, options);
	const output = new Float64Array(samples);
	const input = new Float64Array(256);
	for (let base = 0; base < samples; base += input.length) {
		const count = Math.min(input.length, samples - base);
		for (let index = 0; index < count; index += 1) {
			input[index] = inputAt(base + index);
		}
		output.set(runtime.process(count === input.length ? input : input.subarray(0, count)), base);
	}
	return output;
}

/** Rising crossings of the midpoint between the run's own extremes, as sample positions. */
function risingEdges(output: Float64Array, from = 0): number[] {
	const window = output.subarray(from);
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (const value of window) {
		low = Math.min(low, value);
		high = Math.max(high, value);
	}
	const mid = (low + high) / 2;
	const edges: number[] = [];
	for (let index = 1; index < window.length; index += 1) {
		if ((window[index - 1] as number) < mid && (window[index] as number) >= mid) {
			edges.push(from + index);
		}
	}
	return edges;
}

/**
 * Mean period in seconds over the edges after the start-up. The first high phase is longer than
 * the rest (the capacitor starts at 0 V and has to reach 2/3 VCC, not climb from 1/3), so the
 * first three edges are dropped; every later edge is one full period after the last.
 */
function measuredPeriod(output: Float64Array): { seconds: number; periods: number } {
	const edges = risingEdges(output).slice(3);
	const periods = edges.length - 1;
	if (periods < 2) {
		throw new Error(`only ${edges.length} edges after the start-up: not an oscillation`);
	}
	return {
		seconds: ((edges[edges.length - 1] as number) - (edges[0] as number)) / periods / FS,
		periods,
	};
}

/** Samples to render so that `periods` full periods follow the dropped start-up edges. */
function samplesFor(periodSeconds: number, periods = PERIODS_MEASURED_MINIMUM + 5): number {
	return Math.ceil(periodSeconds * FS * periods);
}

const TOLERANCE = 0.015;

describe("xx555 astable period", () => {
	for (const cFarads of [1e-6, 2.2e-6]) {
		it(`matches the datasheet equation at C = ${cFarads * 1e6} uF`, () => {
			const expected = astablePeriod(10000, 10000, cFarads);
			const output = render(fixture({ cFarads }), samplesFor(expected));
			const { seconds, periods } = measuredPeriod(output);
			const error = (seconds - expected) / expected;
			console.log(
				`xx555 astable C=${cFarads * 1e6} uF: expected ${(expected * 1e3).toFixed(3)} ms, ` +
					`measured ${(seconds * 1e3).toFixed(3)} ms over ${periods} periods ` +
					`(${output.length} samples, first 3 edges dropped), error ${(error * 100).toFixed(3)} %`,
			);
			expect(periods).toBeGreaterThanOrEqual(PERIODS_MEASURED_MINIMUM);
			expect(Math.abs(error)).toBeLessThan(TOLERANCE);
		});
	}

	it("scales with the timing capacitor, and a wrong capacitor fails the same check", () => {
		const small = measuredPeriod(render(fixture({ cFarads: 1e-6 }), samplesFor(astablePeriod(1e4, 1e4, 1e-6))));
		const large = measuredPeriod(render(fixture({ cFarads: 2.2e-6 }), samplesFor(astablePeriod(1e4, 1e4, 2.2e-6))));
		// The known answer is proportionality: 2.2 x the capacitance is 2.2 x the period.
		expect(large.seconds / small.seconds).toBeGreaterThan(2.2 * (1 - TOLERANCE));
		expect(large.seconds / small.seconds).toBeLessThan(2.2 * (1 + TOLERANCE));
		// Negative control: the 2.2 uF circuit checked against the 1 uF equation is far outside
		// the tolerance, so the periods above could not have passed by being loose.
		const wrong = Math.abs(large.seconds - astablePeriod(1e4, 1e4, 1e-6)) / astablePeriod(1e4, 1e4, 1e-6);
		expect(wrong).toBeGreaterThan(10 * TOLERANCE);
	});

	it("does not depend on the supply voltage, because the thresholds are fractions of it", () => {
		const expected = astablePeriod(10000, 10000, 1e-6);
		const periods = [5, 15].map(
			(supplyVolts) => measuredPeriod(render(fixture({ supplyVolts }), samplesFor(expected))).seconds,
		);
		for (const seconds of periods) {
			expect(Math.abs(seconds - expected) / expected).toBeLessThan(TOLERANCE);
		}
	});

	it("runs a low-frequency oscillator (about 2 Hz) at the datasheet period", () => {
		const raOhms = 47000;
		const expected = astablePeriod(raOhms, raOhms, 4.7e-6);
		const output = render(fixture({ raOhms, rbOhms: raOhms, cFarads: 4.7e-6 }), samplesFor(expected, 16));
		const { seconds, periods } = measuredPeriod(output);
		console.log(
			`xx555 LFO: expected ${(1 / expected).toFixed(4)} Hz, measured ${(1 / seconds).toFixed(4)} Hz ` +
				`over ${periods} periods (${output.length} samples)`,
		);
		expect(periods).toBeGreaterThanOrEqual(10);
		expect(Math.abs(seconds - expected) / expected).toBeLessThan(0.01);
	});

	it("runs an audio-rate oscillator (about 1 kHz, discharge phase above the datasheet floor) at factor 4", () => {
		const raOhms = 47000;
		const program = fixture({ raOhms, rbOhms: raOhms, cFarads: 10e-9 });
		const expected = astablePeriod(raOhms, raOhms, 10e-9);
		const output = render(program, samplesFor(expected, 60), { oversample: 4 });
		const { seconds, periods } = measuredPeriod(output);
		console.log(
			`xx555 audio rate at factor 4: expected ${(1 / expected).toFixed(2)} Hz, measured ` +
				`${(1 / seconds).toFixed(2)} Hz over ${periods} periods (${output.length} samples)`,
		);
		expect(periods).toBeGreaterThanOrEqual(PERIODS_MEASURED_MINIMUM);
		expect(Math.abs(seconds - expected) / expected).toBeLessThan(0.03);
	});

	// The resolution limit, stated as a prediction that can fail: every flip lands on the next
	// step boundary, never before, so the period is never shorter than the equation and is at
	// most a few steps longer.
	for (const oversample of [1, 4]) {
		it(`is late by at most 6 solver steps per period at factor ${oversample}`, () => {
			const expected = astablePeriod(10000, 10000, 100e-9);
			const output = render(fixture({ cFarads: 100e-9 }), samplesFor(expected, 60), { oversample });
			const { seconds } = measuredPeriod(output);
			const stepSeconds = 1 / (FS * oversample);
			const lateBySteps = (seconds - expected) / stepSeconds;
			console.log(
				`xx555 resolution at factor ${oversample}: period ${(seconds * 1e6).toFixed(1)} us against ` +
					`${(expected * 1e6).toFixed(1)} us, late by ${lateBySteps.toFixed(2)} steps`,
			);
			expect(lateBySteps).toBeGreaterThan(-0.5);
			expect(lateBySteps).toBeLessThan(6);
		});
	}
});

describe("xx555 RESET", () => {
	it("holds OUT low while RESET is low, and the same circuit oscillates when it is not", () => {
		const expected = astablePeriod(10000, 10000, 1e-6);
		const samples = samplesFor(expected, 20);
		const held = render(fixture({ reset: 0 }), samples);
		const free = render(fixture({ reset: "vcc" }), samples);
		// OUT low is GND plus the Table 5.5 low-level drop, well under half a volt unloaded.
		expect(Math.max(...held)).toBeLessThan(0.5);
		expect(risingEdges(held)).toHaveLength(0);
		// The control: with RESET high the output reaches the supply and toggles many times.
		expect(Math.max(...free)).toBeGreaterThan(6);
		expect(risingEdges(free).length).toBeGreaterThanOrEqual(15);
	});

	it("starts oscillating when RESET is released", () => {
		const expected = astablePeriod(10000, 10000, 1e-6);
		const samples = samplesFor(expected, 20);
		const release = Math.floor(samples / 2);
		const output = render(fixture({ reset: "input" }), samples, {}, (sample) => (sample < release ? 0 : 9));
		expect(risingEdges(output.subarray(0, release - 8))).toHaveLength(0);
		expect(Math.max(...output.subarray(0, release - 8))).toBeLessThan(0.5);
		expect(risingEdges(output.subarray(release)).length).toBeGreaterThanOrEqual(7);
	});
});

describe("xx555 CONT", () => {
	const raOhms = 10000;
	const rbOhms = 10000;
	const cFarads = 1e-6;
	const supplyVolts = 9;

	it("moves the period as the datasheet comparator levels say when a source holds CONT", () => {
		const controlVolts = 5;
		const open = astablePeriod(raOhms, rbOhms, cFarads);
		const expected = astablePeriodControlled(supplyVolts, controlVolts, raOhms, rbOhms, cFarads);
		const output = render(fixture({ control: { volts: controlVolts } }), samplesFor(expected));
		const { seconds, periods } = measuredPeriod(output);
		console.log(
			`xx555 CONT=${controlVolts} V of ${supplyVolts} V: expected ${(expected * 1e3).toFixed(3)} ms ` +
				`(open CONT would be ${(open * 1e3).toFixed(3)} ms), measured ${(seconds * 1e3).toFixed(3)} ms ` +
				`over ${periods} periods`,
		);
		expect(periods).toBeGreaterThanOrEqual(PERIODS_MEASURED_MINIMUM);
		expect(Math.abs(seconds - expected) / expected).toBeLessThan(TOLERANCE);
		// Negative control: the open-CONT equation is more than 10 % off here, so an engine that
		// ignored CONT would fail the check above.
		expect(Math.abs(open - expected) / expected).toBeGreaterThan(0.1);
		expect(Math.abs(seconds - open) / open).toBeGreaterThan(0.1);
	});

	it("moves the period the other way for a CONT above 2/3 VCC", () => {
		const controlVolts = 7.5;
		const expected = astablePeriodControlled(supplyVolts, controlVolts, raOhms, rbOhms, cFarads);
		const output = render(fixture({ control: { volts: controlVolts } }), samplesFor(expected));
		const { seconds } = measuredPeriod(output);
		expect(expected).toBeGreaterThan(astablePeriod(raOhms, rbOhms, cFarads));
		expect(Math.abs(seconds - expected) / expected).toBeLessThan(TOLERANCE);
	});

	it("treats a capacitor on CONT as the internal divider's tap, the same as open", () => {
		const expected = astablePeriod(raOhms, rbOhms, cFarads);
		const { seconds } = measuredPeriod(
			render(fixture({ control: { capacitor: 10e-9 } }), samplesFor(expected)),
		);
		expect(Math.abs(seconds - expected) / expected).toBeLessThan(TOLERANCE);
	});
});

describe("xx555 output stage", () => {
	// The bipolar part's high output is an emitter follower: it sources, it does not sink, so an
	// external pull-up that holds the pin above the high level moves it there and takes no
	// current from it. The low output sinks through the Table 5.5 VOL rows (0.025 V offset behind
	// 7.5 ohm, the line through the 10 mA and 50 mA rows). Nothing here names a circuit.
	const supplyVolts = 9;
	const highLevel = supplyVolts - 0.9;
	const lowOffsetVolts = 0.025;
	const lowOhms = 7.5;
	const pullUpOhms = 10000;
	const expectedPeriod = astablePeriod(10000, 10000, 1e-6);
	const samples = samplesFor(expectedPeriod, 20);

	it("lets a pull-up lift a high pin to the rail, and a pin with no pull-up stays at its own high level", () => {
		const loaded = render(fixture({ outPullUp: { ohms: pullUpOhms } }), samples);
		const bare = render(fixture(), samples);
		// The control: without the pull-up the pin never leaves the model's own high level, so
		// the first assertion below could not pass by that level being high.
		expect(Math.max(...bare)).toBeLessThan(highLevel + 0.05);
		expect(Math.max(...loaded)).toBeGreaterThan(supplyVolts - 0.05);
	});

	it("sinks the pull-up current in the low state through the sink rows, and no more", () => {
		const loaded = render(fixture({ outPullUp: { ohms: pullUpOhms } }), samples);
		const bare = render(fixture(), samples);
		// A divider of the pull-up against the low Thevenin: the known answer.
		const expectedLow =
			(lowOffsetVolts * pullUpOhms + supplyVolts * lowOhms) / (pullUpOhms + lowOhms);
		const loadedLow = Math.min(...loaded);
		console.log(
			`xx555 low level with a ${pullUpOhms} ohm pull-up: expected ${(expectedLow * 1e3).toFixed(3)} mV, ` +
				`measured ${(loadedLow * 1e3).toFixed(3)} mV; unloaded ${(Math.min(...bare) * 1e3).toFixed(3)} mV`,
		);
		expect(Math.abs(loadedLow - expectedLow)).toBeLessThan(1e-3);
		expect(loadedLow).toBeGreaterThan(Math.min(...bare) + 3e-3);
	});

	it("does the same through a diode and resistor from VCC, the load a PNP base presents", () => {
		const loaded = render(fixture({ outPullUp: { ohms: pullUpOhms, viaDiode: true } }), samples);
		// High: no current flows, so there is no diode or resistor drop and the pin sits at the rail.
		expect(Math.max(...loaded)).toBeGreaterThan(supplyVolts - 0.05);
		// Low: the sink current is at most the pull-up's full-rail current (the diode only lowers
		// it), so the low level is between the unloaded offset and the no-diode divider.
		const upperBound =
			(lowOffsetVolts * pullUpOhms + supplyVolts * lowOhms) / (pullUpOhms + lowOhms);
		const low = Math.min(...loaded);
		expect(low).toBeGreaterThan(lowOffsetVolts - 1e-3);
		expect(low).toBeLessThan(upperBound + 1e-3);
	});
});

/** The reference console and the wasm console, one sample at a time. */
async function parity(
	referenceProgram: Program,
	wasmProgram: Program,
	samples: number,
	oversample: number,
): Promise<{ referenceEdges: number; wasmEdges: number; maximumDifference: number }> {
	// No integrator pin: a parity test follows the engine's default on both consoles.
	const reference = prepared(referenceProgram, { pinTrapezoid: false, oversample });
	const engine = await V2WasmEngine.create(wasmProgram);
	engine.prepare({ sampleRate: FS, oversample, maxNewtonIterations: 64, inputSourceOhms: 0 });
	const one = new Float64Array(1);
	let referenceEdges = 0;
	let wasmEdges = 0;
	let previousReference = 0;
	let previousWasm = 0;
	let maximumDifference = 0;
	const mid = 4.5;
	for (let sample = 0; sample < samples; sample += 1) {
		one[0] = 0;
		const a = reference.process(one)[0] as number;
		const b = engine.processSample(0);
		maximumDifference = Math.max(maximumDifference, Math.abs(a - b));
		if (previousReference < mid && a >= mid) referenceEdges += 1;
		if (previousWasm < mid && b >= mid) wasmEdges += 1;
		previousReference = a;
		previousWasm = b;
	}
	engine.destroy();
	return { referenceEdges, wasmEdges, maximumDifference };
}

describe.skipIf(!wasmBinaryPresent)("xx555 console parity", () => {
	const program = fixture({ cFarads: 100e-9 });

	for (const oversample of [1, 4]) {
		it(`renders the astable identically on the TS and wasm consoles at factor ${oversample}`, async () => {
			const result = await parity(program, program, FS, oversample);
			console.log(
				`xx555 parity, factor ${oversample}, 1 s: reference ${result.referenceEdges} rising edges, ` +
					`wasm ${result.wasmEdges}, maximum sample difference ${result.maximumDifference.toExponential(2)} V`,
			);
			expect(result.referenceEdges).toBeGreaterThan(30);
			expect(result.referenceEdges).toBe(result.wasmEdges);
			expect(result.maximumDifference).toBeLessThan(1e-6);
		});
	}

	it("agrees on a pin pulled above its high level", async () => {
		const loaded = fixture({ cFarads: 100e-9, outPullUp: { ohms: 10000 } });
		const result = await parity(loaded, loaded, FS, 1);
		console.log(
			`xx555 parity with a pull-up on OUT: reference ${result.referenceEdges} rising edges, wasm ` +
				`${result.wasmEdges}, maximum sample difference ${result.maximumDifference.toExponential(2)} V`,
		);
		expect(result.referenceEdges).toBeGreaterThan(30);
		expect(result.referenceEdges).toBe(result.wasmEdges);
		expect(result.maximumDifference).toBeLessThan(1e-6);
	});

	it("negative control: the comparison fails for a different circuit", async () => {
		const other = fixture({ cFarads: 220e-9 });
		const result = await parity(program, other, FS, 1);
		expect(result.maximumDifference).toBeGreaterThan(1);
	});
});
