// The part registry is an injected parameter, never an import.
//
// This file defines the *shape* of a registry and contains no parts. The compiler
// therefore has no knowledge of any specific chip, which buys three things:
//
//   - tests run against a fake registry: no corpus, no real parts, fast;
//   - compiling with an EMPTY registry shows exactly what works with no part
//     knowledge at all, which is the arbitrary-schematic measurement as a compiler
//     input rather than a separate harness;
//   - the catalog can be artifact-owned data, matching the ownership boundary --
//     this repo owns the compiler, vessel-dsp/artifacts owns what an MN3007 is.

import type {
	DeviceIdentity,
	DeviceLaw,
	MacroModel,
	PartIdentity,
} from "./types";
import type { JunctionMaterial } from "./registry-data/schema";

/**
 * One section of a multi-section part: a law plus which of the device's terminals it uses.
 *
 * `terminals` are indices into the device's own terminal list, given in the canonical order the
 * law's lowering expects -- two ends for a two-terminal law, `plus, minus, output` for an op-amp.
 * That order is the contract, because a section bypasses the terminal-role lookup lowering does
 * for a whole device: an 8-pin dual op-amp has two outputs and two inverting inputs, so no single
 * role token can name either of them unambiguously.
 */
export type PartSection = {
	readonly law: DeviceLaw;
	readonly terminals: readonly number[];
};

/**
 * The terminal order a `sections` model's indices assume, as role tokens, index-aligned with the
 * device's own terminal list. `null` means that position carries no role token to check against.
 *
 * **Positional indices are only meaningful against a known declaration order, and the corpus proves
 * two documents can order the same chip differently.** `boss-ce-2b` declares a `TL022CP` as
 * `pin1_OUT_B, pin2_IN_B_MINUS, pin3_IN_B_PLUS, pin4_VEE, pin5_IN_A_PLUS, ...` -- physical pin
 * order -- while `boss-bf-2` declares the same part number grouped by section, as
 * `outA, invertingInputA, nonInvertingInputA, outB, ...`. One entry's `terminals` indices are
 * correct for exactly one of those, and applied to the other they wire an amplifier's output to
 * its input.
 *
 * Without this field that mistake is silent: every index resolves, every section stamps, and the
 * pedal renders a plausible wrong circuit. With it, a document the entry was not written against
 * refuses by name instead. It is the same reasoning as `identify`'s whole-token comparison -- a
 * coverage bound is acceptable, a wrong answer is not.
 */
export type PartPinout = readonly (string | null)[];

/**
 * What the registry knows about a part. Either it reduces to lumped elements the
 * solver can stamp, or it is a DSP algorithm with ports that the runtime implements.
 *
 * **`sections` exists because most real chips are multi-section and neither other arm can express
 * one.** A dual op-amp is two amplifiers on eight pins: not one `law`, which produces a single
 * element, and not a `macro` either, because a macro becomes its own block solved *outside* the MNA
 * system while an op-amp's output depends on the feedback network that depends on its output.
 * Lowering it to a separate DSP block breaks the loop that makes it an amplifier.
 *
 * A `sections` part is expanded by stage 3 into one ordinary device per section, so partitioning,
 * lowering and the runtime see nothing new.
 */
/**
 * Where a macro's ports sit, named by terminal role rather than by terminal index.
 *
 * **This is the same problem `PartPinout` solves for `sections`, with a better answer available.**
 * A positional index is only meaningful against a known declaration order, and the corpus orders
 * one bucket brigade three ways: `boss-ce-2` declares `gnd, cp1, in, vgg, vdd, cp2, out1, out2`,
 * `boss-dm-2` declares the same family part as `gnd, cp2, out1, out2, vdd, cp1, in, vgg`, and
 * `electro-harmonix-electric-mistress` declares a two-terminal shell as `input, output`. One entry
 * carrying indices is correct for exactly one of those and silently mis-wires the rest.
 *
 * `sections` cannot escape indices — a dual op-amp has two outputs and two inverting inputs, so no
 * single role token names either unambiguously, which is why that arm refuses on a pinout guard
 * instead. A macro's audio in and audio out are exactly one terminal each, so a role token *does*
 * name them, and resolving by role is order-independent rather than order-checked. One entry then
 * serves every declaration order that names its terminals at all.
 *
 * The bound is the same one `identify` accepts: whole-token comparison cannot invent a match, but
 * the transcriber must have used a spelling listed here. A packet numbering its pins `pin1..pin8`
 * produces no role tokens and is refused by name rather than guessed at.
 */
export type MacroPortRoles = {
	/** Aliases for the audio input terminal. Compared as whole folded tokens. */
	readonly audioIn: readonly string[];
	/** Aliases for the audio output terminal. Compared as whole folded tokens. */
	readonly audioOut: readonly string[];
	/**
	 * Aliases for a **second** audio output terminal, for a part that has two.
	 *
	 * A BBD is the case this exists for: an MN3208/BL3208 brings out OUT1 and OUT2, and a design
	 * puts a balance trimmer across them because the signal appears on both while the clock
	 * feedthrough appears in antiphase, so the pot nulls the clock and keeps the audio. Declaring
	 * only OUT1 left OUT2 driven by nothing, and the trimmer then acted as a plain attenuator
	 * against whatever bled through its own track -- measured on `mxr-carbon-copy` as **6.0 dB
	 * lost across four brigades at the trimmers' centre default against 0.67 dB with the wipers
	 * on the driven pin**, which a compandor downstream then squared.
	 *
	 * Empty (the default for every part that does not set it) means the part has one output, and
	 * nothing about the single-output path changes.
	 */
	readonly audioOut2?: readonly string[];
	/**
	 * A part made of two sections that a circuit may chain, and where the audio leaves when it
	 * does. `sectionOut` is the first section's output, `nextIn` the second section's input and
	 * `finalOut` the second section's output, each as aliases of a terminal role.
	 *
	 * Applies only when the document wires `sectionOut` and `nextIn` to the **same node**: that
	 * connectivity is the circuit saying the sections are in series, so the delay the part
	 * contributes (all of its stages) is read at `finalOut`, not at the half-way tap `audioOut`
	 * names. A document that leaves the second section unused (its input on ground, or not named)
	 * is not chained and resolves by `audioOut` exactly as before.
	 *
	 * Absent for every part that has one section, and nothing about those changes.
	 */
	readonly cascade?: {
		readonly sectionOut: readonly string[];
		readonly nextIn: readonly string[];
		readonly finalOut: readonly string[];
	};
	/**
	 * Aliases for the terminal whose network derives the `parameter` port, if the part has one.
	 *
	 * Optional in effect rather than in type: an empty list means the part has none. Unlike the
	 * audio ports, failing to resolve this is not a refusal — `couple.ts` documents an absent
	 * `parameter` port as the safe default, where an absent audio port is an amputation.
	 */
	readonly parameter: readonly string[];
};

/**
 * A macro as the registry states it: everything `MacroModel` carries except the terminal indices
 * and the pedal-specific parameters, which stage 3 resolves per device.
 *
 * Same split as `sections`' op-amp rails, and for the same reason — a registry describes a part,
 * and where its terminals landed and how fast its clock runs are properties of the pedal it was
 * fitted to.
 */
/**
 * 0-indexed physical terminal positions for a document that numbers its pins (`pin1`, `pin2`, ...
 * -- `terminalRoleToken` returns null for those) and so carries no role tokens. Only consulted when
 * every terminal is bare; a document that names even one terminal resolves by role, never by these.
 */
export type MacroBarePinPositions = {
	readonly audioIn: number;
	readonly audioOut: number;
	readonly parameter?: number;
};

export type MacroPartModel = {
	readonly modelId: string;
	/** Part-intrinsic parameters only. Pedal-specific ones are merged in at resolution. */
	readonly parameters: Readonly<Record<string, number>>;
	readonly ports: MacroPortRoles;
	readonly barePinPositions?: MacroBarePinPositions;
	readonly audioPortImpedanceOhms: MacroModel["audioPortImpedanceOhms"];
	/**
	 * A series capacitance between the model's write-back and each audio-out pin, in farads, for
	 * a part whose outputs hold no DC. Absent for a part whose output is DC-coupled (the default,
	 * and every bucket brigade). Expanded in stage 2 into an ordinary capacitor on a node inside
	 * the package, so partitioning, lowering and the runtime see nothing new.
	 */
	readonly outputCouplingFarads?: number;
	readonly parameterReferenceVolts: number | null;
	/**
	 * A fixed-function clocked line whose VCO pin the chip itself holds at a stated potential
	 * against its own analog ground. Present only where the part does that (the PT2399 family),
	 * and the statement is part data: the potential and the return terminal are the chip's, not
	 * the pedal's.
	 *
	 * `returnRole` names the terminal by role, resolved exactly like every other port role --
	 * multiple aliases, whole-token comparison, never prose. `parameter` must resolve on the
	 * same device: the pin the element holds is the VCO pin, and the model already names it.
	 */
	readonly clockedLine?: {
		readonly holdVolts: number;
		readonly returnRole: readonly string[];
	} | null;
};

/**
 * A `sections` entry's package pin numbers, per `pinout` position, as its maker's pin table
 * prints them.
 *
 * A whole-value digit-string statement, never a role guess: position `i` of the entry's
 * `pinout` is package pin `numbers[i]`. A document whose terminals are named exactly by those
 * numbers (bare digits, no roles) binds through this table instead of by declaration order,
 * so a package drawn in any terminal order lands on the same nodes. The pinout order itself
 * is untouched -- a signal-grouped entry keeps its grouping, and the table is what makes that
 * safe, because a package pin number is absolute while a declaration position is not.
 *
 * Absent means the entry states none, and numbered documents keep refusing against it, as
 * before. Present, `numbers` must be a whole-digit bijection as long as `pinout`, and
 * `source` must name the maker table transcribed.
 *
 * An entry may also state `packagePins`: the maker's full physical package pin set beside
 * the signal-pin `numbers` (a single op-amp's three signal pins of an 8-pin DIP). The
 * device then binds as a numbered SUBSET: every terminal bare and whole-digit, every pin
 * inside the stated package set, the set distinct, and every signal pin the table names
 * present. Pads the pinout does not name -- supplies (the circuit's, as for role-named
 * documents today), offset null, balance, compensation, strobe, NC -- stay unmodelled.
 */
export type PackagePinNumbers = {
	/** Per `pinout` position: the package pin number, as whole digit strings. */
	readonly numbers: readonly string[];
	/** The maker pin table transcribed: datasheet plus table/figure and page. */
	readonly source: string;
	/**
	 * The maker's full physical package pin set, as whole digit strings, when the entry's
	 * `numbers` name only a signal subset of it. Absent means `numbers` is the whole
	 * package and binds by exact bijection; present means a numbered subset binds by
	 * containment (see `packagePinBinding`). Every signal pin must sit inside it.
	 */
	readonly packagePins?: readonly string[];
};

export type PartModel =
	| { readonly kind: "law"; readonly law: DeviceLaw }
	| {
			readonly kind: "sections";
			readonly sections: readonly PartSection[];
			/** The declaration order `sections[*].terminals` index into. See `PartPinout`. */
			readonly pinout: PartPinout;
			/** The package pin number per `pinout` position, index-aligned. See `PackagePinNumbers`. */
			readonly packagePinNumbers?: PackagePinNumbers;
	  }
	| { readonly kind: "macro"; readonly macro: MacroPartModel }
	| {
			/**
			 * A chip whose silicon holds both lumped analog stages and a sampled
			 * core (first case: the PT2399's internal filter op-amps around its
			 * ADC/RAM/DAC): `sections` expand to ordinary MNA devices exactly as
			 * the `sections` arm does, and `core` resolves to the macro block
			 * exactly as the `macro` arm does, against the same device. Neither
			 * arm can express this alone -- a section is a lumped law and a
			 * macro solves outside MNA -- so the entry carries both, and the
			 * arms stay exclusive otherwise.
			 */
			readonly kind: "sections-core";
			readonly sections: readonly PartSection[];
			/** The declaration order `sections[*].terminals` index into. See `PartPinout`. */
			readonly pinout: PartPinout;
			/** The package pin number per `pinout` position, index-aligned. See `PackagePinNumbers`. */
			readonly packagePinNumbers?: PackagePinNumbers;
			/** The sampled core, resolved as a macro against the whole device. */
			readonly core: MacroPartModel;
	  };

/**
 * The index of the one terminal whose role matches any of `aliases`, or `null`.
 *
 * `null` for no match and for an ambiguous one. Two terminals answering to the same port role is a
 * declaration this entry cannot address — a `SAD1024`'s two cascaded sections both carry an
 * `input` if a document names them that way — and picking the first would be a guess about which
 * half the audio enters.
 */
export function terminalWithRole(
	terminalRoles: readonly (string | null)[],
	aliases: readonly string[],
): number | null {
	const folded = new Set(aliases.map(foldToken));
	const matches = terminalRoles.flatMap((role, index) =>
		role !== null && folded.has(role) ? [index] : [],
	);
	return matches.length === 1 ? (matches[0] as number) : null;
}

/**
 * Does this device declare the terminal order a `sections` entry's indices were written against?
 *
 * Length must match, and every position the entry names must carry that role token. A position the
 * entry leaves `null` is unchecked, which is what lets a part whose document numbers its pins
 * (`pin1`, `pin2`, ... -- `terminalRoleToken` returns null for those) still be expanded.
 */
export function pinoutMatches(
	pinout: PartPinout,
	terminalRoles: readonly (string | null)[],
): boolean {
	if (pinout.length !== terminalRoles.length) {
		return false;
	}
	return pinout.every(
		(role, index) => role === null || foldToken(role) === terminalRoles[index],
	);
}

/**
 * The `sections` entry positions' device-terminal indices, bound by package pin number, or null.
 *
 * Returns, per `pinout` position, the device-terminal index whose pin number equals the entry's
 * stated package pin for that position. Non-null means the device is a fully numbered package
 * the entry's own pin table addresses: every terminal bare (no role token), every terminal
 * name a whole digit string, the entry stating `packagePinNumbers`, and the two number sets
 * agreeing. Anything else is null, and the caller falls back to the role and
 * positional rungs exactly as before.
 *
 * Two agreements, by entry shape. An entry without `packagePins` states a whole-package
 * table: the device length must equal the table length and the two number sets must be a
 * bijection. An entry WITH `packagePins` states a signal subset of a physical package (a
 * single op-amp's three signal pins of an 8-pin DIP): the device's pins must be distinct
 * and all inside the stated package set, and must contain every signal pin the table names.
 * Pads the pinout does not name stay unmodelled, exactly as they are for role-named
 * documents today (rails come from the circuit).
 *
 * A non-agreeing numbering against a stated table -- a duplicated or missing pin, or a pin
 * outside the stated package -- is null here and must stay a refusal downstream, never a
 * positional guess: the entry asserts what the numbers mean, so a numbering that is not
 * those numbers disagrees with the entry. A merely reordered numbering still binds,
 * correctly, because pin numbers are absolute.
 */
export function packagePinBinding(
	model: Extract<PartModel, { kind: "sections" | "sections-core" }>,
	identity: DeviceIdentity,
): readonly number[] | null {
	const stated = model.packagePinNumbers;
	if (stated === undefined) {
		return null;
	}
	const { numbers } = stated;
	const roles = identity.terminalRoles;
	const pins = identity.terminalPinNumbers;
	if (!roles.every((role) => role === null)) {
		return null;
	}
	if (!pins.every((pin): pin is string => pin !== null)) {
		return null;
	}
	if (new Set(numbers).size !== numbers.length) {
		return null;
	}
	if (new Set(pins).size !== pins.length) {
		return null;
	}
	const full = stated.packagePins;
	if (full === undefined) {
		if (
			numbers.length !== model.pinout.length ||
			roles.length !== numbers.length ||
			pins.length !== numbers.length
		) {
			return null;
		}
		const atPin = new Map(pins.map((pin, index) => [pin, index] as const));
		const positions: number[] = [];
		for (const number of numbers) {
			const position = atPin.get(number);
			if (position === undefined) {
				return null;
			}
			positions.push(position);
		}
		return positions;
	}
	if (numbers.length !== model.pinout.length) {
		return null;
	}
	const inPackage = new Set(full);
	if (!pins.every((pin) => inPackage.has(pin))) {
		return null;
	}
	const atPin = new Map(pins.map((pin, index) => [pin, index] as const));
	const positions: number[] = [];
	for (const number of numbers) {
		const position = atPin.get(number);
		if (position === undefined) {
			return null;
		}
		positions.push(position);
	}
	return positions;
}

/**
 * Whether this device attempts a pin-number binding it cannot have: fully numbered with
 * the entry's length, but not a bijection onto the entry's stated table.
 *
 * `packagePinBinding` answers null for this case among others (no table, not numbered, wrong
 * length); this names the one case where null means disagreement rather than absence, so the
 * caller refuses by name instead of guessing positionally. A document that numbers every pin
 * has committed to the package numbering the entry states, and a non-agreeing numbering --
 * duplicated or missing pins, or (for a subset entry) a pin outside the stated package --
 * is that commitment disagreeing, not a declaration order the positional fallback may read.
 */
export function attemptsPinBinding(
	model: Extract<PartModel, { kind: "sections" | "sections-core" }>,
	identity: DeviceIdentity,
): boolean {
	const stated = model.packagePinNumbers;
	if (stated === undefined) {
		return false;
	}
	if (
		!identity.terminalRoles.every((role) => role === null) ||
		!identity.terminalPinNumbers.every((pin) => pin !== null)
	) {
		return false;
	}
	if (stated.packagePins !== undefined) {
		return true;
	}
	return (
		stated.numbers.length === model.pinout.length &&
		identity.terminalRoles.length === stated.numbers.length &&
		identity.terminalPinNumbers.length === stated.numbers.length
	);
}

/**
 * Loud at load when a `sections` entry's stated package pin numbers are not a whole-digit
 * bijection as long as its pinout, or name no maker table: a duplicated, missing, or
 * non-numeric pin in the table would bind packages wrongly rather than refuse them, so a bad
 * table throws here instead of shipping. A stated `packagePins` set must itself be
 * whole-digit and distinct, and must contain every signal pin the table names.
 */
export function validatePackagePinNumbers(entries: readonly PartEntry[]): void {
	for (const entry of entries) {
		const model = entry.model;
		if (model.kind !== "sections" && model.kind !== "sections-core") {
			continue;
		}
		const stated = model.packagePinNumbers;
		if (stated === undefined) {
			continue;
		}
		const label = entry.partIds[0] ?? entry.declaredTypes[0] ?? "<unnamed>";
		if (
			stated.numbers.length !== model.pinout.length ||
			!stated.numbers.every((number) => /^\d+$/u.test(number)) ||
			new Set(stated.numbers).size !== stated.numbers.length
		) {
			throw new Error(
				`${label}: package pin numbers must be whole-digit and one per pinout position, ` +
					`saw [${stated.numbers.join(", ")}] against a ${model.pinout.length}-position pinout`,
			);
		}
		if (stated.source.trim() === "") {
			throw new Error(
				`${label}: package pin numbers state no maker table -- a pin table without a source is refused`,
			);
		}
		if (stated.packagePins !== undefined) {
			if (
				!stated.packagePins.every((number) => /^\d+$/u.test(number)) ||
				new Set(stated.packagePins).size !== stated.packagePins.length
			) {
				throw new Error(
					`${label}: package pin set must be whole-digit and distinct, ` +
						`saw [${stated.packagePins.join(", ")}]`,
				);
			}
			const inPackage = new Set(stated.packagePins);
			if (!stated.numbers.every((number) => inPackage.has(number))) {
				throw new Error(
					`${label}: package pin numbers name a signal pin outside the stated package set ` +
						`[${stated.packagePins.join(", ")}], saw [${stated.numbers.join(", ")}]`,
				);
			}
		}
	}
}

import type { FirmwareEvidence } from "./firmware-class";
import type { TerminalProfile } from "./terminal-role";
import type { ProxyDeclaration } from "./proxy-declaration";

/**
 * One provisional parameter an entry's law carries: the registry parameter name and
 * the `community` source URL its value was taken from.
 *
 * Stamped by the `registry-data` builders (`bjtLawEntry`, `diodeLawEntry`,
 * `fetLawEntry`, the op-amp gain-bandwidth and output-swing passes) from the record's
 * `community`-basis parameters, so the compiler can name every device that runs on a
 * provisional value without importing any part data. Absent or empty means the entry
 * carries no provisional value.
 */
export type ProvisionalParam = {
	/** The registry parameter name, e.g. `saturationCurrent`. */
	readonly name: string;
	/** The community source URL the value was taken from. */
	readonly url: string;
};

export type PartEntry = {
	/** Matched whole and case-folded against a device's part number. */
	readonly partIds: readonly string[];
	/** Matched whole against the source's closed type vocabulary. */
	readonly declaredTypes: readonly string[];
	/**
	 * Required terminal role tokens. Every group must be satisfied by at least one
	 * alias, compared as whole tokens. Empty means this part has no pinout signature.
	 */
	readonly terminalRoleGroups: readonly (readonly string[])[];
	readonly model: PartModel;
	/**
	 * The junction's semiconductor material, carried from the record's own cited
	 * `material` (see `PartDataEntry`): `silicon`, `germanium` or `schottky`.
	 * Read by the ambient-temperature fold for the exact part id, the same rung the
	 * law refinement uses. Absent means the record states none and the compile runs
	 * the silicon bandgap, recording the default (`material-default-silicon`).
	 */
	readonly material?: JunctionMaterial;
	/**
	 * **Present when this entry's model is a STAND-IN for a part it is not.** Required for any
	 * macro binding a part whose packets declare its behaviour unavailable, and read by
	 * `report-record-behaviour.ts`: a firmware-blocked part that executes a macro is a fidelity
	 * overclaim **unless** the binding declares itself a proxy and says what it fails to
	 * reproduce. Absent means the entry asserts it models the part.
	 */
	readonly proxy?: ProxyDeclaration;
	/**
	 * **Provisional parameters this entry's law carries.** Each names a registry
	 * parameter whose value came from a `community` source, with that source's URL.
	 * See `ProvisionalParam`. Absent or empty means the entry carries no provisional
	 * value, and nothing about the entry changes: the law stamps exactly as before.
	 */
	readonly provisionalParams?: readonly ProvisionalParam[];
	/**
	 * **The registry parameters the source record states, by schema name.** The wave-1
	 * builders gap-fill every law field a record leaves out with the class default the
	 * unregistered path stamps, so the law alone cannot say which numbers a source supplied:
	 * `2SC1815` states `forwardBeta` only and its `saturationCurrent` is the bjt class
	 * default, repeated by value. This names the ones a source did state, so a warning about
	 * defaults can tell a registered value from a gap-fill.
	 *
	 * Absent means the entry's author stated the whole law (a hand-built entry, a fixture),
	 * and every field counts as stated. Present, it is exhaustive: a name not listed is a
	 * gap-fill. Provisional (`community`) parameters are listed, since they are stated; the
	 * provisional warning names them separately.
	 */
	readonly citedParams?: readonly string[];
	/**
	 * **Whether this chip's behaviour comes from a program — typed, with positive evidence.**
	 * Absent means `undetermined`, which is **not** a scope boundary. See `firmware-class.ts`: the
	 * compiler's current operative test reads the packet's *record* rather than the chip, so a
	 * failed dump search becomes "this contains firmware" with nothing demonstrating it.
	 */
	readonly firmware?: FirmwareEvidence;
	/**
	 * **The whole package's own supply current at no load, in amps, from its datasheet.**
	 *
	 * An `ideal-opamp` takes its rails as numbers and a clock driver's phases are ideal sources, so
	 * without this no IC draws anything from the supply: `boss-ce-2`'s battery read 2.7 mA against
	 * the 9 mA its service notes print, the missing ~6 mA being its 4558, TL022 and MN3101.
	 * `device-laws.ts` lowers it as a conductance across the package's supply pins, sized at the
	 * pedal's own rail span, so the draw is right at the rail the pedal runs on. A device that
	 * declares one section of a multi-section package draws that section's share.
	 *
	 * Absent means no datasheet figure is recorded, and the part draws nothing, as before.
	 */
	readonly quiescentSupplyAmps?: number;
	/**
	 * **A charge pump's fixed open-circuit shortfall below ideal inversion, in volts,
	 * from its datasheet.**
	 *
	 * Present only on single-section `voltage-source` entries that model a
	 * switched-capacitor inverter: the derived rail is
	 * `-(inputVolts) - sign * chargePumpLossVolts` with the section law's `sourceOhms`
	 * carrying the load-dependent drop (see `pumpDerivation` in `device-laws.ts`).
	 * The CMOS 7660 family prints ~99.9% open-circuit conversion efficiency and so
	 * carries 0; the LT1054 prints a loss table (0.35 V TYP at 10 mA, TI SLVS033G p5)
	 * and carries that. Absent means the entry is not a pump model and the derivation
	 * never reads it.
	 */
	readonly chargePumpLossVolts?: number;
	/**
	 * **The output impedance a charge pump's datasheet prints for its positive-voltage
	 * doubler, in ohms.**
	 *
	 * Present only where the family's own datasheet states one at a printed condition, and
	 * it is what makes the doubler derivation apply at all: a family with no printed figure
	 * gets no rule, rather than borrowing the inverter's slope. The reservoir then sits at
	 * `2 x VIN - VF(DA) - VF(DB)` in series with this resistance (see `pumpDerivation` in
	 * `device-laws.ts`). The 7660 family prints "approximately 60 ohm" for `V+ = 5 V` and
	 * `IOUT = 10 mA` (Renesas FN3179 p10, FN3072 p10). Absent means the entry's family has no
	 * doubler figure, and the derivation never reads it.
	 */
	readonly chargePumpDoublerSourceOhms?: number;
	/**
	 * **What each terminal IS, with per-terminal evidence.** Absent means `unpopulated`, which is a
	 * correct state rather than a gap: a consumer that needs audio terminals must fall back to
	 * bridging everything and **report its result as an upper bound**.
	 */
	readonly terminalProfile?: TerminalProfile;
	/**
	 * **Which other parts this entry's model ACCOUNTS FOR.** Canonical part ids of devices whose
	 * behaviour is inside this model's abstraction, so a consumer can move them out of an engine-gap
	 * count **with evidence** rather than by a packet-level guess.
	 *
	 * **This is the third instance of one defect.** A macro block carries `kind id modelId
	 * parameters audioIn audioOut parameter modulation clockControl` and **no way to say what it
	 * stands for** — so whoever bound `RDD63H101` to a bucket-brigade had nowhere to write *"and
	 * this also accounts for the three DRAMs and the ladder"*, exactly as whoever wrote
	 * `undisclosed-roland-boss-dsp` had nowhere to write *"this part has no name"*, and exactly as
	 * `open` stood in for five different claims. **Prose in an identity field, a catch-all value,
	 * and a macro that cannot name its scope: three coping strategies, one missing field each.**
	 *
	 * **Deliberately on the ENTRY rather than inside `proxy`**, because subsumption and
	 * approximation are independent: `M50195` is a legitimate model of a fixed-function chip — not
	 * a proxy at all — and it still subsumes the `4164` DRAM it addresses.
	 *
	 * **WITHDRAWN ON ITS FIRST DAY, and that is the field working.** Two entries declared
	 * `subsumes` on 2026-09-11 -- `RDD63H101` claiming three DRAMs and an R2R ladder, `M50195P`
	 * claiming a `4164` -- and all nine claims passed the structural check (12-14 shared nodes) and
	 * then **all nine collapsed under the parameter mutant**. `stages: 1024` is a catalog constant
	 * and `delaySeconds` comes from the owner's own `DelayMs`; neither moves when the subsumed
	 * device's part is changed. The macros are not parameterised by what they claimed to account
	 * for, so the claims were decorative. **A shared bus looks identical either way, which is
	 * exactly what the structural check cannot see.**
	 *
	 * **The field stays; the claims go.** Any future `subsumes` entry must pass
	 * `scripts/report-subsumption-mutant.ts`: mutate the subsumed device's spec and the claiming
	 * macro's parameters must move. **THE DERIVATION IS THE EVIDENCE** -- a subsumption claim that
	 * cannot name which macro parameter the subsumed device determines is as empty as a device
	 * parameter with no source citation, which the triode registry already knows how to carry.
	 */
	readonly subsumes?: readonly string[];
	/**
	 * **Claims that were MADE and REFUTED, kept rather than erased.** "Declared and refuted" is a
	 * different failure from "the record said nothing", and a census that collapses them loses the
	 * distinction between a packet that never spoke and one that spoke and was wrong.
	 */
	readonly subsumesRefuted?: readonly {
		readonly parts: readonly string[];
		readonly refutedBy: string;
		readonly on: string;
	}[];
	/**
	 * **This part is a data converter, and what its full scale is.** Read by `converter-scale.ts`:
	 * a program runs in volts, so a DSP between an ADC and a DAC is unity only if the two full
	 * scales are equal. The real gain is `dac / adc`, and it is a fact about the two parts, not
	 * something a document should have to declare.
	 */
	readonly converter?: ConverterDeclaration;
};

/**
 * A converter's full scale, cited. `fullScaleVoltsPeakToPeak` is null when no datasheet was
 * obtained, and `basis` then says what was searched: an unknown full scale is a named gap, never
 * a guessed number.
 */
export type ConverterDeclaration = {
	readonly direction: "adc" | "dac";
	readonly fullScaleVoltsPeakToPeak: number | null;
	readonly basis: string;
};

export type PartRegistry = {
	readonly entries: readonly PartEntry[];
};

export const emptyRegistry: PartRegistry = { entries: [] };

/**
 * **A RECORDED READ SET: which part entries a macro's parameter computation actually consulted.**
 *
 * `subsumes` claims that a macro accounts for another device. The mutant tests that claim by
 * changing the device and watching the parameters move — which can fail vacuously if the mutation
 * breaks the packet, as it did on its first run. **This is the cheaper primary check and it cannot
 * fail that way**: if the packet does not compile there is no read set at all, so the verdict is
 * INVALID rather than HOLD.
 *
 * **It is a recorded read, not source analysis.** Parsing our own code to decide what it consults
 * is brittle and rots; wrapping the accessor is exact. And the read set is reusable — it answers
 * *"what does this macro's behaviour actually depend on"* for every macro, not only those carrying
 * a claim.
 */
let activeReadSet: Set<string> | null = null;
const recordedReadSets = new Map<string, Set<string>>();

/** Run `fn` with registry reads recorded against `owner`. Nesting is honoured; the outer set wins. */
export function withRecordedReads<T>(owner: string, fn: () => T): T {
	const previous = activeReadSet;
	const mine = recordedReadSets.get(owner) ?? new Set<string>();
	recordedReadSets.set(owner, mine);
	activeReadSet = mine;
	try {
		return fn();
	} finally {
		activeReadSet = previous;
	}
}

/** What each owner consulted. Keyed by the owner string passed to `withRecordedReads`. */
export function recordedReads(): ReadonlyMap<string, ReadonlySet<string>> {
	return recordedReadSets;
}

/** Forget everything recorded so far. Callers that measure one packet at a time need this. */
export function clearRecordedReads(): void {
	recordedReadSets.clear();
}

export function registryEntryFor(
	registry: PartRegistry,
	identity: PartIdentity,
	terminalCount?: number,
): PartEntry | null {
	if (!identity?.partId) {
		return null;
	}
	// Instrumentation only -- no behaviour change. The returned entry is recorded against
	// whichever owner is currently bracketing this call.
	activeReadSet?.add(foldPartId(identity.partId));
	const entries = registry?.entries ?? [];
	if (terminalCount !== undefined) {
		for (const entry of entries) {
			if (
				(entry.partIds ?? []).some(
					(id) => foldPartId(id) === foldPartId(identity.partId),
				) &&
				(entry.model.kind !== "sections" &&
					entry.model.kind !== "sections-core" ||
					entry.model.pinout.length === terminalCount ||
					(entry.terminalRoleGroups?.length > 0 &&
						entry.terminalRoleGroups.length === terminalCount))
			) {
				return entry;
			}
			if (
				(entry.declaredTypes ?? []).some(
					(type) => foldToken(type) === foldToken(identity.partId),
				) &&
				(entry.model.kind !== "sections" &&
					entry.model.kind !== "sections-core" ||
					entry.model.pinout.length === terminalCount ||
					(entry.terminalRoleGroups?.length > 0 &&
						entry.terminalRoleGroups.length === terminalCount))
			) {
				return entry;
			}
		}
	}
	for (const entry of entries) {
		if (
			(entry.partIds ?? []).some(
				(id) => foldPartId(id) === foldPartId(identity.partId),
			)
		) {
			return entry;
		}
		if (
			(entry.declaredTypes ?? []).some(
				(type) => foldToken(type) === foldToken(identity.partId),
			)
		) {
			return entry;
		}
	}
	return null;
}

export function registryModelFor(
	registry: PartRegistry,
	identity: PartIdentity,
	terminalCount?: number,
): PartModel | null {
	const entry = registryEntryFor(registry, identity, terminalCount);
	return entry === null ? null : entry.model;
}

/** Part numbers compare ignoring case and separators: `MN-3007` is `mn3007`. */
export function foldPartId(value: string | undefined | null): string {
	return (value ?? "").toLowerCase().replace(/[^a-z0-9]/gu, "");
}

/** Typed vocabulary values compare ignoring case and whitespace, keeping structure. */
export function foldToken(value: string | undefined | null): string {
	return (value ?? "")
		.trim()
		.toLowerCase()
		.replace(/[\s_-]+/gu, "");
}

/**
 * The law a registered part supplies for a device whose class already names its law kind.
 *
 * This is rung 1 of `identify.ts`'s evidence ladder and **only** rung 1: an exact manufacturer
 * part number, compared whole and case-folded. The other two rungs are deliberately unreachable
 * here.
 *
 * - **Declared type is not consulted.** `Circuit.Pentode` is a *class*, and resolving a class to
 *   one part's model would claim every pentode in the corpus is an EL84 — the same reason
 *   `part-catalog.ts` leaves `declaredTypes` empty for op-amps.
 * - **Pinout signature is not consulted.** Every pentode has the same electrodes, so a pinout
 *   match cannot tell an EL84 from a KT66. That is exactly the case where a wrong identity is
 *   worse than none.
 *
 * `lawKind` must match the law the device's class already implies, so an entry can only refine
 * the law that class was going to get. A triode cannot be handed a pentode's fit by a catalog
 * typo; it falls back instead.
 *
 * Returns `null` when nothing matches, which is a correct and expected answer — the caller keeps
 * its device-class default. See `findGenericTubeFits`, which reports every such fallback, because
 * a silent one is what let every amp in the corpus run a 6V6 fit.
 */
export function registryLawFor(
	registry: PartRegistry,
	partNumber: string | null,
	lawKind: DeviceLaw["kind"],
): DeviceLaw | null {
	if (partNumber === null) {
		return null;
	}
	const folded = foldPartId(partNumber);
	for (const entry of registry.entries) {
		if (!entry.partIds.some((id) => foldPartId(id) === folded)) {
			continue;
		}
		if (entry.model.kind === "law" && entry.model.law.kind === lawKind) {
			return entry.model.law;
		}
	}
	return null;
}

/** A part's printed output swing, as the registry states it. See `DeviceLaw` `outputSwingDropHighVolts`. */
export type OpampOutputSwing = {
	readonly highVolts: number;
	readonly lowVolts: number;
	readonly printed: NonNullable<Extract<DeviceLaw, { kind: "ideal-opamp" }>["outputSwingPrinted"]>;
};

/**
 * The output-swing pair, with the condition it was printed at, from an `ideal-opamp` law, or `null`
 * when the law states none. **Both of the pair or neither, and the printed condition exactly when the
 * pair is**: a law that states a half, or a pair with no condition, or a condition with no pair, is a
 * table error and throws, naming the part. Nothing here guesses a missing side from the other.
 */
export function opampOutputSwingOf(
	law: Extract<DeviceLaw, { kind: "ideal-opamp" }>,
	partId: string,
): OpampOutputSwing | null {
	const high = law.outputSwingDropHighVolts;
	const low = law.outputSwingDropLowVolts;
	const printed = law.outputSwingPrinted;
	if (high === undefined && low === undefined && printed === undefined) {
		return null;
	}
	if (high === undefined || low === undefined || printed === undefined) {
		throw new Error(
			`${partId}: an op-amp output swing is a pair with its printed condition, both sides and the condition or none ` +
				`(outputSwingDropHighVolts ${String(high)}, outputSwingDropLowVolts ${String(low)}, outputSwingPrinted ${printed === undefined ? "absent" : "present"})`,
		);
	}
	const finitePositive = (value: number) => Number.isFinite(value) && value > 0;
	if (
		!finitePositive(high) ||
		!finitePositive(low) ||
		!finitePositive(printed.supplyVolts) ||
		!finitePositive(printed.loadOhms) ||
		(printed.translation !== "constant" && printed.translation !== "proportional")
	) {
		throw new Error(
			`${partId}: an op-amp output swing needs finite positive drops, supply and load and a translation of "constant" or "proportional"`,
		);
	}
	return { highVolts: high, lowVolts: low, printed };
}

/**
 * How far a part's output stops short of each supply rail, as its datasheet prints it, from the
 * registry entry that names it by exact folded part id, or `null` when the part is not in the registry
 * or its entry states none (the rails are then used as they are). Read from either an `ideal-opamp` law
 * entry or the first section of a `sections` entry, because a declared `opamp` device never reaches the
 * section lowering. Throws on a half-stated pair (`opampOutputSwingOf`).
 */
export function registryOpampSwing(
	registry: PartRegistry,
	partNumber: string | null,
): OpampOutputSwing | null {
	if (partNumber === null) {
		return null;
	}
	const folded = foldPartId(partNumber);
	for (const entry of registry.entries) {
		if (!entry.partIds.some((id) => foldPartId(id) === folded)) {
			continue;
		}
		const law =
			entry.model.kind === "law"
				? entry.model.law
				: entry.model.kind === "sections"
					? entry.model.sections[0]?.law
					: undefined;
		if (law !== undefined && law.kind === "ideal-opamp") {
			return opampOutputSwingOf(law, partNumber);
		}
	}
	return null;
}

/** The nominal input bias current a part's cited datasheet row and cited input-stage direction give. */
export type OpampInputBias = {
	/** Signed amperes into the plus pin (positive: from the external circuit into the pin). */
	readonly plusAmps: number;
	/** Signed amperes into the minus pin; the datasheet states one average figure, so it equals `plusAmps`. */
	readonly minusAmps: number;
};

/**
 * The nominal input bias current of a part, from the registry entry that names it by exact part
 * id, or `null` when the part is not in the registry or its entry states none (no TYP row, or a
 * datasheet that prints no stated direction). Read the same way as `registryOpampGainBandwidth`
 * -- from an `ideal-opamp` law entry or the first section of a `sections` entry -- and for the same
 * reason: a declared `opamp` device never reaches the section lowering, so this is the only door
 * through which the catalog's figure reaches it.
 *
 * `null` is an answer, not a failure: the caller lowers a stamp without the field, which both
 * consoles run as no bias current. Whole folded id only; no prefix, substring or family rule.
 */
export function registryOpampInputBias(
	registry: PartRegistry,
	partNumber: string | null,
): OpampInputBias | null {
	if (partNumber === null) {
		return null;
	}
	const folded = foldPartId(partNumber);
	for (const entry of registry.entries) {
		if (!entry.partIds.some((id) => foldPartId(id) === folded)) {
			continue;
		}
		const law =
			entry.model.kind === "law"
				? entry.model.law
				: entry.model.kind === "sections"
					? entry.model.sections[0]?.law
					: undefined;
		if (law !== undefined && law.kind === "ideal-opamp") {
			if (law.inputBiasPlusAmps === undefined || law.inputBiasMinusAmps === undefined) {
				return null;
			}
			return { plusAmps: law.inputBiasPlusAmps, minusAmps: law.inputBiasMinusAmps };
		}
	}
	return null;
}

/**
 * The gain-bandwidth product, in hertz, that a part's datasheet states, from the registry entry
 * that names it by exact part id, or `null` when the part is not in the registry or its entry states
 * none. Read the same way as `registryOpampSwing` -- from an `ideal-opamp` law entry or the first
 * section of a `sections` entry -- and for the same reason: a declared `opamp` device never reaches
 * the section lowering, so this is the only door through which the catalog's figure reaches it.
 *
 * `null` is an answer, not a failure: the caller then has no part fact, and lowers a `null` stamp
 * that the consoles run on their class default and the compiler names in a warning. Whole folded id
 * only (`foldPartId`); there is no prefix, substring or family rule on this path.
 */
export function registryOpampGainBandwidth(
	registry: PartRegistry,
	partNumber: string | null,
): number | null {
	if (partNumber === null) {
		return null;
	}
	const folded = foldPartId(partNumber);
	for (const entry of registry.entries) {
		if (!entry.partIds.some((id) => foldPartId(id) === folded)) {
			continue;
		}
		const law =
			entry.model.kind === "law"
				? entry.model.law
				: entry.model.kind === "sections"
					? entry.model.sections[0]?.law
					: undefined;
		if (law !== undefined && law.kind === "ideal-opamp") {
			return law.gainBandwidthHz ?? null;
		}
	}
	return null;
}
