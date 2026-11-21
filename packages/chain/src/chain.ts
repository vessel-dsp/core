import { AmpShaperNode } from "./nodes/amp-shaper-node.js";
import { GainNode } from "./nodes/gain-node.js";
import { CabinetIrNode } from "./nodes/ir-node.js";
import { InputProfileNode } from "./nodes/input-profile-node.js";
import { MasterNode } from "./nodes/master-node.js";
import type { IrConvolverModule } from "./ir-convolver.js";
import { validateOversample } from "./oversample.js";
import type {
	ChainNode,
	ChainPrepareOptions,
	ChainPreset,
	NodeSnapshot,
	SignalChainOptions,
} from "./types.js";

export class SignalChain {
	readonly inputProfile: InputProfileNode;
	readonly master: MasterNode;

	private nodes: ChainNode[] = [];
	private sampleRate = 48000;
	private oversample = 1;

	constructor(options?: SignalChainOptions) {
		this.inputProfile = new InputProfileNode(options?.inputProfile);
		this.master = new MasterNode(options?.master);
		if (options?.sampleRate) {
			this.sampleRate = options.sampleRate;
			this.prepare(options.sampleRate, { oversample: options.oversample });
		} else if (options?.oversample !== undefined) {
			this.oversample = validateOversample(options.oversample);
		}
	}

	addNode(node: ChainNode): this {
		const existingIndex = this.nodes.findIndex((n) => n.id === node.id);
		if (existingIndex >= 0) {
			// The node being replaced is dropped here, so it is disposed here: a NAM node holds
			// a WASM instance, and leaving it alive would leak one per replace.
			this.nodes[existingIndex]?.dispose?.();
			this.nodes[existingIndex] = node;
		} else {
			this.nodes.push(node);
		}
		node.prepare(this.sampleRate, { oversample: this.oversample });
		return this;
	}

	insertNode(node: ChainNode, index: number): this {
		this.removeNode(node.id);
		const targetIndex = Math.max(0, Math.min(this.nodes.length, index));
		this.nodes.splice(targetIndex, 0, node);
		node.prepare(this.sampleRate, { oversample: this.oversample });
		return this;
	}

	moveNode(id: string, targetIndex: number): boolean {
		const currentIndex = this.nodes.findIndex((n) => n.id === id);
		if (currentIndex < 0) return false;

		const [node] = this.nodes.splice(currentIndex, 1);
		if (!node) return false;

		const clampedIndex = Math.max(0, Math.min(this.nodes.length, targetIndex));
		this.nodes.splice(clampedIndex, 0, node);
		return true;
	}

	reorderNodes(orderedIds: readonly string[]): boolean {
		const newNodes: ChainNode[] = [];
		const remaining = new Map(this.nodes.map((n) => [n.id, n]));

		for (const id of orderedIds) {
			const node = remaining.get(id);
			if (node) {
				newNodes.push(node);
				remaining.delete(id);
			}
		}

		// Append any nodes that were not explicitly listed
		for (const node of remaining.values()) {
			newNodes.push(node);
		}

		this.nodes = newNodes;
		return true;
	}

	removeNode(id: string): boolean {
		const index = this.nodes.findIndex((n) => n.id === id);
		if (index >= 0) {
			const [node] = this.nodes.splice(index, 1);
			node?.dispose?.();
			return true;
		}
		return false;
	}

	clearNodes(): this {
		for (const node of this.nodes) {
			node.dispose?.();
		}
		this.nodes = [];
		return this;
	}

	getNode(id: string): ChainNode | undefined {
		if (id === this.inputProfile.id) return this.inputProfile;
		if (id === this.master.id) return this.master;
		return this.nodes.find((n) => n.id === id);
	}

	getNodes(): readonly ChainNode[] {
		return [this.inputProfile, ...this.nodes, this.master];
	}

	getEffectNodes(): readonly ChainNode[] {
		return [...this.nodes];
	}

	get length(): number {
		return this.nodes.length;
	}

	prepare(sampleRate: number, options?: ChainPrepareOptions): void {
		this.sampleRate = sampleRate;
		this.oversample = validateOversample(options?.oversample);
		this.inputProfile.prepare(sampleRate);
		for (const node of this.nodes) {
			node.prepare(sampleRate, { oversample: this.oversample });
		}
		this.master.prepare(sampleRate);
	}

	reset(): void {
		this.inputProfile.reset();
		for (const node of this.nodes) {
			node.reset();
		}
		this.master.reset();
	}

	process(input: Float64Array | Float32Array): Float64Array {
		let current = this.inputProfile.process(input);

		for (const node of this.nodes) {
			current = node.process(current);
		}

		return this.master.process(current);
	}

	getPreset(name = "Default Preset"): ChainPreset {
		const snapshots: NodeSnapshot[] = this.nodes.map((n) => ({
			id: n.id,
			name: n.name,
			kind: n.kind,
			bypassed: n.bypassed,
			mix: n.mix,
			params: n.getParams(),
		}));

		return {
			name,
			version: "1.0",
			inputProfile: this.inputProfile.getConfig(),
			nodes: snapshots,
			master: this.master.getConfig(),
		};
	}

	loadPreset(
		preset: ChainPreset,
		nodeFactory?: (snap: NodeSnapshot) => ChainNode | undefined,
	): void {
		if (preset.inputProfile) {
			this.inputProfile.setPickupType(preset.inputProfile.pickupType);
			this.inputProfile.setImpedance(preset.inputProfile.impedanceOhms);
			this.inputProfile.setInputGainDb(preset.inputProfile.inputGainDb);
			if (preset.inputProfile.guitarCableLengthMeters !== undefined) {
				this.inputProfile.setGuitarCableLength(
					preset.inputProfile.guitarCableLengthMeters,
				);
			}
			if (preset.inputProfile.cableCapacitancePfPerM !== undefined) {
				this.inputProfile.setCableCapacitancePfPerM(
					preset.inputProfile.cableCapacitancePfPerM,
				);
			}
			if (preset.inputProfile.resonantFreqHz !== undefined) {
				this.inputProfile.setParam(
					"resonantFreqHz",
					preset.inputProfile.resonantFreqHz,
				);
			}
			if (preset.inputProfile.resonantQ !== undefined) {
				this.inputProfile.setParam("resonantQ", preset.inputProfile.resonantQ);
			}
		}

		if (preset.master) {
			this.master.setVolumeDb(preset.master.volumeDb);
			this.master.setMuted(preset.master.muted);
			this.master.setLimiter(preset.master.limiter);
		}

		if (preset.nodes) {
			for (const snap of preset.nodes) {
				let node = this.getNode(snap.id);
				if (!node && nodeFactory) {
					node = nodeFactory(snap);
					if (node) {
						this.addNode(node);
					}
				}

				if (node) {
					node.bypassed = snap.bypassed;
					node.mix = snap.mix;
					for (const [key, val] of Object.entries(snap.params)) {
						node.setParam(key, val);
					}
				}
			}
		}
	}

	toJson(name = "Signal Chain"): string {
		return JSON.stringify(this.getPreset(name), null, 2);
	}

	static fromJson(
		jsonStr: string,
		options?: {
			sampleRate?: number;
			nodeFactory?: (snap: NodeSnapshot) => ChainNode | undefined;
			/** The instantiated IR convolver, for a preset that carries a cabinet slot. */
			irEngine?: IrConvolverModule;
		},
	): SignalChain {
		const preset = JSON.parse(jsonStr) as ChainPreset;
		const chain = new SignalChain({ sampleRate: options?.sampleRate ?? 48000 });

		const defaultFactory = (snap: NodeSnapshot): ChainNode | undefined => {
			if (snap.kind === "amp-shaper") {
				return new AmpShaperNode(snap.id, snap.name);
			}
			if (snap.kind === "gain") {
				return new GainNode(snap.id, snap.name);
			}
			if (snap.kind === "cabinet-ir") {
				// A cabinet slot comes back only when the host supplies the convolver: an impulse
				// response and its engine are the host's, not the preset's, and a node with no
				// engine refuses to prepare rather than convolving differently.
				return options?.irEngine
					? new CabinetIrNode(snap.id, snap.name, { engine: options.irEngine })
					: undefined;
			}
			// A `nam` snapshot is deliberately NOT recreated here. A NamNode needs the model's JSON
			// text as well as an instantiated engine, and a preset carries neither -- the model file
			// is the user's, not the preset's. A host that can supply both passes its own
			// `nodeFactory`; the snapshot's params are still applied to any NamNode the host already
			// has under that id.
			return undefined;
		};

		chain.loadPreset(preset, options?.nodeFactory ?? defaultFactory);
		return chain;
	}
}
