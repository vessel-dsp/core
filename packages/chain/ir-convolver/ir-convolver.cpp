// Uniform partitioned convolution, ported to C++ from packages/chain/src/nodes/ir-node.ts at
// chain-v0.1.30. Double precision throughout and the same operation order as the TypeScript it
// replaces, so the port is checked against that TS implementation on the shipped impulse responses
// before it lands (board-p2 row 78).
//
// Why this file exists at all: all DSP in the chain is C++ compiled to WebAssembly so the same
// arithmetic can run on a portable target (an ESP32), and the worklet's per-sample TypeScript loop
// was the campaign's known optimizer lever. TypeScript keeps control, UI and bookkeeping only.
//
// Alignment with the TS reference, operation by operation:
//  - `accumRe[b] = (accumRe[b] + xr * hr) - xi * hi` and `accumIm[b] = (accumIm[b] + xr * hi) + xi * hr`.
//    Written out this way on purpose: the TS source is `(accumRe[b] ?? 0) + xr * hr - xi * hi`, which
//    JS parses as `(acc + xr*hr) - xi*hi`. C's `acc += xr*hr - xi*hi` would round differently.
//  - Twiddles are accumulated by complex multiplication exactly as the TS iterative FFT does, not
//    looked up from a table of independently rounded cosines; a table changes the spectrum.
//  - The forward and inverse transforms are the same radix-2 loops; the inverse divides by n.
//  - The direct 128-tap term and the two biquads run in the same order and the same precision.
//
// The instance state is allocated in `ir_setIr`, never in `ir_process`: `ir_process` is called from
// the audio thread and must not allocate.
//
// **One deliberate departure from the TS arithmetic, and its size.** The tail accumulates only the
// 129 bins that are not redundant: a real input block and a real impulse response have
// conjugate-symmetric spectra, so the product's bins 129..255 are the conjugates of bins 127..1 and
// are mirrored instead of summed. That halves the dominant loop. The mirrored bins are exactly the
// negation of the accumulated imaginary parts, where the TS version carried its own rounding noise
// in both halves independently, so the two agree to within double rounding of the transform: measured
// over every impulse response the player ships, on both takes, the largest absolute difference is
// 3.9e-16 (1.6e-14 with both biquads live) against a 0.29 peak, about 2e8 times below float32's own
// resolution. The same file with the mirroring removed (bins 0..255 summed) is bit-identical to the
// TS implementation on the same material; that is recorded in the row-78 folder under `data/`.
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <vector>

namespace {

constexpr int kPartitionSize = 128;
constexpr int kFftSize = kPartitionSize * 2;

struct Slot {
	std::vector<double> re;
	std::vector<double> im;
	long long block = -1;
	bool valid = false;
};

struct Instance {
	// Knobs and filters, all primed by `ir_set*` from TypeScript, which owns the coefficient
	// formulas (a coefficient is control state, not audio arithmetic).
	double mix = 1.0;
	bool hpActive = false;
	bool lpActive = false;
	double hp[5] = {1, 0, 0, 0, 0};
	double lp[5] = {1, 0, 0, 0, 0};
	double hp_x1 = 0, hp_x2 = 0, hp_y1 = 0, hp_y2 = 0;
	double lp_x1 = 0, lp_x2 = 0, lp_y1 = 0, lp_y2 = 0;

	// Direct (FIR) taps: the first partition of the impulse response, applied per sample.
	std::vector<double> direct;

	// Tail partitions, each a 256-point spectrum of a 128-tap segment of the impulse response.
	int kCount = 0;
	std::vector<double> pRe; // kCount * kFftSize, flat
	std::vector<double> pIm;

	// Frequency-domain delay line: one slot per partition, holding the spectrum of the completed
	// input block whose index is `block`.
	std::vector<Slot> fdl;

	// Per-sample state.
	double history[kPartitionSize] = {0};
	int historyPos = 0;
	double blockBuf[kPartitionSize] = {0};
	long long globalPos = 0;
	double overlap[kPartitionSize] = {0};
	double tailBlock[kPartitionSize] = {0};
	long long tailBlockNum = -1;
	double accumRe[kFftSize] = {0};
	double accumIm[kFftSize] = {0};

	void fftInPlace(double* re, double* im, bool inverse) const {
		const int n = kFftSize;
		for (int i = 1, j = 0; i < n; i++) {
			int bit = n >> 1;
			for (; j & bit; bit >>= 1) j ^= bit;
			j ^= bit;
			if (i < j) {
				double t = re[i];
				re[i] = re[j];
				re[j] = t;
				t = im[i];
				im[i] = im[j];
				im[j] = t;
			}
		}
		for (int len = 2; len <= n; len <<= 1) {
			const double ang = ((inverse ? 2.0 : -2.0) * M_PI) / static_cast<double>(len);
			const double wlenRe = std::cos(ang);
			const double wlenIm = std::sin(ang);
			const int half = len >> 1;
			for (int i = 0; i < n; i += len) {
				double wRe = 1.0;
				double wIm = 0.0;
				for (int k = 0; k < half; k++) {
					const int a = i + k;
					const int b = a + half;
					const double uRe = re[a];
					const double uIm = im[a];
					const double vRe = re[b] * wRe - im[b] * wIm;
					const double vIm = re[b] * wIm + im[b] * wRe;
					re[a] = uRe + vRe;
					im[a] = uIm + vIm;
					re[b] = uRe - vRe;
					im[b] = uIm - vIm;
					const double nextRe = wRe * wlenRe - wIm * wlenIm;
					const double nextIm = wRe * wlenIm + wIm * wlenRe;
					wRe = nextRe;
					wIm = nextIm;
				}
			}
		}
		if (inverse) {
			for (int i = 0; i < n; i++) {
				re[i] = re[i] / static_cast<double>(n);
				im[i] = im[i] / static_cast<double>(n);
			}
		}
	}

	bool setIr(const double* samples, int len) {
		if (len <= 0) return false;
		const int directLen = len < kPartitionSize ? len : kPartitionSize;
		direct.resize(static_cast<size_t>(directLen));
		for (int i = 0; i < directLen; i++) direct[static_cast<size_t>(i)] = samples[i];

		kCount = len > kPartitionSize ? (len - kPartitionSize + kPartitionSize - 1) / kPartitionSize : 0;
		pRe.assign(static_cast<size_t>(kCount) * kFftSize, 0.0);
		pIm.assign(static_cast<size_t>(kCount) * kFftSize, 0.0);
		for (int k = 0; k < kCount; k++) {
			double* re = &pRe[static_cast<size_t>(k) * kFftSize];
			double* im = &pIm[static_cast<size_t>(k) * kFftSize];
			for (int i = 0; i < kPartitionSize; i++) {
				const int src = kPartitionSize + k * kPartitionSize + i;
				re[i] = src < len ? samples[src] : 0.0;
				im[i] = 0.0;
			}
			fftInPlace(re, im, false);
		}
		// The delay line is sized here, not in process(): audio-thread code must not allocate.
		fdl.assign(static_cast<size_t>(kCount), Slot{});
		for (Slot& slot : fdl) {
			slot.re.assign(kFftSize, 0.0);
			slot.im.assign(kFftSize, 0.0);
			slot.block = -1;
			slot.valid = false;
		}
		clearState();
		return true;
	}

	void clearState() {
		std::memset(history, 0, sizeof(history));
		historyPos = 0;
		std::memset(blockBuf, 0, sizeof(blockBuf));
		globalPos = 0;
		std::memset(overlap, 0, sizeof(overlap));
		std::memset(tailBlock, 0, sizeof(tailBlock));
		tailBlockNum = -1;
		hp_x1 = hp_x2 = hp_y1 = hp_y2 = 0;
		lp_x1 = lp_x2 = lp_y1 = lp_y2 = 0;
		for (Slot& slot : fdl) {
			slot.block = -1;
			slot.valid = false;
		}
	}

	void computeTailBlock(long long m) {
		if (kCount == 0) {
			std::memset(tailBlock, 0, sizeof(tailBlock));
			tailBlockNum = m;
			return;
		}
		std::memset(accumRe, 0, sizeof(accumRe));
		std::memset(accumIm, 0, sizeof(accumIm));
		for (int k = 0; k < kCount; k++) {
			const long long idx = m - 1 - k;
			if (idx < 0) continue;
			Slot& entry = fdl[static_cast<size_t>(idx % kCount)];
			if (!entry.valid || entry.block != idx) continue;
			const double* hRe = &pRe[static_cast<size_t>(k) * kFftSize];
			const double* hIm = &pIm[static_cast<size_t>(k) * kFftSize];
			const double* xRe = entry.re.data();
			const double* xIm = entry.im.data();
			// A real input block and a real impulse response have conjugate-symmetric spectra, so
			// bins 129..255 of the product are the conjugates of bins 127..1: accumulate half and
			// mirror. `kPartitionSize` is the Nyquist bin and is real, as is bin 0.
			for (int b = 0; b <= kPartitionSize; b++) {
				const double xr = xRe[b];
				const double xi = xIm[b];
				const double hr = hRe[b];
				const double hi = hIm[b];
				accumRe[b] = (accumRe[b] + xr * hr) - xi * hi;
				accumIm[b] = (accumIm[b] + xr * hi) + xi * hr;
			}
		}
		for (int b = 1; b < kPartitionSize; b++) {
			accumRe[kFftSize - b] = accumRe[b];
			accumIm[kFftSize - b] = -accumIm[b];
		}
		fftInPlace(accumRe, accumIm, true);
		for (int i = 0; i < kPartitionSize; i++) tailBlock[i] = accumRe[i] + overlap[i];
		for (int i = 0; i < kPartitionSize; i++) overlap[i] = accumRe[kPartitionSize + i];
		tailBlockNum = m;
	}

	void storeCompletedBlock(long long m) {
		if (kCount == 0) return;
		double re[kFftSize];
		double im[kFftSize];
		for (int i = 0; i < kPartitionSize; i++) {
			re[i] = blockBuf[i];
			im[i] = 0.0;
		}
		for (int i = kPartitionSize; i < kFftSize; i++) {
			re[i] = 0.0;
			im[i] = 0.0;
		}
		fftInPlace(re, im, false);
		Slot& slot = fdl[static_cast<size_t>(m % kCount)];
		std::memcpy(slot.re.data(), re, sizeof(re));
		std::memcpy(slot.im.data(), im, sizeof(im));
		slot.block = m;
		slot.valid = true;
	}

	void process(const double* in, double* out, int frames) {
		const int directLen = static_cast<int>(direct.size());
		const bool useMix = mix < 1.0;
		const double dryMix = 1.0 - mix;
		for (int i = 0; i < frames; i++) {
			const double x = in[i];
			const long long m = globalPos / kPartitionSize;
			const int o = static_cast<int>(globalPos - m * kPartitionSize);
			if (m != tailBlockNum) computeTailBlock(m);
			history[historyPos] = x;
			double wet = tailBlock[o];
			for (int j = 0; j < directLen; j++) {
				wet += direct[static_cast<size_t>(j)] *
				       history[(historyPos - j + kPartitionSize * 2) % kPartitionSize];
			}
			historyPos = (historyPos + 1) % kPartitionSize;

			double shaped = wet;
			if (hpActive) {
				const double y = hp[0] * shaped + hp[1] * hp_x1 + hp[2] * hp_x2 - hp[3] * hp_y1 -
				                 hp[4] * hp_y2;
				hp_x2 = hp_x1;
				hp_x1 = shaped;
				hp_y2 = hp_y1;
				hp_y1 = y;
				shaped = y;
			}
			if (lpActive) {
				const double y = lp[0] * shaped + lp[1] * lp_x1 + lp[2] * lp_x2 - lp[3] * lp_y1 -
				                 lp[4] * lp_y2;
				lp_x2 = lp_x1;
				lp_x1 = shaped;
				lp_y2 = lp_y1;
				lp_y1 = y;
				shaped = y;
			}

			double y = useMix ? mix * shaped + dryMix * x : shaped;
			if (mix <= 0.0) y = x;
			out[i] = y;

			blockBuf[o] = x;
			globalPos += 1;
			if (o == kPartitionSize - 1) storeCompletedBlock(m);
		}
	}
};

// Ids are 1-based so 0 can mean "none" at the JS boundary, the same convention the NAM engine uses.
std::vector<std::unique_ptr<Instance>>& registry() {
	static std::vector<std::unique_ptr<Instance>> instances;
	return instances;
}

Instance* find(int id) {
	auto& all = registry();
	if (id <= 0 || static_cast<size_t>(id) > all.size()) return nullptr;
	return all[static_cast<size_t>(id - 1)].get();
}

} // namespace

extern "C" {

int ir_createInstance() {
	auto& all = registry();
	for (size_t i = 0; i < all.size(); i++) {
		if (!all[i]) {
			all[i] = std::make_unique<Instance>();
			return static_cast<int>(i + 1);
		}
	}
	all.push_back(std::make_unique<Instance>());
	return static_cast<int>(all.size());
}

void ir_destroyInstance(int id) {
	auto& all = registry();
	if (id <= 0 || static_cast<size_t>(id) > all.size()) return;
	all[static_cast<size_t>(id - 1)].reset();
}

// Copies the impulse response out of the caller's heap buffer; the caller may free it afterwards.
int ir_setIr(int id, const double* samples, int len) {
	Instance* instance = find(id);
	if (!instance) return 0;
	return instance->setIr(samples, len) ? 1 : 0;
}

void ir_setMix(int id, double mix) {
	if (Instance* instance = find(id)) instance->mix = mix;
}

void ir_setLowCut(int id, int active, double b0, double b1, double b2, double a1, double a2) {
	Instance* instance = find(id);
	if (!instance) return;
	instance->hpActive = active != 0;
	instance->hp[0] = b0;
	instance->hp[1] = b1;
	instance->hp[2] = b2;
	instance->hp[3] = a1;
	instance->hp[4] = a2;
}

void ir_setHighCut(int id, int active, double b0, double b1, double b2, double a1, double a2) {
	Instance* instance = find(id);
	if (!instance) return;
	instance->lpActive = active != 0;
	instance->lp[0] = b0;
	instance->lp[1] = b1;
	instance->lp[2] = b2;
	instance->lp[3] = a1;
	instance->lp[4] = a2;
}

void ir_reset(int id) {
	if (Instance* instance = find(id)) instance->clearState();
}

void ir_process(int id, const double* in, double* out, int frames) {
	Instance* instance = find(id);
	if (!instance) {
		for (int i = 0; i < frames; i++) out[i] = in[i];
		return;
	}
	instance->process(in, out, frames);
}

} // extern "C"
