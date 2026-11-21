// Player-specific admission measurement report: the shapes the player
// worklet adds to the runtime protocol's `loaded` reply, and the flag the
// engine sends on `load`.
//
// The runtime protocol (`V2WorkletOutboundMessage`) is owned by
// `@vessel-dsp/runtime` and cannot grow player fields; these ride the same
// messages as extra properties (the worklet posts them, the engine reads
// them through local types). Both sides import this file as types only, so
// it adds no runtime edge to either bundle -- in particular the worklet
// bundle's no-external-imports assertion is unaffected.

/** One program slot's solver-schedule counters, read off the WASM console. */
export type PlayerProgramScheduleEntry = {
	readonly slot: number;
	/** Every solve that ran a schedule since prepare. */
	readonly solves: number;
	/** Schedule solves that collapsed on a pivot and were re-solved densely. */
	readonly fallbacks: number;
	/** Solves that ran a compiled sparse kernel. */
	readonly kernelSolves: number;
	readonly repivotedBlocks: number;
	readonly abandonedBlocks: number;
	readonly droppedBlocks: number;
};

/**
 * Player extension on the inbound `load` message. The runtime worklet
 * ignores it; the player worklet reads it. Absent means measure (the
 * fail-closed direction: a load that does not explicitly opt out is
 * measured). The engine sets it false only on selection rebuilds, where the
 * program is unchanged and its cost is already cached -- re-measuring on the
 * audio thread mid-playback would itself be a dropout.
 */
export type PlayerLoadMeasurementFlag = {
	readonly playerMeasureProgram?: boolean;
};

/**
 * Player extension on the inbound `load` message. The runtime worklet
 * ignores it; the player worklet reads it. A finite integer >= 1 forces
 * the runtime to prepare at that oversample factor (explicit override for
 * tests/benchmarking, or the engine's 1x hold for rate-dependent programs);
 * absent means the worklet measures the candidates and decides itself.
 * `oversampleReason` carries the forcing side's reason for the report.
 */
export type PlayerOversampleFlag = {
	readonly oversample?: number;
	readonly oversampleReason?: string;
};

/** Player extension on the outbound `loaded` reply. */
export type PlayerLoadedMeasurement = {
	/**
	 * This program's own per-sample cost in nanoseconds, timed on the
	 * shipped console on the audio thread during this load (warmed,
	 * hot drive, mean of the timed blocks at the prepared oversample
	 * factor), summed over the program slots. Null when nothing was
	 * measured (flag off, no wasm engine, or the timing threw): the static
	 * verdict decides then.
	 */
	readonly measuredNsPerSample?: number | null;
	readonly programSchedule?: readonly PlayerProgramScheduleEntry[];
	/**
	 * The oversample decision behind this load: the factor the runtime was
	 * prepared at, the pure decision's reason, the per-factor block costs
	 * priced on THIS device on the audio thread, and the resampler latency
	 * the factor adds in host samples (reported, never compensated).
	 */
	readonly oversample?: {
		readonly factor: number;
		readonly reason: string;
		readonly costs: readonly {
			readonly factor: number;
			readonly ok: boolean;
			readonly p99Ms?: number;
			readonly meanMs?: number;
			readonly maxMs?: number;
			readonly blocks?: number;
			readonly note?: string;
		}[];
		readonly latencyHostSamples: number | null;
	} | null;
};

/**
 * Player extension on an inbound `ir` slot. The runtime protocol's IR
 * descriptor carries taps and nothing else: it was written for a chain that
 * convolved in TypeScript, where a filter needed no engine. The convolution
 * now runs in `@vessel-dsp/chain`'s C++/WASM convolver, and an
 * `AudioWorkletGlobalScope` cannot fetch, so the player posts the engine's
 * bytes beside the taps -- the same contract as the `nam` slot's
 * `wasmBytes` (which the runtime owns because NAM was always WASM). The
 * runtime worklet never reads this field.
 */
export type PlayerIrSlotWasm = {
	readonly wasmBytes?: ArrayBuffer;
};
