import type { ChainNode } from "../types.js";
import { resampleImpulseResponse } from "../ir-resample.js";
import type { IrConvolverModule } from "../ir-convolver.js";

export interface CabinetIrConfig {
	id?: string;
	name?: string;
	ir?: Float64Array | Float32Array | number[];
	lowCutHz?: number;
	highCutHz?: number;
	mix?: number;
	irSampleRate?: number;
	/**
	 * The instantiated IR convolver engine. Async instantiation belongs to the caller -- see
	 * `ir-convolver.js`. The node refuses to prepare without one rather than running a different
	 * convolution: there is one implementation of this filter, and it is the WASM one.
	 */
	engine?: IrConvolverModule;
}

/** The block the node hands the engine at a time; the chain calls it with 128. */
const MAX_FRAMES = 1024;

interface Biquad {
	b0: number;
	b1: number;
	b2: number;
	a1: number;
	a2: number;
}

function lowpassCoeffs(cutoffHz: number, sampleRate: number): Biquad {
	const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
	const q = 1 / Math.SQRT2;
	const alpha = Math.sin(w0) / (2 * q);
	const cosw0 = Math.cos(w0);
	const b0 = (1 - cosw0) / 2;
	const b1 = 1 - cosw0;
	const b2 = (1 - cosw0) / 2;
	const a0 = 1 + alpha;
	return {
		b0: b0 / a0,
		b1: b1 / a0,
		b2: b2 / a0,
		a1: (-2 * cosw0) / a0,
		a2: (1 - alpha) / a0,
	};
}

function highpassCoeffs(cutoffHz: number, sampleRate: number): Biquad {
	const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
	const q = 1 / Math.SQRT2;
	const alpha = Math.sin(w0) / (2 * q);
	const cosw0 = Math.cos(w0);
	const b0 = (1 + cosw0) / 2;
	const b1 = -(1 + cosw0);
	const b2 = (1 + cosw0) / 2;
	const a0 = 1 + alpha;
	return {
		b0: b0 / a0,
		b1: b1 / a0,
		b2: b2 / a0,
		a1: (-2 * cosw0) / a0,
		a2: (1 - alpha) / a0,
	};
}

/**
 * A cabinet or reverb impulse response as a chain node.
 *
 * **The convolution itself runs in WebAssembly** (`ir-convolver/ir-convolver.wasm`, built by
 * `scripts/build-ir-convolver.sh`). This class owns the controls, the rate conversion at prepare
 * time and the node contract; the per-sample work -- the 128-tap direct term, the uniform partitioned
 * tail, both biquads and the mix -- is `ir_process`. Double precision all the way through, matching
 * the TypeScript convolver this replaced (board-p2 row 78).
 */
export class CabinetIrNode implements ChainNode {
	readonly id: string;
	readonly name: string;
	readonly kind = "cabinet-ir";
	bypassed = false;
	mix = 1.0;

	private readonly engine: IrConvolverModule | null;
	private instanceId = 0;
	private inPointer = 0;
	private outPointer = 0;
	private inView: Float64Array | null = null;
	private outView: Float64Array | null = null;

	private sourceIr: Float64Array;
	private sourceRate: number | undefined;
	private ir: Float64Array;

	private sampleRate = 48000;
	private lowCutHz = 20;
	private highCutHz = 20000;

	private hp: Biquad = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
	private lp: Biquad = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
	private hpActive = false;
	private lpActive = false;

	constructor(id = "cab-ir", name = "Cabinet IR", config?: CabinetIrConfig) {
		this.id = id;
		this.name = name;
		this.engine = config?.engine ?? null;
		if (config?.mix !== undefined)
			this.mix = Math.max(0, Math.min(1, config.mix));
		if (config?.lowCutHz !== undefined)
			this.lowCutHz = Math.max(20, Math.min(500, config.lowCutHz));
		if (config?.highCutHz !== undefined)
			this.highCutHz = Math.max(1000, Math.min(20000, config.highCutHz));
		if (config?.irSampleRate !== undefined)
			this.sourceRate = config.irSampleRate;

		if (config?.ir && config.ir.length > 0) {
			this.sourceIr = new Float64Array(config.ir);
			if (this.sourceRate === undefined) this.sourceRate = undefined;
		} else {
			// Synthetic placeholder IR, not a 4x12 capture. 128 samples at 48 kHz.
			this.sourceIr = this.generateDefaultCabinetIr();
			this.sourceRate = 48000;
		}

		this.ir = new Float64Array(this.sourceIr);
		this.rebuild();
		this.updateFilters();
	}

	setIr(
		irData: Float64Array | Float32Array | number[],
		irSampleRate?: number,
	): void {
		this.sourceIr = new Float64Array(irData);
		if (irSampleRate !== undefined) {
			this.sourceRate = irSampleRate;
		} else {
			this.sourceRate = undefined;
		}
		this.deriveEffectiveIr();
		this.rebuild();
		this.clearState();
	}

	getIr(): Float64Array {
		return new Float64Array(this.ir);
	}

	prepare(sampleRate: number): void {
		this.sampleRate = sampleRate;
		this.deriveEffectiveIr();
		this.rebuild();
		this.updateFilters();
		this.clearState();
	}

	reset(): void {
		this.clearState();
	}

	getParam(id: string): number | undefined {
		switch (id) {
			case "lowCutHz":
				return this.lowCutHz;
			case "highCutHz":
				return this.highCutHz;
			case "mix":
				return this.mix;
			default:
				return undefined;
		}
	}

	setParam(id: string, value: number): void {
		switch (id) {
			case "lowCutHz":
				this.lowCutHz = Math.max(20, Math.min(500, value));
				this.updateFilters();
				break;
			case "highCutHz":
				this.highCutHz = Math.max(1000, Math.min(20000, value));
				this.updateFilters();
				break;
			case "mix":
				this.mix = Math.max(0, Math.min(1, value));
				this.ensureInstance();
				this.engine?._ir_setMix(this.instanceId, this.mix);
				break;
		}
	}

	getParams(): Record<string, number> {
		return {
			lowCutHz: this.lowCutHz,
			highCutHz: this.highCutHz,
			mix: this.mix,
		};
	}

	process(input: Float64Array | Float32Array): Float64Array {
		const length = input.length;
		const output = new Float64Array(length);

		if (this.bypassed || this.ir.length === 0) {
			for (let i = 0; i < length; i++) {
				output[i] = input[i] ?? 0;
			}
			return output;
		}

		const engine = this.ensureInstance();
		for (let offset = 0; offset < length; offset += MAX_FRAMES) {
			const frames = Math.min(MAX_FRAMES, length - offset);
			// Re-derived only when the heap identity changes. `ALLOW_MEMORY_GROWTH` detaches every
			// existing view on a growth, and a detached `Float64Array` reads as zeros rather than
			// throwing -- so the check is an identity comparison, not a try/catch.
			const inputView = this.inputView();
			for (let i = 0; i < frames; i++) {
				inputView[i] = input[offset + i] ?? 0;
			}
			engine._ir_process(this.instanceId, this.inPointer, this.outPointer, frames);
			const outputView = this.outputView();
			for (let i = 0; i < frames; i++) {
				output[offset + i] = outputView[i] ?? 0;
			}
		}

		return output;
	}

	dispose(): void {
		if (this.engine) {
			if (this.instanceId > 0) this.engine._ir_destroyInstance(this.instanceId);
			// `_free(0)` is a no-op, so this covers the never-instantiated node too.
			this.engine._free(this.inPointer);
			this.engine._free(this.outPointer);
		}
		this.instanceId = 0;
		this.inPointer = 0;
		this.outPointer = 0;
		this.inView = null;
		this.outView = null;
	}

	/**
	 * The engine instance, created on first use. A node without an engine refuses here by name:
	 * there is no second convolution implementation to fall back to, and returning silence would
	 * hide the missing module.
	 */
	private ensureInstance(): IrConvolverModule {
		if (!this.engine) {
			throw new Error(
				"CabinetIrNode needs the IR convolver engine: instantiate `ir-convolver.js` (see " +
					"`instantiateIrConvolver`) and pass it as `{ engine }`",
			);
		}
		if (this.instanceId <= 0) {
			const instanceId = this.engine._ir_createInstance();
			if (instanceId <= 0) {
				throw new Error("ir_createInstance refused");
			}
			const bytes = this.ir.length * Float64Array.BYTES_PER_ELEMENT;
			const inputPointer = this.engine._malloc(MAX_FRAMES * Float64Array.BYTES_PER_ELEMENT);
			const outputPointer = this.engine._malloc(MAX_FRAMES * Float64Array.BYTES_PER_ELEMENT);
			const irPointer = this.engine._malloc(bytes);
			if (inputPointer <= 0 || outputPointer <= 0 || irPointer <= 0) {
				throw new Error("ir-convolver heap allocation failed");
			}
			try {
				this.engine.HEAPF64.set(this.ir, irPointer >> 3);
				if (this.engine._ir_setIr(instanceId, irPointer, this.ir.length) !== 1) {
					throw new Error("ir_setIr refused the impulse response");
				}
			} finally {
				this.engine._free(irPointer);
			}
			this.instanceId = instanceId;
			this.inPointer = inputPointer;
			this.outPointer = outputPointer;
			this.inView = null;
			this.outView = null;
			this.pushFilters();
			this.engine._ir_setMix(this.instanceId, this.mix);
		}
		return this.engine;
	}

	private inputView(): Float64Array {
		if (this.inView === null || this.inView.buffer !== this.engine?.HEAPF64.buffer) {
			const offset = this.inPointer >> 3;
			this.inView = this.engine!.HEAPF64.subarray(offset, offset + MAX_FRAMES);
		}
		return this.inView;
	}

	private outputView(): Float64Array {
		if (this.outView === null || this.outView.buffer !== this.engine?.HEAPF64.buffer) {
			const offset = this.outPointer >> 3;
			this.outView = this.engine!.HEAPF64.subarray(offset, offset + MAX_FRAMES);
		}
		return this.outView;
	}

	private deriveEffectiveIr(): void {
		if (this.sourceRate !== undefined && this.sourceRate !== this.sampleRate) {
			this.ir = resampleImpulseResponse(
				this.sourceIr,
				this.sourceRate,
				this.sampleRate,
			);
		} else {
			this.ir = new Float64Array(this.sourceIr);
		}
	}

	/** Hand the effective impulse response to the engine, replacing any previous one. */
	private rebuild(): void {
		if (!this.engine) return;
		this.dispose();
		this.ensureInstance();
	}

	private updateFilters(): void {
		this.hpActive = this.lowCutHz > 20;
		this.lpActive = this.highCutHz < 20000;
		if (this.hpActive) {
			this.hp = highpassCoeffs(this.lowCutHz, this.sampleRate);
		}
		if (this.lpActive) {
			this.lp = lowpassCoeffs(this.highCutHz, this.sampleRate);
		}
		if (this.instanceId > 0) this.pushFilters();
	}

	private pushFilters(): void {
		if (!this.engine || this.instanceId <= 0) return;
		const hp = this.hp;
		const lp = this.lp;
		this.engine._ir_setLowCut(
			this.instanceId,
			this.hpActive ? 1 : 0,
			hp.b0,
			hp.b1,
			hp.b2,
			hp.a1,
			hp.a2,
		);
		this.engine._ir_setHighCut(
			this.instanceId,
			this.lpActive ? 1 : 0,
			lp.b0,
			lp.b1,
			lp.b2,
			lp.a1,
			lp.a2,
		);
	}

	private clearState(): void {
		if (this.engine && this.instanceId > 0) {
			this.engine._ir_reset(this.instanceId);
		}
	}

	private generateDefaultCabinetIr(): Float64Array {
		// Synthetic placeholder IR, not a 4x12 capture. 128 samples at 48 kHz.
		const len = 128;
		const ir = new Float64Array(len);
		const decay = 0.04;

		for (let i = 0; i < len; i++) {
			const t = i / 48000;
			const f1 = 110;
			const f2 = 3200;
			const env = Math.exp(-i * decay);
			ir[i] =
				env *
				(0.6 * Math.sin(2 * Math.PI * f1 * t) +
					0.4 * Math.sin(2 * Math.PI * f2 * t));
		}

		let maxVal = 0;
		for (let i = 0; i < len; i++) {
			maxVal = Math.max(maxVal, Math.abs(ir[i] ?? 0));
		}
		if (maxVal > 0) {
			for (let i = 0; i < len; i++) {
				ir[i] = (ir[i] ?? 0) / maxVal;
			}
		}

		return ir;
	}
}
