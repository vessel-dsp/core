// Builders import round 2 (2026-12-22): catalog rows cited from manufacturer sheets fetched
// for the parts the kit BOMs print, and package/RoHS/maker-prefix aliases. Grade, rank and
// voltage letters are NOT aliases: PN2222/2N2907 are not PN2222A/2N2907A (they took their
// own bare-number rows in round 3, builder-parts-round3.test.ts), while BC108A/B/C take
// their own rows at their printed TYP gains.
import { describe, expect, test } from "bun:test";
import { pedalPartCatalog } from "../src/part-catalog";
import { canonicalPartId } from "../src/part-number";
import { registryEntryFor, registryLawFor } from "../src/registry";
import { findPartRegistryData } from "../src/registry-data";

describe("builder-parts round 2 rows", () => {
	test("BC107 and the BC108 gain ranks carry the Philips printed figures", () => {
		expect(registryLawFor(pedalPartCatalog, "BC107", "bjt")?.kind).toBe("bjt");
		const bc107 = findPartRegistryData("BC107");
		expect(bc107?.params.forwardBeta?.value).toBeCloseTo(222.4859546, 6);
		expect(bc107?.params.saturationCurrent?.value).toBeCloseTo(7.6822511e-14, 20);
		// Each A/B/C rank is its own row at its printed TYP, not the unbinned BC108 figure.
		expect(findPartRegistryData("BC108A")?.params.forwardBeta?.value).toBe(180);
		expect(findPartRegistryData("BC108B")?.params.forwardBeta?.value).toBe(290);
		expect(findPartRegistryData("BC108C")?.params.forwardBeta?.value).toBe(520);
		expect(findPartRegistryData("BC108")?.params.forwardBeta?.value).toBeCloseTo(296.6479395, 6);
	});

	test("BC173, BC237B and 2N2484 carry their sheets' figures", () => {
		expect(findPartRegistryData("BC173")?.params.forwardBeta?.value).toBeCloseTo(296.6479395, 6);
		expect(findPartRegistryData("BC173")?.params.saturationCurrent?.value).toBeCloseTo(6.3312899e-14, 20);
		expect(findPartRegistryData("BC237B")?.params.forwardBeta?.value).toBe(290);
		expect(findPartRegistryData("BC237B")?.params.saturationCurrent?.value).toBeCloseTo(7.6822511e-14, 20);
		expect(findPartRegistryData("2N2484")?.params.forwardBeta?.value).toBeCloseTo(447.2135955, 6);
		expect(findPartRegistryData("2N2484")?.params.saturationCurrent?.value).toBeCloseTo(8.3261401e-15, 20);
	});

	test("2SK246, 2N5953 and PN4393 carry full JFET channels", () => {
		expect(findPartRegistryData("2SK246")?.params.thresholdVolts?.value).toBeCloseTo(-3.35, 9);
		expect(findPartRegistryData("2SK246")?.params.transconductance?.value).toBeCloseTo(6.77211e-4, 12);
		expect(findPartRegistryData("2N5953")?.params.thresholdVolts?.value).toBeCloseTo(-1.9, 9);
		expect(findPartRegistryData("2N5953")?.params.transconductance?.value).toBeCloseTo(1.0387812e-3, 12);
		expect(findPartRegistryData("PN4393")?.params.thresholdVolts?.value).toBeCloseTo(-1.75, 9);
		expect(findPartRegistryData("PN4393")?.params.transconductance?.value).toBeCloseTo(1.0612245e-2, 12);
	});

	test("1N4747A and 1N5229 carry their nominal zener voltages", () => {
		expect(findPartRegistryData("1N4747A")?.params.breakdownVolts?.value).toBe(20);
		expect(findPartRegistryData("1N5229")?.params.breakdownVolts?.value).toBe(4.3);
	});

	test("MPSA13 gets no row: a Darlington is not a single-transistor law", () => {
		expect(findPartRegistryData("MPSA13")).toBeNull();
		expect(registryLawFor(pedalPartCatalog, "MPSA13", "bjt")).toBeNull();
	});
});

describe("builder-parts round 2 aliases", () => {
	const aliases: ReadonlyArray<readonly [string, string]> = [
		["CD4047BE", "CD4047"],
		["CD4066BE", "CD4066"],
		["LM324N", "LM324"],
		["CD4049UB", "CD4049"],
		["CD4049BE", "CD4049"],
		["CD4069UB", "CD4069"],
		["CD4007B", "CD4007"],
		["CD4046", "CD4046B"],
		["CD4015", "CD4015B"],
		["CA3130", "CA3130EZ"],
		["LM386N", "LM386"],
		["JRC4559", "4559"],
		["RC4580", "4580"],
		["RC1458", "1458"],
		["4558D", "4558"],
		["4558DD", "4558"],
		["MPSA06G", "MPSA06"],
	];

	test("canonicalPartId maps each package/maker spelling onto its die", () => {
		for (const [variant, target] of aliases) {
			expect(canonicalPartId(variant), variant).toBe(canonicalPartId(target));
			expect(canonicalPartId(variant), variant).toBe(variant === "CA3130" ? "CA3130EZ" : canonicalPartId(target));
		}
	});

	test("each alias spelling resolves to the target's catalog entry", () => {
		for (const [variant, target] of aliases) {
			const found = registryEntryFor(pedalPartCatalog, { partId: variant, evidence: "exact-part" });
			expect(found, variant).not.toBeNull();
			expect(found?.partIds.map((id) => id.toUpperCase())).toContain(target.toUpperCase());
		}
	});

	test("grade and rank letters are not aliases and stay unresolved", () => {
		// PN2222 and 2N2907 left this list in round 3: each now resolves to its OWN
		// bare-number row (not to the A grade), asserted in builder-parts-round3.test.ts.
		for (const variant of ["1N34", "2SK30", "TL072P", "LM324A", "BC547A"]) {
			expect(registryEntryFor(pedalPartCatalog, { partId: variant, evidence: "exact-part" }), variant).toBeNull();
		}
		expect(canonicalPartId("PN2222")).not.toBe(canonicalPartId("PN2222A"));
		expect(canonicalPartId("2N2907")).not.toBe(canonicalPartId("2N2907A"));
		expect(canonicalPartId("1N34")).not.toBe(canonicalPartId("1N34A"));
		expect(canonicalPartId("2SK30")).not.toBe(canonicalPartId("2SK30A"));
	});
});
