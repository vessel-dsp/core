// RuntimeNode on a pedal with several input jacks: `processMulti` feeds one buffer to each jack,
// agrees with the reference runtime driven directly, passes the first input through when bypassed,
// and refuses a wrong channel count or an oversampled node instead of dropping inputs.

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { RuntimeNode } from "@vessel-dsp/chain";
import { compile } from "@vessel-dsp/compiler";
import { resistorDivider } from "@vessel-dsp/compiler/fixtures/circuits";
import { ReferenceRuntime } from "@vessel-dsp/runtime";

const SR = 44_100;
const N = 4096;
const result = compile(
	await Bun.file(join(import.meta.dir, "../fixtures/interchange/mini-mixer.vdsp")).text(),
);
if (result.status !== "ok") throw new Error("the Mini Mixer fixture did not compile");
const program = result.program;

const sine = (hz: number, amp: number): Float64Array =>
	Float64Array.from({ length: N }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
const zeros = (): Float64Array => new Float64Array(N);

describe("RuntimeNode with several inputs", () => {
	test("reports the declared input count; a one-input program reports 1", () => {
		expect(new RuntimeNode("m", "mixer", program).inputChannelCount).toBe(4);
		const single = compile(resistorDivider);
		if (single.status !== "ok") throw new Error("the divider did not compile");
		expect(new RuntimeNode("d", "divider", single.program).inputChannelCount).toBe(1);
	});

	test("processMulti matches the reference runtime driven directly", () => {
		const node = new RuntimeNode("m", "mixer", program);
		node.prepare(SR, { oversample: 1 });
		const signals = [sine(1000, 0.2), sine(1500, 0.15), sine(800, 0.1), sine(2000, 0.12)];
		const viaNode = node.processMulti(signals);

		const reference = new ReferenceRuntime(program);
		reference.prepare(SR, { oversample: 1 });
		for (const c of program.controls) reference.setControl(c.id, c.defaultPosition ?? 0.5);
		const direct = new Float64Array(N);
		reference.processBlockMulti(signals, [direct]);

		expect([...viaNode]).toEqual([...direct]);
		expect(Math.max(...viaNode.map(Math.abs))).toBeGreaterThan(0.01);
	});

	test("each input reaches the output on its own", () => {
		for (let channel = 0; channel < 4; channel += 1) {
			const node = new RuntimeNode("m", "mixer", program);
			node.prepare(SR, { oversample: 1 });
			const signals = [zeros(), zeros(), zeros(), zeros()];
			signals[channel] = sine(1000, 0.2);
			const out = node.processMulti(signals);
			let peak = 0;
			for (let i = N >> 1; i < N; i += 1) peak = Math.max(peak, Math.abs(out[i] ?? 0));
			expect(peak).toBeGreaterThan(0.01);
		}
	});

	test("bypassed, the first input passes through unchanged", () => {
		const node = new RuntimeNode("m", "mixer", program);
		node.prepare(SR, { oversample: 1 });
		node.bypassed = true;
		const first = sine(1000, 0.2);
		const out = node.processMulti([first, sine(500, 0.3), zeros(), zeros()]);
		expect([...out]).toEqual([...first]);
	});

	test("a wrong number of input buffers throws", () => {
		const node = new RuntimeNode("m", "mixer", program);
		node.prepare(SR, { oversample: 1 });
		expect(() => node.processMulti([zeros(), zeros()])).toThrow(/declares 4 input channel/);
	});

	test("an oversampled node refuses rather than drop inputs", () => {
		const node = new RuntimeNode("m", "mixer", program);
		node.prepare(SR, { oversample: 2 });
		expect(() => node.processMulti([zeros(), zeros(), zeros(), zeros()])).toThrow(
			/only at oversample 1/,
		);
	});
});
