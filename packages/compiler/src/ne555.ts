// The xx555 timer's pins, its CONT pin's wiring, and its astable discharge phase, read from
// the packet's own connectivity.
//
// The chip's behaviour is a fixed latch and two comparators (`timer-555` in `types.ts`); the
// timing resistors and capacitor are components the *circuit* carries and the MNA solves, so
// nothing here reads a value into the chip. What this module reads is the two facts the
// registry cannot hold: which terminal is which pin, and whether something drives the CONT
// pin. Nothing reads a description, a name or a property label: pins are found by whole role
// token or package pin number, and values come from connected components' own SI parameters.
//
// A pin that cannot be resolved is named. It is never defaulted: the caller (`device-laws.ts`)
// compiles the chip `open` with that reason, so a mis-pinned 555 is visible as
// `ic-not-executed` instead of becoming a plausible oscillator wired to the wrong nodes.

import type {
	CompileWarning,
	Device,
	LawedNetlist,
	Netlist,
	NodeId,
} from "./types";

/** Every pin the stamp reads or drives, by the datasheet's own function names. */
export type Ne555Nodes = {
	readonly trig: NodeId;
	readonly thres: NodeId;
	readonly control: NodeId;
	readonly reset: NodeId;
	readonly out: NodeId;
	readonly disch: NodeId;
	readonly vcc: NodeId;
	readonly gnd: NodeId;
};

export type Ne555PinResolution =
	| {
			readonly outcome: "resolved";
			readonly nodes: Ne555Nodes;
			/**
			 * True when a source holds the CONT node, so its solved voltage is the threshold
			 * reference. False when nothing or only capacitors touch it, so the divider's tap
			 * (a fraction of the solved supply) is.
			 */
			readonly controlDriven: boolean;
	  }
	| { readonly outcome: "unresolved"; readonly reason: string };

/**
 * Terminal role aliases per package pin, index 0 = pin 1.
 *
 * Sources name a chip's terminals `pinN_<function>`; `terminalRoleToken` strips the leading
 * `pinN` and folds separators, so the role arriving here is the function alone. The aliases
 * are whole tokens, not substrings.
 *
 * Pin table: TI NA555/NE555/SA555/SE555 SLFS022K (Rev K, March 2026), Table 4-1 "Pin
 * Functions", p.3, for the D, P, PS, PW and JG packages: 1 GND, 2 TRIG, 3 OUT, 4 RESET,
 * 5 CONT, 6 THRES, 7 DISCH, 8 VCC. `ctrl` and `control` are the older "CONTROL VOLTAGE"
 * spelling of pin 5.
 */
const PIN_ALIASES: readonly (readonly string[])[] = [
	["gnd", "ground"],
	["trig", "trigger"],
	["out", "output"],
	["reset"],
	["cont", "ctrl", "control", "controlvoltage"],
	["thres", "threshold"],
	["disch", "discharge"],
	["vcc"],
];

const PIN_FUNCTIONS: readonly string[] = [
	"GND",
	"TRIG",
	"OUT",
	"RESET",
	"CONT",
	"THRES",
	"DISCH",
	"VCC",
];

const PIN_COUNT = 8;

/** Whole-token comparison: case and separators do not matter, nothing else is removed. */
function canonicalRole(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]/gu, "");
}

/**
 * Each package pin's terminal index, `-1` where unresolved.
 *
 * Resolution precedence, each rung reading a typed fact rather than prose:
 *   1. whole terminal role tokens against the datasheet's function names;
 *   2. whole package pin numbers when the source names terminals `1`..`8`;
 *   3. canonical 8-pin position only when neither rung resolved anything, which is a bare
 *      declaration in physical pin order.
 *
 * A partial role match with a gap is a refusal naming the pin, never a positional guess.
 */
function pinTerminalIndices(device: Device): readonly number[] {
	const pinOf = new Array<number>(PIN_COUNT).fill(-1);
	let matchedAny = false;

	device.identity.terminalRoles.forEach((role, terminal) => {
		if (role === null) return;
		const token = canonicalRole(role);
		if (token.length === 0) return;
		const pins = PIN_ALIASES.flatMap((aliases, pin) =>
			aliases.includes(token) ? [pin] : [],
		);
		if (pins.length !== 1) return;
		const pin = pins[0] as number;
		if (pinOf[pin] !== -1) return;
		pinOf[pin] = terminal;
		matchedAny = true;
	});

	device.identity.terminalPinNumbers.forEach((number, terminal) => {
		if (number === null) return;
		const pin = Number(number);
		if (!Number.isInteger(pin) || pin < 1 || pin > PIN_COUNT) return;
		if (pinOf[pin - 1] !== -1) return;
		pinOf[pin - 1] = terminal;
		matchedAny = true;
	});

	if (!matchedAny && device.nodes.length === PIN_COUNT) {
		for (let pin = 0; pin < PIN_COUNT; pin += 1) {
			pinOf[pin] = pin;
		}
	}
	return pinOf;
}

/** The other devices touching a node, never the chip itself. */
function othersOn(
	netlist: Netlist,
	chip: Device,
	node: NodeId,
): readonly Device[] {
	return netlist.devices.filter(
		(device) => device.id !== chip.id && device.nodes.includes(node),
	);
}

/**
 * Whether the CONT node is a reference a source holds, the divider's own tap, or neither.
 *
 * SLFS022K Table 4-1 states the comparator levels against CONT ("THRES > CONT", "TRIG <
 * 1/2 CONT"), so the solved CONT voltage is the reference whenever something holds it. What
 * the datasheet does not state is the divider's resistance (Figure 6-1 draws three unlabelled
 * resistors), so a CONT node loaded by anything that is not a source cannot be solved: the
 * divider's loading of that network is unknown. That is a named refusal, never an assumed
 * value. A capacitor alone has no DC effect on a divider tap and is accepted as the tap.
 */
function controlWiring(
	netlist: Netlist,
	chip: Device,
	node: NodeId,
	otherPinNodes: readonly NodeId[],
):
	| { readonly kind: "driven" | "divider-tap" }
	| { readonly kind: "unresolved"; readonly reason: string } {
	if (otherPinNodes.includes(node)) {
		return {
			kind: "unresolved",
			reason:
				"its CONT pin shares a node with another pin of the same chip, so the divider's tap is not what the comparators read",
		};
	}
	// Ground is the zero reference: a CONT pin tied to it is held at 0 V.
	if (node === 0) {
		return { kind: "driven" };
	}
	const others = othersOn(netlist, chip, node);
	if (others.some((device) => device.kind === "voltage-source" || device.kind === "rail")) {
		return { kind: "driven" };
	}
	const loading = others.filter((device) => device.kind !== "capacitor");
	if (loading.length === 0) {
		return { kind: "divider-tap" };
	}
	return {
		kind: "unresolved",
		reason:
			`its CONT pin is connected to ${loading.map((device) => device.kind).join(", ")}, ` +
			"which loads the internal divider, and the datasheet (SLFS022K Figure 6-1) states no " +
			"divider resistance, so the threshold shift cannot be computed; leave CONT open, " +
			"decouple it with a capacitor, or hold it with a voltage source",
	};
}

/** Pin nodes and the CONT wiring of a resolved device, or a named missing pin. */
export function resolveNe555Pins(
	device: Device,
	netlist: Netlist | undefined,
): Ne555PinResolution {
	if (netlist === undefined) {
		return {
			outcome: "unresolved",
			reason: "the compiler has no netlist to read its CONT pin's wiring from",
		};
	}
	const pinOf = pinTerminalIndices(device);
	for (let pin = 1; pin <= PIN_COUNT; pin += 1) {
		const terminal = pinOf[pin - 1] as number;
		if (terminal < 0 || device.nodes[terminal] === undefined) {
			return {
				outcome: "unresolved",
				reason: `its pin${pin} (${PIN_FUNCTIONS[pin - 1]}) terminal could not be identified`,
			};
		}
	}
	if (new Set(pinOf).size !== PIN_COUNT) {
		return {
			outcome: "unresolved",
			reason:
				"two of its pins resolve to the same terminal, so the pin map is not a one-to-one reading of its package",
		};
	}
	const node = (pin: number): NodeId =>
		device.nodes[pinOf[pin - 1] as number] as NodeId;
	const nodes: Ne555Nodes = {
		gnd: node(1),
		trig: node(2),
		out: node(3),
		reset: node(4),
		control: node(5),
		thres: node(6),
		disch: node(7),
		vcc: node(8),
	};
	if (nodes.vcc === nodes.gnd) {
		return {
			outcome: "unresolved",
			reason: "its VCC and GND pins are the same node, so it has no supply",
		};
	}
	const control = controlWiring(netlist, device, nodes.control, [
		nodes.gnd,
		nodes.trig,
		nodes.out,
		nodes.reset,
		nodes.thres,
		nodes.disch,
		nodes.vcc,
	]);
	if (control.kind === "unresolved") {
		return { outcome: "unresolved", reason: control.reason };
	}
	return {
		outcome: "resolved",
		nodes,
		controlDriven: control.kind === "driven",
	};
}

function componentsBetween(
	netlist: Netlist,
	kind: Device["kind"],
	a: NodeId,
	b: NodeId,
): readonly Device[] {
	return netlist.devices.filter(
		(device) =>
			device.kind === kind &&
			device.nodes.length === 2 &&
			((device.nodes[0] === a && device.nodes[1] === b) ||
				(device.nodes[0] === b && device.nodes[1] === a)),
	);
}

/**
 * The astable discharge phase of a 555 wired as the datasheet's Figure 6-5: TRIG and THRES on
 * one node, one capacitor from that node to GND, one resistor RB between DISCH and that node.
 * SLFS022K section 6.3.2 equation 2: tL = 0.693 x RB x C. Null when the network is not that
 * shape (no single RB, no single C, TRIG apart from THRES): a monostable, a Schmitt trigger or
 * a pot in RB has no stated dwell here, and nothing is guessed for it.
 */
export function astableDischargeSeconds(
	netlist: Netlist,
	nodes: Ne555Nodes,
): number | null {
	if (nodes.trig !== nodes.thres || nodes.disch === nodes.trig) {
		return null;
	}
	const capacitors = componentsBetween(
		netlist,
		"capacitor",
		nodes.trig,
		nodes.gnd,
	);
	const resistors = componentsBetween(
		netlist,
		"resistor",
		nodes.disch,
		nodes.trig,
	);
	if (capacitors.length !== 1 || resistors.length !== 1) {
		return null;
	}
	const farads = (capacitors[0] as Device).parameters.farads;
	const ohms = (resistors[0] as Device).parameters.ohms;
	if (
		typeof farads !== "number" ||
		typeof ohms !== "number" ||
		!(farads > 0) ||
		!(ohms > 0)
	) {
		return null;
	}
	return Math.LN2 * ohms * farads;
}

/**
 * One warning per 555 whose astable discharge phase is shorter than the datasheet's own
 * timing floor. See `TimerDwellBelowFloorWarning`.
 */
export function findTimerDwellBelowFloor(
	lawed: LawedNetlist,
): readonly CompileWarning[] {
	const warnings: CompileWarning[] = [];
	const deviceById = new Map(
		lawed.netlist.devices.map((device) => [device.id, device] as const),
	);
	for (const resolution of lawed.resolutions) {
		if (
			resolution.outcome !== "law" ||
			resolution.law.kind !== "timer-555"
		) {
			continue;
		}
		const device = deviceById.get(resolution.device);
		if (device === undefined) continue;
		const pins = resolveNe555Pins(device, lawed.netlist);
		if (pins.outcome !== "resolved") continue;
		const dwell = astableDischargeSeconds(lawed.netlist, pins.nodes);
		const floor = resolution.law.timingFloorSeconds;
		if (dwell === null || !(dwell < floor)) continue;
		warnings.push({
			code: "timer-dwell-below-datasheet-floor",
			device: device.id,
			dwellSeconds: dwell,
			floorSeconds: floor,
			detail:
				`${device.id}'s discharge phase is ${(dwell * 1e6).toFixed(2)} us ` +
				`(tL = 0.693 x RB x C, SLFS022K equation 2), below the ${(floor * 1e6).toFixed(0)} us ` +
				"the datasheet states the part for (sections 6.1 and 6.3.1). The model commits its " +
				"latch once per solver step, so a phase shorter than a step is held for the whole " +
				"step and the oscillator's rate is not resolved; the real part's comparator storage " +
				"time is not in the ideal equation either.",
		});
	}
	return warnings;
}
