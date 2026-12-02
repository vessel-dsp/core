import type {
	ControlContext,
	ControlApplicabilityPredicate,
	ControlGroup,
	ControlInterfaceAssignmentHint,
	ControlInterfaceBinding,
	ControlInterfaceConnector,
	ControlInterfacePolarity,
	DeviceInterfaceBinding,
	DeviceInterfaceControl,
	PanelPlacementMetadata,
	ParsedQuantity,
	Warning,
} from "../model/types";

// ---------- Static panel descriptor (extracted from a CircuitDocument) ----------

export type KnobTaper = "linear" | "log" | "reverse-log" | "unknown";
export type KnobControlMode = "continuous" | "stepped";

export type KnobStep = Readonly<{
	index: number;
	position: number;
	label?: string;
}>;

export type Knob = Readonly<{
	id: string;
	name: string;
	taper: KnobTaper;
	controlMode?: KnobControlMode;
	defaultPosition: number;
	steps?: readonly KnobStep[];
	resistance?: ParsedQuantity;
	gangGroup?: string;
	description?: string;
}>;

export type SliderOrientation = "vertical" | "horizontal";

export type SliderRange = Readonly<{
	min: number;
	max: number;
	unit?: string;
	center?: number;
}>;

export type SliderControl = Readonly<{
	id: string;
	name: string;
	defaultPosition: number;
	orientation: SliderOrientation;
	range?: SliderRange;
	gangGroup?: string;
	description?: string;
}>;

export type SwitchKind =
	| "spst"
	| "spdt"
	| "sp3t"
	| "sp4t"
	| "3pdt"
	| "toggle"
	| "rotary"
	| "dip"
	| "unknown";

export type SwitchControl = Readonly<{
	id: string;
	name: string;
	switchKind: SwitchKind;
	/** A DIP switch's ways, each an independent on/off pole (`poles` is the same number). Omitted on every other kind. */
	ways?: number;
	poles: number;
	positions: number;
	defaultPosition: number;
	gangGroup?: string;
	partNumber?: string;
	description?: string;
}>;

export type LedIndicator = Readonly<{
	id: string;
	name: string;
	color?: string;
	partNumber?: string;
	description?: string;
}>;

/**
 * The closed LED indicator colour vocabulary a compiler may key measured
 * colour-default laws by. Compared as whole values, case-sensitively: `red` is in,
 * `Red`, `amber`, `red-green` and `"red"` (literal quote characters) are out. This is
 * the typed fact behind a stated `Color` component property; the panel extractor keeps
 * its own free-string colour (stated or inferred) and is untouched by it.
 */
export const LED_INDICATOR_COLOURS = ["red", "yellow", "green", "blue", "white"] as const;

/** One closed-vocabulary LED indicator colour. */
export type LedIndicatorColour = (typeof LED_INDICATOR_COLOURS)[number];

/**
 * The stated value when it is exactly one vocabulary word, else undefined. No
 * normalisation, no substring or prefix matching, no inference: anything outside the
 * vocabulary reads as unstated here, and the caller decides whether that is silent
 * (absent) or a diagnostic (stated but unusable).
 */
export function parseLedIndicatorColour(value: unknown): LedIndicatorColour | undefined {
	return typeof value === "string" &&
		(LED_INDICATOR_COLOURS as readonly string[]).includes(value)
		? (value as LedIndicatorColour)
		: undefined;
}

export type DisplayKind =
	| "lcd-character"
	| "lcd-graphic"
	| "oled"
	| "seven-segment"
	| "led-matrix"
	| "custom"
	| "unknown";

export type DisplayBusKind =
	| "i2c"
	| "spi"
	| "parallel"
	| "gpio"
	| "serial"
	| "module-internal"
	| "unknown";

export type DisplayGrid = Readonly<{
	rows: number;
	columns: number;
}>;

export type DisplayIndicator = Readonly<{
	id: string;
	name: string;
	displayKind: DisplayKind;
	bus?: DisplayBusKind;
	grid?: DisplayGrid;
	driverComponentId?: string;
	sourceComponentId?: string;
	partNumber?: string;
	description?: string;
	defaultText?: readonly string[];
}>;

export type JackRole =
	| "input"
	| "output"
	| "direct-output"
	| "send"
	| "return"
	| "expression"
	| "tempo-tap"
	| "external-control"
	| "unknown";

export type JackAudioRole =
	| "guitar-input"
	| "bass-input"
	| "main-output"
	| "mono-output"
	| "output-a"
	| "output-a-mono"
	| "output-b"
	| "stereo-output-b"
	| "direct-output"
	| "dry-output"
	| "wet-output"
	| (string & {});

export type ExternalControlAssignmentHint = ControlInterfaceAssignmentHint;

export type JackPort = Readonly<{
	id: string;
	name: string;
	role: JackRole;
	audioRole?: JackAudioRole;
	impedance?: ParsedQuantity;
	sourceTypeName?: string;
	sourceComponentId?: string;
	controlRole?: string;
	interface?: string;
	connector?: ControlInterfaceConnector;
	assignmentHint?: ExternalControlAssignmentHint;
	polarity?: ControlInterfacePolarity;
	binding?: ControlInterfaceBinding;
	description?: string;
}>;

export type Panel = Readonly<{
	placement?: PanelPlacementMetadata;
	knobs: readonly Knob[];
	sliders?: readonly SliderControl[];
	switches: readonly SwitchControl[];
	leds: readonly LedIndicator[];
	displays?: readonly DisplayIndicator[];
	jacks: readonly JackPort[];
}>;

export type DeviceInterfaceProvenance =
	| "vdsp-declared"
	| "source-inferred"
	| "runtime-descriptor-inferred"
	| "control-interface-declared";

export type ExtractedDeviceInterfaceControl = DeviceInterfaceControl &
	Readonly<{
		provenance: DeviceInterfaceProvenance;
		inferredBinding?: DeviceInterfaceBinding;
	}>;

export type ExtractedControlGroupMembership = Readonly<{
	group: ControlGroup;
	control: ExtractedDeviceInterfaceControl;
	order?: number;
	appliesWhen?: ControlApplicabilityPredicate;
	description?: string;
}>;

export type ExtractedDeviceInterface = Readonly<{
	groups: readonly ControlGroup[];
	contexts: readonly ControlContext[];
	controls: readonly ExtractedDeviceInterfaceControl[];
	groupMemberships: readonly ExtractedControlGroupMembership[];
	placement?: PanelPlacementMetadata;
	diagnostics: readonly Warning[];
}>;

// ---------- Runtime control state (UI ↔ DSP wire protocol) ----------

// Every control reports its value through a tagged-union ControlValue.
// The same shape is used in messages going UI → DSP (`control/set`) and DSP → UI
// (`control/changed`, e.g. LED illumination from a level detector).
export type KnobValue = Readonly<{ kind: "knob"; position: number }>;
export type SliderValue = Readonly<{ kind: "slider"; position: number }>;
export type SwitchValue = Readonly<{ kind: "switch"; position: number }>;
export type LedValue = Readonly<{
	kind: "led";
	on: boolean;
	intensity?: number;
}>;

export type ControlValue = KnobValue | SliderValue | SwitchValue | LedValue;

export type ControlState = Readonly<Record<string, ControlValue>>;

// ---------- Wire protocol ----------

// Message envelope — JSON serializable. Implementations can put this on top of
// any transport (postMessage, WebSocket, MIDI sysex, OSC bundle, FFI marshalling).
// The `requestId` field is optional and lets a caller correlate request/response
// when the transport doesn't already preserve ordering.

export type PanelMessage =
	| Readonly<{ type: "panel/load"; panel: Panel; requestId?: string }>
	| Readonly<{
			type: "state/snapshot";
			state: ControlState;
			requestId?: string;
	  }>
	| Readonly<{ type: "state/request"; requestId?: string }>
	| Readonly<{
			type: "control/set";
			controlId: string;
			value: ControlValue;
			requestId?: string;
	  }>
	| Readonly<{
			type: "control/changed";
			controlId: string;
			value: ControlValue;
			requestId?: string;
	  }>
	| Readonly<{
			type: "control/error";
			controlId: string;
			reason: string;
			requestId?: string;
	  }>;

export const PANEL_PROTOCOL_VERSION = 1 as const;
