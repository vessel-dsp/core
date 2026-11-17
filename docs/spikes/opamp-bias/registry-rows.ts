import { opampRegistryRecords } from "/home/joseph/projects/VesselDSP/core-opamp-bias/packages/compiler/src/part-catalog";
import { opampInputBiasAbsent } from "/home/joseph/projects/VesselDSP/core-opamp-bias/packages/compiler/src/registry-data/opamp";
const recs = opampRegistryRecords as any[];
const fmt = (v: number) => String(Number(v.toPrecision(3)));
const nA = (x: any) => (x === undefined ? "-" : fmt(x.value * 1e9));
const mV = (x: any) => (x === undefined ? "-" : fmt(x.value * 1e3));
const src = (x: any) => { const s: string = x?.source ?? ""; const m = s.match(/^([^ ]+) \(([^)]*)\) (p\d+[^,]*)/); return m ? `${m[1].split("/").pop()} ${m[3]}` : s.slice(0, 60); };
for (const r of recs) {
	if (r.inputBiasCurrentTypAmps === undefined && r.inputBiasCurrentMaxAmps === undefined && r.inputOffsetVoltageMaxVolts === undefined) continue;
	console.log(`${r.partIds.slice(0, 3).join("/")}${r.partIds.length > 3 ? `(+${r.partIds.length - 3})` : ""} | typ ${nA(r.inputBiasCurrentTypAmps)} nA | max ${nA(r.inputBiasCurrentMaxAmps)} nA | dir ${r.inputBiasDirection?.direction ?? "-"} | maxVos ${mV(r.inputOffsetVoltageMaxVolts)} mV | maxIos ${nA(r.inputOffsetCurrentMaxAmps)} nA | ${src(r.inputBiasCurrentMaxAmps ?? r.inputBiasCurrentTypAmps ?? r.inputOffsetVoltageMaxVolts)}`);
}
console.log("--- absent");
const ab: any = opampInputBiasAbsent;
const entries = Array.isArray(ab) ? ab : Object.entries(ab).map(([k, v]) => ({ id: k, ...(v as object) }));
for (const e of entries as any[]) console.log(`${e.partIds.join(",")} :: ${String(e.reason).slice(0, 200)}`);
