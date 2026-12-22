// Builders import round 3 (2026-12-22): catalog rows cited from the manufacturer sheets
// saved by the datasheet hunt, superseding round 2's "not added" verdicts for PN2222,
// 2N2907 and BC184. Each figure is the part's own sheet's printed TYP or the midpoint of
// its printed two-sided range; MIN-only/MAX-only figures yield nothing, so several rows
// are single-parameter. Grade/rank figures are never borrowed: PN2222 is not PN2222A,
// 2N2907 is not 2N2907A, and BC337's classification ranks get no rows.
import { describe, expect, test } from "bun:test";
import { pedalPartCatalog } from "../src/part-catalog";
import { canonicalPartId } from "../src/part-number";
import { registryEntryFor, registryLawFor, registryOpampGainBandwidth, registryOpampInputBias } from "../src/registry";
import { findPartRegistryData } from "../src/registry-data";

describe("builder-parts round 3 BJT rows", () => {
	test("PN2222 is its own BF-only row, not an alias of PN2222A", () => {
		expect(registryLawFor(pedalPartCatalog, "PN2222", "bjt")?.kind).toBe("bjt");
		const pn2222 = findPartRegistryData("PN2222");
		expect(pn2222?.params.forwardBeta?.value).toBeCloseTo(173.2050808, 6);
		// No VBE(on) row on the sheet (VBE(sat) MAX-only): IS stays on the class default.
		expect(pn2222?.params.saturationCurrent).toBeUndefined();
		expect(canonicalPartId("PN2222")).not.toBe(canonicalPartId("PN2222A"));
		expect(findPartRegistryData("PN2222A")).not.toBeNull();
	});

	test("2N2907 is its own BF-only row from the bare Philips row (PNP is structural)", () => {
		expect(registryLawFor(pedalPartCatalog, "2N2907", "bjt")?.kind).toBe("bjt");
		const n2907 = findPartRegistryData("2N2907");
		expect(n2907?.params.forwardBeta?.value).toBeCloseTo(173.2050808, 6);
		expect(n2907?.params.saturationCurrent).toBeUndefined();
		expect(canonicalPartId("2N2907")).not.toBe(canonicalPartId("2N2907A"));
	});

	test("2N3565 carries the NJ scan's DC bin, BF-only (no VBE row printed)", () => {
		expect(findPartRegistryData("2N3565")?.params.forwardBeta?.value).toBe(300);
		expect(findPartRegistryData("2N3565")?.params.saturationCurrent).toBeUndefined();
	});

	test("BC337 carries the unbinned hFE1 bin; its rank rows get no row", () => {
		expect(findPartRegistryData("BC337")?.params.forwardBeta?.value).toBeCloseTo(250.998008, 6);
		// VBE(on) MAX-only at 300 mA: no IS derivation.
		expect(findPartRegistryData("BC337")?.params.saturationCurrent).toBeUndefined();
		for (const rank of ["BC33716", "BC33725", "BC33740"]) {
			expect(findPartRegistryData(rank), rank).toBeNull();
		}
	});

	test("BC183 derives IS from VBE(on) and BF from the small-signal bin", () => {
		const bc183 = findPartRegistryData("BC183");
		expect(bc183?.params.saturationCurrent?.value).toBeCloseTo(6.3312899e-14, 20);
		expect(bc183?.params.forwardBeta?.value).toBeCloseTo(335.4101966, 6);
	});

	test("BC184 is IS-only: DC hFE is MIN-only and no small-signal row is printed", () => {
		const bc184 = findPartRegistryData("BC184");
		expect(bc184?.params.saturationCurrent?.value).toBeCloseTo(6.3312899e-14, 20);
		expect(bc184?.params.forwardBeta).toBeUndefined();
		// The C grade is a different row with its own DC bin; neither borrows the other.
		expect(findPartRegistryData("BC184C")?.params.forwardBeta?.value).toBeCloseTo(447.2135955, 6);
	});

	test("2N5172 carries both derived figures from the Fairchild on-characteristics", () => {
		const n5172 = findPartRegistryData("2N5172");
		expect(n5172?.params.saturationCurrent?.value).toBeCloseTo(5.2556761e-17, 20);
		expect(n5172?.params.forwardBeta?.value).toBeCloseTo(223.6067977, 6);
	});

	test("BC109B is its own rank row at the Philips printed TYP, not the unbinned BC109", () => {
		const bc109b = findPartRegistryData("BC109B");
		expect(bc109b?.params.forwardBeta?.value).toBe(290);
		expect(bc109b?.params.forwardBeta?.basis).toBe("datasheet");
		expect(bc109b?.params.saturationCurrent?.value).toBeCloseTo(7.6822511e-14, 20);
		expect(findPartRegistryData("BC109")?.params.forwardBeta?.value).toBe(400);
	});
});

describe("builder-parts round 3 JFET and op-amp rows", () => {
	test("2SK117 carries the full unbinned Toshiba channel", () => {
		const sk117 = findPartRegistryData("2SK117");
		expect(sk117?.class).toBe("jfet");
		expect(sk117?.params.thresholdVolts?.value).toBeCloseTo(-0.85, 9);
		expect(sk117?.params.transconductance?.value).toBeCloseTo(1.0519031e-2, 12);
		expect(registryLawFor(pedalPartCatalog, "2SK117", "fet")?.kind).toBe("fet");
	});

	test("OPA2604 resolves as a dual op-amp with its printed gain, GBW and unsigned bias", () => {
		const found = registryEntryFor(pedalPartCatalog, { partId: "OPA2604", evidence: "exact-part" });
		expect(found).not.toBeNull();
		expect(found?.model.kind).toBe("sections");
		if (found?.model.kind !== "sections") return;
		expect(found.model.pinout).toHaveLength(8);
		expect(found.model.sections).toHaveLength(2);
		for (const section of found.model.sections) {
			expect(section.law.kind).toBe("ideal-opamp");
			if (section.law.kind !== "ideal-opamp") continue;
			// AOL TYP 100 dB at VO = +-10 V, RL = 1 kOhm (SBOS006A 6.5 p5).
			expect(section.law.openLoopGain).toBe(100000);
			// GBW TYP 20 MHz at G = 100, stamped by the gain-bandwidth pass.
			expect(section.law.gainBandwidthHz).toBe(20e6);
			// Direction unsigned: printed magnitudes only, no nominal bias stamped.
			expect(section.law.inputBiasPlusAmps).toBeUndefined();
			// Output swing stays absent under D4.
			expect(section.law.outputSwingDropHighVolts).toBeUndefined();
		}
		for (const id of ["OPA2604", "OPA2604AP", "OPA2604AU"]) {
			expect(registryOpampGainBandwidth(pedalPartCatalog, id), id).toBe(20e6);
			expect(registryOpampInputBias(pedalPartCatalog, id), id).toBeNull();
		}
	});
});
