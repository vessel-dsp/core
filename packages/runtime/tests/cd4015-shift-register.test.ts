// The CD4015BE dual 4-stage static shift register, as the Into the Unknown board uses it.
//
// Every assertion is against the datasheet's own truth table (TI CD4015B SCHS025D
// p. 3-42): a rising clock transfers DATA into stage 1 and shifts each stage's old
// value into the next; RESET high clears all four stages. The Q nodes read here are
// the **document's pins**, not the stamp's law slots, so a registry pin table that
// exchanges two pins is caught by the same test (see the swapped-pin control).
//
// The clock is the input jack, and DATA/RESET/CLOCK-B ride DC rails a test retargets
// with `setSupply`, because the runtime has one audio input and this chip needs two
// independent signals. The stamps commit an edge against the previous sample's
// solved node voltages -- the same once-per-sample rule the CD4013 half uses -- so a
// phase is held for two samples before the state it produces is observed.
import { describe, expect, it } from "bun:test";
import {
	compile,
	pedalPartCatalog,
	type PartRegistry,
	type Program,
} from "@vessel-dsp/compiler";
import { cd4015ShiftRegister } from "@vessel-dsp/compiler/fixtures/circuits";
import { ReferenceRuntime } from "../src/reference-runtime";
import { V2WasmEngine } from "../src/v2-wasm-engine";
import { wasmBinaryPresent, WASM_SKIP_REASON } from "./wasm-presence";
import { TRAPEZOID } from "./integrator";

const SAMPLE_RATE = 48_000;
const MAX_NEWTON = 64;

// Original fixture node ids. The test reads these, not the stamp's law slots, so it
// proves the registry's pin table put each stage on the pin the datasheet names.
const NODE = {
	clockA: 1,
	dataA: 2,
	resetA: 3,
	clockB: 4,
	dataB: 5,
	resetB: 6,
	q1A: 11,
	q2A: 12,
	q3A: 13,
	q4A: 20,
	q1B: 8,
	q2B: 9,
	q3B: 10,
	q4B: 14,
	vdd: 15,
} as const;

type MnaBlock = Extract<Program["blocks"][number], { kind: "mna" }>;
type ShiftStamp = Extract<MnaBlock["stamps"][number], { kind: "shift-register" }>;
type Fixture = {
	readonly program: Program;
	readonly blockIndex: number;
	readonly block: MnaBlock;
	readonly shiftA: ShiftStamp;
	readonly shiftB: ShiftStamp;
};

function compileFixture(registry: PartRegistry = pedalPartCatalog): Fixture {
	const result = compile(cd4015ShiftRegister, { registry });
	if (result.status !== "ok") {
		throw new Error(`fixture should compile: ${JSON.stringify(result.reasons)}`);
	}
	const blockIndex = result.program.blocks.findIndex(
		(block) =>
			block.kind === "mna" &&
			block.stamps.some((stamp) => stamp.kind === "shift-register"),
	);
	const block = result.program.blocks[blockIndex];
	if (block === undefined || block.kind !== "mna") {
		throw new Error("fixture should lower a shift-register MNA block");
	}
	const shifts = block.stamps.filter(
		(stamp): stamp is ShiftStamp => stamp.kind === "shift-register",
	);
	const [shiftA, shiftB] = shifts;
	if (shiftA === undefined || shiftB === undefined) {
		throw new Error("fixture should lower both CD4015 halves");
	}
	return { program: result.program, blockIndex, block, shiftA, shiftB };
}

/**
 * The external (document) Q rows, in stage order. Reading pins rather than the
 * stamp's own node fields is what makes a swapped registry pin table visible.
 */
function pinRows(fixture: Fixture, half: "A" | "B"): readonly number[] {
	const ids =
		half === "A"
			? [NODE.q1A, NODE.q2A, NODE.q3A, NODE.q4A]
			: [NODE.q1B, NODE.q2B, NODE.q3B, NODE.q4B];
	return ids.map((id) => {
		const row = fixture.block.nodeIds.indexOf(id);
		if (row < 0) throw new Error(`fixture node ${id} missing from the block`);
		return row;
	});
}

/** A console-agnostic driver: one sample at a time, supplies retargeted between. */
type Driver = {
	readonly readPins: (half: "A" | "B") => readonly number[];
	readonly nodeVolts: (node: number) => number;
	readonly setSupply: (node: number, volts: number) => void;
	readonly step: (clockVolts: number) => void;
};

function tsDriver(fixture: Fixture, pin: object = TRAPEZOID): Driver {
	const runtime = new ReferenceRuntime(structuredClone(fixture.program));
	runtime.prepare(SAMPLE_RATE, { ...pin, maxNewtonIterations: MAX_NEWTON });
	const supplies = runtime.getSupplies();
	const rowOf = (node: number): number => fixture.block.nodeIds.indexOf(node);
	const addressOf = (node: number) => {
		const row = rowOf(node);
		const found = supplies.find(
			(supply) =>
				supply.address.blockIndex === fixture.blockIndex &&
				supply.positive === row &&
				supply.negative === 0,
		);
		if (found === undefined) throw new Error(`no supply on fixture node ${node}`);
		return found.address;
	};
	const addresses = new Map<number, ReturnType<typeof addressOf>>(
		[NODE.dataA, NODE.resetA, NODE.clockB, NODE.dataB, NODE.resetB, NODE.vdd].map(
			(node) => [node, addressOf(node)],
		),
	);
	const rowsA = pinRows(fixture, "A");
	const rowsB = pinRows(fixture, "B");
	const snapshot = () =>
		runtime.nodeVoltageSnapshot().find((block) => block.blockId === fixture.block.id)
			?.voltages ?? [];
	const bits = (rows: readonly number[]): readonly number[] => {
		const voltages = snapshot();
		const high = voltages[rowOf(NODE.vdd)] ?? 0;
		return rows.map((row) => ((voltages[row] ?? 0) >= high / 2 ? 1 : 0));
	};
	return {
		readPins: (half) => bits(half === "A" ? rowsA : rowsB),
		nodeVolts: (node) => snapshot()[rowOf(node)] ?? 0,
		setSupply: (node, volts) => {
			const address = addresses.get(node);
			if (address === undefined) throw new Error(`no address for node ${node}`);
			runtime.setSupply([address], volts, 0);
		},
		step: (clockVolts) => {
			runtime.process(new Float64Array([clockVolts]));
		},
	};
}

async function wasmDriver(fixture: Fixture, pin: object = TRAPEZOID): Promise<{
	readonly driver: Driver;
	readonly destroy: () => void;
}> {
	const engine = await V2WasmEngine.create(structuredClone(fixture.program));
	engine.prepare({ ...pin, sampleRate: SAMPLE_RATE, maxNewtonIterations: MAX_NEWTON });
	const supplies = engine.getSupplies();
	const rowOf = (node: number): number => fixture.block.nodeIds.indexOf(node);
	const addressOf = (node: number) => {
		const row = rowOf(node);
		const found = supplies.find(
			(supply) =>
				supply.address.blockIndex === fixture.blockIndex &&
				supply.positive === row &&
				supply.negative === 0,
		);
		if (found === undefined) throw new Error(`no supply on fixture node ${node}`);
		return found.address;
	};
	const addresses = new Map<number, ReturnType<typeof addressOf>>(
		[NODE.dataA, NODE.resetA, NODE.clockB, NODE.dataB, NODE.resetB, NODE.vdd].map(
			(node) => [node, addressOf(node)],
		),
	);
	const stateBits = (shift: ShiftStamp): readonly number[] =>
		[0, 1, 2, 3].map((offset) =>
			Math.round(
				engine.getStateValue(fixture.blockIndex, shift.stateIndex + offset),
			),
		);
	return {
		driver: {
			// The C++ console has no public node-voltage snapshot; its Q state slots
			// ARE the stage values, so this reads those. The parity test compares them
			// against the TypeScript console's document pins.
			readPins: (half) => stateBits(half === "A" ? fixture.shiftA : fixture.shiftB),
			nodeVolts: () => {
				throw new Error("the wasm console has no node-voltage snapshot");
			},
			setSupply: (node, volts) => {
				const address = addresses.get(node);
				if (address === undefined) throw new Error(`no address for node ${node}`);
				engine.setSupply([address], volts, 0);
			},
			step: (clockVolts) => {
				const output = new Float32Array(1);
				engine.processBlock(Float32Array.from([clockVolts]), output);
			},
		},
		destroy: () => engine.destroy(),
	};
}

/** Reset both halves with the clock low, then leave them released and empty. */
function resetBoth(driver: Driver): void {
	driver.setSupply(NODE.resetA, 9);
	driver.setSupply(NODE.resetB, 9);
	for (let index = 0; index < 3; index += 1) driver.step(0);
	driver.setSupply(NODE.resetA, 0);
	driver.setSupply(NODE.resetB, 0);
}

/** One clock period: high for two samples, low for two. A shifts once. */
function clockPulse(driver: Driver, highVolts = 9): void {
	driver.step(highVolts);
	driver.step(highVolts);
	driver.step(0);
	driver.step(0);
}

/** The one-hot walk the acceptance asks for: 1000, 0100, 0010, 0001, 0000. */
function assertOneHotWalk(fixture: Fixture, driver: Driver): void {
	resetBoth(driver);
	expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);

	driver.setSupply(NODE.dataA, 9);
	clockPulse(driver);
	expect(driver.readPins("A")).toEqual([1, 0, 0, 0]);

	// DATA low before the next rising edge: exactly one clock period of high data.
	driver.setSupply(NODE.dataA, 0);
	clockPulse(driver);
	expect(driver.readPins("A")).toEqual([0, 1, 0, 0]);

	clockPulse(driver);
	expect(driver.readPins("A")).toEqual([0, 0, 1, 0]);

	clockPulse(driver);
	expect(driver.readPins("A")).toEqual([0, 0, 0, 1]);

	clockPulse(driver);
	expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);
}

/** The same entries with section A's Q1 and Q2 terminal slots exchanged. */
function swapSectionTerminals(
	registry: PartRegistry,
	first: number,
	second: number,
): PartRegistry {
	const entries = registry.entries.map((entry) => {
		if (!entry.partIds.includes("CD4015BE")) return entry;
		if (entry.model.kind !== "sections") return entry;
		const sections = entry.model.sections.map((section, index) => {
			if (index !== 0) return section;
			const terminals = [...section.terminals];
			const held = terminals[first] as number;
			terminals[first] = terminals[second] as number;
			terminals[second] = held;
			return { ...section, terminals };
		});
		return { ...entry, model: { ...entry.model, sections } };
	});
	return { entries };
}

describe("CD4015BE dual 4-stage shift register", () => {
	it("shifts one stage per clock edge, never a ripple of all four", () => {
		const fixture = compileFixture();
		assertOneHotWalk(fixture, tsDriver(fixture));
	});

	it("RESET clears all four stages regardless of the clock, and release resumes", () => {
		const fixture = compileFixture();
		const driver = tsDriver(fixture);
		resetBoth(driver);

		// Walk a 1 into Q3.
		driver.setSupply(NODE.dataA, 9);
		clockPulse(driver);
		driver.setSupply(NODE.dataA, 0);
		clockPulse(driver);
		clockPulse(driver);
		expect(driver.readPins("A")).toEqual([0, 0, 1, 0]);

		// Assert RESET with the clock held high: the datasheet says it overrides
		// the clock and clears every stage.
		driver.setSupply(NODE.resetA, 9);
		for (let index = 0; index < 3; index += 1) driver.step(9);
		expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);

		// Releasing RESET does not shift while the clock stays high.
		driver.setSupply(NODE.resetA, 0);
		driver.step(9);
		driver.step(9);
		expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);

		// A fresh rising edge resumes shifting.
		driver.step(0);
		driver.setSupply(NODE.dataA, 9);
		clockPulse(driver);
		expect(driver.readPins("A")).toEqual([1, 0, 0, 0]);
	});

	it("keeps the two halves independent when only B is clocked", () => {
		const fixture = compileFixture();
		const driver = tsDriver(fixture);
		resetBoth(driver);

		// DATA B high; A's clock stays low throughout.
		driver.setSupply(NODE.dataB, 9);
		const clockBEdge = (): void => {
			driver.setSupply(NODE.clockB, 9);
			driver.step(0);
			driver.step(0);
			driver.setSupply(NODE.clockB, 0);
			driver.step(0);
			driver.step(0);
		};
		clockBEdge();
		expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);
		expect(driver.readPins("B")).toEqual([1, 0, 0, 0]);
		clockBEdge();
		expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);
		expect(driver.readPins("B")).toEqual([1, 1, 0, 0]);

		// And clocking A does not move B.
		driver.setSupply(NODE.dataA, 9);
		clockPulse(driver);
		expect(driver.readPins("A")).toEqual([1, 0, 0, 0]);
		expect(driver.readPins("B")).toEqual([1, 1, 0, 0]);
	});

	it("sets each driven high to the solved VDD and switches at half the span", () => {
		for (const supply of [5, 9]) {
			const fixture = compileFixture();
			const driver = tsDriver(fixture);
			driver.setSupply(NODE.vdd, supply);
			driver.setSupply(NODE.dataA, supply);
			driver.setSupply(NODE.resetA, supply);
			for (let index = 0; index < 3; index += 1) driver.step(0);
			driver.setSupply(NODE.resetA, 0);
			for (let index = 0; index < 2; index += 1) driver.step(0);

			// Below half the span: no shift.
			for (let index = 0; index < 3; index += 1) {
				driver.step(supply / 2 - 0.001);
			}
			expect(driver.readPins("A")).toEqual([0, 0, 0, 0]);

			// Above it: stage 1 takes the high data level, and the driven high is
			// the supply the VDD pin solves to, not a constant.
			for (let index = 0; index < 3; index += 1) {
				driver.step(supply / 2 + 0.001);
			}
			expect(driver.readPins("A")).toEqual([1, 0, 0, 0]);
			expect(driver.nodeVolts(NODE.q1A)).toBeCloseTo(supply, 6);
		}
	});

	it("the registry's Q1/Q2 pin order is load-bearing: a swap fails the walk", () => {
		const swapped = swapSectionTerminals(pedalPartCatalog, 3, 4);
		const fixture = compileFixture(swapped);
		// The swapped table still compiles and still produces a stamp, so the
		// control fails on the observed Q sequence, not on a missing device.
		const driver = tsDriver(fixture);
		driver.setSupply(NODE.resetA, 9);
		for (let index = 0; index < 3; index += 1) driver.step(0);
		driver.setSupply(NODE.resetA, 0);
		for (let index = 0; index < 2; index += 1) driver.step(0);
		driver.setSupply(NODE.dataA, 9);
		clockPulse(driver);
		// Stage 1 now drives the datasheet's Q2 pin and stage 2 drives Q1.
		expect(driver.readPins("A")).toEqual([0, 1, 0, 0]);
		expect(() => assertOneHotWalk(fixture, tsDriver(fixture))).toThrow();
	});

	it.skipIf(!wasmBinaryPresent)(
		`both consoles give the same Q sequence sample for sample${wasmBinaryPresent ? "" : ` (${WASM_SKIP_REASON})`}`,
		async () => {
			const fixture = compileFixture();
			// Both consoles at the engine's default integrator, not the trapezoid the single-console rows pin.
			const ts = tsDriver(fixture, {});
			const wasm = await wasmDriver(fixture, {});
			const both = (action: (driver: Driver) => void): void => {
				action(ts);
				action(wasm.driver);
			};
			const checkSample = (): void => {
				expect(wasm.driver.readPins("A")).toEqual([...ts.readPins("A")]);
				expect(wasm.driver.readPins("B")).toEqual([...ts.readPins("B")]);
			};
			const sample = (clock: number): void => {
				both((driver) => driver.step(clock));
				checkSample();
			};
			try {
				both((driver) => {
					driver.setSupply(NODE.resetA, 9);
					driver.setSupply(NODE.resetB, 9);
				});
				for (let index = 0; index < 3; index += 1) sample(0);
				both((driver) => {
					driver.setSupply(NODE.resetA, 0);
					driver.setSupply(NODE.resetB, 0);
				});
				both((driver) => driver.setSupply(NODE.dataA, 9));
				for (const clock of [9, 9, 0, 0]) sample(clock);
				both((driver) => driver.setSupply(NODE.dataA, 0));
				for (const clock of [9, 9, 0, 0, 9, 9, 0, 0, 9, 9, 0, 0]) {
					sample(clock);
				}
				// A reset asserted between samples must land identically too.
				both((driver) => {
					driver.setSupply(NODE.resetA, 9);
					driver.setSupply(NODE.dataB, 9);
					driver.setSupply(NODE.clockB, 9);
				});
				for (const clock of [9, 0, 0, 9, 0]) sample(clock);
			} finally {
				wasm.destroy();
			}
		},
	);
});
