#pragma once

#include <cstdint>
#include <limits>
#include <string>
#include <vector>
#include <optional>
#include <unordered_map>

namespace vessel_dsp::v2 {

using NodeId = int32_t;
using ControlId = std::string;

enum class TaperKind {
    Linear,
    Logarithmic,
    AntiLogarithmic,
    ReverseLinear,
    SCurve
};

/** One measured taper-table point: the fraction of the track at a control position. */
struct TaperTablePoint {
    double position = 0.0;
    double fraction = 0.0;
};

enum class StampKind {
    Conductance,
    ControlledConductance,
    ControlledResistance,
    Optocoupler,
    Capacitor,
    Inductor,
    Diode,
    Switch,
    Selector,
    LogicDivider,
    DFlipFlop,
    ShiftRegister,
    AnalogSwitch,
    DcSource,
    AcSource,
    Bjt,
    Triode,
    Pentode,
    Fet,
    TubeDiode,
    Transformer,
    InputSource,
    IdealOpAmp,
    Vccs,
    Ota,
    Compandor,
    LinearVca,
    DbxVca,
    ClockDriver,
    Comparator,
    SpringReverb,
    MacroAudioSource,
    PhaseLockedLoop,
    Timer555,
    Unknown
};

struct Stamp {
    StampKind kind = StampKind::Unknown;
    std::string kindStr;

    // Terminals / Nodes
    NodeId node = -1;
    NodeId a = -1;
    NodeId b = -1;
    NodeId positive = -1;
    NodeId negative = -1;
    NodeId anode = -1;
    NodeId cathode = -1;
    NodeId base = -1;
    NodeId collector = -1;
    NodeId emitter = -1;
    NodeId gate = -1;
    NodeId drain = -1;
    NodeId source = -1;
    NodeId grid = -1;
    NodeId plate = -1;
    NodeId screen = -1;
    NodeId plus = -1;
    NodeId minus = -1;
    NodeId output = -1;
    NodeId common = -1;
    NodeId throwNode = -1;
    std::vector<NodeId> throwsList;
    NodeId primaryPlus = -1;
    NodeId primaryMinus = -1;
    NodeId secondaryPlus = -1;
    NodeId secondaryMinus = -1;
    NodeId inP = -1;
    NodeId inN = -1;
    NodeId outP = -1;
    NodeId outN = -1;
    NodeId bias = -1;
    NodeId vee = -1;
    NodeId vdd = -1;
    NodeId vss = -1;
    NodeId clockNode = -1;
    NodeId qNode = -1;
    NodeId gndNode = -1;
    // One D-type flip-flop with asynchronous set/reset: the supply pins ride
    // the stamp (output high and input threshold follow the solved VDD/VSS),
    // with one auxiliary row per driven output (sourceIndex, sourceIndex2).
    NodeId dNode = -1;
    NodeId setNode = -1;
    NodeId resetNode = -1;
    NodeId qBarNode = -1;
    // One 4-stage shift-register half: Q1..Q4 driven on four auxiliary rows
    // (sourceIndex + 0..3), four Q state slots plus the previous clock.
    NodeId q1Node = -1;
    NodeId q2Node = -1;
    NodeId q3Node = -1;
    NodeId q4Node = -1;
    NodeId vddNode = -1;
    NodeId vssNode = -1;
    NodeId cp1 = -1;
    NodeId cp2 = -1;
    NodeId vgg = -1;
    NodeId ox1 = -1;
    // The clock driver's own GND pin, distinct from `gndNode` (the logic divider's). Not circuit
    // ground: the MN3101/MN3102 run on a negative supply, so a +9 V pedal puts this on the rail.
    NodeId gnd = -1;
    NodeId controlNode = -1;
    NodeId ledAnode = -1;
    NodeId ledCathode = -1;
    NodeId ldrA = -1;
    NodeId ldrB = -1;
    NodeId rectIn = -1;
    NodeId gainCellInNode = -1;
    NodeId rectCap = -1;
    NodeId cellIn = -1;
    NodeId sumNode = -1;
    NodeId vref = -1;
    NodeId clk1 = -1;
    NodeId clk2 = -1;
    NodeId input = -1;
    NodeId out1 = -1;
    NodeId out2 = -1;
    NodeId inputPlus = -1;
    NodeId inputMinus = -1;
    NodeId outputPlus = -1;
    NodeId outputMinus = -1;
    // CD4046B phase-locked loop. The supply pins ride vddNode/vssNode and every
    // driven output is a conductance to vssNode, so the three-state comparator-II
    // output is a 1 nS conductance rather than an auxiliary row.
    NodeId signalIn = -1;
    NodeId comparatorIn = -1;
    NodeId phasePulses = -1;
    NodeId pc1Out = -1;
    NodeId pc2Out = -1;
    NodeId vcoOut = -1;
    NodeId vcoIn = -1;
    NodeId demodOut = -1;
    NodeId inhibit = -1;
    NodeId zener = -1;
    // xx555 precision timer. The supply pins ride vddNode/vssNode, RESET rides resetNode and
    // CONT rides controlNode; OUT and DISCH are conductances to vssNode, so the stamp needs no
    // auxiliary row. `controlDriven` is 1 when a source holds the CONT node (the comparator
    // reference is that node) and 0 when the internal divider's tap sets it.
    NodeId trigNode = -1;
    NodeId thresNode = -1;
    NodeId outNode = -1;
    NodeId dischNode = -1;
    int32_t controlDriven = 0;

    // Auxiliary / State Indices
    int32_t sourceIndex = -1;
    // Second auxiliary row: the d-flip-flop drives Q and /Q on one row each.
    int32_t sourceIndex2 = -1;
    int32_t stateIndex = -1;
    int32_t throwIndex = 0;
    int32_t throwCount = 1;

    // Controls & Tapers
    ControlId control;
    int32_t controlIndex = -1;
    TaperKind taper = TaperKind::Linear;
    std::string side; // "upper" | "lower"
    std::string macroId;
    // Prepare-resolved index of macroId in program_.blocks (-1 = none/missing).
    // Same pattern as controlIndex: a runtime cache, never serialized, so the
    // macro-audio-source stamp reads macroOut_ by index instead of a string map lookup.
    int32_t macroBlockIndex = -1;

    // Numeric Parameters
    double siemens = 0.0;
    double totalOhms = 0.0;
    double minOhms = 0.0;
    // A pot's declared end resistance. 0 is an ideal pot whose leg reaches zero, and is
    // the default so a program emitted before this field keeps the previous behaviour.
    double residualOhms = 0.0;
    double maxOhms = 0.0;
    double onOhms = 0.0;
    double offOhms = 0.0;
    double sourceOhms = 0.0;
    double farads = 0.0;
    double henries = 0.0;
    double volts = 0.0;
    /**
     * A source the compiler synthesized to hold a chip pin (the PT2399's VCO), not a
     * supply the document declares. Never reported through the supply API. Mirrors
     * the compiler stamp's `internal` flag; absent (false) on every document source.
     */
    bool internal = false;
    double amplitudeVolts = 0.0;
    double frequencyHz = 0.0;
    double saturationCurrent = 1e-14;
    double emissionCoefficient = 1.0;
    double thermalVoltage = 0.026;
    double breakdownVolts = 0.0;
    double seriesResistance = 0.05;
    double forwardBeta = 100.0;
    double reverseBeta = 1.0;
    double leakageAmps = 0.0;
    double thresholdVolts = 2.5;
    double transconductance = 0.001;
    double channelLengthModulation = 0.0;
    // JFET subthreshold slope (natural-log volts); 0 keeps the legacy hard cutoff
    // and is the correct value for MOSFETs. Default 0 so programs predating the
    // field behave exactly as before.
    double subthresholdVolts = 0.0;
    // JFET gate-source junction, mirroring the triode's grid below. 0 disables it and is
    // the correct value for a MOSFET's insulated gate; the default is 0 so a program that
    // predates these fields keeps the old free-gate behaviour rather than inventing one.
    double gateSaturationCurrent = 0.0;
    double gateOnsetVolts = 0.5;
    double gateScaleVolts = 0.06;
    // MOSFET body diode, source-to-drain (n-channel anode at the source). Absent
    // (0) on every program predating the field -- including all JFET stamps, which
    // never carry it -- so the old behaviour is bit-identical without it.
    double bodySaturationCurrent = 0.0;
    double bodyEmissionCoefficient = 0.0;
    double mu = 100.0;
    double kg1 = 1000.0;
    double kp = 500.0;
    double kvb = 300.0;
    double ex = 1.5;
    double gridSaturationCurrent = 1e-6;
    double gridOnsetVolts = 0.0;
    double gridScaleVolts = 0.1;
    double contactPotentialVolts = 0.0;
    double screenShare = 0.0;
    double perveance = 0.001;
    double exponent = 1.5;
    double turnsRatio = 1.0;
    double openLoopGain = 100000.0;
    // Gain-bandwidth product in hertz, or absent for a section no source states one for (JSON null or
    // a missing key): the engine then runs its class default (`OPAMP_DEFAULT_GAIN_BANDWIDTH_HZ`).
    // Mirrors `gainBandwidthHz` in src/compiler/types.ts.
    std::optional<double> gainBandwidthHz;
    // Input bias currents (plus/minus pin) in amperes, signed: positive is conventional current from
    // the external circuit INTO the pin. A constant current leaving the node, applied as a right-hand
    // side term only. 0.0 (a JSON key that is absent) is "none". Mirrors `inputBiasPlusAmps` /
    // `inputBiasMinusAmps` in packages/compiler/src/types.ts.
    double inputBiasPlusAmps = 0.0;
    double inputBiasMinusAmps = 0.0;
    // Input offset voltage in volts (0.0 when absent): the differential the output stage sees is
    // v(+) - v(-) + inputOffsetVolts. Mirrors `inputOffsetVolts` in the same file.
    double inputOffsetVolts = 0.0;
    std::optional<double> railHigh;
    std::optional<double> railLow;
    double biasVolts = 0.0;
    double highVolts = 5.0;
    double defaultFrequency = 50000.0;
    // CD4046B timing and part facts. r2Ohms == 0 means pin 12 is open (no offset).
    double r1Ohms = 1.0;
    double r2Ohms = 0.0;
    double c1Farads = 1e-9;
    double pinCapacitanceFarads = 3.2e-11;
    double demodOffsetVolts = 1.8;
    double zenerVolts = 5.2;
    double zenerOhms = 40.0;
    // xx555 precision timer (compiler `timer-555` stamp; values come from the registry entry).
    double thresholdFraction = 0.0;
    double triggerFraction = 0.0;
    double resetThresholdVolts = 0.0;
    double outputHighDropVolts = 0.0;
    double outputHighOhms = 0.0;
    double outputLowOffsetVolts = 0.0;
    double outputLowOhms = 0.0;
    double dischargeOnOhms = 0.0;
    double ledThresholdVolts = 1.8;
    double ledTransconductance = 0.01;
    double ldrMinOhms = 100.0;
    double ldrMaxOhms = 1e6;
    // Part-specific LED-current -> LDR-resistance curve, ohms = coefficient * amps^exponent,
    // clamped to [ldrMinOhms, ldrMaxOhms]. Both present together or both absent; absent keeps
    // the generic exponential law (see Engine.cpp's optocoupler stamp) bit-identical. Mirrors
    // `ldrPowerLawCoefficientOhms`/`ldrPowerLawExponent` in src/compiler/types.ts.
    std::optional<double> ldrPowerLawCoefficientOhms;
    std::optional<double> ldrPowerLawExponent;
    // Measured table, same contract as the TS console: log-log linear interpolation
    // between bracketing points, end-segment slope outside, current <= 0 takes
    // ldrMaxOhms, then clamped to [ldrMinOhms, ldrMaxOhms]; table wins over the
    // power-law pair. Mirrors `ldrTableCurrentAmps`/`ldrTableOhms` in
    // src/compiler/types.ts. Empty (or mismatched length) means absent.
    std::optional<std::vector<double>> ldrTableCurrentAmps;
    std::optional<std::vector<double>> ldrTableOhms;
    double r1 = 10000.0;
    double r2 = 10000.0;
    double r5 = 10000.0;
    double iBias = 140e-6;
    // Linear-control VCA cell (M5207L01): input conductance, control-volts
    // for unity gain, gain floor. Mirrors `inputSiemens`/`vrefVolts`/`minGain`
    // in src/compiler/types.ts; defaults keep older programs behavior-neutral
    // (a program predating these fields carries no linear-vca stamp anyway).
    double inputSiemens = 0.0;
    double vrefVolts = 1.0;
    double minGain = 0.0;
    // dbx-style VCA cell (uPC1252H2): session-calibrated SUSTAIN rest
    // coupling, log-domain envelope with SUSTAIN-tracked knee, smoothed-terms
    // attack/release, depth-varying release slowdown, victim-dependent
    // shutdown (prime + edge gulp), and dB clamp rails.
    // Mirrors the `dbx-vca` law fields in src/compiler/types.ts; same
    // behavior-neutral default story as the linear-vca fields above (no
    // older program carries a dbx-vca stamp).
    double sustainGain = -4.0;
    double sustainRef = 4.65;
    double envelopeSlope = 0.049;
    double kneeBaseVolts = -0.069;
    double kneeTrack = 4.36;
    double attackSeconds = 0.0005;
    double releaseSeconds = 0.05;
    double releaseSlowdown = 2400.0;
    double releaseShape = 1.0;
    double releaseMaxSeconds = std::numeric_limits<double>::infinity();
    double shutdownEdgeVolts = 0.05;
    double shutdownGain = 100.0;
    double primeRiseSeconds = 10.0;
    double primeFallSeconds = 0.15;
    double shutdownAttackSeconds = 0.00015;
    double shutdownFastSeconds = 0.025;
    double shutdownSlowSeconds = 300.0;
    double primeRefCurrent = 0.0000005;
    double minGainDb = -30.0;
    double maxGainDb = 30.0;
    double vggBiasVolts = 0.0;
    int32_t stages = 1024;
    double sensitivity = 1.0;
    double pullDownOhms = 100.0;
    double floatOhms = 1e6;
    double inputOhms = 600.0;
    double outputOhms = 600.0;
    double delaySeconds = 0.035;
    double decaySeconds = 2.75;
    int32_t dispersionStages = 3;

    std::string polarity; // "npn" | "pnp"
    std::string channel;  // "n" | "p"
    // The input-source stamp's input-channel index (>= 0) when the program declares
    // MORE THAN ONE input channel; -1 (the default) when the stamp carries no
    // `channel` key -- every single-input program -- so the stamp keeps reading the
    // scalar `input` exactly as before. A MOSFET's `channel` is the string "n"/"p",
    // never a number, so this never collides with it. Mirrors the compiler's
    // `input-source.channel` in packages/compiler/src/types.ts.
    int32_t inputChannel = -1;
};

struct StampPartition {
    std::vector<int32_t> portRows;
    std::vector<int32_t> linearStampIndices;
    std::vector<int32_t> nonlinearStampIndices;
    std::vector<int32_t> constantStampIndices;
    std::vector<int32_t> controlStampIndices;
    std::vector<int32_t> dynamicStampIndices;
};

/**
 * Per-pivot record for the interpreted sparse solve (`runSparseSchedule`).
 *
 * The interpreter used to dispatch once per op over `structuredOps` (one
 * unpredictable `switch` branch per op, ~4 ns/op on the OC-2 schedule). These
 * records dispatch once per pivot instead, with the inner work in tight loops:
 * one factor division, its multiply-adds sharing the factor in a register, and
 * its right-hand-side update. The order and the arithmetic are exactly the
 * interpreter's (and the generated kernels'): each update is still
 * `values[a] -= factors[b] * values[c]` as two roundings, no FMA, no
 * reassociation.
 *
 * Records are derived from `ops` at schedule load (never serialized, never a
 * Program-format change): `parseSparseSchedule` in `ProgramJson.cpp` and
 * `computeNumericRepivot` in `Engine.cpp` both end by calling
 * `buildSparseRecords`. Both writers emit the same shape the compiler does --
 * all forward ops (6/0/1/2) in pivot order, then all back-substitution ops
 * (3/4/5) in reverse pivot order -- and the builder replays that scan order,
 * so the record solve is the op solve with the dispatch hoisted.
 *
 * Invariants the builder relies on (true of both writers by construction):
 * an op-1's `b` is its row's factor slot (the row's factor is loaded once
 * into a register for all its updates), and an op-6 check slot is read after
 * all earlier pivots' updates to it -- pivot checks are NOT hoisted out of
 * the per-pivot loop. Measured on OC-2+1R: 48 of 102 check slots were written
 * by an earlier pivot's updates, so hoisting the checks would change the
 * fallback verdict and the solved values.
 */
struct SparsePivotCheck {
    int32_t checkSlot = 0;
    int32_t rowBegin = 0;
    int32_t rowEnd = 0;
};

struct SparsePivotRow {
    int32_t factorSlot = 0;
    int32_t numSlot = 0;
    int32_t denSlot = 0;
    int32_t rhsRow = 0;
    int32_t pivotRhsRow = 0;
    int32_t updateBegin = 0;
    int32_t updateEnd = 0;
};

struct SparseBackRow {
    int32_t rhsRow = 0;
    int32_t outRow = 0;
    int32_t divSlot = 0;
    int32_t termBegin = 0;
    int32_t termEnd = 0;
};

struct SparseSchedule {
    std::vector<int32_t> ops;
    int32_t slots = 0;
    int32_t factorCount = 0;
    std::vector<int32_t> gatherRow;
    std::vector<int32_t> gatherColumn;
    std::vector<int32_t> gatherOffsets;
    int32_t size = 0;
    int32_t sparseOps = 0;
    int32_t denseOps = 0;
    int32_t unprovenPivots = 0;
    std::vector<SparsePivotCheck> forwardPivots;
    std::vector<SparsePivotRow> pivotRows;
    std::vector<int32_t> updateA;
    std::vector<int32_t> updateC;
    std::vector<SparseBackRow> backRows;
    std::vector<int32_t> backTermSlot;
    std::vector<int32_t> backTermOut;
};

/**
 * Derive the interpreter records from the flat op stream, preserving scan
 * order: forward ops append to the current pivot/row, back-substitution ops
 * append to the current back row. Unknown opcodes are ignored exactly as the
 * interpreter's `default: break` ignores them.
 */
inline void buildSparseRecords(SparseSchedule& schedule) {
    schedule.forwardPivots.clear();
    schedule.pivotRows.clear();
    schedule.updateA.clear();
    schedule.updateC.clear();
    schedule.backRows.clear();
    schedule.backTermSlot.clear();
    schedule.backTermOut.clear();
    SparseSchedule& s = schedule;
    int32_t pivot = -1;
    int32_t row = -1;
    int32_t back = -1;
    const size_t numOps = s.ops.size() / 4;
    for (size_t i = 0; i < numOps; ++i) {
        const int32_t op = s.ops[i * 4];
        const int32_t a = s.ops[i * 4 + 1];
        const int32_t b = s.ops[i * 4 + 2];
        const int32_t c = s.ops[i * 4 + 3];
        switch (op) {
            case 6:
                s.forwardPivots.push_back(SparsePivotCheck());
                pivot = static_cast<int32_t>(s.forwardPivots.size()) - 1;
                s.forwardPivots[static_cast<size_t>(pivot)].checkSlot = a;
                s.forwardPivots[static_cast<size_t>(pivot)].rowBegin =
                    static_cast<int32_t>(s.pivotRows.size());
                s.forwardPivots[static_cast<size_t>(pivot)].rowEnd =
                    static_cast<int32_t>(s.pivotRows.size());
                row = -1;
                break;
            case 0:
                if (pivot < 0) break;
                s.pivotRows.push_back(SparsePivotRow());
                row = static_cast<int32_t>(s.pivotRows.size()) - 1;
                s.pivotRows[static_cast<size_t>(row)].factorSlot = a;
                s.pivotRows[static_cast<size_t>(row)].numSlot = b;
                s.pivotRows[static_cast<size_t>(row)].denSlot = c;
                s.pivotRows[static_cast<size_t>(row)].updateBegin =
                    static_cast<int32_t>(s.updateA.size());
                s.pivotRows[static_cast<size_t>(row)].updateEnd =
                    static_cast<int32_t>(s.updateA.size());
                s.forwardPivots[static_cast<size_t>(pivot)].rowEnd =
                    static_cast<int32_t>(s.pivotRows.size());
                break;
            case 1:
                if (row < 0) break;
                s.updateA.push_back(a);
                s.updateC.push_back(c);
                s.pivotRows[static_cast<size_t>(row)].updateEnd =
                    static_cast<int32_t>(s.updateA.size());
                break;
            case 2:
                if (row < 0) break;
                s.pivotRows[static_cast<size_t>(row)].rhsRow = a;
                s.pivotRows[static_cast<size_t>(row)].pivotRhsRow = c;
                row = -1;
                break;
            case 3:
                s.backRows.push_back(SparseBackRow());
                back = static_cast<int32_t>(s.backRows.size()) - 1;
                s.backRows[static_cast<size_t>(back)].rhsRow = a;
                s.backRows[static_cast<size_t>(back)].termBegin =
                    static_cast<int32_t>(s.backTermSlot.size());
                s.backRows[static_cast<size_t>(back)].termEnd =
                    static_cast<int32_t>(s.backTermSlot.size());
                break;
            case 4:
                if (back < 0) break;
                s.backTermSlot.push_back(a);
                s.backTermOut.push_back(b);
                s.backRows[static_cast<size_t>(back)].termEnd =
                    static_cast<int32_t>(s.backTermSlot.size());
                break;
            case 5:
                if (back < 0) break;
                s.backRows[static_cast<size_t>(back)].outRow = a;
                s.backRows[static_cast<size_t>(back)].divSlot = b;
                back = -1;
                break;
            default:
                break;
        }
    }
}

struct OperatingPointSeed {
    NodeId node = -1;
    double initialVolts = 0.0;
};

enum class BlockKind {
    Mna,
    Composed
};

/** A closed-vocabulary DSP primitive op (board-p3 row 4). */
struct PrimitiveOp {
    enum class Op {
        DelayTap,
        DelayTapFractional,
        DelayTapReverse,
        HoldLoop,
        DelayPush,
        Mix,
        FilterDcblock,
        Comb,
        Allpass,
        PitchShift,
        PitchTracker
    };
    enum class LengthMode {
        Capacity,
        Clock,
        Modulation,
        ClockLaw,
        Parameter,
        ClockedLine
    };
    struct Source {
        enum class Kind { Input, Const, Temp };
        Kind kind = Kind::Input;
        double value = 0.0;
        int32_t temp = 0;
    };
    struct Term {
        Source source;
        double gain = 0.0;
        /**
         * A knob sweeping this gain, read by position through its taper:
         * `min + fraction * (max - min)`, and `gain` unused. Absent is a fixed gain.
         */
        bool swept = false;
        std::string sweepControl;
        double sweepMin = 0.0;
        double sweepMax = 0.0;
    };

    Op op = Op::DelayTap;
    std::string line;
    LengthMode length = LengthMode::Capacity;
    Source input;
    std::vector<Term> terms;
    int32_t out = 0;
    int32_t index = 0;
    double decaySeconds = 0.0;
    /** A knob that sweeps a comb's decay (the BTDR-3's Depth pot): `decayMin` seconds at the
     *  control's taper fraction 0, `decayMax` at 1. Empty means fixed at `decaySeconds`. */
    std::string decayControl;
    double decayMin = 0.0;
    double decayMax = 0.0;
    double ratio = 1.0;
    /** Open-OX2 law constants carried by a `clock-law` length mode. */
    double clockLawROhms = 0.0;
    double clockLawCFarads = 0.0;
    double clockLawVddVolts = 0.0;
    double clockLawVthVolts = 0.0;
    double clockLawVfVolts = 0.0;
    double clockLawFloorVolts = 0.0;
    double clockLawStages = 0.0;
    /**
     * The clocked-line pin-current port and static law (`DelayLengthSpec`'s
     * `clocked-line` in the compiler's types).
     *
     * `clockedPinBlock` names the MNA block whose `dc-source` holds the chip's VCO
     * pin; `clockedPinRow` is that source's auxiliary branch-current row. The
     * engine resolves the block name to `clockedPinBlockIndex` once at prepare.
     */
    std::string clockedPinBlock;
    int32_t clockedPinRow = -1;
    int32_t clockedPinBlockIndex = -1;
    double clockedLineOffsetSeconds = 0.0;
    double clockedLineSecondsPerAmp = 0.0;
    /** `hold-loop`'s pedal, read like a swept gain; on at 0.5 or above. */
    std::string gateControl;
    double gateMin = 0.0;
    double gateMax = 1.0;
};

/**
 * One selectable program: the ops, the temporary the block publishes, and the delay
 * lines those ops address.
 *
 * Lines are per position because two modes need not share a buffer. Prepare
 * allocates every position's state, so selecting is an index change and never an
 * allocation -- switching modes on the audio thread must not touch the heap.
 */
struct ComposedPosition {
    std::string id;
    std::vector<PrimitiveOp> ops;
    int32_t out = 0;
    std::unordered_map<std::string, double> lineDelaySeconds;
    /**
     * Each line's cited floor: the shortest delay a `parameter` read may produce, so a
     * control sweeps min..max rather than 0..max. 0 reproduces the old reading exactly.
     */
    std::unordered_map<std::string, double> lineMinSeconds;
    /**
     * A line's own control, read directly (per line: a DD-5's DELAY and TEMPO positions read
     * different controls). `tapped` reads the interval between the control's last two presses
     * times `ratio`; otherwise `scanned`, the control's position through its taper.
     */
    struct LineSweep {
        std::string controlId;
        bool tapped = false;
        double ratio = 1.0;
    };
    std::unordered_map<std::string, LineSweep> lineSweep;
};

struct AudioInPort {
    std::string block;
    NodeId node = -1;
};

struct ParameterPort {
    std::string block;
    NodeId node = -1;
    double referenceVolts = 0.0;
};

/**
 * The pin that selects which program a composed block runs.
 *
 * Deliberately the same shape and the same reading as `ParameterPort`: one
 * mechanism for "a solved node voltage drives this block", used twice. A knob does
 * not reach the runtime, a pin does -- the panel control is wired to the chip
 * through the circuit, so the mode arrives as a node voltage the MNA already
 * solves.
 *
 * The fraction is `|volts| / referenceVolts` spread across the position count and
 * clamped, so a pin at or below 0 V selects the first program and one at or above
 * the reference selects the last.
 */
struct SelectorPort {
    std::string block;
    NodeId node = -1;
    double referenceVolts = 0.0;
};

/**
 * The router that turns a control's position into a running program.
 *
 * Models the thing that exists. On a DD-5 the MODE knob is an 11-detent pot whose
 * wiper reaches the CPU's analog input; the CPU quantizes that voltage and tells the
 * DSP which program to run. The CPU is a router.
 *
 * `routes` is dense and `positions` long: routes[detent] indexes `positions` on the
 * block, or -1 where the source declares no program for that detent. Dense so a
 * lookup is an array index rather than a search, because this runs every sample.
 */
struct ComposedRouter {
    /** The panel control this router reads. */
    std::string controlId;
    /**
     * The node carrying the selection, or absent where the control is **scanned** and the
     * engine reads its position directly.
     *
     * A node is the stronger claim and the default. Absent is for a control whose path to
     * the chip no source resolves: modelling that transport would be precision about the
     * wrong thing, since firmware quantizes the voltage by rules no dump exists for.
     */
    std::optional<SelectorPort> port;
    int32_t positions = 0;
    std::vector<int32_t> routes;
};

/**
 * The signal-rate `modulation` port (plan M3, mirrored in M4).
 *
 * The TS reference runtime reads this node every sample and scales the delay
 * length by `Vdc / V`; this console mirrors that branch exactly.
 */
struct ModulationPort {
    std::string block;
    NodeId node = -1;
    std::string steeredBy;
};

/**
 * The signal-rate `clock-law` port (CE-2 open-OX2 law, 2026-09-28).
 *
 * The slow diode's anode-side divider node, read every sample by a
 * `clock-law` length mode evaluating the relaxation equation. `steeredBy`
 * names the discharge transistor, for diagnostics.
 */
struct ClockLawPort {
    std::string block;
    NodeId node = -1;
    std::string steeredBy;
};

struct MacroClockControl {
    ControlId controlId;
    TaperKind taper = TaperKind::Linear;
    double ohmsAtControlMin = 0.0;
    double ohmsAtControlMax = 0.0;
    double farads = 0.0;
    double stages = 0.0;
    double formulaConstant = 0.0;
    double offsetSeconds = 0.0;
};

struct Block {
    BlockKind kind = BlockKind::Mna;
    std::string id;

    // MNA block fields
    int32_t nodeCount = 0;
    std::vector<NodeId> nodeIds;
    int32_t auxCount = 0;
    std::vector<Stamp> stamps;
    StampPartition stampPartition;
    std::optional<SparseSchedule> sparseSchedule;
    int32_t stateCount = 0;
    bool linear = false;
    bool controlFree = false;
    bool eliminate = false;
    std::optional<NodeId> inputNode;
    std::optional<NodeId> outputNode;
    std::vector<OperatingPointSeed> operatingPointSeeds;

    // Macro block fields
    std::string modelId;
    std::vector<std::string> inputs;
    std::vector<std::string> outputs;
    std::vector<std::string> controls;
    std::unordered_map<std::string, double> parameters;
    std::optional<AudioInPort> audioIn;
    bool audioOut = false;
    std::optional<ParameterPort> parameter;
    std::optional<ModulationPort> modulation;
    std::optional<ClockLawPort> clockLaw;
    std::optional<MacroClockControl> clockControl;

    // Composed block fields (board-p3 row 4): a data-driven primitive graph
    // executing under `modelId`, which still names the algorithm for
    // admission pricing and traceability.
    //
    // A composition carries one program per selectable position. A part that does
    // one thing has exactly one; a reprogrammable chip has one per mode, and
    // `selector` names the pin that chooses. This replaced a single ops/out/lines
    // triple on the block -- the single-program case is this one with size 1, not a
    // different shape.
    std::vector<ComposedPosition> positions;
    std::optional<ComposedRouter> router;
};

struct Control {
    ControlId id;
    TaperKind taper = TaperKind::Linear;
    /**
     * A declared measured table, winning over `taper` where non-empty. Empty on every
     * program whose source declares no table, which keeps those programs on the same
     * code path as before this field existed.
     */
    std::vector<TaperTablePoint> taperTable;
    /** Provenance for the table above: where its points were read. Never evaluated. */
    std::string taperTableSource;
    double defaultPosition = 0.5;
    std::optional<std::string> role;
    /** Derived by the compiler: a contact a chip times by its presses. */
    bool momentary = false;
    /** A controller latch: the control whose rising edge flips it. Empty for a panel control. */
    std::string latchToggledBy;
    /** The tap law this control's presses are read with (core 0.16.0); presses 0 means none. */
    int32_t tapPresses = 0;
    double tapTimeoutSeconds = 0.0;
    double tapDefaultSeconds = -1.0;
};

struct Ports {
    NodeId input = -1;
    NodeId output = -1;
};

struct CostPredictors {
    int32_t executedBlockCount = 0;
    int32_t stateCount = 0;
    struct SolvedBlock {
        std::string blockId;
        int32_t unknownCount = 0;
        bool linear = false;
    };
    std::vector<SolvedBlock> solvedBlocks;
    struct MacroBlock {
        std::string blockId;
        std::string modelId;
    };
    std::vector<MacroBlock> macroBlocks;
};

struct Program {
    int32_t formatVersion = 6;
    std::vector<std::string> requiredOperators;
    std::vector<std::string> requiredModels;
    CostPredictors costPredictors;
    std::vector<Block> blocks;
    std::vector<std::string> order;
    std::vector<Control> controls;
    /**
     * Where each output jack is read, for a program that declares two or more (`outputChannels`
     * on the compiled program). Empty for a one-output program, whose single output is the
     * block's `outputNode`.
     */
    struct OutputChannel {
        std::string blockId;
        int32_t row = -1;
    };
    std::vector<OutputChannel> outputChannels;
    Ports ports;
    std::string supplyReference;
    struct PortFullScaleVolts {
        std::optional<double> input;
        std::optional<double> output;
    } portFullScaleVolts;
    std::string stageCoverage;
    struct PortImpedanceOhms {
        std::optional<double> input;
        std::optional<double> output;
    } portImpedanceOhms;
};

} // namespace vessel_dsp::v2
