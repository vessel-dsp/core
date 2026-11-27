// A DIP switch: 1 to 12 independent on/off ways in one package.
//
// The model is the one `devices.ts` already has for a package that holds several devices: a
// DIP switch is ONE `switch` component whose terminals are the package's pins, `1` to `2N`, and
// which declares N devices, each a two-terminal `switch` -- a way. Way k joins pin k and pin
// 2N+1-k, which is where the two rows of a DIP package put them (pins 1 to N down one row, N+1
// to 2N back up the other, so pin k stands across from pin 2N+1-k).
//
// **The ways are declared, not inferred.** A switch of 2N terminals with no `devices` is read as
// one selector -- one pole, 2N-1 throws -- which is how a DIP switch would silently compile into
// a circuit that no switch position can match. So a component that says it is a DIP switch and
// does not declare its ways is an error here, and `dipSwitchDevices(ways)` writes the list.
//
// How it is stated:
//
//   kind: switch
//   properties: { SwitchKind: dip, Ways: 4 }
//   terminals: 1 2 3 4 5 6 7 8
//   devices: way1 (1,8), way2 (2,7), way3 (3,6), way4 (4,5)
//
// The board footprint (vero, perf and PCB) reads the same two facts, `SwitchKind` and the
// terminal count (`tools/vero/vero_format.py` `is_dip_switch`, `packages/board` `isDipSwitch`),
// and the same pin pairs.
//
// See `docs/dip-switch.md`.

import type { DeviceValidationIssue } from "./devices";
import { propertyNumericValue, propertyStringValue } from "./properties";
import type { Component, ComponentDevice } from "./types";

/** The most ways a DIP switch has (KiCad's `SW_DIP_SPSTx12`, CTS 208). */
export const DIP_SWITCH_MAX_WAYS = 12;

/** The id of way `way` (1-based): `way1` to `way12`. Addressable as `<componentId>.way<k>`. */
export function dipSwitchWayId(way: number): string {
	return `way${way}`;
}

/**
 * Whether a `SwitchKind` value names a DIP switch: `dip` or `dipswitch`, with case, spaces,
 * hyphens and underscores ignored (`DIP switch`, `dip-switch`, `dip_switch`). A closed spelling
 * set compared whole, never a substring: `dipole` is not one.
 */
export function isDipSwitchKindValue(value: string | null): boolean {
	if (value === null) {
		return false;
	}
	const folded = value.replace(/[\s_-]+/g, "").toLowerCase();
	return folded === "dip" || folded === "dipswitch";
}

/** Whether a component states, by its `SwitchKind`, that it is a DIP switch. */
export function isDipSwitch(component: Component): boolean {
	return (
		component.kind === "switch" &&
		isDipSwitchKindValue(propertyStringValue(component.properties.SwitchKind))
	);
}

/**
 * The ways a DIP switch states, or null when `Ways` is absent or is not a whole number from 1
 * to 12. A stated value is never repaired into range.
 */
export function dipSwitchWays(component: Component): number | null {
	const ways = propertyNumericValue(component.properties.Ways);
	return ways !== undefined &&
		Number.isInteger(ways) &&
		ways >= 1 &&
		ways <= DIP_SWITCH_MAX_WAYS
		? ways
		: null;
}

/** The package's pins in order, `1` to `2N`. */
export function dipSwitchTerminalNames(ways: number): readonly string[] {
	return Array.from({ length: 2 * ways }, (_, index) => String(index + 1));
}

/** The two pins of way `way` (1-based): pin k and pin 2N+1-k. */
export function dipSwitchWayPins(
	ways: number,
	way: number,
): readonly [string, string] {
	return [String(way), String(2 * ways + 1 - way)];
}

/**
 * The property that says which ways rest closed: the way numbers, comma separated (`ClosedWays: "2,3"`; a lone `2` is read too).
 * Absent or empty means every way rests open. It is a property of the part, not of a control, because it is the part's own
 * state: a control's `defaultPosition` is the panel's claim about where a knob ships, and a round trip through a library that
 * does not carry it would lose which switches were on.
 */
export const DIP_SWITCH_CLOSED_KEY = "ClosedWays";

/** The control a way is driven by, when a document declares one: the way's own address, `<componentId>.way<k>`. */
export function dipSwitchWayControlId(
	componentId: string,
	way: number,
): string {
	return `${componentId}.${dipSwitchWayId(way)}`;
}

/**
 * The ways a DIP switch states closed at rest, and the entries of `ClosedWays` that are not a way (not a whole number from 1 to
 * `ways`). A stated value is never repaired into range: an invalid entry is returned, not dropped silently, so validation can
 * name it.
 */
export function dipSwitchClosedWays(
	component: Component,
	ways: number,
): {
	readonly closed: ReadonlySet<number>;
	readonly invalid: readonly string[];
} {
	const raw = propertyStringValue(component.properties[DIP_SWITCH_CLOSED_KEY]);
	const closed = new Set<number>();
	const invalid: string[] = [];
	if (raw === null) {
		return { closed, invalid };
	}
	for (const entry of raw.split(/[,;\s]+/)) {
		if (entry === "") {
			continue;
		}
		const way = /^\d+$/.test(entry) ? Number(entry) : Number.NaN;
		if (Number.isInteger(way) && way >= 1 && way <= ways) {
			closed.add(way);
		} else {
			invalid.push(entry);
		}
	}
	return { closed, invalid };
}

/** The `devices` list of an N-way DIP switch: N two-terminal `switch` devices, `way1` to `wayN`. */
export function dipSwitchDevices(ways: number): readonly ComponentDevice[] {
	return Array.from({ length: ways }, (_, index) => ({
		id: dipSwitchWayId(index + 1),
		kind: "switch" as const,
		terminals: [...dipSwitchWayPins(ways, index + 1)],
	}));
}

/**
 * What is wrong with a component that states `SwitchKind: dip`; empty for one that is not a DIP
 * switch, and for a well-formed one. All are errors: each leaves a circuit that compiles into
 * something other than the part.
 *
 * - `dip-switch-ways-invalid`: `Ways` is missing, or is not a whole number from 1 to 12.
 * - `dip-switch-terminals-invalid`: the terminals are not exactly `1` to `2N`.
 * - `dip-switch-devices-invalid`: the declared devices are not the N ways, `way1` to `wayN`,
 *   each a `switch` over pin k and pin 2N+1-k. (A DIP switch without them would compile as one
 *   selector.)
 * - `dip-switch-closed-invalid`: `ClosedWays` lists something that is not a way, a whole number
 *   from 1 to N.
 */
export function validateDipSwitch(
	component: Component,
): readonly DeviceValidationIssue[] {
	if (!isDipSwitch(component)) {
		return [];
	}
	const issue = (code: string, message: string): DeviceValidationIssue => ({
		code,
		severity: "error",
		message,
		componentId: component.id,
	});
	const ways = dipSwitchWays(component);
	if (ways === null) {
		return [
			issue(
				"dip-switch-ways-invalid",
				`a DIP switch states its ways as a whole number from 1 to ${DIP_SWITCH_MAX_WAYS} in \`Ways\`, and ${component.id} states ${JSON.stringify(component.properties.Ways ?? null)}`,
			),
		];
	}
	const issues: DeviceValidationIssue[] = [];
	const wanted = dipSwitchTerminalNames(ways);
	const names = component.terminals.map((terminal) => terminal.name);
	const sameTerminals =
		names.length === wanted.length &&
		wanted.every((name) => names.includes(name));
	if (!sameTerminals) {
		issues.push(
			issue(
				"dip-switch-terminals-invalid",
				`a ${ways}-way DIP switch has ${wanted.length} terminals named 1 to ${wanted.length}, and ${component.id} has ${names.length}: ${names.join(", ") || "(none)"}`,
			),
		);
	}
	const declared = component.devices ?? [];
	const sameDevices =
		declared.length === ways &&
		dipSwitchDevices(ways).every((way) => {
			const found = declared.find((device) => device.id === way.id);
			return (
				found !== undefined &&
				(found.kind ?? component.kind) === "switch" &&
				found.terminals.length === 2 &&
				found.terminals[0] === way.terminals[0] &&
				found.terminals[1] === way.terminals[1]
			);
		});
	if (!sameDevices) {
		issues.push(
			issue(
				"dip-switch-devices-invalid",
				`a ${ways}-way DIP switch declares ${ways} devices, way1 to way${ways}, each a switch over pin k and pin ${2 * ways + 1}-k (${dipSwitchDevices(
					ways,
				)
					.map((way) => `${way.id}: ${way.terminals.join("-")}`)
					.join(
						", ",
					)}); without them its terminals compile as one selector. \`dipSwitchDevices(${ways})\` writes the list.`,
			),
		);
	}
	const { invalid } = dipSwitchClosedWays(component, ways);
	if (invalid.length > 0) {
		issues.push(
			issue(
				"dip-switch-closed-invalid",
				`\`${DIP_SWITCH_CLOSED_KEY}\` lists the ways that rest closed, as whole numbers from 1 to ${ways}, and ${component.id} lists ${invalid.map((entry) => JSON.stringify(entry)).join(", ")}`,
			),
		);
	}
	return issues;
}
