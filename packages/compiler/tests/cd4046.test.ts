// The CD4046B registry entry and the timing network read from connectivity.
//
// The chip's behaviour is tested end to end in `packages/runtime/tests/cd4046.test.ts`;
// this file owns the compiler-side contract: identification, the per-circuit values
// stage 3 fills from the packet, and the named open when either timing part is absent.
// No corpus packet is used, and no test asserts diagnostic prose -- the typed
// `code`/`reason` fields are what a test may read.

import { describe, expect, it } from "bun:test";
import { compile } from "../src/compile";
import { emit } from "../src/emit";
import { pedalPartCatalog } from "../src/part-catalog";
import { cd4046PhaseLockedLoop } from "../src/fixtures/circuits";
import type { CompileResult, Stamp } from "../src/types";

function vcoFixture(overrides: Partial<Parameters<typeof cd4046PhaseLockedLoop>[0]> = {}) {
	return cd4046PhaseLockedLoop({
		name: "CD4046B compiler fixture",
		supplyVolts: 9,
		r1Ohms: 49900,
		r2Ohms: null,
		c1Farads: 1e-8,
		vcoInVolts: 4.5,
		output: "vcoOut",
		comparatorInFromVcoOut: false,
		...overrides,
	});
}

function compileOk(source: string): Extract<CompileResult, { status: "ok" }> {
	const result = compile(source, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	}
	return result;
}

function pllStamps(result: Extract<CompileResult, { status: "ok" }>): readonly Extract<Stamp, { kind: "phase-locked-loop" }>[] {
	return result.program.blocks.flatMap((block) =>
		block.kind === "mna"
			? block.stamps.flatMap((stamp) =>
					stamp.kind === "phase-locked-loop" ? [stamp] : [],
				)
			: [],
	) as readonly Extract<Stamp, { kind: "phase-locked-loop" }>[];
}

describe("CD4046B registry", () => {
	it("identifies CD4046BE and CD4046B as the phase-locked-loop law", () => {
		for (const partNumber of ["CD4046BE", "CD4046B"]) {
			const result = compileOk(vcoFixture({ partNumber }));
			expect(pllStamps(result)).toHaveLength(1);
			expect(result.program.requiredOperators).toContain("phase-locked-loop");
		}
	});

	it("fills R1 and C1 from the packet's own connectivity, not a default", () => {
		const first = compileOk(vcoFixture({ r1Ohms: 49900, c1Farads: 1e-8 }));
		const second = compileOk(vcoFixture({ r1Ohms: 100000, c1Farads: 2.2e-9 }));
		const a = pllStamps(first)[0] as Extract<Stamp, { kind: "phase-locked-loop" }>;
		const b = pllStamps(second)[0] as Extract<Stamp, { kind: "phase-locked-loop" }>;
		expect(a.r1Ohms).toBe(49900);
		expect(a.c1Farads).toBe(1e-8);
		expect(b.r1Ohms).toBe(100000);
		expect(b.c1Farads).toBe(2.2e-9);
		expect(a.r2Ohms).toBe(0);
		expect(emit(first.program).text).not.toBe(emit(second.program).text);
	});

	it("reads the optional R2 offset and keeps 0 when the pin is open", () => {
		const open = pllStamps(compileOk(vcoFixture({ r2Ohms: null })))[0];
		const offset = pllStamps(compileOk(vcoFixture({ r2Ohms: 100000 })))[0];
		expect(open?.r2Ohms).toBe(0);
		expect(offset?.r2Ohms).toBe(100000);
	});

	it("maps every pin by the datasheet's own role tokens", () => {
		const result = compileOk(
			vcoFixture({ output: "vcoOut", comparatorInFromVcoOut: false }),
		);
		const block = result.program.blocks.find(
			(candidate) =>
				candidate.kind === "mna" &&
				candidate.stamps.some((stamp) => stamp.kind === "phase-locked-loop"),
		);
		if (block?.kind !== "mna") throw new Error("no PLL block");
		const stamp = block.stamps.find(
			(candidate) => candidate.kind === "phase-locked-loop",
		) as Extract<Stamp, { kind: "phase-locked-loop" }>;
		// A lowered stamp's node fields are rows into the block, not source node ids;
		// `nodeIds` is the map back. Fixture node map: 0 ground, 1 input/SIGNAL IN,
		// 2 output/VCO OUT, 20..35 the chip's pins 1..16.
		const node = (row: number): number => block.nodeIds[row] as number;
		expect(node(stamp.signalIn)).toBe(1);
		expect(node(stamp.vcoOut)).toBe(2);
		expect(node(stamp.comparatorIn)).toBe(22);
		expect(node(stamp.inhibit)).toBe(24);
		expect(node(stamp.vcoIn)).toBe(28);
		expect(node(stamp.demodOut)).toBe(29);
		expect(node(stamp.phasePulses)).toBe(20);
		expect(node(stamp.pc1Out)).toBe(21);
		expect(node(stamp.pc2Out)).toBe(32);
		expect(node(stamp.zener)).toBe(34);
		expect(node(stamp.vddNode)).toBe(35);
		expect(node(stamp.vssNode)).toBe(0);
	});

	it("emits one deterministic program for one packet", () => {
		const source = vcoFixture();
		expect(emit(compileOk(source).program).text).toBe(
			emit(compileOk(source).program).text,
		);
	});
});

describe("CD4046B timing network refusals", () => {
	for (const [missing, options] of [
		["C1", { omitC1: true }],
		["R1", { omitR1: true }],
	] as const) {
		it(`compiles open, by name, when ${missing} is absent`, () => {
			const result = compileOk(vcoFixture(options));
			expect(pllStamps(result)).toHaveLength(0);
			const warning = result.warnings.find(
				(candidate) => candidate.code === "ic-not-executed",
			);
			expect(warning?.code).toBe("ic-not-executed");
			if (warning?.code !== "ic-not-executed") return;
			expect(warning.device).toBe("IC1");
			// A named refusal, never a silent default oscillator: the typed reason says
			// which path decided it, and `detail` (prose, not asserted) names the part.
			expect(warning.reason).toBe("per-circuit-model-value-unresolved");
		});
	}

	it("refuses a pin 12 that is connected, but not by R2 to VSS", () => {
		// An open pin 12 is the no-offset configuration. A resistor returned to VDD is
		// not open, and reading it as "no offset" would silently delete the offset the
		// component exists to set.
		const result = compileOk(
			vcoFixture({ r2Ohms: 100000, r2Return: "vdd" }),
		);
		expect(pllStamps(result)).toHaveLength(0);
		const warning = result.warnings.find(
			(candidate) => candidate.code === "ic-not-executed",
		);
		expect(warning?.code).toBe("ic-not-executed");
		if (warning?.code !== "ic-not-executed") return;
		expect(warning.reason).toBe("per-circuit-model-value-unresolved");
	});

	it("does not refuse the pedal for a missing timing part", () => {
		// The status is the point: a registered chip whose per-circuit value is absent is
		// a named hole, not a refusal. The remaining components need not form an executed
		// block -- with the chip open they reach no output -- so `order` may be empty.
		const result = compileOk(vcoFixture({ omitC1: true }));
		expect(result.warnings.some((warning) => warning.code === "ic-not-executed")).toBe(
			true,
		);
	});
});
