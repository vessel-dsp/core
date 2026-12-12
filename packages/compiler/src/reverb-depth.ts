// The BTDR-3's Depth ("Room") control, read from the netlist.
//
// Source: the Belton BTDR-3 datasheet (3 pages, belton.co.kr
// `inc/downfile.php?seq=15&file=pdf`, read 2026-12-12): pins 7-10 are `Pot 1A`, `Pot 1B`,
// `Pot 2A`, `Pot 2B`; "Reverb depth (decay) adjustable via 2 external resistors or 1 dual
// pot"; the application circuits draw a "DEPTH: 10kB DUAL" pot, each gang a rheostat across
// one pin pair (wiper tied to an end).
//
// **What the datasheet does not give, and this file therefore chooses.** It states no decay
// time and no resistance-to-decay curve for those pins. The two end points below are not the
// datasheet's: 0.5 s and 3.2 s are the BTDR-3's decay range as a builder's blog table prints
// it (wolfewithane.com, "What's a Belton Brick reverb?"), not checked against a Belton
// document, and the straight line between them over 0 to 10 kOhm (the datasheet's pot value)
// is a modelling choice. The direction is from builders on Tagboard Effects' Madbean Ping
// thread (2016, comments by Andre, Ciaran Haslett and others): more resistance across a pin
// pair, longer decay. Putting 47k in parallel across each gang "took away some of the
// reverb"; zeroing the Room pot stops a brick that oscillates; a 100k dual (ten times the
// datasheet's) oscillates above about noon. **Not modelled: that oscillation.** Above the
// datasheet's 10k the real brick goes unstable on some units; here the decay simply stops at
// its maximum. For a pot larger than 10k the sweep still runs linearly across the whole
// travel (its two end points are the decay at the end resistances), which spreads the range
// over the knob instead of reaching it at 10 percent of travel.
// Each gang is its own control and reaches its own output in the real brick; this model has
// one tail, so each gang drives two of its four combs and the output is both decays summed.
//
// Nothing here is a capture of the brick. A pair with no pot across it (a BTDR-2, or a
// BTDR-3 whose pins are unwired) returns null and the entry's fixed `decaySeconds` stands.

import {
	TIMING_RESISTANCE_KINDS,
	resistanceBetween,
} from "./bbd-clock";
import { terminalWithRole } from "./registry";
import type {
	ComposedGainSweep,
	ControlId,
	Device,
	Netlist,
	NodeId,
} from "./types";
import { GROUND } from "./types";

/** Decay at `REVERB_DEPTH_RESISTANCE_OHMS` and above, seconds (builder-reported maximum). */
export const REVERB_DEPTH_DECAY_MAX_SECONDS = 3.2;
/** Decay at zero resistance across the pair, seconds (builder-reported minimum). */
export const REVERB_DEPTH_DECAY_MIN_SECONDS = 0.5;
/** The datasheet's design value for the Depth pot (10 kB dual). */
export const REVERB_DEPTH_RESISTANCE_OHMS = 10_000;

export function reverbDepthDecaySeconds(ohms: number): number {
	const fraction = Math.min(Math.max(ohms / REVERB_DEPTH_RESISTANCE_OHMS, 0), 1);
	return (
		REVERB_DEPTH_DECAY_MIN_SECONDS +
		(REVERB_DEPTH_DECAY_MAX_SECONDS - REVERB_DEPTH_DECAY_MIN_SECONDS) * fraction
	);
}

const GANG_ROLES: readonly (readonly [readonly string[], readonly string[]])[] = [
	[["pot1a"], ["pot1b"]],
	[["pot2a"], ["pot2b"]],
];

/**
 * One entry per Depth gang: the control that moves the resistance across its pin pair, with
 * the decay at the control's taper fraction 0 and 1 (`min`, `max`), or null when that pair has
 * no pot across it.
 */
export function deriveReverbDepthSweeps(
	device: Device,
	netlist: Netlist,
): readonly (ComposedGainSweep | null)[] {
	const roles = device.identity.terminalRoles;
	const resistive = netlist.devices.filter(
		(d) => d !== device && TIMING_RESISTANCE_KINDS.has(d.kind),
	);
	const defaultPosition = new Map<ControlId, number>();
	for (const control of netlist.controls ?? []) {
		defaultPosition.set(control.id, control.defaultPosition);
	}
	return GANG_ROLES.map(([aRole, bRole]) => {
		const aIndex = terminalWithRole(roles, aRole);
		const bIndex = terminalWithRole(roles, bRole);
		if (aIndex === null || bIndex === null) return null;
		const a = device.nodes[aIndex] as NodeId | undefined;
		const b = device.nodes[bIndex] as NodeId | undefined;
		if (a === undefined || b === undefined || a === GROUND || b === GROUND) {
			return null;
		}
		const none = new Set<NodeId>();
		const ohmsWith =
			(swept: Device | null, position: number) =>
			(d: Device): { upper: number; lower: number } => {
				const held =
					d === swept
						? position
						: ((d.control !== null ? defaultPosition.get(d.control) : undefined) ?? 0.5);
				if (d.kind === "resistor") {
					const ohms = d.parameters.ohms ?? 0;
					return { upper: ohms, lower: ohms };
				}
				if (d.kind === "rheostat") {
					const minOhms = d.parameters.minOhms ?? 0;
					const maxOhms = d.parameters.maxOhms ?? 0;
					const ohms = minOhms + (maxOhms - minOhms) * held;
					return { upper: ohms, lower: ohms };
				}
				// Same split as the pot stamp in `lower.ts`: `upper` is end1..wiper and
				// carries `1 - fraction`, `lower` is wiper..end2 and carries `fraction`.
				const total = d.parameters.ohms ?? 0;
				return { upper: total * (1 - held), lower: total * held };
			};
		// The controlled device whose sweep moves this pair's resistance the most.
		let best: {
			device: Device;
			r0: number;
			r1: number;
		} | null = null;
		for (const candidate of resistive) {
			if (candidate.control === null) continue;
			const r0 = resistanceBetween(resistive, a, b, none, ohmsWith(candidate, 0));
			const r1 = resistanceBetween(resistive, a, b, none, ohmsWith(candidate, 1));
			if (r0 === null || r1 === null) continue;
			if (best === null || Math.abs(r1 - r0) > Math.abs(best.r1 - best.r0)) {
				best = { device: candidate, r0, r1 };
			}
		}
		if (best === null || best.device.control === null) return null;
		if (best.r0 === best.r1) return null;
		return {
			controlId: best.device.control,
			min: reverbDepthDecaySeconds(best.r0),
			max: reverbDepthDecaySeconds(best.r1),
		};
	});
}
