#pragma once

#include "v2/GeneratedKernels.h"
#include "v2/Program.h"
#include "v2/Resample.h"
#include <limits>
#include <array>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>
#include <unordered_map>
#include <memory>
#include <optional>

namespace vessel_dsp::v2 {

struct EngineOptions {
    double sampleRate = 48000.0;
    int32_t maxNewtonIterations = 64;
    double inputSourceOhms = 0.0;
    /**
     * Solver sub-samples per host sample; 1 is the plain path and costs
     * nothing. `sampleRate` above is the rate the caller passes in (the host
     * rate); the engine solves at host * oversample. Powers of two >= 2 run
     * the band-limited half-band cascades (`HalfBandStage2x`, the exact port
     * of the TypeScript reference's resampler); any other factor keeps the
     * legacy hold-and-last path. A property of the host, never of the
     * circuit: nothing in the engine reads the program to choose or alter
     * the factor. Values below 1 clamp to 1, mirroring `ReferenceRuntime`.
     */
    int32_t oversample = 1;
    /**
     * The Lobatto IIIA integrator runs at factor 1 (resolved by `prepare()`, see `lobattoAuto`): 3 stages solved as two
     * block-triangular solves per Newton iteration, both stage outputs through the 2x output half-band, the op-amp pole
     * stepped twice per sample, composed blocks run once per stage at twice the host rate (`composedRate()`), each
     * reading the stage's own tap and feeding the stage's own macro-audio-source. The C++ port of the integrator in
     * `reference-runtime.ts`. Refuses inductors, spring tanks and pre-eliminated blocks. A sample whose solve does not
     * converge is kept when its last Newton update is under 0.05 V, otherwise solved again as two half-step trapezoid
     * steps through the engine's rescue ladder, not held.
     */
    bool lobatto = false;
    /**
     * `prepare()` resolves the integrator itself (the default). A program Lobatto can take (`Engine::lobattoCapable`:
     * factor 1, no pre-eliminated block, no inductor, no spring tank) runs Lobatto; any other program, and any factor
     * above 1, runs the trapezoid, with no refusal. false = take `lobatto` as given (true refuses a program Lobatto
     * cannot take; false is the plain trapezoid, the cheap rung of the player's quality-versus-time ladder).
     */
    bool lobattoAuto = true;
};

struct TriodeHistory {
    double vgk = 0.0;
    double vpk = 0.0;
    double vsk = 0.0;
};

struct OpAmpHistory {
    double differential = 0.0;
    double step = 0.0;
    double cap = 0.0;
};

struct FetHistory {
    double vgs = 0.0;
    double vds = 0.0;
    // The body diode's own previous across, under the fet's single history key.
    double vsd = 0.0;
};

// Spring-reverb and composed-block state, at namespace scope so BlockScratch can own
// per-stamp/per-block slots of it (previously every audio-path read went through a
// string-keyed engine map). These are plain state; the maps below stay for prepare/DC.
struct SpringLine {
    std::vector<double> buffer;
    int32_t writeIndex = 0;
    double feedback = 0.0;
    std::vector<double> allpassX;
    std::vector<double> allpassY;
};
struct SpringTankState {
    std::vector<SpringLine> lines;
    double transduction = 1.0;
    double driveX1 = 0.0;
    double driveY1 = 0.0;
};
struct ReverbState {
    std::vector<std::vector<double>> combBuffers;
    std::vector<int32_t> combIndices;
    std::vector<double> combGains;
    std::vector<std::vector<double>> allpassBuffers;
    std::vector<int32_t> allpassIndices;
};
/** One composed block's delay lines, DC seed, and Schroeder sections
 * (board-p3 row 4). Same rings, estimator, and tables as the macro
 * kernels, factored per op rather than per model. */
struct ComposedLine {
    std::vector<double> buffer;
    int32_t writeIndex = 0;
    int32_t capacity = 0;
    /** The declared-maximum capacity a tap length clamps to; `capacity` is twice this on a
     *  line a reverse tap reads. */
    int32_t lengthCapacity = 0;
    /** A reverse tap's segment phase, in samples. */
    int32_t reversePhase = 0;
    /** A hold sampler: 0 idle, 1 recording, 2 looping; its length, index and last gate. */
    int32_t holdState = 0;
    int32_t holdLength = 0;
    int32_t holdIndex = 0;
    bool holdGateWas = false;
    /** The cited floor a `parameter` read sweeps up from, in samples. */
    double floorSamples = 0.0;
    /** The line's own control (see ComposedPosition::LineSweep), if any. */
    bool hasSweep = false;
    bool sweepTapped = false;
    double sweepRatio = 1.0;
    std::string sweepControl;
    // Prepare-resolved index of sweepControl in controlValues_ (-1 = none/missing).
    // Replaces the per-sample linear scan over program_.controls in tapLength.
    int32_t sweepControlIndex = -1;
    double targetLengthSamples = 0.0;
    double currentLengthSamples = 0.0;
    /**
     * Clocked-line state (`DelayLengthSpec`'s `clocked-line`). Present exactly when an
     * op reads this line by integrated clock phase. Mirrors the TypeScript runtime's
     * per-line state, field for field.
     */
    struct Clocked {
        bool initialized = false;
        /** Integrated clock phase at the next write, dimensionless. */
        double phase = 0.0;
        /** Absolute write count; the ring index is this modulo capacity. */
        int64_t writeAbs = 0;
        /** Integer absolute index of the last read boundary. Never decreases. */
        int64_t readIndex = 0;
        std::vector<double> phaseRing;
        /** The static period measured at the tap, consumed by `delay-push`. */
        double pendingSeconds = 0.0;
    };
    std::optional<Clocked> clocked;
};
struct ComposedDc {
    double dcEstimate = 0.0;
    double dcOperatingPoint = 0.0;
    double modDcEstimate = 0.0;
    bool modSeeded = false;
};
struct ComposedComb {
    std::vector<double> buffer;
    int32_t index = 0;
    double gain = 0.0;
    // The tank's input coupling: a one-pole high-pass at REVERB_DC_BLOCK_HZ
    // before the echo memory, so a steady DC level cannot be stored and
    // multiplied by this comb's 1 / (1 - gain) DC gain. Same shaping as the
    // spring tank's drive coupling. `primed` starts the coupling charged to
    // the first input sample, so a resting level is not a step.
    double dcX1 = 0.0;
    double dcY1 = 0.0;
    double dcPole = 0.0;
    bool primed = false;
    // This comb's own delay, and the knob position its gain was last set for (a comb whose
    // decay a Depth knob sweeps re-derives its gain only when the position moves).
    double seconds = 0.0;
    double depthPosition = std::numeric_limits<double>::quiet_NaN();
};
struct ComposedAllpass {
    std::vector<double> buffer;
    int32_t index = 0;
};
struct ComposedFilter {
    std::vector<ComposedComb> combs;
    std::vector<ComposedAllpass> allpasses;
};
/** Pitch resampling state per block then op position (row 5). */
struct ComposedPitch {
    std::vector<double> buffer;
    int64_t writeAbs = 0;
    double readAbs = 0.0;
    double ratio = 1.0;
};
/** Pitch estimator state per block then op position (row 6). */
struct ComposedTracker {
    std::vector<double> buffer;
    int64_t writeAbs = 0;
    int32_t sinceUpdate = 0;
    double estimate = 0.0;
};

struct BlockScratch {
    int32_t size = 0;
    int32_t nodeCount = 0;
    int32_t auxCount = 0;
    int32_t stateCount = 0;
    bool linear = false;
    bool controlFree = false;
    bool eliminate = false;

    // Ping-pong solution vectors
    std::vector<double> solutionA;
    std::vector<double> solutionB;

    // Full dense matrix & RHS (flat size * size)
    std::vector<double> matrix;
    std::vector<double> rhs;

    // Base matrix for linear background / constant stamps
    std::vector<double> baseMatrix;
    std::vector<double> baseRhs;
    std::vector<double> controlMatrix;
    std::vector<double> controlRhs;
    std::vector<double> sampleMatrix;
    std::vector<double> sampleRhs;
    std::vector<int32_t> nonConstantStampIndices;
    std::vector<int32_t> nonConstantLinearStampIndices;
    std::vector<int32_t> controlStampIndices;
    std::vector<int32_t> sampleLinearStampIndices;
    std::vector<int32_t> dynamicStampIndices;
    std::vector<int32_t> nonlinearStampIndices;
    std::vector<int32_t> touchedMatrixOffsets;
    std::vector<int32_t> touchedRhsRows;
    std::vector<int32_t> touchedNonlinearMatrixOffsets;
    std::vector<int32_t> touchedNonlinearRhsRows;
    // Cells the PER-SAMPLE linear stamps write, so `sampleMatrix` can be refreshed selectively
    // from `controlMatrix` instead of copied whole. See Engine.cpp's per-sample assembly.
    std::vector<int32_t> touchedSampleMatrixOffsets;
    std::vector<int32_t> touchedSampleRhsRows;
    // Union of the nonlinear and per-sample-linear touched cells: every cell
    // of `sampleMatrix` that can differ from `matrix` at the start of a solve
    // (board-p2 row 16). Sorted, like the sets it unions. Iteration 0 of a
    // standard audio pass restores exactly these instead of the whole matrix.
    std::vector<int32_t> touchedUnionMatrixOffsets;
    std::vector<int32_t> touchedUnionRhsRows;
    // True until the first full matrix copy after prepare()/reset()/control
    // rebuild: the union copy is only valid once every outside-union cell
    // already holds its sampleMatrix value (see `iterate`).
    bool matrixNeedsFullCopy = true;
    std::vector<int32_t> statefulStampIndices;
    uint64_t cachedControlGen = 0;
    double cachedSampleDt = -1.0;
    bool canUseSelectiveMatrixCopy = false;
    bool timeStepCutEligible = false;
    bool fastSampleEligible = false;
    bool fastReactiveOnly = false;

    // Compact hot structs so the per-sample and per-iteration paths do not
    // walk the 1,528-byte Stamp array across ~200 KB of RAM.
    struct FastSampleCap {
        int32_t a, b, stateIndex;
        double farads, g;
    };
    struct FastSampleInd {
        int32_t a, b, stateIndex;
        double henries, g;
    };
    struct FastOpAmpAdv {
        int32_t sIdx, plus, minus;
        double openLoopGain, alpha, halfSwing, offset;
    };
    struct FastOpAmpDamp {
        int32_t sIdx, plus, minus, output;
        double openLoopGain, halfSwing, alpha, linearWidth, offset;
    };
    struct FastBjtCapCheck {
        int32_t base, collector, emitter;
        double sign, cap;
    };
    struct HotDiode {
        int32_t sIdx, anode, cathode;
        int32_t slotAA, slotBB, slotAB, slotBA;
        double scale, is, rs, bdVolts, critical, logXplusX, logZx;
    };
    struct HotIdealOpAmp {
        int32_t sIdx, plus, minus, output, row;
        int32_t slotOutRow, slotRowOut, slotRowPlus, slotRowMinus;
        bool hasRails;
        double vcc, vee, centre, halfSwing, openLoopGain, alpha, linearWidth, offset;
        double biasPlus, biasMinus;
    };
    struct HotBjt {
        int32_t sIdx, base, collector, emitter, sign;
        int32_t slotBB, slotBC, slotBE, slotCB, slotCC, slotCE, slotEB, slotEC, slotEE;
        double vt, is, bf, br, leak, critical;
    };
    struct HotFet {
        int32_t sIdx, gate, drain, source, sign;
        int32_t slotDG, slotDD, slotDS, slotSG, slotSD, slotSS, slotGG, slotGD, slotGS;
        double threshold, beta, lambda, subVolts;
        double gateIs, gateOnset, gateScale;
        double bodyIs, bodyScale, bodyCritical;
    };
    struct HotDff {
        int32_t sIdx, clockNode, dNode, setNode, resetNode;
        int32_t qNode, qBarNode, vddNode, vssNode;
        int32_t rowQ, rowQbar, stateIdx;
        int32_t slotRQ_Q, slotQ_RQ, slotRQ_Vss, slotVss_RQ, slotRQ_RQ;
        int32_t slotRQb_Qb, slotQb_RQb, slotRQb_Vss, slotVss_RQb, slotRQb_RQb;
    };
    struct HotNlEntry {
        uint8_t kind; // 0=diode, 1=opamp, 2=bjt, 3=fet, 4=dff, 255=generic stampIdx
        int32_t idx;
    };
    std::vector<FastSampleCap> fastSampleCaps;
    std::vector<FastSampleInd> fastSampleInds;
    std::vector<int32_t> fastSampleInputRows;
    std::vector<FastOpAmpAdv> fastOpAmpAdv;
    std::vector<FastOpAmpDamp> fastOpAmpDamp;
    std::vector<FastBjtCapCheck> fastBjtCapChecks;
    std::vector<HotDiode> hotDiodes;
    std::vector<HotIdealOpAmp> hotOpAmps;
    std::vector<HotBjt> hotBjts;
    std::vector<HotFet> hotFets;
    std::vector<HotDff> hotDffs;
    std::vector<HotNlEntry> hotNlPlan;
    std::vector<int32_t> touchedNonlinearRow0Cols;
    bool directSlotEligible = false;
    bool sampleSparseValuesValid = false;
    std::vector<double> sampleSparseValues;

    /**
     * Newton start predictor: the mirror of `reference-runtime.ts`'s `newtonStartHistory`
     * (see `Engine::recordNewtonSolution` for the rule). A ring of the last three converged
     * standard-pass solutions (`predictorX1` newest), the unbroken-chain length, the
     * extrapolation order the next solve seeds from (0 = the previous solution, 1 = linear,
     * 2 = quadratic) and the reused candidate scratch. Cleared by `prepare()` and `reset()`.
     * Only advanced when the engine was prepared with `oversample > 1` (see `iterate`).
     */
    std::vector<double> predictorX1;
    std::vector<double> predictorX2;
    std::vector<double> predictorX3;
    std::vector<double> predictorCandidate;
    int32_t predictorChain = 0;
    int32_t predictorOrder = 0;

    // Per-stamp nonlinear history (indexed by stamp index within block)
    std::vector<double> diodeHistory;
    std::vector<std::pair<double, double>> bjtHistory;
    std::vector<TriodeHistory> triodeHistory;
    std::vector<OpAmpHistory> opampHistory;
    std::vector<double> opampRawState;
    std::vector<FetHistory> fetHistory;
    // Board-p2 row 20 (stamp-hoists), candidate A: prepare-hoisted per-call
    // constants for the nonlinear device laws, indexed by stamp index within
    // block. Every value depends only on load-time stamp constants (and, for
    // the op-amp pair, the prepare-time rate), so it is filled once in
    // prepare() and read on every Newton iteration. Each fill evaluates the
    // identical per-call expression, so the hoisted bits are identical.
    std::vector<double> nlCritical; // limitJunction critical per stamp (diode/BJT/FET-body)
    std::vector<double> diodeLogXplusX; // log(x)+x, x=(Is*rs)/scale (diode series-R path)
    std::vector<double> diodeLogZx; // log(zx), zx=(ITEST*rs)/scale (diode zener path)
    std::vector<double> opampAlpha; // opAmpPoleAlpha at the prepare rate (railed ideal-opamp)
    std::vector<double> opampLinearWidth; // halfSwing/(alpha*gain) (railed ideal-opamp)
    std::vector<int32_t> opampStampIndices; // railed ideal-opamp stamps, ascending (damping scan)
    std::vector<int32_t> nlSign; // BJT/FET device sign (+1/-1 from polarity/channel), 0 otherwise
    // Once-per-sample guards (indexed by stamp index within block): the divider, d-flip-flop,
    // compandor envelope and clock-driver theta each advance once per sample no matter how many
    // Newton iterations the sample takes. Previously a string-keyed map (`block.id + suffix`)
    // looked up on every call; the slot is written at prepare and hit by index here.
    std::vector<double> foldRetryStart;
    std::vector<double> foldRetrySaved;
    std::vector<double> diodeHistorySaved;
    std::vector<std::pair<double, double>> bjtHistorySaved;
    std::vector<TriodeHistory> triodeHistorySaved;
    std::vector<OpAmpHistory> opampHistorySaved;
    std::vector<FetHistory> fetHistorySaved;
    std::vector<int64_t> shiftGuard;
    // The dbx-vca's four smoothed states each carry their own once-per-sample guard.
    std::vector<std::array<int64_t, 4>> dbxGuard;
    // Spring-reverb tank state, per spring stamp: previously two string-keyed maps
    // (`block.id + ":" + sourceIndex`) hit on every stamp call and every sample advance.
    std::vector<SpringTankState> springState;
    std::vector<double> springOut;
    std::vector<char> springLive;
    // Reusable publish buffer for composed blocks (one per block, sized to the widest
    // position): replaces the per-sample `std::vector<double> temps` allocation.
    std::vector<double> composedTemps;
    // Reused pitch-estimator window (was a per-sample vector allocation on tracker updates).
    std::vector<double> pitchWindow;
    // The position this composed block ran last sample (mode-change edge detection).
    // Previously the string-keyed `lastComposedPosition_` map.
    int32_t lastComposedPos = INT32_MIN;
    // Pre-resolved composed-block references (end of prepare, so no per-sample lookup):
    std::vector<std::unordered_map<std::string, ComposedLine>*> composedLineMaps;
    std::vector<std::vector<ComposedLine*>> composedOpLines;
    std::vector<std::vector<int32_t>> composedOpGateIdx;
    std::vector<std::vector<int32_t>> composedOpDecayIdx;
    std::vector<std::vector<std::vector<int32_t>>> composedMixTermIdx;
    std::vector<ComposedFilter*> composedFilterPtrs;
    std::vector<std::unordered_map<int32_t, ComposedPitch>*> composedPitchPtrs;
    std::vector<std::unordered_map<int32_t, ComposedTracker>*> composedTrackerPtrs;
    ComposedDc* composedDcPtr = nullptr;
    int32_t routerBlockIdx = -1;
    int32_t routerControlIdx = -1;
    int32_t audioInBlockIdx = -1;
    int32_t modBlockIdx = -1;
    int32_t paramBlockIdx = -1;
    int32_t clockLawBlockIdx = -1;

    // Sparse schedule buffers
    std::vector<double> sparseValues;
    std::vector<double> sparseScratchRhs;
    std::vector<double> sparseFactors;
    /**
     * The generated straight-line kernel for this block's schedule, when the
     * build's table carries a fingerprint match. Null means the interpreter
     * (`runSparseSchedule`) runs; a kernel that returns false falls through to
     * the same dense fallback the interpreter's false return triggers.
     */
    V2GeneratedKernelFn generatedKernel = nullptr;
    /**
     * When the shipped order fails numeric validation at the operating point,
     * `settlePivotOrders()` may adopt a value-aware replacement order computed
     * from the assembled matrix (`computeNumericRepivot`). Present means it is
     * the active schedule for this block; the generated-kernel lookup only ever
     * matches the original, so a re-pivoted block runs the interpreter. Cleared
     * by `prepare()` and `reset()`, which re-decide against the fresh point.
     */
    std::optional<SparseSchedule> repivotedSchedule;
    int32_t consecutiveFallbacks = 0;
    /**
     * Whether the mid-run re-pivot has already spent its one attempt on this
     * order. Set when the consecutive-trip limit is reached: the first
     * limit-hit re-pivots once from the current matrix instead of abandoning,
     * and only a second limit-hit on the same order abandons. Fresh orders
     * (admitted or adopted at settle) start false. Mirrors
     * `ReferenceRuntime`'s schedule entry of the same name.
     */
    bool repivotAttempted = false;
    bool sparseAbandoned = false;
    /**
     * Set by `settlePivotOrders()` when the shipped order disagrees with the
     * dense solve on the operating-point matrix (row-6 defect). Like an
     * abandonment the block then solves densely, but the cause is measured
     * once per operating point rather than accumulated mid-run, so it is counted
     * separately. Re-decided by every `settlePivotOrders()` run -- `prepare()`
     * and `reset()` both end in one -- never silently re-armed: `reset()`
     * clears it as undecided first, and the fresh operating point judges it.
     */
    bool sparseDropped = false;
    /**
     * Whether `prepare()` admitted this block's schedule and sized the buffers above for it.
     *
     * Distinct from `!sparseAbandoned`, which also goes true for a block the predicted-saving
     * floor rejected -- and those blocks have EMPTY buffers, so re-arming one would hand
     * `runSparseSchedule` a zero-length `values` array to index. That is the trap `reset()`
     * would otherwise fall into; it re-arms on this flag, never on the other.
     */
    bool scheduleAdmitted = false;

    // Elimination scratch (DK method)
    int32_t portCount = 0;
    int32_t lCount = 0;
    std::vector<int32_t> portRows;
    std::vector<int32_t> lRows;
    std::vector<int32_t> portIndexOf;
    std::vector<int32_t> lIndexOf;
    std::vector<int32_t> linearStampIndices;

    std::vector<double> linearMatrix;
    std::vector<double> linearRhs;
    /**
     * Board-p2 row 77: the standard audio pass's linear matrix depends only on the stamps'
     * constants, `dt` and the control positions -- never on the input, the capacitor state or
     * the sample index -- so once built for a `controlGeneration` it is kept and only the RHS
     * is rebuilt per sample. The linear stamps still need a matrix pointer to write into, and
     * their matrix writes are already in `linearMatrix`; this is that discard target. It holds
     * no live state: the cells the linear stamps write are cleared before each use, only so the
     * buffer does not accumulate across samples.
     */
    std::vector<double> linearStampMatrixScratch;
    /** Cells the non-constant linear stamps write, from `collectTouchedCells`. */
    std::vector<int32_t> touchedLinearMatrixOffsets;
    /**
     * Zero placeholder passed to linear stamps as the Newton iterate. Every linear stamp kind
     * ignores it on the standard audio pass (the reference console's `EMPTY_SOLUTION` notes the
     * same), and the one that reads it (macro-audio-source, DC only) reads a zero vector either
     * way. Sized once in `prepare` so the audio thread stops allocating it per sample.
     */
    std::vector<double> linearStampEmptySolution;
    std::vector<double> llMatrix; // lCount * lCount
    std::vector<int32_t> permutation; // lCount
    std::vector<double> zMatrix; // portCount * lCount (flat)
    std::vector<double> zRhsScratch;
    std::vector<double> z0; // lCount
    std::vector<double> z0Rhs; // lCount
    std::vector<double> kReduced; // portCount * portCount (flat)
    std::vector<double> uReduced; // portCount
    std::vector<double> yCurrent; // portCount
    std::vector<double> yNext; // portCount
    std::vector<double> fullCurrent; // size
    std::vector<double> fullNext; // size
    std::vector<double> rawNl; // size * size
    std::vector<double> rawNlRhs; // size
    std::vector<double> reducedJacobian; // portCount * portCount
    std::vector<double> reducedRhs; // portCount
    int64_t cachedControlGeneration = -1;

    // Row permutation vector for dense solve
    std::vector<int32_t> denseRowOrder;
};


// One stage (mid-sample or end-of-sample) of a Lobatto block.
struct LobattoStage {
    std::vector<double> sampleMatrix, sampleRhs, matrix, rhs, x, next;
    std::vector<double> sampleSparseValues;
    bool needFull = true;
};

struct LobattoCap {
    int32_t a;
    int32_t b;
    int32_t state;
    double g; // C / T
};

struct LobattoBlock {
    LobattoStage mid, end;
    std::vector<LobattoCap> caps;
    std::vector<int32_t> plainSampleStamps; // per-sample linear stamps other than capacitors
    // Composed blocks that run before this block in the sample and feed it through a macro-audio-source: its mid stage
    // reads their mid-pass output. Any other publisher (one that runs after this block, i.e. a loop through this block)
    // is read at its latest value, the previous sample's end pass, a half sample old at the mid stage.
    std::vector<size_t> midFreshPublishers;
    // The mid stage's own limiter histories; the end stage uses the block scratch's.
    std::vector<double> diodeHistory;
    std::vector<std::pair<double, double>> bjtHistory;
    std::vector<TriodeHistory> triodeHistory;
    std::vector<OpAmpHistory> opampHistory;
    std::vector<FetHistory> fetHistory;
    // Per railed op-amp, indexed like `BlockScratch::opampStampIndices`.
    std::vector<double> rawStart, midRaw, midPoint, endShape;
    uint64_t controlGen = 0;
    bool fastMatrixEligible = false;
    bool matrixBuilt = false;
    std::vector<int32_t> fastInputRows;
};

class Engine {
public:
    Engine();
    ~Engine();

    bool loadProgram(Program program, std::string* error = nullptr);
    bool loadProgramJson(std::string_view json, std::string* error = nullptr);

    void prepare(const EngineOptions& options = EngineOptions{});
    /** Whether the prepared engine is running the Lobatto integrator (false before `prepare()`). */
    bool lobattoActive() const { return prepared_ && options_.lobatto; }
    void reset();

    void setControl(std::string_view controlId, double position);
    double getControl(std::string_view controlId) const;
    /**
     * A program control's declared taper table by id, or null where the control names
     * no program control or declares no table. Cold paths only (prepare, setControl,
     * composed-op setup); the sample loop reads the prepare-resolved table instead.
     */
    const std::vector<TaperTablePoint>* taperTableForControl(const std::string& controlId) const;

    /**
     * Retarget one `dc-source` stamp's `volts` and `sourceOhms` between block
     * renders, never concurrently with one -- the same contract as `setControl`.
     *
     * Operates on this engine's OWN loaded program copy. Validates everything
     * before changing anything and rebuilds the affected block's cached base
     * matrix exactly the way `prepare()` does, then bumps `controlGeneration_`
     * so every cache derived from the base matrix rebuilds. Reapplying the
     * values a stamp already carries changes nothing. Reactive state carries
     * over and the operating point is not re-solved, mirroring the TypeScript
     * `ReferenceRuntime.setSupply` contract.
     *
     * The sparse schedule and any generated kernel are untouched: their pattern
     * is value-independent and per-solve values are gathered from the live
     * matrix, so the kernel keeps solving the new values with no regeneration.
     *
     * Returns 0 on success, otherwise a stable error code:
     * 1 unknown block index, 2 block is not an MNA block,
     * 3 no dc-source with that sourceIndex, 4 non-finite volts,
     * 5 negative or non-finite sourceOhms.
     */
    int32_t setSupply(int32_t blockIndex, int32_t sourceIndex, double volts, double sourceOhms);

    double processSample(double inputSample);
    void processBlock(const float* input, float* output, size_t numFrames);
    /**
     * Render a MULTI-CHANNEL program: `inputs[c]` is input channel `c`'s time series
     * (each `numFrames` long) and `output` receives the single output channel. Each
     * channel's current sample is staged into `inputValues_` before the host sample is
     * solved, so an `input-source` stamp carrying a `channel` reads its own channel while
     * a stamp without one (every single-input program) reads the scalar `inputs[0]` --
     * a one-channel program rendered here is bit-identical to `processBlock`.
     *
     * Throws unless the engine is on the held path (`oversample: 1` with a trapezoid
     * integrator, or an "auto" that resolved to trapezoid): per-channel resampling and
     * Lobatto are NOT implemented, and silently rendering one channel instead of all of
     * them is worse than refusing. `inputChannelCount()` reports how many input channels
     * the loaded program declares.
     */
    void processBlockMulti(const std::vector<std::vector<float>>& inputs, size_t numChannels, size_t numFrames, const std::vector<float*>& outputs);
    size_t inputChannelCount() const { return inputChannelCount_; }
    /** How many output buffers `processBlockMulti` fills: the program's declared output jacks, 1 when it declares fewer than two. */
    size_t outputChannelCount() const { return outputChannelCount_; }

    // Telemetry & state inspection
    const Program& program() const { return program_; }
    uint64_t elapsedSamples() const { return elapsedSamples_; }
    bool isPrepared() const { return prepared_; }
    /**
     * The rate the caller passed to `prepare`, as opposed to the solver's
     * sub-sample rate (`options_.sampleRate`, already multiplied by the
     * oversample factor). Mirrors `ReferenceRuntime.hostSampleRate()`;
     * -1.0 before `prepare()`, mirroring its null.
     */
    double hostSampleRate() const { return prepared_ ? hostSampleRate_ : -1.0; }
    /**
     * The resampler's total group delay in **host** samples, or -1.0 before
     * `prepare()`, mirroring `ReferenceRuntime.oversampleLatency()`'s null.
     * Zero when the resampler is bypassed (factor 1, or a factor that is not
     * a power of two and keeps the legacy path): the held path adds no
     * latency by construction. At 2x/4x/8x this is 19.5/26.25/28.625 host
     * samples for the stage-specific half-band cascade.
     */
    // The rate composed blocks (delay lines, filters, clocks) run at. Equal to the solver rate, except under
    // the Lobatto integrator, where each host sample is solved as two stages and the composed blocks run once per stage.
    double composedRate() const { return options_.lobatto && oversample_ == 1 ? 2.0 * options_.sampleRate : options_.sampleRate; }
    double oversampleLatency() const { return prepared_ ? resampleLatencyHost_ : -1.0; }
    const std::vector<double>& operatingPoint(size_t blockIdx) const { return blockOperatingPoints_[blockIdx]; }
    const std::vector<double>& blockState(size_t blockIdx) const { return blockStates_[blockIdx]; }
    int32_t lastIterationCount() const { return lastIterationCount_; }
    /** Newton iterations the last sample's rescue spent (0 when it needed none). */
    int32_t lastRescueIterations() const { return lastRescueIterations_; }
    bool lastConverged() const { return lastConverged_; }
    int32_t maxIterationsObserved() const { return maxIterationsObserved_; }

    /**
     * Whether the static sparse schedules are actually running, and how often one collapsed.
     *
     * **This exists because its absence hid a 12x cost defect for as long as the schedule has
     * shipped.** `report-solver-plan.ts` reports which blocks the compiler *planned* to solve
     * sparsely; nothing reported which ones do. A block that gives its schedule up keeps
     * producing correct audio at dense cost, silently, for the life of the engine -- and six
     * corpus packets were in exactly that state on 2026-09-18. A fallback is also not free when
     * it is rare: the solve pays for the schedule and then for the dense solve on the same
     * matrix, so a nonzero rate is a cost signal even when no block is abandoned.
     *
     * Counted over every solve since `prepare()` or `reset()`, not per block. Cheap enough to
     * be unconditional (two integer increments against an O(n^2) solve), which matters: a
     * counter compiled out of the shipping build tells you nothing about the shipping build.
     */
    int64_t scheduleSolves() const { return scheduleSolves_; }
    int64_t scheduleFallbacks() const { return scheduleFallbacks_; }
    // MNA block solves, and those that ended not converged (output held).
    int64_t mnaSolves() const { return mnaSolves_; }
    int64_t heldSolves() const { return heldSolves_; }
    int64_t lobattoFallbacks() const { return lobattoFallbacks_; }
    int64_t lobattoAccepted() const { return lobattoAccepted_; }
    double lobattoLastDelta() const { return lobattoLastDelta_; }     // diagnostic: last Lobatto sample's worst Newton delta
    int32_t lobattoLastLimited() const { return lobattoLastLimited_ ? 1 : 0; } // diagnostic: its last iterate was limiter-damped
    /** Solves that took the generated straight-line kernel instead of the interpreter. */
    int64_t kernelSolves() const { return kernelSolves_; }
    /**
     * Newton start predictor telemetry, counted over every standard audio pass of a
     * nonlinear block since `prepare()`/`reset()`: solves seeded from an extrapolated start
     * (order > 0 with a long enough chain), and solves that converged in exactly one
     * iteration (the predictor's whole saving: one step where the previous-solution start
     * needs a step and a check). The reference has the same quantities by construction
     * (`predictedNewtonStart` returning non-null; `recordNewtonSolution` with `used === 1`).
     * Both read 0 at `oversample` 1: the predictor does not run there.
     */
    int64_t predictorSeeds() const { return predictorSeeds_; }
    int64_t oneIterationSolves() const { return oneIterationSolves_; }
    /**
     * Newton iterations summed over every block solve since `prepare()`/`reset()`: the
     * reference's `telemetry().totalIterations`, which the per-solve `lastIterationCount`
     * cannot reconstruct once a host sample holds several sub-samples or blocks.
     */
    int64_t totalIterations() const { return totalIterations_; }
    /** Samples the undamped retry rescued, and the Newton iterations those retries spent. */
    int64_t undampedRetrySamples() const { return freeNewtonRescues_; }
    /**
     * Direct attempts abandoned at their first non-finite iterate, and the iterations those
     * attempts used before the abandon. Read 0 where no attempt leaves the finite numbers.
     */
    int64_t nonFiniteAbandonedAttempts() const { return nonFiniteAbandons_; }
    int64_t nonFiniteAbandonedIterations() const { return nonFiniteAbandonIterations_; }
    int64_t undampedRetryIterations() const { return freeNewtonIterations_; }
    /**
     * Time-step-cut rescue telemetry, over every block solve since `prepare()`/`reset()`:
     * the samples whose direct solve failed and a cut rescued (the sample was accepted at a
     * finer step), and the sub-steps those rescues spent. Both read 0 on a run where the
     * direct solve never fails, which is the converged path's definition of unchanged.
     */
    int64_t timeStepCutRescues() const { return timeStepCutSamples_; }
    int64_t ptcRescues() const { return ptcRescues_; }
    /** The extrapolation order the block's next standard-pass solve seeds from; -1 for a bad index. */
    int32_t predictorOrder(size_t blockIdx) const {
        return blockIdx < blockScratch_.size() ? blockScratch_[blockIdx].predictorOrder : -1;
    }
    /** Blocks whose shipped order failed validation and a numeric re-pivot was adopted. */
    int64_t repivotedScheduleBlocks() const { return repivotedScheduleBlocks_; }
    /** Blocks that were admitted at `prepare()` and have since given their schedule up. */
    int32_t abandonedScheduleBlocks() const;
    /** Admitted blocks whose shipped order failed validation at `prepare()`. */
    int32_t droppedScheduleBlocks() const;

#ifdef V2_PROFILE_TIMERS
    struct Profile {
        uint64_t assemble_ns = 0;
        uint64_t factor_ns = 0;
        uint64_t backsub_ns = 0;
        uint64_t converge_ns = 0;
        uint64_t totalIters = 0;
        uint64_t totalSamples = 0;
    };
    Profile getProfile() const;
    void resetProfile();
#endif

private:
    Program program_;
    EngineOptions options_;
    bool prepared_ = false;
    /**
     * Solver sub-samples per host sample (`EngineOptions.oversample`,
     * clamped to >= 1 at `prepare()`). `options_.sampleRate` is the
     * **solver's** rate (host * oversample); `hostSampleRate_` is the rate
     * the caller passed in.
     */
    int32_t oversample_ = 1;
    double hostSampleRate_ = 48000.0;
    /**
     * Band-limited resampling around the solver, one 2x half-band stage per
     * entry, cascaded for 4x and 8x. Empty unless the oversample factor is a
     * power of two greater than 1; any other factor keeps the legacy
     * hold-and-last path. Built fresh (zero state) in `prepare()`, so the
     * filter state never leaks across renders and block splits stay
     * bit-identical. Scratch streams sized to the factor in `prepare()`.
     */
    std::vector<HalfBandStage2x> resampleUp_;
    std::vector<HalfBandStage2x> resampleDown_;
    std::vector<double> resampleBufA_;
    std::vector<double> resampleBufB_;
    /** Total resampler group delay in host samples (0 on the legacy path). */
    double resampleLatencyHost_ = 0.0;
    uint64_t controlGeneration_ = 1;
    uint64_t elapsedSamples_ = 0;
    /** Per momentary control: sample of the last press, and the last interval in seconds (<0 none). */
    struct TapState { int64_t lastPress = -1; double intervalSeconds = -1.0; int64_t runStart = -1; int32_t runCount = 0; };
    // Tap state per control index (parallel to controlValues_): replaces the string-keyed
    // tapState_ map. Written by setControl, read by the composed publish path by resolved index.
    std::vector<TapState> tapByControl_;
    double timeSeconds_ = 0.0;
    int32_t lastIterationCount_ = 0;
    bool lastConverged_ = false;
    int32_t maxIterationsObserved_ = 0;
    int64_t scheduleSolves_ = 0;
    int64_t scheduleFallbacks_ = 0;
    int64_t mnaSolves_ = 0;
    int64_t heldSolves_ = 0;
    // An iteration-capped finite Lobatto solve whose last Newton update is below this (volts) is kept as the answer
    // instead of being re-solved by the half-step ladder; 0.05 is the constant processMnaBlock already uses to keep a
    // sample's state.
    static constexpr double lobattoAcceptDelta_ = 0.05;
    int64_t lobattoAccepted_ = 0;
    double lobattoLastDelta_ = 0.0;
    bool lobattoLastLimited_ = false;
    int64_t lobattoFallbacks_ = 0; // Lobatto samples re-solved as two half-step trapezoid steps
    int64_t kernelSolves_ = 0;
    int64_t predictorSeeds_ = 0;
    int64_t oneIterationSolves_ = 0;
    int64_t totalIterations_ = 0;
    int64_t repivotedScheduleBlocks_ = 0;

    std::unordered_map<std::string, double> controlPositions_;
    std::unordered_map<std::string, int32_t> controlIndexByName_;
    std::vector<double> controlValues_;
    // A declared taper table per control value above, or null where the program control
    // declares none. Resolved beside `controlValues_` so the sample loop pays no lookup;
    // stamps keep their denormalized kind and the table joins it here.
    std::vector<const std::vector<TaperTablePoint>*> controlTaperTables_;
    // The taper kind per control index, parallel to controlValues_/controlTaperTables_,
    // so the composed publish path reads kind + table + value by resolved index.
    std::vector<TaperKind> controlTapers_;
    std::unordered_map<std::string, size_t> blockIndexById_;

    // Per-block state & scratch
    std::vector<BlockScratch> blockScratch_;
    std::vector<std::vector<double>> blockStates_; // capacitor/inductor/etc states
    std::vector<std::vector<double>> blockOperatingPoints_; // last solved operating point
    std::vector<size_t> orderedBlockIndices_;

    /**
     * One block's solve state at a sample or sub-span boundary. Owns everything a Newton
     * attempt writes before its verdict is known: the reactive state, the two solution
     * ping-pong vectors, the previous operating point, and the nonlinear limiter histories
     * (plus the once-per-sample guards and the sample clock, which the digital stamps commit
     * against). The time-step-cut rescue restores one of these, so an abandoned attempt
     * leaves no trace.
     */
    struct BlockSnapshot {
        std::vector<double> state;
        std::vector<double> solutionA;
        std::vector<double> previous;
        std::vector<double> diodeHistory;
        std::vector<std::pair<double, double>> bjtHistory;
        std::vector<TriodeHistory> triodeHistory;
        std::vector<OpAmpHistory> opampHistory;
        std::vector<double> opampRawState;
        std::vector<FetHistory> fetHistory;
        std::vector<int64_t> shiftGuard;
        std::vector<std::array<int64_t, 4>> dbxGuard;
        double timeSeconds = 0.0;
    };
    /** The direct attempt's own answer, kept while a rescue is tried. */
    std::vector<BlockSnapshot> directSnapshots_;
    /** One per subdivision depth, so a split can undo its own attempt before recursing. */
    std::vector<BlockSnapshot> rescueSnapshots_;
    /** The previous host sample's input, for the sub-step source ramp. */
    double lastHostInput_ = 0.0;
    /**
     * Per-input-channel values for the sample being solved, indexed by the input-source
     * stamp's `channel`. Only read by an `input-source` stamp carrying a `channel` (a
     * multi-channel program rendered through `processBlockMulti`); a single-input
     * program's stamp carries none and keeps reading the scalar `input`, so its render
     * is bit-identical to one produced before multi-channel inputs existed.
     */
    std::vector<double> inputValues_;
    /** How many input channels the loaded program declares (>= 1; sizes `inputValues_`). */
    size_t inputChannelCount_ = 1;
    /** The output jacks (>= 1) and, for each after the first, the block index and row it is read at. */
    size_t outputChannelCount_ = 1;
    std::vector<std::pair<size_t, int32_t>> outputLocations_;
    /** Telemetry: samples whose direct solve failed and a cut rescued, and sub-steps spent. */
    int64_t freeNewtonRescues_ = 0;
    int32_t lastRescueIterations_ = 0;
    int64_t nonFiniteAbandons_ = 0;
    int64_t nonFiniteAbandonIterations_ = 0;
    int64_t freeNewtonIterations_ = 0;
    int64_t ptcRescues_ = 0;
    int64_t timeStepCutSamples_ = 0;
    int64_t timeStepCutSubSteps_ = 0;
    int64_t rescueIterations_ = 0;
    int64_t rescueBudget_ = 0;
    std::vector<double> rescueGuess_;
    std::vector<double> ptcX_;
    std::vector<double> ptcNext_;
public:
    /** Prototype: an undamped Newton attempt (no device step limiters, no relaxation). */
    bool freeNewton_ = false;
private:
    bool rescueByGminRamp(size_t blockIdx, double inputSample, double dt);
    bool rescueByFreeNewton(size_t blockIdx, double inputSample, double dt);
    bool rescueByPseudoTransient(size_t blockIdx, double inputSample, double dt, bool free);
    void assembleResidualSystem(size_t blockIdx, const double* solution, double inputSample, double dt, double gmin);
    double maxRelativeResidual(size_t blockIdx, const double* solution);
    bool rescueByRailComplement(size_t blockIdx, double inputSample, double dt);
    void seedLimiterHistoriesFrom(BlockScratch& scratch, const Block& block, const std::vector<double>& start);
    bool timeStepCutEligible(size_t blockIdx) const;
    void captureBlockSnapshot(size_t blockIdx, BlockSnapshot& out);
    void restoreBlockSnapshot(size_t blockIdx, const BlockSnapshot& in);
    void assembleSampleMatrix(size_t blockIdx, double dt, double inputSample);
    void advanceBlockReactiveState(size_t blockIdx, double dt, const double* stateSource);
    bool trySpanOnce(size_t blockIdx, double frac0, double frac1, double inputSample, double dtFull, int32_t depth);
    bool solveSpan(size_t blockIdx, double frac0, double frac1, double inputSample, double dtFull, int32_t depth);
    bool rescueByTimeStepCut(size_t blockIdx, double inputSample, double dtFull);

    // Macro blocks: published output per block index (parallel to program_.blocks).
    // Replaces the string-keyed macroOutputVolts_ map hit on every macro-audio-source
    // stamp call and every composed publish. Resolved at prepare via Stamp::macroBlockIndex.
    std::vector<double> macroOut_;

    // Limiter telemetry & history
    bool limitedIterate_ = false;
    // Mirrors reference-runtime.ts `limitedOpamp`: the op-amp whose limiter fired this iteration.
    // stampIdx indexes the block's scratch slot directly; no packed history key is kept.
    struct LimitedOpamp {
        int32_t blockIndex = -1;
        int32_t stampIdx = -1;
        int32_t output = 0;
        double centre = 0.0;
        double railHigh = 0.0;
        double railLow = 0.0;
        double band = 0.0;
        double maxStep = 0.0;
        bool folded = false;
    };
    LimitedOpamp limitedOpamp_;
    bool limitedOpampValid_ = false;
    double opAmpStepDamping(size_t blockIdx, const double* current, const double* next, double dt, bool dc);
    /**
     * Mirrors reference-runtime.ts `junctionOnExponentialCap`: whether any bipolar junction in
     * `solution` sits on its exponential truncation, where the stamped current is flat and the
     * iterate is not a solution. `processMnaBlock` holds such a sample instead of committing it.
     */
    bool bjtOnExponentialCap(const Block& block, const double* solution) const;
    // Per-block nonlinear history lives in BlockScratch slots indexed at prepare (the diode's
    // shape since the beginning); the string/numeric-keyed engine maps are gone, single path.
    // (No members here: see BlockScratch::diodeHistory et al.)

#ifdef V2_PROFILE_TIMERS
    mutable uint64_t profile_assemble_ns_ = 0;
    mutable uint64_t profile_factor_ns_ = 0;
    mutable uint64_t profile_backsub_ns_ = 0;
    mutable uint64_t profile_converge_ns_ = 0;
    mutable uint64_t profile_totalIters_ = 0;
    mutable uint64_t profile_totalSamples_ = 0;
#endif

    // Spring reverb, digital reverb & BBD state (structs live at namespace scope now,
    // beside BlockScratch, which owns the audio-path slots; the maps stay for prepare/DC)
    std::unordered_map<std::string, ReverbState> reverbStates_;
    std::unordered_map<std::string, std::vector<double>> bbdBuffers_;

    /** One composed block's delay lines, DC seed, and Schroeder sections
     * (board-p3 row 4). Same rings, estimator, and tables as the macro
     * kernels, factored per op rather than per model. State structs live at
     * namespace scope; the maps stay for prepare/DC while BlockScratch carries
     * the audio-path pointers. */
    /**
     * Per-block, per-position state keys, built once at prepare.
     *
     * `composedStateKey` concatenates, and `processComposedBlock` runs once per
     * sample, so building the key there allocated a std::string 48,000 times a
     * second per composed block. Mirrors `composedStateKeys` in the TypeScript
     * console, which hit the same wall first.
     */
    std::unordered_map<std::string, std::vector<std::string>> composedStateKeys_;
    std::unordered_map<std::string, std::unordered_map<std::string, ComposedLine>> composedLines_;
    std::unordered_map<std::string, ComposedDc> composedDc_;
    std::unordered_map<std::string, ComposedFilter> composedFilters_;
    /** Pitch resampling state per block then op position (row 5). Struct at namespace scope. */
    std::unordered_map<std::string, std::unordered_map<int32_t, ComposedPitch>> composedPitch_;
    /** Pitch estimator state per block then op position (row 6). Struct at namespace scope. */
    std::unordered_map<std::string, std::unordered_map<int32_t, ComposedTracker>> composedTracker_;

    void advanceSpringReverb(size_t blockIdx, const Stamp& stamp, int32_t stampIdx, const double* solution, double sampleRate);

    // Core solver methods
    void solveOperatingPoint();
    // Validates each admitted block's shipped elimination order against the
    // assembled operating-point matrix and drops collapsing orders to dense.
    // The TypeScript `ReferenceRuntime.settlePivotOrders` is the same method;
    // keep the tolerance, the comparison metric and the drop semantics
    // identical in both.
    void settlePivotOrders();
    // Installs a value-aware replacement order for a block, from settle or
    // from the mid-run re-pivot, with one shared bookkeeping shape. Mirrors
    // `ReferenceRuntime.adoptRepivotedSchedule`.
    void adoptRepivotedSchedule(size_t blockIdx, SparseSchedule candidate);
    // Re-pivots once from the current matrix at the consecutive-trip limit.
    // Mirrors `ReferenceRuntime.adoptMidRunRepivot`.
    bool adoptMidRunRepivot(
        size_t blockIdx,
        const std::vector<double>& matrix,
        const std::vector<double>& rhs,
        const double* denseAnswer,
        int32_t size);
    std::vector<double> solveByGminStepping(size_t blockIdx, double dt, std::vector<double>& state, int32_t size);
    std::vector<double> solveBySourceStepping(size_t blockIdx, double dt, std::vector<double>& state, int32_t size);
    double processMnaBlock(size_t blockIdx, double inputSample);
    /**
     * One sub-sample solve at the solver rate: every block stepped once at
     * `t = elapsedSamples / sampleRate`, returning the output jack's value.
     * Shared by the held and the resampled paths, so factor 1 executes the
     * same operations in the same order as before the resampler existed.
     * Mirrors `ReferenceRuntime`'s `solveSubSample`.
     */
    double solveSubSample(double subInput);
    /**
     * One host sample through the legacy path: the input held flat across
     * the sub-samples, the last sub-sample kept. Mirrors `ReferenceRuntime`'s
     * `processHeldSample`.
     */
    double processHeldSample(double sample);
    /**
     * One host sample through the band-limited path: half-band interpolate
     * up by 2 per stage, solve each sub-sample, FIR-decimate back to one
     * host sample. Mirrors `ReferenceRuntime`'s `processResampledSample`.
     */
    double processResampledSample(double sample);
    void processComposedBlock(size_t blockIdx);
    /**
     * The static period of a clocked line's VCO from the held pin's branch current:
     * `offset + secondsPerAmp / I`. Zero or negative current is a stopped clock and
     * reads as an infinite period, which the phase accumulator tests before dividing.
     */
    double clockedDelaySeconds(const PrimitiveOp& op) const;
    /**
     * Seed a clocked line at its first sample: one static period of silence written
     * into the phase ring, so the first real input is read exactly a period later.
     * Mirrors `ReferenceRuntime.initialiseClockedLine`.
     */
    void initialiseClockedLine(ComposedLine& line, double dsNow);
    /**
     * The composed program selected at the operating point, mirroring the
     * per-sample router read against operating-point voltages. Single-position
     * blocks (every delay core today) read 0 without touching the solver.
     */
    int32_t composedDcPosition(const Block& block);
    /**
     * A delay core's DC transfer as affine `gain`/`offset` in the tap, derived
     * from its own ops by fixed-point settling (taps read lines, pushes settle
     * them, DC blocks push 0). False when the program owns no delay taps or
     * carries an op outside the DC vocabulary -- the macro then reads 0 during
     * the solve, exactly as before. Mirrors the TS console op for op.
     */
    bool composedDcTransfer(size_t blockIdx, double tap, double& gain, double& offset);

    struct SolveResult {
        bool converged = false;
        int32_t used = 0;
        int32_t worstNode = -1;
        double worstDelta = 0.0;
    };

    SolveResult iterate(
        size_t blockIdx,
        double input,
        double dt,
        std::vector<double>& state,
        const std::vector<double>& start,
        double* outSolution,
        bool dc = false,
        double gmin = 1e-12,
        double sourceScale = 1.0
    );

    SolveResult iterateEliminated(
        size_t blockIdx,
        double input,
        double dt,
        std::vector<double>& state,
        const std::vector<double>& start,
        double* outSolution,
        bool dc = false,
        double gmin = 1e-12,
        double sourceScale = 1.0
    );

    /**
     * The start the predictor selects for a standard-pass solve, written into the block's
     * candidate scratch, or `nullptr` to start from the caller's previous solution (order 0,
     * or a chain too short for the chosen order). Mirrors `predictedNewtonStart`.
     */
    const double* predictedNewtonStart(BlockScratch& scratch, int32_t size);
    /**
     * Record a finished standard-pass solve: on convergence score orders 0/1/2 against the
     * solution in tolerance units (one fused pass), keep the best (strict `<`, ties keep the
     * lower order, `used > 2` forces 0) and rotate the ring; on failure break the chain.
     * Mirrors `recordNewtonSolution` statement for statement.
     */
    void recordNewtonSolution(BlockScratch& scratch, const double* solution, int32_t size, bool converged, int32_t used);

    void bindDirectSlots(size_t blockIdx);

    void applyHotNonlinearStampsDirectSlot(
        size_t blockIdx,
        double* __restrict values,
        double* __restrict rhs,
        std::vector<double>& state,
        const double* __restrict solution
    );

    void replayHotNonlinearStampsToDense(
        size_t blockIdx,
        double* __restrict matrix,
        double* __restrict rhs,
        int32_t size,
        const std::vector<double>& state,
        const double* __restrict solution
    );

    void applyHotNonlinearStamps(
        size_t blockIdx,
        double* matrix,
        double* rhs,
        int32_t size,
        double dt,
        std::vector<double>& state,
        const double* solution,
        double input
    );

    void applyStamp(
        const Stamp& stamp,
        double* matrix,
        double* rhs,
        int32_t size,
        const Block& block,
        double dt,
        std::vector<double>& state,
        const double* solution,
        double input,
        bool dc,
        double sourceScale,
        int32_t blockIndex,
        int32_t stampIdx = -1
    );

    void buildLinearBackground(
        size_t blockIdx,
        const std::vector<int32_t>& stampIndices,
        double dt,
        std::vector<double>& state,
        double input,
        bool dc,
        double gmin,
        double sourceScale,
        int32_t blockIndex,
        double* outMatrix,
        double* outRhs,
        bool matrixCurrent
    );

    // 
    void prepareLobatto();
    void prepareResolved(const EngineOptions& options);
    /** The three refusals of `prepareLobatto` that depend on the program alone, as a test that does not throw. */
    bool lobattoCapable() const;
    // Start the output half-band from the circuit's resting level (the operating point just solved).
    void primeLobattoOutput();
    double processLobattoSample(double sample);
    double processMnaBlockLobatto(size_t blockIdx, double uMid, double uEnd);
    void assembleLobattoSampleMatrices(size_t blockIdx, double uMid, double uEnd, double tStart, double T);
    void stampLobattoStage(size_t blockIdx, LobattoStage& stage, int32_t iter, double input, double T);
    void solveLobattoStage(size_t blockIdx, LobattoStage& stage, bool isMidStage);
    std::vector<LobattoBlock> lobatto_; // empty unless prepared with the Lobatto integrator
    std::vector<HalfBandStage2x> lobattoHalfBands_; // [0] input up, [1] output down
    double lobattoMidOut_ = 0.0;
    double mnaDtOverride_ = 0.0;               // nonzero: processMnaBlock steps by this dt (the half-step fallback)
    double lobattoHostT_ = 0.0;                // host sample period; options_.sampleRate is the stage rate (2x host)
    std::vector<double> lobattoMacroMid_;      // each composed block's output at the mid stage (macroOut_ holds the end stage)
    bool lobattoSolveHalfStep(size_t blockIdx, double uMid, double uEnd, double tStart, double& midOut, double& endOut);
    void lobattoRunComposedStages(size_t blockIdx);
};

} // namespace vessel_dsp::v2
