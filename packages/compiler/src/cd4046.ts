// The CD4046B's timing network, read from the packet's own connectivity.
//
// The chip's VCO frequency is set by three external components the *circuit* carries:
// C1 between the two C1 pins, R1 to VSS, and optionally R2 to VSS. They are not part
// facts, so the registry entry carries `null` for them and this module fills them in
// from the netlist at stage 3. Nothing here reads a description, a name or a property
// label: the pins are found by whole role token or package pin number, and the values
// come from the connected resistor's and capacitor's own SI parameters.
//
// A component that cannot be resolved is named. It is never defaulted: the caller
// (`device-laws.ts`) compiles the chip `open` with that reason, so a missing timing
// part is visible as `ic-not-executed` rather than silently turning into a plausible
// but invented oscillator.

import type { Device, Netlist, NodeId } from "./types";

/** The three external parts, in SI units. `r2Ohms` null means pin 12 is open. */
export type Cd4046Timing = {
	readonly r1Ohms: number;
	readonly r2Ohms: number | null;
	readonly c1Farads: number;
};

export type Cd4046TimingResolution =
	| { readonly outcome: "resolved"; readonly timing: Cd4046Timing }
	/** A named reason the chip cannot be modelled from this packet. */
	| { readonly outcome: "unresolved"; readonly reason: string };

/** Every pin the stamp reads or drives, by the datasheet's own function names. */
export type Cd4046Nodes = {
	readonly signalIn: NodeId;
	readonly comparatorIn: NodeId;
	readonly phasePulses: NodeId;
	readonly pc1Out: NodeId;
	readonly pc2Out: NodeId;
	readonly vcoOut: NodeId;
	readonly vcoIn: NodeId;
	readonly demodOut: NodeId;
	readonly inhibit: NodeId;
	readonly zener: NodeId;
	readonly vdd: NodeId;
	readonly vss: NodeId;
};

/** Which node each pin of a resolved device lands on, or a named missing pin. */
export type Cd4046NodeResolution =
	| { readonly outcome: "resolved"; readonly nodes: Cd4046Nodes }
	| { readonly outcome: "unresolved"; readonly reason: string };

/**
 * Terminal role aliases per package pin, index 0 = pin 1.
 *
 * Sources name a chip's terminals `pinN_<function>`; `terminalRoleToken` strips the
 * leading `pinN` and folds separators, so the role arriving here is the function alone.
 * The aliases are whole tokens, not substrings -- `vco` does not match `vcoin`.
 *
 * Pin table: TI CD4046B SCHS043B (revised July 2003), "TERMINAL ASSIGNMENT", p.3-124:
 * 1 PHASE PULSES, 2 PHASE COMP I OUT, 3 COMPARATOR IN, 4 VCO OUT, 5 INHIBIT,
 * 6 C1(1), 7 C1(2), 8 VSS, 9 VCO IN, 10 DEMODULATOR OUT, 11 R1 TO VSS,
 * 12 R2 TO VSS, 13 PHASE COMP II OUT, 14 SIGNAL IN, 15 ZENER, 16 VDD.
 */
const PIN_ALIASES: readonly (readonly string[])[] = [
	["phasepulses", "phasepulse", "pcpulses", "phasepulsesout"],
	[
		"phasecompiout",
		"phasecomparatoriout",
		"compiout",
		"pc1out",
		"pciout",
	],
	["comparatorin", "comparatorinput", "compin", "pcbin"],
	["vcoout", "vcooutput"],
	["inhibit", "inhibitinput", "inh"],
	["c11", "c1a", "c1one", "c1pin1", "c1p1"],
	["c12", "c1b", "c1two", "c1pin2", "c1p2"],
	["vss", "gnd", "ground"],
	["vcoin", "vcoinput"],
	["demodout", "demodulatorout", "demodulatedoutput", "demod"],
	["r1tovss", "r1", "r1vss"],
	["r2tovss", "r2", "r2vss"],
	["phasecompiiout", "phasecomparatoriiout", "pciiout", "pc2out", "phi2out"],
	["signalin", "signalinput", "sig"],
	["zener", "zenerdiode", "zenerout"],
	["vdd", "vcc", "supply"],
];

const PIN_FUNCTIONS: readonly string[] = [
	"phase pulses",
	"phase comparator I output",
	"comparator input",
	"VCO output",
	"inhibit",
	"C1(1)",
	"C1(2)",
	"VSS",
	"VCO input",
	"demodulator output",
	"R1 to VSS",
	"R2 to VSS",
	"phase comparator II output",
	"signal input",
	"zener",
	"VDD",
];

/** Whole-token comparison: case and separators do not matter, nothing else is removed. */
function canonicalRole(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]/gu, "");
}

/**
 * Each package pin's terminal index, `-1` where unresolved.
 *
 * Resolution precedence, each rung reading a typed fact rather than prose:
 *   1. whole terminal role tokens against the datasheet's function names;
 *   2. whole package pin numbers when the source names terminals `1`..`16`;
 *   3. canonical 16-pin position only when neither rung resolved anything, which is a
 *      bare declaration in physical pin order.
 *
 * A partial role match with a gap is a refusal naming the pin, never a positional guess:
 * mixing a role for pin 14 with a position for pin 8 would wire the supply to whichever
 * terminal happened to sit eighth.
 */
function pinTerminalIndices(device: Device): readonly number[] {
	const roles = device.identity.terminalRoles;
	const pinOf = new Array<number>(16).fill(-1);
	let matchedAny = false;

	roles.forEach((role, terminal) => {
		if (role === null) return;
		const token = canonicalRole(role);
		if (token.length === 0) return;
		const pins = PIN_ALIASES.flatMap((aliases, pin) =>
			aliases.includes(token) ? [pin] : [],
		);
		if (pins.length === 0) return;
		if (pins.length > 1) {
			return;
		}
		const pin = pins[0] as number;
		if (pinOf[pin] !== -1) {
			return;
		}
		pinOf[pin] = terminal;
		matchedAny = true;
	});

	// Bare package pin numbers, whole digit strings only (see `terminalPinNumbers`).
	device.identity.terminalPinNumbers.forEach((number, terminal) => {
		if (number === null) return;
		const pin = Number(number);
		if (!Number.isInteger(pin) || pin < 1 || pin > 16) return;
		if (pinOf[pin - 1] !== -1) return;
		pinOf[pin - 1] = terminal;
		matchedAny = true;
	});

	if (!matchedAny && device.nodes.length === 16) {
		for (let pin = 0; pin < 16; pin += 1) {
			pinOf[pin] = pin;
		}
	}
	return pinOf;
}

/** A pin's node, or null where its terminal was not identified. */
function pinNode(
	device: Device,
	pinOf: readonly number[],
	pin: number,
): NodeId | null {
	const terminal = pinOf[pin - 1] as number;
	if (terminal === undefined || terminal < 0) return null;
	return device.nodes[terminal] ?? null;
}

function unresolvedPin(pin: number): Cd4046NodeResolution {
	return {
		outcome: "unresolved",
		reason: `its pin${pin} (${PIN_FUNCTIONS[pin - 1]}) terminal could not be identified`,
	};
}

/** The twelve pin nodes the stamp uses, resolved from the device's own terminal roles. */
export function cd4046Nodes(device: Device): Cd4046NodeResolution {
	const pinOf = pinTerminalIndices(device);
	const wanted = [14, 3, 1, 2, 13, 4, 9, 10, 5, 15, 16, 8] as const;
	const nodes = wanted.map((pin) => pinNode(device, pinOf, pin));
	for (let index = 0; index < nodes.length; index += 1) {
		if (nodes[index] === null) {
			return unresolvedPin(wanted[index] as number);
		}
	}
	const [
		signalIn,
		comparatorIn,
		phasePulses,
		pc1Out,
		pc2Out,
		vcoOut,
		vcoIn,
		demodOut,
		inhibit,
		zener,
		vdd,
		vss,
	] = nodes as NodeId[];
	return {
		outcome: "resolved",
		nodes: {
			signalIn,
			comparatorIn,
			phasePulses,
			pc1Out,
			pc2Out,
			vcoOut,
			vcoIn,
			demodOut,
			inhibit,
			zener,
			vdd,
			vss,
		},
	};
}

function componentsBetween(
	netlist: Netlist,
	kind: Device["kind"],
	a: NodeId,
	b: NodeId,
): readonly Device[] {
	// A wire in the source collapses two pins onto one node; asking for a component
	// "between" a node and itself finds every component with both ends there.
	return netlist.devices.filter(
		(device) =>
			device.kind === kind &&
			device.nodes.length === 2 &&
			((device.nodes[0] === a && device.nodes[1] === b) ||
				(device.nodes[0] === b && device.nodes[1] === a)),
	);
}

/** Whether anything other than the chip itself sits on a node. */
function touchesAnotherDevice(
	netlist: Netlist,
	chip: Device,
	node: NodeId,
): boolean {
	return netlist.devices.some(
		(device) => device.id !== chip.id && device.nodes.includes(node),
	);
}

function positiveParameter(
	device: Device,
	name: "ohms" | "farads",
): number | null {
	const value = device.parameters[name];
	return typeof value === "number" && Number.isFinite(value) && value > 0
		? value
		: null;
}

/**
 * C1, R1 and R2 read from the packet.
 *
 * A missing R2 is not a failure: the pin is allowed to be open, and the datasheet defines
 * that state as no offset. A missing C1, a missing R1, an R2 shorted directly to VSS, or
 * more than one candidate for any of the three is a named reason -- never a default.
 */
export function resolveCd4046Timing(
	device: Device,
	netlist: Netlist | undefined,
): Cd4046TimingResolution {
	if (netlist === undefined) {
		return {
			outcome: "unresolved",
			reason: "the compiler has no netlist to read its timing parts from",
		};
	}
	const pins = cd4046Nodes(device);
	if (pins.outcome === "unresolved") {
		return { outcome: "unresolved", reason: pins.reason };
	}
	const { nodes } = pins;
	if (nodes.vdd === nodes.vss) {
		return {
			outcome: "unresolved",
			reason: "its VDD and VSS pins are the same node, so it has no supply",
		};
	}

	// `cd4046Nodes` does not carry C1's pins (the stamp does not touch them), so read
	// them back from the pin table here rather than widening the stamp's node set.
	const c1Pins = c1TimingPins(device);
	if ("missing" in c1Pins) {
		return { outcome: "unresolved", reason: c1Pins.missing };
	}
	const capacitors = componentsBetween(
		netlist,
		"capacitor",
		c1Pins.c1a,
		c1Pins.c1b,
	);
	if (capacitors.length === 0) {
		return {
			outcome: "unresolved",
			reason:
				"no timing capacitor C1 is connected between its pins 6 and 7",
		};
	}
	if (capacitors.length > 1) {
		return {
			outcome: "unresolved",
			reason: `${capacitors.length} capacitors are connected between its pins 6 and 7; C1 is ambiguous`,
		};
	}
	const c1Farads = positiveParameter(capacitors[0] as Device, "farads");
	if (c1Farads === null) {
		return {
			outcome: "unresolved",
			reason: "its C1 timing capacitor states no positive capacitance",
		};
	}

	const r1Pins = rTimingPins(device, 11, 12);
	if ("missing" in r1Pins) {
		return { outcome: "unresolved", reason: r1Pins.missing };
	}
	if (r1Pins.r1 === nodes.vss) {
		return {
			outcome: "unresolved",
			reason:
				"its pin 11 (R1 to VSS) is tied directly to VSS, so R1 is zero and the datasheet's fmax equation has no finite value",
		};
	}
	const r1Devices = componentsBetween(netlist, "resistor", r1Pins.r1, nodes.vss);
	if (r1Devices.length === 0) {
		return {
			outcome: "unresolved",
			reason: touchesAnotherDevice(netlist, device, r1Pins.r1)
				? "its pin 11 has a connected component, but none is a single resistor from pin 11 to VSS, so R1 is not resolvable"
				: "no timing resistor R1 is connected from its pin 11 to VSS",
		};
	}
	if (r1Devices.length > 1) {
		return {
			outcome: "unresolved",
			reason: `${r1Devices.length} resistors are connected from its pin 11 to VSS; R1 is ambiguous`,
		};
	}
	const r1Ohms = positiveParameter(r1Devices[0] as Device, "ohms");
	if (r1Ohms === null) {
		return {
			outcome: "unresolved",
			reason: "its R1 timing resistor states no positive resistance",
		};
	}

	let r2Ohms: number | null = null;
	if (r1Pins.r2 === nodes.vss) {
		return {
			outcome: "unresolved",
			reason:
				"its pin 12 (R2 to VSS) is tied directly to VSS, so R2 is zero and the datasheet's fmin equation has no finite value",
		};
	}
	const r2Devices = componentsBetween(netlist, "resistor", r1Pins.r2, nodes.vss);
	if (r2Devices.length > 1) {
		return {
			outcome: "unresolved",
			reason: `${r2Devices.length} resistors are connected from its pin 12 to VSS; R2 is ambiguous`,
		};
	}
	if (r2Devices.length === 1) {
		const value = positiveParameter(r2Devices[0] as Device, "ohms");
		if (value === null) {
			return {
				outcome: "unresolved",
				reason: "its R2 timing resistor states no positive resistance",
			};
		}
		r2Ohms = value;
	} else if (touchesAnotherDevice(netlist, device, r1Pins.r2)) {
		// An open pin 12 is the datasheet's no-offset configuration. A pin with a
		// component on it that is not a two-terminal resistor to VSS (a pot, a network,
		// a resistor returned elsewhere) is NOT open, and treating it as open would
		// silently delete the offset that component exists to set.
		return {
			outcome: "unresolved",
			reason:
				"its pin 12 has a connected component, but none is a single resistor from pin 12 to VSS, so an offset frequency cannot be read; leave the pin open or fit R2 to VSS",
		};
	}

	return { outcome: "resolved", timing: { r1Ohms, r2Ohms, c1Farads } };
}

/** Pins 6 and 7's nodes, resolved the same way as the stamp's own pins. */
function c1TimingPins(
	device: Device,
): { readonly c1a: NodeId; readonly c1b: NodeId } | { readonly missing: string } {
	const pinOf = pinTerminalIndices(device);
	const c1a = pinNode(device, pinOf, 6);
	const c1b = pinNode(device, pinOf, 7);
	if (c1a === null || c1b === null) {
		return {
			missing: `its pins 6 (C1(1)) and 7 (C1(2)) do not both have an identified node`,
		};
	}
	return { c1a, c1b };
}

/** Pins 11 and 12's nodes. */
function rTimingPins(
	device: Device,
	r1Pin: number,
	r2Pin: number,
): { readonly r1: NodeId; readonly r2: NodeId } | { readonly missing: string } {
	const pinOf = pinTerminalIndices(device);
	const r1 = pinNode(device, pinOf, r1Pin);
	const r2 = pinNode(device, pinOf, r2Pin);
	if (r1 === null || r2 === null) {
		return {
			missing: `its pins ${r1Pin} (R1 to VSS) and ${r2Pin} (R2 to VSS) do not both have an identified node`,
		};
	}
	return { r1, r2 };
}

