import { describe, expect, test } from "bun:test";
import {
	getPinNode,
	pinKey,
	resolveConnectivity,
} from "../../packages/core/src/model/connectivity";
import {
	EMPTY_DOCUMENT,
	type CircuitDocument,
	type Component,
	type ComponentKind,
	type Point,
	type Wire,
} from "../../packages/core/src/model/types";

function makeComponent(
	id: string,
	kind: ComponentKind,
	terminals: ReadonlyArray<[name: string, x: number, y: number]>,
): Component {
	return {
		id,
		kind,
		name: id,
		origin: { x: 0, y: 0 },
		rotation: 0,
		flipped: false,
		terminals: terminals.map(([name, x, y]) => ({ name, position: { x, y } })),
		properties: {},
		sourceTypeName: null,
	};
}

function makeWire(id: string, a: Point, b: Point): Wire {
	return { id, endpoints: [a, b] };
}

function withParts(
	components: readonly Component[],
	wires: readonly Wire[] = [],
): CircuitDocument {
	return { ...EMPTY_DOCUMENT, components, wires };
}

describe("resolveConnectivity", () => {
	test("empty document has no nodes and no ground", () => {
		const result = resolveConnectivity(EMPTY_DOCUMENT);
		expect(result.nodeCount).toBe(0);
		expect(result.groundNodeId).toBeNull();
		expect(result.pinToNode.size).toBe(0);
	});

	test("single 2-terminal R with no wires yields 2 distinct nodes", () => {
		const doc = withParts([
			makeComponent("R1", "resistor", [
				["a", 0, 10],
				["b", 0, -10],
			]),
		]);
		const result = resolveConnectivity(doc);
		expect(result.nodeCount).toBe(2);
		const a = getPinNode(result, { componentId: "R1", terminalName: "a" });
		const b = getPinNode(result, { componentId: "R1", terminalName: "b" });
		expect(a).not.toBeUndefined();
		expect(b).not.toBeUndefined();
		expect(a).not.toBe(b);
	});

	test("two resistors joined by a single wire share one node", () => {
		const doc = withParts(
			[
				makeComponent("R1", "resistor", [
					["a", 0, 10],
					["b", 0, 0],
				]),
				makeComponent("R2", "resistor", [
					["a", 20, 0],
					["b", 20, -10],
				]),
			],
			[makeWire("w1", { x: 0, y: 0 }, { x: 20, y: 0 })],
		);
		const result = resolveConnectivity(doc);
		expect(result.nodeCount).toBe(3);
		const r1b = getPinNode(result, { componentId: "R1", terminalName: "b" });
		const r2a = getPinNode(result, { componentId: "R2", terminalName: "a" });
		expect(r1b).toBe(r2a);
	});

	test("explicit ground component anchors node 0", () => {
		const doc = withParts([
			makeComponent("R1", "resistor", [
				["a", 0, 20],
				["b", 0, 0],
			]),
			makeComponent("C1", "capacitor", [
				["a", 0, 0],
				["b", 0, -20],
			]),
			makeComponent("GND", "ground", [["t", 0, -20]]),
		]);
		const result = resolveConnectivity(doc);
		expect(result.groundNodeId).toBe(0);
		expect(getPinNode(result, { componentId: "C1", terminalName: "b" })).toBe(
			0,
		);
		expect(getPinNode(result, { componentId: "GND", terminalName: "t" })).toBe(
			0,
		);
		expect(result.nodeCount).toBe(3);
	});

	test("multiple ground components unify to a single node 0", () => {
		const doc = withParts([
			makeComponent("R1", "resistor", [
				["a", 0, 0],
				["b", 0, 10],
			]),
			makeComponent("GND1", "ground", [["t", 0, 0]]),
			makeComponent("R2", "resistor", [
				["a", 10, 0],
				["b", 10, 10],
			]),
			makeComponent("GND2", "ground", [["t", 10, 0]]),
		]);
		const result = resolveConnectivity(doc);
		expect(getPinNode(result, { componentId: "R1", terminalName: "a" })).toBe(
			0,
		);
		expect(getPinNode(result, { componentId: "R2", terminalName: "a" })).toBe(
			0,
		);
		expect(getPinNode(result, { componentId: "GND1", terminalName: "t" })).toBe(
			0,
		);
		expect(getPinNode(result, { componentId: "GND2", terminalName: "t" })).toBe(
			0,
		);
		expect(result.nodeCount).toBe(3);
	});

	test("wire chain merges three components into one node", () => {
		const doc = withParts(
			[
				makeComponent("R1", "resistor", [
					["a", 0, 0],
					["b", 0, 10],
				]),
				makeComponent("R2", "resistor", [
					["a", 10, 0],
					["b", 10, 10],
				]),
				makeComponent("R3", "resistor", [
					["a", 20, 0],
					["b", 20, 10],
				]),
			],
			[
				makeWire("w1", { x: 0, y: 0 }, { x: 10, y: 0 }),
				makeWire("w2", { x: 10, y: 0 }, { x: 20, y: 0 }),
			],
		);
		const result = resolveConnectivity(doc);
		const shared = getPinNode(result, { componentId: "R1", terminalName: "a" });
		expect(shared).toBeDefined();
		expect(getPinNode(result, { componentId: "R2", terminalName: "a" })).toBe(
			shared!,
		);
		expect(getPinNode(result, { componentId: "R3", terminalName: "a" })).toBe(
			shared!,
		);
		expect(result.nodeCount).toBe(4);
	});

	test("coincident terminals without a wire still share a node", () => {
		const doc = withParts([
			makeComponent("R1", "resistor", [
				["a", 5, 5],
				["b", 5, 15],
			]),
			makeComponent("R2", "resistor", [
				["a", 5, 5],
				["b", 5, -5],
			]),
		]);
		const result = resolveConnectivity(doc);
		const r1a = getPinNode(result, { componentId: "R1", terminalName: "a" });
		const r2a = getPinNode(result, { componentId: "R2", terminalName: "a" });
		expect(r1a).toBe(r2a);
		expect(result.nodeCount).toBe(3);
	});

	test("multi-terminal opamp with partial wiring assigns distinct nodes per pin", () => {
		const doc = withParts(
			[
				makeComponent("U1", "opamp", [
					["vin+", 0, 10],
					["vin-", 0, -10],
					["vout", 30, 0],
					["vcc", 15, 20],
					["vee", 15, -20],
				]),
				makeComponent("R1", "resistor", [
					["a", 0, 10],
					["b", -20, 10],
				]),
			],
			[],
		);
		const result = resolveConnectivity(doc);
		const r1a = getPinNode(result, { componentId: "R1", terminalName: "a" });
		const vinPlus = getPinNode(result, {
			componentId: "U1",
			terminalName: "vin+",
		});
		expect(r1a).toBe(vinPlus);
		expect(result.nodeCount).toBe(6);
	});

	test("pinKey is stable for serialization", () => {
		expect(pinKey({ componentId: "R1", terminalName: "a" })).toBe("R1:a");
	});

	test("T-junction: a wire endpoint that lies on another wire mid-segment unifies their nodes", () => {
		const doc = withParts(
			[
				makeComponent("R1", "resistor", [
					["a", -130, 0],
					["b", -170, 0],
				]),
				makeComponent("R2", "resistor", [
					["a", -100, 30],
					["b", -100, 70],
				]),
				makeComponent("O1", "jack", [
					["a", 0, 30],
					["b", 0, 70],
				]),
			],
			[
				makeWire("main", { x: -130, y: 0 }, { x: 0, y: 0 }),
				makeWire("branch", { x: -100, y: 0 }, { x: -100, y: 30 }),
				makeWire("o1-up", { x: 0, y: 0 }, { x: 0, y: 30 }),
			],
		);
		const result = resolveConnectivity(doc);
		const r1a = getPinNode(result, { componentId: "R1", terminalName: "a" });
		const r2a = getPinNode(result, { componentId: "R2", terminalName: "a" });
		const o1a = getPinNode(result, { componentId: "O1", terminalName: "a" });
		expect(r1a).toBe(r2a);
		expect(r1a).toBe(o1a);
	});
});

describe("resolveConnectivity net labels", () => {
	const label = (
		id: string,
		wireName: string | null,
		x: number,
		kind: ComponentKind = "named-wire",
	): Component => ({
		...makeComponent(id, kind, [["t", x, 0]]),
		origin: { x, y: 0 },
		properties: wireName === null ? {} : { WireName: wireName },
	});
	const parts = [
		makeComponent("R1", "resistor", [
			["a", 0, 0],
			["b", 0, 50],
		]),
		makeComponent("R2", "resistor", [
			["a", 100, 0],
			["b", 100, 50],
		]),
	];
	const node = (
		doc: CircuitDocument,
		componentId: string,
		terminalName: string,
	) => getPinNode(resolveConnectivity(doc), { componentId, terminalName });

	test("labels with the same WireName are one net", () => {
		const doc = withParts([
			...parts,
			label("N1", "bus", 0),
			label("N2", "bus", 100),
		]);
		expect(node(doc, "R1", "a")).toBe(node(doc, "R2", "a"));
		expect(node(doc, "R1", "b")).not.toBe(node(doc, "R2", "b"));
	});

	test("labels with different, empty or missing WireNames stay apart", () => {
		for (const [first, second] of [
			["bus", "Bus"],
			["", ""],
			[null, null],
		] as const) {
			const doc = withParts([
				...parts,
				label("N1", first, 0),
				label("N2", second, 100),
			]);
			expect(node(doc, "R1", "a")).not.toBe(node(doc, "R2", "a"));
		}
	});

	test("only net labels join by WireName", () => {
		const doc = withParts([
			...parts,
			label("P1", "bus", 0, "port"),
			label("P2", "bus", 100, "port"),
		]);
		expect(node(doc, "R1", "a")).not.toBe(node(doc, "R2", "a"));
	});
});

describe("resolveConnectivity lead taps", () => {
	// A wire end at (0, 40) lies between U1's pin at (0, 0) and its origin at (0, 100).
	const part = (devices: Component["devices"]): Component => ({
		...makeComponent("U1", "ic", [["a", 0, 0]]),
		origin: { x: 0, y: 100 },
		...(devices === undefined ? {} : { devices }),
	});
	const probe = makeComponent("R1", "resistor", [["a", 50, 40]]);
	const wire = makeWire("W1", { x: 0, y: 40 }, { x: 50, y: 40 });
	const joined = (component: Component): boolean => {
		const result = resolveConnectivity(withParts([component, probe], [wire]));
		return (
			getPinNode(result, { componentId: "U1", terminalName: "a" }) ===
			getPinNode(result, { componentId: "R1", terminalName: "a" })
		);
	};

	test("a wire end on a part's lead is on its pin", () => {
		expect(joined(part(undefined))).toBe(true);
	});

	test("a package that declares its devices has no such lead", () => {
		expect(
			joined(part([{ id: "G1", kind: "inverter", terminals: ["a"] }])),
		).toBe(false);
	});
});

describe("resolveConnectivity DIP IC lead axes", () => {
	// PT2399-style DIP-16: pins 1..8 along the bottom edge left to right,
	// pins 16..9 along the top edge left to right (pin 16 above pin 1),
	// origin at the box centre. Pins are 40 units apart and the box is 60
	// high, so every pin except the two nearest the middle has |dx| > |dy|
	// and its axis runs along the whole edge toward the centre.
	const OX = 0;
	const OY = 0;
	const pinPosition = (pin: number): Point => {
		if (pin >= 1 && pin <= 8) {
			return { x: OX + (pin - 1 - 3.5) * 40, y: OY + 30 };
		}
		return { x: OX + (16 - pin - 3.5) * 40, y: OY - 30 };
	};
	const pinName = (pin: number): string =>
		pin === 1 ? "pin1_vcc" : pin === 16 ? "pin16_lpf1in" : `pin${pin}`;
	const dip16 = (bridgeTopNeighbours: boolean): CircuitDocument => {
		const terminals = [];
		for (let pin = 1; pin <= 16; pin += 1) {
			terminals.push({
				name: pinName(pin),
				position: pinPosition(pin),
				role: "pin",
			});
		}
		const component: Component = {
			id: "U1",
			kind: "ic",
			name: "PT2399",
			origin: { x: OX, y: OY },
			rotation: 0,
			flipped: false,
			terminals,
			properties: {},
			sourceTypeName: "Circuit.IC",
		};
		const wires: Wire[] = [];
		for (let pin = 1; pin <= 16; pin += 1) {
			const p = pinPosition(pin);
			const outward =
				p.y > OY ? { x: p.x, y: p.y + 40 } : { x: p.x, y: p.y - 40 };
			wires.push(makeWire(`w-pin${pin}`, { ...p }, outward));
		}
		if (bridgeTopNeighbours) {
			// A capacitor-style tie between the outward ends of two
			// neighbouring top pins: it joins exactly those two pins.
			const a = pinPosition(16);
			const b = pinPosition(15);
			wires.push(
				makeWire("w-bridge", { x: a.x, y: a.y - 40 }, { x: b.x, y: b.y - 40 }),
			);
		}
		return withParts([component], wires);
	};
	const pinNodes = (doc: CircuitDocument): Array<number | undefined> => {
		const result = resolveConnectivity(doc);
		const nodes = [];
		for (let pin = 1; pin <= 16; pin += 1) {
			nodes.push(
				getPinNode(result, { componentId: "U1", terminalName: pinName(pin) }),
			);
		}
		return nodes;
	};

	test("each pin with its own outward wire stays on its own net", () => {
		expect(new Set(pinNodes(dip16(false))).size).toBe(16);
	});

	test("a bridge between neighbouring outward ends joins only those two pins", () => {
		const nodes = pinNodes(dip16(true));
		expect(new Set(nodes).size).toBe(15);
		const pin16 = nodes[15];
		const pin15 = nodes[14];
		expect(pin16).toBeDefined();
		expect(pin16).toBe(pin15);
	});

	test("a near-square ic with pins down the left and right edges keeps its lead taps", () => {
		// Each axis runs horizontally along its own row and holds no other
		// pin, so a wire end tapped onto the lead still joins that pin.
		const leftRight: Component = {
			...makeComponent("U2", "ic", [
				["l1", -20, -10],
				["l2", -20, 10],
				["r1", 20, -10],
				["r2", 20, 10],
			]),
			origin: { x: 0, y: 0 },
		};
		const probe = makeComponent("R9", "resistor", [["a", 0, -10]]);
		const tap = makeWire("W9", { x: 0, y: -10 }, { x: 40, y: -10 });
		const result = resolveConnectivity(withParts([leftRight, probe], [tap]));
		expect(getPinNode(result, { componentId: "U2", terminalName: "r1" })).toBe(
			getPinNode(result, { componentId: "R9", terminalName: "a" }),
		);
		expect(
			getPinNode(result, { componentId: "U2", terminalName: "l1" }),
		).not.toBe(getPinNode(result, { componentId: "U2", terminalName: "r1" }));
	});
});
