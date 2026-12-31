// Compiler-owned types. Nothing here is imported from the old spine.
//
// The central design property: **geometry and prose are not representable**. There is
// no origin, rotation, x/y, name, Description or Role in any type below, so no stage
// can read one. Evidence discipline is enforced by the shapes, not by review.
//
// The one exception is `DeviceIdentity`, which carries the closed evidence a part can
// be recognised by. Only stage 2 (identify) may read it; it is nested rather than
// inline so that "who is allowed to look at this" is visible at a glance.

import type { JunctionMaterial } from "./registry-data/schema";

/** Electrical node. 0 is always ground. */
export type NodeId = number;

export const GROUND: NodeId = 0;

export type DeviceId = string;
export type ControlId = string;

/**
 * What a device is electrically. Derived from the source's typed component kind, never
 * from a name. For everything except `ic`, the constitutive law follows from this plus
 * parameters, so no identification is required.
 */
export type DeviceKind =
	| "resistor"
	| "capacitor"
	| "inductor"
	| "diode"
	| "potentiometer"
	/** Two-terminal variable resistor. Not a pot: one element, not two halves. */
	| "rheostat"
	/**
	 * An NTC thermistor disc: a temperature-dependent resistor. Two terminals,
	 * polarity-free, the same terminal roles as a resistor. Lowers to a
	 * conductance folded at the ambient temperature (no self-heating).
	 */
	| "thermistor"
	| "opamp"
	| "bjt"
	| "jfet"
	| "mosfet"
	/**
	 * A vacuum triode. Grid, cathode and plate — three terminals like a BJT and a
	 * fundamentally different law: no junction, no exponential, and plate current in one
	 * direction only.
	 */
	| "triode"
	/**
	 * A vacuum pentode or beam tetrode. The triode's three electrodes plus a **screen**,
	 * which is what sets the cathode current and makes the plate characteristic flat. 42 of
	 * the corpus's 56 declare exactly `plate, grid, screen, cathode`.
	 */
	| "pentode"
	/**
	 * A vacuum rectifier: plates and one cathode, no grid, and current in one direction only
	 * by the physics rather than by a junction. Every instance in the amp corpus is a **dual**
	 * diode — two plates sharing a directly heated cathode — which is one component and two
	 * elements.
	 */
	| "tube-diode"
	| "transformer"
	| "voltage-source"
	| "jack"
	| "ground"
	| "rail"
	| "switch"
	| "ic"
	| "ota"
	| "inverter"
	| "nand-gate"
	| "clock-driver"
	| "optocoupler"
	| "logic-divider"
	| "d-flip-flop"
	| "analog-switch"
	| "compandor"
	| "bbd"
	| "comparator"
	| "power-amp";

/**
 * Evidence a part can be recognised by, in the order stage 2 consults it.
 *
 * **`partNumber` and `declaredType` are stage 2's alone.** They answer "what is this
 * thing", and a later stage reading them would be deciding behaviour from identity.
 * Everything downstream sees a resolved identity or a refusal, never that evidence.
 *
 * `terminalRoles` is different and is deliberately shared with stage 5, which reads it
 * to tell a diode's anode from its cathode, a pot's wiper from its ends, an op-amp's
 * inverting input, and a supply's polarity. That is not identification: it is which of a
 * device's own terminals is which, it is a whole-token comparison against a closed set,
 * and reading it by position instead is what silently inverted rails, exchanged
 * transistor terminals and shorted pot tracks to ground. An earlier version of this
 * comment said stage 2 only, which the code has never done.
 */
export type DeviceIdentity = {
	/** Manufacturer part number as authored, compared whole and case-folded. */
	readonly partNumber: string | null;
	/** A value from the source's closed type vocabulary, e.g. `Circuit.DelayMemoryChip`. */
	readonly declaredType: string | null;
	/**
	 * Terminal role tokens, in terminal order. Compared as whole tokens against a
	 * closed alias list, never by substring. `null` where a terminal is bare-numbered.
	 */
	readonly terminalRoles: readonly (string | null)[];
	/**
	 * The `role` each terminal **declares**, as core parsed it, or null where it declares none.
	 *
	 * Distinct from `terminalRoles`, which is the folded *name* token. A name is the pin's
	 * identity and a role is what the electrode does; conflating them is what made every stage
	 * carry a spelling table. Prefer this: it is the source's own statement, needs no vocabulary
	 * to interpret, and cannot be ambiguous.
	 *
	 * Null throughout for a document written before `role` existed, which is why the resolvers
	 * keep their declaration-order fallback.
	 */
	readonly declaredTerminalRoles: readonly (string | null)[];
	/**
	 * The terminal's package pin number, or null where its name is not one.
	 *
	 * The raw terminal *name* when it is a whole digit string (`"1"`..`"28"`), else null.
	 * This is not a name reading: no substring, no fold, no role inference -- a digit string
	 * is a package position designator, the same ontological class as a node id, and only a
	 * whole-value match counts. `"pin1"` and `"1OUT"` are not pin numbers (null here); their
	 * role tokens stay the only reading of them.
	 *
	 * Read solely by the registry `sections` pin binding, and only when every terminal of the
	 * device carries one: a fully numbered package against an entry that states its own pin
	 * numbers binds by pin, absolutely, instead of by declaration order.
	 */
	readonly terminalPinNumbers: readonly (string | null)[];
	/**
	 * The coupled coils this component **declares**, as terminal indices in coil order, or null
	 * where it declares none.
	 *
	 * A transformer's terminals belong to coils and the format used not to say which, so this
	 * stage reconstructed the grouping from terminal spellings -- a 110-entry table that covered
	 * the corpus because it was written from it, one packet at a time. `@vessel-dsp/core@0.6.35`
	 * makes the grouping a declaration, so it is read.
	 *
	 * Order is coil order: the ends are the terminals whose own role is `winding`, and a tap sits
	 * physically where the list puts it. That is the fact no spelling could carry --
	 * `secondary_4`/`secondary_8`/`secondary_16` are ordered by their names only by luck.
	 */
	readonly declaredWindings: readonly DeclaredWinding[] | null;
};

/** One declared coil: its role, its optional name, and its terminals in coil order. */
export type DeclaredWinding = Readonly<{
	role: string;
	id: string | null;
	terminalIndices: readonly number[];
	/**
	 * The index, within `terminalIndices`, of the coil's reference tap -- the terminal declaring
	 * `windingCenterTap` -- or null where it declares none.
	 *
	 * A centre tap and an output tap are the same shape and different circuits: about a centre
	 * tap both halves of the coil are live at once, which is what makes a full-wave rectifier
	 * full-wave, while output taps are alternatives of which a selector makes one live. Nothing
	 * this stage can compute separates them, so `@vessel-dsp/core@0.6.36` splits the role and
	 * this is the read.
	 */
	centerTapAt: number | null;
	/**
	 * This coil's rated AC voltage in volts RMS, or null where the source states none.
	 *
	 * Replaced eight component-property spellings folding to five winding classes. A property
	 * keyed on a class holds one value per class, so `orange-rockerverb`'s two filament coils
	 * collapsed into a single `voltsFilament` and its 3.15-0-3.15 V winding was driven at 6 V per
	 * half. Per the coil, per the source (`@vessel-dsp/core@0.6.37`).
	 *
	 * **Per half where the coil declares a centre tap**, end to end otherwise -- the convention a
	 * transformer is printed by, made unambiguous by the declared tap.
	 */
	voltageRmsVolts: number | null;
	/**
	 * Rated impedances, each with the two terminal indices it is rated across.
	 *
	 * The pair is carried because transformers are not rated by one convention: a primary is
	 * printed plate-to-plate, across its centre tap, and a secondary from its common to each tap.
	 * A coil may carry several -- `orange-rockerverb`'s output secondary rates two taps that are
	 * loaded at the same time.
	 */
	readonly impedances: readonly DeclaredWindingImpedance[];
}>;

/** One rated impedance of a coil: the terminal indices it spans, and the value in ohms. */
export type DeclaredWindingImpedance = Readonly<{
	across: readonly [number, number];
	ohms: number;
}>;

/**
 * An explicit device-parameter override block, as declared in a component's `properties`
 * under the `DeviceOverride` key (stage 2).
 *
 * A `.vdsp` NAMES the part; the registry holds its parameters. This block states measured
 * values that replace registry values for this device (`kind: "measured"`), or the full
 * parameter set for a part the registry does not have (`kind: "custom"`). Parameter names
 * are the part's own class-schema names (`CLASS_PARAM_SCHEMAS`), values are plain SI numbers
 * with one value per parameter.
 *
 * An optional `material` key (`JunctionMaterial`: `"silicon" | "germanium" | "schottky"`)
 * states the semiconductor junction material for the ambient-temperature fold on classes
 * whose law `foldAmbientTemperature` scales (`bjt`, `diode`, `zener`; refused on `led` and
 * non-junction classes). When present it takes precedence over the registry entry's material
 * and suppresses `material-default-silicon` for that device. Parsed and validated by
 * `readDeviceOverride` in `netlist.ts`; this type is the validated shape that
 * `device.parameters` merging, the ambient-temperature fold, and the
 * `registry-override-applied` notice read.
 */
export type DeviceOverrideParameter = Readonly<{
	/** A class-schema parameter name (checked against the part's class schema). */
	readonly name: string;
	/** The single SI number the engine uses. */
	readonly value: number;
}>;

export type DeviceOverrideKind = "measured" | "custom";

export type DeviceOverrideProvenance = Readonly<{
	readonly kind: DeviceOverrideKind;
	/** What was measured, or which document the numbers come from. */
	readonly source: string;
	/** Instrument/procedure for `measured`; why the registry lacks the part for `custom`. */
	readonly method: string;
	/** Sitting date, ISO YYYY-MM-DD. */
	readonly date: string;
	/** A named person or organisation. */
	readonly by: string;
	/** Optional supply, temperature, current. */
	readonly conditions?: string;
}>;

export type DeviceOverride = Readonly<{
	readonly provenance: DeviceOverrideProvenance;
	/** Optional junction material for the ambient-temperature fold (`bjt`, `diode`, `zener` only). */
	readonly material?: JunctionMaterial;
	/** A list (not a mapping) so a duplicate name stays detectable. */
	readonly parameters: readonly DeviceOverrideParameter[];
}>;

export type Device = {
	readonly id: DeviceId;
	readonly kind: DeviceKind;
	/** Node per terminal, in terminal order. Terminal index is the port index. */
	readonly nodes: readonly NodeId[];
	/** Parameters in SI base units. `10k` has already become `10000`. */
	readonly parameters: Readonly<Record<string, number>>;
	/** Set when a control varies this device's parameters. */
	readonly control: ControlId | null;
	readonly identity: DeviceIdentity;
	readonly isLed?: boolean;
	/**
	 * The component's stated `Color` property verbatim, on a `kind: led` device only,
	 * or null where none is stated. Carried raw and validated where it is used
	 * (`device-laws.ts` diode case): a closed-vocabulary word keys the measured
	 * colour-default law, anything else keeps the class defaults and is named by the
	 * `led-colour-unmatched` diagnostic. Never read for any other device kind, never
	 * normalised, never inferred.
	 */
	readonly ledColour?: string | null;
	/**
	 * This device's explicit parameter override, as the source declared it under
	 * `properties.DeviceOverride`, or absent where it declares none. Validated at
	 * read time (unknown names, bad provenance and `custom` rule violations refuse
	 * the pedal); the merged values already sit in `parameters`, so this carries
	 * the provenance and the per-parameter record the `registry-override-applied`
	 * notice reports.
	 */
	readonly deviceOverride?: DeviceOverride;
	/**
	 * This device's id **within its package**, when the source split the package itself.
	 *
	 * Set only by a `devices:` declaration read through core's `componentDevices`, never by a
	 * registry `sections` expansion -- those two splits must stay tellable apart, because a
	 * registry split already carries the part's law and a source split does not. What reads this
	 * is `packageDeviceParameters`, which is how a registered part's numbers reach a device its
	 * document, rather than its part entry, decided the shape of.
	 */
	readonly packageDeviceId?: string;
	/**
	 * The program **this instance** of a reprogrammable chip is running, as the source declares
	 * it, or absent where it declares none.
	 *
	 * The second resolution key. A fixed-function part is identified and the registry supplies
	 * its model, which is a lookup keyed on the part number. That key is wrong for shared
	 * silicon and the corpus says so: `TC25SC080AU-104` is a delay in `boss-dd-5`, a reverb in
	 * `boss-rv-3` and a pitch shifter in `boss-hr-2`, so one catalog entry has to hold three
	 * answers and holds none. `@vessel-dsp/core@0.8.0` makes the program a declaration on the
	 * component, so it is read from there instead.
	 *
	 * **Carried verbatim and validated where it is used.** The ops arrive as core parsed them,
	 * an op name plus an untyped bag, because the format has no opinion about a vocabulary that
	 * belongs to the runtime. Turning that into a `PrimitiveOp` is this compiler's job and its
	 * refusals name the op they could not place -- which is the console/ROM invariant applied to
	 * the source rather than to the program.
	 */
	readonly program?: DeclaredProgram;
};

/**
 * One declared op, exactly as the source wrote it: a name and an untyped bag of arguments.
 *
 * Deliberately not `PrimitiveOp`. A declaration is source text until it has been checked, and
 * typing it as the thing it hopes to become is how an unvalidated bag reaches lowering. The
 * conversion is `validateDeclaredOp`, and it refuses by name.
 */
export type DeclaredProgramOp = Readonly<{
	readonly op: string;
	readonly [key: string]: unknown;
}>;

/**
 * A declared numeric parameter with its citation.
 *
 * `source` is prose naming the document the numbers came from, following the triode registry that
 * CLAUDE.md names as the provenance template. **Its absence is a statement, not a gap**: a
 * parameter with no citation is not evidenced, so it is not set and the block makes no claim on
 * that axis. That rule is what keeps an undocumented mode out of a landing by construction
 * rather than by anyone remembering to leave it out.
 */
/**
 * How a chip turns presses into a tempo (core 0.16.0 `ProgramTapLaw`): a run of `presses`, each
 * within `timeoutSeconds` of the last, sets the tempo to the run's mean interval; a longer gap ends
 * the run and keeps the tempo; `defaultSeconds` is the interval before any tempo is set.
 */
export type TapLaw = {
	readonly presses: number;
	readonly timeoutSeconds: number;
	readonly defaultSeconds: number | null;
};

export type DeclaredProgramParameter = Readonly<{
	readonly control?: string;
	/**
	 * How the parameter reaches its control, exactly as `DeclaredProgramRouter.read`: `node`
	 * reads the control's wiper, `scanned` reads the control itself because a chip does and the
	 * path between them is not modelled. Core 0.11.0 refuses a scanned parameter with no reader,
	 * a reader not on the board, or no control.
	 */
	readonly read: "node" | "scanned" | "tapped";
	readonly scannedBy: string | null;
	/** `tapped` only (core 0.13.0): the value is the tapped interval times this. */
	readonly ratio: number | null;
	/** `tapped` only (core 0.16.0): the firmware's tap law, where a source states one. */
	readonly tap?: TapLaw;
	readonly min: number;
	readonly max: number;
	readonly source?: string;
}>;

/** One selectable program: what the chip computes while the selector sits here. */
export type DeclaredProgramPosition = Readonly<{
	readonly id: string;
	readonly label: string | null;
	readonly ops: readonly DeclaredProgramOp[];
	/** Delay lines by name, each carrying its cited parameters. */
	readonly lines: Readonly<
		Record<string, Readonly<Record<string, DeclaredProgramParameter>>>
	>;
	/** Named parameters the ops refer to by `{ parameter: <name> }` (core 0.12.0). */
	readonly parameters: Readonly<Record<string, DeclaredProgramParameter>>;
}>;

/**
 * A component's declared program: a selector over compositions.
 *
 * **Modes are separate compositions, not a wider knob.** HOLD and REVERSE are different programs
 * rather than extreme settings of one. A single position needs no router; more than one without
 * a router is a declaration that cannot be executed, and core refuses it at parse rather than
 * silently taking the first.
 */
export type DeclaredProgramRoute = Readonly<{
	readonly position: number;
	readonly program: string;
}>;

/** How the panel chooses, as the source declares it. See `ComposedRouter` for what it becomes. */
export type DeclaredProgramRouter = Readonly<{
	readonly control: string;
	/** `node` reads the control's wiper; `scanned` reads the control itself. */
	readonly read: "node" | "scanned";
	/** The component that reads a scanned control. Core refuses a scanned router without one. */
	readonly scannedBy: string | null;
	readonly positions: number;
	readonly routes: readonly DeclaredProgramRoute[];
}>;

export type DeclaredProgram = Readonly<{
	readonly router: DeclaredProgramRouter | null;
	readonly positions: readonly DeclaredProgramPosition[];
}>;

/**
 * How a 0..1 control position maps to a fraction of a parameter's range.
 *
 * `reverse-linear` is a real track the corpus declares (`klon-centaur`,
 * `vemuram-jan-ray`, `jhs-morning-glory`) and is not the same device as
 * `reverse-logarithmic`: the track is linear, only its direction is reversed.
 *
 * `s-curve` is Alpha's W(4B) and only that: the one S-curve a vendor sheet on file prints
 * (RV16AF §2.4: 5-15 % at 90 degrees, 40-60 % at 150, 85-95 % at 210, of a 300-degree rotation).
 * Any other S-curve is `custom` in the core format until a source prints its points.
 *
 * The runtime refuses a taper outside this list rather than reading it as linear, so a program
 * naming a law a console does not implement stops at load instead of playing the wrong curve.
 */
export type TaperKind =
	| "linear"
	| "logarithmic"
	| "reverse-logarithmic"
	| "reverse-linear"
	| "s-curve";

/**
 * One measured point of a taper table: the fraction of the track at a control position.
 *
 * Both in 0..1. Positions across a table are strictly increasing from 0 to 1 inclusive;
 * fractions are monotone non-decreasing. The compiler refuses a table that is not.
 */
export type TaperTablePoint = {
	readonly position: number;
	readonly fraction: number;
};

/**
 * A measured fraction-versus-position table declared on a control's component.
 *
 * The maker's letter stays on `Control.taper`; this is the measured law, and it wins
 * wherever either runtime maps a position to a fraction. `source` cites where the
 * points were read (a session record, a datasheet section) and says so when the
 * positions came from eyeballed marks. Absent on every program whose source declares
 * no table, which is what keeps those programs byte-identical to the ones the
 * previous compiler emitted.
 */
export type TaperTable = {
	readonly points: readonly TaperTablePoint[];
	readonly source: string;
};

export type Control = {
	readonly id: ControlId;
	readonly taper: TaperKind;
	/** A declared measured law, winning over {@link Control.taper} where present. */
	readonly taperTable?: TaperTable;
	/** Position in 0..1. Units never cross this boundary. */
	readonly defaultPosition: number;
	/**
	 * Discrete position count for switches and selectors (e.g. 2 for SPST/SPDT toggle/footswitch,
	 * N for N-way rotary selector), or `null` for continuous controls (potentiometers, rheostats).
	 */
	readonly positions?: number | null;
	/**
	 * The panel role the document declares for this control, verbatim, or `null` when it
	 * declares none. A closed vocabulary compared as a whole value -- never matched by
	 * substring, and never inferred from the control's id.
	 *
	 * It exists because two devices can straddle the same timing pins with nothing electrical
	 * to separate them: `mxr-carbon-copy` puts `VR3` (the DELAY knob) and `TR3` (a 500k internal
	 * trimmer) across the identical three nodes, so resistance, span and document order all
	 * pick arbitrarily. What the pedal knows and the netlist did not carry is that one of them
	 * is declared `delay-time` and the other is not.
	 */
	readonly role?: string | null;
	/** The panel label declared in deviceInterface.controls, or null when absent. */
	readonly label?: string | null;
	/**
	 * **Derived, never declared**: the control is a contact a chip reads by its presses, so it
	 * springs back and a panel draws it as a button. True when some declared program reads it
	 * `tapped`. A user uploading a circuit is never asked to say a switch is momentary.
	 */
	readonly momentary?: boolean;
	/**
	 * Present when this control is not a panel part but a **latch a controller's firmware keeps**
	 * (`@vessel-dsp/core` 0.14.0 `ComponentController`). A rising edge of `toggledBy` flips it
	 * between 0 and 1; a program reads it as it reads a knob, and a pin the controller drives
	 * follows it. It is state, so a panel shows it rather than offering it to turn.
	 *
	 * `initial` is the declared power-on state. `defaultPosition` is where a host and every
	 * instrument start it, which differs for exactly one case: a latch toggled by a
	 * `bypass`-role footswitch starts **engaged**, as every other pedal's bypass switch does in
	 * this corpus (see `switchesClosedForPortPath`), because a measurement of a pedal is a
	 * measurement of its effect. Engaged is derived: the end of the latch that a program reading
	 * it takes as its larger gain.
	 */
	readonly latch?: { readonly toggledBy: ControlId; readonly initial: 0 | 1 };
	/** The tap law a program reads this control's presses with, where its source states one. */
	readonly tap?: TapLaw;
};

export type Ports = {
	readonly input: NodeId;
	readonly output: NodeId;
};

/**
 * One declared audio channel resolved to its jack's signal node: the component id and optional
 * panel label from `audio.inputs`/`audio.outputs`, plus the node the compiler resolved that id to.
 * Emitted on the `Netlist` only when the document declares the labelled multi-channel form; a
 * legacy document (bare `audio.input`/`audio.output`) carries none and keeps its single port.
 */
export type AudioPortChannel = {
	readonly id: string;
	readonly label?: string;
	readonly node: NodeId;
};

export type NetlistBypass =
	| { readonly declared: "none" }
	| {
			readonly declared: "switch";
			readonly switch: string;
			readonly engagedPosition?: string | number;
	  };

/**
 * A panel-declared effect-status LED resolved to its device terminals.
 *
 * Read in stage 1 from `deviceInterface.controls` entries whose typed `role` is
 * `effect-status` and typed `kind` is `led`, matched to the device by exact id only —
 * never by name or description text — and only when that device is a diode. The latch
 * detector reads this as engaged-side evidence where connectivity cannot derive one:
 * a CHECK LED is lit when the pedal is engaged, so the transistor whose collector
 * carries the LED's cathode (lit when that collector is LOW) is ON when engaged.
 */
export type EffectStatusLed = {
	/** The panel control id, exactly the LED component/device id. */
	readonly id: string;
	readonly anode: NodeId;
	readonly cathode: NodeId;
};

export type Netlist = {
	readonly nodes: readonly NodeId[];
	readonly devices: readonly Device[];
	readonly controls: readonly Control[];
	readonly ports: Ports;
	/**
	 * Ordered input channels resolved from `audio.inputs`, when the document declares the labelled
	 * multi-channel form. Absent for a legacy document (bare `audio.input`/`audio.output`), which
	 * keeps its single `ports.input` and the one input-source it has always produced.
	 */
	readonly audioInputs?: readonly AudioPortChannel[];
	/** Ordered output channels resolved from `audio.outputs`. Absent for a legacy document. */
	readonly audioOutputs?: readonly AudioPortChannel[];
	readonly bypass: NetlistBypass;
	/** What each port's own jack declares, for the chain's seam divider. `null` where absent. */
	readonly portImpedanceOhms: {
		readonly input: number | null;
		readonly output: number | null;
	};
	/**
	 * The full scale a port's own jack declares via `V0dBFS`, in volts. `null` where absent.
	 *
	 * Preferred over the bound `port-full-scale.ts` derives, because it is the source saying
	 * directly what that derivation infers -- and it is the only number at all for a preamp
	 * monitor tap, which has no output transformer to step a rail down.
	 */
	readonly portDeclaredFullScaleVolts: {
		readonly input: number | null;
		readonly output: number | null;
	};
	/**
	 * The document's own declaration that its blocks need symbolic elimination for
	 * **convergence**, not cost: the block is nonlinear and the dense-vs-sparse cost rule
	 * refuses it, yet the iterated solve does not converge on the uneliminated system.
	 *
	 * Read from the typed front-matter line `convergence-opt-in: true` (a closed-vocabulary
	 * flag compared whole, not prose -- core's interchange parser lifts a fixed allow-list
	 * of front-matter scalars and drops unknown keys, so the document's own text is read for
	 * the flag rather than a parsed field). It is an opt-in that overrides the cost veto in
	 * `shouldEliminate`, never the linear / zero-port guard.
	 */
	readonly convergenceOptIn: boolean;
	/**
	 * Panel-declared effect-status LEDs resolved to device terminals, or absent where
	 * the document declares none that resolve. Read by the latch detector; see
	 * `EffectStatusLed`. Absent (rather than empty) where unresolvable, so documents
	 * without one keep the netlist they had before this field existed.
	 */
	readonly effectStatusLeds?: readonly EffectStatusLed[];
	readonly warnings?: readonly CompileWarning[];
};

// --- stage 2 -----------------------------------------------------------------

/**
 * A resolved part identity. There is deliberately **no confidence field**: a ranked
 * guess has no consumer, and a wrong identity is worse than none because it renders a
 * plausible wrong pedal instead of refusing.
 */
export type PartIdentity = {
	readonly partId: string;
	readonly evidence: "exact-part" | "declared-type" | "pinout";
};

// --- stage 3 -----------------------------------------------------------------

/**
 * How a printed op-amp output-swing pair is carried to a pedal whose supply is not the supply it
 * was printed at (`DeviceLaw` `outputSwingPrinted`). A closed pair of words, compared whole:
 * `"constant"` applies the printed drops as printed; `"proportional"` multiplies both by the
 * op-amp's own supply span over the printed supply.
 */
export type OpampOutputSwingTranslation = "constant" | "proportional";

/** A lumped constitutive relation the solver can stamp into a matrix. */
export type DeviceLaw =
	| { readonly kind: "conductance"; readonly siemens: number }
	| {
			/** Conductance that depends on a control position, e.g. a pot. */
			readonly kind: "controlled-conductance";
			readonly control: ControlId;
			readonly taper: TaperKind;
			readonly totalOhms: number;
			/** Which side of the wiper this element is. */
			readonly side: "upper" | "lower";
			/**
			 * Declared-only end resistance: the ohms a leg keeps when the wiper is driven
			 * fully to that end, because a real wiper cannot reach the track's last
			 * millimetre. 0 means an ideal pot whose leg reaches zero.
			 *
			 * Applied so the two legs still sum to `totalOhms` exactly -- each leg is
			 * `residualOhms + share * (totalOhms - 2 * residualOhms)`, so the wiper
			 * travels between the two residuals instead of end to end. That is what makes
			 * this different from `controlled-resistance`'s `minOhms`, which is the bottom
			 * of an independent sweep with no complementary half to conserve.
			 */
			readonly residualOhms: number;
	  }
	| {
			/**
			 * A two-terminal rheostat, whose resistance sweeps `minOhms`..`maxOhms`.
			 *
			 * Deliberately not `controlled-conductance` with a third node left out. A
			 * pot's halves are complementary shares of one fixed track, so `side` is
			 * meaningful; a rheostat is one element sweeping a range, so it carries a
			 * range instead. Sharing the law would make both wrong.
			 *
			 * Both do carry an end resistance, under different names and different
			 * arithmetic: `minOhms` here is the floor of a free sweep, while a pot's
			 * `residualOhms` must be taken out of a fixed track that the other half
			 * still has to complete. An earlier version of this comment said a minimum
			 * was not meaningful for a pot, which confused those two arithmetics for the
			 * physical claim -- a real pot's wiper does stop short of the track end.
			 */
			readonly kind: "controlled-resistance";
			readonly control: ControlId;
			readonly taper: TaperKind;
			readonly minOhms: number;
			readonly maxOhms: number;
	  }
	| {
			readonly kind: "fixed-selector";
			readonly onOhms: number;
			readonly offOhms: number;
			readonly position: number;
	  }
	| {
			/**
			 * A jack's switch contact, closed in the normal playing configuration.
			 *
			 * **Engagement is a property of the port, not a control.** A switched jack's
			 * contact makes or breaks when a plug goes in, and the *sense* follows from the
			 * port's role rather than from the terminal: an input jack closes its contact
			 * when a cable is inserted (grounding the battery, powering the pedal), while a
			 * power jack breaks its contact when an adaptor is inserted (isolating the
			 * battery). Opposite engage states, and both reach the same powered
			 * configuration -- which is why the abstraction has to be the port and not a
			 * switch element with a hardcoded polarity per packet.
			 *
			 * Treating a jack as a pure interface symbol severed the battery return on 5
			 * packets, leaving the supply floating and every op-amp pinned at 0 V.
			 *
			 * The default here is the powered configuration, which both roles agree on.
			 * When ports become first-class, this moves onto the port as an engage state
			 * with a role-derived sense, and the runtime can then unplug the cable.
			 *
			 * The terminals are carried as indices because they are *derived*, not named:
			 * `device-laws` finds the contact by which end of a supply was stranded on it,
			 * and `againstIndex` is whichever terminal completes that supply's path --
			 * the jack's return for a stranded return, the remaining terminal for a
			 * stranded drive. Lowering must not re-guess them from role names: there is no
			 * closed contact-name vocabulary, and the corpus's contacts carry opposite
			 * senses under the same name.
			 */
			readonly kind: "port-engage";
			readonly contactIndex: number;
			readonly againstIndex: number;
	  }
	| {
			readonly kind: "capacitance";
			readonly farads: number;
			/**
			 * Declared-only DC leakage through the dielectric, as a parallel conductance.
			 * 0 means ideal, and ideal is the diagnostic default: at DC an open capacitor
			 * is what makes a mis-transcribed bias network show up as a floating operating
			 * point instead of rendering a plausible wrong answer. A capacitor only gets a
			 * leak when its source declares one, never from a class convention.
			 */
			readonly leakageSiemens: number;
	  }
	| {
			readonly kind: "inductance";
			readonly henries: number;
			/**
			 * Winding DC resistance, ohms. **Absent is not zero**, and the distinction is the point:
			 * every real winding has copper resistance, so zero is physically impossible rather than
			 * merely unusual. A lossless inductor in a feedback loop has unbounded Q, which is how a
			 * marginally stable real amplifier becomes an unstable simulated one.
			 *
			 * Three states, the same three-outcome rule every screen in this corpus needed: a number
			 * (stamped), `"unknown"` (the packet states the source does not give it -- reported as an
			 * unmodelled parameter, stamped as lossless), and absent (nobody has said anything --
			 * a diagnostic). There is deliberately **no default**: defaulting to zero would preserve
			 * every current number and leave all 67 corpus windings quietly wrong, which is how this
			 * arrived.
			 */
			readonly seriesResistanceOhms?: number | "unknown";
		}
	| {
			readonly kind: "diode";
			readonly saturationCurrent: number;
			readonly emissionCoefficient: number;
			readonly thermalVoltage: number;
			/**
			 * Reverse breakdown voltage in volts, or 0 for an ordinary diode.
			 *
			 * A zener's whole purpose is to conduct in reverse at a defined voltage, so without
			 * this a zener-regulated rail never clamps and floats to the supply instead. 25 of
			 * the corpus's diodes declare it, across 18 packets.
			 */
			readonly breakdownVolts: number;
			/**
			 * Series bulk resistance in ohms (Rs). Real diodes have ohmic resistance (e.g. 0.05 Ohm for
			 * power rectifiers like 1N4007, 0.5-1.0 Ohm for signal diodes like 1N4148). Solved in
			 * closed form via Lambert-W junction split with no extra matrix unknowns.
			 */
			readonly seriesResistance?: number;
			readonly isLed?: boolean;
	  }
	| {
			readonly kind: "voltage-source";
			readonly volts: number;
			/** Series source impedance in ohms. See `SUPPLY_SOURCE_OHMS` in `device-laws.ts`. */
			readonly sourceOhms: number;
	  }
	| {
			/**
			 * A sinusoidal EMF at a declared frequency: a mains inlet, a filament winding, a
			 * signal generator. The DC law above with a frequency is **not** the same device,
			 * which is why this is a separate kind rather than an optional field.
			 *
			 * The name asymmetry is historical: the DC law is `voltage-source` because it was the
			 * only one, and the two stamps it lowers to are `dc-source` and `ac-source`.
			 */
			readonly kind: "ac-source";
			/**
			 * Peak amplitude in volts, for both the runtime's `sin()` evaluation and the ngspice
			 * deck's `SIN` amplitude parameter (itself peak). The source states an RMS magnitude
			 * and a unit (`{value: 120, unit: "V"}`) — that reading is a project convention, not
			 * a prose read: the word "RMS" lives only in `raw`, which no stage may read, and
			 * mains is quoted RMS by universal convention. `device-laws.ts`'s `ac-source` branch
			 * of `voltage-source` converts the declared RMS magnitude to this peak amplitude via
			 * `AC_SOURCE_RMS_TO_PEAK`; see that branch for the full reasoning and the escape
			 * hatch for a packet that ever means peak.
			 */
			readonly amplitudeVolts: number;
			readonly frequencyHz: number;
			/** Series source impedance in ohms, exactly as the DC law carries it. */
			readonly sourceOhms: number;
	  }
	| {
			/**
			 * A switch is a conductance controlled by a 0..1 position, which is why it
			 * needs no new solver capability: it is just another controlled element.
			 * Modelling it this way keeps one document yielding one netlist, instead of
			 * compiling a separate program per switch combination.
			 */
			readonly kind: "switch";
			readonly control: ControlId;
			readonly onOhms: number;
			readonly offOhms: number;
	  }
	| {
			/**
			 * A switch with a common terminal and two or more throws, which routes
			 * rather than opens. Distinct from `switch`, whose two terminals only make
			 * or break: a selector's throws are alternatives, so the same control that
			 * closes one opens the others.
			 */
			readonly kind: "selector";
			readonly control: ControlId;
			readonly onOhms: number;
			readonly offOhms: number;
	  }
	| {
			/** Ebers-Moll, transport form. NPN or PNP by polarity. */
			readonly kind: "bjt";
			readonly polarity: "npn" | "pnp";
			readonly saturationCurrent: number;
			readonly forwardBeta: number;
			readonly reverseBeta: number;
			readonly thermalVoltage: number;
			/**
			 * Excess collector-base leakage beyond the ideal junction, in amps, or 0.
			 *
			 * This is germanium's defining electrical difference and the reason a Fuzz Face
			 * biases at all: the leakage flowing out of the base through its bias resistor is
			 * what sets the operating point, which is also why those pedals drift with
			 * temperature. Ebers-Moll's ideal reverse current is the declared saturation
			 * current, around 1 nA, and a real germanium part leaks 100 to 1000 times that.
			 */
			readonly leakageAmps: number;
	  }
	| {
			/**
			 * Shichman-Hodges, shared by JFET and MOSFET: they differ in the sign and
			 * magnitude of the threshold, not in the equations, so one law serves both
			 * rather than two nearly-identical code paths.
			 */
			readonly kind: "fet";
			readonly channel: "n" | "p";
			/** Pinch-off (JFET, negative) or threshold (enhancement MOSFET, positive). */
			readonly thresholdVolts: number;
			readonly transconductance: number;
			readonly channelLengthModulation: number;
			/**
			 * Subthreshold slope in volts (natural-log): below threshold the channel
			 * conducts `~exp(drive/subthresholdVolts)` instead of cutting dead. JFETs
			 * carry 0.07 (≈150 mV/decade, order of real junction subthreshold — an
			 * approximation validated by effect and parity, not a measured part
			 * number); MOSFETs carry 0 (insulated gate, unchanged behavior). Without
			 * it every threshold crossing is a brick wall, and a knee-biased JFET
			 * pumps audio-rate distortion alongside any sweep it produces.
			 */
			readonly subthresholdVolts: number;
			/**
			 * Gate-junction conduction, the same softplus the triode's grid uses:
			 * `Ig = gateSaturationCurrent * log1p(exp((Vacross - onset)/scale))`, with
			 * voltages already channel-signed so one law covers n and p. The runtime
			 * evaluates it at both channel ends (`Vgs` and `Vgs - Vds`) because a JFET
			 * gate meets the source and the drain.
			 *
			 * **`gateSaturationCurrent: 0` disables it, and that is the correct value for a
			 * MOSFET** — an insulated gate draws no current at any bias, which is what this
			 * law did for every FET before. A *JFET's* gate is a real PN junction, and
			 * without it the solver can park at a forward-biased `Vgs` no physical part can
			 * hold: `boss-cs-2`'s `Q2` sat at `+0.350 V` and `boss-ds-2`'s `Q15` at
			 * `+0.596 V`, both with zero gate current, which made two switch diagnoses
			 * unreadable until the junction was added.
			 *
			 * On the law rather than as runtime constants for the reason the triode's grid
			 * states: when a gate starts drawing current is a property of the device.
			 */
			readonly gateSaturationCurrent: number;
			readonly gateOnsetVolts: number;
			readonly gateScaleVolts: number;
			/**
			 * Body-diode conduction, source-to-drain: `I = bodySaturationCurrent *
			 * (exp(Vsd / (bodyEmissionCoefficient * Vt)) - 1)` with the anode at
			 * the source for an n-channel device (at the drain for p-channel, via
			 * the same channel-signed frame the gate uses). A discrete MOSFET is
			 * a four-terminal structure with its body tied to the source, so this
			 * diode is always present; a JFET has none.
			 *
			 * **Absent or zero disables it.** A JFET law carries neither field, so
			 * every JFET program stamps and renders exactly as before. A MOSFET
			 * law always carries both (registry record when it types them, else
			 * the `MOSFET_BODY_*` class defaults in `device-laws.ts`, which the
			 * `fet-law-default-parameters` warning names). On the law rather
			 * than as runtime constants for the same reason the gate terms are:
			 * when the diode starts drawing current is a property of the device.
			 */
			readonly bodySaturationCurrent?: number;
			readonly bodyEmissionCoefficient?: number;
	  }
	| {
			/**
			 * Koren's triode: `Ip = (2/kg1) * E1^ex` with
			 * `E1 = (Vpk/kp) * ln(1 + exp(kp * (1/mu + Vgk/sqrt(kvb + Vpk^2))))`.
			 *
			 * Five parameters and no part number, which is the same shape the generic BJT
			 * already has: the law is the device class, and a registry entry refines it.
			 */
			readonly kind: "triode";
			readonly mu: number;
			readonly kg1: number;
			readonly kp: number;
			readonly kvb: number;
			readonly ex: number;
			/**
			 * Grid conduction: `Ig = gridSaturationCurrent * log1p(exp((Vgk - onset)/scale))`.
			 *
			 * On the law rather than as runtime constants, because when a grid starts drawing
			 * current is a property of the tube. The runtime plan's own audit lists
			 * `OPAMP_OPEN_LOOP_GAIN` living in the engine as a defect — "a *device parameter*"
			 * — and this would be the same mistake.
			 */
			readonly gridSaturationCurrent: number;
			readonly gridOnsetVolts: number;
			readonly gridScaleVolts: number;
			/**
			 * Contact potential, added to `Vgk` inside the Koren exponent.
			 *
			 * A standard term in this model that this law omitted. It is load-bearing, not a
			 * correction: the published Koren 12AX7 set reproduces RCA's typical point to +2% with
			 * `Vct = 0.5` and to **-58%** without it. A fit made against a law that has no `Vct`
			 * must absorb it by distorting the other coefficients, which is what an `ex` of 1.0
			 * and a `kvb` of 9707 look like. `0` reproduces the previous behaviour exactly.
			 */
			readonly contactPotentialVolts: number;
	  }
	| {
			/**
			 * Koren again, but **screen-referenced**: the screen sets the cathode current and
			 * the plate only gates it, which is why a pentode's plate curves are flat where a
			 * triode's are not.
			 *
			 *   E1 = (Vsk/kp) * ln(1 + exp(kp * (1/mu + Vgk/sqrt(kvb + Vsk^2))))
			 *   Ip = (2/kg1) * E1^ex * atan(Vpk / kvb)
			 *
			 * Note `Vsk` where the triode has `Vpk`. Exactly the triode's five coefficients --
			 * `kvb` does double duty, conditioning the screen term and setting the plate knee.
			 *
			 * **`atan`, not `tanh`, and this was worth 26-34% of plate current.** The gate used to
			 * be `tanh` against a shared, invented 40 V knee, which saturates at 1.0 by ~150 V.
			 * Koren's pentode gates with `atan(Vp/Kvb)`, which reaches 1.34-1.52 at 250 V and keeps
			 * rising, and every catalogued fit was generated against it -- so `kg1` already carried
			 * that factor and `tanh` discarded it. Switching the gate moved five tubes from 26-34%
			 * low at their own datasheet point to within 1.5% for four of them, each by a factor
			 * equal to `atan(Va/kvb)` for its *own* `kvb`, which is why one shared correction could
			 * not have faked it. `scripts/check-tube-curves.ts` is the check.
			 *
			 * It is also the more physical shape: `tanh` flattens to a dead-level top, so plate
			 * resistance went to infinity and needed a `1e-12` conductance floor to keep the matrix
			 * non-singular. `atan` keeps a gentle finite slope above the knee, which is what a real
			 * pentode's plate curves do.
			 */
			readonly kind: "pentode";
			readonly mu: number;
			readonly kg1: number;
			readonly kp: number;
			readonly kvb: number;
			readonly ex: number;
			readonly gridSaturationCurrent: number;
			readonly gridOnsetVolts: number;
			readonly gridScaleVolts: number;
			/**
			 * Contact potential, added to `Vgk` inside the Koren exponent.
			 *
			 * A standard term in this model that this law omitted. It is load-bearing, not a
			 * correction: the published Koren 12AX7 set reproduces RCA's typical point to +2% with
			 * `Vct = 0.5` and to **-58%** without it. A fit made against a law that has no `Vct`
			 * must absorb it by distorting the other coefficients, which is what an `ex` of 1.0
			 * and a `kvb` of 9707 look like. `0` reproduces the previous behaviour exactly.
			 */
			readonly contactPotentialVolts: number;
			/**
			 * The screen's share of the plate current, as a fraction. The screen draws a SHARE of
			 * the conduction, never a constant: a fixed Ig2 cannot be supplied through a
			 * high-impedance feed (245 V through 4.7 M is 52 uA at most), so it drove the screen to
			 * -2575 V and the solver from 3 to 1024 Newton iterations with 100 % held samples. The
			 * share is the 5:1 plate:screen split at the datasheet point (Ig2 0.6 mA / Ia 3.0 mA,
			 * i.e. the screen's 1/6 share of the total cathode current), so `screenShare = 0.2`
			 * gives `screenCurrent = plateCurrent * 0.2`. Self-consistent and degrading gracefully:
			 * as the screen sags, conduction falls, the share falls, the feed drop falls, and the
			 * loop settles instead of diverging. `0` or absent reproduces today's behaviour (no
			 * screen<->cathode source). Present only where a datasheet figure exists.
			 */
			readonly screenShare?: number;
	  }
	| {
			/**
			 * Child-Langmuir space charge: `Ia = perveance * max(Vak, 0)^exponent`, and nothing in
			 * reverse.
			 *
			 * Two parameters where the triode has eight, because a rectifier has no grid to
			 * control it: what it does is drop a voltage that depends on the current drawn through
			 * it, which is the whole of tube-rectifier sag.
			 */
			readonly kind: "tube-diode";
			/** `K` in amps per volt^exponent. Datasheet-anchored; see `GENERIC_TUBE_DIODE`. */
			readonly perveance: number;
			/**
			 * The space-charge exponent, 3/2.
			 *
			 * Carried on the law rather than hardcoded in the executor for the reason the runtime
			 * plan's audit names: a device parameter living in the engine is the
			 * `OPAMP_OPEN_LOOP_GAIN` defect. It is physics rather than a fit, and it is **held
			 * constant far from the anchor**, which is a known limitation of this law rather than a
			 * knob — a wide-tolerance datasheet cross-check on a GZ34 recorded ~22% drift from a
			 * constant exponent far from its anchor current.
			 */
			readonly exponent: number;
	  }
	| {
			/** Ideal transformer: V_primary = ratio * V_secondary, power conserved. */
			readonly kind: "transformer";
			/**
			 * Winding DC resistance, ohms, per winding. Three states exactly as `inductance`:
			 * a number, `"unknown"` when the packet states the source does not print it, and
			 * absent. **No default** -- zero is physically impossible for a winding, and
			 * defaulting to it is how every corpus transformer came to be ideal.
			 */
			readonly seriesResistanceOhms?: number | "unknown";
			/**
			 * The single declared ratio, from a source `Ratio` or a typed impedance pair.
			 * Applied uniformly to every secondary winding by `transformerWindings` -- exact
			 * for a transformer with one secondary (tapped or not), and the only path for a
			 * transformer whose primary carries signal, which is every output transformer
			 * and every reverb tank.
			 */
			readonly turnsRatio: number;
			/**
			 * Each declared coil's own EMF as a **peak** amplitude in volts, **one entry per
			 * declared winding in declaration order**, `null` where the source states no
			 * voltage for that coil. Peak rather than RMS for the same reason `ac-source`'s
			 * `amplitudeVolts` is, and converted in the same one place: the source states
			 * RMS, `device-laws.ts` applies `sqrt(2)` once.
			 *
			 * **Positional, not keyed by winding class.** It was a `Record` keyed on a class
			 * name, and a class holds one value: `orange-rockerverb`'s two filament coils
			 * collapsed into one entry and its 3.15-0-3.15 V winding was driven at 6 V per
			 * half. Index alignment with `identity.declaredWindings` is by construction --
			 * both are built from the same array in the same order.
			 *
			 * Contains a non-null entry only for a transformer the source specifies by its
			 * **coil voltages** rather than by a ratio, which in practice is a mains power
			 * transformer. Then `turnsRatio` is meaningless and unused: the coils are lowered
			 * as independent `ac-source` EMFs and no primary is modelled at all. See
			 * `transformerWindings` in `transformer.ts` for what that models and what it
			 * cannot.
			 *
			 * A value is exact whether or not the coil is centre-tapped -- it is the voltage
			 * across the pair a stamp uses, which for a tapped coil is the per-half figure by
			 * the corpus's own convention (`370-0-370` is stated as `370`), so it is applied
			 * to each half directly and never doubled.
			 */
			readonly windingAmplitudeVolts: readonly (number | null)[];
			/**
			 * The mains frequency in Hz the driven windings run at, or `null` when the
			 * document states none. Only read when `windingAmplitudeVolts` is non-empty, and
			 * a `null` there is a refusal rather than a default: a winding voltage with no
			 * frequency is not a waveform.
			 */
			readonly mainsFrequencyHz: number | null;
			/** Series impedance of each driven winding, in ohms. See `SUPPLY_SOURCE_OHMS`. */
			readonly windingSourceOhms: number;
	  }
	| {
			/**
			 * The CD4046B micropower phase-locked loop, as the datasheet's block diagram
			 * draws it: a VCO (pins 4, 5, 6, 7, 9, 11, 12), phase comparator I (pins 2,
			 * 3, 14), phase comparator II with its phase-pulses indicator (pins 1, 3, 13,
			 * 14), the VCO-input source follower (pins 9, 10), and the supply zener
			 * (pin 15). The loop filter, the feedback divider and the timing parts are
			 * external components the packet already carries -- this law never invents
			 * them.
			 *
			 * **The three timing values are per circuit, not per part.** They are `null`
			 * in the registry and filled by stage 3 from the packet's own connectivity
			 * (`resolveCd4046Timing`): C1 between pins 6 and 7, R1 from pin 11 to the
			 * chip's VSS node, R2 from pin 12 to VSS. R2 is `null` when absent, which the
			 * datasheet defines as no frequency offset ("resistor R2 enables the VCO to
			 * have a frequency offset if required", SCHS043B p.3-124). A chip whose C1 or
			 * R1 cannot be resolved is compiled `open` with an `ic-not-executed` warning
			 * rather than given a silent default.
			 *
			 * **Frequency law, cited.** ON Semiconductor MC14046B (pin-for-pin
			 * replacement for the CD4046B; its own datasheet says so) Figure 2,
			 * "Design Information", page 4:
			 *
			 *   fmin = 1 / (R2 * (C1 + 32 pF))            (VCO IN = VSS)
			 *   fmax = 1 / (R1 * (C1 + 32 pF)) + fmin     (VCO IN = VDD)
			 *
			 * with the VCO's input voltage interpolating linearly between them. The
			 * TI datasheet states the same characteristic as curves (SCHS043B Fig. 4
			 * p.3-127, center frequency at VCO IN = VDD/2 versus C1 for R1 = 10 k,
			 * 100 k, 1 M at VDD = 5, 10, 15 V; Fig. 6 p.3-128, frequency offset versus C1
			 * and R2), and the report records the points read off Fig. 4 and the error of
			 * this fit against them. **It is an approximation**: the MC14046B's own note
			 * says calculated component values "may be in error by as much as a factor
			 * of 4".
			 *
			 * The +32 pF is the timing pin's own capacitance, stated in that equation. The
			 * 1.8 V source-follower offset is SCHS043B's static table ("Offset Voltage
			 * (VCOIN - VDEMOD), RS > 10 k: 1.8 V typ, 2.5 V max", p.3-128). The zener is
			 * SCHS043B's own feature line, "A 5.2-V Zener diode is provided for supply
			 * regulation" (p.3-124), with 40 ohm dynamic resistance at 1 mA (p.3-128).
			 * These four are part facts, so they ride the law rather than being repeated
			 * as engine constants.
			 */
			readonly kind: "phase-locked-loop";
			/** R1, pin 11 to VSS. `null` in the registry; resolved from the packet. */
			readonly r1Ohms: number | null;
			/** R2, pin 12 to VSS; `null` when the pin is open (no offset). */
			readonly r2Ohms: number | null;
			/** C1 between pins 6 and 7. `null` in the registry; resolved from the packet. */
			readonly c1Farads: number | null;
			/** Internal capacitance added to C1 by the datasheet equation, 32 pF. */
			readonly pinCapacitanceFarads: number;
			/** VCO IN minus DEMOD OUT, volts. 1.8 V typical, SCHS043B p.3-128. */
			readonly demodOffsetVolts: number;
			/** Internal zener voltage, 5.2 V, SCHS043B p.3-124. */
			readonly zenerVolts: number;
			/** Internal zener dynamic resistance, 40 ohm, SCHS043B p.3-128. */
			readonly zenerOhms: number;
	  }
	| {
			/**
			 * The bipolar xx555 precision timer, as TI SLFS022K (Rev K, March 2026) draws it:
			 * a three-resistor divider, a THRES comparator and a TRIG comparator, an SR latch
			 * with an active-low RESET, a discharge transistor and an output stage (Figure 6-1
			 * "Simplified Schematic" and section 6.2 "Functional Block Diagram", p.10; pin
			 * table Table 4-1, p.3). Nothing about the timing network is in this law: the
			 * resistors and capacitor a circuit hangs on TRIG, THRES and DISCH are the
			 * packet's own components, solved by the MNA like any others.
			 *
			 * **The behaviour is Table 6-1 (p.13) and nothing else.** RESET below its level
			 * forces OUT low and turns the discharge switch on; otherwise TRIG below its level
			 * sets OUT high and opens the discharge switch; otherwise THRES above its level
			 * resets OUT low and closes the discharge switch; otherwise the latch holds
			 * ("RESET can override TRIG, which can override THRES", Figure 6-1 note, p.10).
			 * Table 4-1 states the two levels in terms of the CONT pin: THRES > CONT resets,
			 * TRIG < 1/2 CONT sets.
			 *
			 * **CONT is a node, not a constant.** With CONT not driven, its voltage is the
			 * divider's tap, 2/3 of VCC (section 6.2 labels the taps 1/3 and 2/3 VCC; Table
			 * 5.5 "CONT voltage (open circuit)" is 10 V at VCC = 15 V and 3.3 V at 5 V,
			 * typical); the fraction multiplies the *solved* VCC-to-GND voltage every sample.
			 * With CONT held by a voltage source, the node's solved voltage is the reference.
			 * The divider's own resistance is not stated by SLFS022 (Figure 6-1 draws three
			 * unlabelled resistors), so a CONT pin loaded by anything other than a source or a
			 * capacitor is a named refusal, never an assumed 5 k.
			 *
			 * **Every number below is a row of Table 5.5 (pp.5-6), typical column.** None is
			 * fitted beyond the rows it names; see the registry entry for which row each is.
			 *
			 * **The output stage is asymmetric, and that is topology, not a table row.** The low
			 * state sinks current through the VOL rows. The high state sources through the VOH
			 * rows and carries no current into the pin: the bipolar part's upper output device
			 * is an emitter follower. SLFS022K draws OUT only as a buffer symbol (Figure 6-1)
			 * and an "Output Drive Stage" block (section 6.2), so it does not show this. The
			 * topology is cited from TI's LM555 (SNAS548D, Rev D, January 2015), page 1
			 * "Schematic Diagram", transistors Q27 and Q28 (an NPN Darlington emitter follower
			 * from VCC to pin 3) with Q26 as the sink, a sibling bipolar 555 that its datasheet
			 * calls a direct replacement for the SE555/NE555 (section 7.3.1), NOT the NE555 die:
			 * the NE555's own internal schematic was not reachable. When the pin is at or above
			 * the high level the stamp is a 1 pS floor with no current, so an external source
			 * that pulls the pin higher simply moves it there. No clamp or diode is added: no
			 * datasheet reached shows one. **Known cost:** that is a piecewise switch on the
			 * previous Newton iterate's pin voltage, and it raises the Newton iteration count of
			 * a circuit that loads the high pin (measured in the report, not smoothed).
			 */
			readonly kind: "timer-555";
			/** THRES comparator level as a fraction of VCC-to-GND when CONT is not driven: 2/3. */
			readonly thresholdFraction: number;
			/** TRIG comparator level as a fraction of the THRES level: 1/2 (Table 4-1). */
			readonly triggerFraction: number;
			/** RESET input level, volts above GND, 0.7 (Table 5.5 "RESET voltage level"). */
			readonly resetThresholdVolts: number;
			/** OUT high is VCC minus this at zero current, volts. Line through the 100 mA and 200 mA rows. */
			readonly outputHighDropVolts: number;
			/** OUT high output resistance, ohms. Slope of the same two rows. */
			readonly outputHighOhms: number;
			/** OUT low is GND plus this at zero current, volts. Line through the 10 mA and 50 mA rows. */
			readonly outputLowOffsetVolts: number;
			/** OUT low output resistance, ohms. Slope of the same two rows. */
			readonly outputLowOhms: number;
			/** DISCH on-resistance to GND, ohms: the "DISCH switch on-state voltage" row, 0.15 V at 8 mA. */
			readonly dischargeOnOhms: number;
			/**
			 * The shortest timing interval the datasheet states the part for, seconds: "timing
			 * applications from 10 us to hours" (section 6.1, p.10), and "the comparator storage
			 * time can be as long as 10 us, which limits the minimum monostable pulse width to
			 * 10 us" (section 6.3.1, p.11). Read only by the compile-time dwell warning; the
			 * lowered stamp does not carry it.
			 */
			readonly timingFloorSeconds: number;
			/**
			 * Whether the CONT pin's node is read as the threshold reference (a voltage source
			 * holds it) rather than replaced by the divider's tap. `null` in the registry; stage
			 * 3 fills it from the packet's own connectivity (`resolveNe555Pins`).
			 */
			readonly controlDriven: boolean | null;
	  }
	| { readonly kind: "open" }
	| {
			/**
			 * Operational Transconductance Amplifier (OTA): output current is transconductance
			 * times the input voltage difference: I_out = gm * (V_in+ - V_in-).
			 */
			readonly kind: "ota";
			readonly transconductance: number;
			readonly saturationCurrent?: number;
			readonly thermalVoltage?: number;
			/**
			 * Index of the negative supply terminal.
			 *
			 * Which array it indexes depends on which path built this law, and the two
			 * frames are deliberately different: a `sections` catalog entry indexes the
			 * section's *own* mapped terminals, while the role-bound path below indexes
			 * the device's full declared terminal list. Each path sets it in its own
			 * frame, so never move a `veeIndex` between them.
			 */
			readonly veeIndex?: number;
			/**
			 * Which declared terminals carry the signal pins, when they were bound by
			 * role rather than by position.
			 *
			 * Absent means "index positionally", which is what a `sections` catalog entry
			 * wants: it has already reordered the section's terminals, so 0/1/2/3 are
			 * correct there. Present means the device named its own terminals and those
			 * names were matched as whole tokens.
			 *
			 * `bias: null` is a positive statement, not a missing value: the device
			 * declares no amplifier-bias terminal, so this is a linear OTA. Falling back
			 * to position 3 there is what silently bound `moogerfooger-mf-102`'s bias to
			 * its positive supply rail.
			 */
			readonly terminalIndices?: {
				readonly plus: number;
				readonly minus: number;
				readonly output: number;
				readonly bias: number | null;
			};
	  }
	| {
			/** CMOS Inverter Gate: complementary MOSFET pair or transconductance current injection. */
			readonly kind: "inverter";
			readonly transconductance: number;
			readonly biasVolts?: number;
			readonly thresholdVolts?: number;
			/**
			 * N-channel overrides for the complementary pair. Absent fields keep the shared
			 * `thresholdVolts` / `transconductance` and the hard cutoff, which is what every
			 * inverter catalog entry stated before the CD4069 N-channel record existed.
			 * The P-channel stamp always reads the shared fields and `subthresholdVolts: 0`.
			 */
			readonly nThresholdVolts?: number;
			readonly nTransconductance?: number;
			readonly nSubthresholdVolts?: number;
	  }
	| {
			/** CMOS NAND Logic Gate: output is high (VDD) if not both inputs are high. */
			readonly kind: "nand-gate";
			readonly thresholdVolts: number;
			readonly transconductance: number;
	  }
	| {
			/**
			 * Linear-control VCA gain cell (M5207L01): output current is input
			 * current times max(minGain, (Vcontrol - Vminus) / vrefVolts),
			 * halved once: the datasheet's 0 dB condition (unity gain iff
			 * Vc = Vref AND Ro = 2*Ri) forces the cell current ratio to 1/2
			 * at Vc = Vref.
			 *
			 * The control input is voltage-sense only: unlike the `ota` law's
			 * bias diode it draws no current from the control node, which is
			 * what lets a high-impedance depth network drive it (the M5207L01
			 * datasheet specifies about 100 nA of control bias). The control
			 * is referenced to the minus input, which is the part's COM in
			 * single-supply use. Per-part numbers (Vref, input impedance,
			 * floor) live in the catalog entry, never here.
			 */
			readonly kind: "linear-vca";
			/** Input resistance to the minus terminal, siemens. */
			readonly inputSiemens: number;
			/** Control volts for unity current gain (1 V for M5207L01). */
			readonly vrefVolts: number;
			/** Gain floor below cutoff (0 = mute, the -100 dB the ear hears). */
			readonly minGain: number;
	  }
	| {
			/**
			 * dbx-style VCA gain cell (uPC1252H2): output current is the input
			 * current times an exponential dB-linear gain,
			 * `10^(clamp(-terms / 0.0059, minGainDb, maxGainDb) / 20)`.
			 *
			 * `terms` is the smoothed SUSTAIN-coupled rest plus the smoothed
			 * log-domain envelope plus the victim-dependent shutdown, all held
			 * across the Newton loop like the compandor's:
			 * `rest = sustainGain * (Vcontrol - sustainRef)`,
			 * `envelope = max(0, envelopeSlope * ln(|input current| * 1e6)
			 * + knee)`, `knee = kneeBaseVolts + kneeTrack * (Vcontrol - 4.65)`,
			 * `shutdown` below. Gain falls as control rises and as input
			 * level rises.
			 *
			 * The dB law is the NEC uPC1252 feature line the catalog quotes
			 * (control constant -5.9 mV/dB over +/-30 dB) and `boss-lm-2`'s
			 * own control deck (`gain_db = -v(ctrl)/0.0059`): only a
			 * millivolt-sensitive law can be moved by what the topology
			 * actually delivers.
			 *
			 * `sustainGain`/`sustainRef` are the session-fitted SUSTAIN
			 * coupling (-4.23 and 4.6504 V): the pedal's rest gain rises with
			 * SUSTAIN (+27.5 dB across the engine-measured V70 rest span
			 * 4.6325->4.6728), opposite to a naive control-follows-detector
			 * reading -- the session curves (sus-min flat -13.2 dB, centre
			 * +5.68 dB, sus-max +14.28 dB at 10 mV in) force the inverted,
			 * amplified form, quoted here as the cause for moving the old
			 * -6.8 dB SUSTAIN response.
			 *
			 * `envelopeSlope`/`kneeBaseVolts`/`kneeTrack` are the session-fitted
			 * log-domain detector (0.049 V/neper; knee -0.069 V at V70 4.65
			 * rising 4.36 V/V): below the knee the pedal holds rest gain,
			 * above it each input decade adds the same dB of reduction, and
			 * the knee tracks SUSTAIN so sus-min stays flat to 300 mV while
			 * centre and sus-max engage progressively. Fitted jointly against
			 * the 12-point session sweep (worst residual 0.7 dB); the threshold
			 * shape, not any single number, is what the new session-curve
			 * tests pin.
			 *
			 * `shutdown` is the session-8 victim-dependent state (v5, on top
			 * of the untouched v4 rest/envelope/release above): a fast
			 * peak-holder pumped only by hot peaks while primed and bled
			 * only by sustained signal. Per peak, the pump target is
			 * `shutdownGain * max(0, peakTarget - shutdownEdgeVolts)^2
			 * * primed`, where `peakTarget` is the instantaneous log-domain
			 * target: after a silence gap the prime is high, so a hot peak
			 * dumps a recharge gulp (D6 conducting hard into the depleted
			 * C8, edge-coupled drive as C16 couples edges into the gate
			 * network) while under continuous signal and at render onsets
			 * the prime is zero and the gulp is zero. The square is the D6
			 * diode exponential over the operating range; the absolute
			 * threshold is the diode forward drop plus topped-C8 headroom,
			 * which is why sine ripple (0.022 V log-domain) and mild peaks
			 * never pump. `primed` rises toward 1 in silence
			 * (`primeRiseSeconds`) and falls toward 0 under signal
			 * (`primeFallSeconds`), so the v4 threshold fit is structurally
			 * untouched. The shutdown bleeds with a victim-dependent TC (`shutdownFastSeconds` under
			 * sustained signal through the signal-driven Q6/Q8 collector and
			 * Q7 transconductance discharge, `shutdownSlowSeconds` R-only in
			 * silence): a post-gap pip crushes in-stimulus and clears within
			 * a fraction of a second under the probe tone, while silence
			 * holds (finite). Session-8 fit: post-gap pip 0.007x mild,
			 * tone from +1 s at baseline flat.
			 *
			 * Like `linear-vca`, the control input is voltage-sense only: no
			 * conductance is stamped on it, so a high-impedance detector
			 * network drives it without sagging. The input pin is a current
			 * input at about the minus potential (inputSiemens to minus is
			 * both its impedance and the I = V*G the gain multiplies).
			 */
			readonly kind: "dbx-vca";
			/** Input resistance to the minus terminal, siemens. */
			readonly inputSiemens: number;
			/** SUSTAIN rest gain slope, dimensionless (session-fitted -4.23). */
			readonly sustainGain: number;
			/** SUSTAIN rest zero point, volts (session-fitted 4.6504). */
			readonly sustainRef: number;
			/** Log-domain envelope slope, volts per neper (fitted 0.049). */
			readonly envelopeSlope: number;
			/** Detector knee at V70 4.65 V, volts (fitted -0.069). */
			readonly kneeBaseVolts: number;
			/** Detector knee tracking with GC volts, dimensionless (fitted +4.36). */
			readonly kneeTrack: number;
			/** Smoothed-terms attack time constant, seconds (0.004; v6 dip-recovery breathing). */
			readonly attackSeconds: number;
			/** Smoothed-terms release time constant, seconds (0.05). */
			readonly releaseSeconds: number;
			/** Depth-varying release slowdown at full suppression (2400: 50 ms -> 120 s; fit hook for the hot-start + 60 s take). */
			readonly releaseSlowdown: number;
			/** Release-curve shape exponent on normalized depth (6: 56 ms at half depth, endpoints pinned; v6 pick-attack breathing fit). */
			readonly releaseShape: number;
			/** Deep-release ceiling, seconds (0.8: pegged-depth recovery for in-stream dips; H1 base-attack fix, binds only above depth ~0.84). */
			readonly releaseMaxSeconds: number;
			/** Post-gap gulp threshold, volts: diode forward + topped-C8 headroom (session-8 fit, above sine ripple, below post-gap excess). */
			readonly shutdownEdgeVolts: number;
			/** Post-gap gulp gain, per volt (session-8 fit: sizes the 0.007x crush). */
			readonly shutdownGain: number;
			/** Silence-priming time constant, seconds (gap builds prime over ~10 s). */
			readonly primeRiseSeconds: number;
			/** Signal disarm time constant, seconds (tone clears prime in fractions of a second). */
			readonly primeFallSeconds: number;
			/** Shutdown pump attack time constant, seconds (edge-coupled charge lands within the pip). */
			readonly shutdownAttackSeconds: number;
			/** Shutdown signal-driven discharge TC, seconds (probe clears in <1 s). */
			readonly shutdownFastSeconds: number;
			/** Shutdown R-only discharge TC, seconds (frozen over takes, finite). */
			readonly shutdownSlowSeconds: number;
			/** Signal-presence floor, amps (above solver noise, below the quietest session tone). */
			readonly primeRefCurrent: number;
			/** Gain floor, dB (-30, the datasheet's Av range). */
			readonly minGainDb: number;
			/** Gain ceiling, dB (+30, the datasheet's Av range). */
			readonly maxGainDb: number;
	  }
	| {
			/** BBD Clock Driver: propagates the slowly-varying LFO control rate. */
			readonly kind: "clock-driver";
			readonly defaultFrequency?: number;
	  }
	| {
			/** Optocoupler / Vactrol: input LED and output light-dependent resistor (LDR) */
			readonly kind: "optocoupler";
			readonly ledThresholdVolts: number;
			readonly ledTransconductance: number;
			readonly ldrMinOhms: number;
			readonly ldrMaxOhms: number;
			/**
			 * A part-specific LED-current -> LDR-resistance curve, `ohms = coefficient *
			 * amps^exponent`, clamped to `[ldrMinOhms, ldrMaxOhms]`. Both fields must be present
			 * together or both absent. Absent (the default for every part without a measured
			 * table) keeps the power-law-or-generic path below bit-identical. No production
			 * entry carries this fit today -- both measured cells moved to
			 * `ldrTableCurrentAmps`/`ldrTableOhms` -- but programs that do keep executing it.
			 */
			readonly ldrPowerLawCoefficientOhms?: number;
			readonly ldrPowerLawExponent?: number;
			/**
			 * A measured LED-current -> LDR-resistance table, evaluated by log-log linear
			 * interpolation: `ln(R)` is piecewise-linear in `ln(I)` between the bracketing
			 * points; below the first point and above the last the end segment's log-log
			 * slope continues; then clamped to `[ldrMinOhms, ldrMaxOhms]` exactly as the
			 * power law is; a current <= 0 takes `ldrMaxOhms`. Both arrays must be present
			 * together or both absent, same length, at least 2 points, currents strictly
			 * increasing and positive, resistances positive and finite. When an entry
			 * carries both this table and the power-law pair, the table wins and the
			 * power-law fields are ignored. Absent keeps the power-law-or-generic path
			 * bit-identical.
			 */
			readonly ldrTableCurrentAmps?: readonly number[];
			readonly ldrTableOhms?: readonly number[];
	  }
	| {
			/**
			 * Op-amp: the output is driven so that v(+) == v(-), until it reaches a
			 * supply rail and saturates. The rails are not a part fact and do not need
			 * a part number -- they come from the supplies present in the circuit, so
			 * an unlabelled op-amp still clips correctly.
			 */
			readonly kind: "ideal-opamp";
			readonly railHigh: number | null;
			readonly railLow: number | null;
			/**
			 * Open-loop DC gain, dimensionless.
			 *
			 * A class default of 1e5 was used for every op-amp in the corpus while 31 of 52 declared
			 * something else -- 200k on 21 of them, 300k on five, and 3000 on one. Every measurement of
			 * op-amp stiffness, the saturation band and the step limiter was taken at the default.
			 */
			readonly openLoopGain: number;
			/**
			 * How far the output stops short of the positive and of the negative supply rail, in volts,
			 * **as the part's datasheet prints it, at the condition it prints it at**
			 * (`outputSwingPrinted`). A drop from the rail, not an absolute swing: the output clamps to
			 * `railLow + low .. railHigh - high`. The pedal still owns the rails; the part owns only how
			 * close to them it gets, and the two sides are separate facts so a part that prints them
			 * separately (an LM358's swing to ground) can say so.
			 *
			 * **Both or neither**, and `outputSwingPrinted` exactly when the pair is: the catalog loader
			 * and `registryOpampSwing` throw on anything else. Absent means the part states none and the
			 * rails are used as they are (`opamp-law-default-parameters` names it). There is no single
			 * symmetric field: the one that was here carried a figure printed at +-15 V to a 9 V pedal
			 * without saying so.
			 *
			 * On a lowered law (a section of a resolved device) these stay the printed figures; what the
			 * lowering actually applied is `outputSwingCarried`.
			 */
			readonly outputSwingDropHighVolts?: number;
			readonly outputSwingDropLowVolts?: number;
			/**
			 * The condition `outputSwingDropHighVolts`/`outputSwingDropLowVolts` were printed at, and how
			 * they are carried to a pedal on another supply: `supplyVolts` is the **total** supply of the
			 * printed row (30 for +-15 V), `loadOhms` the printed load, `translation` the owner's stated
			 * reading of the datasheet. `"constant"` applies the printed drops as printed;
			 * `"proportional"` scales both by `(railHigh - railLow) / supplyVolts`. Evidence status is
			 * part of the choice and lives in the table row's `source`, never in this field.
			 */
			readonly outputSwingPrinted?: {
				readonly supplyVolts: number;
				readonly loadOhms: number;
				readonly translation: OpampOutputSwingTranslation;
			};
			/**
			 * Set by the lowering, only on a lowered law, and only when it moved the rails: the drops it
			 * applied (after `translation`) and the supply span of the op-amp they were applied to. Read
			 * by `opamp-law-default-parameters` to tell a pair carried across a supply from one used at
			 * the supply it was printed at.
			 */
			readonly outputSwingCarried?: {
				readonly highVolts: number;
				readonly lowVolts: number;
				readonly circuitSupplyVolts: number;
			};
			/**
			 * Gain-bandwidth product in hertz: where a single-pole part's open-loop gain falls to
			 * unity, so its dominant pole sits at `gainBandwidthHz / openLoopGain`. A closed-loop
			 * stage of gain `G` rolls off at `gainBandwidthHz / G`.
			 *
			 * **A stated fact or nothing.** It comes from the packet's own typed `GBP`, else from the
			 * part's datasheet typical figure (`part-catalog.ts`, by exact part id), and is absent when
			 * neither states one -- never an estimate, and never chosen to fit a capture. Absent lowers
			 * to a `null` stamp, which the consoles run on their class default of 1 MHz and which the
			 * `opamp-gain-bandwidth-default` warning names.
			 */
			readonly gainBandwidthHz?: number;
			/**
			 * Input bias current of the non-inverting (plus) input, in amperes, **signed: positive is
			 * conventional current flowing from the external circuit INTO the pin**, as for the NPN
			 * input pair of a 4558, 741, 5532 or OP07-class part; negative flows OUT of the pin into
			 * the circuit, as for the PNP input pair of an LM358 or LM324.
			 *
			 * **A stated fact or nothing.** From a `DeviceOverride`, else from the exact part id's
			 * cited datasheet TYP row and cited input-stage direction (`registry-data/opamp.ts`), and
			 * absent when neither states one -- never an estimate. Absent lowers to a stamp without the
			 * field, byte-identical to a program compiled before the field existed.
			 */
			readonly inputBiasPlusAmps?: number;
			/** The inverting (minus) input's bias current, same sign convention as `inputBiasPlusAmps`. */
			readonly inputBiasMinusAmps?: number;
			/**
			 * Input offset voltage in volts: the differential the output stage sees is
			 * `v(+) - v(-) + inputOffsetVolts`, so a follower reads `in + inputOffsetVolts`.
			 *
			 * **The registry never states a nominal one**: an offset's sign is random from unit to unit,
			 * so the datasheet's MAX magnitude belongs to a tolerance read, not to the nominal render.
			 * This field is reached only by a `DeviceOverride` (and so by the tolerance tool).
			 */
			readonly inputOffsetVolts?: number;
			/**
			 * Set by the lowering, only on a lowered law, and only when it applies: each supply terminal
			 * this op-amp declares on a node that no rail, source, regulator, charge pump or zener states
			 * a voltage for. The rails above are then the circuit-wide supply for that side, not the
			 * node's own voltage. Read by `opamp-supply-undeclared`.
			 */
			readonly supplyUnresolved?: readonly {
				readonly side: "high" | "low";
				readonly node: NodeId;
			}[];
	  }
	| {
			readonly kind: "logic-divider";
			readonly thresholdVolts: number;
			readonly highVolts: number;
	  }
	| {
			/**
			 * One D-type flip-flop with asynchronous set/reset, the second source of
			 * truth a 4013 half always had beside its toggle behaviour: TI CD4013B
			 * / ON MC14013B datasheet truth table (rising CLOCK samples D; SET and
			 * RESET are active-high and override the clock; SET and RESET both high
			 * drive Q and /Q high together).
			 *
			 * Parameterless by construction: the supply pins ride the stamp, so the
			 * output high is the VDD pin's solved voltage and the input threshold is
			 * the CMOS half-supply of the solved VDD/VSS span -- never a constant.
			 * A law carrying its own volts would freeze one pedal's supply into
			 * every other pedal's program.
			 */
			readonly kind: "d-flip-flop";
	  }
	| {
			/**
			 * One 4-stage serial-in/parallel-out shift register, the CD4015B half.
			 *
			 * TI CD4015B SCHS025D (Oct 2003) p. 3-42: "The logic level present at the DATA
			 * input is transferred into the first register stage and shifted over one stage
			 * at each positive-going clock transition. Resetting of all stages is
			 * accomplished by a high level on the reset line." The truth table on the same
			 * page gives the three cases: a rising clock shifts, a low or falling clock
			 * holds, and RESET high clears every stage to zero.
			 *
			 * **All four stages are committed from one snapshot of the old state.** A
			 * half's stages share one clock, so stage n+1 must take the value stage n held
			 * *before* the edge. Evaluating the stages one after another in place would let
			 * a single 1 ripple through all four on one clock, which is the defect this law
			 * exists to make impossible rather than to leave to stamp order.
			 *
			 * Parameterless like `d-flip-flop`: the VDD/VSS pins ride the stamp, so the
			 * driven high is the solved VDD pin and the input threshold is the CMOS
			 * half-supply of the solved span -- never a constant.
			 */
			readonly kind: "shift-register";
	  }
	| {
			readonly kind: "analog-switch";
			readonly onOhms: number;
			readonly offOhms: number;
			readonly thresholdVolts: number;
	  }
	| {
			/**
			 * One channel of an NE570/571-class compandor, as the datasheet's own block
			 * diagram draws it (onsemi NE570/D Rev. 4, Figure 5).
			 *
			 * **This law describes the chip, not one of its application circuits.** The
			 * datasheet builds an expander (Figure 6) and a compressor (Figure 7) from the
			 * same silicon -- "a compressor is essentially an expander placed in the
			 * feedback loop of the op amp" -- so the compression *direction* is a property
			 * of how the packet wires these pins, never of this law. An earlier version
			 * hard-coded gain proportional to `1/envelope`, which is to say it hard-coded
			 * the compressor: a packet wired as Figure 7 then compressed twice, and one
			 * wired as Figure 6 expanded not at all.
			 *
			 * All five resistors are internal to the chip and all are read from Figure 5,
			 * where each is drawn with its value. They are fields rather than constants
			 * because `R3` and `R4` are the two the datasheet explicitly invites the
			 * designer to change ("External resistors may be placed in series with R3 ...
			 * or in parallel with R4").
			 */
			readonly kind: "compandor";
			/** Rectifier input resistor, 10 k. `IG = 2 * VIN(avg) / R1` (Figure 9). */
			readonly r1: number;
			/** G-cell input resistor, 20 k. `IIN = VIN / R2` (Figure 12). */
			readonly r2: number;
			/** Internal op-amp feedback resistor, 20 k, brought out on pin 6/11. */
			readonly r3: number;
			/**
			 * Summing-node bias resistor, 30 k, to **ground** rather than to VREF.
			 *
			 * Ground is not a guess: the datasheet states the expander output "will bias
			 * to 3.0 V" via `VOUT_DC = (1 + R3/R4) * VREF = (1 + 20k/30k) * 1.8 V`. That
			 * is the non-inverting-amplifier form, which only holds with R4 to ground --
			 * returned to VREF it would carry no current and leave the output at 1.8 V.
			 * The stated 3.0 V is therefore an arithmetic check on the topology, and it
			 * is asserted as one.
			 */
			readonly r4: number;
			/**
			 * Rectifier averaging resistor, 10 k (Figure 8's `R5`).
			 *
			 * With the **external** CRECT on pin 1/16 this sets the detector time
			 * constant, `tau = R5 * CRECT`. Nothing here fixes that time constant: the
			 * capacitor is a real component in the packet and the MNA solve integrates
			 * it, which is the whole reason the chip brings the node out to a pin.
			 */
			readonly r5: number;
			/** The G cell's reference current `I1`, 140 uA (Figure 12's `IB`). */
			readonly iBias: number;
			/** Internal band-gap reference, 1.8 V. The op-amp's non-inverting input. */
			readonly vrefVolts: number;
			/** Open-loop DC gain of the internal op-amp. */
			readonly openLoopGain: number;
			/**
			 * Supply rails for the internal op-amp, null in the registry and substituted by
			 * stage 3 from the package's own supply pins -- the same treatment a declared
			 * `ideal-opamp` section gets, and for the same reason: a registry describes a
			 * part, and the rails belong to the pedal it is fitted to.
			 *
			 * Not cosmetic. In the Figure 7 compressor the gain cell is the *only* AC
			 * feedback -- the external network is a T whose midpoint is shunted to ground,
			 * so it feeds back at DC and not at audio. Gain is therefore set by the cell
			 * alone and is unbounded until the detector charges, `R5 * CRECT` = 2.2 ms on
			 * an SA571 with the datasheet's 0.22 uF. Left unrailed, `mxr-carbon-copy`'s
			 * compressor answered a 2 ms burst with a **195 V** excursion out of a part
			 * running on 9 V, and drove 8 V of AC into a BBD input.
			 */
			readonly railHigh: number | null;
			readonly railLow: number | null;
	  }
	| {
			/**
			 * Spring reverb tank -- a **mechanical** delay medium, not a circuit.
			 *
			 * This is the same category as the BBD die: no arrangement of R, L and C in the
			 * netlist produces it, so MNA cannot make it emerge and it needs its own operator.
			 * A tank was previously admitted as a two-winding `transformer` (its declared
			 * `Circuit.Transformer` shell with `InputImpedance`/`OutputImpedance`), which is
			 * electrically the right *interface* and acoustically silent: an ideal transformer
			 * is memoryless, so send-to-return was a wire with a turns ratio and every Fender
			 * reverb amp rendered its reverb control as a mix of a signal with no reverb in it.
			 *
			 * The parameters are device facts keyed to an exact part number, the same standing
			 * `part-catalog.ts` entries have. Accutronics/Belton codes state them directly:
			 * `4AB3C1B` is input code `A` (8 Ohm), output code `B` (2250 Ohm), decay code `3`
			 * (long, 2.75-4.0 s). The impedances are cross-checked against the packet's own
			 * declared `InputImpedance`/`OutputImpedance` rather than replacing them.
			 */
			readonly kind: "spring-reverb";
			readonly inputOhms: number;
			readonly outputOhms: number;
			/** Transducer-to-transducer transit time of the longest spring. */
			readonly delaySeconds: number;
			/** Time to -60 dB, from the part number's decay code. */
			readonly decaySeconds: number;
			/**
			 * Allpass sections per spring. A real spring is dispersive -- high frequencies
			 * travel faster than low -- which is what makes the "boing" rather than an echo.
			 */
			readonly dispersionStages: number;
	  }
	| {
			readonly kind: "comparator";
			readonly pullDownOhms: number;
			readonly floatOhms: number;
			readonly sensitivity: number;
	  }
	| {
			/**
			 * Unijunction transistor: an interbase bar (B2 to B1) with the emitter
			 * diode tapped at a fraction `eta` of the bar, plus conductivity
			 * modulation that makes the emitter see negative resistance once fired.
			 *
			 * The bar split and the tap are the part's facts (this law). The snap
			 * itself has no lowering yet: it needs a hysteretic switch stamp
			 * (once-per-sample evaluation, no Newton involvement), so until that
			 * stamp exists no device resolves to this law and `lower.ts` refuses
			 * one that does. The shape is kept so the registry contract, the
			 * override vocabulary and the builder below have a law to target.
			 */
			readonly kind: "ujt";
			/**
			 * Intrinsic standoff ratio eta, dimensionless, strictly between 0 and 1:
			 * the fraction of the interbase voltage that appears at the tap with the
			 * emitter open. RB1 = eta * Rbb, RB2 = (1 - eta) * Rbb.
			 */
			readonly intrinsicStandoffRatio: number;
			/** Interbase resistance Rbb in ohms, B1 to B2 with the emitter open. */
			readonly interbaseResistanceOhms: number;
	  }
	| {
			/**
			 * An LM386-style fixed-gain single-supply power amplifier: a differential pair
			 * with emitter degeneration set by the printed on-chip resistor network, closed
			 * by the printed feedback resistor from the output to the pin-1 emitter node.
			 *
			 * Closed form (exact in the infinite-transconductance limit, measured in
			 * `packages/compiler/tests/power-amp.test.ts`): with Rfb the feedback resistor
			 * (output to pin 1), Rdeg the degeneration resistor (pin 8 to the minus-side
			 * emitter node), Rgs the gain-set resistor (pin 1 to pin 8), Z18 the external
			 * pin-1-to-8 impedance, Zs the external pin-1-to-ground impedance and
			 * Re = Rdeg + Rgs‖Z18: Av = 1 + 2·Rfb/Re + Rfb/Zs driving pin 3, and
			 * −(2·Rfb/Re + Rfb/Rbl) driving pin 2 with pin 7 bypassed (Rbl the lower bypass
			 * resistor). 21 / 201 on the printed network; the sheet's nominal 20 / 200 is
			 * the 2·Rfb/Re term alone. The output rests at Vs·Rfb/(Rbu + Rbl) = Vs/2.
			 *
			 * Lowered in `lower.ts` to existing stamps only (conductances for the printed
			 * resistors, two linear `vccs` branches from the emitter nodes into two equal
			 * collector loads, and one `ideal-opamp` gain stage across those loads driving
			 * the output) with three private internal nodes, so no `Program`, `Stamp` or
			 * runtime change is needed. `lower.ts` documents the derivation and the house
			 * idealizations (transconductance, collector loads equal to feedbackOhms); the
			 * entry supplies only printed or derived-cited figures.
			 */
			readonly kind: "power-amp";
			readonly railHigh: number | null;
			readonly railLow: number | null;
			/**
			 * Set by the lowering, only on a lowered law, and only when it applies: each supply terminal
			 * this power amp declares on a node that no rail, source, regulator, charge pump or zener states
			 * a voltage for. The rails above are then the circuit-wide supply for that side, not the
			 * node's own voltage. Read by `opamp-supply-undeclared`.
			 */
			readonly supplyUnresolved?: readonly {
				readonly side: "high" | "low";
				readonly node: NodeId;
			}[];
			/**
			 * Open-loop DC gain of the gain stage, dimensionless: the house
			 * ideal-opamp value (class default 1e5), not a part measurement. Error
			 * contribution is of order 1/(A0 * beta) and far below the printed tolerances.
			 */
			readonly openLoopGain: number;
			/** Feedback resistor, output to pin-1 node: 15 kΩ printed (TI SNAS545D p1, NJR p5-1). */
			readonly feedbackOhms: number;
			/** Gain-set resistor, pin 1 to pin 8: 1.35 kΩ printed (same figures). */
			readonly gainSetOhms: number;
			/** Degeneration resistor, pin-8 node to the input-stage emitter node: 150 Ω printed. */
			readonly degenerationOhms: number;
			/** Input shunt resistor, each input to ground: 50 kΩ printed (same figures). */
			readonly inputShuntOhms: number;
			/** Bypass-divider upper resistor, supply to pin 7: 15 kΩ printed (same figures). */
			readonly bypassUpperOhms: number;
			/** Bypass-divider lower resistor, pin 7 to the minus-side emitter node: 15 kΩ printed (TI SNAS545D p1). */
			readonly bypassLowerOhms: number;
			/**
			 * Gain-bandwidth product in hertz for the gain stage, or absent when no
			 * source states one. Derived from the printed closed-loop bandwidth where a
			 * row states it (LM386: 300 kHz TYP at gain 20 → product over the loop's
			 * noise gain, shown in the entry); absent lowers to a `null` stamp, which the
			 * consoles run on their class default of 1 MHz and which the
			 * `opamp-gain-bandwidth-default` warning names.
			 */
			readonly gainBandwidthHz?: number;
	  };

/** A region the compiler does not solve. Exists only when the registry fills it. */
export type MacroModel = {
	/**
	 * Which DSP algorithm executes this region — **not which chip this is.**
	 *
	 * A runtime implements a closed set of algorithms and refuses any other by name (see
	 * `IMPLEMENTED_MODELS` in `src/runtime/reference-runtime.ts`); a registry entry names one of
	 * them and carries the part's own numbers in `parameters`. That split is what keeps the
	 * console/ROM invariant true for *parts* as well as for stamps: an MN3007 and an MN3005 are
	 * both a bucket-brigade delay line differing in `stages`, so adding either is registry data
	 * and no runtime change — while a PT2399's digital core is a different algorithm, and
	 * legitimately does need runtime work before it can be heard. (A compander or an OTA is
	 * not an example: both are analog device laws — `compandor`, `ota` — stamped into the
	 * MNA solve, not `modelId`s. The only `modelId: "compander"` in the tree is the fixture
	 * registry's deliberately unimplemented negative control.)
	 *
	 * Deliberately `string` and not a union declared here. The vocabulary belongs to whichever
	 * runtime is executing rather than to this compiler: a second implementer (C++, WASM,
	 * ESP32) holds a shorter list than the reference runtime, and a `decode`d program's
	 * `modelId` is untrusted text from another producer. A closed union here would make the
	 * runtime's check read as vacuous — the same reasoning `unimplementedOperators` records for
	 * taking `readonly string[]`.
	 */
	readonly modelId: string;
	readonly parameters: Readonly<Record<string, number>>;
	/** Port index -> terminal index on the device. `portTerminals[0]` is audio in, `[1]` audio out. */
	readonly portTerminals: readonly number[];
	/**
	 * The `coupled` port's boundary impedances (build-order step 1, spec clause 2): `input` is
	 * the admittance this macro presents to its driver (stamped as an ordinary `conductance`
	 * into the driver's own block), `output` is the source impedance behind its write-back
	 * (stamped as a `macro-audio-source`, which carries the same `sourceOhms` shape
	 * `dc-source` already does). `null` when the part declares no audio boundary at all, which
	 * keeps the port absent rather than defaulted to an ideal (zero-impedance) one nothing in
	 * a registry ever measured.
	 */
	readonly audioPortImpedanceOhms: {
		readonly input: number;
		readonly output: number;
	} | null;
	/**
	 * Device terminal index whose node feeds the `parameter` port's derivation (a clock
	 * network setting a delay time), or `null` when this part has none. Distinct from
	 * `portTerminals`, which is audio only.
	 */
	/**
	 * The source node an LFO reaches a modulated BBD clock on, resolved by
	 * `resolveClockModulationSource`, with the device that steers it.
	 *
	 * A **source node**, not a terminal index, because unlike `parameterTerminal` this node is
	 * not on the delay device at all -- it is the control terminal of a transistor elsewhere in
	 * the clock circuit. `couple.ts` maps it to a block row.
	 */
	readonly modulationNode?: number | null;
	readonly modulationSteeredBy?: string | null;
	/**
	 * The source node the open-OX2 clock law reads (the slow diode's
	 * anode-side divider node), with the discharge transistor, resolved by
	 * `deriveOpenOx2ClockLaw`. A **source node**, like `modulationNode`:
	 * `couple.ts` maps it to a block row.
	 */
	readonly clockLawNode?: number | null;
	readonly clockLawSteeredBy?: string | null;
	/** The open-OX2 law constants, or absent when the form was not recognised. */
	readonly clockLawParams?: ClockLawParams | null;
	readonly parameterTerminal: number | null;
	/**
	 * The clock network's own nominal reference voltage -- part-intrinsic data, like the
	 * impedances above, not a fact `couple.ts` could derive from the netlist. `null` exactly
	 * when `parameterTerminal` is `null`.
	 */
	readonly parameterReferenceVolts: number | null;
	/**
	 * Clock-governed control binding (Phase 4): when the delay macro's clock network contains
	 * a potentiometer or rheostat bound to a control, this carries the physical parameters
	 * so the runtime can dynamically evaluate the live delay time as the knob sweeps.
	 */
	readonly clockControl?: MacroClockControl | null;
	/**
	 * The BTDR-3's Depth ("Room") gangs, one entry per pin pair: the control that moves the
	 * resistance across it and the decay (seconds) at the control's taper fraction 0 and 1, or
	 * null when no pot sits across that pair. Absent unless the part is a reverb module.
	 * See `reverb-depth.ts` for what is the datasheet's and what is chosen.
	 */
	readonly reverbDepth?: readonly (ComposedGainSweep | null)[] | null;
	/**
	 * The VCO pin a fixed-function clocked line holds, and the chip terminal it holds it
	 * against (the part's own analog ground), resolved from the registry entry's
	 * `clockedLine` declaration. The pin itself is the `parameter` terminal; what this adds
	 * is the potential and the return terminal, which the registry states as part data and
	 * the pedal wires.
	 *
	 * Present only on the PT2399 family, and only after the registry entry declares it.
	 * `couple.ts` turns it into a stamp and a per-block port; nothing before that stage
	 * reads it.
	 */
	readonly clockedLine?: {
		readonly holdVolts: number;
		readonly returnTerminal: number;
	} | null;
	/**
	 * Whether `parameters.delaySeconds` was DERIVED from the clock network in the packet, or
	 * DECLARED as a `DelayMs` property and copied through. `null` for a macro whose model has no
	 * delay at all. `clock-law` is the third state: the static base is declared (it sizes the
	 * line and seeds the first samples) while the sweep is derived per sample by the open-OX2
	 * law, so neither "derived" (the number is not) nor "declared" (the behaviour is not) is true.
	 * `pin-current` is the fourth, for a clocked line whose length is integrated from the
	 * current a held VCO pin supplies: the static number is the line's capacity, and the
	 * delay is derived every sample.
	 *
	 * Carried so a consumer can tell a simulated delay from a reported one without re-deriving
	 * it, and so `compile` can warn about the second without refusing it.
	 */
	readonly delayProvenance?: "derived" | "declared" | "clock-law" | "pin-current" | null;
	/** Why derivation did not happen, when `delayProvenance` is `declared`. */
	readonly delayDeclaredReason?: string | null;
	/**
	 * The programs a *declared* composition runs, already checked against the op
	 * vocabulary, or absent for every macro the registry supplied.
	 *
	 * Carried on the macro rather than emitted as a composed block directly, because
	 * `couple.ts` runs between lowering and composition and is what wires a macro's
	 * audio and parameter ports across blocks. A declaration needs exactly that
	 * wiring, so it travels the same road and composition stays the last step.
	 */
	readonly declaredPositions?: readonly ComposedPosition[];
	/** The router a declared program plans, or absent for every registry macro. */
	readonly declaredRouter?: DeclaredRouterPlan | null;
	/** The cited parameter control's node, planned the same way. */
	readonly declaredParameter?: DeclaredParameterPlan | null;
};

export type MacroClockControl = {
	readonly controlId: ControlId;
	readonly taper: TaperKind;
	readonly ohmsAtControlMin: number;
	readonly ohmsAtControlMax: number;
	readonly farads: number;
	readonly stages: number;
	readonly formulaConstant: number;
	/**
	 * Additive intercept (seconds) of the knob-to-delay mapping, evaluated as
	 * `delay = offsetSeconds + stages * formulaConstant * R * farads` everywhere
	 * either runtime reads it. Laws through the origin set 0; the PT2399's
	 * `29.7 ms + 11.46 ms * R_kOhm` sets 0.0297. Required, never defaulted.
	 */
	readonly offsetSeconds: number;
};

/**
 * Why an identification-requiring device was given an `open` law.
 *
 * Recorded at the one place that knows -- the branch in `resolveDevice` that chose it -- rather
 * than re-derived by the reporter from the same predicates. That is deliberate and it is the
 * lesson of two separate defects on 2026-09-03: a reporter that asks its own copy of the
 * resolver's question drifts from it silently, and the drift shows up as a device wired one way
 * and reported another. Here the reporter reads the decision instead of repeating it.
 *
 * `electrically-isolated` has its own dedicated warning (`electrically-isolated-ic`) and is
 * tagged only so `findIcsNotExecuted` can exclude it by the decision rather than by guessing.
 */
export type OpenIcReason =
	| "source-boundary-shell"
	| "registry-arity-mismatch"
	| "electrically-isolated"
	| "charge-pump-declared-rail"
	// A charge-pump part the registry identifies, whose generated rail the document does
	// NOT declare anywhere, but whose supply input carries no declared voltage either --
	// so the rail cannot be derived and the pump is compiled open. The honest counterpart
	// to `charge-pump-declared-rail`: that reason says the rail is modelled (it is, by the
	// document); this one says it is not (nothing states the input it inverts).
	| "charge-pump-no-input"
	// A charge-pump part whose supply input IS declared, but whose output terminal drives
	// nothing else in the solved circuit -- so stamping the derived rail would change
	// nothing except the circuit-wide rail extremes other devices fall back to. Compiled
	// open rather than asserting a rail no load can observe.
	| "charge-pump-output-unloaded"
	| "registry-open"
	| "declared-class-without-model"
	/**
	 * The part is registered with an executable model, but a value that model needs is
	 * per circuit rather than per part and the packet does not state it. The first case:
	 * a CD4046B whose C1/R1 timing network cannot be read from its own connectivity.
	 * The chip is compiled open and the resolution's `insteadOfRefusal` names the missing
	 * component -- never a silent default oscillator.
	 */
	| "per-circuit-model-value-unresolved";

/**
 * Which phase-3 bucket an unmodelled core belongs in (board-p3 row 1).
 *
 * `engineGap` used to mean "an IC was dropped"; phase 3 means "a programmable
 * chip has no program". Those are not the same set: a fixed-function support
 * chip behind an executing macro (`ibanez-dl5`'s 4164 DRAM) and a redundant
 * view of already-modelled behaviour (`boss-oc-2`'s single-terminal divider
 * placeholder) are phase-1 rows wearing the wrong flag. Only the first class
 * builds the phase-3 set.
 */
export type OpenIcGapClass =
	| "programmable-no-program"
	| "support-chip-subsumed"
	| "part-number-miss";

export type DeviceResolution =
	| {
			readonly outcome: "law";
			readonly device: DeviceId;
			readonly law: DeviceLaw;
			/**
			 * Set only on an `open` law for an `ic`/`power-amp`. Absent everywhere else, including
			 * on the `open` a ground symbol or an unwired jack contact gets -- those carry no
			 * element because the symbol has none, which is not a hole in the model.
			 */
			readonly openReason?: OpenIcReason;
			/**
			 * For `declared-class-without-model`: the refusal this `open` replaced, verbatim.
			 *
			 * Carried so the warning is actionable. "No model bound" is a fact; *which* lookup
			 * failed and how is what tells a reader whether the fix is a registry entry, a pinout,
			 * or a packet correction.
			 */
			readonly insteadOfRefusal?: string;
	  }
	| {
			readonly outcome: "macro";
			readonly device: DeviceId;
			readonly macro: MacroModel;
			/**
			 * The part's `outputCouplingFarads`, carried beside the model and never inside it:
			 * stage 2 spends it on capacitor devices and the emitted program does not hold it.
			 */
			readonly outputCouplingFarads?: number;
	  }
	| {
			readonly outcome: "unsupported";
			readonly device: DeviceId;
			readonly reason: string;
	  };

export type LawedNetlist = {
	readonly netlist: Netlist;
	readonly resolutions: readonly DeviceResolution[];
};

// --- stage 4 -----------------------------------------------------------------

export type RegionKind = "linear" | "nonlinear" | "macro";

export type Region = {
	readonly id: string;
	readonly kind: RegionKind;
	readonly devices: readonly DeviceId[];
	readonly nodes: readonly NodeId[];
	/** Set when kind is "macro". */
	readonly macro: MacroModel | null;
	/** Controls whose devices sit inside this region. */
	readonly controls: readonly ControlId[];
};

export type Partitioning = {
	readonly regions: readonly Region[];
	/** Region ids this region's parameters depend on. A dependency graph, not a list. */
	readonly dependencies: Readonly<Record<string, readonly string[]>>;
};

// --- stage 5 / 6 -------------------------------------------------------------

/**
 * A stamp contributes to the MNA system. Values that depend on a control or on the
 * sample rate are left symbolic here and evaluated at initialization, which is what
 * makes a program rate-independent and knob-responsive without re-lowering.
 */
export type Stamp =
	| {
			readonly kind: "conductance";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly siemens: number;
	  }
	| {
			readonly kind: "controlled-conductance";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly control: ControlId;
			readonly taper: TaperKind;
			readonly totalOhms: number;
			readonly side: "upper" | "lower";
			/** Declared-only end resistance; see the law of the same name. 0 is ideal. */
			readonly residualOhms: number;
	  }
	| {
			readonly kind: "controlled-resistance";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly control: ControlId;
			readonly taper: TaperKind;
			readonly minOhms: number;
			readonly maxOhms: number;
	  }
	| {
			readonly kind: "optocoupler";
			readonly ldrA: NodeId;
			readonly ldrB: NodeId;
			readonly ledAnode: NodeId;
			readonly ledCathode: NodeId;
			readonly ledThresholdVolts: number;
			readonly ledTransconductance: number;
			readonly ldrMinOhms: number;
			readonly ldrMaxOhms: number;
			readonly ldrPowerLawCoefficientOhms?: number;
			readonly ldrPowerLawExponent?: number;
			/**
			 * Measured table, same contract as the law of the same name: log-log linear
			 * interpolation between bracketing points, end-segment slope outside, clamp to
			 * `[ldrMinOhms, ldrMaxOhms]`, current <= 0 takes `ldrMaxOhms`, table wins over
			 * the power-law pair. Absent keeps older programs behavior-neutral.
			 */
			readonly ldrTableCurrentAmps?: readonly number[];
			readonly ldrTableOhms?: readonly number[];
	  }
	| {
			/** Trapezoidal companion; the conductance is 2C/dt, so it needs the rate. */
			readonly kind: "capacitor";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly farads: number;
			readonly stateIndex: number;
	  }
	| {
			/** Trapezoidal companion; the conductance is dt/2L, so it needs the rate. */
			readonly kind: "inductor";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly henries: number;
			readonly stateIndex: number;
			/**
			 * Series winding resistance, ohms. Absent means the law carried no value -- either the
			 * packet declared `unknown` or it said nothing -- and the branch is stamped lossless,
			 * which is the behaviour every corpus packet has today. It is never defaulted to zero,
			 * because absent and zero are different claims: see the `inductance` law.
			 */
			readonly seriesResistanceOhms?: number;
	  }
	| {
			readonly kind: "diode";
			readonly anode: NodeId;
			readonly cathode: NodeId;
			readonly saturationCurrent: number;
			readonly emissionCoefficient: number;
			readonly thermalVoltage: number;
			readonly breakdownVolts: number;
			readonly seriesResistance?: number;
			readonly device?: string;
			readonly isLed?: boolean;
	  }
	| {
			readonly kind: "switch";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly control: ControlId;
			readonly onOhms: number;
			readonly offOhms: number;
	  }
	| {
			/** One throw of a selector: closed only while the control selects it. */
			readonly kind: "selector";
			readonly common: NodeId;
			readonly throwNode: NodeId;
			readonly control: ControlId;
			readonly throwIndex: number;
			readonly throwCount: number;
			readonly onOhms: number;
			readonly offOhms: number;
	  }
	| {
			/**
			 * A supply between two nodes, not a potential asserted against ground.
			 *
			 * A battery names both terminals and 8 corpus packets return theirs to
			 * something other than ground; asserting `V(positive) = volts` there ties the
			 * wrong node to the supply and discards the span the source declares. A
			 * one-terminal rail sets `negative` to ground, which is what it means.
			 */
			readonly kind: "dc-source";
			readonly positive: NodeId;
			readonly negative: NodeId;
			readonly volts: number;
			readonly sourceIndex: number;
			/**
			 * Series source impedance in ohms. `0` is an ideal source and reduces the stamp
			 * exactly to the ideal form, so this is safe to ignore only when zero.
			 *
			 * This is what makes a rail's voltage depend on what the circuit draws from it —
			 * the "supply state" step of the power-domain rail/sag contract, and the thing
			 * that separates a battery from an adapter. See
			 * `thoughts/shared/experiments/power-domain-rail-sag-contract/`.
			 */
			readonly sourceOhms: number;
			/**
			 * A source the compiler synthesized to model a part's own pin, not a supply the
			 * document declares. The PT2399's VCO pin is held at 2.5 V by the chip; this is
			 * that hold, and its branch current is the delay law's input.
			 *
			 * Kept out of `getSupplies()` and the supply-current telemetry for the same reason
			 * it exists: it is not a pedal supply, and reporting it as one would invite a
			 * caller to retarget a chip pin through the supply API. The solver treats it as
			 * any other source. Absent on every source the document declares, so existing
			 * programs are unchanged.
			 */
			readonly internal?: boolean;
	  }
	| {
			/**
			 * A sine EMF between two nodes, in series with `sourceOhms`, exactly as `dc-source`
			 * sits between two nodes rather than asserting a potential against ground.
			 *
			 * **A separate operator rather than a field on `dc-source`.** A runtime that predates
			 * this kind refuses a program carrying it by name, which is the cartridge lockout the
			 * plan requires; an extra field would have let such a runtime execute a mains inlet as
			 * a 120 V battery — plausible, silent and completely wrong, which is the defect this
			 * operator exists to remove.
			 *
			 * The waveform is `amplitudeVolts * sin(2*pi*frequencyHz*t)`, with `t` measured from
			 * the runtime's `prepare`. There is no phase and no DC offset: nothing in the source
			 * states either, and a field no packet can fill is a field nothing checks. At `t = 0`
			 * the EMF is 0, which is also what ngspice's initial transient solution reports for
			 * `SIN(0 a f)` — measured, not assumed.
			 */
			readonly kind: "ac-source";
			readonly positive: NodeId;
			readonly negative: NodeId;
			readonly amplitudeVolts: number;
			readonly frequencyHz: number;
			readonly sourceIndex: number;
			readonly sourceOhms: number;
	  }
	| {
			readonly kind: "bjt";
			readonly base: NodeId;
			readonly collector: NodeId;
			readonly emitter: NodeId;
			readonly polarity: "npn" | "pnp";
			readonly saturationCurrent: number;
			readonly forwardBeta: number;
			readonly reverseBeta: number;
			readonly thermalVoltage: number;
			/**
			 * Excess collector-base leakage beyond the ideal junction, in amps, or 0.
			 *
			 * This is germanium's defining electrical difference and the reason a Fuzz Face
			 * biases at all: the leakage flowing out of the base through its bias resistor is
			 * what sets the operating point, which is also why those pedals drift with
			 * temperature. Ebers-Moll's ideal reverse current is the declared saturation
			 * current, around 1 nA, and a real germanium part leaks 100 to 1000 times that.
			 */
			readonly leakageAmps: number;
	  }
	| {
			readonly kind: "fet";
			readonly gate: NodeId;
			readonly drain: NodeId;
			readonly source: NodeId;
			readonly channel: "n" | "p";
			readonly thresholdVolts: number;
			readonly transconductance: number;
			readonly channelLengthModulation: number;
			/** See the `fet` device law: 0 keeps the legacy hard cutoff. */
			readonly subthresholdVolts: number;
			/** See the `fet` device law: 0 means an insulated gate and stamps nothing. */
			readonly gateSaturationCurrent: number;
			readonly gateOnsetVolts: number;
			readonly gateScaleVolts: number;
			/**
			 * See the `fet` device law. Absent on a JFET stamp (which keeps its
			 * previous shape bit-identically); present on a MOSFET stamp, where
			 * the runtime stamps the body diode inside the fet solve.
			 */
			readonly bodySaturationCurrent?: number;
			readonly bodyEmissionCoefficient?: number;
	  }
	| {
			readonly kind: "triode";
			readonly grid: NodeId;
			readonly cathode: NodeId;
			readonly plate: NodeId;
			readonly mu: number;
			readonly kg1: number;
			readonly kp: number;
			readonly kvb: number;
			readonly ex: number;
			readonly gridSaturationCurrent: number;
			readonly gridOnsetVolts: number;
			readonly gridScaleVolts: number;
			/**
			 * Contact potential, added to `Vgk` inside the Koren exponent.
			 *
			 * A standard term in this model that this law omitted. It is load-bearing, not a
			 * correction: the published Koren 12AX7 set reproduces RCA's typical point to +2% with
			 * `Vct = 0.5` and to **-58%** without it. A fit made against a law that has no `Vct`
			 * must absorb it by distorting the other coefficients, which is what an `ex` of 1.0
			 * and a `kvb` of 9707 look like. `0` reproduces the previous behaviour exactly.
			 */
			readonly contactPotentialVolts: number;
	  }
	| {
			readonly kind: "pentode";
			readonly grid: NodeId;
			readonly cathode: NodeId;
			readonly plate: NodeId;
			readonly screen: NodeId;
			readonly mu: number;
			readonly kg1: number;
			readonly kp: number;
			readonly kvb: number;
			readonly ex: number;
			readonly gridSaturationCurrent: number;
			readonly gridOnsetVolts: number;
			readonly gridScaleVolts: number;
			/**
			 * Contact potential, added to `Vgk` inside the Koren exponent.
			 *
			 * A standard term in this model that this law omitted. It is load-bearing, not a
			 * correction: the published Koren 12AX7 set reproduces RCA's typical point to +2% with
			 * `Vct = 0.5` and to **-58%** without it. A fit made against a law that has no `Vct`
			 * must absorb it by distorting the other coefficients, which is what an `ex` of 1.0
			 * and a `kvb` of 9707 look like. `0` reproduces the previous behaviour exactly.
			 */
			readonly contactPotentialVolts: number;
			/**
			 * The screen's share of the plate current, stamped as a screen<->cathode source
			 * `screenCurrent = plateCurrent * screenShare`. `0` is a no-op (no screen source), so a
			 * law without a screen figure behaves exactly as before. See the DeviceLaw field for
			 * why a share rather than a fixed current.
			 */
			readonly screenShare: number;
	  }
	| {
			/**
			 * One plate of a vacuum rectifier against its cathode. A dual diode is **two of
			 * these** sharing a cathode node, which is what it is electrically -- one envelope,
			 * two independent conduction paths -- so no operator has to know about envelopes.
			 *
			 * Needs no auxiliary row: it is a two-terminal nonlinear conductance, exactly like a
			 * junction diode, and unlike one it carries no exponential.
			 */
			readonly kind: "tube-diode";
			readonly plate: NodeId;
			readonly cathode: NodeId;
			readonly perveance: number;
			readonly exponent: number;
	  }
	| {
			readonly kind: "transformer";
			readonly primaryPlus: NodeId;
			readonly primaryMinus: NodeId;
			readonly secondaryPlus: NodeId;
			readonly secondaryMinus: NodeId;
			readonly turnsRatio: number;
			readonly sourceIndex: number;
			/**
			 * Copper loss for this winding pair, as the loop resistance **referred to the
			 * primary**: `R_primary + turnsRatio^2 * R_secondary`. One number rather than two,
			 * because the constraint row carries a single auxiliary unknown (the primary current)
			 * and a series impedance there is one matrix entry -- the same shape `input-source`
			 * already uses. Absent means the windings declared nothing and the transformer is
			 * ideal, which is every corpus packet today.
			 *
			 * **This is copper only.** A real iron-core transformer also has core loss
			 * (hysteresis and eddy currents) and leakage inductance, and at low frequencies core
			 * loss is typically the LARGER damping term. Neither is modelled here, so a null
			 * result from adding this does not clear the ideal-transformer hypothesis -- see
			 * ledger 27.
			 */
			readonly seriesResistanceOhms?: number;
	  }
	| {
			readonly kind: "input-source";
			readonly node: NodeId;
			readonly sourceIndex: number;
			/**
			 * The index into the program's `inputChannels` list that drives this source. Set only
			 * when the document declares MORE THAN ONE input channel; a one-input program omits it,
			 * so a single-input pedal's compiled program stays byte-identical to one compiled before
			 * multi-channel inputs existed. The runtime reads `inputs[stamp.channel]` for this
			 * source instead of the single input buffer.
			 */
			readonly channel?: number;
	  }
	| {
			readonly kind: "ideal-opamp";
			readonly plus: NodeId;
			readonly minus: NodeId;
			readonly output: NodeId;
			/**
			 * Open-loop DC gain, dimensionless.
			 *
			 * A class default of 1e5 was used for every op-amp in the corpus while 31 of 52 declared
			 * something else -- 200k on 21 of them, 300k on five, and 3000 on one. Every measurement of
			 * op-amp stiffness, the saturation band and the step limiter was taken at the default.
			 */
			readonly openLoopGain: number;
			/**
			 * Gain-bandwidth product in hertz, or `null` when no source states one for this section.
			 *
			 * Both consoles read this field for the dominant pole at `gainBandwidthHz / openLoopGain`;
			 * `null` runs the consoles' class default of 1 MHz, which was the only value every op-amp
			 * had before this field existed. The number of sections left on that default is the
			 * `opamp-gain-bandwidth-default` warning, so the default is visible rather than hidden.
			 * Unrailed sections are virtual shorts with no pole, so the field is inert for them.
			 */
			readonly gainBandwidthHz: number | null;
			/**
			 * Input bias current drawn by the plus input, in amperes, signed: positive is conventional
			 * current from the external circuit INTO the pin. A constant current leaving the plus node
			 * (a right-hand-side term on that node's row; no matrix entry, no extra unknown), in the
			 * operating point and in the transient, railed or not. **Omitted when the section states
			 * none (or states zero)**, so a program without it is byte-identical to one compiled before
			 * the field existed.
			 */
			readonly inputBiasPlusAmps?: number;
			/** Input bias current drawn by the minus input; same convention and omission rule. */
			readonly inputBiasMinusAmps?: number;
			/**
			 * Input offset voltage in volts, omitted when none is stated. The railed branch reads the
			 * differential `v(+) - v(-) + inputOffsetVolts` wherever it reads one (the saturation band,
			 * the step limiter, the pole's state); the unrailed virtual-short row becomes
			 * `v(+) - v(-) = -inputOffsetVolts`, so a follower outputs `in + inputOffsetVolts`.
			 */
			readonly inputOffsetVolts?: number;
			readonly sourceIndex: number;
			readonly railHigh: number | null;
			readonly railLow: number | null;
	  }
	| {
			/**
			 * The `coupled` port's load side (build-order step 1, spec clause 2): a same-sample
			 * voltage source whose magnitude is a named macro's current write-back rather than a
			 * value carried on the stamp, with a series `sourceOhms` exactly as `dc-source`
			 * already has -- the port carries value **and** admittance, never a bare sample. The
			 * runtime resolves `macroId` to whichever macro block declares `audioOut: true` with
			 * that id; there is exactly one such block in every program this compiler emits,
			 * because `couple.ts` only ever wires a macro's own output to one downstream stamp.
			 *
			 * Single-ended (implicit ground return), matching `input-source`'s shape rather than
			 * `dc-source`'s two-node one: a macro's boundary equivalent is a tap into one net, not
			 * a floating supply between two named terminals.
			 */
			readonly kind: "macro-audio-source";
			readonly node: NodeId;
			readonly macroId: string;
			readonly sourceOhms: number;
			readonly sourceIndex: number;
	  }
	| {
			/** Voltage-Controlled Current Source (VCCS), representing an OTA transconductance cell. */
			readonly kind: "vccs";
			readonly outP: NodeId;
			readonly outN: NodeId;
			readonly inP: NodeId;
			readonly inN: NodeId;
			readonly transconductance: number;
			readonly biasVolts?: number;
	  }
	| {
			readonly kind: "ota";
			readonly plus: NodeId;
			readonly minus: NodeId;
			readonly bias: NodeId;
			readonly output: NodeId;
			readonly vee: NodeId;
			readonly saturationCurrent: number;
			readonly thermalVoltage: number;
	  }
	| {
			/**
			 * Linear-control VCA cell (lowered from the `linear-vca` law).
			 * Current proportional to the input current, scaled by the
			 * control voltage over `vrefVolts`. Reads the control node and
			 * draws nothing from it.
			 */
			readonly kind: "linear-vca";
			readonly plus: NodeId;
			readonly minus: NodeId;
			readonly output: NodeId;
			readonly control: NodeId;
			readonly inputSiemens: number;
			readonly vrefVolts: number;
			readonly minGain: number;
	  }
	| {
			/**
			 * dbx-style VCA gain cell (lowered from the `dbx-vca` law).
			 * Current proportional to the input current, scaled by the
			 * exponential dB gain over the smoothed SUSTAIN-coupled rest
			 * plus the smoothed log-domain envelope plus the shutdown in
			 * `stateIndex`/`stateIndex + 1`/`stateIndex + 2`/`stateIndex + 3`
			 * (control, envelope, prime, shutdown). Reads the control node and
			 * draws nothing from it.
			 */
			readonly kind: "dbx-vca";
			readonly plus: NodeId;
			readonly minus: NodeId;
			readonly output: NodeId;
			readonly control: NodeId;
			readonly inputSiemens: number;
			readonly sustainGain: number;
			readonly sustainRef: number;
			readonly envelopeSlope: number;
			readonly kneeBaseVolts: number;
			readonly kneeTrack: number;
			readonly attackSeconds: number;
			readonly releaseSeconds: number;
			readonly releaseSlowdown: number;
			readonly releaseShape: number;
			readonly releaseMaxSeconds: number;
			readonly shutdownEdgeVolts: number;
			readonly shutdownGain: number;
			readonly primeRiseSeconds: number;
			readonly primeFallSeconds: number;
			readonly shutdownAttackSeconds: number;
			readonly shutdownFastSeconds: number;
			readonly shutdownSlowSeconds: number;
			readonly primeRefCurrent: number;
			readonly minGainDb: number;
			readonly maxGainDb: number;
			/** Smoothed-control state slot; envelope, prime, shutdown follow it. */
			readonly stateIndex: number;
	  }
	| {
			readonly kind: "logic-divider";
			readonly clockNode: NodeId;
			readonly qNode: NodeId;
			readonly gndNode: NodeId;
			readonly thresholdVolts: number;
			readonly highVolts: number;
			readonly sourceIndex: number;
			readonly stateIndex: number;
	  }
	| {
			/**
			 * The `d-flip-flop` law lowered: one D-type flip-flop with asynchronous
			 * set/reset. Two auxiliary rows (Q, /Q) and three state slots (Q, /Q,
			 * previous clock). The threshold and the driven high are read from the
			 * solved VDD/VSS pins every sample, so nothing here is a volt constant.
			 */
			readonly kind: "d-flip-flop";
			readonly clockNode: NodeId;
			readonly dNode: NodeId;
			readonly setNode: NodeId;
			readonly resetNode: NodeId;
			readonly qNode: NodeId;
			readonly qBarNode: NodeId;
			readonly vddNode: NodeId;
			readonly vssNode: NodeId;
			readonly sourceIndex: number;
			readonly sourceIndex2: number;
			readonly stateIndex: number;
	  }
	| {
			/**
			 * The `shift-register` law lowered: one 4-stage half. Four auxiliary rows
			 * (Q1..Q4) and five state slots (Q1..Q4, previous clock). Output high and
			 * input threshold are read from the solved VDD/VSS pins every sample.
			 */
			readonly kind: "shift-register";
			readonly clockNode: NodeId;
			readonly dNode: NodeId;
			readonly resetNode: NodeId;
			readonly q1Node: NodeId;
			readonly q2Node: NodeId;
			readonly q3Node: NodeId;
			readonly q4Node: NodeId;
			readonly vddNode: NodeId;
			readonly vssNode: NodeId;
			/** First of the four auxiliary rows; the others follow at +1 .. +3. */
			readonly sourceIndex: number;
			readonly stateIndex: number;
	  }
	| {
			readonly kind: "clock-driver";
			readonly cp1: NodeId;
			readonly cp2: NodeId;
			readonly vgg: NodeId;
			readonly vdd: NodeId;
			readonly ox1: NodeId;
			/**
			 * The part's own GND pin, which is **not** circuit ground.
			 *
			 * The clock phases swing between the two supply pins. Before this row existed the
			 * stamp swung them between `vdd` and literal ground, which is right only when the
			 * GND pin happens to sit there -- and a faithful +9 V transcription puts it on the
			 * positive rail instead, leaving `vdd` at ground and every output pinned at zero.
			 * `boss-ch-1` and `boss-dm-3` were both silent for exactly that reason.
			 */
			readonly gnd: NodeId;
			readonly defaultFrequency: number;
			readonly stateIndex: number;
			readonly sourceIndex: number;
	  }
	| {
			readonly kind: "analog-switch";
			readonly a: NodeId;
			readonly b: NodeId;
			readonly control: NodeId;
			readonly onOhms: number;
			readonly offOhms: number;
			readonly thresholdVolts: number;
	  }
	| {
			/**
			 * The two *active* parts of a compandor channel: the full-wave averaging
			 * rectifier and the variable-gain cell.
			 *
			 * Everything else in the datasheet's Figure 5 -- the five internal resistors,
			 * the band-gap reference and the output op-amp -- lowers to ordinary
			 * `conductance`, `dc-source` and `ideal-opamp` stamps, so the runtime gained
			 * no new linear machinery for this part and the external circuit decides what
			 * the chip does. See `lower.ts`'s `compandor` case.
			 */
			readonly kind: "compandor";
			/** Pin 2/15, RECT_IN. Drives the detector through `r1`. */
			readonly rectIn: NodeId;
			/** Pin 1/16, CRECT. The averaging node; the packet's own cap sets `tau`. */
			readonly rectCap: NodeId;
			/** Pin 3/14, G_CELL_IN. The gain cell's signal input, through `r2`. */
			readonly cellIn: NodeId;
			/**
			 * Pin 5/12, INV_IN -- the internal op-amp's summing node, which is where the
			 * gain cell delivers its output *current*.
			 *
			 * Not the chip's OUTPUT pin. The gain cell is a current source and the op-amp
			 * converts that current to a voltage through whatever feedback the packet
			 * hangs on pin 6; injecting into the output pin instead would make the gain
			 * depend on the output loading rather than on the feedback resistor.
			 */
			readonly sumNode: NodeId;
			/** The internal 1.8 V band-gap node, allocated by lowering. */
			readonly vref: NodeId;
			readonly r1: number;
			readonly r2: number;
			readonly r5: number;
			readonly iBias: number;
			readonly stateIndex: number;
	  }
	| {
			/**
			 * Spring reverb tank. See the `spring-reverb` device law for why this is an
			 * operator rather than something MNA can produce.
			 *
			 * Two single-ended ports, both stamped the way the rest of this file stamps a
			 * source with an internal impedance: the input pair is the drive coil's load, and
			 * the output pair is a Thevenin source at the pickup's rated impedance whose value
			 * is the tank's own delayed, dispersed, decaying output. `sourceIndex` names the
			 * auxiliary row that carries it, and doubles as this tank's runtime state key --
			 * unique per stamp within a block, because `lower.ts` allocates it that way.
			 */
			readonly kind: "spring-reverb";
			readonly inputPlus: NodeId;
			readonly inputMinus: NodeId;
			readonly outputPlus: NodeId;
			readonly outputMinus: NodeId;
			readonly inputOhms: number;
			readonly outputOhms: number;
			readonly delaySeconds: number;
			readonly decaySeconds: number;
			readonly dispersionStages: number;
			readonly sourceIndex: number;
	  }
	| {
			readonly kind: "comparator";
			readonly plus: NodeId;
			readonly minus: NodeId;
			readonly output: NodeId;
			readonly vee: NodeId;
			readonly pullDownOhms: number;
			readonly floatOhms: number;
			readonly sensitivity: number;
	  }
	| {
			/**
			 * The CD4046B PLL: VCO, both phase comparators, phase pulses, demodulator
			 * follower and supply zener, in one operator because the blocks share pins
			 * and state (the VCO output is the comparator input in every PLL, and both
			 * comparators read the same two pins).
			 *
			 * **Every output is driven through a 1-ohm conductance to the VSS pin**, the
			 * same output impedance the `logic-divider` and `d-flip-flop` stamps use, not
			 * an auxiliary row. The three-state phase-comparator-II output is expressed by
			 * lowering that conductance to 1 nS when both drivers are off; the loop
			 * filter's capacitor then holds the control voltage, which is exactly what
			 * the datasheet says the open output does ("the voltage on the capacitor of
			 * the low-pass filter [is held] constant", SCHS043B p.3-128).
			 *
			 * The supply pins ride the stamp: every high level is VDD's solved voltage,
			 * every low is VSS's, and the logic threshold is the solved mid-supply. No
			 * constant supply is frozen into a program.
			 *
			 * **State, six slots from `stateIndex`:** phase, previous signal bit, VCO
			 * output level, previous comparator bit, phase-comparator-I level,
			 * phase-comparator-II driver (0 n-on, 1 p-on, 2 off). The three discrete
			 * values must be exact whatever absolute slots they land on: the DC
			 * operating-point solve perturbs every EVEN index of the block's whole state
			 * array (5e-6 * n, to break a relaxation oscillator's symmetric solution), so
			 * a law that assumes its own `stateIndex` parity is wrong. Both consoles zero
			 * those three values on the first transient sample and quantise them on every
			 * committed sample; the phase and the two levels are analog and harmless to
			 * perturb (they are recomputed on the first sample). The once-per-sample
			 * guard is the runtime's own per-stamp guard, not a state slot.
			 *
			 * The VCO output uses a polyBLEP band-limited square on the accumulated
			 * phase, so an edge that falls between samples is placed at its sub-sample
			 * time instead of being quantised to the sample grid. See the consoles'
			 * `phaseLockedLoopVcoLevel`.
			 */
			readonly kind: "phase-locked-loop";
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
			readonly vddNode: NodeId;
			readonly vssNode: NodeId;
			/** R1 to VSS, ohms, resolved from the packet. Always positive. */
			readonly r1Ohms: number;
			/** R2 to VSS, ohms; 0 means the pin is open, which is no offset. */
			readonly r2Ohms: number;
			readonly c1Farads: number;
			readonly pinCapacitanceFarads: number;
			readonly demodOffsetVolts: number;
			readonly zenerVolts: number;
			readonly zenerOhms: number;
			readonly stateIndex: number;
	  }
	| {
			/**
			 * The `timer-555` law lowered: one latch, committed once per solver step from the
			 * previous step's solved pin voltages and held for the whole step.
			 *
			 * **What is held is the latch, and so the discharge switch and the OUT level.** A flip
			 * the comparators see during step n takes effect at the start of step n + 1, so an
			 * event is quantised to the solver step and a phase shorter than one step is not
			 * resolved: the model keeps the discharge switch closed for a whole step even if the
			 * real transistor would have opened it after a fraction of one. There is no sub-step
			 * reconstruction, and a phase between the datasheet's timing floor and one step is
			 * quantised without a diagnostic (the compile-time warning is against the floor).
			 *
			 * **Outputs are Norton sources between the pin and the chip's GND pin, no auxiliary
			 * rows.** OUT is a conductance of `1/outputOhms` carrying the level for the current
			 * latch state, relative to the solved VCC-to-GND voltage, except that a high pin at
			 * or above its level is the 1 pS floor with no current (the high state sources only,
			 * see the law); DISCH is the discharge
			 * conductance to GND while the latch is low, and a 1 pS numerical floor while it is
			 * high (not a part fact: the table's off-state current has no test voltage).
			 *
			 * **State, one slot at `stateIndex`:** the latch (1 = OUT high). The DC operating-point
			 * solve perturbs every even absolute slot, so every read quantises (`>= 0.5`).
			 */
			readonly kind: "timer-555";
			readonly trigNode: NodeId;
			readonly thresNode: NodeId;
			readonly controlNode: NodeId;
			readonly resetNode: NodeId;
			readonly outNode: NodeId;
			readonly dischNode: NodeId;
			/** The VCC pin. Named like the flip-flop's and the PLL's supply pins, which the consoles share. */
			readonly vddNode: NodeId;
			/** The GND pin, which is the return every driven level and every threshold is read against. */
			readonly vssNode: NodeId;
			readonly thresholdFraction: number;
			readonly triggerFraction: number;
			readonly resetThresholdVolts: number;
			readonly outputHighDropVolts: number;
			readonly outputHighOhms: number;
			readonly outputLowOffsetVolts: number;
			readonly outputLowOhms: number;
			readonly dischargeOnOhms: number;
			/** 1 when the CONT node is the reference (a source holds it), 0 for the divider tap. */
			readonly controlDriven: 0 | 1;
			readonly stateIndex: number;
	  };

/**
 * One operator the runtime must implement to execute a program: a stamp's kind.
 *
 * Named separately from `Stamp` because it is the unit of the **cartridge lockout** —
 * `Program.requiredOperators` is a list of these, and a runtime missing one refuses the
 * program instead of executing the rest. Derived from the union rather than written out,
 * so a new stamp kind cannot be added without joining the declared set.
 */
export type OperatorKind = Stamp["kind"];

export type StampPartition = {
	/**
	 * The full nonlinear port set for this block: every row some stamp's law actually writes,
	 * sorted and de-duplicated, strictly excluding ground (node 0).
	 */
	readonly portRows: readonly number[];
	/** Indices into `block.stamps` that are linear (`stampPortRows === null`). */
	readonly linearStampIndices: readonly number[];
	/** Indices into `block.stamps` that are nonlinear (`stampPortRows !== null`). */
	readonly nonlinearStampIndices: readonly number[];
	/** Indices into `block.stamps` that are constant (no control, state, or signal dependency). */
	readonly constantStampIndices: readonly number[];
	/** Indices into `block.stamps` that read a control knob. */
	readonly controlStampIndices: readonly number[];
	/** Indices into `block.stamps` that carry dynamic/reactive state (capacitors, inductors, logic dividers, etc.). */
	readonly dynamicStampIndices: readonly number[];
};

export type SparseSchedule = {
	readonly ops: readonly number[];
	/** Number of stored entries: the pattern plus its fill-in. */
	readonly slots: number;
	readonly factorCount: number;
	/** Slot -> matrix row/column, for gathering the stamped dense matrix into `values`. */
	readonly gatherRow: readonly number[];
	readonly gatherColumn: readonly number[];
	readonly size: number;
	/** Multiply-adds the schedule performs, against what the dense elimination would. */
	readonly sparseOps: number;
	readonly denseOps: number;
	/** Pivot steps that had to fall back to a not-provably-nonzero entry. Diagnostic. */
	readonly unprovenPivots: number;
};

export type Block =
	| {
			readonly kind: "mna";
			readonly id: string;
			/**
			 * How many node unknowns this block solves. Always `nodeIds.length` — the two are
			 * set together at the single site that builds them (`lowerRegion`), and this one
			 * exists because the runtime reads it in its innermost loops.
			 */
			readonly nodeCount: number;
			/**
			 * Row index -> the source `NodeId` that row stands for. `nodeIds[0]` is always
			 * `GROUND`, because the runtime pins row 0 and starts its gmin loop at 1.
			 *
			 * **A block's rows are numbered 0..nodeCount-1, not by the node ids the document
			 * authored.** They used to be the same thing: the row index *was* the authored id,
			 * so a block's matrix was sized by the largest node label in its region rather than
			 * by how many nodes it has. Two things then inflated it independently — a document
			 * numbering a net `900` (`jhs-424-gain-stage` labels its +10 V rail that, and got a
			 * 909-unknown matrix for a 30-node circuit), and a multi-region document, where
			 * regions are node-disjoint but each one's matrix still spanned the *global* id
			 * range up to its own maximum (`boss-os-2`: 46 regions, the driven one sized 354).
			 * Corpus-wide that was 77,062 analog rows where 4,829 nodes exist, and the padding
			 * rows carried nothing but `gmin`.
			 *
			 * This array is the inverse map, and it is not optional bookkeeping: several
			 * consumers bridge a solved row back to a declared net — the ngspice deck names
			 * (`scripts/lib/program-to-spice.ts`, which must stay in the same namespace as
			 * `source-to-spice.ts` or parity compares two different nodes and still reports
			 * agreement), the declared-rail check in `report-transistor-bias.ts`, and the node
			 * labels `report-signal-path.ts` and `render-v2-audio.ts --held` print. Use
			 * `blockNodeIndex` for the forward direction.
			 *
			 * Every node of every device in the region is kept, including terminals no device
			 * law stamps (an op-amp's `vcc`/`vee`). The renumbering is a bijection on the
			 * region's node set, so no node is removed and nothing about what the block models
			 * changes.
			 */
			readonly nodeIds: readonly NodeId[];
			/** Extra unknowns for voltage sources and op-amp outputs. */
			readonly auxCount: number;
			readonly stamps: readonly Stamp[];
			/**
			 * Compile-time stamp partition for linear/nonlinear, control, and constant stamps.
			 * Derived once at compile time and emitted on the program as data.
			 */
			readonly stampPartition: StampPartition;
			/**
			 * Compile-time static sparse elimination schedule.
			 * Derived once at compile time and emitted on the program as data.
			 */
			readonly sparseSchedule: SparseSchedule | null;
			readonly stateCount: number;
			/**
			 * No stamp here has to be re-evaluated inside a Newton loop, so the block solves in
			 * a single pass. Read by the runtime to choose between one solve and the iteration
			 * cap, and derived from the stamps rather than from the region's device list — see
			 * `stampNeedsNewton`.
			 *
			 * Stated positively rather than as `nonlinear` because it is a **licence**: the
			 * false case costs iterations, and the true case is what later build steps are
			 * allowed to exploit. A flag whose safe default is `false` should read as the thing
			 * being claimed.
			 */
			readonly linear: boolean;
			/**
			 * No stamp here reads a control, so this block's coefficients do not change when a
			 * knob moves.
			 *
			 * The other half of "may this be factored once at load". `linear` alone is not
			 * enough and the difference is not bookkeeping: gate 1c measured a state-space
			 * realisation derived at one control position and evaluated at another to be wrong
			 * by 80% of the signal (`4.19e-02` against a `5.23e-02` reference RMS). So a
			 * precomputation gated on `linear` alone would be exact on the fixture that derived
			 * it and wrong on the same circuit one knob-turn later.
			 *
			 * Also from the stamps, because a control-bearing *device* need not lower to a
			 * control-bearing stamp: a switched jack's `port-engage` contact becomes a plain
			 * conductance.
			 */
			readonly controlFree: boolean;
			/**
			 * True when symbolic elimination (DK reduction) is applied to this block. The
			 * admission rule is owned by `shouldEliminate` -- a nonlinear block with port rows
			 * is admitted when the dense-vs-sparse cost rule admits it, or when the document
			 * opts in for convergence (`convergenceOptIn`), which overrides the cost veto and
			 * nothing else.
			 */
			readonly eliminate: boolean;
			/**
			 * Set (to `true`) when the document declares `convergence-opt-in`, so that
			 * `shouldEliminate` and its re-derivation in `withStamp` apply the opt-in to this
			 * block. Compiler-internal: the runtime reads only `eliminate`. Absent (rather
			 * than `false`) for a document that does not opt in, so a non-opting program is
			 * byte-identical to one lowered before this flag existed.
			 */
			readonly convergenceOptIn?: boolean;
			/** Null when this region does not contain the circuit's input jack. */
			readonly inputNode: NodeId | null;
			/** Null when this region does not contain the circuit's output jack. */
			readonly outputNode: NodeId | null;
			/**
			 * Where the operating-point solve starts, for nodes whose initial value decides
			 * which of several DC solutions the block settles into. Empty for the ordinary
			 * case of a circuit with one solution.
			 */
			readonly operatingPointSeeds: readonly OperatingPointSeed[];
	  }
	| {
			readonly kind: "macro";
			/** See `MacroModel.declaredPositions`; consumed by composition. */
			readonly declaredPositions?: readonly ComposedPosition[] | null;
			/** The router as resolution planned it, before `couple.ts` can see other blocks. */
			readonly declaredRouter?: DeclaredRouterPlan | null;
			/** The cited parameter control's node, planned the same way. */
			readonly declaredParameter?: DeclaredParameterPlan | null;
			/** Wired by `couple.ts` from `declaredRouter`, the same way `parameter` is. */
			readonly router?: ComposedRouter | null;
			readonly id: string;
			/**
			 * The DSP algorithm this block executes, copied from the registry's `MacroModel` —
			 * see `MacroModel.modelId` for what it names and why it is not a chip number.
			 *
			 * This is the block's whole instruction: the runtime's dispatch reads it, and
			 * `Program.requiredModels` declares it so a runtime that lacks the algorithm refuses
			 * the program by name at load instead of executing some other algorithm's code.
			 */
			readonly modelId: string;
			readonly parameters: Readonly<Record<string, number>>;
			/**
			 * The `coupled` port's driver side (build-order step 1, spec clause 2): the block and
			 * node this macro taps for its audio input. Same-sample and read-only from here --
			 * the *loading* this represents is stamped as a `conductance` into `block` itself, not
			 * modelled at this port, which is why this port carries no admittance of its own: it
			 * is a `Voc`-side tap, not the `Yin` (see `MacroModel.audioPortImpedanceOhms.input`,
			 * which is where that admittance is declared and stamped from).
			 */
			readonly audioIn: {
				readonly block: string;
				readonly node: NodeId;
			} | null;
			/**
			 * The `coupled` port's load side: `null` unless some block carries a
			 * `macro-audio-source` stamp naming this macro's `id`. Carried on the macro rather
			 * than derived, so the macro's own audio-out existence is a program fact rather than
			 * something a consumer has to search every block's stamps to learn.
			 */
			readonly audioOut: boolean;
		/**
		 * Whether this block's `parameters.delaySeconds` came from the packet's own clock
		 * network or from a `DelayMs` typed into the source. See `MacroModel.delayProvenance`.
		 */
		readonly delayProvenance?: "derived" | "declared" | "clock-law" | "pin-current" | null;
			readonly delayDeclaredReason?: string | null;
			/**
			 * Set when this part declares a modulation input, the document wires it, and
			 * admission refused it -- the difference between a flanger and a fixed comb filter.
			 * `null`/absent when the port was admitted or the part has none.
			 */
			readonly modulationRefusal?: string | null;
			/**
			 * The `parameter` port (build-order step 1, spec clause 1): present only when
			 * admission proved the PURITY precondition -- the derivation reads nothing but this
			 * node, and neither of gate 1b's two measured failure modes applies (no audio-path
			 * active device shares this node's region, no control is reachable from it). `null`
			 * on missing or negative evidence, which is the spec's safe default: this repository's
			 * runtime does not read an unvalidated node as a delay-scale substitute, `stages`
			 * alone is used instead, and no pedal is refused for lacking this port.
			 */
			readonly parameter: ParameterPort | null;
			/**
			 * The `modulation` port: the **signal-rate** sibling of `parameter`, read every
			 * sample rather than when a control moves.
			 *
			 * It exists because `parameter` deliberately cannot serve a chorus.
			 * `experiments/clock-parameter-port-gate/README.md` measured the boundary and named
			 * the failing case: an LFO-swept clock "turns the `parameter` port into a `signal`
			 * by definition". That finding is respected rather than worked around -- the gate
			 * stays narrow and this is a different port with a different contract.
			 *
			 * `null` unless the compiler resolved exactly one steering device with exactly one
			 * control terminal off the timing network. See `resolveClockModulationSource`.
			 */
			readonly modulation?: ModulationPort | null;
			readonly clockControl?: MacroClockControl | null;
			/** See `MacroModel.reverbDepth`; the reverb decomposition reads it. */
			readonly reverbDepth?: readonly (ComposedGainSweep | null)[] | null;
			/**
			 * The pin-current port: which solved block owns the stamp that holds the VCO pin,
			 * and the row of that source's branch current in the block's solution. Set by
			 * `couple.ts` from the macro's `clockedLine` declaration; a clocked-line op cannot
			 * be executed without it.
			 */
			readonly clockedLine?: ClockedLinePort | null;
			/**
			 * The `clock-law` port: the open-OX2 slow node, read every sample by a
			 * `clock-law` length mode. `null` unless `deriveOpenOx2ClockLaw`
			 * recognised the form. See `ClockLawPort`.
			 */
			readonly clockLaw?: ClockLawPort | null;
			/** The open-OX2 law constants, or absent when the form was not recognised. */
			readonly clockLawParams?: ClockLawParams | null;
		}
	| {
			/**
			 * A data-driven composition of DSP primitives the packet (via the catalog)
			 * supplies, executed by the composition interpreter instead of a dispatched
			 * class (board-p3 row 4). `modelId` still names the algorithm -- the same
			 * vocabulary `requiredModels` declares -- so admission pricing, the
			 * implementer lockout, and traceability read it unchanged.
			 */
			readonly kind: "composed";
			/**
			 * Where this composition's algorithm came from, and therefore whether a runtime
			 * has to already implement it.
			 *
			 * `registry` means the compiler translated a named model into ops, and `modelId`
			 * is that model: a runtime that does not know it cannot be trusted to have the
			 * same translation, so the name is declared in `requiredModels` and refused at
			 * load. `declared` means the **source** carried the ops, so there is no algorithm
			 * to have: the program is the program, and requiring a runtime to recognise the
			 * chip's part number would refuse the one case this whole mechanism exists for.
			 *
			 * The op vocabulary is still enforced, per op, by name -- that check does not move.
			 */
			readonly modelSource: "registry" | "declared";
			readonly id: string;
			readonly modelId: string;
			readonly parameters: Readonly<Record<string, number>>;
			readonly audioIn: {
				readonly block: string;
				readonly node: NodeId;
			} | null;
		readonly audioOut: boolean;
		readonly parameter: ParameterPort | null;
		readonly clockControl?: MacroClockControl | null;
		readonly modulation?: ModulationPort | null;
		/**
		 * The `clock-law` port and law, preserved across the composition
		 * migration like the provenance below: a composition never gains
		 * these, it inherits them.
		 */
		readonly clockLaw?: ClockLawPort | null;
		readonly clockLawParams?: ClockLawParams | null;
		/**
		 * The pin-current port, inherited across the composition migration (see the macro
		 * variant's field of the same name). A composition never gains one; the
		 * `clocked-line` length mode reads the branch current it names.
		 */
		readonly clockedLine?: ClockedLinePort | null;
		/**
		 * Provenance the macro carried, preserved across the composition
		 * migration so diagnostics read the same facts: whether the delay
		 * was derived or declared and why, and any refused modulation
		 * input. A composition never gains these, it inherits them.
		 */
		readonly delayProvenance?: "derived" | "declared" | "clock-law" | "pin-current" | null;
			readonly delayDeclaredReason?: string | null;
			readonly modulationRefusal?: string | null;
			/**
			 * The programs this block can run, in declaration order. **Never empty.**
			 *
			 * A composition derived from a registry macro has exactly one, because a
			 * fixed-function part does one thing. A reprogrammable chip has one per
			 * selector position, and `selector` says which pin chooses.
			 *
			 * This replaced a single `ops`/`out`/`lines` triple on the block itself.
			 * Keeping both would have been the dual path the engineering principles
			 * forbid, and the single-program case is not a different shape -- it is
			 * this one with a length of 1.
			 */
			readonly positions: readonly ComposedPosition[];
			/**
			 * How the panel chooses which position runs, or null where there is nothing
			 * to choose.
			 *
			 * **The knob does not reach the runtime; a pin does.** The control is wired to
			 * the chip through the circuit, so the mode is a node voltage the MNA already
			 * solves, exactly as `parameter` is. Reading the control directly would model a
			 * switch the schematic does not have, and would make a packet whose panel is
			 * unwired appear to work.
			 */
			readonly router: ComposedRouter | null;
	  };

/**
 * One selectable program: the ops, the op whose output the block publishes, and the
 * delay lines those ops address.
 *
 * Lines are per position because two modes need not share a buffer. Prepare allocates
 * every position's lines, so a selector change is an index change and never an
 * allocation -- switching modes on the audio thread must not touch the heap.
 */
export type ComposedPosition = {
	/** The declaration's own id for this position, carried for diagnostics. */
	readonly id: string;
	/**
	 * Ordered ops evaluated top to bottom each sample. A source may only
	 * name the block input, a constant, or an *earlier* op's output: cycles
	 * flow through delay-line state, never through temporaries, so a
	 * forward reference reads 0 by construction.
	 */
	readonly ops: readonly PrimitiveOp[];
	/** Which op's output this position publishes. */
	readonly out: number;
	/** Delay-line capacities, allocated at prepare from delay time. */
	readonly lines: Readonly<Record<string, ComposedLine>>;
};

/**
 * The pin that selects a composed block's running position.
 *
 * Same shape and same reading as `ParameterPort`, deliberately: one mechanism for
 * "a solved node voltage drives this block", used twice. The fraction is
 * `voltage / referenceVolts`, and the position is that fraction across the
 * position count, clamped -- so a pin at or below 0 V selects the first position
 * and one at or above the reference selects the last.
 */
export type SelectorPort = {
	/** Which block's solved node the selection is read from. */
	readonly block: string;
	readonly node: NodeId;
	readonly referenceVolts: number;
};

/**
 * The router that turns a control's position into a running program.
 *
 * **This models the thing that exists.** On a DD-5 the MODE knob is an 11-detent pot
 * whose wiper reaches the CPU's analog input; the CPU quantizes that voltage and tells
 * the DSP which program to run. The CPU is a router. Naming it one is more honest than
 * pretending the DSP reads the knob, and it is the only shape that can say a detent runs
 * nothing.
 *
 * `routes` is dense and `positions` long: `routes[detent]` is an index into the block's
 * `positions`, or `-1` where the source declares no program for that detent. Dense so a
 * lookup is an array index rather than a search, because this runs every sample.
 */
/**
 * A router as stage 3 can plan it: the node carrying the selection, but not yet which block
 * owns that node.
 *
 * The split exists because `couple.ts` runs after every region is lowered and is the only
 * stage that can see across blocks. Resolution knows which node the control's wiper is;
 * only coupling knows which block's solution that node appears in.
 */
/**
 * A cited control's node, planned by resolution for `couple.ts` to turn into a port.
 *
 * Same split and same reason as `DeclaredRouterPlan`: stage 3 knows which node the control's
 * wiper is, and only coupling knows whose solution that node appears in.
 */
export type DeclaredParameterPlan = {
	readonly controlId: string;
	/** Null for a scanned control, which needs no node and creates no dependency. */
	readonly node: NodeId | null;
	readonly referenceVolts: number | null;
};

export type DeclaredRouterPlan = {
	readonly controlId: string;
	/** Null for a scanned control, which needs no node and creates no dependency. */
	readonly node: NodeId | null;
	readonly referenceVolts: number | null;
	readonly positions: number;
	readonly routes: readonly number[];
};

export type ComposedRouter = {
	/**
	 * The panel control this router reads, for diagnostics only.
	 *
	 * Carried for the same reason `MacroClockControl` carries one: a control that reaches the
	 * program through a port affects nothing the circuit can see, so the inert-control check
	 * would report it dead. A mode pot read by a high-impedance input is exactly that shape --
	 * its wiper drives nothing, and it still chooses the program.
	 */
	readonly controlId: string;
	/**
	 * The node carrying the selection, or **null where the control is scanned** and the
	 * runtime reads its position directly.
	 *
	 * A node is the stronger claim and stays the default. Null is for a control whose path to
	 * the chip no source resolves, where modelling the transport would be precision about the
	 * wrong thing: firmware quantizes that voltage by rules no dump exists for, and the panel
	 * fact the router actually needs is documented.
	 */
	readonly port: SelectorPort | null;
	/** The control's detent count. The reading is quantized across this. */
	readonly positions: number;
	/** Program index per detent, or -1 where no program is declared. */
	readonly routes: readonly number[];
};

/**
 * A delay line a composition addresses, sized at prepare from a delay time
 * exactly like a macro's buffer (delaySeconds times the rate, plus headroom).
 */
export type ComposedLine = {
	readonly delaySeconds: number;
	/**
	 * The shortest delay a `parameter`-mode tap may be asked for. The line is sized from
	 * `delaySeconds`, the longest; a control sweeps between the two.
	 *
	 * **0 wherever the source states no floor**, which reproduces the old `capacity x fraction`
	 * reading exactly -- every registry decomposition. A declared program cites both ends of each
	 * range (`boss-dd-5` DELAY 2 is 50 to 200 ms), and reading only the top made the knob sweep
	 * from zero: a quarter of that mode's travel produced delays its own panel legend excludes.
	 */
	readonly minSeconds: number;
	/**
	 * The control that sweeps this line's length, read directly because a chip reads it and the
	 * path is not modelled. **Per line, not per block**: a DD-5's DELAY positions read D.TIME and
	 * its TEMPO positions read the tapped TEMPO jack, so one block-wide control cannot hold both.
	 * Absent where no control sweeps the line, or where a solved node does (the block's
	 * `parameter` port, a registry model's reading).
	 *
	 * `scanned`: length is `minSeconds + taper(position) x (delaySeconds - minSeconds)`.
	 * `tapped`: length is the interval between the control's last two presses times `ratio`,
	 * clamped to `minSeconds..delaySeconds`; until two presses, `delaySeconds`.
	 */
	readonly sweep?: ComposedLineSweep;
};

export type ComposedLineSweep = {
	readonly controlId: string;
	readonly read: "scanned" | "tapped";
	readonly ratio: number;
};

/** Where a composed op reads a sample from. */
export type ComposedSource =
	| { readonly kind: "input" }
	| { readonly kind: "const"; readonly value: number }
	| { readonly kind: "temp"; readonly index: number };

/** One multiply-accumulate term: `gain` times `source`, summed left to right. */
export type ComposedTerm = {
	readonly source: ComposedSource;
	readonly gain: number;
	/**
	 * A knob that sweeps this gain, read by position through its taper: the gain is
	 * `min + fraction x (max - min)` and `gain` is not used. **Absent means fixed**, which is every
	 * registry decomposition, so their programs are unchanged by the field existing.
	 *
	 * From a declared program parameter (`{ parameter: <name> }` on the term), scanned only: a
	 * DD-5's F.BACK and E.LEVEL reach the CPU the way D.TIME does, and a node-read gain has no port
	 * to arrive through, so it is refused by name rather than guessed.
	 */
	readonly sweep?: ComposedGainSweep;
};

export type ComposedGainSweep = {
	readonly controlId: string;
	readonly min: number;
	readonly max: number;
};

/**
 * How a delay tap op derives its read length each sample. The modes mirror
 * the delay kernels' own branches in the same priority: a clock-smoothed
 * control first, then a signal-rate modulation scale, then a parameter-port
 * scale, else the full capacity. `clock-law` is the open-OX2 relaxation law:
 * the per-sample delay of a BBD whose clock derives from its own network
 * rather than from a declared number or a ratio around one.
 */
export type DelayLengthSpec =
	| { readonly mode: "capacity" }
	| { readonly mode: "clock" }
	| { readonly mode: "modulation" }
	| {
			readonly mode: "clock-law";
			/** Pull-up resistance (Ω) charging the timing capacitor. */
			readonly rOhms: number;
			/** Timing capacitance (F) between OX3 and OX1. */
			readonly cFarads: number;
			/** Driver supply span (V) the capacitor charges toward. */
			readonly vddVolts: number;
			/** Inverter input threshold (V): specimen-calibrated, disclosed. */
			readonly vthVolts: number;
			/** Slow-diode forward drop (V): generic-diode typical, disclosed. */
			readonly vfVolts: number;
			/** Yank-minus-kick bottom (V) under datasheet OX3 drive. */
			readonly floorVolts: number;
			/** Brigade stages: delay = stages × charge time. */
			readonly stages: number;
	  }
	| { readonly mode: "parameter" }
	| {
			/**
			 * A clocked fixed-length line: the VCO's period is a static law of the current the
			 * chip's held pin supplies, and the line is read by an integrated clock phase rather
			 * than by a movable tap. `offsetSeconds + secondsPerAmp / I_amps` is the static period
			 * (the PT2399 law); `pin` names the branch current that sets it.
			 *
			 * Physics over convenience, stated because it is the whole reason this mode exists:
			 * a sample written at time t is read when the integral of `1 / Ds(I(t'))` over
			 * `[t_read, t]` reaches 1. The runtime integrates that phase and moves one read
			 * pointer forward; `D = Ds(I)` at each instant would overstate the depth of a slow
			 * modulation by the sinc factor -- see the A3 acceptance case.
			 */
			readonly mode: "clocked-line";
			readonly pin: ClockedLinePort;
			/** Static law's intercept, seconds. */
			readonly offsetSeconds: number;
			/** Static law's coefficient: delay seconds = offset + coefficient / I_amps. */
			readonly secondsPerAmp: number;
	  };

/**
 * The closed primitive vocabulary (board-p3 row 4). Growing it is a format
 * change with a gate; an op the runtime does not implement is a refusal
 * naming it, never silence. Delay, mix, coupling filter, comb, allpass,
 * and pitch-shift are implemented; `converter` and `pitch-tracker` arrive
 * only if a decomposition (or row 6) needs them.
 */
export type PrimitiveOp =
	| {
			readonly op: "delay-tap";
			readonly line: string;
			readonly length: DelayLengthSpec;
			readonly out: number;
	  }
	| {
			readonly op: "delay-tap-fractional";
			readonly line: string;
			readonly length: DelayLengthSpec;
			readonly out: number;
	  }
	| {
			/**
			 * Reverse playback: the line's most recent `length` samples, read backwards, one
			 * segment after another. **A stated approximation, not a recovered law** -- no
			 * reverse-delay firmware in the corpus has been dumped, so segmentation and crossfade
			 * are this op's own: two read heads half a segment apart, each weighted
			 * `sin^2(pi phase / length)`, so the weights sum to exactly 1 and every segment jump
			 * happens under a zero weight. A head at phase `p` reads `2p + 1` samples back, so the
			 * line holds twice its declared length. At most one per line: the phase lives there.
			 */
			readonly op: "delay-tap-reverse";
			readonly line: string;
			readonly length: DelayLengthSpec;
			readonly out: number;
	  }
	| {
			/**
			 * A hold sampler, gated by a pedal. **A stated approximation of firmware nobody has
			 * dumped**, taken from a manual's procedure: idle until the gate rises; then record
			 * `input` into the line while the gate is held, up to the line's length; on release,
			 * loop what was recorded; on the next rise, stop and erase, back to idle. Publishes 0
			 * except while looping. The recording is also erased when the program is selected
			 * afresh (a mode change). One per line, and no `delay-push` on the same line: the
			 * record position lives there.
			 */
			readonly op: "hold-loop";
			readonly line: string;
			readonly input: ComposedSource;
			/** The pedal, read like a swept gain; the gate is on at 0.5 or above. */
			readonly gate: ComposedGainSweep;
			readonly out: number;
	  }
	| {
			readonly op: "delay-push";
			readonly line: string;
			readonly input: ComposedSource;
	  }
	| {
			readonly op: "mix";
			readonly terms: readonly ComposedTerm[];
			readonly out: number;
	  }
	| {
			/** One-pole AC blocker: the BBD input coupling estimator as an op. */
			readonly op: "filter-dcblock";
			readonly input: ComposedSource;
			readonly out: number;
	  }
	| {
			/**
			 * Schroeder feedback comb: reads its delay, writes back input
			 * plus gain times delayed. `index` addresses the interpreter's
			 * fixed echo-density table (like the kernel it replaces); only
			 * `decaySeconds` varies per fitting, carried here.
			 *
			 * The interpreter also owns the tank's input coupling: the input
			 * enters through a one-pole high-pass (5 Hz) that is primed to the
			 * first sample, because a 5 V part cannot carry a steady DC level
			 * into its delay memory and this loop would multiply one by
			 * `1 / (1 - gain)`. No op states it and none needs to -- no comb
			 * can pass DC.
			 */
			readonly op: "comb";
			readonly index: number;
			readonly decaySeconds: number;
			/**
			 * A knob that sweeps this comb's decay: `min` seconds at the control's taper fraction 0,
			 * `max` at 1, read through the control's own taper. **Absent means fixed** at
			 * `decaySeconds`, which is every program that has no Depth pot, so those are unchanged.
			 */
			readonly decaySweep?: ComposedGainSweep;
			readonly input: ComposedSource;
			readonly out: number;
	  }
	| {
			/**
			 * Schroeder allpass diffuser, same index-addressed table shape as
			 * `comb`. The diffusion coefficient is interpreter-owned (as it
			 * is kernel-owned today), not packet data.
			 */
			readonly op: "allpass";
			readonly index: number;
			readonly input: ComposedSource;
			readonly out: number;
	  }
	| {
			/**
			 * Static interval transposition by asynchronous resampling
			 * (board-p3 row 5): the read pointer advances `ratio` samples per
			 * output sample through a fixed history window, wrapping with a
			 * documented discontinuity when it outruns or falls behind. Justified
			 * as a primitive by the residual rule: no composition of fixed
			 * delay, mix, and filter transposes -- a fixed delay preserves the
			 * fundamental by construction -- so clause 1 has no compositional
			 * route. `doesNotReproduce`: glitch-free transposition (no
			 * crossfade), formant preservation.
			 */
			readonly op: "pitch-shift";
			readonly ratio: number;
			readonly input: ComposedSource;
			readonly out: number;
	  }
	| {
			/**
			 * Fundamental estimator by autocorrelation (board-p3 row 6): the
			 * period with peak normalized correlation over a fixed window,
			 * parabolically refined, graded against a reference with a
			 * tolerance -- never a pin. Justified as a primitive by the same
			 * residual rule: no composition of delay, mix, and filter
			 * estimates a fundamental (they transform samples; none measures
			 * periodicity). `doesNotReproduce`: octave certainty on all
			 * timbres, overlapping voices (monophonic assumption throughout).
			 */
			readonly op: "pitch-tracker";
			readonly input: ComposedSource;
			readonly out: number;
	  };

/**
 * The `parameter` port: a scalar another operator derives, admitted only under the PURITY
 * precondition `clock-parameter-port-gate` measured -- gate 1b, and the compiler-plan's
 * operator-format spec clause 1. `referenceVolts` normalises the read node's solved voltage to
 * a ~1.0-scale factor the macro's own parameters (e.g. `stages`) are multiplied by, so a
 * fixture's registry data stays in its own natural units rather than volts.
 */
export type ParameterPort = {
	/** Which block's solved node this scalar is derived from. */
	readonly block: string;
	readonly node: NodeId;
	readonly referenceVolts: number;
};

/**
 * The `modulation` port: a solved node read every sample, scaling a delay macro's length.
 *
 * **The node is a steering device's control terminal, never the timing node itself.** A BBD's
 * timing node carries the oscillator at the clock rate -- ~100 kHz for a chorus -- which no
 * 48 kHz host can sample; reading it would alias. The control terminal carries the LFO alone.
 *
 * The law the runtime applies is `delay = base * (Vdc / V)`, where `Vdc` is the node's own
 * settled level. A steering transistor converts its control voltage into the charging current
 * of the oscillator's timing capacitor, so `f_clock` rises with `V` and the delay, being
 * `stages / (2 * f_clock)`, falls with it. Self-normalising by construction: at the operating
 * point `V == Vdc`, the scale is 1, and the delay is exactly the base the program carries.
 *
 * **What this does not claim.** The linear voltage-to-current assumption is the steering
 * device's small-signal behaviour, not a datasheet law, and no absolute clock frequency is
 * derived anywhere. The port modulates a base delay whose own provenance is unchanged and
 * separately reported by `delayProvenance` -- so a packet whose base is `declared` gets a sweep
 * around an unevidenced centre, which is an improvement in kind and not a fidelity claim.
 */
export type ModulationPort = {
	/** Which block's solved node this is read from, every sample. */
	readonly block: string;
	readonly node: NodeId;
	/** The device whose control terminal this is, carried for diagnostics. */
	readonly steeredBy: string;
};

/**
 * The `clock-law` port: a solved node read every sample, driving an open-OX2
 * relaxation law rather than a ratio around a declared delay.
 *
 * **The node is the slow diode's anode-side divider node, never a steering
 * transistor's control terminal.** The transistor's base carries the clock-rate
 * waveform (and on the rewire it floats at millivolts); the divider node
 * carries the LFO and nothing else. `steeredBy` names the discharge
 * transistor for diagnostics, mirroring `ModulationPort`.
 */
export type ClockLawPort = {
	/** Which block's solved node this is read from, every sample. */
	readonly block: string;
	readonly node: NodeId;
	/** The discharge transistor, carried for diagnostics. */
	readonly steeredBy: string;
};

/**
 * The pin-current port of a clocked delay line.
 *
 * `block` and `row` name a `dc-source` stamp the compiler inserted into the block that owns
 * the chip's VCO pin: the source holds that pin at the part's stated potential against the
 * chip's own analog ground, and the aux row is its branch current. Current leaves the pin
 * into the external network, so the delivered current is `-i` under the source's sign
 * convention; the length mode turns that into the clock's period.
 *
 * **A row, not a node.** The value the runtime needs is the current through a voltage
 * source, which lives in the auxiliary unknown rather than at a node; `nodeVoltages`
 * carries the whole solution including that tail, and this row indexes it directly.
 */
export type ClockedLinePort = {
	readonly block: string;
	readonly row: number;
};

/**
 * The open-OX2 law constants a `clock-law` length mode evaluates per sample.
 * R and C come from the packet's own network; the rest are the family
 * constants derived in `bbd-clock.ts` (specimen-calibrated threshold,
 * disclosed typicals), carried here so both consoles read the same numbers.
 */
export type ClockLawParams = {
	readonly rOhms: number;
	readonly cFarads: number;
	readonly vddVolts: number;
	readonly vthVolts: number;
	readonly vfVolts: number;
	readonly floorVolts: number;
};

/**
 * A `.nodeset`-style hint: where the operating-point solve starts, not a forced voltage.
 *
 * Newton still solves the circuit. This exists because a circuit with more than one DC
 * solution has its answer *chosen* by the initial guess, and `fill(0)` chooses the
 * symmetric one — see `latch-seed.ts`.
 */
export type OperatingPointSeed = {
	readonly node: NodeId;
	readonly volts: number;
};

/**
 * Rate-independent facts about the *executed* program (`order`'s blocks, not every
 * retained one — the same rule `requiredOperators` follows and for the identical reason:
 * a block `executionOrder` prunes never runs under any runtime, so its cost cannot be a
 * cost this program's execution needs to be admitted against) that a real-time admission
 * decision needs.
 *
 * **Deliberately excludes any bound on Newton iteration counts.** Peak and steady
 * iterations are properties of the signal and the control position, not of the circuit
 * alone — `scripts/report-newton-deadline.ts` measures them empirically for exactly this
 * reason, because there is no static derivation. Fabricating one here would be worse than
 * declaring none: an admission surface built on invented numbers is worse than no
 * admission surface. What bounds worst-case cost instead is the enforced iteration *cap*
 * (`prepare()`'s own `maxNewtonIterations`), which is a host/runtime parameter rather than
 * a program fact — it does not describe what this circuit needs, it describes how much
 * iteration any circuit is allowed before its sample is held rather than iterated further.
 * See `src/runtime/admission.ts` for how the cap and these predictors combine with a
 * host-supplied budget into a fail-closed decision, and why that combination — not this
 * type alone — is what the tension "cost is program x machine x rate x block size" means
 * in practice: this type is the program's honest half only.
 */
export type CostPredictors = {
	/** `order.length` — the blocks actually solved once per sample. */
	readonly executedBlockCount: number;
	/** Reactive/state memory summed across executed blocks. */
	readonly stateCount: number;
	/**
	 * Every executed MNA block's solved system size, and whether it may iterate.
	 * `linear: true` solves once per sample; `linear: false` may iterate up to the
	 * runtime's enforced cap. A `macro` block contributes nothing here — its `modelId`
	 * names DSP rather than a stamp, so it presents no system to solve. That is also why it
	 * contributes nothing to `requiredOperators`, and why it is declared in
	 * `requiredModels` instead rather than left undeclared.
	 *
	 * A macro's own per-sample cost is declared in `macroBlocks` instead — see that field for
	 * why it is a parallel list rather than a fabricated `unknownCount` here.
	 */
	readonly solvedBlocks: readonly {
		readonly blockId: string;
		/** `nodeCount + auxCount` — the size of the dense system one solve involves. */
		readonly unknownCount: number;
		readonly linear: boolean;
	}[];
	/**
	 * Every executed `macro` block, by id and by the algorithm it names.
	 *
	 * **This field exists because its absence was a hole in the gate, not a rounding error.**
	 * A macro presents no system to solve, so it contributes nothing to `solvedBlocks` — and
	 * admission summed `solvedBlocks` and nothing else, which meant a macro's per-sample work
	 * was not merely under-counted but *invisible*: a program of nothing but macro blocks was
	 * costed at zero and admitted unconditionally. That was survivable while one program held
	 * one delay line; it is not survivable in a chain, where the whole premise is that costs
	 * add and a slot whose cost reads zero silently buys headroom the host does not have.
	 *
	 * **It carries no number, deliberately, and that is the point.** Nothing in a `modelId` or
	 * its `parameters` bounds an algorithm's work, so a per-model nanosecond constant invented
	 * here would be the admission surface built on invented numbers this type's own doc
	 * refuses. What a program can honestly declare is *which algorithms run, and how many
	 * times per sample each one runs* — exactly the rate- and machine-independent half.
	 * Pricing them is the host's half, supplied as `RealtimeBudget.nsPerMacroSample`
	 * (`src/runtime/admission.ts`), which refuses by name when it has no price for a model
	 * this list declares. Same division as `requiredModels`: the compiler declares, the
	 * runtime refuses.
	 *
	 * **Still not gated: memory.** A bucket brigade's ring buffer is `delaySeconds x rate`
	 * slots, which is not a program fact (the rate is the host's) and is not a *time* cost,
	 * which is the only axis this budget has. Admission gates ns/sample; it does not gate
	 * allocation, and a chain of long delay lines can therefore still exhaust memory while
	 * passing this gate. Naming that here is the honest state rather than a second
	 * host-supplied axis nothing has asked for yet.
	 */
	readonly macroBlocks: readonly {
		readonly blockId: string;
		/** The algorithm, as declared in `requiredModels`. */
		readonly modelId: string;
	}[];
};

export type Program = {
	readonly formatVersion: 6;
	/**
	 * Every operator this program needs a runtime to implement, sorted and without
	 * duplicates.
	 *
	 * **This is the version surface, and it is deliberately the whole of it.**
	 * `formatVersion` versions the container — which keys exist, how they nest — and says
	 * nothing about the instruction set, so a program using an operator the runtime
	 * predates had no defined behaviour: the executor's dispatch was exhaustive over a
	 * closed TypeScript union, which is a compile-time guarantee inside one repository and
	 * no guarantee at all across a serialized program or a second implementer. Declaring
	 * the set lets the refusal happen at load, by name, before a note is played, rather
	 * than mid-buffer when execution first meets the operator.
	 *
	 * It is emitted from the stamps the *executed* blocks actually present -- `order`'s, not
	 * every block `blocks` retains -- so it is exact rather than conservative: a program of
	 * resistors declares one operator, adding a device to a packet widens the declaration by
	 * exactly what the device stamps, and a block pruned for not reaching the output (never
	 * executed, by any runtime) contributes nothing here even though it stays in `blocks`.
	 * See `link.ts`'s `requiredOperators` for the corpus evidence this exclusion is load-
	 * bearing on, not merely tidy.
	 *
	 * A `macro` block contributes nothing here, and its `modelId` is declared in
	 * `requiredModels` instead — see that field for why the two sets are parallel rather
	 * than merged.
	 */
	readonly requiredOperators: readonly OperatorKind[];
	/**
	 * Every DSP algorithm this program needs a runtime to implement, sorted and without
	 * duplicates — the `macro` half of the same version surface `requiredOperators` is the
	 * stamp half of, and read at load by the same lockout for the same reason.
	 *
	 * **Why a parallel set rather than `modelId` joining `requiredOperators`** — the open
	 * question the operator-format decision left behind, answered here rather than deferred
	 * again. Three reasons, in the order they bite:
	 *
	 * - **They are two vocabularies, and one flat set cannot keep them apart.**
	 *   `requiredOperators` is typed `OperatorKind` = `Stamp["kind"]`, derived from the stamp
	 *   union precisely so a new stamp kind cannot be added without joining the declared set.
	 *   A `modelId` is free-form registry text (artifact-owned, see `MacroModel.modelId`), so
	 *   merging would have to widen that type to `string` and would delete the derivation that
	 *   makes the operator half honest.
	 * - **Merged, a name collision is a silent false pass.** A registry entry whose `modelId`
	 *   happened to be `diode` would be satisfied by the runtime's *stamp* implementation of a
	 *   diode and load cleanly — a plausible, silent, completely wrong admission of exactly the
	 *   shape this file's `ac-source` note argues against.
	 * - **The two demand different work from an implementer.** A missing operator is a stamp
	 *   function in the MNA assembler; a missing model is a DSP algorithm with its own state.
	 *   A refusal that cannot say which one is missing cannot say what a runtime would need to
	 *   gain, which is the whole purpose of naming it.
	 *
	 * Emitted from the *executed* macro blocks, the same exactness rule `requiredOperators`
	 * follows. This compiler deliberately does **not** validate the strings: which algorithms
	 * exist is a property of the runtime doing the executing, not of the program, so the
	 * compiler declares and the runtime refuses — the same division that lets one artifact be
	 * valid on a host whose instruction set is a superset and refused, by name, on one whose
	 * is not.
	 */
	readonly requiredModels: readonly string[];
	/**
	 * What this program can honestly declare about its own real-time cost, independent of
	 * rate, host CPU, or block size. See `CostPredictors`'s own doc for what it omits and
	 * why: a program alone cannot say whether it is playable, because playability is
	 * program x machine x rate x block size, not a program property — this is the program's
	 * honest half of that product, and `src/runtime/admission.ts` is where a host's half
	 * joins it.
	 */
	readonly costPredictors: CostPredictors;
	readonly blocks: readonly Block[];
	/** Execution order. */
	readonly order: readonly string[];
	readonly controls: readonly Control[];
	/**
	 * Absent by construction: there is no sampleRate field. A program is
	 * rate-independent and is given a rate at initialization.
	 */
	readonly ports: Ports;
	/**
	 * The ordered input channels of a multi-channel program: each declared input's id, optional
	 * panel label, and the `sourceIndex` of the `input-source` stamp that drives it. Absent on a
	 * one-input program, whose program is byte-identical to one compiled before multi-channel
	 * inputs existed. A host (the Lab player) reads this to lay the compiled pedal's inputs out
	 * against the panel.
	 */
	readonly inputChannels?:
		readonly {
			readonly id: string;
			readonly label?: string;
			readonly sourceIndex: number;
		}[];
	/**
	 * The ordered output channels of a multi-channel program: each declared output's id and
	 * optional panel label. Absent on a one-output program (byte-identical to before).
	 */
	readonly outputChannels?: readonly {
		readonly id: string;
		readonly label?: string;
		/**
		 * Where the solver reads this output: the id of the `mna` block that owns its node and the
		 * row in that block's `nodeIds` (the coordinates `outputNode` uses). Present on every
		 * channel of a program with two or more outputs, absent on a one-output program (whose
		 * single output is the block's `outputNode`, so its bytes do not change).
		 */
		readonly blockId?: string;
		readonly row?: number;
	}[];
	/**
	 * Which terminal of the supply this circuit references to ground, from the signs of its
	 * lowered `dc-source` stamps. See `../compiler/supply-reference.ts` for the derivation and
	 * for why barrel polarity (center-negative or center-positive) is deliberately not part of
	 * it.
	 *
	 * Not a simulation input — a program is solved against its declared rails whichever this
	 * says. It is here because it is the one supply fact a **chain** needs: pedals sharing one
	 * physical supply must agree about which terminal is ground, and
	 * `src/runtime/supply-ground.ts` is where a chain of programs can be checked for that.
	 */
	readonly supplyReference:
		| "negative-ground"
		| "positive-ground"
		| "dual-rail"
		| "unpowered";
	/**
	 * The largest voltage each port can physically present, or `null` where the program states no
	 * supply to derive it from. See `./port-full-scale.ts` for the derivation and for why an
	 * upper bound is the honest quantity here.
	 *
	 * This is what lets a chain compare two blocks: `src/runtime/chain.ts` scales between slots by
	 * the ratio of one slot's output full scale to the next's input full scale, so a pedal, an amp
	 * and a NAM profile are interchangeable in a slot instead of coincidentally compatible.
	 */
	/**
	 * The 0 dBFS reference each port's own jack **declares** (`V0dBFS`), in volts, or `null`.
	 *
	 * Distinct from `portFullScaleVolts`, which is a *ceiling* derived from the rails: 98 of the
	 * 142 corpus documents declare an input reference at 0.1 to 1 V while their derived output
	 * ceiling is a 9 V supply, and dividing one by the other is not a level match. A consumer
	 * reads whichever its question needs -- see `link.ts` for the measurement that separated them.
	 */
	readonly portReferenceVolts: {
		readonly input: number | null;
		readonly output: number | null;
	};
	readonly portFullScaleVolts: {
		readonly input: number | null;
		readonly output: number | null;
	};
	/**
	 * How far down the amplification chain this program's output already is — see
	 * `./stage-coverage.ts`. `miked` is never derived from a circuit; it exists for a NAM profile
	 * and for the chain rule that a miked signal must not be sent through a cabinet again.
	 */
	readonly stageCoverage:
		| "instrument"
		| "preamp"
		| "speaker-electrical"
		| "miked";
	/**
	 * The impedance each port declares, for the chain's seam divider (§3.3). `null` per port where
	 * the source states none, which is almost everywhere: zero corpus input jacks declare one.
	 *
	 * A circuit always *has* an electrical port even when its impedance is unstated, which is why
	 * this is an object of nullables rather than a nullable object. The runtime's `SlotContract`
	 * adds the second case -- a whole-object `null` for a NAM or an impulse response, whose ports
	 * are digital and have no impedance to state.
	 */
	readonly portImpedanceOhms: {
		readonly input: number | null;
		readonly output: number | null;
	};
	/**
	 * Bypass hardware characteristics derived from declared `audio.bypass` and circuit topology.
	 *
	 * A discriminated union:
	 * - `{ declared: "none" }` for packets with no declared bypass switch (core-only models).
	 *   `kind` is strictly absent to prevent synthetic true-bypass assumptions.
	 * - `{ declared: "switch", kind, control? }` where kind is derived from topological connectivity:
	 *   - `buffered`: bistable latch or electronic switching gates
	 *   - `true-bypass`: mechanical switch providing input and output isolation
	 *   - `hardwire`: mechanical switch switching output while leaving input circuit permanently loaded
	 */
	readonly bypass: ProgramBypass;
};

/**
 * How the declared bypass switch routes audio, derived from connectivity in `bypass.ts`.
 *
 * - `true-bypass`: a mechanical switch isolates both jacks from the effect core; the bypass
 *   path is a wire.
 * - `buffered`: **electronic** switching — a cross-coupled bistable, an analog-switch IC, or
 *   JFET audio gates with their BJT drivers. The bypass path runs through the pedal's own
 *   input and output buffers (Boss, Ibanez, DOD).
 * - `buffered-mechanical`: a mechanical switch, but at least one port reaches the switch only
 *   through an active stage, so the bypass path is buffered without any electronic switching
 *   (Klon, Moog, a JFET buffer ahead of a DPDT). Added 2026-09-22: before it, such a pedal
 *   derived as `hardwire` and the chain played its bypass as a wire, losing the buffer.
 * - `hardwire`: the switch selects the output while the input jack stays tied to the effect
 *   core; the bypass path is a wire that still loads the input (vintage MXR, fuzzes).
 * - `not-in-audio-path`: the declared switch touches no audio path (an LED contact, or a
 *   view-only shell that was dropped).
 *
 * `buffered` and `buffered-mechanical` both resolve to no default chain mode in
 * `resolveBypassMode` until the buffer program exists (board-p2 row 8 step 3).
 */
export type ProgramBypassKind =
	| "true-bypass"
	| "buffered"
	| "buffered-mechanical"
	| "hardwire"
	| "not-in-audio-path";

export type ProgramBypass =
	| { readonly declared: "none" }
	| {
			readonly declared: "switch";
			readonly kind: ProgramBypassKind;
			readonly control?: ControlId;
	  };

// --- results -----------------------------------------------------------------

export type CompileRefusal = {
	/**
	 * Which stage refused. `device-laws` means the document was read and a part could
	 * not be modelled; any other value means the document itself does not support a
	 * program. A caller can tell those apart without catching anything.
	 */
	readonly stage: "netlist" | "device-laws" | "partition" | "lower" | "link";
	/** The component the refusal is about, or null when it is document-level. */
	readonly device: DeviceId | null;
	readonly reason: string;
};

export type CompileFailure = {
	readonly status: "unsupported";
	readonly reasons: readonly CompileRefusal[];
};

export type CompileSuccess = {
	readonly status: "ok";
	readonly program: Program;
	/**
	 * Things that compiled but will not behave. A warning never blocks a program --
	 * a pedal with a dead knob is still worth hearing -- but it must not be silent
	 * either, which is what shipping `ibanez-ts808` with an inert Drive was.
	 */
	readonly warnings: readonly CompileWarning[];
};

/**
 * Why a control cannot move the circuit. A closed vocabulary: callers switch on `code`,
 * and the prose in `detail` is for a human reading a report, never for a test to match.
 */
export type InertControlWarning = {
	readonly code: "control-cannot-affect-circuit";
	readonly control: ControlId;
	/** Why the control cannot affect the circuit: structural defect (disconnected/floating) vs unscheduled region */
	readonly reasonKind?: "floating-wiper" | "disconnected" | "unscheduled-region";
	readonly isStructuralDefect?: boolean;
	/** The components carrying the evidence, in document order. */
	readonly devices: readonly DeviceId[];
	readonly detail: string;
};

/**
 * An op-amp on the signal path with no DC-conducting path from its output back to its
 * inverting input. Nothing pins its operating point, so the DC solution rests on the input
 * network alone. Deliberately does **not** claim the circuit diverges: `ibanez-pql` does and
 * `boss-mt-2` is flagged and solves.
 */
export type UnboundedOpampWarning = {
	readonly code: "opamp-operating-point-unbounded";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A diode wired forward across a supply: anode on a supply node, cathode on ground. The compiled
 * circuit contains a short, and the runtime renders it rather than diverging only because the
 * junction voltage is clamped.
 */
export type SupplyShortWarning = {
	readonly code: "diode-forward-across-supply";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * Two or more ideal voltage sources -- op-amp outputs, supply drive terminals -- forcing one
 * node, which is over-determined rather than merely unusual. See `over-driven-node.ts`.
 */
export type OverDrivenNodeWarning = {
	readonly code: "node-driven-by-two-sources";
	/** Null: a stamp carries no device id, and the conflict is a property of the node. */
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A switch throw or transformer winding tap alone on its node: a route that cannot carry anything.
 *
 * The general dangling-terminal rule was measured and rejected — 2020 findings, no signal-to-noise
 * (see `dangling-active-terminal.ts`). This is the same narrowing applied to routing rather than
 * to active devices, and measured the same way: of 1904 single-pin terminals in the corpus, 1858
 * are spare pins and test points, **25 are switch throws and 10 are winding taps** — 35 findings
 * across 18 packets. A throw that routes nowhere is a switch position that does nothing; a tap
 * joined to nothing is a tap that cannot be selected. Neither can be deliberate.
 */
export type UnroutableThrowWarning = {
	readonly code: "throw-or-winding-unwired";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * An active device with a signal terminal on a node nothing else touches: it is stamped and cannot
 * conduct. See `dangling-active-terminal.ts`.
 */
export type DanglingActiveTerminalWarning = {
	readonly code: "active-device-terminal-unwired";
	/** Null: a stamp carries no device id, so the label in `detail` names it by nodes. */
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A BBD clock driver or timing controller that is preserved in the netlist but bypassed
 * by the MNA analog solver, meaning its clock/timing/VGG behavior is not modeled dynamically.
 */
export type NonExecutableClockDriverWarning = {
	readonly code: "non-executable-clock-driver";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A clock driver with *both* supply terminals at ground, so its outputs render as zero.
 *
 * The MN3101/MN3102 run on a single **negative** supply: the datasheet's pin 1 is GND and pin 3
 * is VDD, so a +9 V pedal ties the part's GND pin to +9 V and its VDD pin to circuit ground. A
 * faithful transcription therefore puts `vdd` at node 0 and the GND pin on the rail, which the
 * stamp now models -- it binds both supply pins and swings the phases between them.
 *
 * What is left is the case with no supply at all: both pins at ground, nothing to swing between.
 * This warned on `vdd` alone for a few hours on 2026-09-07, while the stamp still swung against
 * literal ground; that reading was retired with the fix rather than left to fire falsely on the
 * two correctly-wired packets it was written for. See
 * `docs/troubleshootings/a-correctly-wired-bbd-clock-driver-outputs-nothing.md`.
 */
export type ClockDriverSupplyAtGroundWarning = {
	readonly code: "clock-driver-supply-at-ground";
	readonly device: DeviceId | null;
	readonly detail: string;
};

export type NonExecutableSupportShellWarning = {
	readonly code: "non-executable-support-shell";
	readonly device: DeviceId | null;
	readonly detail: string;
};

export type UnconnectedBehaviorComponentWarning = {
	readonly code: "unconnected-behavior-component";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A device that named its terminals in a spelling its lowering could not place, and was wired by
 * declaration order instead. See `unreadable-terminal-role.ts` for why this is a warning rather
 * than a refusal, and for what it does and does not claim about the resulting wiring.
 */
export type UnreadableTerminalRoleWarning = {
	readonly code: "terminal-role-unreadable";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A device whose source states, in its typed `sourceTypeName`, a device class this pipeline has no
 * law for — so it is not executed rather than modelled as the nearest kind the format could carry.
 * See `declaresUnimplementedDeviceLaw`.
 */
export type UnimplementedDeviceLawWarning = {
	readonly code: "device-law-not-implemented";
	readonly device: DeviceId;
	readonly detail: string;
};

export type UnexecutedActiveRegionWarning = {
	readonly code: "unexecuted-active-region";
	/** Null: a region is not a device, so `detail` names it by block id. */
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A rail that declares no voltage while something is connected to it.
 *
 * Such a rail lowers to `open` on purpose -- a named support shell with nothing to assert -- and
 * three corpus packets rely on that. What must not be silent is **loads hanging off it**: they see
 * only gmin to ground, so a supply the sheet draws at, say, 8 V solves at 0 V and every stage it
 * powers renders dead or 20 dB down. Found 2026-09-23, when `boss-dd-5` v1.36 wired its output mixer
 * to the sheet's unlettered up-arrow supply without a voltage: dry muted, wet 20 dB down, no
 * diagnostic.
 */
export type RailWithoutVoltageWarning = {
	readonly code: "rail-without-voltage";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * JFETs whose law runs on the fet law's own `thresholdVolts`/`transconductance`, because the
 * source types no `Vt0`/`Beta` for them. One warning per document, naming every such device.
 *
 * **Why it is named.** The defaults (`JFET_DEFAULT_THRESHOLD_VOLTS`,
 * `JFET_DEFAULT_TRANSCONDUCTANCE` in `device-laws.ts`) are not any part's values. For a
 * switching JFET that is fully on or off they barely matter; for one biased at its knee they
 * decide the behaviour. `mxr-phase-45`'s trim centres its gates at Vgs about -2.34 V, which the
 * default -2 V never reaches, so its sweep reads WEAK, whereas a datasheet-centre 2N5952 crosses
 * threshold every cycle (packet-study/mxr-phase-45, 2026-09-24). Measured the same day, 142 of
 * 151 corpus JFETs ran on these defaults and nothing said so.
 *
 * **What it does not claim.** Not that the source is wrong: a packet may leave a JFET untyped on
 * purpose, because the datasheet prints only grade limits (the 2N5952 case). The claim is only
 * that the stamped values came from the consumer, not the source.
 *
 * **Per parameter, and registry-aware**, as `BjtLawDefaultWarning`: a registered part whose
 * record states only its gate (`2SK30A`) still runs Vt0 and Beta on the class default and is
 * named for them; one whose record states them is not.
 */
export type FetLawDefaultWarning = {
	readonly code: "fet-law-default-parameters";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	readonly detail: string;
};

/**
 * BJTs whose law runs on the bjt law's own `saturationCurrent`/`forwardBeta`, because the
 * source types no `IS`/`BF` for them. One warning per document, naming every such device.
 *
 * **Why it is named.** The defaults (`SILICON_SATURATION_CURRENT` for a record with no
 * material, `GERMANIUM_SATURATION_CURRENT` for one typed germanium, and
 * `SILICON_FORWARD_BETA` in `device-laws.ts`) are not any part's values: against a real
 * 2N3904 the saturation current is 100x low (~119 mV of Vbe) and beta 2x, and the corpus
 * registry holds per-part values the compiler has never read. For a saturated switch they
 * barely matter; for a biased stage they decide the operating point (`tycobrahe-octavia`'s
 * Q1 moves −115 mV Vbe on the registry IS, 17% on Ic).
 *
 * **What it does not claim.** Not that the source is wrong: most corpus BJTs predate any
 * typed parameter, and a packet may leave one untyped because its datasheet prints only a
 * beta bin. The claim is only that the stamped values came from the consumer, not the source.
 *
 * **Per parameter, and registry-aware.** A device is named only for a parameter that really
 * runs on the class default: one the document does not type and the registry record for its
 * exact part does not state (`PartEntry.citedParams`). A record that states BF alone leaves
 * IS on the default and is named for IS alone; a record that states both is not named.
 * Before this, a registered part was named whatever its record held, so a count of these
 * warnings overstated how many pedals run on defaults.
 */
export type BjtLawDefaultWarning = {
	readonly code: "bjt-law-default-parameters";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	readonly detail: string;
};

/**
 * Diodes whose law runs on the diode law's own `saturationCurrent`/
 * `emissionCoefficient`/`seriesResistance`, because the source types none of them.
 * One warning per document, naming every such device.
 *
 * **Why it is named.** The defaults (IS 2.52e-9 A, N 1.752, RS 1.0 ohm in
 * `device-laws.ts`) are a 1N4148-ish silicon signal diode, not any part's values:
 * against the measured 1S188FM germanium they read about 400 mV high at 1 mA.
 * For a diode used as a hard switch or reverse blocker they barely matter; for
 * one biased at its knee -- a clamp, a limiter, a rectifier -- they decide the
 * behaviour (`boss-oc-2`'s D10/D11 octave clamps, 2026-10-28). LEDs are not named:
 * they run on their colour defaults, a different claim.
 *
 * **What it does not claim.** Not that the source is wrong, and never a guess at
 * chemistry: the warning is the same for every unregistered part, whether silicon,
 * germanium or Schottky. The claim is only that the stamped values came from the
 * consumer, not the source.
 *
 * **Per parameter, and registry-aware**, as `BjtLawDefaultWarning`: a device is
 * named only for a parameter that really runs on the class default -- one the
 * document does not type and the registry record for its exact part does not
 * state (`PartEntry.citedParams`).
 */
export type DiodeLawDefaultWarning = {
	readonly code: "diode-law-default-parameters";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	readonly detail: string;
};

/**
 * A device whose law runs on at least one provisional `community` registry value,
 * because no datasheet, manufacturer model or owner measurement states it.
 *
 * **Why it is named.** A community value is a published number, not a measured fact
 * about the part: a SPICE model fit at other currents, or one author's bench reading.
 * The pedal still renders -- this is a notice, not a refusal -- but a reader quoting
 * the render is entitled to know which parts of it rest on provisional values and
 * where those values can be checked. Adding a better source for the same parameter
 * of the same part throws until the community record is removed, so this warning can
 * only ever name values nothing better has replaced.
 *
 * **What it does not claim.** Not that the value is wrong: only that it is
 * provisional. A device whose document types the parameter runs on its own typed
 * value instead and is not listed for that parameter.
 */
export type RegistryProvisionalValueWarning = {
	readonly code: "registry-provisional-value";
	readonly device: DeviceId;
	/** The part number as the source authored it. */
	readonly partNumber: string | null;
	/** The registry parameter names this device took from community values. */
	readonly parameters: readonly string[];
	/** The distinct community source URLs those values were taken from. */
	readonly urls: readonly string[];
	readonly detail: string;
};

/**
 * Junctions whose temperature fold ran on the silicon bandgap because no registry
 * entry states a material for the exact part -- or the part names none at all.
 * One notice per document, naming every such device, emitted only when the
 * ambient-temperature option moves the compile off 300 K (at the default there is
 * nothing to record: every program is byte-identical to today's).
 *
 * **Why it is named.** The bandgap moves the saturation current exponentially: at
 * 19 C a germanium junction's IS is ~0.6x its 300 K value while a silicon one's is
 * ~0.5x, so a defaulted germanium part biases measurably off. The notice is not a
 * claim that silicon is wrong -- most junctions are silicon -- only that the
 * number came from the consumer, not the source. An LED is named like any other
 * defaulted junction: its junction is a III-V the three-material law does not
 * cover, so LEDs run the silicon bandgap by construction.
 */
export type MaterialDefaultSiliconWarning = {
	readonly code: "material-default-silicon";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	/** The ambient temperature in kelvin the silicon bandgap was folded at. */
	readonly kelvin: number;
	readonly detail: string;
};

/**
 * A device parameter the source still types under its legacy spelling (`Aol`, `IS`, `BF`,
 * `Vt0`, `Beta`, `GBP`, `EmissionCoefficient`, ...), which the compiler still reads while
 * the artifacts migration to explicit `DeviceOverride` blocks is in flight. One warning per
 * device, naming every legacy key present.
 *
 * **Why it is named.** The end state (stage 4) reads device parameters from no other property:
 * a legacy key the migration drops without converting silently changes the program (or, for
 * keys the compiler never read, silently changes nothing while looking like it did). Naming
 * every still-read legacy key per device is the migration checklist, and the `overridden`
 * subset says which ones an override block already supersedes. REMOVAL of legacy reading is
 * stage 4, not this task: this warning is additive and changes no program.
 */
export type LegacyDeviceParameterWarning = {
	readonly code: "legacy-device-parameter";
	readonly device: DeviceId;
	/** Every legacy typed device-parameter key present on the component, as authored. */
	readonly keys: readonly string[];
	/** The subset an explicit override block supersedes (the override value wins). */
	readonly overridden: readonly string[];
	readonly detail: string;
};

/**
 * A `kind: led` device whose stated `Color` is outside the closed colour vocabulary
 * (`red`, `yellow`, `green`, `blue`, `white`, compared whole and case-sensitively).
 * The device keeps the LED class defaults; no colour law is keyed, nothing is
 * normalised or inferred, and the spelling stays the packet's problem to fix. One
 * warning per device, naming the device and quoting the value verbatim.
 */
export type LedColourUnmatchedWarning = {
	readonly code: "led-colour-unmatched";
	readonly device: DeviceId;
	/** The stated `Color` value verbatim, as authored (quotes and case included). */
	readonly value: string;
	readonly detail: string;
};

/**
 * One applied explicit parameter override: the device's values that came from its
 * `DeviceOverride` block rather than the registry or a class default. One notice per device,
 * so a player can show "measured by ... on ..." beside the part.
 *
 * A notice, never a refusal: the values already stamped (precedence override > legacy typed
 * key > registry > class default). `registryValue` is `null` when no registry value was
 * replaced -- either the part has no entry, or the entry states no such parameter -- and
 * `detail` says which.
 */
export type RegistryOverrideAppliedWarning = {
	readonly code: "registry-override-applied";
	readonly device: DeviceId;
	/** The part number as the source authored it (null when the device names none). */
	readonly partNumber: string | null;
	/** Per overridden parameter: what the override states and what it replaced. */
	readonly items: readonly {
		readonly parameter: string;
		readonly overrideValue: number;
		readonly registryValue: number | null;
	}[];
	readonly provenance: DeviceOverrideProvenance;
	readonly detail: string;
};

/**
 * Why one op-amp is named by `opamp-law-default-parameters`. `not-stated`: the part states no
 * output-swing pair, so the output runs the full supply. `stated-at-other-supply`: the part's
 * datasheet prints a pair, but at a supply other than this pedal's, and the lowering carried it
 * across by the row's stated `translation`; `printedSupplyVolts` is the row's total supply and
 * `circuitSupplyVolts` the span of the op-amp it was carried to.
 */
export type OpampLawDefaultItem =
	| { readonly device: DeviceId; readonly reason: "not-stated" }
	| {
			readonly device: DeviceId;
			readonly reason: "stated-at-other-supply";
			readonly printedSupplyVolts: number;
			readonly circuitSupplyVolts: number;
	  };

/**
 * Op-amps whose output swing the compiler could not take from the part at this pedal's supply:
 * either the part states no distance it stops short of the rails (`outputSwingDropHighVolts` /
 * `outputSwingDropLowVolts`), or it states one printed at another supply and the lowering carried it.
 * One warning per document, naming every such device with a typed reason (`items`); `devices` is
 * the same list without the reason.
 *
 * **Why it is named.** No real op-amp reaches its rails. `mxr-phase-90` read WEAK 79.6 deg on
 * rail-to-rail TL062s and SWEEPING 106.0 deg once they stopped 1.2 V short of each rail
 * (packet-study/mxr-phase-90, 2026-09-29), and three simulators agreed on the wrong answer because
 * the oracle deck follows the program's rails. A comparator or LFO near the rails, or a clipper, is
 * decided by this number. Almost every printed swing row is at +-15 V and almost every pedal runs
 * at 9 V, so a figure carried across the supply is a choice the part's datasheet does not make; the
 * second reason names it instead of hiding it.
 *
 * **What it does not claim.** Not that the source is wrong, and not that the stamped rails are
 * wrong for a circuit that never nears them; a unity-gain buffer at low level is untouched. The
 * claim is only that the swing came from the consumer's default (the supply) or from a datasheet
 * row carried across a supply, not from a figure printed for this pedal. LM358, LM324 and TL022 are
 * listed until a row for them is typed.
 */
export type OpampLawDefaultWarning = {
	readonly code: "opamp-law-default-parameters";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	readonly items: readonly OpampLawDefaultItem[];
	readonly detail: string;
};

/**
 * Op-amp sections whose gain-bandwidth product no source states, so both consoles run them on
 * the class default of 1 MHz. One warning per document, counting the sections and naming every
 * device that has one.
 *
 * **Why it is named.** Until `gainBandwidthHz` existed every op-amp in every pedal ran a 1 MHz
 * product, whatever its part: a gain-100 stage's closed-loop corner is `GBP / 100`, 10 kHz at
 * 1 MHz and 30 kHz at a 4558's printed 3 MHz, so a wrong product is audible exactly where a stage's
 * high-frequency droop sits. A section whose packet declares a typed `GBP`, or whose exact part id
 * has a datasheet figure in the catalog, is not listed. Naming the rest keeps the default visible.
 *
 * **What it does not claim.** Not that 1 MHz is wrong for the part -- only that no source says so.
 * Only railed sections are counted: an unrailed op-amp is a virtual short with no pole, so the
 * product does nothing there. A compandor's internal op-amp is counted (the law states no product),
 * under the compandor's device id.
 */
export type OpampGainBandwidthDefaultWarning = {
	readonly code: "opamp-gain-bandwidth-default";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	/** How many railed op-amp sections run on the class default. At least `devices.length`. */
	readonly sections: number;
	readonly detail: string;
};

/** One supply terminal of one op-amp that `opamp-supply-undeclared` names. */
export type OpampSupplyUndeclaredItem = {
	readonly device: DeviceId;
	readonly side: "high" | "low";
	readonly node: NodeId;
};

/**
 * Op-amps with a declared supply terminal on a node whose voltage nothing in the document states:
 * no rail, source, registered regulator, charge pump, or zener clamped to ground. Such an op-amp is
 * given the circuit-wide supply for that side (the widest pair in the document), which is the
 * right answer only when the node is a plain tap of that supply.
 *
 * **Why it is named.** The fallback is silent and renders: an op-amp powered from a divided or
 * regulated node (a zener-fed LFO inside a 9 V pedal) swings 9 V instead of the few volts it has,
 * and a comparator or oscillator on it can latch instead of running. `boss-aw-2` rendered as a
 * flat high-pass with its LFO latched for exactly this reason, with no diagnostic beside it.
 *
 * **What it does not claim.** Not that the source is wrong, and not that the fallback is wrong for a
 * stage that never nears the rails. One warning per document, with one item per device and side.
 *
 * **One measured basis.** Over the 158 tracked corpus documents (artifacts `f0eddc61b`, `pedalPartCatalog`),
 * after zener-clamped nodes are read: **15** documents carry it, **49** device-and-side items; `boss-aw-2`'s
 * IC5 is not one of them. 46 of the 49 items are `high`-side supply pins and 3 are `low`-side pins
 * (`moogerfooger-mf-102`, `mxr-distortion-plus`); what each node is, and whether the fallback is close to the
 * real rail there, was not examined, so the count is the census of where the fallback is in force and not a
 * count of defects.
 */
export type OpampSupplyUndeclaredWarning = {
	readonly code: "opamp-supply-undeclared";
	readonly device: null;
	readonly devices: readonly DeviceId[];
	readonly items: readonly OpampSupplyUndeclaredItem[];
	readonly detail: string;
};

export type ElectricallyIsolatedIcWarning = {
	readonly code: "electrically-isolated-ic";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * An integrated circuit the source declares and the program does not execute.
 *
 * **The silent class this closes.** Five paths in `resolveDevice` give an `ic` an `open` law, and
 * before this only one of them said so: `electrically-isolated-ic` named the isolated chips, and
 * `non-executable-support-shell` names a *transistor* shell. Measured over the 142-document corpus
 * on 2026-09-03, 88 of 104 opened ICs were named by nothing at all -- a compandor, a DSP, three
 * memories and a 74HCU04 among them -- so a packet compiled `ok`, rendered, and sounded like
 * something with a chip missing from it and no line of output that mentioned the chip.
 *
 * **What it does not claim.** Not that the open is wrong. A charge pump whose rail the document
 * declares separately, and a shell the packet draws for continuity, are both correctly opened and
 * both stay opened. The claim is only that the component is in the source and not in the program,
 * which is a fact a reader is entitled to. `reason` says which path decided it and
 * `detail` says what a fix would have to change.
 */
/**
 * A compiled program that executes no blocks, so its output port is reachable by nothing.
 *
 * `device` is null because this is a property of the whole program rather than of one component;
 * the component responsible, where there is a single one, is named by the `ic-not-executed` or
 * `electrically-isolated-ic` warning sitting beside it.
 */
export type OutputPortUnreachableWarning = {
	readonly code: "output-port-unreachable";
	readonly device: DeviceId | null;
	readonly detail: string;
};

export type IcNotExecutedWarning = {
	readonly code: "ic-not-executed";
	readonly device: DeviceId;
	readonly reason: OpenIcReason | "unrecorded";
	readonly detail: string;
	/**
	 * Present only for gap-candidate reasons (`registry-open`,
	 * `declared-class-without-model`): the phase-3 bucket from
	 * `classifyOpenIcGap`. Absent for declared opens and wiring states,
	 * which were never gap candidates and stay out of the phase-3 set.
	 */
	readonly gapClass?: OpenIcGapClass;
};

/**
 * A component the source marks `InterfaceOnly` or `SourceOnly` — interface or source
 * context (a panel-LED shell, a footswitch whose mechanical switching the source declines to
 * trace, an insert loop the product omits) that is not part of the modeled graph. v1 carried
 * this as an admission disposition; v2 now reads the same typed flag and drops the component
 * from the solve, so an open placeholder the source says not to model stops refusing the pedal.
 */
export type InterfaceOrSourceOnlyWarning = {
	readonly code: "interface-or-source-only";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A board position the source marks `DNP` — the footprint is there and nothing is fitted in it.
 *
 * Kept distinct from `interface-or-source-only` rather than folded into it, because the two say
 * different things and a reader of these warnings should be able to tell them apart: that one
 * means "this component is context, not circuit", while this one means "this component is
 * genuinely absent from the board". An unpopulated two-terminal position is an **open
 * circuit** — a stated fact about the circuit, not a missing value — so the component is
 * dropped rather than refused for the value it correctly does not carry.
 */
export type NotPopulatedWarning = {
	readonly code: "not-populated";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A `DNP` component that also declares no value — so dropping it is the only reason the
 * document compiles.
 *
 * **`DNP` is the one property whose effect is to make a refusal disappear.** Every other missing
 * fact refuses and names itself; `DNP` removes the component instead, and a removed component
 * cannot refuse. That asymmetry makes it the path of least resistance when a packet will not
 * compile, which is a pressure no other field is under.
 *
 * The distinction this warning draws is between two shapes that look identical in a diff:
 *
 *   - **Corroborated.** The component declares its value *and* is marked `DNP`: "this is a 10k
 *     position, unfitted". Nothing is concealed — a reader sees what would be there, and the
 *     claim can be checked against a board. This emits the ordinary `not-populated`.
 *   - **Load-bearing.** The component declares no value *and* is marked `DNP`. Without the mark
 *     it would have refused by name; with it, it silently leaves the circuit. The `DNP` is
 *     carrying the compile, and if the mark is wrong the part is simply gone with nothing
 *     reporting it.
 *
 * Load-bearing is not by itself a defect — an unpopulated position genuinely has no value to
 * declare, so this shape is exactly what a real DNP looks like. It is reported because it is the
 * shape in which a guess is indistinguishable from a fact, and the reader should get to see how
 * much of a document's compilation rests on it.
 *
 * Measured 2026-08-26: `mxr-carbon-copy` had eight components marked `DNP` in one edit, every one
 * of them carrying `SourceValue: visible-no-value-or-DNP` and `SourceStatus: defer` — the
 * tracer's own record that it could not tell whether the position was populated. All eight were
 * load-bearing, the packet compiled, and nothing in the pipeline said so.
 */
export type NotPopulatedWithoutValueWarning = {
	readonly code: "not-populated-without-value";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A component whose source states `kind: unsupported` — a real device class the format has no
 * typed entry for, so the source transcribed it as the nearest kind and recorded the truth in
 * `sourceTypeName`.
 *
 * **What happens.** The compiler skips the component from the solve rather than stamping it as
 * a different law (a relay is not a switch, not a resistor, and not an open circuit). Whatever
 * it does in the real pedal is absent from this program.
 *
 * **Why it is reported instead of refusing.** A component marked `unsupported` by the source
 * is a deliberate decision: the transcriber faced a class the format cannot carry and chose
 * transparency over misclassification. Refusing the pedal would punish the surrounding circuit
 * for a source boundary the transcriber already handled.
 */
export type UnsupportedComponentWarning = {
	readonly code: "unsupported-component";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * The output port sits upstream of the output transformer: an amp measured before its power
 * stage. See `resolvePorts`, which prefers a transformer-coupled jack precisely so this is rare.
 */
export type OutputPortNotTransformerCoupledWarning = {
	readonly code: "output-port-not-transformer-coupled";
	/** The jack the port resolved to, when one owns that node. */
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * An amp-shaped document -- one declaring a high-voltage power transformer -- whose graph
 * contains no output transformer, so its render is a preamp level. A documented packet boundary
 * in the one case that trips it, and never a pedal.
 */
export type NoOutputTransformerWarning = {
	readonly code: "no-output-transformer";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A tube lowered with its device-class fit because no catalog entry matched its part number.
 *
 * Not a defect on its own -- an unregistered tube gets a class law the way an unregistered
 * transistor does. It is a boundary on what the render can be quoted for: the tube's bias and gain
 * are another tube's. Every amp in the corpus carried this silently until it was measured.
 */
export type GenericTubeFitWarning = {
	readonly code: "generic-tube-fit";
	readonly device: DeviceId;
	/** The part number the source declared, or `null` when it declared none. */
	readonly partNumber: string | null;
	readonly detail: string;
};

/**
 * A control whose declared taper this stage could not turn into a law, so it renders linear.
 *
 * **Not the same thing as a document that states no taper.** A pot with no `Taper` at all, or one
 * whose source explicitly records the marking as unknown, has nothing for this stage to have
 * failed to read and is silent. This fires only where the source states something: a part marking
 * whose law is not derivable here (`W20`, `Boss-G-taper`, `BH`), or a taper core's format supports
 * and this runtime has no curve for (`stepped`, `custom`).
 *
 * Measured 2026-09-03: 69 of the corpus's 608 declared tapers fell through to linear, and all 69
 * did it silently. An audio pot rendered linear is audible across the whole knob sweep, which is
 * why this is reported rather than left to a reader of the source.
 */
export type TaperNotExecutableWarning = {
	readonly code: "taper-not-executable";
	readonly device: DeviceId;
	/** Exactly what the source declared, unfolded. */
	readonly declared: string;
	readonly detail: string;
};

/**
 * A document whose declared `nodes:` ledger and inline terminal `node:` refs place one terminal on
 * different nodes — two encodings of one circuit that disagree.
 *
 * This compiler and `@vessel-dsp/core` both treat the declared ledger as authoritative when a
 * terminal has both encodings. Divergence is still a source defect because one terminal is authored
 * with contradictory connectivity and the inline ref is ignored until reconciled. Reported per
 * terminal, because which terminal moved is the whole question.
 */
export type LedgerDivergenceWarning = {
	readonly code: "ledger-divergence";
	readonly device: DeviceId;
	/** `componentId/terminalName`, the key both encodings are indexed by. */
	readonly terminal: string;
	readonly detail: string;
};

/**
 * A speaker load modelled with a generic driver profile rather than the one the amp uses.
 *
 * Stage B's impedance curve has a real driver's *shape* — resonance peak, inductive rise — but not
 * this amp's driver, because no corpus packet identifies one in a form that resolves without a
 * forbidden name inference. Carried per jack so a render is never quoted as this amp's speaker.
 */
export type GenericSpeakerProfileWarning = {
	readonly code: "generic-speaker-profile";
	readonly device: DeviceId;
	/** The declared nominal the generic profile was scaled to. */
	readonly nominalOhms: number;
	readonly detail: string;
};

/**
 * A part whose terminals reach their law slots by declaration order, with nothing asserting what
 * that order means -- see `findUnverifiedPinoutBindings` for the measurement and for why no
 * connectivity rule replaces it.
 */
export type UnverifiedPinoutBindingWarning = {
	readonly code: "unverified-pinout-binding";
	readonly device: DeviceId;
	/** The part id the device identified to. */
	readonly partNumber: string;
	readonly detail: string;
};

/**
 * A sweepable control that is really power-domain hardware -- see `findPowerDomainControls` for
 * the measurement and for why structure cannot settle it.
 */
/**
 * A control whose declared ROLE the engine implements no law for: accepted, lowered, and then
 * ignored. Distinct from `control-cannot-affect-circuit`, which is a fact about the CIRCUIT; this
 * is a fact about the ENGINE.
 */
export type UnimplementedControlRoleWarning = {
	readonly code: "control-role-not-implemented";
	readonly control: ControlId;
	readonly role: string;
	readonly detail: string;
};

export type PowerDomainControlWarning = {
	readonly code: "power-domain-control";
	readonly device: DeviceId;
	readonly detail: string;
};

/**
 * A 555 whose own astable network puts the discharge phase below the shortest interval its
 * datasheet states the part for.
 *
 * **What it says and what it does not.** `dwellSeconds` is the datasheet's own low-time
 * equation (SLFS022K section 6.3.2, equation 2: tL = 0.693 x RB x C) read off the circuit's
 * RB (the resistor between DISCH and the TRIG/THRES node) and C (the capacitor from that node
 * to GND). Below `floorSeconds` two things are outside what is modelled: the real part's own
 * comparator storage time (up to 10 us, section 6.3.1) is not in the ideal equation, and this
 * model commits its latch once per solver step, so a phase shorter than one step is held for
 * the whole step and is not resolved. A program has no sample rate, so the step is not
 * compared here; the floor is the datasheet's, which is a lower bound on how short a phase
 * can be and still be what the equation says. A phase between the floor and one solver step
 * (20.8 us at 48 kHz, factor 1) is quantised to whole steps WITHOUT this warning, because the
 * compiler cannot know the step: that window has no diagnostic, only the measured error.
 */
export type TimerDwellBelowFloorWarning = {
	readonly code: "timer-dwell-below-datasheet-floor";
	readonly device: DeviceId;
	readonly dwellSeconds: number;
	readonly floorSeconds: number;
	readonly detail: string;
};

export type CompileWarning =
	| TimerDwellBelowFloorWarning
	| UnroutableThrowWarning
	| GenericSpeakerProfileWarning
	| LedgerDivergenceWarning
	| GenericTubeFitWarning
	| InertControlWarning
	| UnboundedOpampWarning
	| SupplyShortWarning
	| TaperNotExecutableWarning
	| OverDrivenNodeWarning
	| DanglingActiveTerminalWarning
	| ClockDriverSupplyAtGroundWarning
	| NonExecutableClockDriverWarning
	| NonExecutableSupportShellWarning
	| UnconnectedBehaviorComponentWarning
	| UnreadableTerminalRoleWarning
	| UnverifiedPinoutBindingWarning
	| PowerDomainControlWarning
	| UnimplementedControlRoleWarning
	| UnimplementedDeviceLawWarning
	| ElectricallyIsolatedIcWarning
	| RailWithoutVoltageWarning
	| FetLawDefaultWarning
	| BjtLawDefaultWarning
	| DiodeLawDefaultWarning
	| MaterialDefaultSiliconWarning
	| RegistryProvisionalValueWarning
	| LegacyDeviceParameterWarning
	| LedColourUnmatchedWarning
	| RegistryOverrideAppliedWarning
	| OpampLawDefaultWarning
	| OpampGainBandwidthDefaultWarning
	| OpampSupplyUndeclaredWarning
	| IcNotExecutedWarning
	| OutputPortUnreachableWarning
	| InterfaceOrSourceOnlyWarning
| NotPopulatedWarning
 	| NotPopulatedWithoutValueWarning
 	| UnsupportedComponentWarning
 	| UnexecutedActiveRegionWarning
	| OutputPortNotTransformerCoupledWarning
	| NoOutputTransformerWarning
	| DeclaredDelayWarning
	| ControlPositionDisagreesWarning
	| BypassEngagedDisagreesWarning
	| LatchEngagedDisagreesWarning
	| ModulationNotModelledWarning
	| ConverterScaleNotModelledWarning;

/**
 * A composed program that touches a data converter but runs unity in volts, because one side's
 * converter is unwired, ambiguous, or has no cited full scale. See `converter-scale.ts`: the
 * pedal's gain there is the DAC's full scale over the ADC's, and the program cannot say it.
 */
export type ConverterScaleNotModelledWarning = {
	readonly code: "converter-scale-not-modelled";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A delay macro whose modulation input the registry declares and the document wires, but which
 * admission refused -- so the delay is a constant and whatever sweeps it in the real pedal does
 * not reach it.
 *
 * Measured 2026-08-27: **no packet in the corpus modulates a delay from a solved node**, so every
 * flanger, chorus, vibrato and rotary renders as a fixed comb filter. That was invisible in the
 * program, which is the part this warning fixes -- not the modulation itself.
 */
export type ModulationNotModelledWarning = {
	readonly code: "modulation-not-modelled";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A delay macro whose delay time was **typed into the source** rather than derived from the
 * clock network it is wired to.
 *
 * This is the difference between simulating a delay and reporting one. A derived delay is a
 * consequence of the packet's own R and C and moves when either does; a declared `DelayMs` is a
 * number that renders whatever it says and cannot be wrong in any way a render could reveal --
 * so it must never be read as evidence about the circuit. Measured 2026-08-27: of 16 BBD
 * packets, 4 derive and 12 do not, and nothing distinguished them.
 *
 * A warning rather than a refusal: dropping twelve packets to punish their sources helps nobody,
 * and the fallback still produces a pedal worth hearing. What was not acceptable is shipping it
 * silently.
 */
export type DeclaredDelayWarning = {
	readonly code: "declared-delay-not-derived";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * The panel and the component disagree about where a control is set.
 *
 * `deviceInterface.controls[].defaultPosition` states where a knob ships; a component's `Wipe`
 * or `Position` states where that part's wiper physically sits. For a panel control they describe
 * the same thing, so a disagreement is a contradiction inside one document rather than a
 * precedence question. The panel declaration is used and the conflict is named -- silently
 * picking one is how a pedal ends up rendering at an operating point its own source denies.
 */
export type ControlPositionDisagreesWarning = {
	readonly code: "control-position-disagrees";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * The bypass switch's declared engaged position disagrees with the default
 * the compiler derived for it.
 *
 * `audio.bypass.engagedPosition` states which switch position is the effect;
 * the default is derived from connectivity, panel, and component state. When
 * they differ, either the source misstates the engaged position (the field
 * is unaudited boilerplate in most of the corpus) or the default is wrong --
 * both are product defects (a pedal that shows engaged while rendering dry,
 * or the reverse), so the disagreement is named rather than silently
 * resolved either way. The TR-2 case (declared 1 applied as the default) is
 * the one direction that does not warn.
 */
export type BypassEngagedDisagreesWarning = {
	readonly code: "bypass-engaged-disagrees";
	readonly device: DeviceId | null;
	readonly detail: string;
};

/**
 * A bistable latch whose connectivity-derived engaged side contradicts the
 * effect-status LED.
 *
 * The connectivity answer stands — the LED is the weaker evidence — and the
 * contradiction is named rather than silently kept: either the filed LED branch or
 * the gating derivation misreads the sheet, and both are product defects (a pedal
 * whose CHECK light disagrees with its rendered state, or the reverse). `device` is
 * the LED; the detail names the latch transistors, the LED, its polarity, and the
 * member each side selects.
 */
export type LatchEngagedDisagreesWarning = {
	readonly code: "latch-engaged-disagrees";
	readonly device: DeviceId | null;
	readonly detail: string;
};

export type CompileResult = CompileFailure | CompileSuccess;
