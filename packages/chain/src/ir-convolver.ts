// The typed boundary to `ir-convolver/ir-convolver.js`, the plain-WASM IR convolver.
//
// Separate from the node for the same reason `nam/engine.ts` is separate from `NamNode`:
// **instantiating the module is asynchronous, and `CabinetIrNode.prepare` is not.** The async half
// lives here and is awaited by whoever builds a chain; everything after instantiation -- creating an
// instance, handing over the impulse response, processing a block -- is a synchronous WASM call.
//
// Built and vendored by `scripts/build-ir-convolver.sh`. The convolution is double precision all the
// way through and mirrors the TypeScript implementation it replaced operation for operation, so a
// render is unchanged by the port (board-p2 row 78).

/** The subset of the Emscripten module this package calls. */
export type IrConvolverModule = {
	/** @returns a 1-based instance id, or 0 on refusal. */
	_ir_createInstance(): number;
	_ir_destroyInstance(id: number): void;
	/** Copies `length` doubles out of the heap at `samplesPtr`. @returns 1 on success. */
	_ir_setIr(id: number, samplesPtr: number, length: number): number;
	_ir_setMix(id: number, mix: number): void;
	_ir_setLowCut(
		id: number,
		active: number,
		b0: number,
		b1: number,
		b2: number,
		a1: number,
		a2: number,
	): void;
	_ir_setHighCut(
		id: number,
		active: number,
		b0: number,
		b1: number,
		b2: number,
		a1: number,
		a2: number,
	): void;
	/** Clears the delay line, overlap and filter state; the impulse response stays loaded. */
	_ir_reset(id: number): void;
	/** Reads `frames` doubles at `inPtr` and writes the same count at `outPtr`. */
	_ir_process(id: number, inPtr: number, outPtr: number, frames: number): void;
	_malloc(bytes: number): number;
	_free(ptr: number): void;
	/** Re-read after anything that may grow the heap: growth detaches existing views. */
	HEAPF64: Float64Array;
};

type IrConvolverFactory = (options: {
	readonly wasmBinary: ArrayBufferLike;
	readonly locateFile?: (path: string) => string;
}) => Promise<IrConvolverModule>;

/**
 * One module per scope, many instances inside it. Memoized for the same reason the NAM engine is:
 * compiling a module per cabinet would repeat the compile on the audio thread.
 */
let modulePromise: Promise<IrConvolverModule> | null = null;

/**
 * Instantiate the convolver from wasm bytes the caller supplies.
 *
 * The bytes are passed in rather than fetched, and `locateFile` is stubbed to the identity, because
 * an `AudioWorkletGlobalScope` has neither `fetch` nor `URL`. Same contract as `instantiateNamEngine`.
 */
export async function instantiateIrConvolver(
	wasmBinary: ArrayBufferLike,
	factory: IrConvolverFactory,
): Promise<IrConvolverModule> {
	modulePromise ??= factory({ wasmBinary, locateFile: (path) => path });
	return modulePromise;
}

/** Drop the memo. Tests only -- a host has no reason to re-instantiate. */
export function resetIrConvolverForTests(): void {
	modulePromise = null;
}
