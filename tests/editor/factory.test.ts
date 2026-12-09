import { describe, expect, test } from "bun:test";
import { buildComponent } from "../../packages/core/src/editor/factory";
import { SCHX_CATALOG_DEFS } from "../../packages/core/src/formats/schx/catalog";
import { isLegalTerminalRole } from "../../packages/core/src/model/device-terminal-roles";
import type { ComponentKind } from "../../packages/core/src/model/types";

describe("buildComponent", () => {
	test("creates a resistor with two terminals shifted to the requested origin", () => {
		const r = buildComponent({ kind: "resistor", origin: { x: 100, y: 60 } });
		expect(r.kind).toBe("resistor");
		expect(r.origin).toEqual({ x: 100, y: 60 });
		expect(r.rotation).toBe(0);
		expect(r.flipped).toBe(false);
		expect(r.terminals).toEqual([
			{ name: "a", position: { x: 100, y: 40 } },
			{ name: "b", position: { x: 100, y: 80 } },
		]);
	});

	test("creates palette components with terminals aligned to SVG symbol anchors", () => {
		const diode = buildComponent({
			kind: "diode",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.Diode, Circuit",
		});
		const led = buildComponent({ kind: "led", origin: { x: 10, y: 10 } });
		const optocoupler = buildComponent({
			kind: "optocoupler",
			origin: { x: 100, y: 100 },
		});

		expect(diode.terminals).toEqual([
			{ name: "anode", role: "anode", position: { x: 0, y: -20 } },
			{ name: "cathode", role: "cathode", position: { x: 0, y: 20 } },
		]);
		expect(led.terminals).toEqual([
			{ name: "anode", role: "anode", position: { x: 10, y: -10 } },
			{ name: "cathode", role: "cathode", position: { x: 10, y: 30 } },
		]);
		expect(optocoupler.terminals).toEqual([
			{ name: "led+", position: { x: 80, y: 90 } },
			{ name: "led-", position: { x: 80, y: 110 } },
			{ name: "r1", position: { x: 120, y: 90 } },
			{ name: "r2", position: { x: 120, y: 110 } },
		]);
	});

	test("uses the kind prefix for the id, avoiding collisions", () => {
		const r1 = buildComponent({ kind: "resistor", origin: { x: 0, y: 0 } });
		expect(r1.id).toBe("R1");

		const r2 = buildComponent({
			kind: "resistor",
			origin: { x: 0, y: 0 },
			existingIds: new Set(["R1", "R2"]),
		});
		expect(r2.id).toBe("R3");
	});

	test("resolves a BJT variant from sourceTypeName", () => {
		const q = buildComponent({
			kind: "bjt",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.PnpBjt, Circuit",
		});
		expect(q.terminals.map((t) => t.name)).toEqual([
			"collector",
			"base",
			"emitter",
		]);
		expect(q.sourceTypeName).toBe("Circuit.PnpBjt, Circuit");
	});

	test("resolves SPDT switches with switch terminal names", () => {
		const sw = buildComponent({
			kind: "switch",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.SPDT, Circuit",
		});
		expect(sw.terminals.map((t) => t.name)).toEqual([
			"common",
			"throw0",
			"throw1",
		]);
	});

	test("resolves multi-throw switches with one common terminal and numbered throws", () => {
		const sp3t = buildComponent({
			kind: "switch",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.SP3T, Circuit",
		});
		const sp4t = buildComponent({
			kind: "switch",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.SP4T, Circuit",
		});

		expect(sp3t.terminals.map((t) => t.name)).toEqual([
			"common",
			"throw0",
			"throw1",
			"throw2",
		]);
		expect(sp4t.terminals.map((t) => t.name)).toEqual([
			"common",
			"throw0",
			"throw1",
			"throw2",
			"throw3",
		]);
	});

	test("falls back to default def when sourceTypeName is unknown", () => {
		const sw = buildComponent({
			kind: "switch",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.UnknownSwitch, X",
		});
		// first 'switch' def in catalog is shortType Switch (TWO_TERMINAL_AB)
		expect(sw.terminals.map((t) => t.name)).toEqual(["a", "b"]);
	});

	test("label kind has no terminals and still receives a unique id", () => {
		const lbl = buildComponent({ kind: "label", origin: { x: 5, y: 5 } });
		expect(lbl.terminals).toEqual([]);
		expect(lbl.id).toBe("LBL1");
	});

	test("BJT variants carry collector/base/emitter roles on the matching terminals", () => {
		for (const sourceTypeName of [
			"Circuit.BipolarJunctionTransistor, Circuit",
			"Circuit.NpnBjt, Circuit",
			"Circuit.PnpBjt, Circuit",
		]) {
			const q = buildComponent({
				kind: "bjt",
				origin: { x: 0, y: 0 },
				sourceTypeName,
			});
			expect(q.terminals.map((t) => [t.name, t.role])).toEqual([
				["collector", "collector"],
				["base", "base"],
				["emitter", "emitter"],
			]);
		}
	});

	test("LiveSPICE junction FET variant carries drain/gate/source roles", () => {
		const j = buildComponent({
			kind: "jfet",
			origin: { x: 0, y: 0 },
			sourceTypeName: "Circuit.JunctionFieldEffectTransistor, Circuit",
		});
		expect(j.terminals.map((t) => [t.name, t.role])).toEqual([
			["drain", "drain"],
			["gate", "gate"],
			["source", "source"],
		]);
	});

	test("TubeDiode's anode is a plate and its cathode stays a cathode", () => {
		const v = buildComponent({ kind: "tube-diode", origin: { x: 0, y: 0 } });
		expect(v.terminals.map((t) => [t.name, t.role])).toEqual([
			["anode", "plate"],
			["cathode", "cathode"],
		]);
	});

	test("editor-default LED carries anode/cathode roles", () => {
		const led = buildComponent({ kind: "led", origin: { x: 0, y: 0 } });
		expect(led.terminals.map((t) => [t.name, t.role])).toEqual([
			["anode", "anode"],
			["cathode", "cathode"],
		]);
	});

	test("op-amp carries nonInverting/inverting/output/supply roles", () => {
		const u = buildComponent({ kind: "opamp", origin: { x: 0, y: 0 } });
		expect(u.terminals.map((t) => [t.name, t.role])).toEqual([
			["vin+", "nonInverting"],
			["vin-", "inverting"],
			["vout", "output"],
			["vcc", "supplyPositive"],
			["vee", "supplyNegative"],
		]);
	});

	test("OTA carries role mappings including bias and output", () => {
		const o = buildComponent({ kind: "ota", origin: { x: 0, y: 0 } });
		expect(o.terminals.map((t) => [t.name, t.role])).toEqual([
			["vin+", "nonInverting"],
			["vin-", "inverting"],
			["ibias", "bias"],
			["iout", "output"],
			["vcc", "supplyPositive"],
			["vee", "supplyNegative"],
		]);
	});

	test("two-terminal sources mark + as positive and - as negative", () => {
		for (const kind of [
			"voltage-source",
			"current-source",
			"battery",
		] as const) {
			const s = buildComponent({ kind, origin: { x: 0, y: 0 } });
			expect(s.terminals.map((t) => [t.name, t.role])).toEqual([
				["+", "positive"],
				["-", "negative"],
			]);
		}
	});

	test("generic IC's numbered pins carry the pin role", () => {
		const ic = buildComponent({ kind: "ic", origin: { x: 0, y: 0 } });
		expect(ic.terminals.map((t) => [t.name, t.role])).toEqual([
			["p1", "pin"],
			["p2", "pin"],
			["p3", "pin"],
			["p4", "pin"],
			["p5", "pin"],
			["p6", "pin"],
			["p7", "pin"],
			["p8", "pin"],
		]);
	});

	test("every catalog kind the editor can add carries legal roles on every terminal it declares", () => {
		// The required kinds the catalog can produce. Every one is producible
		// by the add path, and every one is covered below; `led` and
		// `optocoupler` are editor defaults rather than catalog entries and
		// are covered by the dedicated tests above.
		const requiredKinds: readonly ComponentKind[] = [
			"bjt",
			"jfet",
			"mosfet",
			"triode",
			"pentode",
			"tube-diode",
			"diode",
		];
		const coveredKinds = new Set<ComponentKind>();
		for (const def of SCHX_CATALOG_DEFS) {
			coveredKinds.add(def.kind);
			const component = buildComponent({
				kind: def.kind,
				origin: { x: 0, y: 0 },
			});
			for (const terminal of component.terminals) {
				if (terminal.role !== undefined) {
					expect(isLegalTerminalRole(def.kind, terminal.role)).toBe(true);
				}
				if (requiredKinds.includes(def.kind)) {
					expect(terminal.role).toBeDefined();
				}
			}
		}
		for (const kind of requiredKinds) {
			expect(coveredKinds.has(kind)).toBe(true);
		}
	});
});
