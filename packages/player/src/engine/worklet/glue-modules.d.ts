// Type declarations for the two chain engines' Emscripten glues as the
// player bundle imports them.
//
// The glues are build outputs with no shipped types, and the specifiers are
// pinned by `scripts/build-player-worklet.ts`'s esbuild alias to the chain
// package's vendored files. TypeScript instead resolves the specifiers
// through the package ("@vessel-dsp/chain/nam-engine.js" has no declaration
// file; "@vessel-dsp/chain/ir-convolver.js" collides with the package's
// TypeScript wrapper of the same basename), so the shapes the worklet
// actually calls are declared here: a MODULARIZE factory taking the wasm
// bytes and resolving to the engine module.

declare module "@vessel-dsp/chain/ir-convolver.js" {
	import type { IrConvolverModule } from "@vessel-dsp/chain";

	export default function createIrConvolver(options: {
		readonly wasmBinary?: ArrayBufferLike;
		readonly locateFile?: (path: string) => string;
	}): Promise<IrConvolverModule>;
}

declare module "@vessel-dsp/chain/nam-engine.js" {
	import type { NamEngineModule } from "@vessel-dsp/chain";

	export default function createNamEngine(options: {
		readonly wasmBinary?: ArrayBufferLike;
		readonly locateFile?: (path: string) => string;
	}): Promise<NamEngineModule>;
}
