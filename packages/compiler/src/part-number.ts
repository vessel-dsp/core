/**
 * Manufacturer ordering code -> canonical die identifier.
 *
 * **Why this exists.** `boss-rv-6` declares `UPD800402GJ-211` and `boss-st-2` declares
 * `uPD800402GJ-211-UEN-A(ESC)`. **Same silicon.** Neither matches the catalog's
 * `UPD800402GJ-211-UEN-A` exactly, so both fell through to `declaredType` — and because the two
 * packets declare *different* classes, one got a bucket-brigade macro and the other got nothing.
 * A package suffix decided whether a pedal received a DSP model.
 *
 * **The rules are deliberately narrow and the alias table is the safety valve.** A normaliser that
 * guesses aggressively merges parts that differ, which is worse than the problem it solves: a
 * missed match is a diagnosable refusal, a wrong match is silent and executes. So the rules handle
 * only what is mechanically unambiguous, and everything else is an explicit alias with the two
 * codes written out where a reader can judge them.
 */

/** Suffixes that are packaging, tape/reel or grade markings rather than die identity. */
const GRADE_SUFFIXES: readonly string[] = [
	"-UEN-A",
	"-TR",
	"-T2",
	"-T13",
	"-WE2",
	"-RMN6TP",
	"-B2",
	"-B01",
	"-VS",
	"-E2",
	"-JAP",
];

/**
 * Explicit die-identity aliases. **Each entry is a claim that two ordering codes are the same
 * die**, and it is written here rather than inferred so that it can be reviewed and cited.
 */
const ALIASES: ReadonlyMap<string, string> = new Map([
	["UPD4013C1", "UPD4013"],
	["UPD4013C6", "UPD4013"],
	["UPD4013C", "UPD4013"],
	// NEC uPD6379 datasheet, ORDERING INFORMATION: uPD6379GR is the one ordering code for the
	// 5 V uPD6379 die, GR being the 8-pin SOP. (L is the 3.3 V die, A a different pinout.)
	["UPD6379GR", "UPD6379"],
	// Builders import round 2 (2026-12-22): package / tape / RoHS suffixes and maker prefixes
	// only -- each pair below is the same die under the manufacturer's own naming. Grade,
	// rank and voltage letters (PN2222/PN2222A, BC108B/BC108, TL072P/TL072, ...) are
	// deliberately absent: they change figures, so they take their own row or nothing.
	// TI orderables printed in the fetched TI sheets' Package Option Addenda:
	// CD4047BE (PDIP), CD4066BE (PDIP), LM324N (PDIP (N)).
	["CD4047BE", "CD4047"],
	["CD4066BE", "CD4066"],
	["LM324N", "LM324"],
	// TI CMOS device names stem + package orderable already in the catalog: CD4049UB and
	// CD4069UB are TI's device titles, CD4049UBE/CD4069UBE their PDIP orderables; CD4049BE
	// and CD4007B are the same stem with the B-series suffix TI's CMOS sheets print.
	["CD4049UB", "CD4049"],
	["CD4049BE", "CD4049"],
	["CD4069UB", "CD4069"],
	["CD4007B", "CD4007"],
	// Bare device stems for entries keyed on the B-series / orderable spelling (the
	// CD4047 entry already lists the bare stem beside CD4047B).
	["CD4046", "CD4046B"],
	["CD4015", "CD4015B"],
	// CA3130 is printed as its own column in Intersil FN817 ('CA3130, CA3130A', Table 1
	// AOL TYP 320 kV/V for both grades); the catalog entry is keyed on the CA3130EZ orderable.
	["CA3130", "CA3130EZ"],
	// TI LM386 PDIP orderables are LM386N-1/-3/-4: LM386N is that stem with the N package code.
	["LM386N", "LM386"],
	// Maker-prefix spellings of generic family numbers that already ride their family
	// entries with no figure of their own (the bare 4558/4559/4580/1458 verdicts): JRC is
	// the JRC/NJM4559 maker's prefix, RC the same maker-prefix pattern RC4558 already uses.
	["JRC4559", "4559"],
	["RC4580", "4580"],
	["RC1458", "1458"],
	// D/DD are DIP package suffixes (NJM4558D/NJM4558DD orderables in the same entry).
	["4558D", "4558"],
	["4558DD", "4558"],
	// onsemi Pb-free suffix: ordering tables print the G suffix for the RoHS variant
	// (e.g. BC237BG in the BC237/D sheet) -- MPSA06G is MPSA06 with that suffix.
	["MPSA06G", "MPSA06"],
]);

/**
 * Case-folded, whitespace-free, with trailing parenthesised markings and known grade suffixes
 * removed, then run through the alias table.
 *
 * **Parenthesised groups are always trailing markings** in this corpus -- `(ESC)`, `(MR3)`,
 * `(TE85L/F)`, `(T)` -- never part of the die identity, which is why that one rule is general
 * while the suffix rule is a fixed vocabulary.
 */
export function canonicalPartId(raw: string): string {
	let s = raw.toUpperCase().replace(/\s+/gu, "");
	// leading vendor lower-case `u` for micro (uPD -> UPD) is already handled by the upper-case.
	let changed = true;
	while (changed) {
		changed = false;
		const withoutParens = s.replace(/\([^()]*\)$/u, "");
		if (withoutParens !== s) {
			s = withoutParens;
			changed = true;
		}
		for (const suffix of GRADE_SUFFIXES) {
			if (s.length > suffix.length && s.endsWith(suffix)) {
				s = s.slice(0, -suffix.length);
				changed = true;
				break;
			}
		}
	}
	return ALIASES.get(s) ?? s;
}

/**
 * Do two ordering codes name the same die? **Not symmetric-by-accident**: one code being a strict
 * prefix of the other is NOT treated as a match, because `M5K4164` and `M5K4164ANL` differ by a
 * package code that this table has not been told about, and guessing there is the failure mode
 * above.
 */
export function samePart(a: string, b: string): boolean {
	return canonicalPartId(a) === canonicalPartId(b);
}
