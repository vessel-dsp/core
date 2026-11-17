// Spike (X21): the ngspice deck extension (program-to-spice.x21.patch) against closed forms, for the offset path the corpus never exercises.
// Run from a workbench root that has the patch applied, with `@vessel-dsp/*` pointed at this tree (bun --tsconfig-override). Log: logs/07-deck-offset-closed-forms.log
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compile, emptyRegistry, type Program } from "@vessel-dsp/compiler";
import { ReferenceRuntime } from "@vessel-dsp/runtime";
import { nonInvertingStage, type StageOptions } from "/home/joseph/projects/VesselDSP/core-opamp-bias/packages/runtime/tests/non-inverting-stage";
import { programToSpiceDeck } from "./scripts/lib/program-to-spice";
import { parseNgspiceWrdata } from "./scripts/spice-reference";

type Fields = { inputBiasPlusAmps?: number; inputBiasMinusAmps?: number; inputOffsetVolts?: number };
const dir = process.env.TMPDIR ?? "/tmp";
function build(options: StageOptions, fields: Fields): Program {
	const r = compile(nonInvertingStage(options), { registry: emptyRegistry });
	if (r.status !== "ok") throw new Error("compile");
	return { ...r.program, blocks: r.program.blocks.map((b: any) => b.kind === "mna" ? { ...b, stamps: b.stamps.map((s: any) => s.kind === "ideal-opamp" ? { ...s, ...fields } : s) } : b) } as Program;
}
function spiceDc(program: Program, tag: string): number {
	const dataPath = join(dir, `x21-${tag}.data`);
	const deck = programToSpiceDeck(program, { hz: 1000, amplitude: 0, seconds: 0.01, stepSeconds: 1 / (48000 * 4), dataPath } as any);
	if (deck === null) throw new Error("no deck");
	const cir = join(dir, `x21-${tag}.cir`);
	writeFileSync(cir, deck.text);
	execFileSync("ngspice", ["-b", cir], { encoding: "utf8", timeout: 60000, stdio: ["pipe", "pipe", "pipe"] });
	const t = parseNgspiceWrdata(readFileSync(dataPath, "utf8"));
	const col = t.columns[1]!;
	const vals = (t as any).rows ? (t as any).rows.map((r: any) => r[col]) : (t as any).data?.[col];
	const tail = (vals as number[]).slice(Math.floor((vals as number[]).length / 2));
	return tail.reduce((a, b) => a + b, 0) / tail.length;
}
function runtimeDc(program: Program): number {
	const rt = new ReferenceRuntime(program); rt.prepare(48000);
	let last = 0;
	for (let i = 0; i < 24; i++) { const o = rt.process(new Float64Array(240)); last = o[o.length - 1]!; }
	return last;
}
const A = 1e5;
const closed = (Rf: number, Rg: number, Rp: number, f: Fields) => {
	const k = 1 / Rf + 1 / Rg;
	const vplus = -(f.inputBiasPlusAmps ?? 0) * Rp;
	return ((f.inputBiasMinusAmps ?? 0) + k * (vplus + (f.inputOffsetVolts ?? 0))) / (1 / Rf + k / A);
};
const cases: Array<{ name: string; opt: StageOptions; f: Fields }> = [
	{ name: "railed  Vos +1 mV", opt: { rfOhms: 1e5, rgOhms: 1e4 }, f: { inputOffsetVolts: 1e-3 } },
	{ name: "unrailed Vos +1 mV", opt: { rfOhms: 1e5, rgOhms: 1e4, rails: false }, f: { inputOffsetVolts: 1e-3 } },
	{ name: "railed  Ib- -100 nA", opt: { rfOhms: 1e5, rgOhms: 1e4 }, f: { inputBiasMinusAmps: -1e-7 } },
	{ name: "unrailed Ib- +100 nA", opt: { rfOhms: 1e5, rgOhms: 1e4, rails: false }, f: { inputBiasMinusAmps: 1e-7 } },
	{ name: "railed  Ib+ -100 nA via Rp 10k", opt: { rfOhms: 1e5, rgOhms: 1e4, plusSeriesOhms: 1e4 }, f: { inputBiasPlusAmps: -1e-7 } },
	{ name: "railed  both -100 nA, Rp=Rf||Rg (cancels)", opt: { rfOhms: 1e5, rgOhms: 1e4, plusSeriesOhms: 1e5 * 1e4 / (1e5 + 1e4) }, f: { inputBiasPlusAmps: -1e-7, inputBiasMinusAmps: -1e-7 } },
	{ name: "railed  all three", opt: { rfOhms: 1e5, rgOhms: 1e4, plusSeriesOhms: 1e4 }, f: { inputBiasPlusAmps: -6e-8, inputBiasMinusAmps: -6e-8, inputOffsetVolts: -2e-3 } },
];
let i = 0;
for (const c of cases) {
	const p = build(c.opt, c.f);
	const cf = closed(c.opt.rfOhms, c.opt.rgOhms, c.opt.plusSeriesOhms ?? 0, c.f);
	const rt = runtimeDc(p), sp = spiceDc(p, `case${i++}`);
	console.log(`${c.name.padEnd(44)} closed ${(cf * 1e3).toFixed(4)} mV | runtime ${(rt * 1e3).toFixed(4)} mV | ngspice ${(sp * 1e3).toFixed(4)} mV`);
}
