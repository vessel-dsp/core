// PT2399: the delay follows the current drawn from pin 6, and can be modulated.
//
// Every assertion is against a hand-computed value or against an independent
// integration of the *probed* pin current -- never against what the code under test
// currently emits. The four acceptance cases live here as behavioural tests; the
// full measurement tables (baseline build, artifact and ghost-echo packets) live in
// `.dispatch-evidence/REPORT.md`.

import { describe, expect, it } from "bun:test";
import { compile } from "@vessel-dsp/compiler";
import { pedalPartCatalog } from "@vessel-dsp/compiler";
import {
	derive,
	pt2399ClockDerivedDelay,
	pt2399LfoSweptDelay,
	pt2399SecondCurrentSource,
	pt2399SecondCurrentSourceAbove,
	pt2399SweptCurrent,
	pt2399SweptCurrent8Hz,
} from "@vessel-dsp/compiler/fixtures/circuits";
import type { Program } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { TRAPEZOID } from "./integrator";

const RATE = 48_000;
const OFFSET_SECONDS = 0.0297;
const SECONDS_PER_AMP = 2.865e-5;

function compileOrThrow(source: string): Program {
	const result = compile(source, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	}
	return result.program;
}

/** The static period for a pin current in amperes; non-positive is a stopped clock. */
function period(amps: number): number {
	return amps > 0 ? OFFSET_SECONDS + SECONDS_PER_AMP / amps : Number.POSITIVE_INFINITY;
}

/**
 * Onset of the echo, in samples after the impulse: the first sample after `search`
 * whose magnitude exceeds 0.5% of the run's peak and whose next 64 samples keep
 * growing. The growth test rejects a decaying dry-path tail (the artifact and the
 * ghost echo both have one) while keeping the echo's own leading edge.
 */
function echoOnset(
	program: Program,
	controls: Readonly<Record<string, number>>,
	searchMs = 10,
): number {
	const run = (impulse: boolean) => {
		const runtime = new ReferenceRuntime(program);
		runtime.prepare(RATE, TRAPEZOID);
		for (const [id, position] of Object.entries(controls)) runtime.setControl(id, position);
		runtime.process(new Float64Array(RATE / 4));
		const input = new Float64Array(RATE * 2);
		if (impulse) input[100] = 0.1;
		return runtime.process(input);
	};
	const driven = run(true);
	const silent = run(false);
	const start = Math.round((searchMs / 1000) * RATE);
	let peak = 0;
	for (let i = start; i < driven.length; i += 1) {
		peak = Math.max(peak, Math.abs((driven[i] ?? 0) - (silent[i] ?? 0)));
	}
	const threshold = peak * 5e-3;
	const grows = peak * 0.05;
	for (let i = start; i < driven.length - 64; i += 1) {
		if (Math.abs((driven[i] ?? 0) - (silent[i] ?? 0)) <= threshold) continue;
		let ahead = 0;
		for (let k = i; k < i + 64; k += 1) {
			ahead = Math.max(ahead, Math.abs((driven[k] ?? 0) - (silent[k] ?? 0)));
		}
		if (ahead > grows) return i - 100;
	}
	throw new Error("no echo in the render");
}

/** The largest amplitude at `fm` in a trace, fitted over whole cycles of `[from, to]`. */
function amplitudeAt(
	t: readonly number[],
	value: readonly number[],
	fm: number,
	from: number,
	to: number,
): number {
	const cycles = Math.floor((to - from) * fm);
	if (cycles < 2) throw new Error("too few cycles to fit");
	const span = cycles / fm;
	const t0 = to - span;
	let sumCos = 0;
	let sumSin = 0;
	let count = 0;
	for (let index = 0; index < t.length; index += 1) {
		const at = t[index] as number;
		if (at < t0 || at > to) continue;
		const v = value[index] as number;
		sumCos += v * Math.cos(2 * Math.PI * fm * (at - t0));
		sumSin += v * Math.sin(2 * Math.PI * fm * (at - t0));
		count += 1;
	}
	return count === 0 ? 0 : (2 * Math.hypot(sumCos, sumSin)) / count;
}

function dominantFrequency(
	t: readonly number[],
	value: readonly number[],
	fromHz: number,
	toHz: number,
	from: number,
	to: number,
): { hz: number; amplitude: number } {
	let best = { hz: 0, amplitude: 0 };
	for (let hz = fromHz; hz <= toHz; hz += 0.01) {
		const amplitude = amplitudeAt(t, value, hz, from, to);
		if (amplitude > best.amplitude) best = { hz, amplitude };
	}
	return best;
}

/** The pin-6 branch current, once per `chunk` samples, positive out of the pin. */
function probePinCurrent(
	program: Program,
	controls: Readonly<Record<string, number>>,
	seconds: number,
	chunk = 4,
): { t: number[]; amps: number[] } {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(RATE, TRAPEZOID);
	for (const [id, position] of Object.entries(controls)) runtime.setControl(id, position);
	let blockId = "";
	let sourceIndex = -1;
	for (const block of program.blocks) {
		if (block.kind !== "mna") continue;
		for (const stamp of block.stamps) {
			if (stamp.kind === "dc-source" && stamp.internal === true) {
				blockId = block.id;
				sourceIndex = stamp.sourceIndex;
			}
		}
	}
	if (sourceIndex < 0) throw new Error("no internal pin-current source in the program");
	const t: number[] = [];
	const amps: number[] = [];
	for (let n = 0; n < Math.round((seconds * RATE) / chunk); n += 1) {
		runtime.process(new Float64Array(chunk));
		const match = runtime
			.branchCurrentSnapshot()
			.find((entry) => entry.blockId === blockId && entry.sourceIndex === sourceIndex);
		t.push(((n + 1) * chunk) / RATE);
		amps.push(-(match?.amps ?? Number.NaN));
	}
	return { t, amps };
}

/**
 * The delay the clocked line should produce from a probed current, by integrating
 * `1 / Ds(I)` and inverting the phase. Independent of the runtime's own line state:
 * it uses the law and the current only.
 */
function integratedDelay(
	current: { t: number[]; amps: number[] },
	chunk: number,
): { t: number[]; delay: number[] } {
	const fs = RATE / chunk;
	const periods = current.amps.map(period);
	const phase: number[] = [0];
	for (let i = 1; i < periods.length; i += 1) {
		phase.push((phase[i - 1] as number) + 1 / ((periods[i - 1] as number) * fs));
	}
	const delay: number[] = [];
	for (let i = 0; i < phase.length; i += 1) {
		const target = (phase[i] as number) - 1;
		if (target <= 0) {
			delay.push(Number.NaN);
			continue;
		}
		let lo = 0;
		let hi = i;
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1;
			if ((phase[mid] as number) <= target) lo = mid;
			else hi = mid;
		}
		const span = (phase[hi] as number) - (phase[lo] as number);
		const frac = span > 0 ? (target - (phase[lo] as number)) / span : 0;
		delay.push((i - (lo + frac)) / fs);
	}
	return { t: current.t, delay };
}

/** The delay waveform read from a rendered steady tone, by quadrature demodulation. */
function renderedDelay(
	program: Program,
	controls: Readonly<Record<string, number>>,
	toneHz: number,
	seconds: number,
	warmup = 0.6,
): { t: number[]; delay: number[] } {
	const runtime = new ReferenceRuntime(program);
	runtime.prepare(RATE, TRAPEZOID);
	for (const [id, position] of Object.entries(controls)) runtime.setControl(id, position);
	runtime.process(new Float64Array(Math.round(warmup * RATE)));
	const n = Math.round(seconds * RATE);
	const input = new Float64Array(n);
	for (let i = 0; i < n; i += 1) {
		input[i] = 0.02 * Math.sin((2 * Math.PI * toneHz * i) / RATE);
	}
	const output = runtime.process(input);
	const window = Math.round(RATE / toneHz);
	const t: number[] = [];
	const phase: number[] = [];
	for (let i = window; i < n; i += 8) {
		let sumI = 0;
		let sumQ = 0;
		for (let k = i - window; k < i; k += 1) {
			const local = (2 * Math.PI * toneHz * k) / RATE;
			sumI += (output[k] ?? 0) * Math.cos(local);
			sumQ -= (output[k] ?? 0) * Math.sin(local);
		}
		t.push(i / RATE);
		phase.push(Math.atan2(sumQ, sumI));
	}
	for (let i = 1; i < phase.length; i += 1) {
		let delta = (phase[i] as number) - (phase[i - 1] as number);
		while (delta > Math.PI) delta -= 2 * Math.PI;
		while (delta < -Math.PI) delta += 2 * Math.PI;
		phase[i] = (phase[i - 1] as number) + delta;
	}
	return {
		t,
		delay: phase.map((value) => -value / (2 * Math.PI * toneHz)),
	};
}

function removeMean(value: readonly number[]): number[] {
	const finite = value.filter(Number.isFinite);
	const mean = finite.reduce((sum, v) => sum + v, 0) / Math.max(1, finite.length);
	return value.map((v) => v - mean);
}

describe("PT2399 pin 6: a held pin whose current sets the delay", () => {
	it("compiles the pin as a held source, not a series resistance walk", () => {
		const program = compileOrThrow(pt2399ClockDerivedDelay);
		const composed = program.blocks.find((block) => block.kind === "composed");
		if (composed?.kind !== "composed") throw new Error("no composed block");
		expect(composed.delayProvenance).toBe("pin-current");
		const tap = composed.positions[0]?.ops.find((op) => op.op === "delay-tap-fractional");
		if (tap?.op !== "delay-tap-fractional" || tap.length.mode !== "clocked-line") {
			throw new Error("not a clocked-line tap");
		}
		const block = composed.clockedLine;
		if (block === undefined || block === null) throw new Error("no pin-current port");
		const pin = program.blocks.find((candidate) => candidate.id === block.block);
		if (pin?.kind !== "mna") throw new Error("pin block is not MNA");
		const source = pin.stamps.find((stamp) => stamp.kind === "dc-source");
		if (source?.kind !== "dc-source") throw new Error("no pin hold");
		expect(source.volts).toBe(2.5);
		expect(source.internal).toBe(true);
		expect(source.sourceIndex).toBeGreaterThanOrEqual(0);
		expect(block.row).toBe(pin.nodeCount + source.sourceIndex);
		expect(tap.length.offsetSeconds).toBe(OFFSET_SECONDS);
		expect(tap.length.secondsPerAmp).toBe(SECONDS_PER_AMP);
		// The static number is the line's capacity, not a delay: the delay is integrated.
		expect(composed.positions[0]?.lines.dl?.delaySeconds).toBe(1);
	});

	it("A1: static networks keep their delay at every control position", () => {
		// The ab5ab57 build's own impulse onsets at 48 kHz, measured before the change.
		const baseline = [2636, 9512, 16388, 23264, 30140];
		const program = compileOrThrow(pt2399ClockDerivedDelay);
		for (const [index, position] of [0, 0.25, 0.5, 0.75, 1].entries()) {
			const onsets = echoOnset(program, { Time: position as number });
			const rOhms = 2200 + position * 50000;
			const expected = period(2.5 / rOhms) * RATE;
			expect(Math.abs(onsets - (baseline[index] as number))).toBeLessThanOrEqual(1);
			expect(Math.abs(onsets - expected)).toBeLessThanOrEqual(1);
		}
	}, 60_000);

	it("A2: the law reads the sum of currents at pin 6, not one resistance", () => {
		const cases = [
			{ source: pt2399SecondCurrentSource, volts: 1.5 },
			{ source: pt2399SecondCurrentSourceAbove, volts: 4 },
		];
		for (const { source, volts } of cases) {
			const program = compileOrThrow(source);
			const amps = 2.5 / 10000 + (2.5 - volts) / 22000;
			const expected = period(amps) * RATE;
			expect(Math.abs(echoOnset(program, {}) - expected)).toBeLessThanOrEqual(1);
		}
	}, 120_000);

	it("A3: the delay follows the clocked line, not the movable tap", () => {
		const tolerances = { formula: 0.02, integration: 0.02, movableTap: 0.02 };
		const cases = [
			{ source: pt2399SweptCurrent, fm: 5 },
			{ source: pt2399SweptCurrent8Hz, fm: 8 },
		];
		for (const { source, fm } of cases) {
			const program = compileOrThrow(source);
			const current = probePinCurrent(program, {}, 2.0);
			const integrated = integratedDelay(current, 4);
			const ds = current.amps.map(period);
			const d0 = ds.reduce((sum, v) => sum + v, 0) / ds.length;
			// m is the fractional amplitude of the static period itself: the law has an
			// additive 29.7 ms intercept, so the current's own fraction overstates it.
			const dsAmplitude =
				(Math.max(...ds.slice(2000)) - Math.min(...ds.slice(2000))) / 2;
			const m = dsAmplitude / d0;
			const x = fm * d0;
			const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
			const formula = m * d0 * sinc;

			const rendered = renderedDelay(program, {}, 100, 2.0);
			const renderedAmplitude = amplitudeAt(
				rendered.t,
				removeMean(rendered.delay),
				fm,
				0.6,
				2.0,
			);
			const integratedAmplitude = amplitudeAt(
				integrated.t,
				removeMean(integrated.delay),
				fm,
				0.2,
				1.9,
			);
			// The movable-tap shortcut: D(t) = Ds(I(t)).
			const movableTap = dsAmplitude;

			expect(
				Math.abs(renderedAmplitude / formula - 1),
			).toBeLessThan(tolerances.formula);
			expect(
				Math.abs(renderedAmplitude / integratedAmplitude - 1),
			).toBeLessThan(tolerances.integration);
			// The negative control must fail the same check, by construction.
			expect(
				Math.abs(movableTap / formula - 1),
			).toBeGreaterThan(tolerances.movableTap);
		}
	}, 120_000);

	it("A4: a solved op-amp LFO moves the delay, and Depth at zero stops it", () => {
		// Stated before the run: depth within 15% of the integration of the probed
		// current, LFO rate within 2%, and Depth=0 below 0.05 ms of movement.
		const depthTolerance = 0.15;
		const rateTolerance = 0.02;
		const steadyLimitSeconds = 0.00005;
		const program = compileOrThrow(pt2399LfoSweptDelay);

		const run = (depth: number) => {
			const current = probePinCurrent(program, { Animate: 0.5, Depth: depth }, 3.0, 4);
			const integrated = integratedDelay(current, 4);
			const from = 1.2;
			const to = 2.9;
			const lfo = dominantFrequency(
				current.t,
				removeMean(current.amps),
				2,
				8,
				from,
				to,
			);
			const expected = amplitudeAt(
				integrated.t,
				removeMean(integrated.delay),
				lfo.hz,
				from,
				to,
			);
			const rendered = renderedDelay(program, { Animate: 0.5, Depth: depth }, 100, 3.0);
			const measured = amplitudeAt(
				rendered.t,
				removeMean(rendered.delay),
				lfo.hz,
				0.8,
				3.2,
			);
			return { lfoHz: lfo.hz, currentAmplitude: lfo.amplitude, expected, measured, rendered };
		};

		const swept = run(1);
		expect(Math.abs(swept.measured / swept.expected - 1)).toBeLessThan(depthTolerance);
		// The delay moves at the LFO rate: the rendered waveform's dominant frequency,
		// searched over the same band, is the current's own.
		expect(swept.lfoHz).toBeGreaterThan(2);
		expect(swept.lfoHz).toBeLessThan(8);
		const renderedDominant = dominantFrequency(
			swept.rendered.t,
			removeMean(swept.rendered.delay),
			2,
			8,
			0.8,
			3.0,
		);
		expect(Math.abs(renderedDominant.hz / swept.lfoHz - 1)).toBeLessThan(rateTolerance);

		const steady = run(0);
		expect(steady.currentAmplitude).toBeLessThan(1e-6);
		expect(steady.measured).toBeLessThan(steadyLimitSeconds);
	}, 120_000);

	it("works with a capacitor on the pin-6 node", () => {
		// A 100n from pin 6 to ground is a bypass capacitor, not a DC path: the held pin's
		// current is unchanged, so the static delay must be exactly the same.
		const source = derive(
			pt2399ClockDerivedDelay,
			"  - id: R_VCO_FIXED",
			`  - id: C_VCO
    kind: capacitor
    name: C_VCO
    sourceTypeName: Circuit.Capacitor
    origin:
      x: 0
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 40
        position:
          x: 0
          y: 0
      - name: b
        node: 0
        position:
          x: 0
          y: 0
    properties:
      Capacitance: "100n"
  - id: R_VCO_FIXED`,
		);
		const program = compileOrThrow(source);
		const expected = period(2.5 / 27200) * RATE;
		expect(Math.abs(echoOnset(program, { Time: 0.5 }) - expected)).toBeLessThanOrEqual(1);
	});

	it("stops cleanly when the pin current is zero or negative", () => {
		// 10k to ground and 22k to 10 V: 250 uA out plus 341 uA in, so the pin supplies
		// nothing. The VCO stops; the line holds its oldest sample (silence, having been
		// seeded from silence) and no NaN or Infinity reaches the output.
		const source = derive(
			pt2399SecondCurrentSource,
			'      Voltage: "1.5"',
			'      Voltage: "10"',
		);
		const program = compileOrThrow(source);
		const runtime = new ReferenceRuntime(program);
		runtime.prepare(RATE, TRAPEZOID);
		const input = new Float64Array(RATE);
		input[100] = 0.1;
		const output = runtime.process(input);
		expect(output.every(Number.isFinite)).toBe(true);
		expect(runtime.telemetry().nonFiniteSamples).toBe(0);
		const silent = new ReferenceRuntime(program);
		silent.prepare(RATE, TRAPEZOID);
		const quiet = silent.process(new Float64Array(RATE));
		let worst = 0;
		for (let i = 0; i < output.length; i += 1) {
			worst = Math.max(worst, Math.abs((output[i] ?? 0) - (quiet[i] ?? 0)));
		}
		// A stopped clock shifts no sample: the impulse never reaches the output.
		expect(worst).toBeLessThan(1e-9);
	});

	it("refuses an unconnected or grounded VCO pin by name", () => {
		const grounded = derive(
			pt2399ClockDerivedDelay,
			"- name: pin6_VCO\n        role: pin\n        node: 40",
			"- name: pin6_VCO\n        role: pin\n        node: 0",
		);
		const groundedResult = compile(grounded, { registry: pedalPartCatalog });
		expect(groundedResult.status).toBe("unsupported");
		if (groundedResult.status === "unsupported") {
			expect(groundedResult.reasons[0]?.reason).toContain("grounded");
		}
		const floating = derive(
			pt2399ClockDerivedDelay,
			"- name: pin6_VCO\n        role: pin\n        node: 40",
			"- name: pin6_VCO\n        role: pin\n        node: 99",
		);
		const floatingResult = compile(floating, { registry: pedalPartCatalog });
		expect(floatingResult.status).toBe("unsupported");
		if (floatingResult.status === "unsupported") {
			expect(floatingResult.reasons[0]?.reason).toContain("unconnected");
		}
	});
});

describe("PT2399 clocked line: the two consoles agree", () => {
	it("A5: A2 and A4 are sample-identical at oversample 1 and 4", async () => {
		// A2 is a linear pin network and a source: the existing console bar for a
		// sample-wise pass is 1e-9 (v2-wasm.test.ts), and the clocked line meets it.
		// A4 carries a free-running op-amp relaxation LFO: its saturation makes the
		// two consoles' Newton paths differ in the last bits, and the oscillator
		// amplifies that exponentially. The existing render bar for such a circuit is
		// 1e-4 (v2-wasm-oversample.test.ts); the clocked line's own arithmetic is
		// covered exactly by A2 and by the A3 evidence fixture.
		const cases: {
			source: string;
			controls: Record<string, number>;
			tolerance: number;
		}[] = [
			{ source: pt2399SecondCurrentSource, controls: {}, tolerance: 1e-9 },
			{
				source: pt2399LfoSweptDelay,
				controls: { Animate: 0.5, Depth: 1 },
				tolerance: 1e-4,
			},
		];
		for (const { source, controls, tolerance } of cases) {
			const program = compileOrThrow(source);
			for (const oversample of [1, 4]) {
				// Both consoles run the engine's default integrator: Lobatto at oversample 1 where the program
				// qualifies, the trapezoid at 4. Controls move after a short warm-up, the supported mid-stream order:
				// the two consoles solve the operating point at different moments, so a control moved between
				// `prepare()` and the first sample starts them from different points (measured on A4 at oversample 1:
				// 9.8e-5 V at an op-amp node and 9.9e-4 V at the output, against 1.5e-10 and 1.1e-6 mid-stream).
				const ts = new ReferenceRuntime(program);
				ts.prepare(RATE, { oversample });
				const wasm = await V2WasmEngine.create(program);
				wasm.prepare({ sampleRate: RATE, oversample });
				const samples = oversample === 1 ? 48_000 : 12_000;
				let worst = 0;
				for (let i = 0; i < samples; i += 1) {
					if (i === 10) {
						for (const [id, position] of Object.entries(controls)) {
							ts.setControl(id, position);
							wasm.setControl(id, position);
						}
					}
					const input = i === 100 ? 0.05 : 0.01 * Math.sin((2 * Math.PI * 100 * i) / RATE);
					const expected = ts.process(new Float64Array([input]))[0] as number;
					const actual = wasm.processSample(input);
					worst = Math.max(worst, Math.abs(actual - expected));
				}
				wasm.destroy();
				expect(worst).toBeLessThan(tolerance);
			}
		}
	}, 120_000);

	it("B1: reset() re-seeds a clocked line exactly like a fresh prepare()", async () => {
		// The reset contract: after any amount of history, `reset()` must render exactly
		// like a freshly prepared engine. The clocked line's phase ring, phase and read
		// index are part of that state; leaving them behind makes the line read history
		// that a fresh engine never had.
		//
		// History is deliberately different from the measured run (another control
		// position, 18 000 nonzero samples), so a stale phase or read index cannot hide
		// behind a matching buffer. The measured 1 s carries an impulse at sample 100 plus
		// a tone, so every case contains at least one echo.
		const cases: {
			source: string;
			controls: Record<string, number>;
			historyControls: Record<string, number>;
		}[] = [
			{
				source: pt2399ClockDerivedDelay,
				controls: { Time: 0 },
				historyControls: { Time: 0.5 },
			},
			{
				source: pt2399ClockDerivedDelay,
				controls: { Time: 1 },
				historyControls: { Time: 0.5 },
			},
			{
				source: pt2399SecondCurrentSource,
				controls: {},
				historyControls: {},
			},
		];
		for (const { source, controls, historyControls } of cases) {
			const program = compileOrThrow(source);
			const fresh = await V2WasmEngine.create(program);
			fresh.prepare({ ...TRAPEZOID, sampleRate: RATE });
			for (const [id, position] of Object.entries(controls)) fresh.setControl(id, position);

			const reused = await V2WasmEngine.create(program);
			reused.prepare({ ...TRAPEZOID, sampleRate: RATE });
			for (const [id, position] of Object.entries(historyControls)) reused.setControl(id, position);
			for (let i = 0; i < 18_000; i += 1) {
				reused.processSample(0.05 * Math.sin((2 * Math.PI * 220 * i) / RATE));
			}
			// The reset solves the operating point at the controls in force, so the target
			// control is set before it (and again after, as the contract states).
			for (const [id, position] of Object.entries(controls)) reused.setControl(id, position);
			reused.reset();
			for (const [id, position] of Object.entries(controls)) reused.setControl(id, position);

			let worst = 0;
			for (let i = 0; i < RATE; i += 1) {
				const input =
					(i === 100 ? 0.05 : 0) + 0.02 * Math.sin((2 * Math.PI * 100 * i) / RATE);
				const expected = fresh.processSample(input);
				const actual = reused.processSample(input);
				worst = Math.max(worst, Math.abs(actual - expected));
			}
			fresh.destroy();
			reused.destroy();
			expect(worst).toBe(0);
		}
	}, 120_000);
});
