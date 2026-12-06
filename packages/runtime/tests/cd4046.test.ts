// The CD4046B executes: VCO, both phase comparators, inhibit, supply tracking, and
// console parity.
//
// The circuit is regenerated from the datasheet at the top of each acceptance case:
// fmin = 1/(R2*(C1+32 pF)), fmax = 1/(R1*(C1+32 pF)) + fmin, linearly interpolated
// across VCO IN. ON Semiconductor MC14046B Figure 2 (Design Information, p.4); the
// TI CD4046B datasheet states the same characteristic as curves and its own note says
// the calculated values may be off by up to a factor of 4, so this is a regression
// test of a stated approximation, not a measurement of silicon.
//
// Every test that can pass vacuously has a negative control: a wrong C1, a free-running
// oscillator for the inhibit case, an out-of-range input for lock, and a hard-quantized
// square for the alias metric.

import { describe, expect, it } from "bun:test";
import { compile } from "@vessel-dsp/compiler";
import type { Program } from "@vessel-dsp/compiler";
import { pedalPartCatalog } from "@vessel-dsp/compiler";
import { cd4046PhaseLockedLoop } from "@vessel-dsp/compiler/fixtures/circuits";
import type { Cd4046FixtureOptions } from "@vessel-dsp/compiler/fixtures/circuits";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent } from "./wasm-presence";
import { TRAPEZOID } from "./integrator";

const FS = 48000;
const PIN_CAPACITANCE_FARADS = 32e-12;
const VDD = 9;

/**
 * The datasheet's design equation, evaluated independently of the engine.
 *
 * Stated tolerance for the frequency checks, fixed before running: **relative error
 * 5e-4 (0.05 %)**. The measured error against this equation is recorded beside each
 * assertion in the report.
 */
function expectedVcoFrequency(
	supplyVolts: number,
	r1Ohms: number,
	r2Ohms: number | null,
	c1Farads: number,
	vcoInVolts: number,
): number {
	const c = c1Farads + PIN_CAPACITANCE_FARADS;
	const fmin = r2Ohms === null ? 0 : 1 / (r2Ohms * c);
	const fmax = fmin + 1 / (r1Ohms * c);
	const normalized = Math.min(1, Math.max(0, vcoInVolts / supplyVolts));
	return fmin + (fmax - fmin) * normalized;
}

function compileProgram(source: string): Program {
	const result = compile(source, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	}
	return result.program;
}

function fixture(overrides: Partial<Cd4046FixtureOptions>): Program {
	return compileProgram(
		cd4046PhaseLockedLoop({
			name: "CD4046B runtime fixture",
			supplyVolts: VDD,
			r1Ohms: 49900,
			r2Ohms: null,
			c1Farads: 1e-8,
			output: "vcoOut",
			comparatorInFromVcoOut: false,
			...overrides,
		}),
	);
}

/** One run, sample at a time through the reference console. */
function render(
	program: Program,
	samples: number,
	inputAt: (sample: number) => number,
): { readonly output: Float64Array; readonly milliseconds: number; readonly iterations: number } {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(FS, { ...TRAPEZOID, maxNewtonIterations: 64, inputSourceOhms: 0 });
	const output = new Float64Array(samples);
	const input = new Float64Array(256);
	const started = performance.now();
	for (let base = 0; base < samples; base += input.length) {
		const count = Math.min(input.length, samples - base);
		for (let index = 0; index < count; index += 1) {
			input[index] = inputAt(base + index);
		}
		const rendered = runtime.process(
			count === input.length ? input : input.subarray(0, count),
		);
		output.set(rendered, base);
	}
	const milliseconds = performance.now() - started;
	const telemetry = runtime.telemetry();
	return {
		output,
		milliseconds,
		iterations: telemetry.totalIterations,
	};
}

function squareInputAt(
	frequencyHz: number,
	phaseOffset: number,
	highVolts: number,
): (sample: number) => number {
	return (sample) => {
		const phase = ((sample / FS) * frequencyHz + phaseOffset) % 1;
		return phase < 0.5 ? highVolts : 0;
	};
}

/** A rectangular input with the stated duty cycle, high from t = 0. */
function pulseInputAt(
	frequencyHz: number,
	duty: number,
	highVolts: number,
): (sample: number) => number {
	return (sample) => {
		const phase = ((sample / FS) * frequencyHz) % 1;
		return phase < duty ? highVolts : 0;
	};
}

/** The same rectangle, delayed by `phaseOffset` of its period. */
function shiftedPulseInputAt(
	frequencyHz: number,
	duty: number,
	phaseOffset: number,
	highVolts: number,
): (sample: number) => number {
	return (sample) => {
		const phase = ((sample / FS) * frequencyHz + phaseOffset) % 1;
		return phase < duty ? highVolts : 0;
	};
}

/** Rising-edge times by linear interpolation across the mid-supply crossing. */
function risingEdgeTimes(
	output: Float64Array,
	thresholdVolts: number,
): number[] {
	const times: number[] = [];
	for (let index = 1; index < output.length; index += 1) {
		const previous = output[index - 1] as number;
		const current = output[index] as number;
		if (previous < thresholdVolts && current >= thresholdVolts) {
			const fraction = (thresholdVolts - previous) / (current - previous);
			times.push(index - 1 + fraction);
		}
	}
	return times;
}

function measuredFrequency(
	output: Float64Array,
	thresholdVolts: number,
): number {
	const edges = risingEdgeTimes(output, thresholdVolts);
	if (edges.length < 2) return 0;
	const span = (edges[edges.length - 1] as number) - (edges[0] as number);
	return (edges.length - 1) / (span / FS);
}

function edgeCount(output: Float64Array, thresholdVolts: number): number {
	return risingEdgeTimes(output, thresholdVolts).length;
}

/** In-place radix-2 FFT; `n` must be a power of two. */
function fft(real: Float64Array, imaginary: Float64Array): void {
	const n = real.length;
	for (let i = 1, j = 0; i < n; i += 1) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			let temporary = real[i] as number;
			real[i] = real[j] as number;
			real[j] = temporary;
			temporary = imaginary[i] as number;
			imaginary[i] = imaginary[j] as number;
			imaginary[j] = temporary;
		}
	}
	for (let length = 2; length <= n; length <<= 1) {
		const angle = (-2 * Math.PI) / length;
		const wr = Math.cos(angle);
		const wi = Math.sin(angle);
		for (let i = 0; i < n; i += length) {
			let cr = 1;
			let ci = 0;
			for (let k = 0; k < length / 2; k += 1) {
				const ur = real[i + k] as number;
				const ui = imaginary[i + k] as number;
				const vr =
					(real[i + k + length / 2] as number) * cr -
					(imaginary[i + k + length / 2] as number) * ci;
				const vi =
					(real[i + k + length / 2] as number) * ci +
					(imaginary[i + k + length / 2] as number) * cr;
				real[i + k] = ur + vr;
				imaginary[i + k] = ui + vi;
				real[i + k + length / 2] = ur - vr;
				imaginary[i + k + length / 2] = ui - vi;
				const nextCr = cr * wr - ci * wi;
				ci = cr * wi + ci * wr;
				cr = nextCr;
			}
		}
	}
}

/**
 * RMS of every spectrum bin more than four bins from a harmonic of `fundamental`,
 * relative to the fundamental, in dB. Hann-windowed, DC removed.
 */
function aliasLevelDb(
	signal: Float64Array,
	fundamentalHz: number,
): number {
	const n = signal.length;
	const real = new Float64Array(n);
	const imaginary = new Float64Array(n);
	let mean = 0;
	for (const value of signal) mean += value;
	mean /= n;
	for (let index = 0; index < n; index += 1) {
		const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (n - 1));
		real[index] = ((signal[index] as number) - mean) * window;
	}
	fft(real, imaginary);
	const magnitude = (bin: number): number =>
		Math.hypot(real[bin] as number, imaginary[bin] as number);
	const fundamentalBin = Math.round((fundamentalHz * n) / FS);
	let fundamental = 0;
	for (
		let bin = Math.max(1, fundamentalBin - 3);
		bin <= fundamentalBin + 3;
		bin += 1
	) {
		fundamental = Math.max(fundamental, magnitude(bin));
	}
	const tolerance = (4 * FS) / n;
	let energy = 0;
	let counted = 0;
	for (let bin = 8; bin < n / 2 - 8; bin += 1) {
		const frequency = (bin * FS) / n;
		if (frequency < 20) continue;
		const harmonic = Math.round(frequency / fundamentalHz);
		if (Math.abs(frequency - harmonic * fundamentalHz) < tolerance) continue;
		const bins = magnitude(bin);
		energy += bins * bins;
		counted += 1;
	}
	return 20 * Math.log10(Math.sqrt(energy / counted) / fundamental);
}

describe("CD4046B VCO frequency", () => {
	it("matches the datasheet equation at three VCO IN voltages, with an R2 offset", () => {
		const c1 = 1e-8;
		const r1 = 49900;
		const cases = [
			{ vin: VDD * 0.25, r2: null },
			{ vin: VDD * 0.5, r2: null },
			{ vin: VDD * 0.75, r2: null },
			{ vin: 0, r2: 100000 },
			{ vin: VDD, r2: 100000 },
		] as const;
		for (const testCase of cases) {
			const program = fixture({
				r1Ohms: r1,
				r2Ohms: testCase.r2,
				c1Farads: c1,
				vcoInVolts: testCase.vin,
			});
			const samples = Math.round(FS * 1.2);
			const { output } = render(program, samples, () => 0);
			const measured = measuredFrequency(output, VDD / 2);
			const expected = expectedVcoFrequency(VDD, r1, testCase.r2, c1, testCase.vin);
			const relative = Math.abs(measured - expected) / expected;
			console.log(
				`VCO R1=${r1} R2=${testCase.r2 ?? "open"} C1=${c1} VCOIN=${testCase.vin}: ` +
					`measured ${measured.toFixed(4)} Hz, equation ${expected.toFixed(4)} Hz, ` +
					`relative ${relative.toExponential(2)}`,
			);
			expect(relative).toBeLessThan(5e-4);
		}
	});

	it("negative control: a 10x timing capacitor fails the same tolerance", () => {
		const expected = expectedVcoFrequency(VDD, 49900, null, 1e-8, VDD / 2);
		const program = fixture({ c1Farads: 1e-7, vcoInVolts: VDD / 2 });
		const { output } = render(program, Math.round(FS * 1.2), () => 0);
		const measured = measuredFrequency(output, VDD / 2);
		console.log(
			`VCO wrong-C1 control: measured ${measured.toFixed(4)} Hz, ` +
				`equation for the correct 10 nF ${expected.toFixed(4)} Hz, ` +
				`relative ${(Math.abs(measured - expected) / expected).toExponential(2)}`,
		);
		expect(Math.abs(measured - expected) / expected).toBeGreaterThan(5e-4);
		// It is the *wrong capacitor's* frequency, not noise: a tenth of the right one.
		expect(measured / expected).toBeCloseTo(0.1, 2);
	});
});

describe("CD4046B INHIBIT", () => {
	it("holds the output when INHIBIT is high", () => {
		const program = fixture({
			vcoInVolts: VDD / 2,
			inhibitVolts: VDD,
		});
		const { output } = render(program, Math.round(FS * 0.2), () => 0);
		let min = Number.POSITIVE_INFINITY;
		let max = Number.NEGATIVE_INFINITY;
		for (const value of output) {
			min = Math.min(min, value);
			max = Math.max(max, value);
		}
		console.log(
			`INHIBIT high: output spread over 0.2 s ${(max - min).toExponential(2)} V`,
		);
		expect(max - min).toBeLessThan(1e-3);
	});

	it("negative control: the same circuit with INHIBIT low oscillates", () => {
		const program = fixture({ vcoInVolts: VDD / 2, inhibitVolts: 0 });
		const { output } = render(program, Math.round(FS * 0.2), () => 0);
		expect(edgeCount(output, VDD / 2)).toBeGreaterThan(10);
	});
});

describe("CD4046B phase comparator I", () => {
	it("is the XOR of SIGNAL IN and COMPARATOR IN at 0, 90 and 180 degrees", () => {
		// 100 Hz: a 2-sample edge placement error is 0.4 % of a period, so the ideal
		// duty at 0 and 180 degrees is within 1 % of 0 and 1.
		const r1 = 499000;
		const c1 = 1e-8;
		const frequency = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2);
		// Offsets are measured from the VCO's own phase-0 start (output high from the
		// first sample). The machine's initial phase is now 0; the PC II PFD needs no
		// phase-0.5 workaround, so these offsets are the plain 0/90/180 degrees. The
		// test's meaning is unchanged.
		for (const [offset, expectedDuty] of [
			[0, 0],
			[0.25, 0.5],
			[0.5, 1],
		] as const) {
			const common = {
				r1Ohms: r1,
				c1Farads: c1,
				vcoInVolts: VDD / 2,
				comparatorInFromVcoOut: true as const,
			};
			const inputAt = squareInputAt(frequency, offset, VDD);
			const pc1 = render(
				fixture({ ...common, output: "pc1Out" }),
				FS,
				inputAt,
			).output;
			const vco = render(
				fixture({ ...common, output: "vcoOut" }),
				FS,
				inputAt,
			).output;
			let pc1Sum = 0;
			for (let index = FS / 2; index < FS; index += 1) {
				pc1Sum += pc1[index] as number;
			}
			const pc1Mean = pc1Sum / (FS / 2) / VDD;
			// The XOR duty computed from the *captured* VCO waveform: the chip's own
			// half-supply threshold decides the comparator input, so this is the truth
			// table against the two signals that actually met.
			let xor = 0;
			for (let index = FS / 2; index < FS; index += 1) {
				const signal =
					((index / FS) * frequency + offset) % 1 < 0.5 ? 1 : 0;
				const comparator = (vco[index] as number) >= VDD / 2 ? 1 : 0;
				xor += signal === comparator ? 0 : 1;
			}
			const xorDuty = xor / (FS / 2);
			console.log(
				`PC I ${String(expectedDuty * 180)} degrees: PC I mean ${pc1Mean.toFixed(6)}, ` +
					`captured-waveform XOR duty ${xorDuty.toFixed(6)}`,
			);
			expect(Math.abs(pc1Mean - xorDuty)).toBeLessThan(1e-6);
			expect(Math.abs(xorDuty - expectedDuty)).toBeLessThan(0.01);
		}
	});
});

describe("CD4046B closed loop", () => {
	const r1 = 49900;
	const c1 = 1e-8;
	const filter = { rOhms: 10000, cFarads: 1e-6 } as const;

	function lockProgram(comparator: 1 | 2): Program {
		return fixture({
			r1Ohms: r1,
			c1Farads: c1,
			output: "vcoOut",
			comparatorInFromVcoOut: true,
			loopFilter: { comparator, ...filter },
		});
	}

	it("captures and locks 5 % above the center frequency on comparator I", () => {
		const center = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2);
		const input = center * 1.05;
		const samples = Math.round(FS * 3);
		const { output } = render(lockProgram(1), samples, squareInputAt(input, 0, VDD));
		const last = output.subarray(samples - FS / 2);
		const measured = measuredFrequency(last, VDD / 2);
		console.log(
			`PC I lock: input ${input.toFixed(4)} Hz (center ${center.toFixed(4)} Hz), ` +
				`VCO last-0.5 s ${measured.toFixed(4)} Hz, relative ` +
				`${(Math.abs(measured - input) / input).toExponential(2)}`,
		);
		expect(Math.abs(measured - input) / input).toBeLessThan(5e-4);
	});

	it("captures and locks on comparator II as well", () => {
		const center = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2);
		const input = center * 1.05;
		const samples = Math.round(FS * 3);
		const { output } = render(lockProgram(2), samples, squareInputAt(input, 0, VDD));
		const last = output.subarray(samples - FS / 2);
		const measured = measuredFrequency(last, VDD / 2);
		console.log(
			`PC II lock: input ${input.toFixed(4)} Hz (center ${center.toFixed(4)} Hz), ` +
				`VCO last-0.5 s ${measured.toFixed(4)} Hz, relative ` +
				`${(Math.abs(measured - input) / input).toExponential(2)}`,
		);
		expect(Math.abs(measured - input) / input).toBeLessThan(5e-4);
	});

	it("raises PHASE PULSES while comparator II is locked", () => {
		// SCHA002A Figure 7 (p.9): phase pulses is high in the four both-off states
		// (1, 6, 7, 8) and low in every driving state. In lock the loop spends almost
		// all its time in the both-off states, so the pin's average is near VDD.
		const center = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2);
		const input = center * 1.05;
		const samples = Math.round(FS * 3);
		const { output } = render(
			fixture({
				r1Ohms: r1,
				c1Farads: c1,
				output: "phasePulses",
				comparatorInFromVcoOut: true,
				loopFilter: { comparator: 2, ...filter },
			}),
			samples,
			squareInputAt(input, 0, VDD),
		);
		let sum = 0;
		for (let index = samples - FS / 2; index < samples; index += 1) {
			sum += output[index] as number;
		}
		expect(sum / (FS / 2) / VDD).toBeGreaterThan(0.9);
	});

	it("negative control: an input far outside the range does not lock", () => {
		const center = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2);
		const input = 10000;
		const samples = Math.round(FS * 3);
		const { output } = render(lockProgram(1), samples, squareInputAt(input, 0, VDD));
		const last = output.subarray(samples - FS / 2);
		const measured = measuredFrequency(last, VDD / 2);
		console.log(
			`PC I lock negative control: input 10000 Hz, VCO last-0.5 s ` +
				`${measured.toFixed(4)} Hz (center ${center.toFixed(4)} Hz), ` +
				`relative to input ${(Math.abs(measured - input) / input).toFixed(4)}`,
		);
		expect(Math.abs(measured - input) / input).toBeGreaterThan(0.2);
		// A PC I loop with a much faster input averages to 50 %, so it sits near center.
		expect(Math.abs(measured - center) / center).toBeLessThan(0.02);
	});
});

describe("CD4046B phase comparator II acquisition", () => {
	// The stated tolerance, fixed before running: every cell's VCO/input ratio is
	// within **5e-4** of 1 over the last second of a 6 s render.
	const ACQUISITION_TOLERANCE = 5e-4;
	const center = expectedVcoFrequency(VDD, 49900, null, 1e-8, VDD / 2);
	const ratios = [0.3, 0.5, 0.8, 1.05, 1.3, 1.6, 1.9] as const;
	const duties = [0.5, 0.1, 0.9] as const;

	function pc2Loop(precedeWithClockDriver = false): Program {
		return fixture({
			r1Ohms: 49900,
			c1Farads: 1e-8,
			output: "vcoOut",
			comparatorInFromVcoOut: true,
			loopFilter: { comparator: 2, rOhms: 10000, cFarads: 1e-6 },
			precedeWithClockDriver,
		});
	}

	function acquisitionFailures(
		program: Program,
		inputFor: (ratio: number, duty: number) => (sample: number) => number,
	): string[] {
		const failures: string[] = [];
		for (const duty of duties) {
			for (const ratio of ratios) {
				const input = center * ratio;
				const samples = Math.round(FS * 6);
				const { output } = render(program, samples, inputFor(ratio, duty));
				const measured = measuredFrequency(
					output.subarray(samples - FS),
					VDD / 2,
				);
				const relative = Math.abs(measured / input - 1);
				console.log(
					`PC II acquisition ratio ${ratio} duty ${duty}: input ` +
						`${input.toFixed(3)} Hz, VCO ${measured.toFixed(3)} Hz, ` +
						`vco/input ${(measured / input).toFixed(6)}`,
				);
				if (relative >= ACQUISITION_TOLERANCE) {
					failures.push(
						`ratio ${ratio} duty ${duty}: vco/input ` +
							`${(measured / input).toFixed(6)}`,
					);
				}
			}
		}
		return failures;
	}

	it("locks across the VCO range independent of input duty", () => {
		const failures = acquisitionFailures(pc2Loop(), (ratio, duty) =>
			pulseInputAt(center * ratio, duty, VDD),
		);
		// One assertion after all 21 cells, so a failing run shows the whole table
		// rather than stopping at the first bad cell -- that table is the evidence.
		expect(failures).toEqual([]);
	}, 180_000);

	it("acquires with an ODD stateIndex and an input phase offset", () => {
		// One MN3101 clock-driver stamp takes a single state slot before the PLL, so
		// the PLL's stateIndex is odd. The DC operating-point solve perturbs every even
		// absolute slot, which then lands on the PLL's discrete values; the input also
		// starts low for all three duties (phase offset 0.95) so the first signal edge
		// does NOT coincide with the comparator's first rise -- that coincidence would
		// reset the driver through the simultaneous-edge branch and hide the defect.
		const program = pc2Loop(true);
		const block = program.blocks.find(
			(candidate) =>
				candidate.kind === "mna" &&
				candidate.stamps.some((stamp) => stamp.kind === "phase-locked-loop"),
		);
		if (block?.kind !== "mna") throw new Error("no PLL block");
		const pll = block.stamps.find(
			(stamp) => stamp.kind === "phase-locked-loop",
		);
		expect(pll !== undefined).toBe(true);
		if (pll === undefined) return;
		// The parity assertion is the guard that this test keeps exercising the case.
		expect(pll.stateIndex % 2).toBe(1);
		console.log(
			`PC II odd-stateIndex fixture: PLL stateIndex ${pll.stateIndex} ` +
				`(block stateCount ${block.stateCount})`,
		);
		const failures = acquisitionFailures(program, (ratio, duty) =>
			shiftedPulseInputAt(center * ratio, duty, 0.95, VDD),
		);
		expect(failures).toEqual([]);
	}, 180_000);

	it("drives the loop filter only in the direction of the frequency error", () => {
		// VCO IN held at mid-supply, so the VCO runs at a fixed 998.8 Hz; COMPARATOR IN
		// is its output; PHASE COMP II OUT is loaded by 1 k to VDD and 1 k to VSS, so
		// the three-state level reads VDD (p on), mid (off) or 0 (n on).
		const vco = center;
		const program = fixture({
			r1Ohms: 49900,
			c1Farads: 1e-8,
			output: "pc2Out",
			comparatorInFromVcoOut: true,
			vcoInVolts: VDD / 2,
			pc2LoadOhms: 1000,
		});
		const samples = Math.round(FS * 0.1);
		for (const [kind, ratios] of [
			["fast", [1.37, 2.3]],
			["slow", [0.43, 0.73]],
		] as const) {
			for (const ratio of ratios) {
				const input = vco * ratio;
				const { output } = render(
					program,
					samples,
					pulseInputAt(input, 0.5, VDD),
				);
				const start = Math.ceil((2 * FS) / input);
				let minimum = Number.POSITIVE_INFINITY;
				let maximum = 0;
				for (let index = start; index < samples; index += 1) {
					const value = output[index] as number;
					minimum = Math.min(minimum, value);
					maximum = Math.max(maximum, value);
				}
				console.log(
					`PC II direction ${ratio}x (${kind}): after two signal periods ` +
						`min ${minimum.toFixed(4)} V, max ${maximum.toFixed(4)} V (mid ${VDD / 2})`,
				);
				if (kind === "fast") {
					// Never pulls down, and the p driver is visibly on for most of the cycle.
					expect(minimum).toBeGreaterThan(VDD / 2 - 0.05);
					expect(maximum).toBeGreaterThan(VDD - 0.1);
				} else {
					// Never pulls up, and the n driver is visibly on for most of the cycle.
					expect(maximum).toBeLessThan(VDD / 2 + 0.05);
					expect(minimum).toBeLessThan(0.1);
				}
			}
		}
	});

	it("does not lock above the VCO maximum and sits at the maximum", () => {
		const input = center * 2.5;
		const samples = Math.round(FS * 6);
		const { output } = render(pc2Loop(), samples, pulseInputAt(input, 0.5, VDD));
		const measured = measuredFrequency(output.subarray(samples - FS), VDD / 2);
		const maximum = expectedVcoFrequency(VDD, 49900, null, 1e-8, VDD);
		console.log(
			`PC II above-max: input ${input.toFixed(3)} Hz, VCO ` +
				`${measured.toFixed(3)} Hz, equation fmax ${maximum.toFixed(3)} Hz`,
		);
		expect(Math.abs(measured - maximum) / maximum).toBeLessThan(5e-4);
		expect(Math.abs(measured / input - 1)).toBeGreaterThan(0.1);
	});

	it("with no signal edges sits at the minimum frequency", () => {
		const samples = Math.round(FS * 6);
		// A constant 0 V input: no signal edges at all.
		const { output } = render(pc2Loop(), samples, () => 0);
		const last = output.subarray(samples - FS);
		console.log(
			`PC II zero-input: rising edges in the last second ` +
				`${risingEdgeTimes(last, VDD / 2).length}`,
		);
		expect(risingEdgeTimes(last, VDD / 2)).toHaveLength(0);
	});
});

describe("CD4046B supply tracking", () => {
	it("swings the output to the solved VDD and VSS at 5 V and 9 V", () => {
		for (const supplyVolts of [5, 9]) {
			const program = fixture({
				supplyVolts,
				r1Ohms: 499000,
				c1Farads: 1e-8,
				vcoInVolts: supplyVolts / 2,
			});
			const { output } = render(program, FS, () => 0);
			let min = Number.POSITIVE_INFINITY;
			let max = Number.NEGATIVE_INFINITY;
			for (const value of output) {
				min = Math.min(min, value);
				max = Math.max(max, value);
			}
			console.log(
				`supply ${supplyVolts} V: output min ${min.toFixed(9)} V, ` +
					`max ${max.toFixed(9)} V`,
			);
			expect(Math.abs(max - supplyVolts)).toBeLessThan(2e-3);
			expect(Math.abs(min)).toBeLessThan(2e-3);
		}
	});
});

describe("CD4046B alias level", () => {
	it("places sub-sample edges: polyBLEP aliases far below a hard-quantized square", () => {
		const r1 = 49900;
		const c1 = 1e-8;
		const program = fixture({ r1Ohms: r1, c1Farads: c1, vcoInVolts: VDD / 2 });
		const frequency = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2);
		const samples = 32768;
		const { output } = render(program, samples, () => 0);
		const bandLimited = aliasLevelDb(output, frequency);
		const quantized = new Float64Array(samples);
		for (let index = 0; index < samples; index += 1) {
			quantized[index] = (output[index] as number) >= VDD / 2 ? VDD : -VDD;
		}
		const hardSquare = aliasLevelDb(quantized, frequency);
		console.log(
			`VCO ${frequency.toFixed(3)} Hz alias level: polyBLEP ${bandLimited.toFixed(2)} dB, ` +
				`hard-quantized control ${hardSquare.toFixed(2)} dB`,
		);
		// The negative control: the same metric on a sample-grid square is materially
		// worse, so this number is measuring the edge placement rather than nothing.
		expect(bandLimited).toBeLessThan(-65);
		expect(hardSquare - bandLimited).toBeGreaterThan(10);
	});
});

describe.skipIf(!wasmBinaryPresent)("CD4046B console parity", () => {
	it("renders the lock circuit identically on the TS and wasm consoles", async () => {
		const r1 = 49900;
		const c1 = 1e-8;
		const input = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2) * 1.05;
		const program = fixture({
			r1Ohms: r1,
			c1Farads: c1,
			output: "vcoOut",
			comparatorInFromVcoOut: true,
			loopFilter: { comparator: 1, rOhms: 10000, cFarads: 1e-6 },
		});
		const samples = FS;
		const reference = new ReferenceRuntime(program);
		reference.prepare(FS, { maxNewtonIterations: 64, inputSourceOhms: 0 });
		const engine = await V2WasmEngine.create(program);
		engine.prepare({ sampleRate: FS, maxNewtonIterations: 64, inputSourceOhms: 0 });
		const inputAt = squareInputAt(input, 0, VDD);
		const inputBuffer = new Float64Array(1);
		let referenceEdges = 0;
		let wasmEdges = 0;
		let previousReference = 0;
		let previousWasm = 0;
		let maximumDifference = 0;
		for (let sample = 0; sample < samples; sample += 1) {
			const value = inputAt(sample);
			inputBuffer[0] = value;
			const a = reference.process(inputBuffer)[0] as number;
			const b = engine.processSample(value);
			maximumDifference = Math.max(maximumDifference, Math.abs(a - b));
			if (previousReference < VDD / 2 && a >= VDD / 2) referenceEdges += 1;
			if (previousWasm < VDD / 2 && b >= VDD / 2) wasmEdges += 1;
			previousReference = a;
			previousWasm = b;
		}
		console.log(
			`console parity, 1 s lock circuit: reference ${referenceEdges} rising edges, ` +
				`wasm ${wasmEdges}, maximum sample difference ` +
				`${maximumDifference.toExponential(2)} V`,
		);
		expect(referenceEdges).toBe(wasmEdges);
		expect(maximumDifference).toBeLessThan(1e-6);
		engine.destroy();
	});

	it("also agrees on an acquisition case (ratio 1.6, duty 0.1)", async () => {
		const center = expectedVcoFrequency(VDD, 49900, null, 1e-8, VDD / 2);
		const input = center * 1.6;
		const program = fixture({
			r1Ohms: 49900,
			c1Farads: 1e-8,
			output: "vcoOut",
			comparatorInFromVcoOut: true,
			loopFilter: { comparator: 2, rOhms: 10000, cFarads: 1e-6 },
		});
		const samples = FS * 2;
		const reference = new ReferenceRuntime(program);
		reference.prepare(FS, { maxNewtonIterations: 64, inputSourceOhms: 0 });
		const engine = await V2WasmEngine.create(program);
		engine.prepare({ sampleRate: FS, maxNewtonIterations: 64, inputSourceOhms: 0 });
		const inputAt = pulseInputAt(input, 0.1, VDD);
		const inputBuffer = new Float64Array(1);
		let referenceEdges = 0;
		let wasmEdges = 0;
		let previousReference = 0;
		let previousWasm = 0;
		let maximumDifference = 0;
		for (let sample = 0; sample < samples; sample += 1) {
			const value = inputAt(sample);
			inputBuffer[0] = value;
			const a = reference.process(inputBuffer)[0] as number;
			const b = engine.processSample(value);
			maximumDifference = Math.max(maximumDifference, Math.abs(a - b));
			if (previousReference < VDD / 2 && a >= VDD / 2) referenceEdges += 1;
			if (previousWasm < VDD / 2 && b >= VDD / 2) wasmEdges += 1;
			previousReference = a;
			previousWasm = b;
		}
		console.log(
			`console parity, 2 s acquisition ratio 1.6 duty 0.1: reference ` +
				`${referenceEdges} rising edges, wasm ${wasmEdges}, maximum sample ` +
				`difference ${maximumDifference.toExponential(2)} V`,
		);
		expect(referenceEdges).toBe(wasmEdges);
		expect(maximumDifference).toBeLessThan(1e-6);
		engine.destroy();
	});

	it("agrees on an ODD-stateIndex acquisition cell", async () => {
		const center = expectedVcoFrequency(VDD, 49900, null, 1e-8, VDD / 2);
		const input = center * 1.6;
		const program = fixture({
			r1Ohms: 49900,
			c1Farads: 1e-8,
			output: "vcoOut",
			comparatorInFromVcoOut: true,
			loopFilter: { comparator: 2, rOhms: 10000, cFarads: 1e-6 },
			precedeWithClockDriver: true,
		});
		const block = program.blocks.find(
			(candidate) =>
				candidate.kind === "mna" &&
				candidate.stamps.some((stamp) => stamp.kind === "phase-locked-loop"),
		);
		if (block?.kind !== "mna") throw new Error("no PLL block");
		const pll = block.stamps.find(
			(stamp) => stamp.kind === "phase-locked-loop",
		);
		expect(pll?.stateIndex !== undefined && pll.stateIndex % 2 === 1).toBe(true);
		const samples = FS * 2;
		const reference = new ReferenceRuntime(program);
		reference.prepare(FS, { maxNewtonIterations: 64, inputSourceOhms: 0 });
		const engine = await V2WasmEngine.create(program);
		engine.prepare({ sampleRate: FS, maxNewtonIterations: 64, inputSourceOhms: 0 });
		const inputAt = shiftedPulseInputAt(input, 0.1, 0.95, VDD);
		const inputBuffer = new Float64Array(1);
		let referenceEdges = 0;
		let wasmEdges = 0;
		let previousReference = 0;
		let previousWasm = 0;
		let maximumDifference = 0;
		for (let sample = 0; sample < samples; sample += 1) {
			const value = inputAt(sample);
			inputBuffer[0] = value;
			const a = reference.process(inputBuffer)[0] as number;
			const b = engine.processSample(value);
			maximumDifference = Math.max(maximumDifference, Math.abs(a - b));
			if (previousReference < VDD / 2 && a >= VDD / 2) referenceEdges += 1;
			if (previousWasm < VDD / 2 && b >= VDD / 2) wasmEdges += 1;
			previousReference = a;
			previousWasm = b;
		}
		console.log(
			`console parity, 2 s ODD-stateIndex acquisition ratio 1.6 duty 0.1: ` +
				`reference ${referenceEdges} rising edges, wasm ${wasmEdges}, ` +
				`maximum sample difference ${maximumDifference.toExponential(2)} V`,
		);
		expect(referenceEdges).toBe(wasmEdges);
		expect(maximumDifference).toBeLessThan(1e-6);
		engine.destroy();
	});
});

describe.skipIf(!wasmBinaryPresent)("CD4046B cost", () => {
	it("reports Newton iterations and wall time per audio second on both consoles", async () => {
		const r1 = 49900;
		const c1 = 1e-8;
		const input = expectedVcoFrequency(VDD, r1, null, c1, VDD / 2) * 1.05;
		const program = fixture({
			r1Ohms: r1,
			c1Farads: c1,
			output: "vcoOut",
			comparatorInFromVcoOut: true,
			loopFilter: { comparator: 1, rOhms: 10000, cFarads: 1e-6 },
		});
		const samples = FS;
		const inputAt = squareInputAt(input, 0, VDD);
		const reference = render(program, samples, inputAt);
		const engine = await V2WasmEngine.create(program);
		engine.prepare({ ...TRAPEZOID, sampleRate: FS, maxNewtonIterations: 64, inputSourceOhms: 0 });
		const started = performance.now();
		for (let sample = 0; sample < samples; sample += 1) {
			engine.processSample(inputAt(sample));
		}
		const wasmMilliseconds = performance.now() - started;
		const wasmIterations = engine.getPredictorTelemetry().totalIterations;
		engine.destroy();
		// Printed, not asserted against a machine-specific wall time. `bun test
		// packages/runtime/tests/cd4046.test.ts -t cost` reproduces these numbers.
		console.log(
			`CD4046B cost, 1 s of the lock circuit at 48 kHz: reference ` +
				`${(reference.iterations / samples).toFixed(3)} iterations/sample, ` +
				`${(reference.milliseconds / 1000).toFixed(3)} s wall / audio second; ` +
				`wasm ${(wasmIterations / samples).toFixed(3)} iterations/sample, ` +
				`${(wasmMilliseconds / 1000).toFixed(3)} s wall / audio second.`,
		);
		expect(reference.iterations).toBeGreaterThan(samples);
		expect(wasmIterations).toBeGreaterThan(samples);
	});
});
