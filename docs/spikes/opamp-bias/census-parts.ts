// Part-id census (X21): across the compiled corpus documents, per op-amp part id, how many op-amp
// section laws (railed / unrailed) and documents use it, and whether the catalog states a gain-bandwidth
// figure for it today. Read-only against the corpus; reads the lawed netlist (law resolutions plus the
// devices' own identity), not the text of any packet.
//   ARTIFACTS=<extract> bun docs/spikes/opamp-bias/census-parts.ts [--json=<file>]
import { readFileSync, writeFileSync } from "node:fs";
import { compile, pedalPartCatalog } from "@vessel-dsp/compiler";
import { attachDeviceLaws } from "@vessel-dsp/compiler/device-laws";
import { readNetlist } from "@vessel-dsp/compiler/netlist";
import { arg, corpusFiles } from "./lib";

type Row = { slug: string; device: string; part: string | null; railed: boolean; kind: string };
const rows: Row[] = [];
for (const { slug, file } of corpusFiles()) {
	const source = readFileSync(file, "utf8");
	if (compile(source, { registry: pedalPartCatalog }).status !== "ok") continue;
	const netlist = readNetlist(source);
	const lawed = attachDeviceLaws(netlist, pedalPartCatalog);
	const byId = new Map(lawed.netlist.devices.map((d) => [d.id, d]));
	for (const resolution of lawed.resolutions) {
		if (resolution.outcome !== "law") continue;
		const law = resolution.law;
		if (law.kind !== "ideal-opamp" && law.kind !== "compandor") continue;
		const id = resolution.device.replace(/#\d+$/, "");
		const device = byId.get(id) ?? byId.get(resolution.device);
		rows.push({
			slug, device: resolution.device, part: device?.identity.partNumber ?? null,
			railed: law.kind === "ideal-opamp" && law.railHigh !== null && law.railLow !== null,
			kind: law.kind,
		});
	}
}
const by = new Map<string, Row[]>();
for (const r of rows) { const k = `${r.kind}:${r.part ?? "(none)"}`; (by.get(k) ?? by.set(k, []).get(k)!).push(r); }
console.log("kind:part".padEnd(34) + " sections railed unrailed docs");
for (const [k, g] of [...by].sort((a, b) => b[1].length - a[1].length)) {
	console.log(`${k.padEnd(34)} ${String(g.length).padStart(8)} ${String(g.filter((r) => r.railed).length).padStart(6)} ${String(g.filter((r) => !r.railed).length).padStart(7)} ${String(new Set(g.map((r) => r.slug)).size).padStart(4)}`);
}
console.log(`${rows.length} op-amp section laws in ${new Set(rows.map((r) => r.slug)).size} documents`);
const out = arg("json", "");
if (out !== "") writeFileSync(out, JSON.stringify(rows, null, 1));
