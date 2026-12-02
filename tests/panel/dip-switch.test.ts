import { describe, expect, test } from "bun:test";
import {
	parseInterchangeYaml,
	serializeInterchangeYaml,
	validateDocument,
} from "../../packages/core/src";
import {
	dipSwitchDevices,
	dipSwitchTerminalNames,
} from "../../packages/core/src/model/dip-switch";
import {
	type CircuitDocument,
	type Component,
	EMPTY_DOCUMENT,
	type PropertyValue,
} from "../../packages/core/src/model/types";
import { extractPanel } from "../../packages/core/src/panel";

const at = { x: 0, y: 0 };

function dip(
	ways: number,
	properties: Record<string, PropertyValue> = {},
): Component {
	return {
		id: "SW1",
		kind: "switch",
		name: "SW1",
		origin: at,
		rotation: 0,
		flipped: false,
		terminals: dipSwitchTerminalNames(ways).map((name) => ({
			name,
			position: at,
		})),
		devices: dipSwitchDevices(ways),
		properties: { SwitchKind: "dip", Ways: ways, ...properties },
		sourceTypeName: "Circuit.Switch",
	};
}

const panelOf = (component: Component) =>
	extractPanel({
		...EMPTY_DOCUMENT,
		components: [component],
	} as CircuitDocument);

describe("a DIP switch on the panel", () => {
	for (const ways of [1, 2, 8, 12]) {
		test(`${ways} way${ways === 1 ? "" : "s"}: kind dip, ${ways} poles of 2 positions`, () => {
			const { switches } = panelOf(dip(ways));
			expect(switches).toHaveLength(1);
			const control = switches[0]!;
			expect(control.switchKind).toBe("dip");
			expect(control.ways).toBe(ways);
			expect(control.poles).toBe(ways);
			expect(control.positions).toBe(2);
			expect(control.defaultPosition).toBe(0);
		});
	}

	test("a stated Ways that is out of range does not throw: the pin count stands in, two pins to a way", () => {
		// validateDocument reports it (dip-switch-ways-invalid); the panel only has to stay readable.
		expect(panelOf(dip(4, { Ways: 99 })).switches[0]?.ways).toBe(4);
		expect(panelOf(dip(4, { Ways: "four" })).switches[0]?.ways).toBe(4);
	});

	test("a pin count past 24 is held at 12 ways", () => {
		const big = { ...dip(12, { Ways: 99 }), terminals: dip(14).terminals };
		expect(panelOf(big).switches[0]?.ways).toBe(12);
	});

	test("every other switch keeps its kind and has no ways", () => {
		// `devices` is left out rather than set to undefined: the project builds with
		// exactOptionalPropertyTypes, which refuses an explicit undefined.
		const { devices: _devices, ...dipWithoutDevices } = dip(2);
		const spdt: Component = {
			...dipWithoutDevices,
			terminals: dipSwitchTerminalNames(2)
				.slice(0, 3)
				.map((name) => ({
					name,
					position: at,
				})),
			properties: {},
			sourceTypeName: "Circuit.SPDT",
		};
		const control = panelOf(spdt).switches[0]!;
		expect(control.switchKind).toBe("spdt");
		expect("ways" in control).toBe(false);
	});
});

describe("a DIP switch in the interchange format", () => {
	const ways = 2;
	const yaml = `schema: circuit-interchange/v3
metadata:
  name: "DIP switch"
  description: "A 2-way DIP switch."
  partNumber: ""
source:
  format: vdsp
  filename: dip-switch.vdsp
components:
  - id: SW1
    kind: switch
    name: SW1
    sourceTypeName: Circuit.Switch
    origin:
      x: 0
      y: 0
    rotation: 0
    flipped: false
    terminals:
${[1, 2, 3, 4]
	.map(
		(pin) => `      - name: "${pin}"
        position:
          x: ${pin <= ways ? 0 : 30}
          y: ${10 * (pin <= ways ? pin : 2 * ways + 1 - pin)}
`,
	)
	.join("")}    devices:
      - id: way1
        kind: switch
        terminals:
          - "1"
          - "4"
      - id: way2
        kind: switch
        terminals:
          - "2"
          - "3"
    properties:
      SwitchKind: dip
      Ways: ${ways}
wires: []
`;

	test("parses, validates clean, and keeps Ways and the ways through a round trip", () => {
		const doc = parseInterchangeYaml(yaml);
		expect(doc.warnings).toEqual([]);
		expect(
			validateDocument(doc).filter((issue) =>
				issue.code.startsWith("dip-switch-"),
			),
		).toEqual([]);
		const sw = doc.components[0]!;
		expect(sw.properties.Ways).toBe(2);
		expect(sw.devices?.map((way) => [way.id, ...way.terminals])).toEqual([
			["way1", "1", "4"],
			["way2", "2", "3"],
		]);

		const again = parseInterchangeYaml(serializeInterchangeYaml(doc));
		expect(again.components[0]?.properties.Ways).toBe(2);
		expect(again.components[0]?.devices).toEqual(sw.devices);
		expect(extractPanel(again).switches[0]?.switchKind).toBe("dip");
	});

	test("a file that says dip but leaves out the devices is refused by validation", () => {
		const bare = yaml.replace(/ {4}devices:\n(?: {6,}.*\n)+/, "");
		expect(bare).not.toContain("devices:");
		const issues = validateDocument(parseInterchangeYaml(bare));
		expect(issues.map((issue) => issue.code)).toContain(
			"dip-switch-devices-invalid",
		);
	});
});
