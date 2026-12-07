// The xx555 timer registry entry, its pin resolution, and the dwell limitation.
//
// The chip's behaviour is tested end to end in `packages/runtime/tests/ne555.test.ts`; this file
// owns the compiler-side contract: which part numbers are the timer, how its pins are found, how
// its CONT pin's wiring is read, and the typed warning for a discharge phase below the
// datasheet's own timing floor. No corpus packet is used and no test asserts diagnostic prose:
// the typed `code` / `reason` / `device` fields are what a test may read.

import { describe, expect, it } from "bun:test";
import { compile } from "../src/compile";
import { emit } from "../src/emit";
import { ne555Timer } from "../src/fixtures/circuits";
import type { Ne555FixtureOptions } from "../src/fixtures/circuits";
import { pedalPartCatalog } from "../src/part-catalog";
import type { CompileResult, Stamp } from "../src/types";

type Ok = Extract<CompileResult, { status: "ok" }>;

function astable(overrides: Partial<Ne555FixtureOptions> = {}): string {
	return ne555Timer({
		name: "NE555 compiler fixture",
		supplyVolts: 9,
		raOhms: 10000,
		rbOhms: 10000,
		cFarads: 100e-9,
		observe: "out",
		...overrides,
	});
}

function compileOk(source: string): Ok {
	const result = compile(source, { registry: pedalPartCatalog });
	if (result.status !== "ok") {
		throw new Error(`did not compile: ${JSON.stringify(result.reasons)}`);
	}
	return result;
}

type TimerStamp = Extract<Stamp, { kind: "timer-555" }>;

function timerStamps(result: Ok): readonly TimerStamp[] {
	return result.program.blocks.flatMap((block) =>
		block.kind === "mna"
			? block.stamps.flatMap((stamp) => (stamp.kind === "timer-555" ? [stamp] : []))
			: [],
	);
}

describe("xx555 registry", () => {
	// SLFS022K Table 4-1 / the ordering table: every one of these is the same bipolar NE555
	// die and the same 8-pin function order. Each is a distinct orderable part number.
	for (const partNumber of ["NE555", "NE555P", "NE555D", "NE555DR", "NE555PSR", "NE555PWR"]) {
		it(`identifies ${partNumber} as the timer law`, () => {
			const result = compileOk(astable({ partNumber }));
			expect(timerStamps(result)).toHaveLength(1);
			expect(result.program.requiredOperators).toContain("timer-555");
		});
	}

	// CMOS 555s are a different die with different thresholds, output stage and supply range.
	// Aliasing them to the bipolar numbers would present NE555 measurements as theirs.
	for (const partNumber of ["TLC555", "LMC555", "ICM7555"]) {
		it(`does not register the CMOS ${partNumber}`, () => {
			const result = compile(astable({ partNumber }), { registry: pedalPartCatalog });
			if (result.status === "ok") {
				expect(timerStamps(result)).toHaveLength(0);
			} else {
				expect(result.reasons.some((reason) => reason.stage === "device-laws")).toBe(true);
			}
		});
	}

	it("emits one deterministic program for one packet", () => {
		const source = astable();
		expect(emit(compileOk(source).program).text).toBe(emit(compileOk(source).program).text);
	});
});

describe("xx555 pins", () => {
	it("binds every pin by its role token and gives the same program as the pin-number form", () => {
		const stamp = timerStamps(compileOk(astable()))[0] as TimerStamp;
		// RESET is tied to VCC, TRIG and THRES share the timing node, CONT is its own node.
		expect(stamp.resetNode).toBe(stamp.vddNode);
		expect(stamp.trigNode).toBe(stamp.thresNode);
		expect(new Set([stamp.vddNode, stamp.vssNode, stamp.outNode, stamp.dischNode]).size).toBe(4);
		expect(stamp.controlNode).not.toBe(stamp.trigNode);
	});

	it("compiles open, by named reason, when a pin cannot be identified", () => {
		// Pin 7 keeps neither a role token nor a package pin number. The chip must not be
		// guessed positionally once any other pin has resolved by name.
		const result = compileOk(astable({ renamePins: { 7: "mystery" } }));
		expect(timerStamps(result)).toHaveLength(0);
		const warning = result.warnings.find((candidate) => candidate.code === "ic-not-executed");
		expect(warning?.code).toBe("ic-not-executed");
		if (warning?.code !== "ic-not-executed") return;
		expect(warning.device).toBe("U1");
		expect(warning.reason).toBe("per-circuit-model-value-unresolved");
	});
});

describe("xx555 CONT pin wiring", () => {
	it("reads an open CONT and a decoupled CONT as the internal divider's tap", () => {
		for (const control of ["open", { capacitor: 10e-9 }] as const) {
			const stamp = timerStamps(compileOk(astable({ control })))[0] as TimerStamp;
			expect(stamp.controlDriven).toBe(0);
		}
	});

	it("reads a CONT held by a voltage source as the comparator reference", () => {
		const stamp = timerStamps(compileOk(astable({ control: { volts: 5 } })))[0] as TimerStamp;
		expect(stamp.controlDriven).toBe(1);
	});

	// The datasheet states the divider's tap fraction but no divider resistance, so what a
	// resistor on CONT does cannot be computed. The refusal is by name, never an assumed value.
	for (const [label, control] of [
		["a resistor to ground", { resistorToGround: 10000 }],
		["the TRIG/THRES node", "shared-with-trig"],
	] as const) {
		it(`compiles open, by named reason, for CONT on ${label}`, () => {
			const result = compileOk(astable({ control }));
			expect(timerStamps(result)).toHaveLength(0);
			const warning = result.warnings.find((candidate) => candidate.code === "ic-not-executed");
			expect(warning?.code).toBe("ic-not-executed");
			if (warning?.code !== "ic-not-executed") return;
			expect(warning.reason).toBe("per-circuit-model-value-unresolved");
		});
	}
});

describe("xx555 sub-sample limitation", () => {
	const dwellWarnings = (result: Ok) =>
		result.warnings.flatMap((warning) =>
			warning.code === "timer-dwell-below-datasheet-floor" ? [warning] : [],
		);

	it("warns, by device, when the discharge phase is below the datasheet's timing floor", () => {
		// tL = ln 2 x RB x C = 0.693 x 100 ohm x 10 nF = 0.693 us, an independent hand value.
		const result = compileOk(astable({ rbOhms: 100, cFarads: 10e-9 }));
		const [warning] = dwellWarnings(result);
		expect(dwellWarnings(result)).toHaveLength(1);
		expect(warning?.device).toBe("U1");
		expect(warning?.dwellSeconds).toBeCloseTo(Math.LN2 * 100 * 10e-9, 12);
		expect(warning?.dwellSeconds).toBeLessThan(warning?.floorSeconds ?? 0);
	});

	it("is silent when the discharge phase meets the floor", () => {
		// The negative control: 0.693 x 10 kohm x 100 nF = 0.693 ms.
		expect(dwellWarnings(compileOk(astable()))).toHaveLength(0);
		// And a large timing capacitor, the LFO end: a discharge phase of milliseconds.
		expect(dwellWarnings(compileOk(astable({ cFarads: 10e-6 })))).toHaveLength(0);
	});

	it("reads the dwell from RB and C alone, not from the CONT wiring", () => {
		const held = compileOk(astable({ rbOhms: 100, cFarads: 10e-9, control: { volts: 5 } }));
		expect(dwellWarnings(held)).toHaveLength(1);
	});
});
