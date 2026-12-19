#include "v2/Engine.h"
#include "v2/ProgramJson.h"
#include "v2/Taper.h"
#include <algorithm>
#include <cmath>
#include <cstring>
#include <iostream>
#include <limits>
#include <optional>
#include <set>
#include <stdexcept>
#include <unordered_map>
#include <unordered_set>
#ifdef V2_PROFILE_TIMERS
#include <chrono>
#endif

namespace vessel_dsp::v2 {

/**
 * Weak empty kernel table. `scripts/generate-v2-kernels.ts` writes
 * `src/runtime/cpp/GeneratedKernels.cpp` with a strong definition; every build
 * that does not link that file (scratch harnesses, partial builds) keeps the
 * interpreter with no build-flag coupling.
 */
__attribute__((weak)) const V2GeneratedKernelEntry* v2GeneratedKernels(size_t* count) {
    if (count != nullptr) *count = 0;
    return nullptr;
}

namespace {

/**
 * Where one composed block's per-position state lives.
 *
 * A composed block holds independent delay lines, comb sections and pitch history
 * per selectable program, because two modes need not share a buffer and a switch
 * must not have to clear one. Mirrors `composedStateKey` in the TypeScript console
 * exactly; the two consoles have to agree sample for sample, so they agree on their
 * state layout too.
 */
inline std::string composedStateKey(const std::string& blockId, size_t position) {
    return blockId + "#" + std::to_string(position);
}


/**
 * FNV-1a over the schedule's shape and op stream. The generator
 * (`scripts/generate-v2-kernels.ts`) computes the identical hash, so a program
 * whose schedule does not match the kernel table's entry simply runs the
 * interpreter -- a stale kernel is unreachable by construction, not by trust.
 */
uint32_t scheduleFingerprint(const SparseSchedule& schedule) {
    uint32_t hash = 2166136261u;
    const auto mix = [&hash](int32_t value) {
        for (int shift = 0; shift < 32; shift += 8) {
            hash ^= static_cast<uint32_t>((value >> shift) & 0xFF);
            hash *= 16777619u;
        }
    };
    mix(schedule.size);
    mix(schedule.slots);
    mix(schedule.factorCount);
    for (const int32_t op : schedule.ops) mix(op);
    for (const int32_t row : schedule.gatherRow) mix(row);
    for (const int32_t column : schedule.gatherColumn) mix(column);
    return hash;
}

V2GeneratedKernelFn findGeneratedKernel(const SparseSchedule& schedule) {
    size_t count = 0;
    const V2GeneratedKernelEntry* entries = v2GeneratedKernels(&count);
    if (entries == nullptr || count == 0) return nullptr;
    const uint32_t fingerprint = scheduleFingerprint(schedule);
    size_t low = 0;
    size_t high = count;
    while (low < high) {
        const size_t mid = low + (high - low) / 2;
        if (entries[mid].fingerprint < fingerprint) {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    if (low < count && entries[low].fingerprint == fingerprint) {
        return entries[low].fn;
    }
    return nullptr;
}

/**
 * Value-aware re-pivot: threshold Markowitz over the schedule's own filled
 * pattern against the assembled operating-point matrix. Mirrors
 * `packages/compiler/src/sparse-schedule.ts` (`computeNumericRepivot`) op for
 * op and pivot for pivot -- ascending row/column scans with a strict key
 * comparison make the choice deterministic, so both consoles adopt the same
 * order. Returns `std::nullopt` when no candidate meets `tau` of its column's
 * remaining maximum, which leaves the caller to drop the block to dense exactly
 * as before.
 */
std::optional<SparseSchedule> computeNumericRepivot(
    const SparseSchedule& schedule,
    int32_t size,
    const std::vector<double>& matrix,
    double tau
) {
    if (size <= 0 || matrix.size() != static_cast<size_t>(size) * static_cast<size_t>(size)) {
        return std::nullopt;
    }
    std::vector<std::set<int32_t>> rows(static_cast<size_t>(size));
    std::vector<std::set<int32_t>> columns(static_cast<size_t>(size));
    for (size_t slot = 0; slot < schedule.gatherRow.size(); ++slot) {
        const int32_t row = schedule.gatherRow[slot];
        const int32_t column = schedule.gatherColumn[slot];
        if (row < 0 || row >= size || column < 0 || column >= size) return std::nullopt;
        rows[static_cast<size_t>(row)].insert(column);
        columns[static_cast<size_t>(column)].insert(row);
    }
    std::vector<double> working = matrix;
    std::vector<char> doneRow(static_cast<size_t>(size), 0);
    std::vector<char> doneColumn(static_cast<size_t>(size), 0);
    std::vector<std::pair<int32_t, int32_t>> pivots;
    pivots.reserve(static_cast<size_t>(size));
    for (int32_t step = 0; step < size; ++step) {
        int32_t bestRow = -1;
        int32_t bestColumn = -1;
        double bestKey = std::numeric_limits<double>::infinity();
        for (int32_t row = 0; row < size; ++row) {
            if (doneRow[static_cast<size_t>(row)] != 0) continue;
            int32_t rowCount = 0;
            for (const int32_t column : rows[static_cast<size_t>(row)]) {
                if (doneColumn[static_cast<size_t>(column)] == 0) ++rowCount;
            }
            if (rowCount == 0) continue;
            for (const int32_t column : rows[static_cast<size_t>(row)]) {
                if (doneColumn[static_cast<size_t>(column)] != 0) continue;
                int32_t columnCount = 0;
                double columnMax = 0.0;
                for (const int32_t other : columns[static_cast<size_t>(column)]) {
                    if (doneRow[static_cast<size_t>(other)] != 0) continue;
                    ++columnCount;
                    const double magnitude = std::abs(
                        working[static_cast<size_t>(other) * static_cast<size_t>(size) +
                                static_cast<size_t>(column)]
                    );
                    if (magnitude > columnMax) columnMax = magnitude;
                }
                const double value = std::abs(
                    working[static_cast<size_t>(row) * static_cast<size_t>(size) +
                            static_cast<size_t>(column)]
                );
                if (!(columnMax > 0.0) || value < tau * columnMax) continue;
                const double key = static_cast<double>(
                    (rowCount - 1) * (columnCount - 1) * 2 + (row == column ? 0 : 1)
                );
                if (key < bestKey) {
                    bestKey = key;
                    bestRow = row;
                    bestColumn = column;
                }
            }
        }
        if (bestRow < 0) return std::nullopt;
        const double pivotValue =
            working[static_cast<size_t>(bestRow) * static_cast<size_t>(size) +
                    static_cast<size_t>(bestColumn)];
        std::vector<int32_t> pivotRowSymbolic;
        for (const int32_t column : rows[static_cast<size_t>(bestRow)]) {
            if (doneColumn[static_cast<size_t>(column)] == 0 && column != bestColumn) {
                pivotRowSymbolic.push_back(column);
            }
        }
        std::vector<int32_t> pivotColumnSymbolic;
        for (const int32_t row : columns[static_cast<size_t>(bestColumn)]) {
            if (doneRow[static_cast<size_t>(row)] == 0 && row != bestRow) {
                pivotColumnSymbolic.push_back(row);
            }
        }
        for (const int32_t row : pivotColumnSymbolic) {
            for (const int32_t column : pivotRowSymbolic) {
                if (rows[static_cast<size_t>(row)].insert(column).second) {
                    columns[static_cast<size_t>(column)].insert(row);
                }
            }
        }
        for (const int32_t row : pivotColumnSymbolic) {
            double* target =
                working.data() + static_cast<size_t>(row) * static_cast<size_t>(size);
            const double* source =
                working.data() + static_cast<size_t>(bestRow) * static_cast<size_t>(size);
            const double factor = target[bestColumn] / pivotValue;
            if (factor != 0.0) {
                for (int32_t column = 0; column < size; ++column) {
                    if (doneColumn[static_cast<size_t>(column)] == 0 && column != bestColumn) {
                        target[column] -= factor * source[column];
                    }
                }
            }
            target[bestColumn] = 0.0;
        }
        pivots.emplace_back(bestRow, bestColumn);
        doneRow[static_cast<size_t>(bestRow)] = 1;
        doneColumn[static_cast<size_t>(bestColumn)] = 1;
    }
    if (static_cast<int32_t>(pivots.size()) != size) return std::nullopt;

    SparseSchedule out;
    out.size = size;
    std::unordered_map<int64_t, int32_t> slotOf;
    for (int32_t row = 0; row < size; ++row) {
        for (const int32_t column : rows[static_cast<size_t>(row)]) {
            slotOf[static_cast<int64_t>(row) * size + column] =
                static_cast<int32_t>(out.gatherRow.size());
            out.gatherRow.push_back(row);
            out.gatherColumn.push_back(column);
            out.gatherOffsets.push_back(row * size + column);
        }
    }
    out.slots = static_cast<int32_t>(out.gatherRow.size());
    const auto slot = [&slotOf, size](int32_t row, int32_t column) -> int32_t {
        const auto found = slotOf.find(static_cast<int64_t>(row) * size + column);
        if (found == slotOf.end()) {
            throw std::runtime_error("numeric re-pivot: missing slot");
        }
        return found->second;
    };
    std::vector<std::set<int32_t>> liveRows(static_cast<size_t>(size));
    std::vector<std::set<int32_t>> liveColumns(static_cast<size_t>(size));
    for (size_t slotIndex = 0; slotIndex < schedule.gatherRow.size(); ++slotIndex) {
        const int32_t row = schedule.gatherRow[slotIndex];
        const int32_t column = schedule.gatherColumn[slotIndex];
        liveRows[static_cast<size_t>(row)].insert(column);
        liveColumns[static_cast<size_t>(column)].insert(row);
    }
    std::vector<char> eliminatedRow(static_cast<size_t>(size), 0);
    std::vector<char> eliminatedColumn(static_cast<size_t>(size), 0);
    int32_t factorCount = 0;
    int32_t sparseOps = 0;
    const auto push = [&out](int32_t op, int32_t a, int32_t b, int32_t c) {
        out.ops.push_back(op);
        out.ops.push_back(a);
        out.ops.push_back(b);
        out.ops.push_back(c);
    };
    for (const auto& pivot : pivots) {
        push(6, slot(pivot.first, pivot.second), 0, 0);
        std::vector<int32_t> pivotRow;
        for (const int32_t column : liveRows[static_cast<size_t>(pivot.first)]) {
            if (eliminatedColumn[static_cast<size_t>(column)] == 0 && column != pivot.second) {
                pivotRow.push_back(column);
            }
        }
        std::vector<int32_t> pivotColumn;
        for (const int32_t row : liveColumns[static_cast<size_t>(pivot.second)]) {
            if (eliminatedRow[static_cast<size_t>(row)] == 0 && row != pivot.first) {
                pivotColumn.push_back(row);
            }
        }
        for (const int32_t row : pivotColumn) {
            const int32_t factor = factorCount;
            factorCount += 1;
            push(0, factor, slot(row, pivot.second), slot(pivot.first, pivot.second));
            for (const int32_t column : pivotRow) {
                if (liveRows[static_cast<size_t>(row)].insert(column).second) {
                    liveColumns[static_cast<size_t>(column)].insert(row);
                }
                push(1, slot(row, column), factor, slot(pivot.first, column));
                sparseOps += 1;
            }
            push(2, row, factor, pivot.first);
            sparseOps += 1;
        }
        eliminatedRow[static_cast<size_t>(pivot.first)] = 1;
        eliminatedColumn[static_cast<size_t>(pivot.second)] = 1;
    }
    for (int32_t step = static_cast<int32_t>(pivots.size()) - 1; step >= 0; --step) {
        const auto& pivot = pivots[static_cast<size_t>(step)];
        push(3, pivot.first, 0, 0);
        for (int32_t later = step + 1; later < static_cast<int32_t>(pivots.size()); ++later) {
            const int32_t column = pivots[static_cast<size_t>(later)].second;
            if (liveRows[static_cast<size_t>(pivot.first)].count(column) != 0) {
                push(4, slot(pivot.first, column), column, 0);
                sparseOps += 1;
            }
        }
        push(5, pivot.second, slot(pivot.first, pivot.second), 0);
    }
    out.factorCount = factorCount;
    out.sparseOps = sparseOps;
    out.denseOps = (size * size * size - size) / 3;
    out.unprovenPivots = 0;
    buildSparseRecords(out);
    return out;
}

constexpr double GMIN_SIEMENS = 1e-12;
constexpr double GMIN_STEPPING_START_SIEMENS = 1e-2;
constexpr double GMIN_STEPPING_RATIO = 10.0;
constexpr double SOURCE_STEPPING_MIN_STEP_SIZE = 1e-6;
constexpr int32_t SOURCE_STEPPING_MAX_FAILURES = 50;
constexpr double DC_INDUCTOR_SHORT_OHMS = 1e-2;
// The gain-bandwidth product of an op-amp section whose stamp states none (`gainBandwidthHz: null`).
// Every op-amp ran this before the stamp carried the field, so a null section renders as it always did.
// Mirrors reference-runtime.ts `OPAMP_DEFAULT_GAIN_BANDWIDTH_HZ`.
constexpr double OPAMP_DEFAULT_GAIN_BANDWIDTH_HZ = 1e6;
constexpr double OPAMP_MAX_DIFFERENTIAL_STEP = 4.0;
constexpr double OPAMP_SATURATION_BAND = 8.0;
constexpr double OPAMP_DIFFERENTIAL_BAND = 12.0;
// Mirrors reference-runtime.ts `OPAMP_FOLD_STREAK`: consecutive limited iterations with an op-amp's
// cap within an eighth of a linear width before the solve reseeds it on its other rail.
constexpr int32_t OPAMP_FOLD_STREAK = 6;
constexpr double JUNCTION_EXPONENT_LIMIT = 60.0;
constexpr double ZENER_TEST_CURRENT_AMPS = 5e-3;
constexpr double MIN_STAMP_OHMS = 1e-6;
constexpr double SPRING_DISPERSION_COEFFICIENT = 0.6;
constexpr int32_t SCHEDULE_OP_WIDTH = 4;
constexpr double SCHEDULE_PIVOT_FLOOR = 1e-18;
constexpr int32_t SCHEDULE_CONSECUTIVE_FALLBACK_LIMIT = 64;
// Comparison tolerance for `settlePivotOrders()`. Same value, same metric and
// same drop semantics as `ReferenceRuntime`'s `SCHEDULE_VALIDATION_TOL` --
// keep the two identical. See its comment for why the tolerance sits here.
constexpr double SCHEDULE_VALIDATION_TOL = 1e-3;
// Threshold for the numeric re-pivot's Markowitz filter, same value as
// `NUMERIC_REPIVOT_TAU` in `packages/compiler/src/sparse-schedule.ts`.
constexpr double NUMERIC_REPIVOT_TAU = 1e-3;
// Audio-agreement bar, improvement ratio and fill-growth ceiling for adopting
// a value-aware order over a validating shipped one. Same values and same
// predicate (`shouldRefinePivotOrder`) as `ReferenceRuntime` -- keep the two
// identical. See its comment for the measured basis.
constexpr double SCHEDULE_REFINEMENT_BAR = 1e-9;
constexpr double SCHEDULE_REFINEMENT_RATIO = 10.0;
constexpr double SCHEDULE_REFINEMENT_MAX_COST_GROWTH = 1.1;
// Marginal-validation line: a shipped order replaying worse than this
// validates by less than an order of magnitude, so the bar-clean candidate is
// adopted for correctness without consulting fill cost. Same value and same
// predicate as `ReferenceRuntime` -- keep the two identical.
constexpr double SCHEDULE_MARGINAL_DISAGREEMENT =
    SCHEDULE_VALIDATION_TOL / SCHEDULE_REFINEMENT_RATIO;

inline bool shouldRefinePivotOrder(
    double shippedDisagreement,
    double candidateDisagreement,
    double shippedOps,
    double shippedSlots,
    double candidateOps,
    double candidateSlots
) {
    if (!std::isfinite(shippedDisagreement) || !std::isfinite(candidateDisagreement)) {
        return false;
    }
    return shippedDisagreement > SCHEDULE_REFINEMENT_BAR &&
        candidateDisagreement <= SCHEDULE_REFINEMENT_BAR &&
        candidateDisagreement < shippedDisagreement / SCHEDULE_REFINEMENT_RATIO &&
        (shippedDisagreement > SCHEDULE_MARGINAL_DISAGREEMENT ||
            (candidateOps <= SCHEDULE_REFINEMENT_MAX_COST_GROWTH * shippedOps &&
                candidateSlots <= SCHEDULE_REFINEMENT_MAX_COST_GROWTH * shippedSlots));
}
constexpr uint64_t HISTORY_KEY_BASE = 8192ULL;
constexpr double NEWTON_RELATIVE_TOLERANCE = 1e-3;
constexpr double NEWTON_VOLTAGE_TOLERANCE = 1e-6;

inline bool isAllFinite(const double* data, int32_t size) {
    for (int32_t i = 0; i < size; ++i) {
        if (!std::isfinite(data[i])) return false;
    }
    return true;
}

inline bool isAllFinite(const std::vector<double>& v) {
    return isAllFinite(v.data(), static_cast<int32_t>(v.size()));
}

constexpr double REVERB_COMB_SECONDS[4] = {
    1557.0 / 44100.0,
    1617.0 / 44100.0,
    1491.0 / 44100.0,
    1422.0 / 44100.0
};
constexpr double REVERB_ALLPASS_SECONDS[2] = {
    225.0 / 44100.0,
    556.0 / 44100.0
};
constexpr double REVERB_ALLPASS_GAIN = 0.7;
// Corner of a reverb tank's input coupling, in hertz. A modelling choice: the
// datasheet gives decay, gain, impedances and a pinout, not an input coupling
// capacitor. A 5 V brick cannot carry a steady DC level into its delay memory,
// where this model's combs would multiply it by 1 / (1 - gain) (about 68x at
// the datasheet's 2.5 s decay). 5 Hz is the spring tank's own drive-coupling
// corner; it costs 0.016 dB at 82 Hz. The corner is not what removes the
// start-up step -- each comb primes its coupling from the first sample (see
// ComposedComb::primed). See REVERB_DC_BLOCK_HZ in the TS console -- both
// consoles carry this number together.
constexpr double REVERB_DC_BLOCK_HZ = 5.0;
// Pitch resampling window (row 5): 4096 samples of history, wraps of 2048.
// Covers fundamentals down to ~23 Hz at ratio 0.5 with margin; the wrap
// cadence is the documented discontinuity, not a tunable.
constexpr int32_t PITCH_HISTORY = 4096;
constexpr int32_t PITCH_WINDOW = 2048;
// Pitch tracking window and hop (row 6): lags 20..1024 span 46.9 Hz..2.4 kHz.
constexpr int32_t TRACK_WINDOW = 2048;
constexpr int32_t TRACK_HOP = 256;
constexpr int32_t TRACK_MIN_LAG = 20;
constexpr int32_t TRACK_MAX_LAG = 1024;
constexpr double TRACK_SILENCE_ENERGY = 1e-12;

inline double reverbCombGain(double delaySeconds, double decaySeconds) {
    if (!(decaySeconds > 0.0) || !(delaySeconds > 0.0)) {
        return 0.0;
    }
    return std::min(0.999, std::pow(10.0, (-3.0 * delaySeconds) / decaySeconds));
}

// Fundamental by YIN difference with cumulative-mean normalization and
// first dip below threshold (row 6), mirroring trackPitchFundamental in
// the TS runtime term for term: flat input reads 0, not a guess.
inline double trackPitchFundamental(const std::vector<double>& window, double sampleRate) {
    double peak = -std::numeric_limits<double>::infinity();
    double trough = std::numeric_limits<double>::infinity();
    for (double sample : window) {
        if (sample > peak) peak = sample;
        if (sample < trough) trough = sample;
    }
    if (!(peak - trough > 1e-9)) {
        return 0.0;
    }
    double energy = 0.0;
    for (double sample : window) {
        energy += sample * sample;
    }
    if (!(energy > TRACK_SILENCE_ENERGY)) {
        return 0.0;
    }
    int32_t maxLag = std::min<int32_t>(TRACK_MAX_LAG, static_cast<int32_t>(window.size()) / 2);
    auto difference = [&](int32_t lag) -> double {
        double sum = 0.0;
        for (size_t index = static_cast<size_t>(lag); index < window.size(); ++index) {
            double delta = window[index] - window[index - static_cast<size_t>(lag)];
            sum += delta * delta;
        }
        return sum;
    };
    double running = 0.0;
    int32_t bestLag = -1;
    for (int32_t lag = TRACK_MIN_LAG; lag <= maxLag; ++lag) {
        double d = difference(lag);
        running += d;
        double normalized = (d * static_cast<double>(lag)) / running;
        if (normalized < 0.1) {
            bestLag = lag;
            break;
        }
    }
    if (bestLag == -1) {
        return 0.0;
    }
    double refined = static_cast<double>(bestLag);
    if (bestLag > TRACK_MIN_LAG && bestLag < maxLag) {
        double previous = difference(bestLag - 1);
        double center = difference(bestLag);
        double next = difference(bestLag + 1);
        double denominator = previous - 2.0 * center + next;
        if (denominator > 0.0) {
            refined = static_cast<double>(bestLag) + (0.5 * (previous - next)) / denominator;
        }
    }
    if (!(refined > 0.0)) {
        return 0.0;
    }
    return sampleRate / refined;
}

static const std::unordered_set<std::string> SUPPORTED_OPERATORS = {
    "spring-reverb",
    "conductance",
    "controlled-conductance",
    "controlled-resistance",
    "capacitor",
    "inductor",
    "diode",
    "switch",
    "selector",
    "dc-source",
    "ac-source",
    "bjt",
    "fet",
    "triode",
    "pentode",
    "tube-diode",
    "transformer",
    "input-source",
    "ideal-opamp",
    "macro-audio-source",
    "vccs",
    "optocoupler",
    "logic-divider",
    "d-flip-flop",
    "shift-register",
    "analog-switch",
    "ota",
    "compandor",
    "linear-vca",
    "dbx-vca",
    "clock-driver",
    "comparator",
    "phase-locked-loop",
    "timer-555"
};

static const std::unordered_set<std::string> SUPPORTED_MODELS = {
    "bucket-brigade-delay-line",
    "digital-delay-line",
    "digital-reverb-module",
    "pitch-shift",
    "pitch-tracker"
};

inline double clamp(double value, double low, double high) {
    return std::min(high, std::max(low, value));
}

/** PolyBLEP at a unit-step discontinuity; mirrors `polyBlep` in reference-runtime.ts. */
inline double polyBlep(double t, double dt) {
    if (!(dt > 0.0)) return 0.0;
    if (t < dt) {
        const double x = t / dt;
        return x + x - x * x - 1.0;
    }
    if (t > 1.0 - dt) {
        const double x = (t - 1.0) / dt;
        return x * x + x + x + 1.0;
    }
    return 0.0;
}

/**
 * The CD4046B VCO output as a 0..1 level: square on the accumulated phase, band-limited
 * with polyBLEP at phase 0 and 0.5. Mirrors `phaseLockedLoopVcoLevel` in
 * reference-runtime.ts; an edge between two 48 kHz samples lands at its sub-sample time.
 */
inline double phaseLockedLoopVcoLevel(double phase, double increment) {
    double square = (phase < 0.5) ? 1.0 : -1.0;
    if (increment > 1e-12 && increment < 0.5) {
        square += polyBlep(phase, increment);
        square -= polyBlep(std::fmod(phase + 0.5, 1.0), increment);
    }
    return clamp(0.5 + 0.5 * square, 0.0, 1.0);
}

constexpr double kTriodeGridCutoffThresholdVolts = -3.0;
constexpr double kTriodeGridStepVolts = 5.0;
constexpr double kTriodeGridStepDownVolts = 40.0;
constexpr double kTriodePlateStepVolts = 40.0;

// Mirrors MODULATION_SCALE_MIN/MAX and MODULATION_DC_SECONDS in
// src/runtime/reference-runtime.ts. These three numbers are the contract between the two
// consoles: the TS side is the oracle and any divergence here shows up directly as a parity
// failure, so they are duplicated deliberately rather than derived.
constexpr double kModulationScaleMin = 0.5;
constexpr double kModulationScaleMax = 2.0;
constexpr double kModulationDcSeconds = 10.0;

// Under-relaxation engages on evidence of oscillation -- `delta` failing to fall twice running
// -- and no earlier than iteration 8, latched for the rest of the solve. Mirrors the TS
// reference exactly; see its comment for the measurements behind both conditions.
constexpr int32_t kNewtonNonContractingLimit = 2;
constexpr int32_t kNewtonRelaxationEarliestIteration = 8;
constexpr double kNewtonRelaxationFactor = 0.5;

// **Time-step cut (the SPICE remedy for a time point Newton cannot solve).** A direct solve
// that fails is retried with the sample subdivided in halves, recursively, each sub-step
// solving the same equations with its own `dt` and its own companion stamps. Halving is the
// standard timestep reduction (SPICE3 `CKTstep` and LTspice both halve a failed timestep);
// the ladder is bounded two ways so a pathological sample cannot spend unbounded work:
// at most 10 levels (a 1024-way split, `dt` = 47 ns at 48 kHz, below any audio-resolution
// timescale) and at most 8x the direct solve's iteration budget in total.
constexpr int32_t kTimeStepCutMaxDepth = 10;
constexpr int32_t kTimeStepCutBudgetFactor = 8;
// **The rescue's budget: the same cap as the direct solve, and no more.**
//
// The rescue is not a search: it is one more solve of the same problem from a different start, so
// it gets the budget every other solve of that problem gets -- `options_.maxNewtonIterations`. A
// sample's worst case is therefore two solves (2 x 1024 at the player's cap, about 9 ms at the
// ~4.3 us per iteration measured on this board) and no rescue can outspend the attempt it
// replaces by more than the attempt itself. There is no measured case for a larger factor:
// on this board 392 of 511 rescues (tone) and 34 of 70 (silence) need fewer than 100 iterations.
constexpr int32_t kRescueBudgetFactor = 1;
// Prototype switch: 0 none, 1 time-step cut, 2 gmin ramp, 3 both.
constexpr int32_t kRescueMode = 0;
// **Pseudo-transient continuation (PTC) rescue.** F(x) + D (x - x_k) / h = 0 with D the
// Jacobian's own row magnitude |A_ii| and h a dimensionless pseudo-time factor; h grows by
// switched evolution relaxation h <- h * |F_prev| / |F_now| (Mulder & van Leer 1985) from
// h = 1, i.e. the first pseudo-step is damped to one linearisation step, and stops when the
// augmentation is a fraction kPtcNegligible of the diagonal (plain Newton after that).
constexpr double kPtcInitialH = 1.0;
constexpr double kPtcMaxH = 1e12;
constexpr double kPtcNegligible = 1e-12;
constexpr int32_t kPtcOuterSteps = 60;
constexpr int32_t kPtcInnerSteps = 3;
constexpr double kPtcSweepH = 1.0; // sweep knob: initial h (1.0 is the documented default)
constexpr bool kPtcFreeNewton = true;
constexpr bool kFreeGate = true;
constexpr bool kFreeDrain = true;
constexpr bool kFreeDamp = true;
constexpr double kFoldRetryTriodeFraction = 0.1;



inline double limitTriodeStep(double next, double previous, double maxStep) {
    double delta = next - previous;
    return std::abs(delta) <= maxStep
        ? next
        : previous + (delta > 0.0 ? 1.0 : -1.0) * maxStep;
}

inline double limitTriodeGridStep(double next, double previous) {
    return limitTriodeStep(next, previous, kTriodeGridStepVolts);
}

inline double limitJunctionCore(
    double next,
    double previous,
    double thermalVoltage,
    double saturationCurrent,
    double critical,
    double seriesResistance,
    // Transient-only gate for the downward branch below: true only in a DC
    // operating-point pass (gmin/source-stepping continuations included),
    // where the branch must not run -- see the branch's own comment. Every
    // caller passes its own pass's flag explicitly.
    bool dc
) {
    if (seriesResistance > 1e-6 && previous > 0.0) {
        double criticalTerminal = critical + thermalVoltage / M_SQRT2;
        if (next > criticalTerminal && std::abs(next - previous) > 2.0 * thermalVoltage) {
            double iPrev = saturationCurrent * std::exp(std::min(previous / thermalVoltage, 40.0));
            double rJunction = thermalVoltage / std::max(1e-12, iPrev);
            double linearFrac = seriesResistance / (seriesResistance + rJunction);
            double step = next - previous;
            double junctionStep =
                1.0 + (step * (1.0 - linearFrac)) / thermalVoltage > 0.0
                    ? thermalVoltage * std::log(1.0 + (step * (1.0 - linearFrac)) / thermalVoltage)
                    : thermalVoltage * 2.0;
            return previous + junctionStep + step * linearFrac;
        }
    }
    if (next > critical && std::abs(next - previous) > 2.0 * thermalVoltage) {
        if (previous > 0.0) {
            double arg = 1.0 + (next - previous) / thermalVoltage;
            return arg > 0.0 ? previous + thermalVoltage * std::log(arg) : critical;
        }
        return critical;
    }
    // Downward step from above the root: Newton in the voltage domain walks down an
    // exponential about one n*Vt per iteration when the previous iterate sits above
    // the root, so a junction thrown down (e.g. a clamp diode after a PNP cuts off)
    // costs ~10 iterations to descend. This branch is Newton in the log domain:
    // taking the rest of the circuit's current as constant over the step, the
    // downward jump is taken in one log step instead of walking it down.
    // Mirrors `reference-runtime.ts`'s `limitJunction`; both consoles must carry
    // identical thresholds or their iteration counts diverge.
    // **Transient only (`!dc`).** In a DC operating-point pass this branch
    // changed the Newton trajectory enough to land keeley-4-knob-compressor
    // on a different converged DC operating point (node voltages up to
    // 5.9 V apart, measured Phase B), colouring its whole startup. The DC
    // walk keeps the unmodified limiter exactly; the log step runs only in
    // transient passes. Both consoles carry the identical gate.
    if (!dc && previous > 4.0 * thermalVoltage && next < previous - 0.3 * thermalVoltage && next > 0.0) {
        double delta = (previous - next) / thermalVoltage;
        if (delta < 0.999) {
            double cand = previous + thermalVoltage * std::log(1.0 - delta);
            return std::max(cand, previous - 12.0 * thermalVoltage);
        }
    }
    // Damp a crossing into reverse only when the junction it left was actually conducting.
    // Mirrors `reference-runtime.ts`'s `limitJunction`; see its comment for the measurement --
    // `mxr-carbon-copy` reached here with `previous = 6.66e-16`, was moved 0.37 nanovolts, and
    // had the whole iterate flagged limited, which the convergence rule bars by construction.
    // One thermal voltage is the line because below it there is no forward excursion to walk
    // back. Both consoles must carry the same threshold or their iteration counts diverge.
    if (next < 0.0 && previous > thermalVoltage) {
        double arg = -1.0 + next / thermalVoltage;
        return arg < 0.0 ? -thermalVoltage * std::log(-arg) : -thermalVoltage;
    }
    return next;
}

// The phase A downward log step, for a FET's gate softplus junction. Mirrors
// `reference-runtime.ts`'s `limitGateJunctionDownward` exactly (same comment
// there): previous within 3*scale of the onset, downward step over 0.3*scale,
// delta capped at 0.999 (a softplus Newton step from above is
// scale*softplus(x)/sigmoid(x), about 1.4*scale at the knee, so real walk
// steps pass delta = 1 where ln(1-delta) does not exist), clipped at
// previous - 12*scale. Applied only to the voltage the gate-junction stamp
// evaluates at, never to the vgs the channel law uses. Both consoles must
// carry identical thresholds or their iteration counts diverge. Transient
// only, like the junction branch above: `dc` (an operating-point pass)
// returns `next` untouched.
inline double limitGateJunctionDownward(
    double next,
    double previous,
    double onset,
    double scale,
    bool dc
) {
    if (!dc && previous > onset - 3.0 * scale && previous < onset + 3.0 * scale && next < previous - 0.3 * scale) {
        double delta = (previous - next) / scale;
        double capped = std::min(delta, 0.999);
        double cand = previous + scale * std::log(1.0 - capped);
        return std::max(cand, previous - 12.0 * scale);
    }
    return next;
}

inline double limitJunction(
    double next,
    double previous,
    double thermalVoltage,
    double saturationCurrent,
    double seriesResistance,
    bool dc
) {
    double critical = thermalVoltage * std::log(thermalVoltage / (M_SQRT2 * saturationCurrent));
    return limitJunctionCore(next, previous, thermalVoltage, saturationCurrent, critical, seriesResistance, dc);
}

inline double lambertW0(double z) {
    if (z <= 0.0) return 0.0;
    if (z < 1e-6) {
        return z * (1.0 - z);
    }
    double w;
    if (z < M_E) {
        w = (z * (1.0 + 1.2 * z)) / (1.0 + 2.2 * z + 0.8 * z * z);
    } else {
        double lnZ = std::log(z);
        double lnLnZ = std::log(lnZ);
        w = lnZ - lnLnZ + lnLnZ / lnZ;
    }
    for (int i = 0; i < 3; i++) {
        double eW = std::exp(w);
        double f = w * eW - z;
        double fp = eW * (w + 1.0);
        double fpp = eW * (w + 2.0);
        double delta = f / (fp - (f * fpp) / (2.0 * fp));
        w -= delta;
        if (std::abs(delta) < 1e-13 * (w + 1.0)) break;
    }
    return w;
}

inline double lambertW0FromLogZ(double logZ) {
    if (logZ < -15.0) {
        double z = std::exp(logZ);
        return z * (1.0 - z);
    }
    if (logZ < 1.0) {
        return lambertW0(std::exp(logZ));
    }
    double lnLnZ = std::log(logZ);
    double w = logZ - lnLnZ + lnLnZ / logZ;
    for (int i = 0; i < 3; i++) {
        double lnW = std::log(w);
        double g = w + lnW - logZ;
        double gp = 1.0 + 1.0 / w;
        double gpp = -1.0 / (w * w);
        double delta = g / (gp - (g * gpp) / (2.0 * gp));
        w -= delta;
        if (std::abs(delta) < 1e-13 * w) break;
    }
    return w;
}

inline double limitFetGate(double next, double previous, double threshold) {
    double highStep = std::abs(2.0 * (previous - threshold)) + 2.0;
    double lowStep = highStep / 2.0 + 2.0;
    double strongOn = threshold + 3.5;
    double delta = next - previous;

    if (previous >= threshold) {
        if (previous >= strongOn) {
            if (delta <= 0.0) {
                return next >= strongOn
                    ? (-delta > lowStep ? previous - lowStep : next)
                    : std::max(next, threshold + 2.0);
            }
            return delta >= highStep ? previous + highStep : next;
        }
        return delta <= 0.0
            ? std::max(next, threshold - 0.5)
            : std::min(next, threshold + 4.0);
    }
    if (delta <= 0.0) {
        return -delta > highStep ? previous - highStep : next;
    }
    double justOn = threshold + 0.5;
    return next <= justOn
        ? (delta > lowStep ? previous + lowStep : next)
        : justOn;
}

inline double limitFetDrain(double next, double previous) {
    if (previous >= 3.5) {
        return next > previous
            ? std::min(next, 3.0 * previous + 2.0)
            : (next < 3.5 ? std::max(next, 2.0) : next);
    }
    return next > previous ? std::min(next, 4.0) : std::max(next, -0.5);
}

inline double opAmpHalfSwing(double railHigh, double railLow) {
    return std::max((railHigh - railLow) / 2.0, 1e-9);
}

// The product an op-amp stamp runs on: its own, else the class default.
inline double opAmpGainBandwidthHz(const Stamp& stamp) {
    return stamp.gainBandwidthHz.value_or(OPAMP_DEFAULT_GAIN_BANDWIDTH_HZ);
}

// The op-amp's input offset voltage: the stamp's own, 0.0 when none. Every use branches on `== 0.0`
// rather than adding it, so a section without an offset runs the exact arithmetic it always did.
// Mirrors reference-runtime.ts `opAmpOffsetVolts`.
inline double opAmpOffsetVolts(const Stamp& stamp) {
    return stamp.inputOffsetVolts;
}

inline double opAmpPoleAlpha(double openLoopGain, double gainBandwidthHz, double dt, double sampleRate) {
    double poleHz = gainBandwidthHz / openLoopGain;
    if (sampleRate <= 0.0 || !std::isfinite(poleHz) || poleHz <= 0.0 || poleHz >= sampleRate / 2.0) {
        return 1.0;
    }
    double tau = 1.0 / (2.0 * M_PI * poleHz);
    return dt / (dt + tau);
}

// Anti-windup bound for the op-amp pole's raw state, in units of halfSwing.
// Matches the TypeScript runtime's `boundOpAmpRaw` and the deck emitter's B-source clamp.
// See `docs/troubleshootings/pole-state-makes-a-saturated-opamp-row-signal-independent.md`.
inline double boundOpAmpRaw(double raw, double halfSwing) {
    double limit = OPAMP_SATURATION_BAND * halfSwing;
    return std::min(limit, std::max(-limit, raw));
}

// Exact-formula tanh through one exp: 1 - 2/(1 + exp(2x)).
// Matches std::tanh to ~3e-16 over the audio band; the large-|x| guard returns exactly ±1
// where exp(2x) would overflow (x beyond ±354). Board-p2 row 15 commit B: the per-call
// tanh sites (op-amp shape, OTA) evaluate this instead of a libm tanh. Not an approximation:
// it is the same function, one rounding apart at most. Mirrored in reference-runtime.ts.
inline double tanhOneExp(double x) {
    if (x > 354.0) return 1.0;
    if (x < -354.0) return -1.0;
    double e = std::exp(2.0 * x);
    return 1.0 - 2.0 / (1.0 + e);
}

inline void stampConductance(double* matrix, int32_t size, int32_t a, int32_t b, double g) {
    matrix[a * size + a] += g;
    matrix[b * size + b] += g;
    matrix[a * size + b] -= g;
    matrix[b * size + a] -= g;
}

// Board-p2 row 22 (exact-levers), lever B: one pass for the convergence check.
// checkConvergenceAndMaxDelta and worstDifferenceIndex (and, on the eliminated
// and unconverged paths, maxAbsDifference plus withinTolerance) walked the same
// unknowns twice on every Newton iteration. This evaluates the identical
// expressions in the identical order per element -- ties and NaN handling
// identical (first index wins via strict >, a NaN diff fails neither the max
// nor the tolerance comparison, a NaN ratio never leads), with the same
// division per element so the same index wins.
// INSTRUMENTATION (not for a commit): per-iteration record of a direct attempt.
inline bool convergencePass(const double* next, const double* prev, int32_t size, double& maxDelta, int32_t& worstIndex, bool* nonFinite = nullptr) {
    bool converged = true;
    bool anyNonFinite = false;
    double maxD = 0.0;
    int32_t worstIdx = -1;
    double worstRatio = -1.0;
    for (int32_t i = 0; i < size; ++i) {
        double a = next[i];
        double b = prev[i];
        if (!std::isfinite(a)) anyNonFinite = true;
        double absA = std::abs(a);
        double absB = std::abs(b);
        double diff = std::abs(a - b);
        if (diff > maxD) maxD = diff;
        double allowance = NEWTON_RELATIVE_TOLERANCE * std::max(absA, absB) + NEWTON_VOLTAGE_TOLERANCE;
        if (diff > allowance) {
            converged = false;
        }
        double ratio = diff / allowance;
        if (ratio > worstRatio) {
            worstRatio = ratio;
            worstIdx = i;
        }
    }
    maxDelta = maxD;
    worstIndex = worstIdx;
    if (nonFinite != nullptr) *nonFinite = anyNonFinite;
    return converged;
}

inline void solveDense(double* matrix, double* rhs, int32_t size, int32_t* rowOrder, double* out) {
    for (int32_t i = 0; i < size; ++i) rowOrder[i] = i;

    for (int32_t col = 0; col < size; ++col) {
        int32_t pivot = col;
        double maxVal = std::abs(matrix[rowOrder[col] * size + col]);
        for (int32_t row = col + 1; row < size; ++row) {
            double v = std::abs(matrix[rowOrder[row] * size + col]);
            if (v > maxVal) {
                maxVal = v;
                pivot = row;
            }
        }
        if (maxVal < 1e-18) {
            continue;
        }
        if (pivot != col) {
            std::swap(rowOrder[col], rowOrder[pivot]);
            std::swap(rhs[col], rhs[pivot]);
        }
        int32_t pivotRow = rowOrder[col];
        double pivotValue = matrix[pivotRow * size + col];
        const double* __restrict pivotPtr = &matrix[pivotRow * size];
        for (int32_t row = col + 1; row < size; ++row) {
            int32_t currRow = rowOrder[row];
            double factor = matrix[currRow * size + col] / pivotValue;
            if (factor == 0.0) continue;
            double* __restrict currPtr = &matrix[currRow * size];
            for (int32_t inner = col; inner < size; ++inner) {
                currPtr[inner] -= factor * pivotPtr[inner];
            }
            rhs[row] -= factor * rhs[col];
        }
    }

    for (int32_t row = size - 1; row >= 0; --row) {
        int32_t currRow = rowOrder[row];
        double diag = matrix[currRow * size + row];
        if (std::abs(diag) < 1e-18) {
            out[row] = 0.0;
            continue;
        }
        double sum = rhs[row];
        const double* __restrict currPtr = &matrix[currRow * size];
        for (int32_t col = row + 1; col < size; ++col) {
            sum -= currPtr[col] * out[col];
        }
        out[row] = sum / diag;
    }
}

inline void factorLU(double* matrix, int32_t size, int32_t* permutation) {
    for (int32_t i = 0; i < size; ++i) permutation[i] = i;

    for (int32_t col = 0; col < size; ++col) {
        int32_t pivot = col;
        double maxVal = std::abs(matrix[col * size + col]);
        for (int32_t row = col + 1; row < size; ++row) {
            double v = std::abs(matrix[row * size + col]);
            if (v > maxVal) {
                maxVal = v;
                pivot = row;
            }
        }
        if (pivot != col) {
            for (int32_t k = 0; k < size; ++k) {
                std::swap(matrix[col * size + k], matrix[pivot * size + k]);
            }
            std::swap(permutation[col], permutation[pivot]);
        }
        double pivotValue = matrix[col * size + col];
        if (std::abs(pivotValue) < 1e-18) {
            continue;
        }
        for (int32_t row = col + 1; row < size; ++row) {
            double factor = matrix[row * size + col] / pivotValue;
            matrix[row * size + col] = factor;
            if (factor == 0.0) continue;
            for (int32_t inner = col + 1; inner < size; ++inner) {
                matrix[row * size + inner] -= factor * matrix[col * size + inner];
            }
        }
    }
}

inline void solveLU(const double* factored, int32_t size, const int32_t* permutation, const double* rhs, double* out) {
    for (int32_t i = 0; i < size; ++i) {
        out[i] = rhs[permutation[i]];
    }
    // Forward substitution
    for (int32_t i = 0; i < size; ++i) {
        double sum = out[i];
        for (int32_t col = 0; col < i; ++col) {
            sum -= factored[i * size + col] * out[col];
        }
        out[i] = sum;
    }
    // Back substitution
    for (int32_t i = size - 1; i >= 0; --i) {
        double sum = out[i];
        for (int32_t col = i + 1; col < size; ++col) {
            sum -= factored[i * size + col] * out[col];
        }
        double diag = factored[i * size + i];
        out[i] = (std::abs(diag) < 1e-18) ? 0.0 : sum / diag;
    }
}

inline bool runSparseSchedulePreGathered(
    const SparseSchedule& schedule,
    double* __restrict values,
    double* __restrict scratchRhs,
    double* __restrict factors,
    double* __restrict out
) {
    const int32_t* __restrict updA = schedule.updateA.data();
    const int32_t* __restrict updC = schedule.updateC.data();
    const int32_t* __restrict termSlot = schedule.backTermSlot.data();
    const int32_t* __restrict termOut = schedule.backTermOut.data();
    for (const SparsePivotCheck& pivot : schedule.forwardPivots) {
        if (__builtin_expect(std::abs(values[pivot.checkSlot]) < SCHEDULE_PIVOT_FLOOR, 0)) {
            return false;
        }
        for (int32_t r = pivot.rowBegin; r < pivot.rowEnd; ++r) {
            const SparsePivotRow& row = schedule.pivotRows[static_cast<size_t>(r)];
            const double f = values[row.numSlot] / values[row.denSlot];
            factors[row.factorSlot] = f;
            for (int32_t u = row.updateBegin; u < row.updateEnd; ++u) {
                values[updA[u]] -= f * values[updC[u]];
            }
            scratchRhs[row.rhsRow] -= f * scratchRhs[row.pivotRhsRow];
        }
    }
    for (const SparseBackRow& row : schedule.backRows) {
        double accumulator = scratchRhs[row.rhsRow];
        for (int32_t t = row.termBegin; t < row.termEnd; ++t) {
            accumulator -= values[termSlot[t]] * out[termOut[t]];
        }
        out[row.outRow] = accumulator / values[row.divSlot];
    }
    return true;
}

inline bool runSparseSchedule(
    const SparseSchedule& schedule,
    const double* __restrict matrix,
    const double* __restrict rhs,
    double* __restrict values,
    double* __restrict scratchRhs,
    double* __restrict factors,
    double* __restrict out
) {
    int32_t slots = schedule.slots;
    int32_t size = schedule.size;
    const int32_t* __restrict offsets = schedule.gatherOffsets.data();

    int32_t i = 0;
    for (; i + 3 < slots; i += 4) {
        double v0 = matrix[offsets[i]];
        double v1 = matrix[offsets[i + 1]];
        double v2 = matrix[offsets[i + 2]];
        double v3 = matrix[offsets[i + 3]];
        values[i] = v0;
        values[i + 1] = v1;
        values[i + 2] = v2;
        values[i + 3] = v3;
    }
    for (; i < slots; ++i) {
        values[i] = matrix[offsets[i]];
    }
    std::memcpy(scratchRhs, rhs, size * sizeof(double));
    // Record replay: one dispatch per pivot instead of one per op. The order
    // and the arithmetic are the interpreter's: per pivot, its check, then per
    // factor row its division, its multiply-adds (the row's factor held in a
    // register -- an op-1's `b` is its row's factor slot by construction),
    // and its right-hand-side update; then back-substitution rows in order.
    const int32_t* __restrict updA = schedule.updateA.data();
    const int32_t* __restrict updC = schedule.updateC.data();
    const int32_t* __restrict termSlot = schedule.backTermSlot.data();
    const int32_t* __restrict termOut = schedule.backTermOut.data();
    for (const SparsePivotCheck& pivot : schedule.forwardPivots) {
        if (__builtin_expect(std::abs(values[pivot.checkSlot]) < SCHEDULE_PIVOT_FLOOR, 0)) {
            return false;
        }
        for (int32_t r = pivot.rowBegin; r < pivot.rowEnd; ++r) {
            const SparsePivotRow& row = schedule.pivotRows[static_cast<size_t>(r)];
            const double f = values[row.numSlot] / values[row.denSlot];
            factors[row.factorSlot] = f;
            for (int32_t u = row.updateBegin; u < row.updateEnd; ++u) {
                values[updA[u]] -= f * values[updC[u]];
            }
            scratchRhs[row.rhsRow] -= f * scratchRhs[row.pivotRhsRow];
        }
    }
    for (const SparseBackRow& row : schedule.backRows) {
        double accumulator = scratchRhs[row.rhsRow];
        for (int32_t t = row.termBegin; t < row.termEnd; ++t) {
            accumulator -= values[termSlot[t]] * out[termOut[t]];
        }
        out[row.outRow] = accumulator / values[row.divSlot];
    }
    return true;
}

/**
 * The optocoupler emitter's junction, cited from `component-diode-chips.json`'s `LED-RED`
 * entry. Kept identical in `reference-runtime.ts` and `scripts/lib/source-to-spice.ts`.
 */
static constexpr double OPTO_LED_EMISSION_VOLTS = 2.0 * 0.025852;
static constexpr double OPTO_LED_SATURATION_AMPS = 7.6e-19;

inline void collectTouchedCells(const Block& block, int32_t size, const std::vector<int32_t>& stampIndices, std::vector<int32_t>& matrixOffsets, std::vector<int32_t>& rhsRows) {
    std::unordered_set<int32_t> matSet;
    std::unordered_set<int32_t> rhsSet;

    // Ground node equation row 0
    matSet.insert(0);
    for (int32_t c = 0; c < size; ++c) {
        matSet.insert(c);
    }
    rhsSet.insert(0);

    auto addMat = [&](int32_t r, int32_t c) {
        if (r >= 0 && r < size && c >= 0 && c < size) {
            matSet.insert(r * size + c);
        }
    };
    auto addRhs = [&](int32_t r) {
        if (r >= 0 && r < size) {
            rhsSet.insert(r);
        }
    };

    for (int32_t sIdx : stampIndices) {
        if (sIdx < 0 || sIdx >= static_cast<int32_t>(block.stamps.size())) continue;
        const auto& s = block.stamps[sIdx];
        switch (s.kind) {
            case StampKind::Diode:
                addMat(s.anode, s.anode); addMat(s.anode, s.cathode);
                addMat(s.cathode, s.anode); addMat(s.cathode, s.cathode);
                addRhs(s.anode); addRhs(s.cathode);
                break;
            case StampKind::Triode: {
                int32_t p = s.plate, k = s.cathode, g = s.grid;
                addMat(p, g); addMat(p, p); addMat(p, k);
                addMat(k, g); addMat(k, p); addMat(k, k);
                addMat(g, g); addMat(g, k);
                addRhs(p); addRhs(k); addRhs(g);
                break;
            }
            case StampKind::Pentode: {
                int32_t p = s.plate, k = s.cathode, g = s.grid, sc = s.screen;
                addMat(p, g); addMat(p, sc); addMat(p, p); addMat(p, k);
                addMat(k, g); addMat(k, sc); addMat(k, p); addMat(k, k);
                // The screen row, written by the `screenShare` source. A cell missing from this
                // set is never refreshed by the selective per-iterate copy, so it accumulates
                // across Newton iterations and the Jacobian goes stale -- the same defect the
                // Fet and Optocoupler cases above record having had.
                addMat(sc, g); addMat(sc, sc); addMat(sc, p); addMat(sc, k);
                addMat(g, g); addMat(g, k);
                addRhs(p); addRhs(k); addRhs(g); addRhs(sc);
                break;
            }
            case StampKind::TubeDiode:
                addMat(s.plate, s.plate); addMat(s.plate, s.cathode);
                addMat(s.cathode, s.plate); addMat(s.cathode, s.cathode);
                addRhs(s.plate); addRhs(s.cathode);
                break;
            case StampKind::Bjt: {
                int32_t b = s.base, c = s.collector, e = s.emitter;
                addMat(b, b); addMat(b, c); addMat(b, e);
                addMat(c, b); addMat(c, c); addMat(c, e);
                addMat(e, b); addMat(e, c); addMat(e, e);
                addRhs(b); addRhs(c); addRhs(e);
                break;
            }
            case StampKind::Fet: {
                int32_t g = s.gate, d = s.drain, src = s.source;
                addMat(d, g); addMat(d, d); addMat(d, src);
                addMat(src, g); addMat(src, d); addMat(src, src);
                addMat(g, g); addMat(g, src);
                // **(g,d), for the gate-DRAIN junction.** (d,g) and (d,d) are already here from the
                // channel terms and (g,g) from the gate-source junction, so this was the ONLY cell
                // the set was missing when the second junction landed -- and a cell missing from
                // this set is never refreshed by the selective per-iterate copy, so it accumulates
                // across Newton iterations and the Jacobian goes stale. That cost `boss-sd-1` every
                // sample of a render (48000 of 48000 at the 1024 cap) while the identical repair on
                // the TS runtime converged in 24, which is what localised it. Same defect the
                // Optocoupler case below already records having had.
                addMat(g, d);
                addRhs(d); addRhs(src); addRhs(g);
                break;
            }
            case StampKind::IdealOpAmp: {
                int32_t row = block.nodeCount + s.sourceIndex;
                addMat(s.output, row); addMat(row, s.output);
                addMat(row, s.plus); addMat(row, s.minus);
                addMat(row, row);
                addRhs(row);
                // The input bias currents are right-hand-side terms on the two input node rows.
                addRhs(s.plus); addRhs(s.minus);
                break;
            }
            case StampKind::Ota: {
                int32_t p = s.plus, m = s.minus, out = s.output, bias = s.bias, vee = s.vee;
                addMat(bias, bias); addMat(bias, vee);
                addMat(vee, bias); addMat(vee, vee);
                addMat(out, p); addMat(out, m); addMat(out, bias); addMat(out, vee);
                addRhs(bias); addRhs(vee); addRhs(out);
                break;
            }
            case StampKind::LinearVca: {
                // Voltage-sense control: the output row reads plus, minus and
                // control, but NO row reads back onto control (it draws no
                // current). Mirrors reference-runtime.ts `case "linear-vca"`.
                addMat(s.output, s.plus); addMat(s.output, s.minus);
                addMat(s.output, s.controlNode);
                addRhs(s.output);
                break;
            }
            case StampKind::DbxVca: {
                // Same voltage-sense shape as LinearVca: the output row reads
                // plus, minus and control, but NO row reads back onto control
                // (it draws no current). Mirrors reference-runtime.ts
                // `case "dbx-vca"`.
                addMat(s.output, s.plus); addMat(s.output, s.minus);
                addMat(s.output, s.controlNode);
                addRhs(s.output);
                break;
            }
            case StampKind::LogicDivider: {
                int32_t row = block.nodeCount + s.sourceIndex;
                addMat(row, s.qNode); addMat(s.qNode, row);
                addMat(row, s.gndNode); addMat(s.gndNode, row);
                addMat(row, row);
                addRhs(row);
                break;
            }
            case StampKind::DFlipFlop: {
                // One row per driven output; the set drives the selective
                // per-iterate copy, so every cell the execution case writes
                // must be named here or the Jacobian goes stale mid-solve.
                int32_t rowQ = block.nodeCount + s.sourceIndex;
                addMat(rowQ, s.qNode); addMat(s.qNode, rowQ);
                addMat(rowQ, s.vssNode); addMat(s.vssNode, rowQ);
                addMat(rowQ, rowQ);
                addRhs(rowQ);
                int32_t rowQbar = block.nodeCount + s.sourceIndex2;
                addMat(rowQbar, s.qBarNode); addMat(s.qBarNode, rowQbar);
                addMat(rowQbar, s.vssNode); addMat(s.vssNode, rowQbar);
                addMat(rowQbar, rowQbar);
                addRhs(rowQbar);
                break;
            }
            case StampKind::ShiftRegister: {
                // Four driven outputs, one auxiliary row each; same exactness
                // rule as the D flip-flop above.
                const NodeId qs[4] = { s.q1Node, s.q2Node, s.q3Node, s.q4Node };
                for (int32_t offset = 0; offset < 4; ++offset) {
                    int32_t row = block.nodeCount + s.sourceIndex + offset;
                    addMat(row, qs[offset]); addMat(qs[offset], row);
                    addMat(row, s.vssNode); addMat(s.vssNode, row);
                    addMat(row, row);
                    addRhs(row);
                }
                break;
            }
            case StampKind::PhaseLockedLoop: {
                // Mirrors reference-runtime.ts `case "phase-locked-loop"`: each of the five
                // driven outputs and the zener is a conductance to VSS, so each writes the
                // full square and both RHS rows. The 1 nS high-impedance state uses the same
                // cells, so this set is exact for every sample.
                const int32_t branches[6] = {
                    s.vcoOut, s.pc1Out, s.pc2Out, s.phasePulses, s.demodOut, s.zener
                };
                for (int32_t node : branches) {
                    addMat(node, node); addMat(node, s.vssNode);
                    addMat(s.vssNode, node); addMat(s.vssNode, s.vssNode);
                    addRhs(node); addRhs(s.vssNode);
                }
                break;
            }
            case StampKind::Timer555: {
                // Mirrors reference-runtime.ts `case "timer-555"`: OUT and DISCH are each a
                // conductance to GND (the stamp's vssNode), so each writes the full square and
                // both RHS rows. The off-state floors use the same cells, so the set is exact.
                const int32_t branches[2] = { s.outNode, s.dischNode };
                for (int32_t node : branches) {
                    addMat(node, node); addMat(node, s.vssNode);
                    addMat(s.vssNode, node); addMat(s.vssNode, s.vssNode);
                    addRhs(node); addRhs(s.vssNode);
                }
                break;
            }
            case StampKind::Optocoupler: {
                // The LED half, which this pattern used to omit while the stamp wrote it. The
                // set drives a selective per-iterate matrix copy, so an entry missing from it
                // is never refreshed between Newton iterations. Never caught because no packet
                // in `test-v2-wasm-parity.ts` carries an optocoupler.
                addMat(s.ledAnode, s.ledAnode); addMat(s.ledAnode, s.ledCathode);
                addMat(s.ledCathode, s.ledAnode); addMat(s.ledCathode, s.ledCathode);
                addRhs(s.ledAnode); addRhs(s.ledCathode);
                addMat(s.ldrA, s.ldrA); addMat(s.ldrA, s.ldrB);
                addMat(s.ldrB, s.ldrA); addMat(s.ldrB, s.ldrB);
                addRhs(s.ldrA); addRhs(s.ldrB);
                break;
            }
            case StampKind::Capacitor:
            case StampKind::Conductance:
            case StampKind::ControlledConductance:
            case StampKind::ControlledResistance:
            case StampKind::Switch: {
                addMat(s.a, s.a); addMat(s.a, s.b);
                addMat(s.b, s.a); addMat(s.b, s.b);
                addRhs(s.a); addRhs(s.b);
                break;
            }
            case StampKind::Selector: {
                int32_t common = s.common;
                if (s.throwNode != -1) {
                    addMat(common, common); addMat(common, s.throwNode);
                    addMat(s.throwNode, common); addMat(s.throwNode, s.throwNode);
                    addRhs(common); addRhs(s.throwNode);
                }
                for (int32_t t : s.throwsList) {
                    addMat(common, common); addMat(common, t);
                    addMat(t, common); addMat(t, t);
                    addRhs(common); addRhs(t);
                }
                break;
            }
            case StampKind::Inductor: {
                addMat(s.a, s.a); addMat(s.a, s.b);
                addMat(s.b, s.a); addMat(s.b, s.b);
                addRhs(s.a); addRhs(s.b);
                break;
            }
            case StampKind::DcSource:
            case StampKind::AcSource: {
                int32_t row = block.nodeCount + s.sourceIndex;
                addMat(s.positive, row); addMat(row, s.positive);
                addMat(s.negative, row); addMat(row, s.negative);
                addMat(row, row);
                addRhs(row);
                break;
            }
            case StampKind::InputSource: {
                int32_t row = block.nodeCount + s.sourceIndex;
                int32_t node = (s.node != -1) ? s.node : ((s.input != -1) ? s.input : ((s.plus != -1) ? s.plus : s.positive));
                addMat(node, row); addMat(row, node);
                addMat(row, row);
                addRhs(row);
                break;
            }
            case StampKind::MacroAudioSource: {
                int32_t row = block.nodeCount + s.sourceIndex;
                addMat(s.node, row); addMat(row, s.node);
                addMat(row, row);
                addRhs(row);
                break;
            }
            case StampKind::AnalogSwitch: {
                addMat(s.a, s.a); addMat(s.a, s.b); addMat(s.a, s.controlNode);
                addMat(s.b, s.a); addMat(s.b, s.b); addMat(s.b, s.controlNode);
                addRhs(s.a); addRhs(s.b);
                break;
            }
            case StampKind::Vccs: {
                if (s.outP != 0) {
                    addMat(s.outP, s.inP); addMat(s.outP, s.inN);
                    addRhs(s.outP);
                }
                if (s.outN != 0) {
                    addMat(s.outN, s.inP); addMat(s.outN, s.inN);
                    addRhs(s.outN);
                }
                break;
            }
            case StampKind::Compandor: {
                addMat(s.sumNode, s.cellIn); addMat(s.sumNode, s.vref);
                addRhs(s.rectCap);
                break;
            }
            case StampKind::ClockDriver: {
                int32_t row1 = block.nodeCount + s.sourceIndex;
                int32_t row2 = block.nodeCount + s.sourceIndex + 1;
                int32_t row3 = block.nodeCount + s.sourceIndex + 2;
                // Both supply pins on every row: the phase alternates which one it couples to,
                // so a pattern holding only the current pin drops the other on the next flip.
                // Mirrors `sparse-schedule.ts`; the optocoupler shipped with this omission.
                addMat(row1, s.cp1); addMat(s.cp1, row1); addMat(row1, s.vdd); addMat(row1, row1);
                addMat(row2, s.cp2); addMat(s.cp2, row2); addMat(row2, s.vdd); addMat(row2, row2);
                addMat(row3, s.vgg); addMat(s.vgg, row3); addMat(row3, s.vdd); addMat(row3, row3);
                if (s.gnd > 0) { addMat(row1, s.gnd); addMat(row2, s.gnd); addMat(row3, s.gnd); }
                addRhs(row1); addRhs(row2); addRhs(row3);
                break;
            }
            case StampKind::Comparator: {
                addMat(s.output, s.output); addMat(s.output, s.vee);
                addMat(s.vee, s.output); addMat(s.vee, s.vee);
                addMat(s.output, s.plus); addMat(s.output, s.minus);
                // The control term's current leaves `output` and enters `vee`, so the
                // `vee` row carries it too.
                addMat(s.vee, s.plus); addMat(s.vee, s.minus);
                addRhs(s.output); addRhs(s.vee);
                break;
            }
            case StampKind::Transformer: {
                int32_t row = block.nodeCount + s.sourceIndex;
                addMat(row, s.primaryPlus); addMat(s.primaryPlus, row);
                addMat(row, s.primaryMinus); addMat(s.primaryMinus, row);
                addMat(row, s.secondaryPlus); addMat(s.secondaryPlus, row);
                addMat(row, s.secondaryMinus); addMat(s.secondaryMinus, row);
                addRhs(row);
                break;
            }
            case StampKind::SpringReverb: {
                addMat(s.inputPlus, s.inputPlus); addMat(s.inputMinus, s.inputMinus);
                addMat(s.inputPlus, s.inputMinus); addMat(s.inputMinus, s.inputPlus);
                int32_t row = block.nodeCount + s.sourceIndex;
                addMat(row, s.outputPlus); addMat(s.outputPlus, row);
                addMat(row, s.outputMinus); addMat(s.outputMinus, row);
                addMat(row, row);
                addRhs(row);
                break;
            }
            default:
                break;
        }
    }

    matrixOffsets.assign(matSet.begin(), matSet.end());
    std::sort(matrixOffsets.begin(), matrixOffsets.end());
    rhsRows.assign(rhsSet.begin(), rhsSet.end());
    std::sort(rhsRows.begin(), rhsRows.end());
}

} // namespace

Engine::Engine() = default;
Engine::~Engine() = default;

bool Engine::loadProgramJson(std::string_view json, std::string* error) {
    // Parse failures refuse by name through the same channel as every other
    // load refusal: an exception escaping here would cross the C boundary
    // as an abort rather than a named load error (board-p3 row 4 schedules
    // the first producer of a third block kind).
    ProgramLoadResult res;
    try {
        res = parseProgramJson(json);
    } catch (const std::exception& e) {
        if (error) *error = e.what();
        return false;
    }
    if (!res.ok) {
        if (error) *error = res.error;
        return false;
    }
    return loadProgram(std::move(res.program), error);
}

bool Engine::loadProgram(Program program, std::string* error) {
    std::vector<std::string> missingOps;
    for (const auto& op : program.requiredOperators) {
        if (SUPPORTED_OPERATORS.find(op) == SUPPORTED_OPERATORS.end()) {
            missingOps.push_back(op);
        }
    }
    if (!missingOps.empty()) {
        if (error) {
            std::string msg = "unimplemented operators: ";
            for (size_t i = 0; i < missingOps.size(); ++i) {
                if (i > 0) msg += ", ";
                msg += missingOps[i];
            }
            *error = msg;
        }
        return false;
    }

    std::vector<std::string> missingModels;
    for (const auto& model : program.requiredModels) {
        if (SUPPORTED_MODELS.find(model) == SUPPORTED_MODELS.end()) {
            missingModels.push_back(model);
        }
    }
    if (!missingModels.empty()) {
        if (error) {
            std::string msg = "unimplemented models: ";
            for (size_t i = 0; i < missingModels.size(); ++i) {
                if (i > 0) msg += ", ";
                msg += missingModels[i];
            }
            *error = msg;
        }
        return false;
    }

    for (const auto& block : program.blocks) {
        for (const auto& stamp : block.stamps) {
            if (stamp.kind == StampKind::Unknown) {
                if (error) {
                    *error = "unimplemented stamp kind: " + stamp.kindStr;
                }
                return false;
            }
        }
    }

    program_ = std::move(program);
    blockIndexById_.clear();
    controlPositions_.clear();

    for (size_t i = 0; i < program_.blocks.size(); ++i) {
        blockIndexById_[program_.blocks[i].id] = i;
    }

    for (const auto& ctrl : program_.controls) {
        controlPositions_[ctrl.id] = ctrl.defaultPosition;
    }

    // Size the per-channel input staging to the program's input-source stamps: the
    // highest `channel` any input-source carries, plus one (at least one channel). A
    // single-input program's stamps carry no `channel`, so this stays 1 and the stamps
    // keep reading the scalar `input` -- the render is bit-identical to before.
    size_t maxInputChannel = 0;
    for (const auto& block : program_.blocks) {
        if (block.kind != BlockKind::Mna) continue;
        for (const auto& stamp : block.stamps) {
            if (stamp.kind == StampKind::InputSource && stamp.inputChannel >= 0) {
                maxInputChannel = std::max(maxInputChannel, static_cast<size_t>(stamp.inputChannel) + 1);
            }
        }
    }
    inputChannelCount_ = std::max<size_t>(1, maxInputChannel);
    inputValues_.assign(inputChannelCount_, 0.0);

    // Output jacks: a program that declares several says where each is read. Output 0 stays the
    // block's primary output; the others are read from their block's solution after the sample.
    outputChannelCount_ = 1;
    outputLocations_.clear();
    if (program_.outputChannels.size() > 1) {
        outputChannelCount_ = program_.outputChannels.size();
        for (const auto& ch : program_.outputChannels) {
            auto it = blockIndexById_.find(ch.blockId);
            if (it == blockIndexById_.end() || ch.row < 0) {
                if (error) *error = "output channel " + ch.blockId + ":" + std::to_string(ch.row) + " is not a block row";
                return false;
            }
            outputLocations_.emplace_back(it->second, ch.row);
        }
    }

    prepared_ = false;
    return true;
}

bool Engine::lobattoCapable() const {
    for (const auto& block : program_.blocks) {
        if (block.kind == BlockKind::Composed) continue;
        if (block.eliminate) return false;
        for (const auto& stamp : block.stamps) {
            if (stamp.kind == StampKind::Inductor || stamp.kind == StampKind::SpringReverb) return false;
        }
    }
    return true;
}

void Engine::prepare(const EngineOptions& options) {
    if (!options.lobattoAuto) {
        prepareResolved(options);
        return;
    }
    EngineOptions resolved = options;
    resolved.lobattoAuto = false;
    resolved.lobatto = (options.oversample < 1 ? 1 : options.oversample) == 1 && lobattoCapable();
    if (resolved.lobatto) {
        try {
            prepareResolved(resolved);
            return;
        } catch (const std::runtime_error&) {
            // A program Lobatto cannot take for a reason only the prepared scratch shows (a capacitor whose value is
            // control-driven): the trapezoid takes it, as it always did. A real error throws again below.
        }
    }
    resolved.lobatto = false;
    prepareResolved(resolved);
}

void Engine::prepareResolved(const EngineOptions& options) {
    options_ = options;
    prepared_ = true;
    // The oversample factor is a property of the host, validated here before
    // anything reads it, so a clamped factor never reaches the solver.
    // `sampleRate` is the host rate the caller passed in; the solver runs at
    // the sub-sample rate (host * oversample), because every `dt`, delay
    // length and pole coefficient below is derived from `options_.sampleRate`
    // and each is correct at the sub-sample rate. Mirrors
    // `ReferenceRuntime.prepare`.
    oversample_ = options.oversample < 1 ? 1 : options.oversample;
    hostSampleRate_ = options.sampleRate;
    options_.sampleRate = options.sampleRate * static_cast<double>(oversample_);
    // The band-limited resampler is designed here, from the stage alone: one
    // windowed-sinc half-band prototype per 2x stage (`resampleStageSpec`,
    // generated fresh by the same `designHalfBand2x` the reference calls --
    // never a hard-coded table), fresh zero-state instances per direction, so
    // `prepare()` clears the filter state and a re-prepared run starts clean.
    // Powers of two only; any other factor keeps the legacy hold-and-last
    // path in `processSample`.
    resampleUp_.clear();
    resampleDown_.clear();
    resampleBufA_.clear();
    resampleBufB_.clear();
    resampleLatencyHost_ = 0.0;
    if (oversample_ >= 2 && (oversample_ & (oversample_ - 1)) == 0) {
        int32_t stages = 0;
        for (int32_t t = oversample_; t > 1; t >>= 1) ++stages;
        resampleUp_.reserve(static_cast<size_t>(stages));
        resampleDown_.reserve(static_cast<size_t>(stages));
        for (int32_t s = 0; s < stages; ++s) {
            const ResampleStageSpec spec = resampleStageSpec(s);
            const std::vector<double> prototype =
                designHalfBand2x(spec.taps, spec.beta);
            resampleUp_.emplace_back(prototype);
            resampleDown_.emplace_back(prototype);
        }
        resampleBufA_.assign(static_cast<size_t>(oversample_), 0.0);
        resampleBufB_.assign(static_cast<size_t>(oversample_), 0.0);
        resampleLatencyHost_ = cascadeLatencyHostSamples(stages);
    }
    elapsedSamples_ = 0;
    lastHostInput_ = 0.0;
    timeStepCutSamples_ = 0;
    timeStepCutSubSteps_ = 0;
    {
        // Snapshots own vectors; sizing them here keeps a sample's rescue allocation-free.
        const size_t blocks = program_.blocks.size();
        for (auto& sc : blockScratch_) {
            sc.foldRetryStart.assign(static_cast<size_t>(sc.size), 0.0);
            sc.foldRetrySaved.assign(static_cast<size_t>(sc.size), 0.0);
        }
        // (`ptcX_`/`ptcNext_` are sized at their use site, not here: `blockScratch_` is built
        // later in this function, so anything sized from it here is sized against nothing.)
        directSnapshots_.assign(blocks, BlockSnapshot{});
        rescueSnapshots_.assign(static_cast<size_t>(kTimeStepCutMaxDepth) + 2, BlockSnapshot{});
    }
    // A tap timed against the previous clock would read a meaningless interval.
    tapByControl_.clear();
    // (lastComposedPosition_ map removed: per-block lastComposedPos resets in the loop below.)
    // A latch is firmware state and powers up where its declaration says; a knob keeps its place.
    for (const auto& ctrl : program_.controls) {
        if (!ctrl.latchToggledBy.empty()) setControl(ctrl.id, ctrl.defaultPosition);
    }
    timeSeconds_ = 0.0;
    controlGeneration_ = 1;
    scheduleSolves_ = 0;
    scheduleFallbacks_ = 0;
    predictorSeeds_ = 0;
    oneIterationSolves_ = 0;
    totalIterations_ = 0;

    macroOut_.clear();
    reverbStates_.clear();
    bbdBuffers_.clear();

    controlIndexByName_.clear();
    controlValues_.clear();
    for (const auto& [ctrlId, val] : controlPositions_) {
        int32_t idx = static_cast<int32_t>(controlValues_.size());
        controlIndexByName_[ctrlId] = idx;
        controlValues_.push_back(val);
    }
    tapByControl_.assign(controlValues_.size(), TapState{});

    for (auto& block : program_.blocks) {
        for (auto& stamp : block.stamps) {
            if (!stamp.control.empty()) {
                auto it = controlIndexByName_.find(stamp.control);
                if (it != controlIndexByName_.end()) {
                    stamp.controlIndex = it->second;
                } else {
                    int32_t idx = static_cast<int32_t>(controlValues_.size());
                    controlIndexByName_[stamp.control] = idx;
                    controlValues_.push_back(getControl(stamp.control));
                    stamp.controlIndex = idx;
                }
            }
            // Resolve the publishing block once: the macro-audio-source stamp then reads
            // macroOut_ by index instead of a string map lookup on every Newton iteration.
            stamp.macroBlockIndex = -1;
            if (!stamp.macroId.empty()) {
                auto mIt = blockIndexById_.find(stamp.macroId);
                if (mIt != blockIndexById_.end()) {
                    stamp.macroBlockIndex = static_cast<int32_t>(mIt->second);
                }
            }
        }
    }
    // Late-resolved stamp controls extend controlValues_ after the tap vector was sized.
    tapByControl_.assign(controlValues_.size(), TapState{});

    // A program control's declared table beside each resolved control value above; null
    // where the control declares none (or names no program control at all). A declared
    // table wins over the stamp's denormalized kind wherever the sample loop reads one.
    controlTaperTables_.assign(controlValues_.size(), nullptr);
    controlTapers_.assign(controlValues_.size(), TaperKind::Linear);
    for (const auto& ctrl : program_.controls) {
        auto it = controlIndexByName_.find(ctrl.id);
        if (it != controlIndexByName_.end() && it->second >= 0 &&
            static_cast<size_t>(it->second) < controlTaperTables_.size()) {
            controlTapers_[static_cast<size_t>(it->second)] = ctrl.taper;
            if (ctrl.taperTable.size() >= 2) {
                controlTaperTables_[static_cast<size_t>(it->second)] = &ctrl.taperTable;
            }
        }
    }

    orderedBlockIndices_.clear();
    for (const auto& blockId : program_.order) {
        auto it = blockIndexById_.find(blockId);
        if (it != blockIndexById_.end()) {
            orderedBlockIndices_.push_back(it->second);
        }
    }

    size_t numBlocks = program_.blocks.size();
    blockScratch_.resize(numBlocks);
    blockStates_.resize(numBlocks);
    blockOperatingPoints_.resize(numBlocks);

    for (size_t bIdx = 0; bIdx < numBlocks; ++bIdx) {
        const auto& block = program_.blocks[bIdx];
        auto& scratch = blockScratch_[bIdx];
        // `resize` keeps a re-prepared engine's old scratch objects: the predictor ring is
        // history and starts empty, like the reference's `newtonStartHistory.clear()`.
        scratch.predictorX1.clear();
        scratch.predictorX2.clear();
        scratch.predictorX3.clear();
        scratch.predictorCandidate.clear();
        scratch.predictorChain = 0;
        scratch.predictorOrder = 0;


        if (block.kind == BlockKind::Composed) {
            // Delay capacities are times, converted here where the rate
            // lives; a clock control sizes for the longest delay the knob
            // can ask for, and a modulation port takes its scale ceiling as
            // headroom -- the same three rules as the macro branch above.
            // **Every position's state is allocated here, not on the switch.** A mode
            // change is an index change on the audio thread, so it must not touch the
            // heap; the cost is holding one set of buffers per program, which is the
            // right trade for a chip with a handful of them.
            {
                std::vector<std::string> keys;
                keys.reserve(block.positions.size());
                for (size_t k = 0; k < block.positions.size(); ++k) {
                    keys.push_back(composedStateKey(block.id, k));
                }
                composedStateKeys_[block.id] = std::move(keys);
            }
            for (size_t posIdx = 0; posIdx < block.positions.size(); ++posIdx) {
            const auto& position = block.positions[posIdx];
            const std::string& stateKey = composedStateKeys_[block.id][posIdx];
            std::unordered_map<std::string, ComposedLine> lines;
            std::unordered_set<std::string> clockedLines;
            for (const auto& op : position.ops) {
                if (op.length != PrimitiveOp::LengthMode::ClockedLine) continue;
                if (op.op != PrimitiveOp::Op::DelayTapFractional) {
                    throw std::runtime_error("composed block \"" + block.id +
                        "\" uses the clocked-line length mode on an op that cannot read an integrated phase");
                }
                clockedLines.insert(op.line);
            }
            for (const auto& [lineId, delaySeconds] : position.lineDelaySeconds) {
                double maxDelaySeconds = delaySeconds;
                double initialDelaySeconds = maxDelaySeconds;
                if (block.clockControl.has_value()) {
                    const auto& cc = *block.clockControl;
                    double maxR = std::max(cc.ohmsAtControlMin, cc.ohmsAtControlMax);
                    double maxClockDelay = cc.offsetSeconds + cc.stages * cc.formulaConstant * maxR * cc.farads;
                    maxDelaySeconds = std::max(maxDelaySeconds, maxClockDelay);

                    double pos = getControl(cc.controlId);
                    double frac = controlTaperFraction(cc.taper, taperTableForControl(cc.controlId), pos);
                    double r = cc.ohmsAtControlMin + frac * (cc.ohmsAtControlMax - cc.ohmsAtControlMin);
                    initialDelaySeconds = cc.offsetSeconds + cc.stages * cc.formulaConstant * r * cc.farads;
                }
                if (block.modulation.has_value()) {
                    maxDelaySeconds *= kModulationScaleMax;
                }
                // The `clock-law` port sweeps an absolute law over a similar
                // span, so it shares the bound: what makes the ring buffer's
                // size decidable is the declared base times two.
                if (block.clockLaw.has_value()) {
                    maxDelaySeconds *= kModulationScaleMax;
                }
                int32_t capacity = std::max(2, static_cast<int32_t>(std::ceil(maxDelaySeconds * composedRate())) + 2);
                double initialSamples = std::max(0.0, initialDelaySeconds * composedRate());
                // A reverse head at phase p reads 2p + 1 back, so its line holds two segments.
                bool reversed = false;
                for (const auto& op : position.ops) {
                    if (op.op == PrimitiveOp::Op::DelayTapReverse && op.line == lineId) reversed = true;
                }
                int32_t bufferCapacity = reversed ? 2 * capacity : capacity;
                ComposedLine line;
                line.buffer.assign(bufferCapacity, 0.0);
                line.writeIndex = 0;
                line.capacity = bufferCapacity;
                line.lengthCapacity = capacity;
                auto floorIt = position.lineMinSeconds.find(lineId);
                line.floorSamples = floorIt == position.lineMinSeconds.end()
                    ? 0.0
                    : std::max(0.0, floorIt->second * composedRate());
                auto sweepIt = position.lineSweep.find(lineId);
                if (sweepIt != position.lineSweep.end()) {
                    line.hasSweep = true;
                    line.sweepTapped = sweepIt->second.tapped;
                    line.sweepRatio = sweepIt->second.ratio;
                    line.sweepControl = sweepIt->second.controlId;
                    // Resolved once: the publish path reads taper, table and value by
                    // this index instead of scanning program_.controls per sample per op.
                    auto swIt = controlIndexByName_.find(line.sweepControl);
                    line.sweepControlIndex = (swIt != controlIndexByName_.end())
                        ? swIt->second : -1;
                }
                line.targetLengthSamples = initialSamples;
                line.currentLengthSamples = initialSamples;
                if (clockedLines.count(lineId) > 0) {
                    line.clocked.emplace();
                    line.clocked->phaseRing.assign(static_cast<size_t>(bufferCapacity), 0.0);
                }
                lines.emplace(lineId, std::move(line));
            }
            composedLines_[stateKey] = std::move(lines);
            ComposedFilter filters;
                for (const auto& op : position.ops) {
                    if (op.op == PrimitiveOp::Op::Comb) {
                        constexpr int32_t numCombs = static_cast<int32_t>(sizeof(REVERB_COMB_SECONDS) / sizeof(REVERB_COMB_SECONDS[0]));
                        if (op.index < 0 || op.index >= numCombs) {
                            throw std::runtime_error("composed block \"" + block.id + "\" names comb " + std::to_string(op.index) + " outside the interpreter's table");
                        }
                    double seconds = REVERB_COMB_SECONDS[op.index];
                    int32_t len = std::max(1, static_cast<int32_t>(std::round(seconds * composedRate())));
                    ComposedComb comb;
                    comb.buffer.assign(len, 0.0);
                    comb.index = 0;
                    comb.gain = reverbCombGain(seconds, op.decaySeconds);
                    comb.seconds = seconds;
                    comb.dcPole = std::exp((-2.0 * M_PI * REVERB_DC_BLOCK_HZ) / composedRate());
                    filters.combs.push_back(std::move(comb));
                    } else if (op.op == PrimitiveOp::Op::Allpass) {
                        constexpr int32_t numAllpass = static_cast<int32_t>(sizeof(REVERB_ALLPASS_SECONDS) / sizeof(REVERB_ALLPASS_SECONDS[0]));
                        if (op.index < 0 || op.index >= numAllpass) {
                            throw std::runtime_error("composed block \"" + block.id + "\" names allpass " + std::to_string(op.index) + " outside the interpreter's table");
                        }
                    double seconds = REVERB_ALLPASS_SECONDS[op.index];
                    int32_t len = std::max(1, static_cast<int32_t>(std::round(seconds * composedRate())));
                    ComposedAllpass ap;
                    ap.buffer.assign(len, 0.0);
                    ap.index = 0;
                    filters.allpasses.push_back(std::move(ap));
                }
            }
            composedFilters_[stateKey] = std::move(filters);
            std::unordered_map<int32_t, ComposedPitch> pitch;
            int32_t opPosition = 0;
            for (const auto& op : position.ops) {
                if (op.op == PrimitiveOp::Op::PitchShift) {
                    if (!std::isfinite(op.ratio) || op.ratio <= 0.0) {
                        throw std::runtime_error("composed block \"" + block.id + "\" carries a pitch-shift ratio that is not finite and positive");
                    }
                    ComposedPitch ps;
                    ps.buffer.assign(PITCH_HISTORY, 0.0);
                    ps.writeAbs = 0;
                    ps.readAbs = 0.0;
                    ps.ratio = op.ratio;
                    pitch.emplace(opPosition, std::move(ps));
                }
                opPosition += 1;
            }
            composedPitch_[stateKey] = std::move(pitch);
            std::unordered_map<int32_t, ComposedTracker> trackers;
            int32_t trackerPosition = 0;
            for (const auto& op : position.ops) {
                if (op.op == PrimitiveOp::Op::PitchTracker) {
                    ComposedTracker tr;
                    tr.buffer.assign(TRACK_WINDOW, 0.0);
                    tr.writeAbs = 0;
                    tr.sinceUpdate = TRACK_HOP;
                    tr.estimate = 0.0;
                    trackers.emplace(trackerPosition, std::move(tr));
                }
                trackerPosition += 1;
            }
            composedTracker_[stateKey] = std::move(trackers);
            }
            // DC state is per block rather than per position: it estimates the offset of
            // the block's own input tap, which every program shares because they share
            // the pin.
            composedDc_[block.id] = ComposedDc{};
            continue;
        }

        scratch.nodeCount = block.nodeCount;
        scratch.auxCount = block.auxCount;
        scratch.stateCount = block.stateCount;
        scratch.size = block.nodeCount + block.auxCount;
        scratch.linear = block.linear;
        scratch.controlFree = block.controlFree;
        scratch.eliminate = block.eliminate;

        int32_t size = scratch.size;
        scratch.solutionA.assign(size, 0.0);
        scratch.solutionB.assign(size, 0.0);
        scratch.matrix.assign(size * size, 0.0);
        scratch.rhs.assign(size, 0.0);
        scratch.denseRowOrder.assign(size, 0);

        scratch.diodeHistory.assign(block.stamps.size(), 0.0);
        scratch.bjtHistory.assign(block.stamps.size(), {0.0, 0.0});
        scratch.triodeHistory.assign(block.stamps.size(), TriodeHistory{});
        scratch.opampHistory.assign(block.stamps.size(), OpAmpHistory{});
        scratch.opampRawState.assign(block.stamps.size(), 0.0);
        scratch.fetHistory.assign(block.stamps.size(), FetHistory{});
        // Board-p2 row 20 (stamp-hoists), candidate A: hoist the per-call
        // constants the nonlinear device laws recompute on every Newton
        // iteration. Each fill evaluates the identical per-call expression,
        // so the hoisted bits are identical. All inputs are load-time stamp
        // constants (thermalVoltage, saturationCurrent, emissionCoefficient,
        // seriesResistance, openLoopGain, gainBandwidthHz, polarity, channel:
        // set by ProgramJson at load, never written by setControl, setSupply
        // or the sample loop; temperature and the thermistor fold at compile
        // time, so no control can move them at run time) plus the
        // prepare-time rate for the op-amp pair, so no re-arm is needed.
        scratch.nlCritical.assign(block.stamps.size(), 0.0);
        scratch.diodeLogXplusX.assign(block.stamps.size(), 0.0);
        scratch.diodeLogZx.assign(block.stamps.size(), 0.0);
        scratch.opampAlpha.assign(block.stamps.size(), 0.0);
        scratch.opampLinearWidth.assign(block.stamps.size(), 0.0);
        scratch.nlSign.assign(block.stamps.size(), 0);
        scratch.opampStampIndices.clear();
        {
            double dtPrep = 1.0 / options_.sampleRate;
            for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
                const auto& stamp = block.stamps[sIdx];
                switch (stamp.kind) {
                    case StampKind::Diode: {
                        double scale = stamp.emissionCoefficient * stamp.thermalVoltage;
                        scratch.nlCritical[sIdx] =
                            scale * std::log(scale / (M_SQRT2 * stamp.saturationCurrent));
                        double rs = stamp.seriesResistance;
                        if (rs > 1e-6) {
                            double x = (stamp.saturationCurrent * rs) / scale;
                            scratch.diodeLogXplusX[sIdx] = std::log(x) + x;
                            double zx = (ZENER_TEST_CURRENT_AMPS * rs) / scale;
                            scratch.diodeLogZx[sIdx] = std::log(zx);
                        }
                        break;
                    }
                    case StampKind::Bjt: {
                        double vt = stamp.thermalVoltage;
                        double is = stamp.saturationCurrent;
                        scratch.nlCritical[sIdx] =
                            vt * std::log(vt / (M_SQRT2 * is));
                        scratch.nlSign[sIdx] = (stamp.polarity == "pnp") ? -1 : 1;
                        break;
                    }
                    case StampKind::Fet: {
                        if (stamp.bodySaturationCurrent > 0.0 && stamp.bodyEmissionCoefficient > 0.0) {
                            double bodyScale = stamp.bodyEmissionCoefficient * 0.025852;
                            scratch.nlCritical[sIdx] =
                                bodyScale * std::log(bodyScale / (M_SQRT2 * stamp.bodySaturationCurrent));
                        }
                        scratch.nlSign[sIdx] = (stamp.channel == "n") ? 1 : -1;
                        break;
                    }
                    case StampKind::IdealOpAmp: {
                        if (stamp.railHigh.has_value() && stamp.railLow.has_value()) {
                            double alpha = opAmpPoleAlpha(
                                stamp.openLoopGain, opAmpGainBandwidthHz(stamp), dtPrep, options_.sampleRate);
                            scratch.opampAlpha[sIdx] = alpha;
                            double halfSwing = opAmpHalfSwing(*stamp.railHigh, *stamp.railLow);
                            scratch.opampLinearWidth[sIdx] = halfSwing / (alpha * stamp.openLoopGain);
                            scratch.opampStampIndices.push_back(static_cast<int32_t>(sIdx));
                        }
                        break;
                    }
                    default:
                        break;
                }
            }
        }
        // Once-per-sample guards start un-run (-1 never equals a sample count).
        scratch.shiftGuard.assign(block.stamps.size(), -1);
        scratch.dbxGuard.assign(block.stamps.size(), {-1, -1, -1, -1});
        scratch.springState.assign(block.stamps.size(), SpringTankState{});
        scratch.springOut.assign(block.stamps.size(), 0.0);
        scratch.springLive.assign(block.stamps.size(), 0);
        scratch.lastComposedPos = INT32_MIN;
        scratch.composedTemps.clear();
        scratch.composedLineMaps.clear();
        scratch.composedOpLines.clear();
        scratch.composedOpGateIdx.clear();
        scratch.composedOpDecayIdx.clear();
        scratch.composedMixTermIdx.clear();
        scratch.composedFilterPtrs.clear();
        scratch.composedPitchPtrs.clear();
        scratch.composedTrackerPtrs.clear();
        scratch.composedDcPtr = nullptr;
        scratch.routerBlockIdx = -1;
        scratch.routerControlIdx = -1;
        scratch.audioInBlockIdx = -1;
        scratch.modBlockIdx = -1;
        scratch.paramBlockIdx = -1;
        scratch.clockLawBlockIdx = -1;

        blockStates_[bIdx].assign(block.stateCount, 0.0);
        blockOperatingPoints_[bIdx].assign(size, 0.0);

        // Constant stamp folding (Phase 2b)
        const auto& sp = block.stampPartition;
        std::vector<bool> isConstant(block.stamps.size(), false);
        for (int32_t cIdx : sp.constantStampIndices) {
            if (cIdx >= 0 && static_cast<size_t>(cIdx) < block.stamps.size()) {
                isConstant[cIdx] = true;
            }
        }

        scratch.nonConstantStampIndices.clear();
        for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
            if (!isConstant[sIdx]) {
                scratch.nonConstantStampIndices.push_back(static_cast<int32_t>(sIdx));
            }
        }

        scratch.nonConstantLinearStampIndices.clear();
        if (!sp.linearStampIndices.empty()) {
            for (int32_t lIdx : sp.linearStampIndices) {
                if (lIdx >= 0 && static_cast<size_t>(lIdx) < block.stamps.size() && !isConstant[lIdx]) {
                    scratch.nonConstantLinearStampIndices.push_back(lIdx);
                }
            }
        } else if (block.linear) {
            for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
                if (!isConstant[sIdx]) {
                    scratch.nonConstantLinearStampIndices.push_back(static_cast<int32_t>(sIdx));
                }
            }
        }

        scratch.baseMatrix.assign(size * size, 0.0);
        scratch.baseRhs.assign(size, 0.0);

        std::vector<double> emptyState(block.stateCount * 2 + 16, 0.0);
        std::vector<double> emptySolution(size, 0.0);
        double dt = 1.0 / options_.sampleRate;

        for (int32_t cIdx : sp.constantStampIndices) {
            if (cIdx >= 0 && static_cast<size_t>(cIdx) < block.stamps.size()) {
                applyStamp(
                    block.stamps[cIdx],
                    scratch.baseMatrix.data(),
                    scratch.baseRhs.data(),
                    size,
                    block,
                    dt,
                    emptyState,
                    emptySolution.data(),
                    0.0,
                    false,
                    1.0,
                    static_cast<int32_t>(bIdx),
                    cIdx
                );
            }
        }

        for (int32_t node = 1; node < block.nodeCount; ++node) {
            scratch.baseMatrix[node * size + node] += GMIN_SIEMENS;
        }

        for (int32_t col = 0; col < size; ++col) {
            scratch.baseMatrix[0 * size + col] = 0.0;
        }
        scratch.baseMatrix[0] = 1.0;
        scratch.baseRhs[0] = 0.0;

        scratch.controlStampIndices.clear();
        for (int32_t cIdx : sp.controlStampIndices) {
            if (cIdx >= 0 && static_cast<size_t>(cIdx) < block.stamps.size()) {
                scratch.controlStampIndices.push_back(cIdx);
            }
        }

        scratch.dynamicStampIndices.clear();
        for (int32_t dIdx : sp.dynamicStampIndices) {
            if (dIdx >= 0 && static_cast<size_t>(dIdx) < block.stamps.size()) {
                scratch.dynamicStampIndices.push_back(dIdx);
            }
        }

        scratch.sampleLinearStampIndices.clear();
        for (int32_t lIdx : scratch.nonConstantLinearStampIndices) {
            bool isCtrl = false;
            for (int32_t cIdx : scratch.controlStampIndices) {
                if (cIdx == lIdx) {
                    isCtrl = true;
                    break;
                }
            }
            if (!isCtrl) {
                scratch.sampleLinearStampIndices.push_back(lIdx);
            }
        }

        scratch.nonlinearStampIndices.clear();
        for (int32_t nlIdx : sp.nonlinearStampIndices) {
            if (nlIdx >= 0 && static_cast<size_t>(nlIdx) < block.stamps.size()) {
                scratch.nonlinearStampIndices.push_back(nlIdx);
            }
        }

        scratch.statefulStampIndices.clear();
        for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
            const auto& stamp = block.stamps[sIdx];
            if (stamp.kind == StampKind::Capacitor ||
                stamp.kind == StampKind::Inductor ||
                (stamp.kind == StampKind::IdealOpAmp && stamp.railHigh.has_value() && stamp.railLow.has_value()) ||
                stamp.kind == StampKind::SpringReverb) {
                scratch.statefulStampIndices.push_back(static_cast<int32_t>(sIdx));
            }
        }

        collectTouchedCells(block, size, scratch.nonConstantStampIndices, scratch.touchedMatrixOffsets, scratch.touchedRhsRows);
        collectTouchedCells(block, size, scratch.nonlinearStampIndices, scratch.touchedNonlinearMatrixOffsets, scratch.touchedNonlinearRhsRows);
        // The per-sample linear stamps are the capacitor and inductor companions, whose values
        // change every sample while the rest of the matrix does not. Registering their cells lets
        // the per-sample assembly refresh those alone.
        collectTouchedCells(block, size, scratch.sampleLinearStampIndices, scratch.touchedSampleMatrixOffsets, scratch.touchedSampleRhsRows);
        // The iteration-0 union (board-p2 row 16): every cell a standard
        // audio pass can leave differing between `sampleMatrix` and `matrix`.
        // The nonlinear half is already trusted by the iterations->=1
        // selective copy and the sample half by the per-sample refresh, so
        // the union needs no new coverage argument. Sorted for a stable,
        // cache-forward copy order, like the sets it unions.
        {
            std::unordered_set<int32_t> unionMat(
                scratch.touchedNonlinearMatrixOffsets.begin(),
                scratch.touchedNonlinearMatrixOffsets.end());
            unionMat.insert(
                scratch.touchedSampleMatrixOffsets.begin(),
                scratch.touchedSampleMatrixOffsets.end());
            scratch.touchedUnionMatrixOffsets.assign(unionMat.begin(), unionMat.end());
            std::sort(scratch.touchedUnionMatrixOffsets.begin(), scratch.touchedUnionMatrixOffsets.end());
            std::unordered_set<int32_t> unionRhs(
                scratch.touchedNonlinearRhsRows.begin(),
                scratch.touchedNonlinearRhsRows.end());
            unionRhs.insert(
                scratch.touchedSampleRhsRows.begin(),
                scratch.touchedSampleRhsRows.end());
            scratch.touchedUnionRhsRows.assign(unionRhs.begin(), unionRhs.end());
            std::sort(scratch.touchedUnionRhsRows.begin(), scratch.touchedUnionRhsRows.end());
        }
        scratch.matrixNeedsFullCopy = true;
        scratch.matrix = scratch.baseMatrix;
        scratch.rhs = scratch.baseRhs;
        scratch.controlMatrix = scratch.baseMatrix;
        scratch.controlRhs = scratch.baseRhs;
        scratch.sampleMatrix = scratch.baseMatrix;
        scratch.sampleRhs = scratch.baseRhs;
        scratch.cachedControlGen = 0;
        scratch.cachedSampleDt = -1.0;

        // Compact hot tables for per-sample and per-iteration paths (bit-identical).
        scratch.timeStepCutEligible = !block.linear && options_.maxNewtonIterations > 0;
        for (const auto& stamp : block.stamps) {
            if (stamp.kind == StampKind::SpringReverb) {
                scratch.timeStepCutEligible = false;
                break;
            }
        }
        scratch.fastSampleCaps.clear();
        scratch.fastSampleInds.clear();
        scratch.fastSampleInputRows.clear();
        scratch.fastSampleEligible = !scratch.sampleLinearStampIndices.empty();
        for (int32_t sIdx : scratch.sampleLinearStampIndices) {
            const auto& st = block.stamps[static_cast<size_t>(sIdx)];
            if (st.kind == StampKind::Capacitor) {
                scratch.fastSampleCaps.push_back({st.a, st.b, st.stateIndex, st.farads, (2.0 * st.farads) / dt});
            } else if (st.kind == StampKind::Inductor) {
                scratch.fastSampleInds.push_back({st.a, st.b, st.stateIndex, st.henries, dt / (2.0 * st.henries)});
            } else if (st.kind == StampKind::InputSource) {
                // A multi-channel stamp reads inputValues_[channel] per sample, which
                // this precomputed fast path cannot feed from a single scalar; fall back
                // to the full applyStamp path for the block. A one-input stamp carries no
                // `channel` and keeps the fast path exactly as before.
                if (st.inputChannel >= 0) {
                    scratch.fastSampleEligible = false;
                } else {
                    scratch.fastSampleInputRows.push_back(block.nodeCount + st.sourceIndex);
                }
            } else {
                scratch.fastSampleEligible = false;
            }
        }
        scratch.fastOpAmpAdv.clear();
        scratch.fastOpAmpDamp.clear();
        scratch.fastReactiveOnly = true;
        size_t statefulCapCount = 0;
        size_t statefulIndCount = 0;
        for (int32_t sIdx : scratch.statefulStampIndices) {
            const auto& st = block.stamps[static_cast<size_t>(sIdx)];
            if (st.kind == StampKind::Capacitor) {
                statefulCapCount++;
            } else if (st.kind == StampKind::Inductor) {
                statefulIndCount++;
            } else if (st.kind == StampKind::IdealOpAmp && st.railHigh.has_value() && st.railLow.has_value()) {
                double halfSwing = opAmpHalfSwing(*st.railHigh, *st.railLow);
                double alpha = scratch.opampAlpha[static_cast<size_t>(sIdx)];
                double offset = opAmpOffsetVolts(st);
                scratch.fastOpAmpAdv.push_back({sIdx, st.plus, st.minus, st.openLoopGain, alpha, halfSwing, offset});
            } else {
                scratch.fastReactiveOnly = false;
            }
        }
        if (!scratch.fastSampleEligible ||
            statefulCapCount != scratch.fastSampleCaps.size() ||
            statefulIndCount != scratch.fastSampleInds.size()) {
            scratch.fastReactiveOnly = false;
        }
        for (int32_t sIdx : scratch.opampStampIndices) {
            const auto& st = block.stamps[static_cast<size_t>(sIdx)];
            double halfSwing = opAmpHalfSwing(*st.railHigh, *st.railLow);
            double alpha = scratch.opampAlpha[static_cast<size_t>(sIdx)];
            double linearWidth = scratch.opampLinearWidth[static_cast<size_t>(sIdx)];
            double offset = opAmpOffsetVolts(st);
            scratch.fastOpAmpDamp.push_back({sIdx, st.plus, st.minus, st.output, st.openLoopGain, halfSwing, alpha, linearWidth, offset});
        }
        scratch.fastBjtCapChecks.clear();
        for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
            const auto& st = block.stamps[sIdx];
            if (st.kind == StampKind::Bjt) {
                scratch.fastBjtCapChecks.push_back({
                    st.base, st.collector, st.emitter,
                    st.polarity == "pnp" ? -1.0 : 1.0,
                    JUNCTION_EXPONENT_LIMIT * st.thermalVoltage
                });
            }
        }
        scratch.hotDiodes.clear();
        scratch.hotOpAmps.clear();
        scratch.hotBjts.clear();
        scratch.hotFets.clear();
        scratch.hotDffs.clear();
        scratch.hotNlPlan.clear();
        for (int32_t sIdx : scratch.nonlinearStampIndices) {
            const auto& st = block.stamps[static_cast<size_t>(sIdx)];
            switch (st.kind) {
                case StampKind::Diode: {
                    int32_t idx = static_cast<int32_t>(scratch.hotDiodes.size());
                    scratch.hotDiodes.push_back({
                        sIdx, st.anode, st.cathode,
                        0, 0, 0, 0,
                        st.emissionCoefficient * st.thermalVoltage,
                        st.saturationCurrent, st.seriesResistance, st.breakdownVolts,
                        scratch.nlCritical[static_cast<size_t>(sIdx)],
                        scratch.diodeLogXplusX[static_cast<size_t>(sIdx)],
                        scratch.diodeLogZx[static_cast<size_t>(sIdx)]
                    });
                    scratch.hotNlPlan.push_back({0, idx});
                    break;
                }
                case StampKind::IdealOpAmp: {
                    int32_t idx = static_cast<int32_t>(scratch.hotOpAmps.size());
                    bool hasRails = st.railHigh.has_value() && st.railLow.has_value();
                    double vcc = hasRails ? *st.railHigh : 0.0;
                    double vee = hasRails ? *st.railLow : 0.0;
                    scratch.hotOpAmps.push_back({
                        sIdx, st.plus, st.minus, st.output, block.nodeCount + st.sourceIndex,
                        0, 0, 0, 0,
                        hasRails, vcc, vee, (vcc + vee) / 2.0,
                        hasRails ? opAmpHalfSwing(vcc, vee) : 0.0,
                        st.openLoopGain,
                        hasRails ? scratch.opampAlpha[static_cast<size_t>(sIdx)] : 1.0,
                        hasRails ? scratch.opampLinearWidth[static_cast<size_t>(sIdx)] : 0.0,
                        opAmpOffsetVolts(st), st.inputBiasPlusAmps, st.inputBiasMinusAmps
                    });
                    scratch.hotNlPlan.push_back({1, idx});
                    break;
                }
                case StampKind::Bjt: {
                    int32_t idx = static_cast<int32_t>(scratch.hotBjts.size());
                    scratch.hotBjts.push_back({
                        sIdx, st.base, st.collector, st.emitter,
                        scratch.nlSign[static_cast<size_t>(sIdx)],
                        0, 0, 0, 0, 0, 0, 0, 0, 0,
                        st.thermalVoltage, st.saturationCurrent,
                        st.forwardBeta, st.reverseBeta, st.leakageAmps,
                        scratch.nlCritical[static_cast<size_t>(sIdx)]
                    });
                    scratch.hotNlPlan.push_back({2, idx});
                    break;
                }
                case StampKind::Fet: {
                    int32_t idx = static_cast<int32_t>(scratch.hotFets.size());
                    double bodyScale = st.bodyEmissionCoefficient * 0.025852;
                    scratch.hotFets.push_back({
                        sIdx, st.gate, st.drain, st.source,
                        scratch.nlSign[static_cast<size_t>(sIdx)],
                        0, 0, 0, 0, 0, 0, 0, 0, 0,
                        st.thresholdVolts, st.transconductance, st.channelLengthModulation, st.subthresholdVolts,
                        st.gateSaturationCurrent, st.gateOnsetVolts, st.gateScaleVolts,
                        st.bodySaturationCurrent, bodyScale,
                        scratch.nlCritical[static_cast<size_t>(sIdx)]
                    });
                    scratch.hotNlPlan.push_back({3, idx});
                    break;
                }
                case StampKind::DFlipFlop: {
                    int32_t idx = static_cast<int32_t>(scratch.hotDffs.size());
                    scratch.hotDffs.push_back({
                        sIdx, st.clockNode, st.dNode, st.setNode, st.resetNode,
                        st.qNode, st.qBarNode, st.vddNode, st.vssNode,
                        block.nodeCount + st.sourceIndex, block.nodeCount + st.sourceIndex2,
                        st.stateIndex,
                        0, 0, 0, 0, 0, 0, 0, 0, 0, 0
                    });
                    scratch.hotNlPlan.push_back({4, idx});
                    break;
                }
                default:
                    scratch.hotNlPlan.push_back({255, sIdx});
                    break;
            }
        }
        scratch.touchedNonlinearRow0Cols.clear();
        for (int32_t off : scratch.touchedNonlinearMatrixOffsets) {
            if (off >= 0 && off < size) {
                scratch.touchedNonlinearRow0Cols.push_back(off);
            }
        }

        if (block.sparseSchedule.has_value()) {
            const auto& ss = *block.sparseSchedule;
            scratch.repivotedSchedule.reset();
            double cost = static_cast<double>(ss.sparseOps + ss.slots + size);
            double saving = static_cast<double>(ss.denseOps) / std::max(cost, 1.0);
            if (saving >= 4.0) {
                scratch.sparseValues.assign(static_cast<size_t>(ss.slots) + 1, 0.0);
                scratch.sparseScratchRhs.assign(ss.size, 0.0);
                scratch.sparseFactors.assign(ss.factorCount, 0.0);
                scratch.consecutiveFallbacks = 0;
                scratch.repivotAttempted = false;
                scratch.sparseAbandoned = false;
                scratch.sparseDropped = false;
                scratch.scheduleAdmitted = true;
                scratch.generatedKernel = findGeneratedKernel(ss);
                bindDirectSlots(bIdx);
            } else {
                scratch.sparseAbandoned = true;
                scratch.scheduleAdmitted = false;
                scratch.generatedKernel = nullptr;
                scratch.directSlotEligible = false;
            }
        }
        scratch.canUseSelectiveMatrixCopy = (block.sparseSchedule.has_value() && !scratch.sparseAbandoned);

        if (scratch.eliminate) {
            const auto& sp = block.stampPartition;
            scratch.portRows = sp.portRows;
            scratch.portCount = static_cast<int32_t>(sp.portRows.size());
            scratch.linearStampIndices = sp.linearStampIndices;
            scratch.nonlinearStampIndices = sp.nonlinearStampIndices;
            if (scratch.linearStampIndices.empty() && block.linear) {
                for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
                    scratch.linearStampIndices.push_back(static_cast<int32_t>(sIdx));
                }
            }

            std::vector<bool> isPort(size, false);
            for (int32_t pr : sp.portRows) {
                if (pr >= 0 && pr < size) isPort[pr] = true;
            }

            scratch.lRows.clear();
            scratch.portIndexOf.assign(size, -1);
            scratch.lIndexOf.assign(size, -1);

            for (int32_t i = 0; i < scratch.portCount; ++i) {
                scratch.portIndexOf[sp.portRows[i]] = i;
            }
            for (int32_t r = 0; r < size; ++r) {
                if (!isPort[r]) {
                    scratch.lIndexOf[r] = static_cast<int32_t>(scratch.lRows.size());
                    scratch.lRows.push_back(r);
                }
            }
            scratch.lCount = static_cast<int32_t>(scratch.lRows.size());

            int32_t pCount = scratch.portCount;
            int32_t lCount = scratch.lCount;

            scratch.linearMatrix.assign(size * size, 0.0);
            scratch.linearRhs.assign(size, 0.0);
            scratch.llMatrix.assign(lCount * lCount, 0.0);
            scratch.permutation.assign(lCount, 0);
            scratch.zMatrix.assign(pCount * lCount, 0.0);
            scratch.zRhsScratch.assign(lCount, 0.0);
            scratch.z0.assign(lCount, 0.0);
            scratch.z0Rhs.assign(lCount, 0.0);
            scratch.kReduced.assign(pCount * pCount, 0.0);
            scratch.uReduced.assign(pCount, 0.0);
            scratch.yCurrent.assign(pCount, 0.0);
            scratch.yNext.assign(pCount, 0.0);
            scratch.fullCurrent.assign(size, 0.0);
            scratch.fullNext.assign(size, 0.0);
            scratch.rawNl.assign(size * size, 0.0);
            scratch.rawNlRhs.assign(size, 0.0);
            scratch.reducedJacobian.assign(pCount * pCount, 0.0);
            scratch.reducedRhs.assign(pCount, 0.0);
            scratch.linearStampMatrixScratch.assign(static_cast<size_t>(size) * static_cast<size_t>(size), 0.0);
            scratch.linearStampEmptySolution.assign(static_cast<size_t>(size), 0.0);
            {
                // Only the matrix half is kept: the RHS cells are not used (the discard target
                // is never read), and an incomplete list here costs discard hygiene, not
                // correctness.
                std::vector<int32_t> touchedLinearRhsRows;
                collectTouchedCells(
                    block,
                    size,
                    scratch.nonConstantLinearStampIndices,
                    scratch.touchedLinearMatrixOffsets,
                    touchedLinearRhsRows
                );
            }
            scratch.cachedControlGeneration = -1;
        }
    }

    // Audio-path side tables: every per-sample string lookup below is resolved once here.
    // The maps stay for prepare/DC/reset; the sample loop only touches these pointers/indices.
    macroOut_.assign(program_.blocks.size(), 0.0);
    for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
        const auto& block = program_.blocks[bIdx];
        auto& scratch = blockScratch_[bIdx];
        auto biIt = blockIndexById_.find(block.id);
        auto resolveBlock = [&](const std::string& id) -> int32_t {
            auto it = blockIndexById_.find(id);
            return (it != blockIndexById_.end()) ? static_cast<int32_t>(it->second) : -1;
        };
        (void)biIt;
        if (block.router.has_value() && block.router->port.has_value()) {
            scratch.routerBlockIdx = resolveBlock(block.router->port->block);
        }
        if (block.router.has_value() && !block.router->controlId.empty()) {
            auto cIt = controlIndexByName_.find(block.router->controlId);
            scratch.routerControlIdx = (cIt != controlIndexByName_.end()) ? cIt->second : -1;
        }
        if (block.audioIn.has_value()) scratch.audioInBlockIdx = resolveBlock(block.audioIn->block);
        if (block.modulation.has_value()) scratch.modBlockIdx = resolveBlock(block.modulation->block);
        if (block.parameter.has_value()) scratch.paramBlockIdx = resolveBlock(block.parameter->block);
        if (block.clockLaw.has_value()) scratch.clockLawBlockIdx = resolveBlock(block.clockLaw->block);
        auto dcIt = composedDc_.find(block.id);
        scratch.composedDcPtr = (dcIt != composedDc_.end()) ? &dcIt->second : nullptr;
        if (block.kind != BlockKind::Composed) continue;
        // Fresh prepare re-arms the mode edge, exactly as clearing lastComposedPosition_ did.
        scratch.lastComposedPos = INT32_MIN;
        auto keysIt = composedStateKeys_.find(block.id);
        if (keysIt == composedStateKeys_.end()) continue;
        size_t nPos = block.positions.size();
        scratch.composedLineMaps.assign(nPos, nullptr);
        scratch.composedOpLines.assign(nPos, {});
        scratch.composedOpGateIdx.assign(nPos, {});
        scratch.composedOpDecayIdx.assign(nPos, {});
        scratch.composedMixTermIdx.assign(nPos, {});
        scratch.composedFilterPtrs.assign(nPos, nullptr);
        scratch.composedPitchPtrs.assign(nPos, nullptr);
        scratch.composedTrackerPtrs.assign(nPos, nullptr);
        size_t maxOps = 0;
        for (const auto& p : block.positions) maxOps = std::max(maxOps, p.ops.size());
        scratch.composedTemps.assign(maxOps, 0.0);
        scratch.pitchWindow.assign(TRACK_WINDOW, 0.0);
        for (size_t posIdx = 0; posIdx < nPos && posIdx < keysIt->second.size(); ++posIdx) {
            auto lIt = composedLines_.find(keysIt->second[posIdx]);
            if (lIt == composedLines_.end()) continue;
            scratch.composedLineMaps[posIdx] = &lIt->second;
            auto fIt = composedFilters_.find(keysIt->second[posIdx]);
            if (fIt != composedFilters_.end()) scratch.composedFilterPtrs[posIdx] = &fIt->second;
            auto pIt = composedPitch_.find(keysIt->second[posIdx]);
            if (pIt != composedPitch_.end()) scratch.composedPitchPtrs[posIdx] = &pIt->second;
            auto tIt = composedTracker_.find(keysIt->second[posIdx]);
            if (tIt != composedTracker_.end()) scratch.composedTrackerPtrs[posIdx] = &tIt->second;
            const auto& position = block.positions[posIdx];
            scratch.composedOpLines[posIdx].assign(position.ops.size(), nullptr);
            scratch.composedOpGateIdx[posIdx].assign(position.ops.size(), -1);
            scratch.composedOpDecayIdx[posIdx].assign(position.ops.size(), -1);
            scratch.composedMixTermIdx[posIdx].assign(position.ops.size(), {});
            for (size_t oIdx = 0; oIdx < position.ops.size(); ++oIdx) {
                const auto& op = position.ops[oIdx];
                if (!op.line.empty()) {
                    auto llIt = lIt->second.find(op.line);
                    scratch.composedOpLines[posIdx][oIdx] =
                        (llIt != lIt->second.end()) ? &llIt->second : nullptr;
                }
                if (op.length == PrimitiveOp::LengthMode::ClockedLine) {
                    // The pin's source is a `dc-source` in another block; resolve its
                    // block to an index once, and refuse a row no solution can address.
                    int32_t pinIdx = resolveBlock(op.clockedPinBlock);
                    if (pinIdx < 0) {
                        throw std::runtime_error("composed block \"" + block.id +
                            "\" names a clocked-line pin in block \"" + op.clockedPinBlock +
                            "\", which does not exist");
                    }
                    const auto& pinBlock = program_.blocks[static_cast<size_t>(pinIdx)];
                    if (pinBlock.kind != BlockKind::Mna) {
                        throw std::runtime_error("composed block \"" + block.id +
                            "\" names a clocked-line pin in block \"" + op.clockedPinBlock +
                            "\", which is not an MNA block");
                    }
                    int32_t rows = pinBlock.nodeCount + pinBlock.auxCount;
                    if (op.clockedPinRow < 0 || op.clockedPinRow >= rows) {
                        throw std::runtime_error("composed block \"" + block.id +
                            "\" names clocked-line pin row " + std::to_string(op.clockedPinRow) +
                            " outside block \"" + pinBlock.id + "\"'s " + std::to_string(rows) + " rows");
                    }
                    bool isSource = false;
                    for (const auto& stamp : pinBlock.stamps) {
                        if (stamp.kind == StampKind::DcSource &&
                            pinBlock.nodeCount + stamp.sourceIndex == op.clockedPinRow) {
                            isSource = true;
                            break;
                        }
                    }
                    if (!isSource) {
                        throw std::runtime_error("composed block \"" + block.id +
                            "\" names clocked-line pin row " + std::to_string(op.clockedPinRow) +
                            ", which is not a dc-source branch in block \"" + pinBlock.id + "\"");
                    }
                    program_.blocks[bIdx].positions[posIdx].ops[oIdx].clockedPinBlockIndex = pinIdx;
                }
                if (!op.gateControl.empty()) {
                    auto gIt = controlIndexByName_.find(op.gateControl);
                    scratch.composedOpGateIdx[posIdx][oIdx] =
                        (gIt != controlIndexByName_.end()) ? gIt->second : -1;
                }
                if (!op.decayControl.empty()) {
                    auto dIt = controlIndexByName_.find(op.decayControl);
                    scratch.composedOpDecayIdx[posIdx][oIdx] =
                        (dIt != controlIndexByName_.end()) ? dIt->second : -1;
                }
                if (!op.terms.empty()) {
                    auto& termIdx = scratch.composedMixTermIdx[posIdx][oIdx];
                    termIdx.assign(op.terms.size(), -1);
                    for (size_t tIdx = 0; tIdx < op.terms.size(); ++tIdx) {
                        if (!op.terms[tIdx].sweepControl.empty()) {
                            auto sIt = controlIndexByName_.find(op.terms[tIdx].sweepControl);
                            termIdx[tIdx] = (sIt != controlIndexByName_.end()) ? sIt->second : -1;
                        }
                    }
                }
            }
        }
    }

    solveOperatingPoint();
    settlePivotOrders();

    for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
        auto& scratch = blockScratch_[bIdx];
        scratch.matrix = scratch.baseMatrix;
        scratch.rhs = scratch.baseRhs;
    }
    lobatto_.clear();
    lobattoHalfBands_.clear();
    if (options_.lobatto) {
        prepareLobatto();
        primeLobattoOutput();
    }
}

void Engine::primeLobattoOutput() {
    if (lobattoHalfBands_.size() < 2) return;
    for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
        const auto& block = program_.blocks[bIdx];
        if (block.kind == BlockKind::Composed || !block.outputNode.has_value()) continue;
        const auto& previous = blockOperatingPoints_[bIdx];
        if (*block.outputNode >= static_cast<int32_t>(previous.size())) continue;
        const double rest = previous[*block.outputNode];
        lobattoHalfBands_[1].prime(rest);
        lobattoMidOut_ = rest;
    }
}

int32_t Engine::abandonedScheduleBlocks() const {
    int32_t count = 0;
    for (const auto& scratch : blockScratch_) {
        if (scratch.scheduleAdmitted && scratch.sparseAbandoned && !scratch.sparseDropped) {
            count++;
        }
    }
    return count;
}

int32_t Engine::droppedScheduleBlocks() const {
    int32_t count = 0;
    for (const auto& scratch : blockScratch_) {
        if (scratch.scheduleAdmitted && scratch.sparseDropped) {
            count++;
        }
    }
    return count;
}

// Validates each admitted block's shipped elimination order against the
// assembled operating-point matrix and drops collapsing orders to the dense
/**
 * The mid-run half of the pivot-guard contract: at the consecutive-trip
 * limit, re-pivot once from the current matrix instead of abandoning.
 * Mirrors `ReferenceRuntime.adoptMidRunRepivot` -- same inputs (stamped
 * matrix and rhs snapshotted before the dense fallback, plus the fallback's
 * answer), same rescue bar, same once-per-order semantics. Returns whether a
 * value-aware order was adopted; a refusal leaves the caller to abandon
 * exactly as before.
 */
bool Engine::adoptMidRunRepivot(
    size_t blockIdx,
    const std::vector<double>& matrix,
    const std::vector<double>& rhs,
    const double* denseAnswer,
    int32_t size
) {
    const auto& block = program_.blocks[blockIdx];
    if (block.kind != BlockKind::Mna || size <= 0 || !block.sparseSchedule.has_value()) {
        return false;
    }
    const SparseSchedule& active = blockScratch_[blockIdx].repivotedSchedule.has_value()
        ? *blockScratch_[blockIdx].repivotedSchedule
        : *block.sparseSchedule;
    std::optional<SparseSchedule> candidate =
        computeNumericRepivot(active, size, matrix, NUMERIC_REPIVOT_TAU);
    if (!candidate.has_value()) {
        return false;
    }
    std::vector<double> values(static_cast<size_t>(candidate->slots), 0.0);
    std::vector<double> scratchRhs(static_cast<size_t>(size), 0.0);
    std::vector<double> factors(static_cast<size_t>(candidate->factorCount), 0.0);
    std::vector<double> out(static_cast<size_t>(size), 0.0);
    const bool replayed = runSparseSchedule(
        *candidate, matrix.data(), rhs.data(),
        values.data(), scratchRhs.data(), factors.data(), out.data());
    double diffSquares = 0.0;
    double denseSquares = 0.0;
    for (int32_t i = 0; i < size; ++i) {
        const double difference = out[static_cast<size_t>(i)] - denseAnswer[i];
        diffSquares += difference * difference;
        denseSquares += denseAnswer[i] * denseAnswer[i];
    }
    const double disagreement = replayed
        ? std::sqrt(diffSquares) / std::max(std::sqrt(denseSquares), 1e-9)
        : std::numeric_limits<double>::infinity();
    if (!(disagreement <= SCHEDULE_VALIDATION_TOL)) {
        return false;
    }
    adoptRepivotedSchedule(blockIdx, std::move(*candidate));
    // The one attempt is spent: a second limit-hit on the adopted order
    // abandons rather than re-pivoting again.
    blockScratch_[blockIdx].repivotAttempted = true;
    return true;
}

void Engine::adoptRepivotedSchedule(size_t blockIdx, SparseSchedule candidate) {    auto& scratch = blockScratch_[blockIdx];
    int32_t size = scratch.size;
    scratch.sparseValues.assign(static_cast<size_t>(candidate.slots) + 1, 0.0);
    scratch.sparseScratchRhs.assign(static_cast<size_t>(size), 0.0);
    scratch.sparseFactors.assign(static_cast<size_t>(candidate.factorCount), 0.0);
    scratch.repivotedSchedule = std::move(candidate);
    scratch.sparseAbandoned = false;
    scratch.sparseDropped = false;
    scratch.consecutiveFallbacks = 0;
    scratch.repivotAttempted = false;
    scratch.generatedKernel = nullptr;
    scratch.canUseSelectiveMatrixCopy = true;
    scratch.matrixNeedsFullCopy = true;
    scratch.cachedSampleDt = -1.0;
    if (blockIdx < lobatto_.size()) lobatto_[blockIdx].matrixBuilt = false;
    bindDirectSlots(blockIdx);
    repivotedScheduleBlocks_ += 1;
}

// solve. This is `ReferenceRuntime.settlePivotOrders` in C++; the tolerance,
// the comparison metric and the drop semantics are identical by construction,
// so the two consoles keep agreeing on which blocks run sparsely.
//
// The shipped order was chosen from the stamp pattern alone, where every node
// diagonal reads as a pivot candidate because both consoles add `gmin` to it.
// Replaying a `1e-12` pivot against entries of order `1e2` is what makes the
// sparse and dense solves disagree (row 6: `boss-aw-2` never converges
// sparsely, in four iterations densely). Both solves run on the same assembled
// matrix here and their answers are compared; per-pivot ratios do not gate
// anything because they do not separate healthy blocks from broken ones.
void Engine::settlePivotOrders() {
    double dt = 1.0 / options_.sampleRate;
    for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
        const auto& block = program_.blocks[bIdx];
        auto& scratch = blockScratch_[bIdx];
        if (block.kind != BlockKind::Mna) continue;
        if (!block.sparseSchedule.has_value()) continue;
        if (!scratch.scheduleAdmitted || scratch.sparseAbandoned) continue;
        if (scratch.eliminate) continue;
        const auto& schedule = *block.sparseSchedule;
        int32_t size = scratch.size;
        if (size <= 0) continue;

        // Assemble the audio-structure Jacobian at the operating point: all
        // stamps at the solved voltages with zero input, plus gmin and the
        // ground overwrite -- the same matrix the first Newton iteration
        // stamps. `applyStamp` advances limiter histories and divider/clock
        // state, which belong to the audio run: everything it touches is
        // snapshotted and restored, and the state vector goes in as a copy.
        std::vector<double> matrix(static_cast<size_t>(size) * static_cast<size_t>(size), 0.0);
        std::vector<double> rhs(static_cast<size_t>(size), 0.0);
        std::vector<double> state = blockStates_[bIdx];
        const std::vector<double>& op = blockOperatingPoints_[bIdx];
        std::vector<double> opPadded(static_cast<size_t>(size), 0.0);
        for (int32_t i = 0; i < size && i < static_cast<int32_t>(op.size()); ++i) {
            opPadded[static_cast<size_t>(i)] = op[static_cast<size_t>(i)];
        }

        bool savedLimited = limitedIterate_;
        auto savedScratchDiode = scratch.diodeHistory;
        auto savedScratchBjt = scratch.bjtHistory;
        auto savedScratchTriode = scratch.triodeHistory;
        auto savedScratchOpamp = scratch.opampHistory;
        auto savedScratchOpampRaw = scratch.opampRawState;
        auto savedScratchFet = scratch.fetHistory;
        auto savedScratchShift = scratch.shiftGuard;
        auto savedScratchDbx = scratch.dbxGuard;
        for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
            applyStamp(block.stamps[sIdx], matrix.data(), rhs.data(), size, block, dt, state,
                opPadded.data(), 0.0, false, 1.0, static_cast<int32_t>(bIdx), static_cast<int32_t>(sIdx));
        }
        for (int32_t node = 1; node < block.nodeCount; ++node) {
            matrix[node * size + node] += GMIN_SIEMENS;
        }
        for (int32_t col = 0; col < size; ++col) {
            matrix[col] = 0.0;
        }
        matrix[0] = 1.0;
        rhs[0] = 0.0;
        limitedIterate_ = savedLimited;
        scratch.diodeHistory = savedScratchDiode;
        scratch.bjtHistory = savedScratchBjt;
        scratch.triodeHistory = savedScratchTriode;
        scratch.opampHistory = savedScratchOpamp;
        scratch.opampRawState = savedScratchOpampRaw;
        scratch.fetHistory = savedScratchFet;
        scratch.shiftGuard = savedScratchShift;
        scratch.dbxGuard = savedScratchDbx;

        // Both solves on the same matrix: the replay first (it only reads),
        // then the dense solve on a copy (it factorises in place).
        std::vector<double> values(static_cast<size_t>(schedule.slots), 0.0);
        std::vector<double> scratchRhs(static_cast<size_t>(size), 0.0);
        std::vector<double> factors(static_cast<size_t>(schedule.factorCount), 0.0);
        std::vector<double> sparseOut(static_cast<size_t>(size), 0.0);
        bool replayed = runSparseSchedule(schedule, matrix.data(), rhs.data(),
            values.data(), scratchRhs.data(), factors.data(), sparseOut.data());
        std::vector<double> denseMatrix = matrix;
        std::vector<double> denseRhs = rhs;
        std::vector<double> denseOut(static_cast<size_t>(size), 0.0);
        std::vector<int32_t> rowOrder(static_cast<size_t>(size), 0);
        solveDense(denseMatrix.data(), denseRhs.data(), size, rowOrder.data(), denseOut.data());
        double diffSquares = 0.0;
        double denseSquares = 0.0;
        for (int32_t i = 0; i < size; ++i) {
            double difference = sparseOut[static_cast<size_t>(i)] - denseOut[static_cast<size_t>(i)];
            diffSquares += difference * difference;
            denseSquares += denseOut[static_cast<size_t>(i)] * denseOut[static_cast<size_t>(i)];
        }
        double denseNorm = std::sqrt(denseSquares);
        double disagreement = replayed
            ? std::sqrt(diffSquares) / std::max(denseNorm, 1e-9)
            : std::numeric_limits<double>::infinity();
        // The value-aware order, computed always now rather than only when
        // the shipped order fails: threshold Markowitz over the schedule's
        // own filled pattern, replayed and compared to the same dense solve.
        std::optional<SparseSchedule> candidate =
            computeNumericRepivot(schedule, size, matrix, NUMERIC_REPIVOT_TAU);
        double candidateDisagreement = std::numeric_limits<double>::infinity();
        if (candidate.has_value()) {
            std::vector<double> candidateValues(static_cast<size_t>(candidate->slots), 0.0);
            std::vector<double> candidateRhs(static_cast<size_t>(size), 0.0);
            std::vector<double> candidateFactors(static_cast<size_t>(candidate->factorCount), 0.0);
            std::vector<double> candidateOut(static_cast<size_t>(size), 0.0);
            const bool candidateReplayed = runSparseSchedule(
                *candidate,
                matrix.data(),
                rhs.data(),
                candidateValues.data(),
                candidateRhs.data(),
                candidateFactors.data(),
                candidateOut.data()
            );
            double candidateDiffSquares = 0.0;
            double candidateDenseSquares = 0.0;
            for (int32_t i = 0; i < size; ++i) {
                const double difference =
                    candidateOut[static_cast<size_t>(i)] - denseOut[static_cast<size_t>(i)];
                candidateDiffSquares += difference * difference;
                candidateDenseSquares +=
                    denseOut[static_cast<size_t>(i)] * denseOut[static_cast<size_t>(i)];
            }
            candidateDisagreement = candidateReplayed
                ? std::sqrt(candidateDiffSquares) /
                    std::max(std::sqrt(candidateDenseSquares), 1e-9)
                : std::numeric_limits<double>::infinity();
        }
        if (disagreement <= SCHEDULE_VALIDATION_TOL) {
            // The shipped order validates. Replace it only on a refinement:
            // the candidate reaches the audio-agreement bar while the shipped
            // order does not, by an order of magnitude, without meaningful
            // fill cost -- unless the shipped order is past the marginal line
            // and validates by less than an order of magnitude, in which case
            // correctness waives the cost. Same predicate as `ReferenceRuntime`'s
            // `shouldRefinePivotOrder` -- ties keep shipped.
            if (candidate.has_value() && shouldRefinePivotOrder(
                    disagreement, candidateDisagreement,
                    static_cast<double>(schedule.sparseOps),
                    static_cast<double>(schedule.slots),
                    static_cast<double>(candidate->sparseOps),
                    static_cast<double>(candidate->slots))) {
                adoptRepivotedSchedule(bIdx, std::move(*candidate));
                continue;
            }
            continue;
        }
        // The shipped order failed on the real matrix. Before giving the
        // block up, try the value-aware order computed above: adoption needs
        // the same tolerance the shipped order failed; a refused or
        // still-disagreeing candidate drops to dense exactly as before.
        if (candidate.has_value() && candidateDisagreement <= SCHEDULE_VALIDATION_TOL) {
            adoptRepivotedSchedule(bIdx, std::move(*candidate));
            continue;
        }
        scratch.sparseAbandoned = true;
        scratch.sparseDropped = true;
        scratch.canUseSelectiveMatrixCopy = false;
    }
}

void Engine::reset() {
    scheduleSolves_ = 0;
    scheduleFallbacks_ = 0;
    predictorSeeds_ = 0;
    oneIterationSolves_ = 0;
    totalIterations_ = 0;
    lastHostInput_ = 0.0;
    timeStepCutSamples_ = 0;
    // The resampler's histories are streaming state, like the capacitor
    // states below: cleared, never rebuilt, so a reset run starts clean and
    // renders identically to a freshly prepared one.
    for (auto& stage : resampleUp_) stage.reset();
    for (auto& stage : resampleDown_) stage.reset();
    // The Lobatto integrator's streaming state is cleared the same way: its two half-bands, the mid output the
    // output half-band is waiting for, the composed blocks' mid-pass outputs and each block's stage vectors (a
    // composed block's tap reads them). The stage matrices are rebuilt from the controls on the next sample.
    for (auto& stage : lobattoHalfBands_) stage.reset();
    lobattoMidOut_ = 0.0;
    std::fill(lobattoMacroMid_.begin(), lobattoMacroMid_.end(), 0.0);
    for (auto& lob : lobatto_) {
        for (LobattoStage* stage : { &lob.mid, &lob.end }) {
            std::fill(stage->x.begin(), stage->x.end(), 0.0);
            stage->needFull = true;
        }
        lob.controlGen = 0;
        lob.matrixBuilt = false;
    }
    for (auto& s : blockStates_) {
        std::fill(s.begin(), s.end(), 0.0);
    }
    for (size_t blockIndex = 0; blockIndex < blockScratch_.size(); ++blockIndex) {
        auto& scratch = blockScratch_[blockIndex];
        scratch.cachedControlGeneration = -1;
        scratch.cachedSampleDt = -1.0;
        scratch.matrix = scratch.baseMatrix;
        scratch.rhs = scratch.baseRhs;
        // Board-p2 row 16: reset restores the base matrix (and the pivot
        // settle below re-solves DC over it), so the next audio solve must
        // take the full iteration-0 copy; see `iterate`.
        scratch.matrixNeedsFullCopy = true;
        // The predictor ring is streaming state: a reset run starts with no history.
        scratch.predictorX1.clear();
        scratch.predictorX2.clear();
        scratch.predictorX3.clear();
        scratch.predictorChain = 0;
        scratch.predictorOrder = 0;
        // **Abandonment is measured state, and `reset()` clears measured state.** It was the
        // one thing here that survived, so a block that gave its schedule up under one
        // operating condition stayed dense for the life of the engine even after the condition
        // that collapsed its pivot was gone. Re-arming costs at most one more run of
        // `SCHEDULE_CONSECUTIVE_FALLBACK_LIMIT` fallbacks (about twenty samples) if the block
        // genuinely does not suit its order. Gated on `scheduleAdmitted` because the
        // predicted-saving floor also sets `sparseAbandoned`, and those blocks have no buffers.
        // Drops re-enter here too, as undecided rather than re-armed: `settlePivotOrders()`
        // re-decides them against the fresh operating point at the end of this function, so
        // a dropped order is never silently replayed and never sticky past new evidence.
        if (scratch.scheduleAdmitted) {
            scratch.sparseAbandoned = false;
            scratch.sparseDropped = false;
            scratch.consecutiveFallbacks = 0;
            scratch.repivotAttempted = false;
            scratch.canUseSelectiveMatrixCopy = true;
            // A re-pivoted order is a decision made against one operating point;
            // like a drop, it is re-decided against the fresh one rather than
            // carried over. Re-arm the generated-kernel lookup for the original
            // schedule, which `settlePivotOrders()` may keep or replace again.
            const auto& block = program_.blocks[blockIndex];
            if (scratch.repivotedSchedule.has_value()) {
                scratch.repivotedSchedule.reset();
                if (block.sparseSchedule.has_value()) {
                    scratch.sparseValues.assign(
                        static_cast<size_t>(block.sparseSchedule->slots) + 1, 0.0);
                    scratch.sparseScratchRhs.assign(
                        static_cast<size_t>(block.sparseSchedule->size), 0.0);
                    scratch.sparseFactors.assign(
                        static_cast<size_t>(block.sparseSchedule->factorCount), 0.0);
                }
            }
            scratch.generatedKernel = block.sparseSchedule.has_value()
                ? findGeneratedKernel(*block.sparseSchedule)
                : nullptr;
            bindDirectSlots(blockIndex);
        }
        std::fill(scratch.diodeHistory.begin(), scratch.diodeHistory.end(), 0.0);
        std::fill(scratch.bjtHistory.begin(), scratch.bjtHistory.end(), std::make_pair(0.0, 0.0));
        std::fill(scratch.triodeHistory.begin(), scratch.triodeHistory.end(), TriodeHistory{});
        std::fill(scratch.opampHistory.begin(), scratch.opampHistory.end(), OpAmpHistory{});
        std::fill(scratch.opampRawState.begin(), scratch.opampRawState.end(), 0.0);
        std::fill(scratch.fetHistory.begin(), scratch.fetHistory.end(), FetHistory{});
        std::fill(scratch.shiftGuard.begin(), scratch.shiftGuard.end(), -1);
        for (auto& g : scratch.dbxGuard) g = {-1, -1, -1, -1};
        std::fill(scratch.springOut.begin(), scratch.springOut.end(), 0.0);
        std::fill(scratch.springLive.begin(), scratch.springLive.end(), 0);
        // lastComposedPos intentionally untouched: reset() never cleared the map either,
        // so a re-armed engine keeps the mode edge it had (bit-identical hold behavior).
    }
    std::fill(macroOut_.begin(), macroOut_.end(), 0.0);
    for (auto& [_, lines] : composedLines_) {
        for (auto& [__, line] : lines) {
            std::fill(line.buffer.begin(), line.buffer.end(), 0.0);
            line.writeIndex = 0;
            // A clocked line's history is not only its audio buffer: the phase ring, the
            // integrated phase, the absolute write count and the read index all decide
            // which sample is read. Left behind, `reset()` makes the line read a history a
            // fresh engine never had -- measured on `pt2399ClockDerivedDelay` Time=0, the
            // first echo moved from sample 3517 on a fresh engine to 29237 after 17011
            // samples and a reset. Clearing `initialized` is what makes the first tap
            // re-seed from the operating point, exactly as `prepare()` leaves it to.
            if (line.clocked.has_value()) {
                line.clocked->initialized = false;
                line.clocked->phase = 0.0;
                line.clocked->writeAbs = 0;
                line.clocked->readIndex = 0;
                line.clocked->pendingSeconds = 0.0;
                std::fill(
                    line.clocked->phaseRing.begin(),
                    line.clocked->phaseRing.end(),
                    0.0);
            }
        }
    }
    for (auto& [_, perBlock] : composedPitch_) {
        for (auto& [__, st] : perBlock) {
            std::fill(st.buffer.begin(), st.buffer.end(), 0.0);
            st.writeAbs = 0;
            st.readAbs = 0.0;
        }
    }
    for (auto& [_, perBlock] : composedTracker_) {
        for (auto& [__, st] : perBlock) {
            std::fill(st.buffer.begin(), st.buffer.end(), 0.0);
            st.writeAbs = 0;
            st.sinceUpdate = TRACK_HOP;
            st.estimate = 0.0;
        }
    }
    for (auto& [_, dc] : composedDc_) {
        dc.dcEstimate = 0.0;
        dc.dcOperatingPoint = 0.0;
    }
    for (auto& [_, filters] : composedFilters_) {
        for (auto& comb : filters.combs) {
            std::fill(comb.buffer.begin(), comb.buffer.end(), 0.0);
            comb.index = 0;
            comb.dcX1 = 0.0;
            comb.dcY1 = 0.0;
            comb.primed = false;
        }
        for (auto& ap : filters.allpasses) {
            std::fill(ap.buffer.begin(), ap.buffer.end(), 0.0);
            ap.index = 0;
        }
    }
    // (macroOut_ zeroed with the scratch histories above; the string map is gone.)
    solveOperatingPoint();
    // Re-decided, not re-armed: the re-arm above cleared every admitted block's
    // drop as undecided, and the fresh operating point is what judges it, exactly
    // as `prepare()` does. Without this, `reset()` would replay collapsing orders
    // while `droppedScheduleBlocks()` still reported them dropped.
    settlePivotOrders();
    if (!lobatto_.empty()) primeLobattoOutput();
}

void Engine::setControl(std::string_view controlId, double position) {
    auto it = controlPositions_.find(std::string(controlId));
    if (it != controlPositions_.end()) {
        const double was = it->second;
        it->second = position;
        // A press of a momentary control -- a rising edge -- times the tap, exactly as the TS
        // console: the sample clock at this call, the interval since the previous press.
        if (was < 0.5 && position >= 0.5 && options_.sampleRate > 0.0) {
            for (const auto& ctrl : program_.controls) {
                if (ctrl.id != controlId || !ctrl.momentary) continue;
                // Tap state by resolved control index (was a string-keyed map entry).
                auto tapIdxIt = controlIndexByName_.find(std::string(controlId));
                if (tapIdxIt == controlIndexByName_.end() ||
                    tapIdxIt->second < 0 ||
                    static_cast<size_t>(tapIdxIt->second) >= tapByControl_.size()) break;
                auto& tap = tapByControl_[static_cast<size_t>(tapIdxIt->second)];
                const int64_t now = static_cast<int64_t>(elapsedSamples_);
                if (ctrl.tapPresses <= 0) {
                    if (tap.lastPress >= 0 && now > tap.lastPress) {
                        tap.intervalSeconds = static_cast<double>(now - tap.lastPress) / options_.sampleRate;
                    }
                } else {
                    // The TS console's tap law: a run within the timeout, its mean interval once long enough.
                    const bool inRun = tap.lastPress >= 0 && tap.runStart >= 0 &&
                        static_cast<double>(now - tap.lastPress) / options_.sampleRate <= ctrl.tapTimeoutSeconds;
                    if (inRun) {
                        tap.runCount += 1;
                    } else {
                        tap.runStart = now;
                        tap.runCount = 1;
                    }
                    if (tap.runCount >= ctrl.tapPresses && now > tap.runStart) {
                        tap.intervalSeconds = static_cast<double>(now - tap.runStart) /
                            static_cast<double>(tap.runCount - 1) / options_.sampleRate;
                    }
                }
                tap.lastPress = now;
                break;
            }
        }
        controlGeneration_++;
        // A press of a latch's toggle flips it, as the TS console does, before anything reads it.
        if (was < 0.5 && position >= 0.5) {
            for (const auto& ctrl : program_.controls) {
                if (ctrl.latchToggledBy.empty() || ctrl.latchToggledBy != controlId) continue;
                setControl(ctrl.id, getControl(ctrl.id) >= 0.5 ? 0.0 : 1.0);
            }
        }

        auto idxIt = controlIndexByName_.find(std::string(controlId));
        if (idxIt != controlIndexByName_.end() && idxIt->second < static_cast<int32_t>(controlValues_.size())) {
            controlValues_[idxIt->second] = position;
        }

        for (const auto& block : program_.blocks) {
            if (block.kind == BlockKind::Composed && block.clockControl.has_value() && block.clockControl->controlId == controlId) {
                // **Every position, not just the running one.** A knob moved while the
                // pedal sits in one mode must still have moved the others' lines, or the
                // first sample after a switch plays a length the knob left behind.
                if (options_.sampleRate > 0.0) {
                    const auto& cc = *block.clockControl;
                    double frac = controlTaperFraction(cc.taper, taperTableForControl(cc.controlId), position);
                    double r = cc.ohmsAtControlMin + frac * (cc.ohmsAtControlMax - cc.ohmsAtControlMin);
                    double delaySec = cc.offsetSeconds + cc.stages * cc.formulaConstant * r * cc.farads;
                    for (size_t posIdx = 0; posIdx < block.positions.size(); ++posIdx) {
                        auto lIt = composedLines_.find(composedStateKey(block.id, posIdx));
                        if (lIt == composedLines_.end()) continue;
                        for (auto& [_, line] : lIt->second) {
                            line.targetLengthSamples = std::max(0.0, delaySec * composedRate());
                        }
                    }
                }
            }
        }
    }
}

double Engine::getControl(std::string_view controlId) const {
    auto it = controlPositions_.find(std::string(controlId));
    if (it != controlPositions_.end()) {
        return it->second;
    }
    return 0.5;
}

const std::vector<TaperTablePoint>* Engine::taperTableForControl(const std::string& controlId) const {
    for (const auto& ctrl : program_.controls) {
        if (ctrl.id == controlId) {
            return ctrl.taperTable.size() >= 2 ? &ctrl.taperTable : nullptr;
        }
    }
    return nullptr;
}

int32_t Engine::setSupply(int32_t blockIndex, int32_t sourceIndex, double volts, double sourceOhms) {
    // Validate everything before changing anything: the whole call is atomic.
    if (!std::isfinite(volts)) return 4;
    if (!std::isfinite(sourceOhms) || sourceOhms < 0.0) return 5;
    if (blockIndex < 0 || static_cast<size_t>(blockIndex) >= program_.blocks.size()) return 1;
    auto& block = program_.blocks[static_cast<size_t>(blockIndex)];
    if (block.kind != BlockKind::Mna) return 2;
    std::vector<size_t> matched;
    for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
        const auto& stamp = block.stamps[sIdx];
        if (stamp.kind == StampKind::DcSource && stamp.sourceIndex == sourceIndex) {
            matched.push_back(sIdx);
        }
    }
    if (matched.empty()) return 3;
    bool alreadyMatches = true;
    for (size_t sIdx : matched) {
        const auto& stamp = block.stamps[sIdx];
        if (stamp.volts != volts || stamp.sourceOhms != sourceOhms) {
            alreadyMatches = false;
            break;
        }
    }
    // Reapplying identical values changes nothing: no rebuild, no generation bump.
    if (alreadyMatches) return 0;
    for (size_t sIdx : matched) {
        block.stamps[sIdx].volts = volts;
        block.stamps[sIdx].sourceOhms = sourceOhms;
    }
    // Before prepare() there are no cached matrices yet: prepare() builds from the
    // replaced stamps, exactly like the TypeScript runtime's pre-prepare path.
    if (!prepared_ || static_cast<size_t>(blockIndex) >= blockScratch_.size()) return 0;
    auto& scratch = blockScratch_[static_cast<size_t>(blockIndex)];
    if (scratch.baseMatrix.empty() || scratch.size <= 0) return 0;

    // Rebuild this block's cached base matrix exactly the way prepare() builds it:
    // fold the constant stamps (dc-source is constant) with an empty state at zero
    // input, then GMIN plus the ground-row pin. Pattern-derived index lists are
    // value-independent and stay as they are.
    int32_t size = scratch.size;
    const auto& sp = block.stampPartition;
    std::vector<double> emptyState(static_cast<size_t>(block.stateCount) * 2 + 16, 0.0);
    std::vector<double> emptySolution(static_cast<size_t>(size), 0.0);
    double dt = options_.sampleRate > 0.0 ? 1.0 / options_.sampleRate : 1.0 / 48000.0;
    std::fill(scratch.baseMatrix.begin(), scratch.baseMatrix.end(), 0.0);
    std::fill(scratch.baseRhs.begin(), scratch.baseRhs.end(), 0.0);
    for (int32_t cIdx : sp.constantStampIndices) {
        if (cIdx >= 0 && static_cast<size_t>(cIdx) < block.stamps.size()) {
            applyStamp(
                block.stamps[static_cast<size_t>(cIdx)],
                scratch.baseMatrix.data(),
                scratch.baseRhs.data(),
                size,
                block,
                dt,
                emptyState,
                emptySolution.data(),
                0.0,
                false,
                1.0,
                blockIndex,
                cIdx
            );
        }
    }
    for (int32_t node = 1; node < block.nodeCount; ++node) {
        scratch.baseMatrix[node * size + node] += GMIN_SIEMENS;
    }
    for (int32_t col = 0; col < size; ++col) {
        scratch.baseMatrix[0 * size + col] = 0.0;
    }
    scratch.baseMatrix[0] = 1.0;
    scratch.baseRhs[0] = 0.0;
    // Invalidate every cache derived from the base matrix: the non-eliminated
    // control/sample path (cachedControlGen) and the eliminated factorisation
    // (cachedControlGeneration) both rebuild on next use. The sparse schedule
    // and its generated kernel are value-independent and need nothing.
    controlGeneration_++;
    return 0;
}

std::vector<double> Engine::solveByGminStepping(size_t blockIdx, double dt, std::vector<double>& state, int32_t size) {
    std::vector<double> guess(size, 0.0);
    std::vector<double> solution(size, 0.0);

    for (double gmin = GMIN_STEPPING_START_SIEMENS; gmin > GMIN_SIEMENS; gmin /= GMIN_STEPPING_RATIO) {
        auto pass = iterate(blockIdx, 0.0, dt, state, guess, solution.data(), true, gmin, 1.0);
        if (!isAllFinite(solution)) {
            return {};
        }
        guess = solution;
    }
    auto settled = iterate(blockIdx, 0.0, dt, state, guess, solution.data(), true, GMIN_SIEMENS, 1.0);
    if (settled.converged && isAllFinite(solution)) {
        return solution;
    }
    return {};
}

std::vector<double> Engine::solveBySourceStepping(size_t blockIdx, double dt, std::vector<double>& state, int32_t size) {
    std::vector<double> guess(size, 0.0);
    std::vector<double> solution(size, 0.0);
    double scale = 0.0;
    double stepSize = 0.1;
    int32_t failures = 0;

    while (scale < 1.0) {
        double nextScale = std::min(1.0, scale + stepSize);
        auto pass = iterate(blockIdx, 0.0, dt, state, guess, solution.data(), true, GMIN_SIEMENS, nextScale);

        if (pass.converged && isAllFinite(solution)) {
            scale = nextScale;
            guess = solution;
            stepSize = std::min(0.2, stepSize * 1.5);
            failures = 0;
        } else {
            stepSize /= 2.0;
            failures++;
            if (stepSize < SOURCE_STEPPING_MIN_STEP_SIZE || failures > SOURCE_STEPPING_MAX_FAILURES) {
                return {};
            }
        }
    }
    return guess;
}

void Engine::solveOperatingPoint() {
    double dt = 1.0 / options_.sampleRate;
    for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
        const auto& block = program_.blocks[bIdx];
        if (block.kind != BlockKind::Mna) continue;

        auto& scratch = blockScratch_[bIdx];
        auto& state = blockStates_[bIdx];
        int32_t size = scratch.size;

        std::vector<double> start(size, 0.0);
        for (const auto& seed : block.operatingPointSeeds) {
            if (seed.node > 0 && seed.node < size) {
                start[seed.node] = seed.initialVolts;
            }
        }

        std::vector<double> solution(size, 0.0);
        auto res = iterate(bIdx, 0.0, dt, state, start, solution.data(), true, GMIN_SIEMENS, 1.0);

        if (!res.converged || !isAllFinite(solution)) {
            solution = solveByGminStepping(bIdx, dt, state, size);
            if (solution.empty()) {
                solution = solveBySourceStepping(bIdx, dt, state, size);
            }
        }

        if (solution.empty() || !isAllFinite(solution)) {
            continue;
        }

        blockOperatingPoints_[bIdx] = solution;

        for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
            const auto& stamp = block.stamps[sIdx];
            if (stamp.kind == StampKind::Capacitor) {
                state[stamp.stateIndex] = solution[stamp.a] - solution[stamp.b];
                state[stamp.stateIndex + 1] = 0.0;
            } else if (stamp.kind == StampKind::Inductor) {
                state[stamp.stateIndex] = 0.0;
                state[stamp.stateIndex + 1] = (solution[stamp.a] - solution[stamp.b]) / DC_INDUCTOR_SHORT_OHMS;
            } else if (stamp.kind == StampKind::IdealOpAmp) {
                if (stamp.railHigh.has_value() && stamp.railLow.has_value()) {
                    // Seed from the solved OUTPUT (inverse tanh map), mirroring the TS
                    // console: the full-gain product of the solved differential seeds
                    // every linear stage as railed, and a weak DC loop cannot walk
                    // that back. Clamped at tanh(8), exactly the ±8-halfSwing bound.
                    double hs = opAmpHalfSwing(*stamp.railHigh, *stamp.railLow);
                    double centre = (*stamp.railHigh + *stamp.railLow) / 2.0;
                    double unit = (solution[stamp.output] - centre) / hs;
                    double t = std::tanh(8.0);
                    if (unit > t) unit = t;
                    if (unit < -t) unit = -t;
                    double raw = hs * std::atanh(unit);
                    scratch.opampRawState[sIdx] = raw;
                }
            }
        }

        for (int32_t si = 0; si < block.stateCount; si += 2) {
            state[si] += 5e-6 * ((si >> 1) + 1);
        }
    }

    for (const auto& block : program_.blocks) {
        // Delay-line compositions only, mirroring the macro loop above:
        // reverb macros own DC-field-less reverbState, so a reverb
        // composition seeds nothing, exactly like its macro.
        if (block.kind != BlockKind::Composed) continue;
        auto dcIt = composedDc_.find(block.id);
        if (dcIt == composedDc_.end()) continue;
        // "Is this a delay-line composition?" -- a reverb composition owns no DC fields
        // and seeds nothing. Asked across every position, because the block is one or
        // the other whichever program is selected.
        bool ownsDelayLines = false;
        for (const auto& candidate : block.positions) {
            if (!candidate.lineDelaySeconds.empty()) { ownsDelayLines = true; break; }
        }
        if (!ownsDelayLines) continue;
        if (block.audioIn.has_value()) {
            auto inIt = blockIndexById_.find(block.audioIn->block);
            if (inIt != blockIndexById_.end()) {
                size_t inIdx = inIt->second;
                int32_t node = block.audioIn->node;
                if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[inIdx].size())) {
                    double tap = blockOperatingPoints_[inIdx][node];
                    dcIt->second.dcEstimate = tap;
                    dcIt->second.dcOperatingPoint = tap;
                    // Delay lines start filled with the settled input minus the
                    // operating point the macro source adds back (the AC rest,
                    // mirroring TS): filling raw tap would double-count DC
                    // through the first repeat exactly as an unstripped push
                    // would. Lines only; filter-only compositions untouched.
                    double fillValue = tap - dcIt->second.dcOperatingPoint;
                    auto kIt = composedStateKeys_.find(block.id);
                    if (kIt != composedStateKeys_.end()) {
                        for (size_t posIdx = 0; posIdx < block.positions.size() && posIdx < kIt->second.size(); ++posIdx) {
                            const auto& position = block.positions[posIdx];
                            bool hasTap = false;
                            for (const auto& op : position.ops) {
                                if (op.op == PrimitiveOp::Op::DelayTap || op.op == PrimitiveOp::Op::DelayTapFractional ||
                                    op.op == PrimitiveOp::Op::DelayTapReverse) {
                                    hasTap = true;
                                    break;
                                }
                            }
                            if (!hasTap) continue;
                            auto lIt = composedLines_.find(kIt->second[posIdx]);
                            if (lIt == composedLines_.end()) continue;
                            for (auto& [_, line] : lIt->second) {
                                std::fill(line.buffer.begin(), line.buffer.end(), fillValue);
                            }
                        }
                    }
                }
            }
        }
    }
}

// Mirrors reference-runtime.ts `opAmpStepDamping`: the factor the Newton update is scaled by so that
// no railed op-amp's (band-clamped) differential moves further than its step cap and no op-amp output
// node moves further than one full swing, or 1. Reads the history the stamps wrote this iteration, in
// stamp order, with the stamp's own arithmetic for the band; the two consoles must agree to the operation.
double Engine::opAmpStepDamping(size_t blockIdx, const double* current, const double* next, double dt, bool dc) {
    const auto& scratch = blockScratch_[blockIdx];
    double damping = 1.0;
    for (const auto& oa : scratch.fastOpAmpDamp) {
        const auto& h = scratch.opampHistory[static_cast<size_t>(oa.sIdx)];
        if (!(h.cap > 0.0)) continue;
        double halfSwing = oa.halfSwing;
        double linearWidth = dc ? (halfSwing / oa.openLoopGain) : oa.linearWidth;
        double band = OPAMP_DIFFERENTIAL_BAND * linearWidth;
        double nextPinDifferential = next[oa.plus] - next[oa.minus];
        double nextDifferential = clamp(oa.offset == 0.0 ? nextPinDifferential : nextPinDifferential + oa.offset, -band, band);
        double magnitude = std::abs(nextDifferential - h.differential);
        if (magnitude > h.cap) {
            damping = std::min(damping, h.cap / magnitude);
        }
        double swing = 2.0 * halfSwing;
        double outputStep = std::abs(next[oa.output] - current[oa.output]);
        if (outputStep > swing) {
            damping = std::min(damping, swing / outputStep);
        }
    }
    return damping;
}

Engine::SolveResult Engine::iterate(
    size_t blockIdx,
    double input,
    double dt,
    std::vector<double>& state,
    const std::vector<double>& start,
    double* outSolution,
    bool dc,
    double gmin,
    double sourceScale
) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    int32_t size = scratch.size;

    // On a standard audio pass of a nonlinear block the seed is the predicted start (see
    // `recordNewtonSolution`), falling back to `start`. `start` itself stays the previous
    // solution for the fold reseed below. The same predicate as the reference's
    // `predictorPass`, including its `oversample > 1` gate: at factor 1 nothing seeds and
    // nothing records.
    const bool predictorPass = oversample_ > 1 && !dc && (sourceScale == 1.0) && (gmin == GMIN_SIEMENS) && !block.linear;
    const double* seed = predictorPass ? predictedNewtonStart(scratch, size) : nullptr;
    if (seed != nullptr) {
        predictorSeeds_++;
        for (int32_t i = 0; i < size; ++i) {
            scratch.solutionA[i] = seed[i];
        }
    } else {
        for (int32_t i = 0; i < size; ++i) {
            scratch.solutionA[i] = start[i];
        }
    }
    double* current = scratch.solutionA.data();
    double* next = scratch.solutionB.data();

    int32_t iterations = options_.maxNewtonIterations;
    SolveResult res;

    bool isStandardAudioPass = !dc && (sourceScale == 1.0) && (gmin == GMIN_SIEMENS) && !scratch.sampleMatrix.empty();

    bool relaxing = false;
    double alpha = kNewtonRelaxationFactor;
    double bestDelta = HUGE_VAL;
    int32_t noImprovement = 0;
    int32_t foldStreak = 0;
    int32_t foldReseeds = 0;
    int32_t lastWorstNode = -1;
    int32_t lastWorstSign = 0;
    for (int32_t iter = 0; iter < iterations; ++iter) {
        res.used = iter + 1;
        limitedIterate_ = false;
        limitedOpampValid_ = false;
#ifdef V2_PROFILE_TIMERS
        auto t_assemble_start = std::chrono::high_resolution_clock::now();
#endif

        bool usedDirectSlot = false;
        if (isStandardAudioPass) {
            const bool canDirectSlot = !dc && block.sparseSchedule.has_value() && !scratch.sparseAbandoned &&
                                       scratch.directSlotEligible && scratch.sampleSparseValuesValid;
            if (canDirectSlot) {
                usedDirectSlot = true;
                const SparseSchedule& activeSchedule = scratch.repivotedSchedule.has_value()
                    ? *scratch.repivotedSchedule
                    : *block.sparseSchedule;
                std::memcpy(scratch.sparseValues.data(), scratch.sampleSparseValues.data(),
                            static_cast<size_t>(activeSchedule.slots) * sizeof(double));
                std::memcpy(scratch.sparseScratchRhs.data(), scratch.sampleRhs.data(),
                            static_cast<size_t>(size) * sizeof(double));
                applyHotNonlinearStampsDirectSlot(
                    blockIdx,
                    scratch.sparseValues.data(),
                    scratch.sparseScratchRhs.data(),
                    state,
                    current
                );
                scratch.sparseScratchRhs[0] = 0.0;
            } else {
                if (iter == 0) {
                    bool useUnionCopy = scratch.canUseSelectiveMatrixCopy && !scratch.matrixNeedsFullCopy;
                    if (useUnionCopy) {
                        const auto& offsets = (scratch.fastSampleEligible && dt == scratch.cachedSampleDt)
                            ? scratch.touchedNonlinearMatrixOffsets
                            : scratch.touchedUnionMatrixOffsets;
                        for (int32_t offset : offsets) {
                            scratch.matrix[offset] = scratch.sampleMatrix[offset];
                        }
                        for (int32_t row : scratch.touchedUnionRhsRows) {
                            scratch.rhs[row] = scratch.sampleRhs[row];
                        }
                    } else {
                        std::memcpy(scratch.matrix.data(), scratch.sampleMatrix.data(), size * size * sizeof(double));
                        std::memcpy(scratch.rhs.data(), scratch.sampleRhs.data(), size * sizeof(double));
                        scratch.matrixNeedsFullCopy = false;
                    }
                } else {
                    if (scratch.canUseSelectiveMatrixCopy && !scratch.touchedNonlinearMatrixOffsets.empty()) {
                        for (int32_t offset : scratch.touchedNonlinearMatrixOffsets) {
                            scratch.matrix[offset] = scratch.sampleMatrix[offset];
                        }
                        for (int32_t row : scratch.touchedNonlinearRhsRows) {
                            scratch.rhs[row] = scratch.sampleRhs[row];
                        }
                    } else {
                        std::memcpy(scratch.matrix.data(), scratch.sampleMatrix.data(), size * size * sizeof(double));
                        std::memcpy(scratch.rhs.data(), scratch.sampleRhs.data(), size * sizeof(double));
                    }
                }

                applyHotNonlinearStamps(blockIdx, scratch.matrix.data(), scratch.rhs.data(), size, dt, state, current, input);

                if (scratch.canUseSelectiveMatrixCopy) {
                    for (int32_t col : scratch.touchedNonlinearRow0Cols) {
                        scratch.matrix[col] = 0.0;
                    }
                } else {
                    for (int32_t col = 0; col < size; ++col) {
                        scratch.matrix[col] = 0.0;
                    }
                }
                scratch.matrix[0] = 1.0;
                scratch.rhs[0] = 0.0;
            }
        } else {
            std::fill(scratch.matrix.begin(), scratch.matrix.end(), 0.0);
            std::fill(scratch.rhs.begin(), scratch.rhs.end(), 0.0);

            for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
                applyStamp(block.stamps[sIdx], scratch.matrix.data(), scratch.rhs.data(), size, block, dt, state, current, input, dc, sourceScale, static_cast<int32_t>(blockIdx), static_cast<int32_t>(sIdx));
            }

            for (int32_t node = 1; node < block.nodeCount; ++node) {
                scratch.matrix[node * size + node] += gmin;
            }

            // Ground is node 0
            for (int32_t col = 0; col < size; ++col) {
                scratch.matrix[0 * size + col] = 0.0;
            }
            scratch.matrix[0] = 1.0;
            scratch.rhs[0] = 0.0;
        }
#ifdef V2_PROFILE_TIMERS
        auto t_assemble_end = std::chrono::high_resolution_clock::now();
        profile_assemble_ns_ += std::chrono::duration_cast<std::chrono::nanoseconds>(t_assemble_end - t_assemble_start).count();
        auto t_factor_start = std::chrono::high_resolution_clock::now();
#endif
        // **The static schedule is an AUDIO-PATH plan, and `dc` is a different matrix.**
        //
        // A DC pass is not the transient system with different numbers in it: capacitors stamp
        // nothing at all (`applyStamp`'s `if (dc) break;`), inductors stamp a short instead of
        // `dt/2L`, and `solveByGminStepping` walks the diagonal from 1e-3 down. The compiler
        // chose this block's pivot order under the transient assumption that a capacitor's
        // `2C/dt` is always there, so in DC a pivot the order depends on is exactly zero, the
        // guard trips, and the solve falls to dense -- correctly, but at the cost of running the
        // schedule first and, after `SCHEDULE_CONSECUTIVE_FALLBACK_LIMIT` of them, of setting
        // `sparseAbandoned` for the life of the engine. Measured 2026-09-18: `boss-ch-1` burned
        // all 64 fallbacks inside `prepare()` and never took the sparse path for a single audio
        // sample; five more packets lost `canUseSelectiveMatrixCopy` the same way; `boss-tw-1`
        // had its operating point *computed* by that unstable solve and then needed ~64
        // iterations per sample forever after (17.9x real time, 2% converged), against 3.0
        // iterations and 0.80x once the DC solve is left to the dense path.
        //
        // Giving DC its own schedule would be the alternative and it is not worth it: the DC
        // solve runs once per `prepare()`/`reset()` and its cost is not on any budget, while
        // dense partial pivoting is the numerically stronger method and is what this path
        // wanted anyway. See `thoughts/shared/2026-09-18-sparse-schedule-runtime-audit.md` §4.
        if (!dc && block.sparseSchedule.has_value() && !scratch.sparseAbandoned) {
            scheduleSolves_++;
            // A re-pivoted block runs the order chosen from the operating-point
            // matrix; everything downstream (gather, replay, fallback) is the
            // same machinery.
            const SparseSchedule& activeSchedule = scratch.repivotedSchedule.has_value()
                ? *scratch.repivotedSchedule
                : *block.sparseSchedule;
            bool ok = false;
            if (usedDirectSlot) {
                if (scratch.generatedKernel != nullptr) {
                    ok = scratch.generatedKernel(
                        scratch.sparseValues.data(),
                        scratch.sparseScratchRhs.data(),
                        scratch.sparseFactors.data(),
                        next,
                        SCHEDULE_PIVOT_FLOOR
                    );
                    if (ok) kernelSolves_++;
                } else {
                    ok = runSparseSchedulePreGathered(
                        activeSchedule,
                        scratch.sparseValues.data(),
                        scratch.sparseScratchRhs.data(),
                        scratch.sparseFactors.data(),
                        next
                    );
                }
                if (!ok) {
                    // Rare pivot fallback: rebuild dense matrix & rhs cleanly from sampleMatrix
                    // by replaying the exact post-limiting operating point already stored in
                    // history (never re-running pnjlim/opamp limiting a second time on the same
                    // Newton iteration).
                    std::memcpy(scratch.matrix.data(), scratch.sampleMatrix.data(), size * size * sizeof(double));
                    std::memcpy(scratch.rhs.data(), scratch.sampleRhs.data(), size * sizeof(double));
                    replayHotNonlinearStampsToDense(blockIdx, scratch.matrix.data(), scratch.rhs.data(), size, state, current);
                    for (int32_t col = 0; col < size; ++col) scratch.matrix[col] = 0.0;
                    scratch.matrix[0] = 1.0;
                    scratch.rhs[0] = 0.0;
                    scratch.matrixNeedsFullCopy = true;
                }
            } else if (scratch.generatedKernel != nullptr) {
                const int32_t* __restrict offsets = activeSchedule.gatherOffsets.data();
                double* __restrict values = scratch.sparseValues.data();
                for (int32_t slot = 0; slot < activeSchedule.slots; ++slot) {
                    values[slot] = scratch.matrix[static_cast<size_t>(offsets[slot])];
                }
                std::memcpy(
                    scratch.sparseScratchRhs.data(),
                    scratch.rhs.data(),
                    static_cast<size_t>(scratch.size) * sizeof(double)
                );
                ok = scratch.generatedKernel(
                    values,
                    scratch.sparseScratchRhs.data(),
                    scratch.sparseFactors.data(),
                    next,
                    SCHEDULE_PIVOT_FLOOR
                );
                if (ok) kernelSolves_++;
            } else {
                ok = runSparseSchedule(
                    activeSchedule,
                    scratch.matrix.data(),
                    scratch.rhs.data(),
                    scratch.sparseValues.data(),
                    scratch.sparseScratchRhs.data(),
                    scratch.sparseFactors.data(),
                    next
                );
            }
            if (ok) {
                scratch.consecutiveFallbacks = 0;
            } else {
                scheduleFallbacks_++;
                scratch.consecutiveFallbacks++;
                scratch.canUseSelectiveMatrixCopy = false;
                if (scratch.consecutiveFallbacks >= SCHEDULE_CONSECUTIVE_FALLBACK_LIMIT &&
                    !scratch.repivotAttempted) {
                    // The old shape abandoned here, silently dense for the rest
                    // of the run after paying for both solvers on every one of
                    // the 64 trips. Re-pivot once from the current matrix
                    // instead; only a refused or still-disagreeing re-pivot
                    // abandons. `solveDense` destroys the matrix and rhs, so
                    // the re-pivot's inputs are snapshotted first -- once per
                    // order, on this trip only. Mirrors `ReferenceRuntime`'s
                    // iterate fallback exactly.
                    scratch.repivotAttempted = true;
                    std::vector<double> matrixCopy = scratch.matrix;
                    std::vector<double> rhsCopy = scratch.rhs;
                    solveDense(scratch.matrix.data(), scratch.rhs.data(), size, scratch.denseRowOrder.data(), next);
                    if (isStandardAudioPass) {
                        std::memcpy(scratch.matrix.data(), scratch.sampleMatrix.data(), size * size * sizeof(double));
                        std::memcpy(scratch.rhs.data(), scratch.sampleRhs.data(), size * sizeof(double));
                    }
                    if (!adoptMidRunRepivot(blockIdx, matrixCopy, rhsCopy, next, size)) {
                        scratch.sparseAbandoned = true;
                    }
                } else {
                    if (scratch.consecutiveFallbacks >= SCHEDULE_CONSECUTIVE_FALLBACK_LIMIT) {
                        scratch.sparseAbandoned = true;
                    }
                    solveDense(scratch.matrix.data(), scratch.rhs.data(), size, scratch.denseRowOrder.data(), next);
                    if (isStandardAudioPass) {
                        std::memcpy(scratch.matrix.data(), scratch.sampleMatrix.data(), size * size * sizeof(double));
                        std::memcpy(scratch.rhs.data(), scratch.sampleRhs.data(), size * sizeof(double));
                    }
                }
            }
        } else {
            solveDense(scratch.matrix.data(), scratch.rhs.data(), size, scratch.denseRowOrder.data(), next);
            if (isStandardAudioPass) {
                std::memcpy(scratch.matrix.data(), scratch.sampleMatrix.data(), size * size * sizeof(double));
                std::memcpy(scratch.rhs.data(), scratch.sampleRhs.data(), size * sizeof(double));
            }
        }
#ifdef V2_PROFILE_TIMERS
        auto t_factor_end = std::chrono::high_resolution_clock::now();
        profile_factor_ns_ += std::chrono::duration_cast<std::chrono::nanoseconds>(t_factor_end - t_factor_start).count();
        // Backsub is inside solveDense (factor+backsub together) — count it with factor for dense
        auto t_converge_start = std::chrono::high_resolution_clock::now();
#endif

        // Mirrors reference-runtime.ts: the op-amp step limiter damps the whole update (see
        // `opAmpStepDamping`), before relaxation, so the iterate stays where its tangent was taken.
        {
            double damping = (dc || (freeNewton_ && kFreeDamp)) ? 1.0 : opAmpStepDamping(blockIdx, current, next, dt, dc);
            if (damping < 1.0) {
                for (int32_t i = 0; i < size; ++i) {
                    next[i] = current[i] + damping * (next[i] - current[i]);
                }
            }
        }
        if (relaxing) {
            for (int32_t i = 0; i < size; ++i) {
                next[i] = current[i] + alpha * (next[i] - current[i]);
            }
        }

        double delta = 0.0;
        int32_t worstNodeNow = -1;
        bool nonFiniteIterate = false;
        bool withinTol = convergencePass(next, current, size, delta, worstNodeNow, &nonFiniteIterate);
        // Mirrors reference-runtime.ts: non-contracting means circling, not marching. The brake
        // engages and tightens only when the worst node's step has reversed since the last iteration.
        const double worstStep = (worstNodeNow >= 0) ? (next[worstNodeNow] - current[worstNodeNow]) : 0.0;
        const int32_t worstSign = (worstStep > 0.0) ? 1 : (worstStep < 0.0 ? -1 : 0);
        const bool reversed = dc || (worstNodeNow == lastWorstNode && worstSign != 0 && lastWorstSign != 0 && worstSign != lastWorstSign);
        lastWorstNode = worstNodeNow;
        lastWorstSign = worstSign;

        if (delta < bestDelta * 0.999) {
            bestDelta = delta;
            noImprovement = 0;
            if (relaxing) {
                if (delta < 0.05) {
                    relaxing = false;
                    alpha = kNewtonRelaxationFactor;
                } else {
                    alpha = std::min(kNewtonRelaxationFactor, alpha * 1.15);
                }
            }
        } else {
            noImprovement += reversed ? 1 : 0;
            if (!relaxing) {
                if (!(freeNewton_ && kFreeDamp) && noImprovement >= kNewtonNonContractingLimit &&
                    iter >= kNewtonRelaxationEarliestIteration) {
                    relaxing = true;
                    noImprovement = 0;
                }
            } else {
                if (noImprovement >= kNewtonNonContractingLimit) {
                    alpha = std::max(0.2, alpha * 0.7);
                    noImprovement = 0;
                }
            }
        }

        bool convergedNow = block.linear || (withinTol && !limitedIterate_);
#ifdef V2_PROFILE_TIMERS
        auto t_converge_end = std::chrono::high_resolution_clock::now();
        profile_converge_ns_ += std::chrono::duration_cast<std::chrono::nanoseconds>(t_converge_end - t_converge_start).count();
        profile_totalIters_++;
#endif

        std::swap(current, next);

        if (nonFiniteIterate) {
            // **The attempt can no longer converge, so it is abandoned here.**
            //
            // A non-finite unknown is not a hard iterate: every device law, the Jacobian and the
            // right-hand side are evaluated at it, so a NaN propagates through the stamps to
            // every row that touches the node and into the linear solve -- there is no state the
            // iteration can return from. The engine already treats a non-finite answer as a
            // failed sample (`processMnaBlock` holds it); waiting for the cap only spends the
            // remaining iterations on it. This breaks out with the same verdict and leaves the
            // same non-finite solution for the caller's own check, so nothing downstream can
            // tell the difference except the iteration count.
            nonFiniteAbandons_++;
            nonFiniteAbandonIterations_ += iter + 1;
            res.converged = false;
            res.used = iter + 1;
            break;
        }

        if (convergedNow) {
            res.converged = true;
            break;
        }
        // Mirrors reference-runtime.ts `iterate`: a fold is reseeded on the other rail, once.
        foldStreak = (limitedOpampValid_ && limitedOpamp_.folded) ? foldStreak + 1 : 0;
        // Mirrors reference-runtime.ts: re-armed, each fresh floor streak earns another reseed; odd
        // reseeds go to the rail the sample started on (the physical continuation), even ones opposite.
        if (!dc && limitedOpampValid_ && foldStreak >= OPAMP_FOLD_STREAK) {
            foldReseeds += 1;
            foldStreak = 0;
            const LimitedOpamp lo = limitedOpamp_;
            const bool wasHigh = (lo.output < static_cast<int32_t>(start.size()) ? start[lo.output] : lo.centre) >= lo.centre;
            const bool toHigh = (foldReseeds % 2 == 1) ? wasHigh : !wasHigh;
            current[lo.output] = toHigh ? lo.railHigh : lo.railLow;
            const OpAmpHistory seeded{ toHigh ? lo.band : -lo.band, 0.0, lo.maxStep };
            blockScratch_[static_cast<size_t>(lo.blockIndex)].opampHistory[static_cast<size_t>(lo.stampIdx)] = seeded;
            relaxing = false;
            alpha = kNewtonRelaxationFactor;
            bestDelta = HUGE_VAL;
            noImprovement = 0;
        }
    }

    if (!res.converged) {
        convergencePass(current, next, size, res.worstDelta, res.worstNode);
    }

    if (predictorPass) {
        recordNewtonSolution(scratch, current, size, res.converged, res.used);
    }

    std::memcpy(outSolution, current, size * sizeof(double));
    return res;
}

// Order-`order` extrapolation of a block's converged-solution history (the mirror of the
// reference's `extrapolateNewtonStart`) written into `out`: the previous solution, the
// linear `2*x1 - x2`, or the quadratic `3*x1 - 3*x2 + x3`, with the reference's operand
// order so the doubles agree bit for bit. Returns false, writing nothing, when the chain is
// shorter than the order needs.
static bool extrapolateNewtonStart(const BlockScratch& scratch, int32_t order, int32_t size, double* out) {
    const size_t n = static_cast<size_t>(size);
    const auto& x1 = scratch.predictorX1;
    const auto& x2 = scratch.predictorX2;
    const auto& x3 = scratch.predictorX3;
    if (order == 0) {
        if (scratch.predictorChain < 1 || x1.size() != n) return false;
        for (int32_t i = 0; i < size; ++i) out[i] = x1[i];
        return true;
    }
    if (order == 1) {
        if (scratch.predictorChain < 2 || x1.size() != n || x2.size() != n) return false;
        for (int32_t i = 0; i < size; ++i) out[i] = 2.0 * x1[i] - x2[i];
        return true;
    }
    if (scratch.predictorChain < 3 || x1.size() != n || x2.size() != n || x3.size() != n) return false;
    for (int32_t i = 0; i < size; ++i) out[i] = 3.0 * x1[i] - 3.0 * x2[i] + x3[i];
    return true;
}

const double* Engine::predictedNewtonStart(BlockScratch& scratch, int32_t size) {
    if (scratch.predictorOrder == 0) {
        return nullptr;
    }
    if (scratch.predictorCandidate.size() != static_cast<size_t>(size)) {
        scratch.predictorCandidate.assign(static_cast<size_t>(size), 0.0);
    }
    return extrapolateNewtonStart(scratch, scratch.predictorOrder, size, scratch.predictorCandidate.data())
        ? scratch.predictorCandidate.data()
        : nullptr;
}

void Engine::recordNewtonSolution(BlockScratch& scratch, const double* solution, int32_t size, bool converged, int32_t used) {
    // Mirrors `ReferenceRuntime.recordNewtonSolution`. The predictor is the one place a
    // console decides something from its own history, so the decision -- which order, and
    // therefore which first iterate -- must be the same on both consoles wherever the
    // inputs are: same scoring, same strict comparisons, same tie rule, same gate, same
    // double arithmetic in the same order.
    if (!converged) {
        scratch.predictorChain = 0;
        scratch.predictorOrder = 0;
        return;
    }
    const size_t n = static_cast<size_t>(size);
    const auto& x1 = scratch.predictorX1;
    const auto& x2 = scratch.predictorX2;
    const auto& x3 = scratch.predictorX3;
    const bool has1 = scratch.predictorChain >= 1 && x1.size() == n;
    const bool has2 = has1 && scratch.predictorChain >= 2 && x2.size() == n;
    const bool has3 = has2 && scratch.predictorChain >= 3 && x3.size() == n;
    double error0 = has1 ? 0.0 : HUGE_VAL;
    double error1 = has2 ? 0.0 : HUGE_VAL;
    double error2 = has3 ? 0.0 : HUGE_VAL;
    if (has1) {
        for (int32_t index = 0; index < size; ++index) {
            const double s = solution[index];
            const double magnitude = std::abs(s);
            const double v1 = x1[index];
            const double ratio0 = std::abs(v1 - s) /
                (NEWTON_RELATIVE_TOLERANCE * std::max(std::abs(v1), magnitude) + NEWTON_VOLTAGE_TOLERANCE);
            if (ratio0 > error0) error0 = ratio0;
            if (!has2) continue;
            const double v2 = x2[index];
            const double guess1 = 2.0 * v1 - v2;
            const double ratio1 = std::abs(guess1 - s) /
                (NEWTON_RELATIVE_TOLERANCE * std::max(std::abs(guess1), magnitude) + NEWTON_VOLTAGE_TOLERANCE);
            if (ratio1 > error1) error1 = ratio1;
            if (!has3) continue;
            const double guess2 = 3.0 * v1 - 3.0 * v2 + x3[index];
            const double ratio2 = std::abs(guess2 - s) /
                (NEWTON_RELATIVE_TOLERANCE * std::max(std::abs(guess2), magnitude) + NEWTON_VOLTAGE_TOLERANCE);
            if (ratio2 > error2) error2 = ratio2;
        }
    }
    // Strictly better only: a tie keeps the lower order, so a flat signal (where every
    // order predicts the same point) stays on the previous-solution start.
    int32_t best = 0;
    double bestError = error0;
    if (error1 < bestError) {
        best = 1;
        bestError = error1;
    }
    if (error2 < bestError) {
        best = 2;
    }
    // Smooth-regime gate: extrapolate only after a solve that took at most two iterations
    // (one step and one check -- the floor). See the reference for the measurement.
    if (used > 2) {
        best = 0;
    }
    scratch.predictorOrder = best;
    if (used == 1) {
        oneIterationSolves_++;
    }
    // Rotate the ring without allocating: the oldest buffer receives the new solution.
    std::swap(scratch.predictorX3, scratch.predictorX2);
    std::swap(scratch.predictorX2, scratch.predictorX1);
    if (scratch.predictorX1.size() != n) {
        scratch.predictorX1.assign(n, 0.0);
    }
    for (int32_t index = 0; index < size; ++index) {
        scratch.predictorX1[index] = solution[index];
    }
    scratch.predictorChain += 1;
}

void Engine::buildLinearBackground(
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
) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    int32_t size = scratch.size;

    bool isStandardAudioPass = !dc && (sourceScale == 1.0) && (gmin == GMIN_SIEMENS) && !scratch.baseMatrix.empty();

    if (isStandardAudioPass) {
        std::memcpy(outRhs, scratch.baseRhs.data(), size * sizeof(double));
        // Board-p2 row 77: every non-constant linear stamp's matrix write is a function of its
        // own constants, `dt` and the control positions -- never of the input, the capacitor
        // state or the sample index (the sources and the companion state live in the RHS). On a
        // cached standard pass `linearMatrix` therefore already holds every value the loop
        // below would write, so the matrix copy and the stamps' matrix writes are skipped and
        // only the RHS is rebuilt. `linearStampMatrixScratch` receives the writes (they are
        // already in `linearMatrix`); its touched cells are cleared so it cannot grow across
        // samples.
        double* stampMatrix = matrixCurrent ? scratch.linearStampMatrixScratch.data() : outMatrix;
        if (matrixCurrent) {
            for (int32_t off : scratch.touchedLinearMatrixOffsets) {
                stampMatrix[off] = 0.0;
            }
        } else {
            std::memcpy(outMatrix, scratch.baseMatrix.data(), size * size * sizeof(double));
        }

        const double* emptySolution = scratch.linearStampEmptySolution.data();
        for (int32_t idx : scratch.nonConstantLinearStampIndices) {
            const auto& stamp = block.stamps[idx];
            applyStamp(stamp, stampMatrix, outRhs, size, block, dt, state, emptySolution, input, false, 1.0, blockIndex, idx);
        }

        if (!matrixCurrent) {
            for (int32_t col = 0; col < size; ++col) {
                outMatrix[0 * size + col] = 0.0;
            }
            outMatrix[0] = 1.0;
        }
        outRhs[0] = 0.0;
    } else {
        std::memset(outMatrix, 0, size * size * sizeof(double));
        std::memset(outRhs, 0, size * sizeof(double));

        const double* emptySolution = scratch.linearStampEmptySolution.data();
        for (int32_t idx : stampIndices) {
            const auto& stamp = block.stamps[idx];
            applyStamp(stamp, outMatrix, outRhs, size, block, dt, state, emptySolution, input, dc, sourceScale, blockIndex, idx);
        }

        for (int32_t node = 1; node < block.nodeCount; ++node) {
            outMatrix[node * size + node] += gmin;
        }
        for (int32_t col = 0; col < size; ++col) {
            outMatrix[0 * size + col] = 0.0;
        }
        outMatrix[0] = 1.0;
        outRhs[0] = 0.0;
    }
}

Engine::SolveResult Engine::iterateEliminated(
    size_t blockIdx,
    double input,
    double dt,
    std::vector<double>& state,
    const std::vector<double>& start,
    double* outSolution,
    bool dc,
    double gmin,
    double sourceScale
) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    int32_t size = scratch.size;
    int32_t portCount = scratch.portCount;
    int32_t lCount = scratch.lCount;
    const auto& portRows = scratch.portRows;
    const auto& lRows = scratch.lRows;
    const auto& portIndexOf = scratch.portIndexOf;
    const auto& lIndexOf = scratch.lIndexOf;

    // Board-p2 row 77: the linear background's matrix is the same on every sample of a
    // standard audio pass whose control generation has not moved, so it is rebuilt only when
    // the elimination below is. The RHS (input, companion state, time-varying sources) is
    // always rebuilt.
    const bool standardAudioPass = !dc && (sourceScale == 1.0) && (gmin == GMIN_SIEMENS) && !scratch.baseMatrix.empty();
    const bool rebuildElimination = dc || gmin != GMIN_SIEMENS || scratch.cachedControlGeneration != controlGeneration_;

    buildLinearBackground(
        blockIdx,
        scratch.linearStampIndices,
        dt,
        state,
        input,
        dc,
        gmin,
        sourceScale,
        static_cast<int32_t>(blockIdx),
        scratch.linearMatrix.data(),
        scratch.linearRhs.data(),
        standardAudioPass && !rebuildElimination
    );

    if (rebuildElimination) {
        for (int32_t i = 0; i < lCount; ++i) {
            int32_t gRow = lRows[i];
            for (int32_t j = 0; j < lCount; ++j) {
                scratch.llMatrix[i * lCount + j] = scratch.linearMatrix[gRow * size + lRows[j]];
            }
        }
        factorLU(scratch.llMatrix.data(), lCount, scratch.permutation.data());

        for (int32_t p = 0; p < portCount; ++p) {
            int32_t gP = portRows[p];
            for (int32_t i = 0; i < lCount; ++i) {
                scratch.zRhsScratch[i] = scratch.linearMatrix[lRows[i] * size + gP];
            }
            solveLU(scratch.llMatrix.data(), lCount, scratch.permutation.data(), scratch.zRhsScratch.data(), &scratch.zMatrix[p * lCount]);
        }

        for (int32_t p = 0; p < portCount; ++p) {
            int32_t gP = portRows[p];
            for (int32_t j = 0; j < portCount; ++j) {
                scratch.kReduced[p * portCount + j] = scratch.linearMatrix[gP * size + portRows[j]];
            }
            for (int32_t i = 0; i < lCount; ++i) {
                double mPL = scratch.linearMatrix[gP * size + lRows[i]];
                if (mPL == 0.0) continue;
                for (int32_t j = 0; j < portCount; ++j) {
                    scratch.kReduced[p * portCount + j] -= mPL * scratch.zMatrix[j * lCount + i];
                }
            }
        }
        if (!dc && gmin == GMIN_SIEMENS) {
            scratch.cachedControlGeneration = controlGeneration_;
        } else {
            scratch.cachedControlGeneration = -1;
        }
    }

    for (int32_t i = 0; i < lCount; ++i) {
        scratch.z0Rhs[i] = scratch.linearRhs[lRows[i]];
    }
    solveLU(scratch.llMatrix.data(), lCount, scratch.permutation.data(), scratch.z0Rhs.data(), scratch.z0.data());

    for (int32_t p = 0; p < portCount; ++p) {
        int32_t gP = portRows[p];
        double u = scratch.linearRhs[gP];
        for (int32_t i = 0; i < lCount; ++i) {
            double mPL = scratch.linearMatrix[gP * size + lRows[i]];
            if (mPL == 0.0) continue;
            u -= mPL * scratch.z0[i];
        }
        scratch.uReduced[p] = u;
    }

    auto reconstructFull = [&](const double* y, double* full) {
        for (int32_t i = 0; i < lCount; ++i) {
            double val = scratch.z0[i];
            for (int32_t p = 0; p < portCount; ++p) {
                val -= scratch.zMatrix[p * lCount + i] * y[p];
            }
            full[lRows[i]] = val;
        }
        for (int32_t p = 0; p < portCount; ++p) {
            full[portRows[p]] = y[p];
        }
    };

    // The predicted start (see `recordNewtonSolution`), falling back to `start`: the same
    // rule as `iterate`, applied through the port unknowns the reduced solve iterates on.
    const bool predictorPass = oversample_ > 1 && !dc && (sourceScale == 1.0) && (gmin == GMIN_SIEMENS) && !block.linear;
    const double* seed = predictorPass ? predictedNewtonStart(scratch, size) : nullptr;
    if (seed != nullptr) {
        predictorSeeds_++;
        for (int32_t p = 0; p < portCount; ++p) {
            scratch.yCurrent[p] = seed[portRows[p]];
        }
    } else {
        for (int32_t p = 0; p < portCount; ++p) {
            scratch.yCurrent[p] = start[portRows[p]];
        }
    }
    reconstructFull(scratch.yCurrent.data(), scratch.fullCurrent.data());

    int32_t iterations = options_.maxNewtonIterations;
    SolveResult res;
    double* current = scratch.fullCurrent.data();
    double* next = scratch.fullNext.data();
    double* yCurrentArr = scratch.yCurrent.data();
    double* yNextArr = scratch.yNext.data();

    bool relaxing = false;
    double alpha = kNewtonRelaxationFactor;
    double bestDelta = HUGE_VAL;
    int32_t noImprovement = 0;
    for (int32_t iter = 0; iter < iterations; ++iter) {
        res.used = iter + 1;
        limitedIterate_ = false;
        limitedOpampValid_ = false;
#ifdef V2_PROFILE_TIMERS
        auto t_assemble_start = std::chrono::high_resolution_clock::now();
#endif

        for (int32_t p = 0; p < portCount; ++p) {
            int32_t gP = portRows[p];
            std::memset(&scratch.rawNl[gP * size], 0, size * sizeof(double));
            scratch.rawNlRhs[gP] = 0.0;
        }

        for (int32_t nlIdx : scratch.nonlinearStampIndices) {
            applyStamp(block.stamps[nlIdx], scratch.rawNl.data(), scratch.rawNlRhs.data(), size, block, dt, state, current, input, dc, sourceScale, static_cast<int32_t>(blockIdx), nlIdx);
        }

        for (int32_t p = 0; p < portCount; ++p) {
            int32_t gP = portRows[p];
            for (int32_t j = 0; j < portCount; ++j) {
                scratch.reducedJacobian[p * portCount + j] = scratch.kReduced[p * portCount + j];
            }
            double rhsValue = scratch.uReduced[p];
            const double* rawRow = &scratch.rawNl[gP * size];
            for (int32_t c = 0; c < size; ++c) {
                double val = rawRow[c];
                if (val == 0.0) continue;
                int32_t pIdx = portIndexOf[c];
                if (pIdx != -1) {
                    scratch.reducedJacobian[p * portCount + pIdx] += val;
                    continue;
                }
                int32_t lIdx = lIndexOf[c];
                for (int32_t j = 0; j < portCount; ++j) {
                    scratch.reducedJacobian[p * portCount + j] -= val * scratch.zMatrix[j * lCount + lIdx];
                }
                rhsValue -= val * scratch.z0[lIdx];
            }
            rhsValue += scratch.rawNlRhs[gP];
            scratch.reducedRhs[p] = rhsValue;
        }
#ifdef V2_PROFILE_TIMERS
        auto t_assemble_end = std::chrono::high_resolution_clock::now();
        profile_assemble_ns_ += std::chrono::duration_cast<std::chrono::nanoseconds>(t_assemble_end - t_assemble_start).count();
        auto t_factor_start = std::chrono::high_resolution_clock::now();
#endif

        solveDense(scratch.reducedJacobian.data(), scratch.reducedRhs.data(), portCount, scratch.denseRowOrder.data(), yNextArr);
#ifdef V2_PROFILE_TIMERS
        auto t_factor_end = std::chrono::high_resolution_clock::now();
        profile_factor_ns_ += std::chrono::duration_cast<std::chrono::nanoseconds>(t_factor_end - t_factor_start).count();
        auto t_converge_start = std::chrono::high_resolution_clock::now();
#endif
        if (relaxing) {
            for (int32_t i = 0; i < portCount; ++i) {
                yNextArr[i] = yCurrentArr[i] + alpha * (yNextArr[i] - yCurrentArr[i]);
            }
        }
        reconstructFull(yNextArr, next);

        bool elimWithinTol = convergencePass(next, current, size, res.worstDelta, res.worstNode);
        const double delta = res.worstDelta;
        if (delta < bestDelta * 0.999) {
            bestDelta = delta;
            noImprovement = 0;
            if (relaxing) {
                if (delta < 0.05) {
                    relaxing = false;
                    alpha = kNewtonRelaxationFactor;
                } else {
                    alpha = std::min(kNewtonRelaxationFactor, alpha * 1.15);
                }
            }
        } else {
            noImprovement += 1;
            if (!relaxing) {
                if (noImprovement >= kNewtonNonContractingLimit &&
                    iter >= kNewtonRelaxationEarliestIteration) {
                    relaxing = true;
                    noImprovement = 0;
                }
            } else {
                if (noImprovement >= kNewtonNonContractingLimit) {
                    alpha = std::max(0.2, alpha * 0.7);
                    noImprovement = 0;
                }
            }
        }

        bool convergedNow = elimWithinTol && !limitedIterate_;
#ifdef V2_PROFILE_TIMERS
        auto t_converge_end = std::chrono::high_resolution_clock::now();
        profile_converge_ns_ += std::chrono::duration_cast<std::chrono::nanoseconds>(t_converge_end - t_converge_start).count();
        profile_totalIters_++;
#endif

        std::swap(current, next);
        std::swap(yCurrentArr, yNextArr);

        if (convergedNow) {
            res.converged = true;
            break;
        }
    }

    if (predictorPass) {
        recordNewtonSolution(scratch, current, size, res.converged, res.used);
    }

    std::memcpy(outSolution, current, size * sizeof(double));
    return res;
}

void Engine::bindDirectSlots(size_t blockIdx) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    scratch.directSlotEligible = false;
    scratch.sampleSparseValuesValid = false;
    if (!block.sparseSchedule.has_value() || scratch.sparseAbandoned || scratch.eliminate) return;
    for (const auto& entry : scratch.hotNlPlan) {
        if (entry.kind == 255) return;
    }
    const SparseSchedule& sched = scratch.repivotedSchedule.has_value()
        ? *scratch.repivotedSchedule
        : *block.sparseSchedule;
    const int32_t size = scratch.size;
    const int32_t dummy = sched.slots;
    std::unordered_map<int32_t, int32_t> offToSlot;
    offToSlot.reserve(static_cast<size_t>(sched.slots) * 2);
    for (int32_t s = 0; s < sched.slots; ++s) {
        offToSlot[sched.gatherOffsets[static_cast<size_t>(s)]] = s;
    }
    auto slotOf = [&](int32_t r, int32_t c) -> int32_t {
        if (r == 0) return dummy;
        auto it = offToSlot.find(r * size + c);
        return it != offToSlot.end() ? it->second : dummy;
    };
    for (auto& d : scratch.hotDiodes) {
        d.slotAA = slotOf(d.anode, d.anode);
        d.slotBB = slotOf(d.cathode, d.cathode);
        d.slotAB = slotOf(d.anode, d.cathode);
        d.slotBA = slotOf(d.cathode, d.anode);
    }
    for (auto& oa : scratch.hotOpAmps) {
        oa.slotOutRow = slotOf(oa.output, oa.row);
        oa.slotRowOut = slotOf(oa.row, oa.output);
        oa.slotRowPlus = slotOf(oa.row, oa.plus);
        oa.slotRowMinus = slotOf(oa.row, oa.minus);
    }
    for (auto& q : scratch.hotBjts) {
        q.slotBB = slotOf(q.base, q.base);
        q.slotBC = slotOf(q.base, q.collector);
        q.slotBE = slotOf(q.base, q.emitter);
        q.slotCB = slotOf(q.collector, q.base);
        q.slotCC = slotOf(q.collector, q.collector);
        q.slotCE = slotOf(q.collector, q.emitter);
        q.slotEB = slotOf(q.emitter, q.base);
        q.slotEC = slotOf(q.emitter, q.collector);
        q.slotEE = slotOf(q.emitter, q.emitter);
    }
    for (auto& f : scratch.hotFets) {
        f.slotDG = slotOf(f.drain, f.gate);
        f.slotDD = slotOf(f.drain, f.drain);
        f.slotDS = slotOf(f.drain, f.source);
        f.slotSG = slotOf(f.source, f.gate);
        f.slotSD = slotOf(f.source, f.drain);
        f.slotSS = slotOf(f.source, f.source);
        f.slotGG = slotOf(f.gate, f.gate);
        f.slotGD = slotOf(f.gate, f.drain);
        f.slotGS = slotOf(f.gate, f.source);
    }
    for (auto& ff : scratch.hotDffs) {
        ff.slotRQ_Q = slotOf(ff.rowQ, ff.qNode);
        ff.slotQ_RQ = slotOf(ff.qNode, ff.rowQ);
        ff.slotRQ_Vss = slotOf(ff.rowQ, ff.vssNode);
        ff.slotVss_RQ = slotOf(ff.vssNode, ff.rowQ);
        ff.slotRQ_RQ = slotOf(ff.rowQ, ff.rowQ);
        ff.slotRQb_Qb = slotOf(ff.rowQbar, ff.qBarNode);
        ff.slotQb_RQb = slotOf(ff.qBarNode, ff.rowQbar);
        ff.slotRQb_Vss = slotOf(ff.rowQbar, ff.vssNode);
        ff.slotVss_RQb = slotOf(ff.vssNode, ff.rowQbar);
        ff.slotRQb_RQb = slotOf(ff.rowQbar, ff.rowQbar);
    }
    scratch.sampleSparseValues.assign(static_cast<size_t>(sched.slots), 0.0);
    scratch.directSlotEligible = true;
}

void Engine::applyHotNonlinearStampsDirectSlot(
    size_t blockIdx,
    double* __restrict values,
    double* __restrict rhs,
    std::vector<double>& state,
    const double* __restrict solution
) {
    auto& scratch = blockScratch_[blockIdx];
    const int32_t blockIndex = static_cast<int32_t>(blockIdx);

    for (const auto& entry : scratch.hotNlPlan) {
        switch (entry.kind) {
            case 0: { // Diode
                const auto& d = scratch.hotDiodes[static_cast<size_t>(entry.idx)];
                double raw = solution[d.anode] - solution[d.cathode];
                double prevAcross = scratch.diodeHistory[static_cast<size_t>(d.sIdx)];
                double across = limitJunctionCore(raw, prevAcross, d.scale, d.is, d.critical, d.rs, false);
                if (across != raw) limitedIterate_ = true;
                scratch.diodeHistory[static_cast<size_t>(d.sIdx)] = across;

                double forwardCurrent = 0.0;
                double forwardConductance = 0.0;
                if (d.rs > 1e-6) {
                    double logZ = d.logXplusX + across / d.scale;
                    double w = lambertW0FromLogZ(logZ);
                    forwardCurrent = (d.scale / d.rs) * w - d.is;
                    forwardConductance = w / (d.rs * (1.0 + w));
                } else {
                    double expVal = std::exp(std::min(across / d.scale, JUNCTION_EXPONENT_LIMIT));
                    forwardCurrent = d.is * (expVal - 1.0);
                    forwardConductance = (d.is * expVal) / d.scale;
                }

                double bdCurrent = 0.0;
                double bdConductance = 0.0;
                if (d.bdVolts > 0.0) {
                    double beyond = -(across + d.bdVolts);
                    if (d.rs > 1e-6) {
                        double zw = lambertW0FromLogZ(d.logZx + beyond / d.scale);
                        bdCurrent = -(d.scale / d.rs) * zw;
                        bdConductance = zw / (d.rs * (1.0 + zw));
                    } else {
                        double rev = std::exp(std::min(beyond / d.scale, JUNCTION_EXPONENT_LIMIT));
                        bdCurrent = -ZENER_TEST_CURRENT_AMPS * rev;
                        bdConductance = (ZENER_TEST_CURRENT_AMPS * rev) / d.scale;
                    }
                }

                double current = forwardCurrent + bdCurrent;
                double rawG = forwardConductance + bdConductance;
                double g = rawG + 1e-12;
                double eq = current - rawG * across;
                values[d.slotAA] += g;
                values[d.slotBB] += g;
                values[d.slotAB] -= g;
                values[d.slotBA] -= g;
                rhs[d.anode] -= eq;
                rhs[d.cathode] += eq;
                break;
            }
            case 1: { // IdealOpAmp
                const auto& oa = scratch.hotOpAmps[static_cast<size_t>(entry.idx)];
                if (oa.biasPlus != 0.0 && oa.plus != 0) rhs[oa.plus] -= oa.biasPlus;
                if (oa.biasMinus != 0.0 && oa.minus != 0) rhs[oa.minus] -= oa.biasMinus;
                values[oa.slotOutRow] += 1.0;
                if (!oa.hasRails) {
                    values[oa.slotRowPlus] += 1.0;
                    values[oa.slotRowMinus] -= 1.0;
                    rhs[oa.row] = oa.offset == 0.0 ? 0.0 : -oa.offset;
                    break;
                }
                double effectiveGain = oa.alpha * oa.openLoopGain;
                double linearWidth = oa.linearWidth;
                const auto& h = scratch.opampHistory[static_cast<size_t>(oa.sIdx)];
                double prevDiff = h.differential;
                double prevStep = h.step;
                double maxStep = OPAMP_MAX_DIFFERENTIAL_STEP * linearWidth;
                double prevCap = (h.cap > 0.0) ? h.cap : maxStep;
                bool hasPrev = (h.cap > 0.0);

                double pinDiff = solution[oa.plus] - solution[oa.minus];
                double rawDiff = oa.offset == 0.0 ? pinDiff : pinDiff + oa.offset;
                double band = OPAMP_DIFFERENTIAL_BAND * linearWidth;
                double bounded = clamp(rawDiff, -band, band);
                if (!hasPrev) prevDiff = bounded;
                double step = bounded - prevDiff;

                bool reversing = hasPrev && prevStep != 0.0 && step != 0.0 && ((step > 0.0) != (prevStep > 0.0));
                double cap = reversing ? std::max(prevCap / 2.0, linearWidth / 64.0) : std::min(maxStep, prevCap * 1.2);
                bool limited = std::abs(step) > cap;
                bool folded = cap <= linearWidth / 8.0 && std::abs(step) >= linearWidth / 256.0;
                if (limited) limitedIterate_ = true;
                if (limited || folded) {
                    limitedOpamp_ = LimitedOpamp{
                        blockIndex, oa.sIdx, oa.output, oa.centre, oa.vcc, oa.vee, band, maxStep, folded
                    };
                    limitedOpampValid_ = true;
                }
                double diff = limited ? (prevDiff + (step > 0.0 ? 1.0 : -1.0) * cap) : bounded;
                scratch.opampHistory[static_cast<size_t>(oa.sIdx)] = OpAmpHistory{ diff, step, cap };

                double rawPrev = scratch.opampRawState[static_cast<size_t>(oa.sIdx)];
                double raw = boundOpAmpRaw(oa.alpha * oa.openLoopGain * diff + (1.0 - oa.alpha) * rawPrev, oa.halfSwing);
                double scaled = raw / oa.halfSwing;
                double shape = tanhOneExp(scaled);
                double outVal = oa.centre + oa.halfSwing * shape;
                double slope = effectiveGain * (1.0 - shape * shape);

                double linearisedAt = limited ? diff : rawDiff;
                values[oa.slotRowOut] += 1.0;
                values[oa.slotRowPlus] -= slope;
                values[oa.slotRowMinus] += slope;
                rhs[oa.row] = outVal - slope * (oa.offset == 0.0 ? linearisedAt : linearisedAt - oa.offset);
                break;
            }
            case 2: { // Bjt
                const auto& q = scratch.hotBjts[static_cast<size_t>(entry.idx)];
                double prevVbe = scratch.bjtHistory[static_cast<size_t>(q.sIdx)].first;
                double prevVbc = scratch.bjtHistory[static_cast<size_t>(q.sIdx)].second;
                double rawVbe = q.sign * (solution[q.base] - solution[q.emitter]);
                double rawVbc = q.sign * (solution[q.base] - solution[q.collector]);
                double vbe = limitJunctionCore(rawVbe, prevVbe, q.vt, q.is, q.critical, 0.0, false);
                double vbc = limitJunctionCore(rawVbc, prevVbc, q.vt, q.is, q.critical, 0.0, false);
                if (vbe != rawVbe || vbc != rawVbc) limitedIterate_ = true;
                scratch.bjtHistory[static_cast<size_t>(q.sIdx)] = {vbe, vbc};

                double expBe = std::exp(std::min(vbe / q.vt, JUNCTION_EXPONENT_LIMIT));
                double expBc = std::exp(std::min(vbc / q.vt, JUNCTION_EXPONENT_LIMIT));
                if (vbe >= JUNCTION_EXPONENT_LIMIT * q.vt || vbc >= JUNCTION_EXPONENT_LIMIT * q.vt) {
                    limitedIterate_ = true;
                }
                double ift = q.is * (expBe - 1.0);
                double irt = q.is * (expBc - 1.0);
                double ileak = q.leak * (expBc - 1.0);
                double gleak = (q.leak / q.vt) * expBc;

                double ic = ift - irt * (1.0 + 1.0 / q.br) - ileak;
                double ib = ift / q.bf + irt / q.br + ileak;
                double gif = (q.is / q.vt) * expBe;
                double gir = (q.is / q.vt) * expBc;
                double gm = gif;
                double gmu = -gir * (1.0 + 1.0 / q.br) - gleak;
                double gpi = gif / q.bf;
                double gx = gir / q.br + gleak;

                values[q.slotBB] += gpi + gx;
                values[q.slotBC] += -gx;
                values[q.slotBE] += -gpi;
                values[q.slotCB] += gm + gmu;
                values[q.slotCC] += -gmu;
                values[q.slotCE] += -gm;
                values[q.slotEB] += -(gpi + gx + gm + gmu);
                values[q.slotEC] += gx + gmu;
                values[q.slotEE] += gpi + gm;

                double ibEq = ib - (gpi * vbe + gx * vbc);
                double icEq = ic - (gm * vbe + gmu * vbc);
                rhs[q.base] -= q.sign * ibEq;
                rhs[q.collector] -= q.sign * icEq;
                rhs[q.emitter] += q.sign * (ibEq + icEq);
                break;
            }
            case 3: { // Fet
                const auto& f = scratch.hotFets[static_cast<size_t>(entry.idx)];
                double sign = static_cast<double>(f.sign);
                double rawVgs = sign * (solution[f.gate] - solution[f.source]);
                double rawVds = sign * (solution[f.drain] - solution[f.source]);
                const auto& fh = scratch.fetHistory[static_cast<size_t>(f.sIdx)];
                double vgs = (freeNewton_ && kFreeGate) ? rawVgs : limitFetGate(rawVgs, fh.vgs, f.threshold);
                bool conducting = (vgs - f.threshold > 0.0) && (rawVds >= 0.0);
                double vds = (conducting && !(freeNewton_ && kFreeDrain)) ? limitFetDrain(rawVds, fh.vds) : rawVds;
                if (vgs != rawVgs || vds != rawVds) limitedIterate_ = true;
                double vsd = fh.vsd;

                auto forward = [&](double gateSource, double drainSource) {
                    double driveRaw = gateSource - f.threshold;
                    double drive = driveRaw;
                    if (f.subVolts > 0.0) {
                        double x = driveRaw / f.subVolts;
                        drive = x > 40.0 ? driveRaw : (x < -40.0 ? f.subVolts * std::exp(x) : f.subVolts * std::log1p(std::exp(x)));
                    } else if (driveRaw <= 0.0) {
                        return std::make_tuple(0.0, 0.0, 0.0);
                    }
                    if (drainSource < drive) {
                        double current = f.beta * drainSource * (2.0 * drive - drainSource) * (1.0 + f.lambda * drainSource);
                        double gm = 2.0 * f.beta * drainSource * (1.0 + f.lambda * drainSource);
                        double gds = 2.0 * f.beta * (drive - drainSource) * (1.0 + f.lambda * drainSource) +
                                     f.beta * drainSource * (2.0 * drive - drainSource) * f.lambda;
                        return std::make_tuple(current, gm, gds);
                    }
                    double current = f.beta * drive * drive * (1.0 + f.lambda * drainSource);
                    double gm = 2.0 * f.beta * drive * (1.0 + f.lambda * drainSource);
                    double gds = f.beta * drive * drive * f.lambda;
                    return std::make_tuple(current, gm, gds);
                };

                double drainCurrent = 0.0, gm = 0.0, gds = 0.0;
                if (vds >= 0.0) {
                    auto [c, m, d] = forward(vgs, vds);
                    drainCurrent = c; gm = m; gds = d;
                } else {
                    auto [c, m, d] = forward(vgs - vds, -vds);
                    drainCurrent = -c; gm = -m; gds = m + d;
                }

                values[f.slotDG] += gm;
                values[f.slotDD] += gds;
                values[f.slotDS] -= gm + gds;
                values[f.slotSG] -= gm;
                values[f.slotSD] -= gds;
                values[f.slotSS] += gm + gds;
                double equivalent = drainCurrent - (gm * vgs + gds * vds);
                rhs[f.drain] -= sign * equivalent;
                rhs[f.source] += sign * equivalent;

                if (f.gateIs > 0.0) {
                    double gateCutoff = -40.0 * f.gateScale;
                    double gateRatio = f.gateIs / f.gateScale;
                    auto stampJunction = [&](int32_t other, int32_t slotGO, int32_t slotOG, int32_t slotOO, double across) {
                        double current = 0.0, conductance = 0.0;
                        double over = across - f.gateOnset;
                        if (over > gateCutoff) {
                            double x = over / f.gateScale;
                            double softened = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                            double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                            current = f.gateIs * softened;
                            conductance = gateRatio * sigmoid;
                        }
                        values[f.slotGG] += conductance;
                        values[slotGO] -= conductance;
                        values[slotOG] -= conductance;
                        values[slotOO] += conductance;
                        double eqGate = current - conductance * across;
                        rhs[f.gate] -= sign * eqGate;
                        rhs[other] += sign * eqGate;
                    };
                    double limitedVgs = limitGateJunctionDownward(vgs, fh.vgs, f.gateOnset, f.gateScale, false);
                    double limitedVgd = limitGateJunctionDownward(vgs - vds, fh.vgs - fh.vds, f.gateOnset, f.gateScale, false);
                    if (limitedVgs != vgs || limitedVgd != vgs - vds) limitedIterate_ = true;
                    stampJunction(f.source, f.slotGS, f.slotSG, f.slotSS, limitedVgs);
                    stampJunction(f.drain, f.slotGD, f.slotDG, f.slotDD, limitedVgd);
                }

                if (f.bodyIs > 0.0 && f.bodyScale > 0.0) {
                    int32_t bodyAnode = (f.sign > 0) ? f.source : f.drain;
                    int32_t bodyCathode = (f.sign > 0) ? f.drain : f.source;
                    double rawBody = solution[bodyAnode] - solution[bodyCathode];
                    double acrossBody = limitJunctionCore(rawBody, vsd, f.bodyScale, f.bodyIs, f.bodyCritical, 0.0, false);
                    if (acrossBody != rawBody) limitedIterate_ = true;
                    vsd = acrossBody;
                    double exponential = std::exp(std::min(acrossBody / f.bodyScale, JUNCTION_EXPONENT_LIMIT));
                    double bodyCurrent = f.bodyIs * (exponential - 1.0);
                    double bodyConductance = (f.bodyIs * exponential) / f.bodyScale;
                    double bodyEq = bodyCurrent - bodyConductance * acrossBody;
                    values[f.slotSS] += bodyConductance;
                    values[f.slotDD] += bodyConductance;
                    values[f.slotSD] -= bodyConductance;
                    values[f.slotDS] -= bodyConductance;
                    rhs[bodyAnode] -= bodyEq;
                    rhs[bodyCathode] += bodyEq;
                }
                scratch.fetHistory[static_cast<size_t>(f.sIdx)] = FetHistory{ vgs, vds, vsd };
                break;
            }
            case 4: { // DFlipFlop
                const auto& ff = scratch.hotDffs[static_cast<size_t>(entry.idx)];
                int64_t& guard = scratch.shiftGuard[static_cast<size_t>(ff.sIdx)];
                if (static_cast<int64_t>(elapsedSamples_) != guard) {
                    guard = static_cast<int64_t>(elapsedSamples_);
                    double vSup = solution[ff.vddNode] - solution[ff.vssNode];
                    double vThr = solution[ff.vssNode] + vSup / 2.0;
                    double vClkPrev = state[ff.stateIdx + 2];
                    double vClk = solution[ff.clockNode] - solution[ff.vssNode];
                    double vD = solution[ff.dNode] - solution[ff.vssNode];
                    double vSet = solution[ff.setNode] - solution[ff.vssNode];
                    double vReset = solution[ff.resetNode] - solution[ff.vssNode];
                    bool setHigh = vSet >= vThr;
                    bool resetHigh = vReset >= vThr;
                    if (setHigh && resetHigh) {
                        state[ff.stateIdx] = 1.0; state[ff.stateIdx + 1] = 1.0;
                    } else if (setHigh) {
                        state[ff.stateIdx] = 1.0; state[ff.stateIdx + 1] = 0.0;
                    } else if (resetHigh) {
                        state[ff.stateIdx] = 0.0; state[ff.stateIdx + 1] = 1.0;
                    } else if (vClkPrev < vThr && vClk >= vThr) {
                        double q = (vD >= vThr) ? 1.0 : 0.0;
                        state[ff.stateIdx] = q; state[ff.stateIdx + 1] = 1.0 - q;
                    }
                    state[ff.stateIdx + 2] = vClk;
                }
                double Q = state[ff.stateIdx];
                double Qbar = state[ff.stateIdx + 1];
                double vSupOut = solution[ff.vddNode] - solution[ff.vssNode];
                double vSsOut = solution[ff.vssNode];
                values[ff.slotRQ_Q] += 1.0;
                values[ff.slotQ_RQ] += 1.0;
                values[ff.slotRQ_Vss] -= 1.0;
                values[ff.slotVss_RQ] -= 1.0;
                values[ff.slotRQ_RQ] -= 1.0;
                rhs[ff.rowQ] = vSsOut + Q * vSupOut;
                values[ff.slotRQb_Qb] += 1.0;
                values[ff.slotQb_RQb] += 1.0;
                values[ff.slotRQb_Vss] -= 1.0;
                values[ff.slotVss_RQb] -= 1.0;
                values[ff.slotRQb_RQb] -= 1.0;
                rhs[ff.rowQbar] = vSsOut + Qbar * vSupOut;
                break;
            }
            default:
                break;
        }
    }
}

void Engine::replayHotNonlinearStampsToDense(
    size_t blockIdx,
    double* __restrict matrix,
    double* __restrict rhs,
    int32_t size,
    const std::vector<double>& state,
    const double* __restrict solution
) {
    const auto& scratch = blockScratch_[blockIdx];

    for (const auto& entry : scratch.hotNlPlan) {
        switch (entry.kind) {
            case 0: { // Diode
                const auto& d = scratch.hotDiodes[static_cast<size_t>(entry.idx)];
                double across = scratch.diodeHistory[static_cast<size_t>(d.sIdx)];

                double forwardCurrent = 0.0;
                double forwardConductance = 0.0;
                if (d.rs > 1e-6) {
                    double logZ = d.logXplusX + across / d.scale;
                    double w = lambertW0FromLogZ(logZ);
                    forwardCurrent = (d.scale / d.rs) * w - d.is;
                    forwardConductance = w / (d.rs * (1.0 + w));
                } else {
                    double expVal = std::exp(std::min(across / d.scale, JUNCTION_EXPONENT_LIMIT));
                    forwardCurrent = d.is * (expVal - 1.0);
                    forwardConductance = (d.is * expVal) / d.scale;
                }

                double bdCurrent = 0.0;
                double bdConductance = 0.0;
                if (d.bdVolts > 0.0) {
                    double beyond = -(across + d.bdVolts);
                    if (d.rs > 1e-6) {
                        double zw = lambertW0FromLogZ(d.logZx + beyond / d.scale);
                        bdCurrent = -(d.scale / d.rs) * zw;
                        bdConductance = zw / (d.rs * (1.0 + zw));
                    } else {
                        double rev = std::exp(std::min(beyond / d.scale, JUNCTION_EXPONENT_LIMIT));
                        bdCurrent = -ZENER_TEST_CURRENT_AMPS * rev;
                        bdConductance = (ZENER_TEST_CURRENT_AMPS * rev) / d.scale;
                    }
                }

                double current = forwardCurrent + bdCurrent;
                double rawG = forwardConductance + bdConductance;
                double g = rawG + 1e-12;
                double eq = current - rawG * across;
                stampConductance(matrix, size, d.anode, d.cathode, g);
                rhs[d.anode] -= eq;
                rhs[d.cathode] += eq;
                break;
            }
            case 1: { // IdealOpAmp
                const auto& oa = scratch.hotOpAmps[static_cast<size_t>(entry.idx)];
                if (oa.biasPlus != 0.0 && oa.plus != 0) rhs[oa.plus] -= oa.biasPlus;
                if (oa.biasMinus != 0.0 && oa.minus != 0) rhs[oa.minus] -= oa.biasMinus;
                matrix[oa.output * size + oa.row] += 1.0;
                if (!oa.hasRails) {
                    matrix[oa.row * size + oa.plus] += 1.0;
                    matrix[oa.row * size + oa.minus] -= 1.0;
                    rhs[oa.row] = oa.offset == 0.0 ? 0.0 : -oa.offset;
                    break;
                }
                double effectiveGain = oa.alpha * oa.openLoopGain;
                const auto& h = scratch.opampHistory[static_cast<size_t>(oa.sIdx)];
                double pinDiff = solution[oa.plus] - solution[oa.minus];
                double rawDiff = oa.offset == 0.0 ? pinDiff : pinDiff + oa.offset;
                bool limited = std::abs(h.step) > h.cap;
                double diff = h.differential;

                double rawPrev = scratch.opampRawState[static_cast<size_t>(oa.sIdx)];
                double raw = boundOpAmpRaw(oa.alpha * oa.openLoopGain * diff + (1.0 - oa.alpha) * rawPrev, oa.halfSwing);
                double scaled = raw / oa.halfSwing;
                double shape = tanhOneExp(scaled);
                double outVal = oa.centre + oa.halfSwing * shape;
                double slope = effectiveGain * (1.0 - shape * shape);

                double linearisedAt = limited ? diff : rawDiff;
                matrix[oa.row * size + oa.output] += 1.0;
                matrix[oa.row * size + oa.plus] -= slope;
                matrix[oa.row * size + oa.minus] += slope;
                rhs[oa.row] = outVal - slope * (oa.offset == 0.0 ? linearisedAt : linearisedAt - oa.offset);
                break;
            }
            case 2: { // Bjt
                const auto& q = scratch.hotBjts[static_cast<size_t>(entry.idx)];
                double vbe = scratch.bjtHistory[static_cast<size_t>(q.sIdx)].first;
                double vbc = scratch.bjtHistory[static_cast<size_t>(q.sIdx)].second;

                double expBe = std::exp(std::min(vbe / q.vt, JUNCTION_EXPONENT_LIMIT));
                double expBc = std::exp(std::min(vbc / q.vt, JUNCTION_EXPONENT_LIMIT));
                double ift = q.is * (expBe - 1.0);
                double irt = q.is * (expBc - 1.0);
                double ileak = q.leak * (expBc - 1.0);
                double gleak = (q.leak / q.vt) * expBc;

                double ic = ift - irt * (1.0 + 1.0 / q.br) - ileak;
                double ib = ift / q.bf + irt / q.br + ileak;
                double gif = (q.is / q.vt) * expBe;
                double gir = (q.is / q.vt) * expBc;
                double gm = gif;
                double gmu = -gir * (1.0 + 1.0 / q.br) - gleak;
                double gpi = gif / q.bf;
                double gx = gir / q.br + gleak;

                matrix[q.base * size + q.base] += gpi + gx;
                matrix[q.base * size + q.collector] += -gx;
                matrix[q.base * size + q.emitter] += -gpi;
                matrix[q.collector * size + q.base] += gm + gmu;
                matrix[q.collector * size + q.collector] += -gmu;
                matrix[q.collector * size + q.emitter] += -gm;
                matrix[q.emitter * size + q.base] += -(gpi + gx + gm + gmu);
                matrix[q.emitter * size + q.collector] += gx + gmu;
                matrix[q.emitter * size + q.emitter] += gpi + gm;

                double ibEq = ib - (gpi * vbe + gx * vbc);
                double icEq = ic - (gm * vbe + gmu * vbc);
                rhs[q.base] -= q.sign * ibEq;
                rhs[q.collector] -= q.sign * icEq;
                rhs[q.emitter] += q.sign * (ibEq + icEq);
                break;
            }
            case 3: { // Fet
                const auto& f = scratch.hotFets[static_cast<size_t>(entry.idx)];
                double sign = static_cast<double>(f.sign);
                const auto& fh = scratch.fetHistory[static_cast<size_t>(f.sIdx)];
                double vgs = fh.vgs;
                double vds = fh.vds;
                double vsd = fh.vsd;

                auto forward = [&](double gateSource, double drainSource) {
                    double driveRaw = gateSource - f.threshold;
                    double drive = driveRaw;
                    if (f.subVolts > 0.0) {
                        double x = driveRaw / f.subVolts;
                        drive = x > 40.0 ? driveRaw : (x < -40.0 ? f.subVolts * std::exp(x) : f.subVolts * std::log1p(std::exp(x)));
                    } else if (driveRaw <= 0.0) {
                        return std::make_tuple(0.0, 0.0, 0.0);
                    }
                    if (drainSource < drive) {
                        double current = f.beta * drainSource * (2.0 * drive - drainSource) * (1.0 + f.lambda * drainSource);
                        double gm = 2.0 * f.beta * drainSource * (1.0 + f.lambda * drainSource);
                        double gds = 2.0 * f.beta * (drive - drainSource) * (1.0 + f.lambda * drainSource) +
                                     f.beta * drainSource * (2.0 * drive - drainSource) * f.lambda;
                        return std::make_tuple(current, gm, gds);
                    }
                    double current = f.beta * drive * drive * (1.0 + f.lambda * drainSource);
                    double gm = 2.0 * f.beta * drive * (1.0 + f.lambda * drainSource);
                    double gds = f.beta * drive * drive * f.lambda;
                    return std::make_tuple(current, gm, gds);
                };

                double drainCurrent = 0.0, gm = 0.0, gds = 0.0;
                if (vds >= 0.0) {
                    auto [c, m, d] = forward(vgs, vds);
                    drainCurrent = c; gm = m; gds = d;
                } else {
                    auto [c, m, d] = forward(vgs - vds, -vds);
                    drainCurrent = -c; gm = -m; gds = m + d;
                }

                matrix[f.drain * size + f.gate] += gm;
                matrix[f.drain * size + f.drain] += gds;
                matrix[f.drain * size + f.source] -= gm + gds;
                matrix[f.source * size + f.gate] -= gm;
                matrix[f.source * size + f.drain] -= gds;
                matrix[f.source * size + f.source] += gm + gds;
                double equivalent = drainCurrent - (gm * vgs + gds * vds);
                rhs[f.drain] -= sign * equivalent;
                rhs[f.source] += sign * equivalent;

                if (f.gateIs > 0.0) {
                    double gateCutoff = -40.0 * f.gateScale;
                    double gateRatio = f.gateIs / f.gateScale;
                    auto stampJunction = [&](int32_t other, double across) {
                        double current = 0.0, conductance = 0.0;
                        double over = across - f.gateOnset;
                        if (over > gateCutoff) {
                            double x = over / f.gateScale;
                            double softened = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                            double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                            current = f.gateIs * softened;
                            conductance = gateRatio * sigmoid;
                        }
                        matrix[f.gate * size + f.gate] += conductance;
                        matrix[f.gate * size + other] -= conductance;
                        matrix[other * size + f.gate] -= conductance;
                        matrix[other * size + other] += conductance;
                        double eqGate = current - conductance * across;
                        rhs[f.gate] -= sign * eqGate;
                        rhs[other] += sign * eqGate;
                    };
                    // Replay stamps from the stored history, so across == previous
                    // here and the downward step is a no-op by construction; it
                    // is applied anyway so every path carries the same branch.
                    double limitedVgs = limitGateJunctionDownward(vgs, fh.vgs, f.gateOnset, f.gateScale, false);
                    double limitedVgd = limitGateJunctionDownward(vgs - vds, fh.vgs - fh.vds, f.gateOnset, f.gateScale, false);
                    if (limitedVgs != vgs || limitedVgd != vgs - vds) limitedIterate_ = true;
                    stampJunction(f.source, limitedVgs);
                    stampJunction(f.drain, limitedVgd);
                }

                if (f.bodyIs > 0.0 && f.bodyScale > 0.0) {
                    int32_t bodyAnode = (f.sign > 0) ? f.source : f.drain;
                    int32_t bodyCathode = (f.sign > 0) ? f.drain : f.source;
                    double acrossBody = vsd;
                    double exponential = std::exp(std::min(acrossBody / f.bodyScale, JUNCTION_EXPONENT_LIMIT));
                    double bodyCurrent = f.bodyIs * (exponential - 1.0);
                    double bodyConductance = (f.bodyIs * exponential) / f.bodyScale;
                    double bodyEq = bodyCurrent - bodyConductance * acrossBody;
                    stampConductance(matrix, size, bodyAnode, bodyCathode, bodyConductance);
                    rhs[bodyAnode] -= bodyEq;
                    rhs[bodyCathode] += bodyEq;
                }
                break;
            }
            case 4: { // DFlipFlop
                const auto& ff = scratch.hotDffs[static_cast<size_t>(entry.idx)];
                double Q = state[ff.stateIdx];
                double Qbar = state[ff.stateIdx + 1];
                double vSupOut = solution[ff.vddNode] - solution[ff.vssNode];
                double vSsOut = solution[ff.vssNode];
                matrix[ff.rowQ * size + ff.qNode] += 1.0;
                matrix[ff.qNode * size + ff.rowQ] += 1.0;
                matrix[ff.rowQ * size + ff.vssNode] -= 1.0;
                matrix[ff.vssNode * size + ff.rowQ] -= 1.0;
                matrix[ff.rowQ * size + ff.rowQ] -= 1.0;
                rhs[ff.rowQ] = vSsOut + Q * vSupOut;
                matrix[ff.rowQbar * size + ff.qBarNode] += 1.0;
                matrix[ff.qBarNode * size + ff.rowQbar] += 1.0;
                matrix[ff.rowQbar * size + ff.vssNode] -= 1.0;
                matrix[ff.vssNode * size + ff.rowQbar] -= 1.0;
                matrix[ff.rowQbar * size + ff.rowQbar] -= 1.0;
                rhs[ff.rowQbar] = vSsOut + Qbar * vSupOut;
                break;
            }
            default:
                break;
        }
    }
}

void Engine::applyHotNonlinearStamps(
    size_t blockIdx,
    double* __restrict matrix,
    double* __restrict rhs,
    int32_t size,
    double dt,
    std::vector<double>& state,
    const double* __restrict solution,
    double input
) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    const int32_t blockIndex = static_cast<int32_t>(blockIdx);

    for (const auto& entry : scratch.hotNlPlan) {
        switch (entry.kind) {
            case 0: { // Diode
                const auto& d = scratch.hotDiodes[static_cast<size_t>(entry.idx)];
                double raw = solution[d.anode] - solution[d.cathode];
                double prevAcross = scratch.diodeHistory[static_cast<size_t>(d.sIdx)];
                double across = limitJunctionCore(raw, prevAcross, d.scale, d.is, d.critical, d.rs, false);
                if (across != raw) limitedIterate_ = true;
                scratch.diodeHistory[static_cast<size_t>(d.sIdx)] = across;

                double forwardCurrent = 0.0;
                double forwardConductance = 0.0;
                if (d.rs > 1e-6) {
                    double logZ = d.logXplusX + across / d.scale;
                    double w = lambertW0FromLogZ(logZ);
                    forwardCurrent = (d.scale / d.rs) * w - d.is;
                    forwardConductance = w / (d.rs * (1.0 + w));
                } else {
                    double expVal = std::exp(std::min(across / d.scale, JUNCTION_EXPONENT_LIMIT));
                    forwardCurrent = d.is * (expVal - 1.0);
                    forwardConductance = (d.is * expVal) / d.scale;
                }

                double bdCurrent = 0.0;
                double bdConductance = 0.0;
                if (d.bdVolts > 0.0) {
                    double beyond = -(across + d.bdVolts);
                    if (d.rs > 1e-6) {
                        double zw = lambertW0FromLogZ(d.logZx + beyond / d.scale);
                        bdCurrent = -(d.scale / d.rs) * zw;
                        bdConductance = zw / (d.rs * (1.0 + zw));
                    } else {
                        double rev = std::exp(std::min(beyond / d.scale, JUNCTION_EXPONENT_LIMIT));
                        bdCurrent = -ZENER_TEST_CURRENT_AMPS * rev;
                        bdConductance = (ZENER_TEST_CURRENT_AMPS * rev) / d.scale;
                    }
                }

                double current = forwardCurrent + bdCurrent;
                double rawG = forwardConductance + bdConductance;
                double g = rawG + 1e-12;
                double eq = current - rawG * across;
                stampConductance(matrix, size, d.anode, d.cathode, g);
                rhs[d.anode] -= eq;
                rhs[d.cathode] += eq;
                break;
            }
            case 1: { // IdealOpAmp
                const auto& oa = scratch.hotOpAmps[static_cast<size_t>(entry.idx)];
                if (oa.biasPlus != 0.0 && oa.plus != 0) rhs[oa.plus] -= oa.biasPlus;
                if (oa.biasMinus != 0.0 && oa.minus != 0) rhs[oa.minus] -= oa.biasMinus;
                matrix[oa.output * size + oa.row] += 1.0;
                if (!oa.hasRails) {
                    matrix[oa.row * size + oa.plus] += 1.0;
                    matrix[oa.row * size + oa.minus] -= 1.0;
                    rhs[oa.row] = oa.offset == 0.0 ? 0.0 : -oa.offset;
                    break;
                }
                double effectiveGain = oa.alpha * oa.openLoopGain;
                double linearWidth = oa.linearWidth;
                const auto& h = scratch.opampHistory[static_cast<size_t>(oa.sIdx)];
                double prevDiff = h.differential;
                double prevStep = h.step;
                double maxStep = OPAMP_MAX_DIFFERENTIAL_STEP * linearWidth;
                double prevCap = (h.cap > 0.0) ? h.cap : maxStep;
                bool hasPrev = (h.cap > 0.0);

                double pinDiff = solution[oa.plus] - solution[oa.minus];
                double rawDiff = oa.offset == 0.0 ? pinDiff : pinDiff + oa.offset;
                double band = OPAMP_DIFFERENTIAL_BAND * linearWidth;
                double bounded = clamp(rawDiff, -band, band);
                if (!hasPrev) prevDiff = bounded;
                double step = bounded - prevDiff;

                bool reversing = hasPrev && prevStep != 0.0 && step != 0.0 && ((step > 0.0) != (prevStep > 0.0));
                double cap = reversing ? std::max(prevCap / 2.0, linearWidth / 64.0) : std::min(maxStep, prevCap * 1.2);
                bool limited = std::abs(step) > cap;
                bool folded = cap <= linearWidth / 8.0 && std::abs(step) >= linearWidth / 256.0;
                if (limited) limitedIterate_ = true;
                if (limited || folded) {
                    limitedOpamp_ = LimitedOpamp{
                        blockIndex, oa.sIdx, oa.output, oa.centre, oa.vcc, oa.vee, band, maxStep, folded
                    };
                    limitedOpampValid_ = true;
                }
                double diff = limited ? (prevDiff + (step > 0.0 ? 1.0 : -1.0) * cap) : bounded;
                scratch.opampHistory[static_cast<size_t>(oa.sIdx)] = OpAmpHistory{ diff, step, cap };

                double rawPrev = scratch.opampRawState[static_cast<size_t>(oa.sIdx)];
                double raw = boundOpAmpRaw(oa.alpha * oa.openLoopGain * diff + (1.0 - oa.alpha) * rawPrev, oa.halfSwing);
                double scaled = raw / oa.halfSwing;
                double shape = tanhOneExp(scaled);
                double outVal = oa.centre + oa.halfSwing * shape;
                double slope = effectiveGain * (1.0 - shape * shape);

                double linearisedAt = limited ? diff : rawDiff;
                matrix[oa.row * size + oa.output] += 1.0;
                matrix[oa.row * size + oa.plus] -= slope;
                matrix[oa.row * size + oa.minus] += slope;
                rhs[oa.row] = outVal - slope * (oa.offset == 0.0 ? linearisedAt : linearisedAt - oa.offset);
                break;
            }
            case 2: { // Bjt
                const auto& q = scratch.hotBjts[static_cast<size_t>(entry.idx)];
                double prevVbe = scratch.bjtHistory[static_cast<size_t>(q.sIdx)].first;
                double prevVbc = scratch.bjtHistory[static_cast<size_t>(q.sIdx)].second;
                double rawVbe = q.sign * (solution[q.base] - solution[q.emitter]);
                double rawVbc = q.sign * (solution[q.base] - solution[q.collector]);
                double vbe = limitJunctionCore(rawVbe, prevVbe, q.vt, q.is, q.critical, 0.0, false);
                double vbc = limitJunctionCore(rawVbc, prevVbc, q.vt, q.is, q.critical, 0.0, false);
                if (vbe != rawVbe || vbc != rawVbc) limitedIterate_ = true;
                scratch.bjtHistory[static_cast<size_t>(q.sIdx)] = {vbe, vbc};

                double expBe = std::exp(std::min(vbe / q.vt, JUNCTION_EXPONENT_LIMIT));
                double expBc = std::exp(std::min(vbc / q.vt, JUNCTION_EXPONENT_LIMIT));
                if (vbe >= JUNCTION_EXPONENT_LIMIT * q.vt || vbc >= JUNCTION_EXPONENT_LIMIT * q.vt) {
                    limitedIterate_ = true;
                }
                double ift = q.is * (expBe - 1.0);
                double irt = q.is * (expBc - 1.0);
                double ileak = q.leak * (expBc - 1.0);
                double gleak = (q.leak / q.vt) * expBc;

                double ic = ift - irt * (1.0 + 1.0 / q.br) - ileak;
                double ib = ift / q.bf + irt / q.br + ileak;
                double gif = (q.is / q.vt) * expBe;
                double gir = (q.is / q.vt) * expBc;
                double gm = gif;
                double gmu = -gir * (1.0 + 1.0 / q.br) - gleak;
                double gpi = gif / q.bf;
                double gx = gir / q.br + gleak;

                int32_t b = q.base, c = q.collector, e = q.emitter;
                matrix[b * size + b] += gpi + gx;
                matrix[b * size + c] += -gx;
                matrix[b * size + e] += -gpi;
                matrix[c * size + b] += gm + gmu;
                matrix[c * size + c] += -gmu;
                matrix[c * size + e] += -gm;
                matrix[e * size + b] += -(gpi + gx + gm + gmu);
                matrix[e * size + c] += gx + gmu;
                matrix[e * size + e] += gpi + gm;

                double ibEq = ib - (gpi * vbe + gx * vbc);
                double icEq = ic - (gm * vbe + gmu * vbc);
                rhs[b] -= q.sign * ibEq;
                rhs[c] -= q.sign * icEq;
                rhs[e] += q.sign * (ibEq + icEq);
                break;
            }
            case 3: { // Fet (with dead duplicate gate-source junction evaluation removed — Row 25 tier a)
                const auto& f = scratch.hotFets[static_cast<size_t>(entry.idx)];
                double sign = static_cast<double>(f.sign);
                double rawVgs = sign * (solution[f.gate] - solution[f.source]);
                double rawVds = sign * (solution[f.drain] - solution[f.source]);
                const auto& fh = scratch.fetHistory[static_cast<size_t>(f.sIdx)];
                double vgs = (freeNewton_ && kFreeGate) ? rawVgs : limitFetGate(rawVgs, fh.vgs, f.threshold);
                bool conducting = (vgs - f.threshold > 0.0) && (rawVds >= 0.0);
                double vds = (conducting && !(freeNewton_ && kFreeDrain)) ? limitFetDrain(rawVds, fh.vds) : rawVds;
                if (vgs != rawVgs || vds != rawVds) limitedIterate_ = true;
                double vsd = fh.vsd;

                auto forward = [&](double gateSource, double drainSource) {
                    double driveRaw = gateSource - f.threshold;
                    double drive = driveRaw;
                    if (f.subVolts > 0.0) {
                        double x = driveRaw / f.subVolts;
                        drive = x > 40.0 ? driveRaw : (x < -40.0 ? f.subVolts * std::exp(x) : f.subVolts * std::log1p(std::exp(x)));
                    } else if (driveRaw <= 0.0) {
                        return std::make_tuple(0.0, 0.0, 0.0);
                    }
                    if (drainSource < drive) {
                        double current = f.beta * drainSource * (2.0 * drive - drainSource) * (1.0 + f.lambda * drainSource);
                        double gm = 2.0 * f.beta * drainSource * (1.0 + f.lambda * drainSource);
                        double gds = 2.0 * f.beta * (drive - drainSource) * (1.0 + f.lambda * drainSource) +
                                     f.beta * drainSource * (2.0 * drive - drainSource) * f.lambda;
                        return std::make_tuple(current, gm, gds);
                    }
                    double current = f.beta * drive * drive * (1.0 + f.lambda * drainSource);
                    double gm = 2.0 * f.beta * drive * (1.0 + f.lambda * drainSource);
                    double gds = f.beta * drive * drive * f.lambda;
                    return std::make_tuple(current, gm, gds);
                };

                double drainCurrent = 0.0, gm = 0.0, gds = 0.0;
                if (vds >= 0.0) {
                    auto [c, m, d] = forward(vgs, vds);
                    drainCurrent = c; gm = m; gds = d;
                } else {
                    auto [c, m, d] = forward(vgs - vds, -vds);
                    drainCurrent = -c; gm = -m; gds = m + d;
                }

                int32_t dNode = f.drain, sNode = f.source, gNode = f.gate;
                matrix[dNode * size + gNode] += gm;
                matrix[dNode * size + dNode] += gds;
                matrix[dNode * size + sNode] -= gm + gds;
                matrix[sNode * size + gNode] -= gm;
                matrix[sNode * size + dNode] -= gds;
                matrix[sNode * size + sNode] += gm + gds;
                double equivalent = drainCurrent - (gm * vgs + gds * vds);
                rhs[dNode] -= sign * equivalent;
                rhs[sNode] += sign * equivalent;

                if (f.gateIs > 0.0) {
                    double gateCutoff = -40.0 * f.gateScale;
                    double gateRatio = f.gateIs / f.gateScale;
                    auto stampJunction = [&](int32_t other, double across) {
                        double current = 0.0, conductance = 0.0;
                        double over = across - f.gateOnset;
                        if (over > gateCutoff) {
                            double x = over / f.gateScale;
                            double softened = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                            double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                            current = f.gateIs * softened;
                            conductance = gateRatio * sigmoid;
                        }
                        matrix[gNode * size + gNode] += conductance;
                        matrix[gNode * size + other] -= conductance;
                        matrix[other * size + gNode] -= conductance;
                        matrix[other * size + other] += conductance;
                        double eqGate = current - conductance * across;
                        rhs[gNode] -= sign * eqGate;
                        rhs[other] += sign * eqGate;
                    };
                    double limitedVgs = limitGateJunctionDownward(vgs, fh.vgs, f.gateOnset, f.gateScale, false);
                    double limitedVgd = limitGateJunctionDownward(vgs - vds, fh.vgs - fh.vds, f.gateOnset, f.gateScale, false);
                    if (limitedVgs != vgs || limitedVgd != vgs - vds) limitedIterate_ = true;
                    stampJunction(sNode, limitedVgs);
                    stampJunction(dNode, limitedVgd);
                }

                if (f.bodyIs > 0.0 && f.bodyScale > 0.0) {
                    int32_t bodyAnode = (f.sign > 0) ? sNode : dNode;
                    int32_t bodyCathode = (f.sign > 0) ? dNode : sNode;
                    double rawBody = solution[bodyAnode] - solution[bodyCathode];
                    double acrossBody = limitJunctionCore(rawBody, vsd, f.bodyScale, f.bodyIs, f.bodyCritical, 0.0, false);
                    if (acrossBody != rawBody) limitedIterate_ = true;
                    vsd = acrossBody;
                    double exponential = std::exp(std::min(acrossBody / f.bodyScale, JUNCTION_EXPONENT_LIMIT));
                    double bodyCurrent = f.bodyIs * (exponential - 1.0);
                    double bodyConductance = (f.bodyIs * exponential) / f.bodyScale;
                    double bodyEq = bodyCurrent - bodyConductance * acrossBody;
                    stampConductance(matrix, size, bodyAnode, bodyCathode, bodyConductance);
                    rhs[bodyAnode] -= bodyEq;
                    rhs[bodyCathode] += bodyEq;
                }
                scratch.fetHistory[static_cast<size_t>(f.sIdx)] = FetHistory{ vgs, vds, vsd };
                break;
            }
            case 4: { // DFlipFlop
                const auto& ff = scratch.hotDffs[static_cast<size_t>(entry.idx)];
                int64_t& guard = scratch.shiftGuard[static_cast<size_t>(ff.sIdx)];
                if (static_cast<int64_t>(elapsedSamples_) != guard) {
                    guard = static_cast<int64_t>(elapsedSamples_);
                    double vSup = solution[ff.vddNode] - solution[ff.vssNode];
                    double vThr = solution[ff.vssNode] + vSup / 2.0;
                    double vClkPrev = state[ff.stateIdx + 2];
                    double vClk = solution[ff.clockNode] - solution[ff.vssNode];
                    double vD = solution[ff.dNode] - solution[ff.vssNode];
                    double vSet = solution[ff.setNode] - solution[ff.vssNode];
                    double vReset = solution[ff.resetNode] - solution[ff.vssNode];
                    bool setHigh = vSet >= vThr;
                    bool resetHigh = vReset >= vThr;
                    if (setHigh && resetHigh) {
                        state[ff.stateIdx] = 1.0; state[ff.stateIdx + 1] = 1.0;
                    } else if (setHigh) {
                        state[ff.stateIdx] = 1.0; state[ff.stateIdx + 1] = 0.0;
                    } else if (resetHigh) {
                        state[ff.stateIdx] = 0.0; state[ff.stateIdx + 1] = 1.0;
                    } else if (vClkPrev < vThr && vClk >= vThr) {
                        double q = (vD >= vThr) ? 1.0 : 0.0;
                        state[ff.stateIdx] = q; state[ff.stateIdx + 1] = 1.0 - q;
                    }
                    state[ff.stateIdx + 2] = vClk;
                }
                double Q = state[ff.stateIdx];
                double Qbar = state[ff.stateIdx + 1];
                double vSupOut = solution[ff.vddNode] - solution[ff.vssNode];
                double vSsOut = solution[ff.vssNode];
                matrix[ff.rowQ * size + ff.qNode] += 1.0;
                matrix[ff.qNode * size + ff.rowQ] += 1.0;
                matrix[ff.rowQ * size + ff.vssNode] -= 1.0;
                matrix[ff.vssNode * size + ff.rowQ] -= 1.0;
                matrix[ff.rowQ * size + ff.rowQ] -= 1.0;
                rhs[ff.rowQ] = vSsOut + Q * vSupOut;
                matrix[ff.rowQbar * size + ff.qBarNode] += 1.0;
                matrix[ff.qBarNode * size + ff.rowQbar] += 1.0;
                matrix[ff.rowQbar * size + ff.vssNode] -= 1.0;
                matrix[ff.vssNode * size + ff.rowQbar] -= 1.0;
                matrix[ff.rowQbar * size + ff.rowQbar] -= 1.0;
                rhs[ff.rowQbar] = vSsOut + Qbar * vSupOut;
                break;
            }
            default:
                applyStamp(block.stamps[static_cast<size_t>(entry.idx)], matrix, rhs, size, block, dt, state, solution, input, false, 1.0, blockIndex, entry.idx);
                break;
        }
    }
}

void Engine::applyStamp(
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
    int32_t stampIdx
) {
    auto readControl = [&](const Stamp& st) -> double {
        if (st.controlIndex >= 0 && st.controlIndex < static_cast<int32_t>(controlValues_.size())) {
            return controlValues_[st.controlIndex];
        }
        return getControl(st.control);
    };

    // A declared taper table for the stamp's control, or null. Resolved at prepare beside
    // the control values, so the sample loop reads it by index like the position itself.
    auto readTaperTable = [&](const Stamp& st) -> const std::vector<TaperTablePoint>* {
        if (st.controlIndex >= 0 && st.controlIndex < static_cast<int32_t>(controlTaperTables_.size())) {
            return controlTaperTables_[st.controlIndex];
        }
        return nullptr;
    };

    // Single path: every call site passes a valid block/stamp index, so the per-stamp
    // slots in BlockScratch are always addressable. The old map fallback is gone.
    BlockScratch& scratch = blockScratch_[static_cast<size_t>(blockIndex)];

    switch (stamp.kind) {
        case StampKind::Conductance:
            stampConductance(matrix, size, stamp.a, stamp.b, stamp.siemens);
            break;

        case StampKind::ControlledConductance: {
            double pos = readControl(stamp);
            double frac = controlTaperFraction(stamp.taper, readTaperTable(stamp), pos);
            double share = (stamp.side == "lower") ? frac : (1.0 - frac);
            // Declared end resistance, same arithmetic as the TS console: the wiper
            // travels between the two residuals, so each half is
            // residual + share * (total - 2 * residual) and the halves still sum to
            // total. 0 is an ideal pot. The 1 milliohm floor is a separate numerical
            // guard against a zero-resistance element, not a physical residual.
            double residual = stamp.residualOhms;
            double swept = residual > 0.0
                ? residual + share * (stamp.totalOhms - 2.0 * residual)
                : stamp.totalOhms * share;
            double ohms = std::max(swept, 1e-3);
            stampConductance(matrix, size, stamp.a, stamp.b, 1.0 / ohms);
            break;
        }

        case StampKind::ControlledResistance: {
            double pos = readControl(stamp);
            double frac = controlTaperFraction(stamp.taper, readTaperTable(stamp), pos);
            double ohms = std::max(stamp.minOhms + frac * (stamp.maxOhms - stamp.minOhms), 1e-3);
            stampConductance(matrix, size, stamp.a, stamp.b, 1.0 / ohms);
            break;
        }

        case StampKind::Selector: {
            double pos = readControl(stamp);
            int32_t throwCount = stamp.throwCount > 0 ? stamp.throwCount : static_cast<int32_t>(stamp.throwsList.size());
            if (throwCount <= 0) break;
            int32_t selected = std::min(throwCount - 1, std::max(0, static_cast<int32_t>(std::floor(pos * throwCount))));
            if (stamp.throwNode != -1) {
                double ohms = (selected == stamp.throwIndex) ? stamp.onOhms : stamp.offOhms;
                stampConductance(matrix, size, stamp.common, stamp.throwNode, 1.0 / ohms);
            } else {
                for (int32_t t = 0; t < static_cast<int32_t>(stamp.throwsList.size()); ++t) {
                    double ohms = (selected == t) ? stamp.onOhms : stamp.offOhms;
                    stampConductance(matrix, size, stamp.common, stamp.throwsList[t], 1.0 / ohms);
                }
            }
            break;
        }

        case StampKind::Switch: {
            double pos = readControl(stamp);
            double ohms = (pos >= 0.5) ? stamp.onOhms : stamp.offOhms;
            stampConductance(matrix, size, stamp.a, stamp.b, 1.0 / ohms);
            break;
        }

        case StampKind::Capacitor: {
            if (dc) break;
            double g = (2.0 * stamp.farads) / dt;
            double prevAcross = state[stamp.stateIndex];
            double prevCurrent = state[stamp.stateIndex + 1];
            double src = g * prevAcross + prevCurrent;
            stampConductance(matrix, size, stamp.a, stamp.b, g);
            rhs[stamp.a] += src;
            rhs[stamp.b] -= src;
            break;
        }

        case StampKind::Inductor: {
            if (dc) {
                stampConductance(matrix, size, stamp.a, stamp.b, 1.0 / DC_INDUCTOR_SHORT_OHMS);
                break;
            }
            double g = dt / (2.0 * stamp.henries);
            double prevAcross = state[stamp.stateIndex];
            double prevCurrent = state[stamp.stateIndex + 1];
            double src = prevCurrent + g * prevAcross;
            stampConductance(matrix, size, stamp.a, stamp.b, g);
            rhs[stamp.a] -= src;
            rhs[stamp.b] += src;
            break;
        }

        case StampKind::Diode: {
            double scale = stamp.emissionCoefficient * stamp.thermalVoltage;
            double raw = solution[stamp.anode] - solution[stamp.cathode];
            double prevAcross = scratch.diodeHistory[static_cast<size_t>(stampIdx)];
            double rs = stamp.seriesResistance;
            // Board-p2 row 20 (stamp-hoists), candidate A: the junction
            // critical is hoisted to prepare time (identical expression).
            double across = limitJunctionCore(
                raw, prevAcross, scale, stamp.saturationCurrent,
                scratch.nlCritical[static_cast<size_t>(stampIdx)], rs, dc);
            if (across != raw) limitedIterate_ = true;
            scratch.diodeHistory[static_cast<size_t>(stampIdx)] = across;

            double forwardCurrent = 0.0;
            double forwardConductance = 0.0;
            if (rs > 1e-6) {
                double logZ = scratch.diodeLogXplusX[static_cast<size_t>(stampIdx)] + across / scale;
                double w = lambertW0FromLogZ(logZ);
                forwardCurrent = (scale / rs) * w - stamp.saturationCurrent;
                forwardConductance = w / (rs * (1.0 + w));
            } else {
                double expVal = std::exp(std::min(across / scale, JUNCTION_EXPONENT_LIMIT));
                forwardCurrent = stamp.saturationCurrent * (expVal - 1.0);
                forwardConductance = (stamp.saturationCurrent * expVal) / scale;
            }

            double bdCurrent = 0.0;
            double bdConductance = 0.0;
            if (stamp.breakdownVolts > 0.0) {
                double beyond = -(across + stamp.breakdownVolts);
                if (rs > 1e-6) {
                    // I = Itest * exp((beyond - I*Rs) / scale) in closed form; mirrors the TS
                    // console, which carries the reasoning.
                    double zw = lambertW0FromLogZ(
                        scratch.diodeLogZx[static_cast<size_t>(stampIdx)] + beyond / scale);
                    bdCurrent = -(scale / rs) * zw;
                    bdConductance = zw / (rs * (1.0 + zw));
                } else {
                    double rev = std::exp(std::min(beyond / scale, JUNCTION_EXPONENT_LIMIT));
                    bdCurrent = -ZENER_TEST_CURRENT_AMPS * rev;
                    bdConductance = (ZENER_TEST_CURRENT_AMPS * rev) / scale;
                }
            }

            double current = forwardCurrent + bdCurrent;
            double rawG = forwardConductance + bdConductance;
            double g = rawG + 1e-12;
            double eq = current - rawG * across;
            stampConductance(matrix, size, stamp.anode, stamp.cathode, g);
            rhs[stamp.anode] -= eq;
            rhs[stamp.cathode] += eq;
            break;
        }

        case StampKind::DcSource: {
            int32_t row = block.nodeCount + stamp.sourceIndex;
            matrix[row * size + stamp.positive] += 1.0;
            matrix[stamp.positive * size + row] += 1.0;
            matrix[row * size + stamp.negative] -= 1.0;
            matrix[stamp.negative * size + row] -= 1.0;
            matrix[row * size + row] -= stamp.sourceOhms;
            rhs[row] = stamp.volts * sourceScale;
            break;
        }

        case StampKind::AcSource: {
            int32_t row = block.nodeCount + stamp.sourceIndex;
            matrix[row * size + stamp.positive] += 1.0;
            matrix[stamp.positive * size + row] += 1.0;
            matrix[row * size + stamp.negative] -= 1.0;
            matrix[stamp.negative * size + row] -= 1.0;
            matrix[row * size + row] -= stamp.sourceOhms;
            double emf = dc ? 0.0 : stamp.amplitudeVolts * std::sin(2.0 * M_PI * stamp.frequencyHz * timeSeconds_);
            rhs[row] = emf * sourceScale;
            break;
        }

        case StampKind::InputSource: {
            int32_t row = block.nodeCount + stamp.sourceIndex;
            int32_t node = (stamp.node != -1) ? stamp.node : ((stamp.input != -1) ? stamp.input : ((stamp.plus != -1) ? stamp.plus : stamp.positive));
            matrix[row * size + node] = 1.0;
            matrix[node * size + row] = 1.0;
            matrix[row * size + row] = -options_.inputSourceOhms;
            // A stamp carrying a `channel` (a multi-channel program) reads its own
            // channel's staged sample; a stamp without one (every pre-existing
            // single-input program) reads the scalar `input` it has always read, so
            // its render is bit-for-bit unchanged. `inputValues_` is sized to the
            // highest channel any input-source carries, so the bounds guard is a
            // belt-and-braces clamp that never fires for a compiler-emitted program.
            rhs[row] = (stamp.inputChannel >= 0 &&
                        stamp.inputChannel < static_cast<int32_t>(inputValues_.size()))
                ? inputValues_[static_cast<size_t>(stamp.inputChannel)]
                : input;
            break;
        }

        case StampKind::MacroAudioSource: {
            int32_t row = block.nodeCount + stamp.sourceIndex;
            // In the operating-point solve the core is DC-transparent in the
            // matrix, not beside it: stamp its transfer's affine form
            // (`V(node) = G.V(tap) + O`, derived from its own ops), so a
            // DC-coupled loop solves jointly instead of parking at rails.
            // Same-block taps read the iterate being built; cross-block taps
            // read the last solved state. Null transfer stamps the
            // pre-existing 0, exactly as before. Mirrors the TS console.
            // No extra sourceScale: the transfer derives from the live tap.
            //
            // **The affine form is the RHS in every case, and the cross-block case is
            // why.** `offset` used to be computed for a cross-block tap and then
            // dropped: the RHS below read only `dcBias`, which is filled after all
            // MNA blocks solve. A composed core whose audio-in and audio-out sit in
            // different regions (every PT2399 packet) therefore stamped 0 during
            // the operating point, and an op-amp downstream of the core parked at
            // its rail centre -- 2.5 V on a 5 V pedal, decaying through its pole on
            // the first seconds of audio. The TS console used the transfer and
            // solved 0; measured on `pt2399ClockDerivedDelay`, WASM 2.5 V against
            // TS 5.05e-5 V at the output node before this line was corrected.
            double gain = 0.0;
            double offset = 0.0;
            if (dc) {
                auto bIt = blockIndexById_.find(stamp.macroId);
                if (bIt != blockIndexById_.end()) {
                    const Block& composed = program_.blocks[bIt->second];
                    if (composed.kind == BlockKind::Composed && composed.audioIn.has_value()) {
                        const auto& port = *composed.audioIn;
                        if (port.block == block.id && port.node >= 0 && port.node < size) {
                            double tap = solution[port.node];
                            double g = 0.0;
                            double o = 0.0;
                            if (composedDcTransfer(bIt->second, tap, g, o)) {
                                gain = g;
                                offset = o;
                                matrix[row * size + port.node] -= gain;
                            }
                        } else if (port.block != block.id) {
                            double tap = 0.0;
                            auto pIt = blockIndexById_.find(port.block);
                            if (pIt != blockIndexById_.end()) {
                                size_t pIdx = pIt->second;
                                int32_t node = port.node;
                                if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[pIdx].size())) {
                                    tap = blockOperatingPoints_[pIdx][node];
                                }
                            }
                            double g = 0.0;
                            double o = 0.0;
                            if (composedDcTransfer(bIt->second, tap, g, o)) {
                                offset = o + g * tap;
                                gain = 0.0;
                            }
                        }
                    }
                }
            }
            matrix[row * size + stamp.node] += 1.0;
            matrix[stamp.node * size + row] += 1.0;
            matrix[row * size + row] -= stamp.sourceOhms;
            // The stamp kind keeps its name for contract reasons -- it is a declared
            // `OperatorKind`, so renaming it would be a program-format change for nothing --
            // but since row 7 only a composition ever publishes through it.
            // Resolved at prepare: the publishing block's output and DC bias by index.
            // A stamp with no resolvable publisher (or a non-composed one with no DC entry)
            // reads 0, exactly as the map misses did.
            double dcBias = 0.0;
            double macroVolts = 0.0;
            if (stamp.macroBlockIndex >= 0 &&
                static_cast<size_t>(stamp.macroBlockIndex) < macroOut_.size()) {
                macroVolts = macroOut_[static_cast<size_t>(stamp.macroBlockIndex)];
                const ComposedDc* dcPtr =
                    blockScratch_[static_cast<size_t>(stamp.macroBlockIndex)].composedDcPtr;
                if (dcPtr != nullptr) dcBias = dcPtr->dcOperatingPoint;
            }
            rhs[row] = dc
                ? offset
                : (macroVolts + dcBias) * sourceScale;
            break;
        }

        case StampKind::IdealOpAmp: {
            int32_t row = block.nodeCount + stamp.sourceIndex;
            // Input bias currents: a constant current leaving each input node into the pin (positive
            // is conventional current from the circuit into the pin), a right-hand-side term only --
            // `rhs[n] -= i`, the sign every constant current leaving a node takes. Same terms in the
            // operating point and every transient step, railed or not; a grounded input (node 0) has
            // no KCL row. Mirrors reference-runtime.ts `case "ideal-opamp"`.
            if (stamp.inputBiasPlusAmps != 0.0 && stamp.plus != 0) {
                rhs[stamp.plus] -= stamp.inputBiasPlusAmps;
            }
            if (stamp.inputBiasMinusAmps != 0.0 && stamp.minus != 0) {
                rhs[stamp.minus] -= stamp.inputBiasMinusAmps;
            }
            const double offset = opAmpOffsetVolts(stamp);
            matrix[stamp.output * size + row] += 1.0;
            if (!stamp.railHigh.has_value() || !stamp.railLow.has_value()) {
                matrix[row * size + stamp.plus] += 1.0;
                matrix[row * size + stamp.minus] -= 1.0;
                // The short is displaced by the input offset: v(+) - v(-) = -offset. (`== 0.0` keeps
                // the literal +0.0 the row always had.)
                rhs[row] = offset == 0.0 ? 0.0 : -offset;
                break;
            }
            double vcc = *stamp.railHigh;
            double vee = *stamp.railLow;
            double centre = (vcc + vee) / 2.0;
            double halfSwing = opAmpHalfSwing(vcc, vee);
            // Board-p2 row 20 (stamp-hoists), candidate A: the pole alpha
            // and the linear width are hoisted to prepare time (identical
            // expressions at the prepare rate). The DC solve keeps alpha 1
            // and derives the width from it, exactly as before.
            double alpha = dc ? 1.0 : scratch.opampAlpha[static_cast<size_t>(stampIdx)];
            double effectiveGain = alpha * stamp.openLoopGain;
            double linearWidth = dc ? (halfSwing / effectiveGain)
                                    : scratch.opampLinearWidth[static_cast<size_t>(stampIdx)];

            double prevDiff = 0.0;
            double prevStep = 0.0;
            double prevCap = OPAMP_MAX_DIFFERENTIAL_STEP * linearWidth;
            bool hasPrev = false;

            const auto& h = scratch.opampHistory[static_cast<size_t>(stampIdx)];
            prevDiff = h.differential;
            prevStep = h.step;
            prevCap = (h.cap > 0.0) ? h.cap : (OPAMP_MAX_DIFFERENTIAL_STEP * linearWidth);
            hasPrev = (h.cap > 0.0);

            // The differential the output stage sees: the pins' plus the input offset. The band, the
            // step limiter, its history and the pole are all stated in this one quantity.
            double pinDiff = solution[stamp.plus] - solution[stamp.minus];
            double rawDiff = offset == 0.0 ? pinDiff : pinDiff + offset;
            double band = OPAMP_DIFFERENTIAL_BAND * linearWidth;
            double bounded = clamp(rawDiff, -band, band);
            // Mirrors reference-runtime.ts: the first iteration measures its step against the
            // seed's own differential (step 0), not against zero.
            if (!hasPrev) prevDiff = bounded;
            double step = bounded - prevDiff;
            double maxStep = OPAMP_MAX_DIFFERENTIAL_STEP * linearWidth;

            bool reversing = hasPrev && prevStep != 0.0 && step != 0.0 && ((step > 0.0) != (prevStep > 0.0));
            double cap = reversing ? std::max(prevCap / 2.0, linearWidth / 64.0) : std::min(maxStep, prevCap * 1.2);
            bool limited = std::abs(step) > cap;
            // Mirrors reference-runtime.ts: a fold is the cap pinned at its floor with the iterate moving
            // at the floor's scale, limited or not (an idle section's jitter does not qualify).
            bool folded = cap <= linearWidth / 8.0 && std::abs(step) >= linearWidth / 256.0;
            if (limited) {
                limitedIterate_ = true;
            }
            if (limited || folded) {
                // Mirrors reference-runtime.ts `limitedOpamp`: the fold candidate for `iterate`.
                limitedOpamp_ = LimitedOpamp{
                    blockIndex,
                    stampIdx,
                    stamp.output,
                    centre,
                    vcc,
                    vee,
                    band,
                    maxStep,
                    folded,
                };
                limitedOpampValid_ = true;
            }
            double diff = limited ? (prevDiff + (step > 0.0 ? 1.0 : -1.0) * cap) : bounded;
            scratch.opampHistory[static_cast<size_t>(stampIdx)] = OpAmpHistory{ diff, step, cap };

            double rawPrev = scratch.opampRawState[static_cast<size_t>(stampIdx)];
            double raw = boundOpAmpRaw(
                dc ? (stamp.openLoopGain * diff) : (alpha * stamp.openLoopGain * diff + (1.0 - alpha) * rawPrev),
                halfSwing);
            double scaled = raw / halfSwing;
            double shape = tanhOneExp(scaled);
            double outVal = centre + halfSwing * shape;
            // The second tanh is the first one again: boundOpAmpRaw clamps raw to
            // ±(OPAMP_SATURATION_BAND * halfSwing), so |scaled| <= 8 always and the
            // clamp is the identity on every reachable input. derivShape = shape.
            double slope = effectiveGain * (1.0 - shape * shape);

            // Mirrors reference-runtime.ts: the tangent passes through the limited differential while
            // the step limiter is active, else through the actual previous differential -- even beyond
            // the band `diff` was clamped to -- so the fixed point is `Vout = outVal` exactly rather
            // than the band's output plus `slope * excess` (the rail leak; see the reference's comment).
            double linearisedAt = limited ? diff : rawDiff;
            matrix[row * size + stamp.output] += 1.0;
            matrix[row * size + stamp.plus] -= slope;
            matrix[row * size + stamp.minus] += slope;
            // The row's unknown is the pins' differential while the tangent was taken at an effective
            // one (offset included): stated in pin terms the point is `linearisedAt - offset`.
            rhs[row] = outVal - slope * (offset == 0.0 ? linearisedAt : linearisedAt - offset);
            break;
        }

        case StampKind::Bjt: {
            // Board-p2 row 20 (stamp-hoists), candidate A: the device sign
            // and the junction critical are hoisted to prepare time.
            int32_t sign = scratch.nlSign[static_cast<size_t>(stampIdx)];
            double vt = stamp.thermalVoltage;
            double is = stamp.saturationCurrent;
            double prevVbe = scratch.bjtHistory[static_cast<size_t>(stampIdx)].first;
            double prevVbc = scratch.bjtHistory[static_cast<size_t>(stampIdx)].second;

            double rawVbe = sign * (solution[stamp.base] - solution[stamp.emitter]);
            double rawVbc = sign * (solution[stamp.base] - solution[stamp.collector]);
            double critical = scratch.nlCritical[static_cast<size_t>(stampIdx)];
            double vbe = limitJunctionCore(rawVbe, prevVbe, vt, is, critical, 0.0, dc);
            double vbc = limitJunctionCore(rawVbc, prevVbc, vt, is, critical, 0.0, dc);
            if (vbe != rawVbe || vbc != rawVbc) limitedIterate_ = true;
            scratch.bjtHistory[static_cast<size_t>(stampIdx)] = {vbe, vbc};

            double expBe = std::exp(std::min(vbe / vt, JUNCTION_EXPONENT_LIMIT));
            double expBc = std::exp(std::min(vbc / vt, JUNCTION_EXPONENT_LIMIT));
            // Mirrors reference-runtime.ts: a junction on the truncation is not a solved junction.
            // Above the cap the current is flat while the stamped slope is not, so an iterate
            // parked there can satisfy the step test without satisfying the equations.
            if (vbe >= JUNCTION_EXPONENT_LIMIT * vt || vbc >= JUNCTION_EXPONENT_LIMIT * vt) {
                limitedIterate_ = true;
            }
            double ift = is * (expBe - 1.0);
            double irt = is * (expBc - 1.0);

            double bf = stamp.forwardBeta;
            double br = stamp.reverseBeta;
            double leak = stamp.leakageAmps;
            double ileak = leak * (expBc - 1.0);
            double gleak = (leak / vt) * expBc;

            double ic = ift - irt * (1.0 + 1.0 / br) - ileak;
            double ib = ift / bf + irt / br + ileak;

            double gif = (is / vt) * expBe;
            double gir = (is / vt) * expBc;
            double gm = gif;
            double gmu = -gir * (1.0 + 1.0 / br) - gleak;
            double gpi = gif / bf;
            double gx = gir / br + gleak;

            int32_t b = stamp.base;
            int32_t c = stamp.collector;
            int32_t e = stamp.emitter;

            auto addJac = [&](int32_t r, double dVb, double dVc, double dVe) {
                matrix[r * size + b] += dVb;
                matrix[r * size + c] += dVc;
                matrix[r * size + e] += dVe;
            };
            addJac(b, gpi + gx, -gx, -gpi);
            addJac(c, gm + gmu, -gmu, -gm);
            addJac(e, -(gpi + gx + gm + gmu), gx + gmu, gpi + gm);

            double ibEq = ib - (gpi * vbe + gx * vbc);
            double icEq = ic - (gm * vbe + gmu * vbc);
            rhs[b] -= sign * ibEq;
            rhs[c] -= sign * icEq;
            rhs[e] += sign * (ibEq + icEq);
            break;
        }

        case StampKind::Fet: {
            // Board-p2 row 20 (stamp-hoists), candidate A: the device sign
            // is hoisted to prepare time (identical comparison).
            double sign = static_cast<double>(scratch.nlSign[static_cast<size_t>(stampIdx)]);
            double rawVgs = sign * (solution[stamp.gate] - solution[stamp.source]);
            double rawVds = sign * (solution[stamp.drain] - solution[stamp.source]);

            const auto& fh = scratch.fetHistory[static_cast<size_t>(stampIdx)];
            double prevVgs = fh.vgs;
            double prevVds = fh.vds;
            double prevVsd = fh.vsd;

            // Retry mode: kFreeGate / kFreeDrain choose which of the two FET step limiters the
            // undamped attempt keeps.
            double vgs = (freeNewton_ && kFreeGate) ? rawVgs : limitFetGate(rawVgs, prevVgs, stamp.thresholdVolts);
            bool conducting = (vgs - stamp.thresholdVolts > 0.0) && (rawVds >= 0.0);
            double vds = (conducting && !(freeNewton_ && kFreeDrain)) ? limitFetDrain(rawVds, prevVds) : rawVds;
            if (vgs != rawVgs || vds != rawVds) {
                limitedIterate_ = true;
            }
            // The body diode's own previous across, under the fet's single history
            // key. Written back with vgs/vds at the end of the case.
            double vsd = prevVsd;

            double beta = stamp.transconductance;
            double lambda = stamp.channelLengthModulation;

            auto forward = [&](double gateSource, double drainSource) {
                double driveRaw = gateSource - stamp.thresholdVolts;
                // Subthreshold conduction, mirroring reference-runtime.ts: softplus
                // effective drive when subthresholdVolts > 0 (JFETs), legacy hard
                // cutoff otherwise (MOSFETs carry no channel current below threshold).
                double subVolts = stamp.subthresholdVolts;
                double drive = driveRaw;
                if (subVolts > 0.0) {
                    double x = driveRaw / subVolts;
                    drive = x > 40.0 ? driveRaw : (x < -40.0 ? subVolts * std::exp(x) : subVolts * std::log1p(std::exp(x)));
                } else if (driveRaw <= 0.0) {
                    // Genuinely cut off: the audio-path law is `I = 0`, so its derivative is
                    // zero too. The 1e-12 S floor survives only in the operating-point pass
                    // (`dc`), where it is a continuation memory: the companion `I0 - g*v0`
                    // turns it into `g*v = g*v0`, which holds a floating node's previous
                    // drain-source voltage while the continuation walks. In the transient it
                    // would make Newton relax that node by a constant factor per iteration
                    // (the PUP phaser's 6/7 walk), and `GMIN_SIEMENS` already conditions every
                    // node there. Mirrors reference-runtime.ts's cut-off branch, including the
                    // branch-selection evidence in its comment.
                    return std::make_tuple(0.0, 0.0, dc ? 1e-12 : 0.0);
                }
                if (drainSource < drive) {
                    double current = beta * drainSource * (2.0 * drive - drainSource) * (1.0 + lambda * drainSource);
                    double gm = 2.0 * beta * drainSource * (1.0 + lambda * drainSource);
                    double gds = 2.0 * beta * (drive - drainSource) * (1.0 + lambda * drainSource) +
                                 beta * drainSource * (2.0 * drive - drainSource) * lambda;
                    return std::make_tuple(current, gm, gds);
                }
                double current = beta * drive * drive * (1.0 + lambda * drainSource);
                double gm = 2.0 * beta * drive * (1.0 + lambda * drainSource);
                // Saturation, same split: the operating-point pass adds the 1e-12 S floor
                // (a saturated channel's current has no vds dependence with lambda 0, so a
                // drain node whose only element is that channel has no equation without it);
                // the transient keeps the exact derivative. Mirrors reference-runtime.ts.
                double gds = beta * drive * drive * lambda + (dc ? 1e-12 : 0.0);
                return std::make_tuple(current, gm, gds);
            };

            double drainCurrent = 0.0;
            double gm = 0.0;
            double gds = 0.0;
            if (vds >= 0.0) {
                auto [c, m, d] = forward(vgs, vds);
                drainCurrent = c;
                gm = m;
                gds = d;
            } else {
                auto [c, m, d] = forward(vgs - vds, -vds);
                drainCurrent = -c;
                gm = -m;
                gds = m + d;
            }

            int32_t d = stamp.drain;
            int32_t sNode = stamp.source;
            int32_t g = stamp.gate;

            matrix[d * size + g] += gm;
            matrix[d * size + d] += gds;
            matrix[d * size + sNode] -= gm + gds;
            matrix[sNode * size + g] -= gm;
            matrix[sNode * size + d] -= gds;
            matrix[sNode * size + sNode] += gm + gds;

            double equivalent = drainCurrent - (gm * vgs + gds * vds);
            rhs[d] -= sign * equivalent;
            rhs[sNode] += sign * equivalent;

            // Gate-source junction, identical in form to the triode's grid conduction below.
            // A MOSFET's insulated gate has gateSaturationCurrent == 0 and this contributes
            // nothing, which is what this stamp did for every FET before; a JFET's gate is a
            // PN junction, and without it the solve can park at a forward-biased Vgs no
            // physical part holds. Softplus, so the current grows linearly once conducting
            // and needs no limiter beyond the limitFetGate step already applied to vgs.
            // vgs is channel-signed, so the conductance with respect to the unsigned
            // gate-source difference is ggate either way and only the companion current
            // carries sign -- the same convention the drain terms above use.
            if (stamp.gateSaturationCurrent > 0.0) {
                double gateCurrent = 0.0;
                double ggate = 0.0;
                double gateOver = vgs - stamp.gateOnsetVolts;
                if (gateOver > -40.0 * stamp.gateScaleVolts) {
                    double x = gateOver / stamp.gateScaleVolts;
                    double softened = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                    gateCurrent = stamp.gateSaturationCurrent * softened;
                    double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                    ggate = (stamp.gateSaturationCurrent / stamp.gateScaleVolts) * sigmoid;
                }
                // TWO JUNCTIONS, NOT ONE. Mirrors `reference-runtime.ts`: a JFET's gate is a PN
                // junction to BOTH ends of the channel, the same junction with the same parameters
                // evaluated at vgs and at vgd, which the channel-signed frame spells `vgs - vds`.
                // A MOSFET's gateSaturationCurrent == 0 skips both, so the CMOS-logic FETs the
                // inverter and gate lowerings emit are unchanged by construction.
                auto junction = [&](double across, double& current, double& conductance) {
                    current = 0.0;
                    conductance = 0.0;
                    double over = across - stamp.gateOnsetVolts;
                    if (over <= -40.0 * stamp.gateScaleVolts) { return; }
                    double x = over / stamp.gateScaleVolts;
                    double softened = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                    double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                    current = stamp.gateSaturationCurrent * softened;
                    conductance = (stamp.gateSaturationCurrent / stamp.gateScaleVolts) * sigmoid;
                };
                auto stampJunction = [&](int32_t other, double across) {
                    double current = 0.0, conductance = 0.0;
                    junction(across, current, conductance);
                    matrix[g * size + g] += conductance;
                    matrix[g * size + other] -= conductance;
                    matrix[other * size + g] -= conductance;
                    matrix[other * size + other] += conductance;
                    double equivalentGate = current - conductance * across;
                    rhs[g] -= sign * equivalentGate;
                    rhs[other] += sign * equivalentGate;
                };
                double limitedVgs = limitGateJunctionDownward(vgs, prevVgs, stamp.gateOnsetVolts, stamp.gateScaleVolts, dc);
                double limitedVgd = limitGateJunctionDownward(vgs - vds, prevVgs - prevVds, stamp.gateOnsetVolts, stamp.gateScaleVolts, dc);
                if (limitedVgs != vgs || limitedVgd != vgs - vds) limitedIterate_ = true;
                stampJunction(sNode, limitedVgs);
                stampJunction(d, limitedVgd);
            }

            // The MOSFET body diode, source-to-drain. Mirrors `reference-runtime.ts`:
            // a discrete MOSFET is a four-terminal structure with its body tied to
            // the source, so the diode is always present (n-channel anode at the
            // source, p-channel mirrored via the physical nodes). A JFET has none:
            // both stamp fields are absent (0) and this block contributes nothing,
            // which is what this stamp did for every FET before.
            //
            // Stamped inside the fet solve (the fet's single history key, the shared
            // junction damping) rather than as a separate diode device, so the
            // program shape for a JFET is unchanged and a MOSFET program carries
            // the diode parameters in its own stamp.
            if (stamp.bodySaturationCurrent > 0.0 && stamp.bodyEmissionCoefficient > 0.0) {
                double bodyIs = stamp.bodySaturationCurrent;
                double bodyScale = stamp.bodyEmissionCoefficient * 0.025852;
                // Board-p2 row 20 (stamp-hoists), candidate A: channel side
                // and body critical hoisted to prepare time.
                bool isN = scratch.nlSign[static_cast<size_t>(stampIdx)] > 0;
                int32_t bodyAnode = isN ? sNode : d;
                int32_t bodyCathode = isN ? d : sNode;
                double rawBody = solution[bodyAnode] - solution[bodyCathode];
                double acrossBody = limitJunctionCore(
                    rawBody, vsd, bodyScale, bodyIs,
                    scratch.nlCritical[static_cast<size_t>(stampIdx)], 0.0, dc);
                if (acrossBody != rawBody) {
                    limitedIterate_ = true;
                }
                vsd = acrossBody;
                // Plain exponential (no series resistance: the bulk resistance is
                // not in the source), capped like every other junction so an
                // undamped first iterate cannot overflow.
                double exponential = std::exp(std::min(acrossBody / bodyScale, JUNCTION_EXPONENT_LIMIT));
                double bodyCurrent = bodyIs * (exponential - 1.0);
                // No added conductance floor: the channel already stamps its own
                // 1e-12 floor between the same two nodes, and a floor here would
                // perturb every MOSFET render at 1e-12 even where the diode never
                // conducts.
                double bodyConductance = (bodyIs * exponential) / bodyScale;
                double bodyEquivalent = bodyCurrent - bodyConductance * acrossBody;
                stampConductance(matrix, size, bodyAnode, bodyCathode, bodyConductance);
                rhs[bodyAnode] -= bodyEquivalent;
                rhs[bodyCathode] += bodyEquivalent;
            }
            scratch.fetHistory[static_cast<size_t>(stampIdx)] = FetHistory{ vgs, vds, vsd };
            break;
        }

        case StampKind::Optocoupler: {
            double across = solution[stamp.ledAnode] - solution[stamp.ledCathode];
            // From `component-diode-chips.json`'s `LED-RED` entry, whose aliases include
            // `VTL5C2 (LED emitter side of the CdS optocoupler)`: `emissionCoefficient` typ 2
            // and `forwardVoltageAt1mA` typ 1.8 V. Was `0.05` and `1e-12`, an ideality of 1.934
            // against a saturation current six orders too large, which put the knee at 1.036 V
            // where the cited part's own minimum is 1.65 V. Identical to reference-runtime.ts,
            // which `test-v2-wasm-parity.ts` compares against.
            double scale = OPTO_LED_EMISSION_VOLTS;
            double exponential = std::exp(std::min(across / scale, JUNCTION_EXPONENT_LIMIT));
            double ledCurrent = OPTO_LED_SATURATION_AMPS * (exponential - 1.0);
            // The trailing 1e-12 is a conductance floor, not a saturation current.
            double ledConductance = std::max((OPTO_LED_SATURATION_AMPS * exponential) / scale, 1e-12);
            double ledEquivalent = ledCurrent - ledConductance * across;

            stampConductance(matrix, size, stamp.ledAnode, stamp.ledCathode, ledConductance);
            rhs[stamp.ledAnode] -= ledEquivalent;
            rhs[stamp.ledCathode] += ledEquivalent;

            // Generic exponential by default (bit-identical to the previous law, and to every
            // part in the shared catalog bucket that carries no cited current-resistance curve).
            // A part with a power-law fit gets `ohms = coefficient * amps^exponent` instead;
            // a part with a measured table gets log-log interpolation instead, and the table
            // wins over the power-law pair when a stamp carries both. All clamped to
            // [ldrMinOhms, ldrMaxOhms]; identical to reference-runtime.ts, which
            // `test-v2-wasm-parity.ts` compares against.
            double rLdr;
            if (stamp.ldrTableCurrentAmps.has_value() && stamp.ldrTableOhms.has_value() &&
                stamp.ldrTableCurrentAmps.value().size() == stamp.ldrTableOhms.value().size() &&
                stamp.ldrTableCurrentAmps.value().size() >= 2) {
                const auto& tblI = stamp.ldrTableCurrentAmps.value();
                const auto& tblR = stamp.ldrTableOhms.value();
                if (!(ledCurrent > 0.0)) {
                    rLdr = stamp.ldrMaxOhms;
                } else {
                    size_t n = tblI.size();
                    size_t lo = 0, hi = 1;
                    if (ledCurrent <= tblI[0]) { lo = 0; hi = 1; }
                    else if (ledCurrent >= tblI[n - 1]) { lo = n - 2; hi = n - 1; }
                    else {
                        for (size_t i = 0; i + 1 < n; ++i) {
                            if (ledCurrent >= tblI[i] && ledCurrent <= tblI[i + 1]) { lo = i; hi = i + 1; break; }
                        }
                    }
                    double lnI = std::log(ledCurrent);
                    double lnI0 = std::log(tblI[lo]);
                    double lnI1 = std::log(tblI[hi]);
                    double lnR0 = std::log(tblR[lo]);
                    double lnR1 = std::log(tblR[hi]);
                    double slope = (lnR1 - lnR0) / (lnI1 - lnI0);
                    double raw = std::exp(lnR0 + (lnI - lnI0) * slope);
                    rLdr = std::min(std::max(raw, stamp.ldrMinOhms), stamp.ldrMaxOhms);
                }
            } else if (stamp.ldrPowerLawCoefficientOhms.has_value() && stamp.ldrPowerLawExponent.has_value()) {
                double powerLawCurrent = std::max(ledCurrent, 0.0);
                double raw = stamp.ldrPowerLawCoefficientOhms.value() *
                    std::pow(powerLawCurrent, stamp.ldrPowerLawExponent.value());
                rLdr = std::min(std::max(raw, stamp.ldrMinOhms), stamp.ldrMaxOhms);
            } else {
                double alpha = 1000.0;
                rLdr = stamp.ldrMinOhms + (stamp.ldrMaxOhms - stamp.ldrMinOhms) * std::exp(-alpha * ledCurrent);
            }
            double gLdr = std::max(1.0 / rLdr, 1e-12);
            stampConductance(matrix, size, stamp.ldrA, stamp.ldrB, gLdr);
            break;
        }

        case StampKind::AnalogSwitch: {
            double vA = solution[stamp.a];
            double vB = solution[stamp.b];
            double vCtrl = solution[stamp.controlNode];

            double across = vA - vB;
            double vDiff = vCtrl - stamp.thresholdVolts;

            double alpha = 10.0;
            double sigmoid = 1.0 / (1.0 + std::exp(std::max(-80.0, std::min(-alpha * vDiff, 80.0))));

            double gOn = 1.0 / stamp.onOhms;
            double gOff = 1.0 / stamp.offOhms;
            double g = gOff + (gOn - gOff) * sigmoid;

            double dSigmoid = alpha * sigmoid * (1.0 - sigmoid);
            double dg_dvCtrl = (gOn - gOff) * dSigmoid;

            double coupling = dg_dvCtrl * across;
            double residual = coupling * vCtrl;

            stampConductance(matrix, size, stamp.a, stamp.b, g);

            if (stamp.a != 0) {
                matrix[stamp.a * size + stamp.controlNode] += coupling;
                rhs[stamp.a] += residual;
            }
            if (stamp.b != 0) {
                matrix[stamp.b * size + stamp.controlNode] -= coupling;
                rhs[stamp.b] -= residual;
            }
            break;
        }

        case StampKind::Vccs: {
            double gm = stamp.transconductance;
            if (stamp.outP != 0) {
                if (stamp.inP != 0) matrix[stamp.outP * size + stamp.inP] += gm;
                if (stamp.inN != 0) matrix[stamp.outP * size + stamp.inN] -= gm;
                if (stamp.biasVolts != 0.0) {
                    rhs[stamp.outP] += gm * stamp.biasVolts;
                }
            }
            if (stamp.outN != 0) {
                if (stamp.inP != 0) matrix[stamp.outN * size + stamp.inP] -= gm;
                if (stamp.inN != 0) matrix[stamp.outN * size + stamp.inN] += gm;
                if (stamp.biasVolts != 0.0) {
                    rhs[stamp.outN] -= gm * stamp.biasVolts;
                }
            }
            break;
        }

        case StampKind::Transformer: {
            int32_t row = block.nodeCount + stamp.sourceIndex;
            double n = stamp.turnsRatio;
            matrix[row * size + stamp.primaryPlus] += 1.0;
            matrix[row * size + stamp.primaryMinus] -= 1.0;
            matrix[row * size + stamp.secondaryPlus] -= n;
            matrix[row * size + stamp.secondaryMinus] += n;
            matrix[stamp.primaryPlus * size + row] += 1.0;
            matrix[stamp.primaryMinus * size + row] -= 1.0;
            matrix[stamp.secondaryPlus * size + row] -= n;
            matrix[stamp.secondaryMinus * size + row] += n;
            rhs[row] = 0.0;
            break;
        }

        case StampKind::Triode: {
            double cathodeVolts = solution[stamp.cathode];
            double rawVgk = solution[stamp.grid] - cathodeVolts;
            double rawVpk = solution[stamp.plate] - cathodeVolts;
            const auto& th = scratch.triodeHistory[static_cast<size_t>(stampIdx)];
            double prevVgk = th.vgk;
            double prevVpk = th.vpk;

            double vgk = dc ? rawVgk : limitTriodeGridStep(rawVgk, prevVgk);
            bool conducting = rawVpk > 0.0 && rawVgk > kTriodeGridCutoffThresholdVolts;
            double vpk = dc ? rawVpk : (conducting ? limitTriodeStep(rawVpk, std::max(prevVpk, 0.0), kTriodePlateStepVolts) : rawVpk);

            if (vgk != rawVgk || vpk != rawVpk) {
                limitedIterate_ = true;
            }
            scratch.triodeHistory[static_cast<size_t>(stampIdx)] = TriodeHistory{ vgk, vpk, 0.0 };

            double denominator = std::sqrt(stamp.kvb + vpk * vpk);
            double inner = stamp.kp * (1.0 / stamp.mu + (vgk + stamp.contactPotentialVolts) / denominator);
            double softened = inner > 40.0 ? inner : (inner < -40.0 ? std::exp(inner) : std::log1p(std::exp(inner)));
            double vpkEff = vpk > 20.0 ? vpk : (vpk < -20.0 ? std::exp(vpk) : std::log1p(std::exp(vpk)));
            double vpkSigmoid = vpk > 20.0 ? 1.0 : (vpk < -20.0 ? std::exp(vpk) : 1.0 / (1.0 + std::exp(-vpk)));
            double e1 = (vpkEff / stamp.kp) * softened;

            double plateCurrent = 0.0;
            double gm = 0.0;
            double gp = 0.0;
            if (e1 > 0.0) {
                plateCurrent = (2.0 / stamp.kg1) * std::pow(e1, stamp.ex);
                double dIdE1 = stamp.ex * plateCurrent / e1;
                double sigmoid = inner > 40.0 ? 1.0 : (inner < -40.0 ? std::exp(inner) : 1.0 / (1.0 + std::exp(-inner)));
                double dInnerDVgk = stamp.kp / denominator;
                double dInnerDVpk = -stamp.kp * (vgk + stamp.contactPotentialVolts) * vpk / (denominator * (stamp.kvb + vpk * vpk));
                double dE1DVgk = (vpkEff / stamp.kp) * sigmoid * dInnerDVgk;
                double dE1DVpk = (vpkSigmoid * softened) / stamp.kp + (vpkEff / stamp.kp) * sigmoid * dInnerDVpk;
                gm = dIdE1 * dE1DVgk;
                gp = dIdE1 * dE1DVpk;
            }
            gp += 1e-12;

            double gridCurrent = 0.0;
            double gg = 0.0;
            double over = vgk - stamp.gridOnsetVolts;
            if (over > -40.0 * stamp.gridScaleVolts) {
                double x = over / stamp.gridScaleVolts;
                double softened = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                gridCurrent = stamp.gridSaturationCurrent * softened;
                double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                gg = (stamp.gridSaturationCurrent / stamp.gridScaleVolts) * sigmoid;
            }

            int32_t p = stamp.plate;
            int32_t k = stamp.cathode;
            int32_t g = stamp.grid;

            matrix[p * size + g] += gm;
            matrix[p * size + p] += gp;
            matrix[p * size + k] -= gm + gp;
            matrix[k * size + g] -= gm;
            matrix[k * size + p] -= gp;
            matrix[k * size + k] += gm + gp;

            double equivalent = plateCurrent - (gm * vgk + gp * vpk);
            rhs[p] -= equivalent;
            rhs[k] += equivalent;

            matrix[g * size + g] += gg;
            matrix[g * size + k] -= gg;
            matrix[k * size + g] -= gg;
            matrix[k * size + k] += gg;

            double gridEquivalent = gridCurrent - gg * vgk;
            rhs[g] -= gridEquivalent;
            rhs[k] += gridEquivalent;
            break;
        }

        case StampKind::Pentode: {
            double cathodeVolts = solution[stamp.cathode];
            double rawVgk = solution[stamp.grid] - cathodeVolts;
            double rawVsk = solution[stamp.screen] - cathodeVolts;
            double rawVpk = solution[stamp.plate] - cathodeVolts;
            const auto& pth = scratch.triodeHistory[static_cast<size_t>(stampIdx)];
            double prevVgk = pth.vgk;
            double prevVpk = pth.vpk;
            double prevVsk = pth.vsk;

            double vgk = dc ? rawVgk : limitTriodeGridStep(rawVgk, prevVgk);
            bool conducting = rawVpk > 0.0 && rawVgk > kTriodeGridCutoffThresholdVolts;
            double vpk = dc ? rawVpk : (rawVpk > 0.0 ? limitTriodeStep(rawVpk, std::max(prevVpk, 0.0), kTriodePlateStepVolts) : rawVpk);
            double vsk = dc ? rawVsk : (conducting ? limitTriodeStep(rawVsk, std::max(prevVsk, 0.0), kTriodePlateStepVolts) : rawVsk);

            if (vgk != rawVgk || vpk != rawVpk || vsk != rawVsk) {
                limitedIterate_ = true;
            }
            scratch.triodeHistory[static_cast<size_t>(stampIdx)] = TriodeHistory{ vgk, vpk, vsk };

            double vpkEff = std::max(vpk, 0.0);
            double vskEff = std::max(vsk, 0.0);
            double denominator = std::sqrt(stamp.kvb + vskEff * vskEff);
            double inner = stamp.kp * (1.0 / stamp.mu + (vgk + stamp.contactPotentialVolts) / denominator);
            double softened = inner > 40.0 ? inner : (inner < -40.0 ? std::exp(inner) : std::log1p(std::exp(inner)));
            double e1 = (vskEff / stamp.kp) * softened;
            double gate = std::atan(vpkEff / stamp.kvb);

            double plateCurrent = 0.0;
            double gm = 0.0;
            double gs = 0.0;
            double gp = 0.0;
            if (e1 > 0.0 && vpkEff > 0.0) {
                double cathodeCurrent = (2.0 / stamp.kg1) * std::pow(e1, stamp.ex);
                plateCurrent = cathodeCurrent * gate;
                double dIdE1 = stamp.ex * cathodeCurrent / e1;
                double sigmoid = inner > 40.0 ? 1.0 : (inner < -40.0 ? std::exp(inner) : 1.0 / (1.0 + std::exp(-inner)));
                double dE1DVgk = (vskEff / stamp.kp) * sigmoid * (stamp.kp / denominator);
                double dInnerDVsk = -stamp.kp * (vgk + stamp.contactPotentialVolts) * vskEff / (denominator * (stamp.kvb + vskEff * vskEff));
                double dE1DVsk = softened / stamp.kp + (vskEff / stamp.kp) * sigmoid * dInnerDVsk;
                gm = dIdE1 * dE1DVgk * gate;
                gs = dIdE1 * dE1DVsk * gate;
                gp = (cathodeCurrent * stamp.kvb) / (stamp.kvb * stamp.kvb + vpkEff * vpkEff);
            }
            gp += 1e-12;

            double gridCurrent = 0.0;
            double gg = 0.0;
            double pentodeOver = vgk - stamp.gridOnsetVolts;
            if (pentodeOver > -40.0 * stamp.gridScaleVolts) {
                double x = pentodeOver / stamp.gridScaleVolts;
                double softenedGrid = x > 40.0 ? x : (x < -40.0 ? std::exp(x) : std::log1p(std::exp(x)));
                gridCurrent = stamp.gridSaturationCurrent * softenedGrid;
                double sigmoid = x > 40.0 ? 1.0 : (x < -40.0 ? std::exp(x) : 1.0 / (1.0 + std::exp(-x)));
                gg = (stamp.gridSaturationCurrent / stamp.gridScaleVolts) * sigmoid;
            }

            int32_t pp = stamp.plate;
            int32_t kk = stamp.cathode;
            int32_t gg1 = stamp.grid;
            int32_t ss = stamp.screen;

            matrix[pp * size + gg1] += gm;
            matrix[pp * size + ss] += gs;
            matrix[pp * size + pp] += gp;
            matrix[pp * size + kk] -= gm + gs + gp;
            matrix[kk * size + gg1] -= gm;
            matrix[kk * size + ss] -= gs;
            matrix[kk * size + pp] -= gp;
            matrix[kk * size + kk] += gm + gs + gp;

            double pentodeEquivalent = plateCurrent - (gm * vgk + gs * vsk + gp * vpk);
            rhs[pp] -= pentodeEquivalent;
            rhs[kk] += pentodeEquivalent;

            // Screen<->cathode source: a share of the plate current, not a constant. Its
            // linearization is screenShare times the plate source's (gm, gs, gp). 0/absent is a
            // no-op, so a law without a screen figure behaves exactly as before.
            if (stamp.screenShare > 0.0) {
                double screenCurrent = plateCurrent * stamp.screenShare;
                double screenEquivalent =
                    screenCurrent - stamp.screenShare * (gm * vgk + gs * vsk + gp * vpk);
                rhs[ss] -= screenEquivalent;
                rhs[kk] += screenEquivalent;
                matrix[ss * size + gg1] += stamp.screenShare * gm;
                matrix[ss * size + ss] += stamp.screenShare * gs;
                matrix[ss * size + pp] += stamp.screenShare * gp;
                matrix[ss * size + kk] -= stamp.screenShare * (gm + gs + gp);
                matrix[kk * size + gg1] -= stamp.screenShare * gm;
                matrix[kk * size + ss] -= stamp.screenShare * gs;
                matrix[kk * size + pp] -= stamp.screenShare * gp;
                matrix[kk * size + kk] += stamp.screenShare * (gm + gs + gp);
            }

            matrix[gg1 * size + gg1] += gg;
            matrix[gg1 * size + kk] -= gg;
            matrix[kk * size + gg1] -= gg;
            matrix[kk * size + kk] += gg;

            double pentodeGridEquivalent = gridCurrent - gg * vgk;
            rhs[gg1] -= pentodeGridEquivalent;
            rhs[kk] += pentodeGridEquivalent;
            break;
        }

        case StampKind::TubeDiode: {
            double across = solution[stamp.plate] - solution[stamp.cathode];
            double forward = std::max(across, 0.0);
            double current = stamp.perveance * std::pow(forward, stamp.exponent);
            double conductance = std::max(
                forward > 0.0 ? (stamp.exponent * current / forward) : 0.0,
                1e-12
            );
            double equivalent = current - conductance * across;
            stampConductance(matrix, size, stamp.plate, stamp.cathode, conductance);
            rhs[stamp.plate] -= equivalent;
            rhs[stamp.cathode] += equivalent;
            break;
        }

        case StampKind::LogicDivider: {
            int32_t stateIdx = stamp.stateIndex;
            // Once-per-sample guard by stamp slot (was a string-keyed map lookup per call).
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            if (static_cast<int64_t>(elapsedSamples_) != guard) {
                guard = static_cast<int64_t>(elapsedSamples_);
                double vClkPrev = state[stateIdx + 1];
                double vClk = solution[stamp.clockNode] - solution[stamp.gndNode];
                if (vClkPrev < stamp.thresholdVolts && vClk >= stamp.thresholdVolts) {
                    state[stateIdx] = 1.0 - state[stateIdx];
                }
                state[stateIdx + 1] = vClk;
            }

            double Q = state[stateIdx];
            int32_t row = block.nodeCount + stamp.sourceIndex;
            matrix[row * size + stamp.qNode] += 1.0;
            matrix[stamp.qNode * size + row] += 1.0;
            matrix[row * size + stamp.gndNode] -= 1.0;
            matrix[stamp.gndNode * size + row] -= 1.0;
            matrix[row * size + row] -= 1.0;
            rhs[row] = Q * stamp.highVolts;
            break;
        }

        case StampKind::DFlipFlop: {
            // One D-type flip-flop with asynchronous set/reset. Same once-per-sample
            // guard as LogicDivider: the edge is detected against the previous
            // sample's clock, so one sample commits Q and /Q exactly once. The
            // supply is read solved every sample -- driven high is the VDD pin's
            // voltage, input threshold the CMOS half-supply of the solved span.
            int32_t stateIdx = stamp.stateIndex;
            // Once-per-sample guard by stamp slot (was a string-keyed map lookup per call).
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            if (static_cast<int64_t>(elapsedSamples_) != guard) {
                guard = static_cast<int64_t>(elapsedSamples_);
                double vSup = solution[stamp.vddNode] - solution[stamp.vssNode];
                double vThr = solution[stamp.vssNode] + vSup / 2.0;
                double vClkPrev = state[stateIdx + 2];
                double vClk = solution[stamp.clockNode] - solution[stamp.vssNode];
                double vD = solution[stamp.dNode] - solution[stamp.vssNode];
                double vSet = solution[stamp.setNode] - solution[stamp.vssNode];
                double vReset = solution[stamp.resetNode] - solution[stamp.vssNode];
                // TI CD4013B / ON MC14013B truth table: async SET/RESET are
                // active-high and override the clock; both high drive Q and /Q
                // high together; otherwise a rising clock edge samples D.
                bool setHigh = vSet >= vThr;
                bool resetHigh = vReset >= vThr;
                if (setHigh && resetHigh) {
                    state[stateIdx] = 1.0;
                    state[stateIdx + 1] = 1.0;
                } else if (setHigh) {
                    state[stateIdx] = 1.0;
                    state[stateIdx + 1] = 0.0;
                } else if (resetHigh) {
                    state[stateIdx] = 0.0;
                    state[stateIdx + 1] = 1.0;
                } else if (vClkPrev < vThr && vClk >= vThr) {
                    double q = (vD >= vThr) ? 1.0 : 0.0;
                    state[stateIdx] = q;
                    state[stateIdx + 1] = 1.0 - q;
                }
                state[stateIdx + 2] = vClk;
            }

            double Q = state[stateIdx];
            double Qbar = state[stateIdx + 1];
            double vSupOut = solution[stamp.vddNode] - solution[stamp.vssNode];
            double vSsOut = solution[stamp.vssNode];
            int32_t rowQ = block.nodeCount + stamp.sourceIndex;
            matrix[rowQ * size + stamp.qNode] += 1.0;
            matrix[stamp.qNode * size + rowQ] += 1.0;
            matrix[rowQ * size + stamp.vssNode] -= 1.0;
            matrix[stamp.vssNode * size + rowQ] -= 1.0;
            matrix[rowQ * size + rowQ] -= 1.0;
            rhs[rowQ] = vSsOut + Q * vSupOut;
            int32_t rowQbar = block.nodeCount + stamp.sourceIndex2;
            matrix[rowQbar * size + stamp.qBarNode] += 1.0;
            matrix[stamp.qBarNode * size + rowQbar] += 1.0;
            matrix[rowQbar * size + stamp.vssNode] -= 1.0;
            matrix[stamp.vssNode * size + rowQbar] -= 1.0;
            matrix[rowQbar * size + rowQbar] -= 1.0;
            rhs[rowQbar] = vSsOut + Qbar * vSupOut;
            break;
        }

        case StampKind::ShiftRegister: {
            // One CD4015B half. Same once-per-sample guard as the D flip-flop:
            // the edge is detected against the previous sample's clock, so the
            // register commits exactly once however Newton converges. Supply is
            // read solved every sample (driven high = VDD pin, threshold = the
            // CMOS half-supply of the solved span).
            int32_t stateIdx = stamp.stateIndex;
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            if (static_cast<int64_t>(elapsedSamples_) != guard) {
                guard = static_cast<int64_t>(elapsedSamples_);
                double vSup = solution[stamp.vddNode] - solution[stamp.vssNode];
                double vThr = solution[stamp.vssNode] + vSup / 2.0;
                double vClkPrev = state[stateIdx + 4];
                double vClk = solution[stamp.clockNode] - solution[stamp.vssNode];
                double vData = solution[stamp.dNode] - solution[stamp.vssNode];
                double vReset = solution[stamp.resetNode] - solution[stamp.vssNode];

                // Snapshot every old stage before writing any of them: all four
                // stages share one clock, so stage n+1 takes what stage n held
                // BEFORE the edge. Assigning in place would ripple one 1 through
                // all four on a single clock.
                double q1Old = state[stateIdx];
                double q2Old = state[stateIdx + 1];
                double q3Old = state[stateIdx + 2];

                if (vReset >= vThr) {
                    // TI CD4015B SCHS025D p. 3-42 truth table: RESET high clears
                    // every stage regardless of the clock.
                    state[stateIdx] = 0.0;
                    state[stateIdx + 1] = 0.0;
                    state[stateIdx + 2] = 0.0;
                    state[stateIdx + 3] = 0.0;
                } else if (vClkPrev < vThr && vClk >= vThr) {
                    state[stateIdx] = (vData >= vThr) ? 1.0 : 0.0;
                    state[stateIdx + 1] = q1Old;
                    state[stateIdx + 2] = q2Old;
                    state[stateIdx + 3] = q3Old;
                }
                state[stateIdx + 4] = vClk;
            }

            double vSupOut = solution[stamp.vddNode] - solution[stamp.vssNode];
            double vSsOut = solution[stamp.vssNode];
            const NodeId qs[4] = { stamp.q1Node, stamp.q2Node, stamp.q3Node, stamp.q4Node };
            for (int32_t offset = 0; offset < 4; ++offset) {
                int32_t row = block.nodeCount + stamp.sourceIndex + offset;
                matrix[row * size + qs[offset]] += 1.0;
                matrix[qs[offset] * size + row] += 1.0;
                matrix[row * size + stamp.vssNode] -= 1.0;
                matrix[stamp.vssNode * size + row] -= 1.0;
                matrix[row * size + row] -= 1.0;
                rhs[row] = vSsOut + state[stateIdx + offset] * vSupOut;
            }
            break;
        }

        case StampKind::PhaseLockedLoop: {
            // The whole CD4046B. Mirrors reference-runtime.ts `case "phase-locked-loop"`;
            // any change here must be made there first.
            const int32_t stateIdx = stamp.stateIndex;
            // State layout, six slots: 0 phase, 1 previous signal bit, 2 VCO output level,
            // 3 previous comparator bit, 4 phase-comparator-I level, 5 phase-comparator-II
            // driver (0 n-on, 1 p-on, 2 off). The three discrete values are zeroed on the
            // first transient sample and quantised on every committed sample (see below);
            // nothing assumes which absolute slots they land on, because the operating-
            // point perturbation walks even absolute indices of the whole block. The
            // once-per-sample guard is `shiftGuard[stampIdx]`, this stamp's own slot.
            const double vss = solution[stamp.vssNode];
            const double vdd = solution[stamp.vddNode];
            const double supply = vdd - vss;
            const bool powered = supply > 0.05;
            const double threshold = vss + supply / 2.0;
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            // A DC operating-point pass never advances the oscillator, and neither does a
            // second Newton iteration.
            if (!dc && guard != static_cast<int64_t>(elapsedSamples_)) {
                guard = static_cast<int64_t>(elapsedSamples_);
                const double signal = solution[stamp.signalIn];
                const double comparator = solution[stamp.comparatorIn];
                const double inhibit = solution[stamp.inhibit];
                const double vcoIn = solution[stamp.vcoIn];
                const bool signalLow = signal <= vss + 0.3 * supply;
                const bool signalHigh = signal >= vss + 0.7 * supply;
                const int comparatorHigh = (comparator >= threshold) ? 1 : 0;
                const double signalLogic = signalHigh ? 1.0 : (signalLow ? 0.0 : 0.5);
                // Phase comparator I: XOR as a 0..1 level; 0.5 for a signal between the
                // datasheet's logic bands (the average of the real self-biased dither).
                state[static_cast<size_t>(stateIdx) + 4] =
                    (signalLogic == 0.5)
                        ? 0.5
                        : (signalLogic == static_cast<double>(comparatorHigh) ? 0.0 : 1.0);
                // Phase comparator II: the datasheet's positive-edge three-state machine.
                // Mirrors the TS console's comment and SCHA002A Figure 7 / SCHS043B
                // p.3-126: a positive SIGNAL edge advances n-on -> off -> p-on and holds
                // at p-on; a positive COMPARATOR edge advances p-on -> off -> n-on and
                // holds at n-on. Neither edge reads the other input's level, so the
                // detector is a phase-frequency detector and input duty does not matter.
                // Coincident edges end at off (the zero-phase-error state).
                // The operating-point solve adds 5e-6 * n to every EVEN absolute state
                // slot, wherever this stamp's stateIndex lands. Zero the three discrete
                // values on the first transient sample and quantise them on every
                // committed sample, so they are exact for any stateIndex parity.
                if (elapsedSamples_ == 0) {
                    state[static_cast<size_t>(stateIdx) + 1] = 0.0;
                    state[static_cast<size_t>(stateIdx) + 3] = 0.0;
                    state[static_cast<size_t>(stateIdx) + 5] = 0.0;
                }
                const int signalBit = (signalLogic == 1.0) ? 1 : 0;
                const int previousSignal =
                    (state[static_cast<size_t>(stateIdx) + 1] >= 0.5) ? 1 : 0;
                const int previousComparator =
                    (state[static_cast<size_t>(stateIdx) + 3] >= 0.5) ? 1 : 0;
                const double driverRaw = state[static_cast<size_t>(stateIdx) + 5];
                int driver = (driverRaw >= 1.5) ? 2 : (driverRaw >= 0.5 ? 1 : 0);
                state[static_cast<size_t>(stateIdx) + 1] = static_cast<double>(previousSignal);
                state[static_cast<size_t>(stateIdx) + 3] = static_cast<double>(previousComparator);
                state[static_cast<size_t>(stateIdx) + 5] = static_cast<double>(driver);
                const bool signalRose = (signalBit == 1 && previousSignal == 0);
                const bool comparatorRose = (comparatorHigh == 1 && previousComparator == 0);
                if (signalRose && comparatorRose) {
                    driver = 2;
                } else if (signalRose) {
                    if (driver == 0) {
                        driver = 2;
                    } else if (driver == 2) {
                        driver = 1;
                    }
                } else if (comparatorRose) {
                    if (driver == 1) {
                        driver = 2;
                    } else if (driver == 2) {
                        driver = 0;
                    }
                }
                state[static_cast<size_t>(stateIdx) + 5] = static_cast<double>(driver);
                state[static_cast<size_t>(stateIdx) + 1] = static_cast<double>(signalBit);
                state[static_cast<size_t>(stateIdx) + 3] = static_cast<double>(comparatorHigh);
                const bool inhibitHigh = powered && inhibit >= threshold;
                if (powered && !inhibitHigh) {
                    const double normalized = clamp((vcoIn - vss) / supply, 0.0, 1.0);
                    const double c1 = stamp.c1Farads + stamp.pinCapacitanceFarads;
                    const double fmin = (stamp.r2Ohms > 0.0) ? 1.0 / (stamp.r2Ohms * c1) : 0.0;
                    const double fmax = fmin + 1.0 / (stamp.r1Ohms * c1);
                    const double frequency = fmin + (fmax - fmin) * normalized;
                    const double increment = std::min(frequency * dt, 0.5);
                    const double wrapped = state[static_cast<size_t>(stateIdx)] + increment;
                    const double phase = wrapped - std::floor(wrapped);
                    state[static_cast<size_t>(stateIdx)] = phase;
                    state[static_cast<size_t>(stateIdx) + 2] =
                        phaseLockedLoopVcoLevel(phase, increment);
                }
            }

            const double vcoLevel = state[static_cast<size_t>(stateIdx) + 2];
            const double pc1Level = state[static_cast<size_t>(stateIdx) + 4];
            const int pc2Driver = static_cast<int>(state[static_cast<size_t>(stateIdx) + 5]);
            const double pc2Level = (pc2Driver == 1) ? 1.0 : 0.0;
            const double pc2Conductance = (pc2Driver == 2) ? 1e-9 : 1.0;
            const double pulsesLevel = (pc2Driver == 2) ? 1.0 : 0.0;
            const double demodLevel = powered
                ? clamp((solution[stamp.vcoIn] - vss - stamp.demodOffsetVolts) / supply, 0.0, 1.0)
                : 0.0;
            const auto drive = [&](int32_t node, double level, double conductance) {
                const double current = conductance * level * (powered ? supply : 0.0);
                stampConductance(matrix, size, node, stamp.vssNode, conductance);
                rhs[node] += current;
                rhs[stamp.vssNode] -= current;
            };
            drive(stamp.vcoOut, vcoLevel, 1.0);
            drive(stamp.pc1Out, pc1Level, 1.0);
            drive(stamp.pc2Out, pc2Level, pc2Conductance);
            drive(stamp.phasePulses, pulsesLevel, 1.0);
            drive(stamp.demodOut, demodLevel, 1.0);

            // The internal 5.2 V zener, pin 15 to VSS, 40 ohm dynamic resistance.
            const double zenerAcross = solution[stamp.zener] - vss;
            const double zenerOver = std::max(0.0, zenerAcross - stamp.zenerVolts);
            const double zenerConductance = (zenerOver > 0.0) ? 1.0 / stamp.zenerOhms : 1e-12;
            const double zenerCurrent = zenerOver / stamp.zenerOhms;
            const double zenerEquivalent = zenerCurrent - zenerConductance * zenerAcross;
            stampConductance(matrix, size, stamp.zener, stamp.vssNode, zenerConductance);
            rhs[stamp.zener] -= zenerEquivalent;
            rhs[stamp.vssNode] += zenerEquivalent;
            break;
        }

        case StampKind::Timer555: {
            // The whole xx555 precision timer (TI SLFS022K Rev K, Table 6-1 p.13 and the
            // Figure 6-1 note p.10: RESET overrides TRIG, which overrides THRES). Mirrors
            // reference-runtime.ts `case "timer-555"`; any change here must be made there too.
            //
            // State, one slot: the latch (1 = OUT high). The DC operating-point solve perturbs
            // every EVEN absolute slot, wherever this stamp's stateIndex lands, so the read
            // quantises (>= 0.5). The once-per-sample guard is `shiftGuard[stampIdx]`.
            const int32_t stateIdx = stamp.stateIndex;
            const double gnd = solution[stamp.vssNode];
            const double supply = solution[stamp.vddNode] - gnd;
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            // Committed once per solver step from the previous step's converged pin voltages
            // and held for the whole step. A DC operating-point pass never commits.
            if (!dc && guard != static_cast<int64_t>(elapsedSamples_)) {
                guard = static_cast<int64_t>(elapsedSamples_);
                const double reference = (stamp.controlDriven == 1)
                    ? solution[stamp.controlNode] - gnd
                    : stamp.thresholdFraction * supply;
                const bool resetLow = solution[stamp.resetNode] - gnd < stamp.resetThresholdVolts;
                const bool trigLow =
                    solution[stamp.trigNode] - gnd < stamp.triggerFraction * reference;
                const bool thresHigh = solution[stamp.thresNode] - gnd > reference;
                int latch = (state[static_cast<size_t>(stateIdx)] >= 0.5) ? 1 : 0;
                if (resetLow) {
                    latch = 0;
                } else if (trigLow) {
                    latch = 1;
                } else if (thresHigh) {
                    latch = 0;
                }
                state[static_cast<size_t>(stateIdx)] = static_cast<double>(latch);
            }

            const bool high = state[static_cast<size_t>(stateIdx)] >= 0.5;
            // A sign test on the solved supply, no magnitude: an unpowered chip drives nothing.
            const bool powered = supply > 0.0;
            // OUT: a Norton source between the pin and GND (Table 5.5 rows, see the registry).
            // The low state sinks. The high state SOURCES ONLY (TI LM555 SNAS548D page 1
            // "Schematic Diagram", Q27/Q28: an emitter follower): at or above the high level the
            // stamp is the 1 pS floor with no current. A piecewise switch on the previous
            // iterate's pin voltage, mirroring reference-runtime.ts.
            const double outOhms = high ? stamp.outputHighOhms : stamp.outputLowOhms;
            const double outLevel = high ? std::max(0.0, supply - stamp.outputHighDropVolts)
                                         : stamp.outputLowOffsetVolts;
            const bool pinAboveHigh = high && (solution[stamp.outNode] - gnd) >= outLevel;
            const double outConductance = (powered && !pinAboveHigh) ? 1.0 / outOhms : 1e-12;
            const double outCurrent =
                (powered && !pinAboveHigh) ? outConductance * outLevel : 0.0;
            stampConductance(matrix, size, stamp.outNode, stamp.vssNode, outConductance);
            rhs[stamp.outNode] += outCurrent;
            rhs[stamp.vssNode] -= outCurrent;
            // DISCH: the discharge transistor to GND while the latch is low; a 1 pS floor while
            // it is high (numerical, the table's off-state current has no test voltage).
            stampConductance(matrix, size, stamp.dischNode, stamp.vssNode,
                             (!high && powered) ? 1.0 / stamp.dischargeOnOhms : 1e-12);
            break;
        }

        case StampKind::Ota: {
            double vPlus = solution[stamp.plus];
            double vMinus = solution[stamp.minus];
            double vBias = solution[stamp.bias];
            double vVee = solution[stamp.vee];

            double vDiff = vPlus - vMinus;
            double vBiasAcross = vBias - vVee;

            double is = stamp.saturationCurrent;
            double vt = stamp.thermalVoltage;
            double expBias = std::exp(std::max(-80.0, std::min(vBiasAcross / vt, 80.0)));
            double iAbc = is * (expBias - 1.0);

            double gBias = (is / vt) * expBias;

            stampConductance(matrix, size, stamp.bias, stamp.vee, gBias);

            double iAbcResidual = iAbc - gBias * vBiasAcross;
            if (stamp.bias != 0) {
                rhs[stamp.bias] -= iAbcResidual;
            }
            if (stamp.vee != 0) {
                rhs[stamp.vee] += iAbcResidual;
            }

            if (iAbc > 0.0) {
                double tanhVal = tanhOneExp(vDiff / (2.0 * vt));
                // sech^2 = 1 - tanh^2, exactly: the slope of the same curve the value takes.
                double sech2 = 1.0 - tanhVal * tanhVal;

                double iOut = 2.0 * iAbc * tanhVal;

                double gDiff = (iAbc / vt) * sech2;
                double gBiasCtrl = 2.0 * gBias * tanhVal;

                if (stamp.output != 0) {
                    if (stamp.plus != 0) {
                        matrix[stamp.output * size + stamp.plus] -= gDiff;
                    }
                    if (stamp.minus != 0) {
                        matrix[stamp.output * size + stamp.minus] += gDiff;
                    }
                    if (stamp.bias != 0) {
                        matrix[stamp.output * size + stamp.bias] -= gBiasCtrl;
                    }
                    if (stamp.vee != 0) {
                        matrix[stamp.output * size + stamp.vee] += gBiasCtrl;
                    }

                    double iOutResidual = iOut - gDiff * vDiff - gBiasCtrl * vBiasAcross;
                    rhs[stamp.output] += iOutResidual;
                }
            }
            break;
        }

        case StampKind::DbxVca: {
            // Bit-identical mirror of reference-runtime.ts `case "dbx-vca"`:
            // exponential dB law over the smoothed SUSTAIN-coupled rest plus
            // the smoothed log-domain envelope plus the victim-dependent
            // shutdown, all held across this sample's Newton loop exactly
            // like the TS console holds them (compandor precedent). The
            // release TC varies with suppression depth (fast near top,
            // minutes-slow from deep suppression); attack stays fast. The
            // prime rises in silence and falls under signal; the shutdown is
            // pumped only by post-gap transient edges and bled
            // victim-dependently (fast under sustained signal, frozen in
            // silence). With everything held there is no live control
            // derivative. Leaving-positive KCL like the diode; the physical
            // current ENTERS the output node, so terms are negated once.
            int32_t dbxBaseIdx = stamp.stateIndex;
            // Four once-per-sample guards by stamp slot (were four string-keyed map lookups).
            int64_t& ctrlGuardDbx = scratch.dbxGuard[static_cast<size_t>(stampIdx)][0];
            if (static_cast<int64_t>(elapsedSamples_) != ctrlGuardDbx) {
                ctrlGuardDbx = static_cast<int64_t>(elapsedSamples_);
                double vCtrlNowDbx = solution[stamp.controlNode];
                double ctrlPrevDbx = state[dbxBaseIdx];
                double ctrlTcDbx = vCtrlNowDbx > ctrlPrevDbx ? stamp.attackSeconds : stamp.releaseSeconds;
                double ctrlDenomDbx = ctrlTcDbx * options_.sampleRate;
                double ctrlKDbx = ctrlDenomDbx > 0.0 ? 1.0 - std::exp(-1.0 / ctrlDenomDbx) : 1.0;
                state[dbxBaseIdx] = ctrlPrevDbx + (vCtrlNowDbx - ctrlPrevDbx) * ctrlKDbx;
            }
            double vCtrlHeldDbx = state[dbxBaseIdx];
            double kneeHeldDbx = stamp.kneeBaseVolts + stamp.kneeTrack * (vCtrlHeldDbx - 4.65);
            double vInInstDbx = solution[stamp.plus] - solution[stamp.minus];
            double iInInstDbx = vInInstDbx * stamp.inputSiemens;
            int64_t& primeGuardDbx = scratch.dbxGuard[static_cast<size_t>(stampIdx)][1];
            if (static_cast<int64_t>(elapsedSamples_) != primeGuardDbx) {
                primeGuardDbx = static_cast<int64_t>(elapsedSamples_);
                double primeTargetDbx = std::abs(iInInstDbx) > stamp.primeRefCurrent ? 0.0 : 1.0;
                double primePrevDbx = state[dbxBaseIdx + 2];
                double primeTcDbx = primeTargetDbx > primePrevDbx ? stamp.primeRiseSeconds : stamp.primeFallSeconds;
                double primeDenomDbx = primeTcDbx * options_.sampleRate;
                double primeKDbx = primeDenomDbx > 0.0 ? 1.0 - std::exp(-1.0 / primeDenomDbx) : 1.0;
                state[dbxBaseIdx + 2] = primePrevDbx + (primeTargetDbx - primePrevDbx) * primeKDbx;
            }
            double primeHeldDbx = state[dbxBaseIdx + 2];
            if (primeHeldDbx < 0.0) primeHeldDbx = 0.0;
            if (primeHeldDbx > 1.0) primeHeldDbx = 1.0;
            int64_t& envGuardDbx = scratch.dbxGuard[static_cast<size_t>(stampIdx)][2];
            if (static_cast<int64_t>(elapsedSamples_) != envGuardDbx) {
                envGuardDbx = static_cast<int64_t>(elapsedSamples_);
                double absInDbx = std::abs(iInInstDbx);
                double envTargetDbx = absInDbx > 0.0
                    ? std::max(0.0, stamp.envelopeSlope * std::log(absInDbx * 1e6) + kneeHeldDbx)
                    : 0.0;
                double envPrevDbx = state[dbxBaseIdx + 1];
                double envDepthDbx = envPrevDbx / 0.15;
                if (envDepthDbx < 0.0) envDepthDbx = 0.0;
                if (envDepthDbx > 1.0) envDepthDbx = 1.0;
                double envTcDbx = envTargetDbx > envPrevDbx
                    ? stamp.attackSeconds
                    : std::min(stamp.releaseMaxSeconds, stamp.releaseSeconds * std::pow(stamp.releaseSlowdown, std::pow(envDepthDbx, stamp.releaseShape)));
                double envDenomDbx = envTcDbx * options_.sampleRate;
                double envKDbx = envDenomDbx > 0.0 ? 1.0 - std::exp(-1.0 / envDenomDbx) : 1.0;
                state[dbxBaseIdx + 1] = envPrevDbx + (envTargetDbx - envPrevDbx) * envKDbx;
            }
            double envHeldDbx = state[dbxBaseIdx + 1];
            int64_t& shutGuardDbx = scratch.dbxGuard[static_cast<size_t>(stampIdx)][3];
            if (static_cast<int64_t>(elapsedSamples_) != shutGuardDbx) {
                shutGuardDbx = static_cast<int64_t>(elapsedSamples_);
                double absPeakDbx = std::abs(iInInstDbx);
                double peakTargetDbx = absPeakDbx > 0.0
                    ? std::max(0.0, stamp.envelopeSlope * std::log(absPeakDbx * 1e6) + kneeHeldDbx)
                    : 0.0;
                double shutExcessDbx = peakTargetDbx - stamp.shutdownEdgeVolts;
                double shutTargetDbx = 0.0;
                if (shutExcessDbx > 0.0 && primeHeldDbx > 0.0) {
                    shutTargetDbx = stamp.shutdownGain * shutExcessDbx * shutExcessDbx * primeHeldDbx;
                }
                double shutPrevDbx = state[dbxBaseIdx + 3];
                double shutTcDbx = shutTargetDbx > shutPrevDbx
                    ? stamp.shutdownAttackSeconds
                    : (primeHeldDbx > 0.05 ? stamp.shutdownSlowSeconds : stamp.shutdownFastSeconds);
                double shutDenomDbx = shutTcDbx * options_.sampleRate;
                double shutKDbx = shutDenomDbx > 0.0 ? 1.0 - std::exp(-1.0 / shutDenomDbx) : 1.0;
                state[dbxBaseIdx + 3] = shutPrevDbx + (shutTargetDbx - shutPrevDbx) * shutKDbx;
            }
            double restHeldDbx = stamp.sustainGain * (vCtrlHeldDbx - stamp.sustainRef);
            double shutHeldDbx = state[dbxBaseIdx + 3];
            double termsHeldDbx = restHeldDbx + envHeldDbx;
            double rawDbDbx = -termsHeldDbx / 0.0059;
            double gainDbDbx = std::min(stamp.maxGainDb, std::max(stamp.minGainDb, rawDbDbx));
            double totalDbDbx = std::max(-100.0, gainDbDbx - shutHeldDbx / 0.0059);
            double gainDbx = std::pow(10.0, totalDbDbx / 20.0);
            double vPlusDbx = solution[stamp.plus];
            double vMinusDbx = solution[stamp.minus];
            double vInDbx = vPlusDbx - vMinusDbx;
            double iInDbx = vInDbx * stamp.inputSiemens;
            double iOutDbx = iInDbx * gainDbx;
            double gInDbx = gainDbx * stamp.inputSiemens;
            double leavingDbx = -iOutDbx;
            double equivalentDbx = leavingDbx - (-gInDbx * vPlusDbx + gInDbx * vMinusDbx);
            if (stamp.output != 0) {
                if (stamp.plus != 0) {
                    matrix[stamp.output * size + stamp.plus] += -gInDbx;
                }
                if (stamp.minus != 0) {
                    matrix[stamp.output * size + stamp.minus] += gInDbx;
                }
                rhs[stamp.output] -= equivalentDbx;
            }
            break;
        }

        case StampKind::LinearVca: {
            // Bit-identical mirror of reference-runtime.ts `case "linear-vca"`:
            // leaving-positive KCL (matrix carries d(leaving)/dV, rhs carries
            // -(I0 - dI*V0) like the diode), voltage-sense control drawing no
            // current. The physical current ENTERS the output node, so every
            // term below is negated once from the entering-positive form.
            double vPlus = solution[stamp.plus];
            double vMinus = solution[stamp.minus];
            double vControl = solution[stamp.controlNode];
            double vref = stamp.vrefVolts > 0.0 ? stamp.vrefVolts : 1.0;
            double vIn = vPlus - vMinus;
            double iIn = vIn * stamp.inputSiemens;
            double vc = vControl - vMinus;
            bool overFloor = vc / vref > stamp.minGain;
            double gain = overFloor ? vc / vref : stamp.minGain;
            double dGain = overFloor ? 1.0 / vref : 0.0;
            // Halved once: the datasheet's 0 dB condition (note 1, p.5-86)
            // forces the cell current ratio to 1/2 at Vc = Vref. See the
            // matching comment in reference-runtime.ts.
            double iOut = (iIn * gain) / 2.0;
            double gIn = (gain * stamp.inputSiemens) / 2.0;
            double gCtrl = (iIn * dGain) / 2.0;
            double leaving = -iOut;
            double equivalent = leaving - (-gIn * vPlus + (gIn + gCtrl) * vMinus - gCtrl * vControl);
            if (stamp.output != 0) {
                if (stamp.plus != 0) {
                    matrix[stamp.output * size + stamp.plus] += -gIn;
                }
                if (stamp.minus != 0) {
                    matrix[stamp.output * size + stamp.minus] += gIn + gCtrl;
                }
                if (stamp.controlNode != 0) {
                    matrix[stamp.output * size + stamp.controlNode] += -gCtrl;
                }
                rhs[stamp.output] -= equivalent;
            }
            break;
        }

        case StampKind::Compandor: {
            int32_t stateIdx = stamp.stateIndex;
            double vref = solution[stamp.vref];

            // Once-per-sample guard by stamp slot (was a string-keyed map lookup per call).
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            if (static_cast<int64_t>(elapsedSamples_) != guard) {
                guard = static_cast<int64_t>(elapsedSamples_);
                state[stateIdx] = std::abs(solution[stamp.rectIn] - vref) / stamp.r1;
                double iG = std::max(0.0, (2.0 * solution[stamp.rectCap]) / stamp.r5);
                state[stateIdx + 1] = iG / stamp.iBias / stamp.r2;
            }

            if (stamp.rectCap != 0) {
                rhs[stamp.rectCap] += state[stateIdx];
            }

            double gCell = state[stateIdx + 1];
            if (stamp.sumNode != 0) {
                if (stamp.cellIn != 0) {
                    matrix[stamp.sumNode * size + stamp.cellIn] -= gCell;
                }
                if (stamp.vref != 0) {
                    matrix[stamp.sumNode * size + stamp.vref] += gCell;
                }
            }
            break;
        }


        case StampKind::ClockDriver: {
            double vOx1 = (stamp.ox1 >= 0 && stamp.ox1 < size) ? solution[stamp.ox1] : 2.5;

            int32_t stateIdx = stamp.stateIndex;
            double theta = state[stateIdx];

            double fScale = vOx1 > 0.0 ? vOx1 / 2.5 : 1.0;
            double f = std::max(1000.0, std::min(500000.0, stamp.defaultFrequency * fScale));

            // Once-per-sample guard by stamp slot (was a string-keyed map lookup per call).
            int64_t& guard = scratch.shiftGuard[static_cast<size_t>(stampIdx)];
            if (static_cast<int64_t>(elapsedSamples_) != guard) {
                guard = static_cast<int64_t>(elapsedSamples_);
                theta = std::fmod(theta + dt * f, 1.0);
                state[stateIdx] = theta;
            }

            // The phases swing between the part's two supply pins, not between VDD and circuit
            // ground -- see `reference-runtime.ts`'s clock-driver case for why, and note this is
            // bit-identical to the previous version whenever the GND pin is at circuit ground.
            const auto couple = [&](int32_t source, int32_t row, double weight) {
                if (source > 0) {
                    matrix[row * size + source] -= weight;
                }
            };

            int32_t row1 = block.nodeCount + stamp.sourceIndex;
            matrix[row1 * size + stamp.cp1] += 1.0;
            matrix[stamp.cp1 * size + row1] += 1.0;
            couple(theta < 0.5 ? stamp.vdd : stamp.gnd, row1, 1.0);
            matrix[row1 * size + row1] -= 1.0;
            rhs[row1] = 0.0;

            int32_t row2 = block.nodeCount + stamp.sourceIndex + 1;
            matrix[row2 * size + stamp.cp2] += 1.0;
            matrix[stamp.cp2 * size + row2] += 1.0;
            couple(theta >= 0.5 ? stamp.vdd : stamp.gnd, row2, 1.0);
            matrix[row2 * size + row2] -= 1.0;
            rhs[row2] = 0.0;

            int32_t row3 = block.nodeCount + stamp.sourceIndex + 2;
            matrix[row3 * size + stamp.vgg] += 1.0;
            matrix[stamp.vgg * size + row3] += 1.0;
            couple(stamp.vdd, row3, 14.0 / 15.0);
            couple(stamp.gnd, row3, 1.0 / 15.0);
            matrix[row3 * size + row3] -= 1.0;
            rhs[row3] = 0.0;
            break;
        }

        case StampKind::Comparator: {
            double vPlus = solution[stamp.plus];
            double vMinus = solution[stamp.minus];
            double vOutput = solution[stamp.output];
            double vVee = solution[stamp.vee];

            double vDiff = vPlus - vMinus;
            double k = stamp.sensitivity;

            double expArg = k * vDiff;
            double sigmoidVal = (expArg > 80.0) ? 0.0 : ((expArg < -80.0) ? 1.0 : 1.0 / (1.0 + std::exp(expArg)));

            double gOn = 1.0 / stamp.pullDownOhms;
            double gOff = 1.0 / stamp.floatOhms;
            double gCell = gOn * sigmoidVal + gOff;

            // The value term: an ordinary conductance between output and vee at this
            // iterate's gCell, linear in (v(output) - v(vee)) and needing no companion.
            stampConductance(matrix, size, stamp.output, stamp.vee, gCell);

            // The control term. d/dvDiff [1/(1 + exp(k*vDiff))] = -k*sigma*(1 - sigma), so
            // the slope is negative: raising v(+) shrinks the pull-down conductance and lets
            // the output rise. Kept identical to reference-runtime.ts, which is what
            // scripts/test-v2-wasm-parity.ts compares. See
            // docs/troubleshootings/the-comparator-stamp-responds-backwards.md.
            double dSigmoid = -k * sigmoidVal * (1.0 - sigmoidVal);
            double gControl = gOn * dSigmoid * (vOutput - vVee);

            if (stamp.output != 0) {
                if (stamp.plus != 0) {
                    matrix[stamp.output * size + stamp.plus] += gControl;
                }
                if (stamp.minus != 0) {
                    matrix[stamp.output * size + stamp.minus] -= gControl;
                }
            }
            if (stamp.vee != 0) {
                if (stamp.plus != 0) {
                    matrix[stamp.vee * size + stamp.plus] -= gControl;
                }
                if (stamp.minus != 0) {
                    matrix[stamp.vee * size + stamp.minus] += gControl;
                }
            }

            // Companion current, in the convention the OTA's bias diode uses:
            // rhs[node] -= (constant current leaving node).
            double controlResidual = -gControl * vDiff;
            if (stamp.output != 0) {
                rhs[stamp.output] -= controlResidual;
            }
            if (stamp.vee != 0) {
                rhs[stamp.vee] += controlResidual;
            }
            break;
        }

        case StampKind::SpringReverb: {
            double conductance = 1.0 / std::max(stamp.inputOhms, MIN_STAMP_OHMS);
            stampConductance(matrix, size, stamp.inputPlus, stamp.inputMinus, conductance);

            int32_t row = block.nodeCount + stamp.sourceIndex;
            matrix[row * size + stamp.outputPlus] += 1.0;
            matrix[stamp.outputPlus * size + row] += 1.0;
            matrix[row * size + stamp.outputMinus] -= 1.0;
            matrix[stamp.outputMinus * size + row] -= 1.0;
            matrix[row * size + row] -= stamp.outputOhms;

            // Tank output by stamp slot (was a string-keyed map lookup per call).
            rhs[row] = scratch.springOut[static_cast<size_t>(stampIdx)] * sourceScale;
            break;
        }

        default:
            throw std::runtime_error("unimplemented stamp kind: " + stamp.kindStr);
    }
}

void Engine::advanceSpringReverb(size_t blockIdx, const Stamp& stamp, int32_t stampIdx, const double* solution, double sampleRate) {
    // Slot-owned tank state: indexed by the stamp at prepare, built lazily on first
    // advance exactly as the map version was. The two maps are gone.
    auto& scratch = blockScratch_.at(blockIdx);
    SpringTankState& state = scratch.springState[static_cast<size_t>(stampIdx)];
    double& outVoltsSlot = scratch.springOut[static_cast<size_t>(stampIdx)];
    char& live = scratch.springLive[static_cast<size_t>(stampIdx)];
    if (!live) {
        for (double ratio : { 1.0, 34.0 / 29.0, 41.0 / 29.0 }) {
            int32_t samples = std::max(1, static_cast<int32_t>(std::round(stamp.delaySeconds * ratio * sampleRate)));
            double transit = static_cast<double>(samples) / sampleRate;
            double feedback = (stamp.decaySeconds > 0.0) ? std::pow(10.0, (-3.0 * transit) / stamp.decaySeconds) : 0.0;
            SpringLine line;
            line.buffer.resize(samples, 0.0);
            line.writeIndex = 0;
            line.feedback = feedback;
            line.allpassX.resize(stamp.dispersionStages, 0.0);
            line.allpassY.resize(stamp.dispersionStages, 0.0);
            state.lines.push_back(std::move(line));
        }
        state.transduction = std::sqrt(std::max(stamp.outputOhms, MIN_STAMP_OHMS) / std::max(stamp.inputOhms, MIN_STAMP_OHMS));
        state.driveX1 = 0.0;
        state.driveY1 = 0.0;
        live = 1;
    }

    double rawDrive = solution[stamp.inputPlus] - solution[stamp.inputMinus];
    double r = std::exp((-2.0 * M_PI * 5.0) / sampleRate);
    double drive = rawDrive - state.driveX1 + r * state.driveY1;
    state.driveX1 = rawDrive;
    state.driveY1 = drive;

    double sum = 0.0;
    for (auto& line : state.lines) {
        double read = line.buffer.empty() ? 0.0 : line.buffer[line.writeIndex];
        double dispersed = read;
        for (size_t stage = 0; stage < line.allpassX.size(); ++stage) {
            double x = dispersed;
            double y = SPRING_DISPERSION_COEFFICIENT * x + line.allpassX[stage] - SPRING_DISPERSION_COEFFICIENT * line.allpassY[stage];
            line.allpassX[stage] = x;
            line.allpassY[stage] = y;
            dispersed = y;
        }
        sum += dispersed;
        if (!line.buffer.empty()) {
            line.buffer[line.writeIndex] = drive + line.feedback * dispersed;
            line.writeIndex = (line.writeIndex + 1) % line.buffer.size();
        }
    }
    double outVolts = state.lines.empty() ? 0.0 : (state.transduction * sum) / state.lines.size();
    outVoltsSlot = outVolts;
}

/**
 * Mirrors reference-runtime.ts `bjtJunctionOnExponentialCap`: whether any bipolar junction in
 * `solution` sits on its exponential truncation (`JUNCTION_EXPONENT_LIMIT * Vt`), where the
 * stamped current is flat while the stamped slope is not. Such an iterate is a fixed point of
 * the flattened linearisation rather than of the circuit, so `processMnaBlock` neither reports
 * it converged nor lets it become the next sample's starting state.
 */
bool Engine::bjtOnExponentialCap(const Block& block, const double* solution) const {
    const size_t bIdx = static_cast<size_t>(&block - program_.blocks.data());
    if (bIdx < blockScratch_.size()) {
        for (const auto& q : blockScratch_[bIdx].fastBjtCapChecks) {
            double base = solution[q.base];
            if (q.sign * (base - solution[q.emitter]) >= q.cap) return true;
            if (q.sign * (base - solution[q.collector]) >= q.cap) return true;
        }
        return false;
    }
    for (const auto& stamp : block.stamps) {
        if (stamp.kind != StampKind::Bjt) continue;
        double cap = JUNCTION_EXPONENT_LIMIT * stamp.thermalVoltage;
        double sign = stamp.polarity == "pnp" ? -1.0 : 1.0;
        double base = solution[stamp.base];
        if (sign * (base - solution[stamp.emitter]) >= cap) return true;
        if (sign * (base - solution[stamp.collector]) >= cap) return true;
    }
    return false;
}

void Engine::assembleSampleMatrix(size_t blockIdx, double dt, double inputSample) {
    auto& scratch = blockScratch_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    if (scratch.eliminate) return;

    bool controlsRebuilt = false;
    if (scratch.cachedControlGen != controlGeneration_) {
        scratch.controlMatrix = scratch.baseMatrix;
        scratch.controlRhs = scratch.baseRhs;
        std::vector<double> emptyState(block.stateCount * 2 + 16, 0.0);
        std::vector<double> emptySolution(scratch.size, 0.0);
        for (int32_t cIdx : scratch.controlStampIndices) {
            applyStamp(
                block.stamps[cIdx],
                scratch.controlMatrix.data(),
                scratch.controlRhs.data(),
                scratch.size,
                block,
                dt,
                emptyState,
                emptySolution.data(),
                0.0,
                false,
                1.0,
                static_cast<int32_t>(blockIdx),
                cIdx
            );
        }
        for (int32_t col = 0; col < scratch.size; ++col) {
            scratch.controlMatrix[0 * scratch.size + col] = 0.0;
        }
        scratch.controlMatrix[0] = 1.0;
        scratch.controlRhs[0] = 0.0;
        scratch.cachedControlGen = controlGeneration_;
        scratch.cachedSampleDt = -1.0;
        controlsRebuilt = true;
        scratch.matrixNeedsFullCopy = true;
    }

    if (scratch.fastSampleEligible && !controlsRebuilt && dt == scratch.cachedSampleDt) {
        double* __restrict sRhs = scratch.sampleRhs.data();
        const double* __restrict cRhs = scratch.controlRhs.data();
        for (int32_t row : scratch.touchedSampleRhsRows) {
            sRhs[row] = cRhs[row];
        }
        for (const auto& c : scratch.fastSampleCaps) {
            double src = c.g * state[c.stateIndex] + state[c.stateIndex + 1];
            sRhs[c.a] += src;
            sRhs[c.b] -= src;
        }
        for (const auto& ind : scratch.fastSampleInds) {
            double src = state[ind.stateIndex + 1] + ind.g * state[ind.stateIndex];
            sRhs[ind.a] -= src;
            sRhs[ind.b] += src;
        }
        for (int32_t row : scratch.fastSampleInputRows) {
            sRhs[row] = inputSample;
        }
        sRhs[0] = 0.0;
        return;
    }

    if (controlsRebuilt || scratch.touchedSampleMatrixOffsets.empty()) {
        scratch.sampleMatrix = scratch.controlMatrix;
        scratch.sampleRhs = scratch.controlRhs;
    } else {
        for (int32_t off : scratch.touchedSampleMatrixOffsets) {
            scratch.sampleMatrix[off] = scratch.controlMatrix[off];
        }
        for (int32_t row : scratch.touchedSampleRhsRows) {
            scratch.sampleRhs[row] = scratch.controlRhs[row];
        }
    }
    for (int32_t sIdx : scratch.sampleLinearStampIndices) {
        applyStamp(
            block.stamps[sIdx],
            scratch.sampleMatrix.data(),
            scratch.sampleRhs.data(),
            scratch.size,
            block,
            dt,
            state,
            previous.data(),
            inputSample,
            false,
            1.0,
            static_cast<int32_t>(blockIdx),
            sIdx
        );
    }
    for (int32_t col = 0; col < scratch.size; ++col) {
        scratch.sampleMatrix[0 * scratch.size + col] = 0.0;
    }
    scratch.sampleMatrix[0] = 1.0;
    scratch.sampleRhs[0] = 0.0;

    if (scratch.fastSampleEligible) {
        for (auto& c : scratch.fastSampleCaps) c.g = (2.0 * c.farads) / dt;
        for (auto& ind : scratch.fastSampleInds) ind.g = dt / (2.0 * ind.henries);
        scratch.cachedSampleDt = dt;
        scratch.matrixNeedsFullCopy = true;
    }
    if (scratch.directSlotEligible && block.sparseSchedule.has_value() && !scratch.sparseAbandoned) {
        const SparseSchedule& sched = scratch.repivotedSchedule.has_value()
            ? *scratch.repivotedSchedule
            : *block.sparseSchedule;
        scratch.sampleSparseValues.resize(static_cast<size_t>(sched.slots));
        const int32_t* __restrict offsets = sched.gatherOffsets.data();
        for (int32_t s = 0; s < sched.slots; ++s) {
            scratch.sampleSparseValues[static_cast<size_t>(s)] = scratch.sampleMatrix[static_cast<size_t>(offsets[s])];
        }
        scratch.sampleSparseValuesValid = true;
    } else {
        scratch.sampleSparseValuesValid = false;
    }
}

void Engine::advanceBlockReactiveState(size_t blockIdx, double dt, const double* stateSource) {
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    if (scratch.fastReactiveOnly && dt == scratch.cachedSampleDt && dt == 1.0 / options_.sampleRate) {
        for (const auto& c : scratch.fastSampleCaps) {
            double across = stateSource[c.a] - stateSource[c.b];
            double prevAcross = state[c.stateIndex];
            double prevCurrent = state[c.stateIndex + 1];
            state[c.stateIndex] = across;
            state[c.stateIndex + 1] = c.g * (across - prevAcross) - prevCurrent;
        }
        for (const auto& ind : scratch.fastSampleInds) {
            double across = stateSource[ind.a] - stateSource[ind.b];
            double prevAcross = state[ind.stateIndex];
            double prevCurrent = state[ind.stateIndex + 1];
            state[ind.stateIndex] = across;
            state[ind.stateIndex + 1] = prevCurrent + ind.g * (across + prevAcross);
        }
        for (const auto& oa : scratch.fastOpAmpAdv) {
            double pinDiff = stateSource[oa.plus] - stateSource[oa.minus];
            double diff = oa.offset == 0.0 ? pinDiff : pinDiff + oa.offset;
            double prevRaw = scratch.opampRawState[static_cast<size_t>(oa.sIdx)];
            double nextRaw = boundOpAmpRaw(
                oa.alpha * oa.openLoopGain * diff + (1.0 - oa.alpha) * prevRaw,
                oa.halfSwing);
            scratch.opampRawState[static_cast<size_t>(oa.sIdx)] = nextRaw;
        }
        return;
    }
    for (int32_t sIdx : scratch.statefulStampIndices) {
        const auto& stamp = block.stamps[sIdx];
        if (stamp.kind == StampKind::Capacitor) {
            double across = stateSource[stamp.a] - stateSource[stamp.b];
            double g = (2.0 * stamp.farads) / dt;
            double prevAcross = state[stamp.stateIndex];
            double prevCurrent = state[stamp.stateIndex + 1];
            state[stamp.stateIndex] = across;
            state[stamp.stateIndex + 1] = g * (across - prevAcross) - prevCurrent;
        } else if (stamp.kind == StampKind::Inductor) {
            double across = stateSource[stamp.a] - stateSource[stamp.b];
            double g = dt / (2.0 * stamp.henries);
            double prevAcross = state[stamp.stateIndex];
            double prevCurrent = state[stamp.stateIndex + 1];
            state[stamp.stateIndex] = across;
            state[stamp.stateIndex + 1] = prevCurrent + g * (across + prevAcross);
        } else if (stamp.kind == StampKind::IdealOpAmp && stamp.railHigh.has_value() && stamp.railLow.has_value()) {
            double alpha = opAmpPoleAlpha(stamp.openLoopGain, opAmpGainBandwidthHz(stamp), dt, options_.sampleRate);
            double pinDifferential = stateSource[stamp.plus] - stateSource[stamp.minus];
            double stateOffset = opAmpOffsetVolts(stamp);
            double differential = stateOffset == 0.0 ? pinDifferential : pinDifferential + stateOffset;
            double prevRaw = (static_cast<size_t>(sIdx) < scratch.opampRawState.size()) ? scratch.opampRawState[sIdx] : 0.0;
            double nextRaw = boundOpAmpRaw(
                alpha * stamp.openLoopGain * differential + (1.0 - alpha) * prevRaw,
                opAmpHalfSwing(*stamp.railHigh, *stamp.railLow));
            if (static_cast<size_t>(sIdx) < scratch.opampRawState.size()) {
                scratch.opampRawState[sIdx] = nextRaw;
            }
        } else if (stamp.kind == StampKind::SpringReverb) {
            advanceSpringReverb(blockIdx, stamp, sIdx, stateSource, options_.sampleRate);
        }
    }
}

bool Engine::timeStepCutEligible(size_t blockIdx) const {
    const auto& block = program_.blocks[blockIdx];
    if (block.linear) return false;
    if (options_.maxNewtonIterations <= 0) return false;
    // A spring-reverb tank advances inside the state advance at the prepare-time sample rate,
    // not by `dt`, so sub-stepping a block that owns one would advance the tank once per
    // sub-step. Such a block keeps the direct solve (and today's held sample) only.
    for (const auto& stamp : block.stamps) {
        if (stamp.kind == StampKind::SpringReverb) return false;
    }
    return true;
}

void Engine::captureBlockSnapshot(size_t blockIdx, BlockSnapshot& out) {
    auto& scratch = blockScratch_[blockIdx];
    out.timeSeconds = timeSeconds_;
    out.state = blockStates_[blockIdx];
    out.solutionA = scratch.solutionA;
    out.previous = blockOperatingPoints_[blockIdx];
    out.diodeHistory = scratch.diodeHistory;
    out.bjtHistory = scratch.bjtHistory;
    out.triodeHistory = scratch.triodeHistory;
    out.opampHistory = scratch.opampHistory;
    out.opampRawState = scratch.opampRawState;
    out.fetHistory = scratch.fetHistory;
    out.shiftGuard = scratch.shiftGuard;
    out.dbxGuard = scratch.dbxGuard;
}

void Engine::restoreBlockSnapshot(size_t blockIdx, const BlockSnapshot& in) {
    auto& scratch = blockScratch_[blockIdx];
    timeSeconds_ = in.timeSeconds;
    blockStates_[blockIdx] = in.state;
    scratch.solutionA = in.solutionA;
    blockOperatingPoints_[blockIdx] = in.previous;
    scratch.diodeHistory = in.diodeHistory;
    scratch.bjtHistory = in.bjtHistory;
    scratch.triodeHistory = in.triodeHistory;
    scratch.opampHistory = in.opampHistory;
    scratch.opampRawState = in.opampRawState;
    scratch.fetHistory = in.fetHistory;
    scratch.shiftGuard = in.shiftGuard;
    scratch.dbxGuard = in.dbxGuard;
    scratch.matrixNeedsFullCopy = true;
    scratch.cachedSampleDt = -1.0;
    scratch.sampleSparseValuesValid = false;
}

bool Engine::trySpanOnce(size_t blockIdx, double frac0, double frac1, double inputSample, double dtFull, int32_t depth) {
    auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    const double dtSub = (frac1 - frac0) * dtFull;
    // The source value at the span's end: the sample's input is a straight line from the
    // previous host sample's value to this one, so a sub-step sees the input at its own time
    // instead of the whole step at the sample boundary. At `frac1 == 1` this is exactly
    // `inputSample`, which is what a converged direct solve uses.
    const double in = lastHostInput_ + (inputSample - lastHostInput_) * frac1;
    const double savedTime = timeSeconds_;
    timeSeconds_ = (static_cast<double>(elapsedSamples_) - 1.0 + frac1) / options_.sampleRate;

    // The companion stamps carry `dt`, so the per-sample matrix is rebuilt at the sub-step's
    // step; a forced control refresh keeps any control-cell value consistent with it.
    scratch.cachedControlGen = 0;
    scratch.cachedControlGeneration = 0;
    assembleSampleMatrix(blockIdx, dtSub, in);
    scratch.matrixNeedsFullCopy = true;

    SolveResult r;
    if (scratch.eliminate) {
        r = iterateEliminated(blockIdx, in, dtSub, state, previous, scratch.solutionA.data(), false);
    } else {
        r = iterate(blockIdx, in, dtSub, state, previous, scratch.solutionA.data(), false);
    }
    totalIterations_ += r.used;
    timeStepCutSubSteps_++;
    rescueIterations_ += r.used;

    // A junction on its exponential truncation is not a solution here either.
    bool ok = r.converged && !bjtOnExponentialCap(block, scratch.solutionA.data());
    if (ok) {
        for (int32_t i = 0; i < scratch.size; ++i) {
            if (!std::isfinite(scratch.solutionA[i])) { ok = false; break; }
        }
    }
    if (ok) {
        if (r.used > maxIterationsObserved_) maxIterationsObserved_ = r.used;
        advanceBlockReactiveState(blockIdx, dtSub, scratch.solutionA.data());
        previous = scratch.solutionA;
    }
    timeSeconds_ = savedTime;
    return ok;
}

bool Engine::solveSpan(size_t blockIdx, double frac0, double frac1, double inputSample, double dtFull, int32_t depth) {
    BlockSnapshot& snap = rescueSnapshots_[static_cast<size_t>(depth)];
    captureBlockSnapshot(blockIdx, snap);
    if (trySpanOnce(blockIdx, frac0, frac1, inputSample, dtFull, depth)) return true;
    restoreBlockSnapshot(blockIdx, snap);
    if (depth >= kTimeStepCutMaxDepth) return false;
    if (rescueIterations_ >= rescueBudget_) return false;
    const double mid = 0.5 * (frac0 + frac1);
    if (!solveSpan(blockIdx, frac0, mid, inputSample, dtFull, depth + 1)) return false;
    if (rescueIterations_ >= rescueBudget_) return false;
    return solveSpan(blockIdx, mid, frac1, inputSample, dtFull, depth + 1);
}

void Engine::seedLimiterHistoriesFrom(BlockScratch& scratch, const Block& block, const std::vector<double>& start) {
    const auto volts = [&start](NodeId node) {
        return (node >= 0 && static_cast<size_t>(node) < start.size()) ? start[static_cast<size_t>(node)] : 0.0;
    };
    std::fill(scratch.opampHistory.begin(), scratch.opampHistory.end(), OpAmpHistory{});
    for (size_t i = 0; i < block.stamps.size(); ++i) {
        const auto& stamp = block.stamps[i];
        switch (stamp.kind) {
            case StampKind::Diode:
                scratch.diodeHistory[i] = volts(stamp.anode) - volts(stamp.cathode);
                break;
            case StampKind::Bjt: {
                const double sign = (stamp.polarity == "npn") ? 1.0 : -1.0;
                scratch.bjtHistory[i] = {
                    sign * (volts(stamp.base) - volts(stamp.emitter)),
                    sign * (volts(stamp.base) - volts(stamp.collector)),
                };
                break;
            }
            case StampKind::Triode:
                scratch.triodeHistory[i] = TriodeHistory{
                    volts(stamp.grid) - volts(stamp.cathode),
                    volts(stamp.plate) - volts(stamp.cathode),
                    0.0,
                };
                break;
            case StampKind::Pentode:
                scratch.triodeHistory[i] = TriodeHistory{
                    volts(stamp.grid) - volts(stamp.cathode),
                    volts(stamp.plate) - volts(stamp.cathode),
                    volts(stamp.screen) - volts(stamp.cathode),
                };
                break;
            case StampKind::Fet: {
                const double sign = (stamp.channel == "n") ? 1.0 : -1.0;
                const NodeId bodyAnode = (stamp.channel == "n") ? stamp.source : stamp.drain;
                const NodeId bodyCathode = (stamp.channel == "n") ? stamp.drain : stamp.source;
                scratch.fetHistory[i] = FetHistory{
                    sign * (volts(stamp.gate) - volts(stamp.source)),
                    sign * (volts(stamp.drain) - volts(stamp.source)),
                    volts(bodyAnode) - volts(bodyCathode),
                };
                break;
            }
            default:
                break;
        }
    }
}

bool Engine::rescueByRailComplement(size_t blockIdx, double inputSample, double dt) {
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    std::vector<char> pinned(static_cast<size_t>(scratch.size), 0);
    pinned[0] = 1;
    for (const auto& stamp : block.stamps) {
        if (stamp.kind == StampKind::DcSource || stamp.kind == StampKind::AcSource) {
            if (stamp.positive >= 0 && stamp.positive < scratch.size) pinned[static_cast<size_t>(stamp.positive)] = 1;
            if (stamp.negative >= 0 && stamp.negative < scratch.size) pinned[static_cast<size_t>(stamp.negative)] = 1;
        } else if (stamp.kind == StampKind::InputSource) {
            if (stamp.node >= 0 && stamp.node < scratch.size) pinned[static_cast<size_t>(stamp.node)] = 1;
        }
    }
    std::copy(previous.begin(), previous.end(), scratch.foldRetryStart.begin());
    bool haveFold = false;
    for (const auto& held : block.stamps) {
        if (held.kind != StampKind::Fet) continue;
        const NodeId drain = held.drain;
        if (drain <= 0 || drain >= scratch.size || pinned[static_cast<size_t>(drain)]) continue;
        const Stamp* other = nullptr;
        for (const auto& cand : block.stamps) {
            if (cand.kind == StampKind::Fet && cand.drain == drain && cand.gate == held.gate && cand.channel != held.channel) {
                other = &cand;
                break;
            }
        }
        if (other == nullptr) continue;
        const double sign = (held.channel == "n") ? 1.0 : -1.0;
        const double heldVgs = sign * (previous[static_cast<size_t>(held.gate)] - previous[static_cast<size_t>(held.source)]);
        const double heldVds = sign * (previous[static_cast<size_t>(drain)] - previous[static_cast<size_t>(held.source)]);
        const double heldDrive = heldVgs - held.thresholdVolts;
        const bool heldTriode = heldDrive > 0.0 && std::fabs(heldVds) < heldDrive * kFoldRetryTriodeFraction;
        const double otherSign = (other->channel == "n") ? 1.0 : -1.0;
        const double otherVgs = otherSign * (previous[static_cast<size_t>(other->gate)] - previous[static_cast<size_t>(other->source)]);
        const double otherVds = otherSign * (previous[static_cast<size_t>(drain)] - previous[static_cast<size_t>(other->source)]);
        const double otherDrive = otherVgs - other->thresholdVolts;
        const bool otherTriode = otherDrive > 0.0 && std::fabs(otherVds) < otherDrive * kFoldRetryTriodeFraction;
        if (heldTriode && otherTriode) continue;
        if (heldTriode || otherTriode) {
            const Stamp& opposite = heldTriode ? *other : held;
            scratch.foldRetryStart[static_cast<size_t>(drain)] = previous[static_cast<size_t>(opposite.source)];
            haveFold = true;
            continue;
        }
        if (heldDrive > 0.0 && otherDrive > 0.0) {
            const NodeId lowRail = (held.channel == "n") ? held.source : other->source;
            scratch.foldRetryStart[static_cast<size_t>(drain)] = previous[static_cast<size_t>(lowRail)];
            haveFold = true;
        }
    }
    if (!haveFold) return false;
    seedLimiterHistoriesFrom(scratch, block, scratch.foldRetryStart);
    SolveResult r = scratch.eliminate
        ? iterateEliminated(blockIdx, inputSample, dt, state, scratch.foldRetryStart, scratch.solutionA.data(), false)
        : iterate(blockIdx, inputSample, dt, state, scratch.foldRetryStart, scratch.solutionA.data(), false);
    totalIterations_ += r.used;
    rescueIterations_ += r.used;
    timeStepCutSubSteps_++;
    if (!r.converged) return false;
    for (int32_t i = 0; i < scratch.size; ++i) {
        if (!std::isfinite(scratch.solutionA[i])) return false;
    }
    if (r.used > maxIterationsObserved_) maxIterationsObserved_ = r.used;
    advanceBlockReactiveState(blockIdx, dt, scratch.solutionA.data());
    previous = scratch.solutionA;
    return true;
}

void Engine::assembleResidualSystem(size_t blockIdx, const double* solution, double inputSample, double dt, double gmin) {
    // The unaugmented system evaluated at `solution`: the same stamps, the same gmin and the
    // same ground row a direct solve assembles, written into scratch.matrix/scratch.rhs. Used by
    // the PTC rescue to read the Jacobian's own diagonal and to measure the residual; it never
    // solves anything and never advances state.
    auto& scratch = blockScratch_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    auto& state = blockStates_[blockIdx];
    const int32_t size = scratch.size;
    std::fill(scratch.matrix.begin(), scratch.matrix.end(), 0.0);
    std::fill(scratch.rhs.begin(), scratch.rhs.end(), 0.0);
    for (size_t sIdx = 0; sIdx < block.stamps.size(); ++sIdx) {
        applyStamp(block.stamps[sIdx], scratch.matrix.data(), scratch.rhs.data(), size, block, dt, state, solution, inputSample, false, 1.0, static_cast<int32_t>(blockIdx), static_cast<int32_t>(sIdx));
    }
    for (int32_t node = 1; node < block.nodeCount; ++node) {
        scratch.matrix[static_cast<size_t>(node) * static_cast<size_t>(size) + static_cast<size_t>(node)] += gmin;
    }
    for (int32_t col = 0; col < size; ++col) {
        scratch.matrix[col] = 0.0;
    }
    scratch.matrix[0] = 1.0;
    scratch.rhs[0] = 0.0;
}

double Engine::maxRelativeResidual(size_t blockIdx, const double* solution) {
    // Backward-error style: |A x - b|_i / (sum_j |A_ij x_j| + |b_i|), the largest over the rows.
    // Dimension-free, so one number compares a direct solve's accepted state with a rescued one.
    auto& scratch = blockScratch_[blockIdx];
    const int32_t size = scratch.size;
    double worst = 0.0;
    for (int32_t row = 1; row < size; ++row) {
        double acc = 0.0;
        double mag = 0.0;
        for (int32_t col = 0; col < size; ++col) {
            const double a = scratch.matrix[static_cast<size_t>(row) * static_cast<size_t>(size) + static_cast<size_t>(col)];
            acc += a * solution[col];
            mag += std::fabs(a * solution[col]);
        }
        const double b = scratch.rhs[static_cast<size_t>(row)];
        const double r = std::fabs(acc - b) / (mag + std::fabs(b) + 1e-300);
        if (r > worst) worst = r;
    }
    return worst;
}

bool Engine::rescueByPseudoTransient(size_t blockIdx, double inputSample, double dt, bool free) {
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    const int32_t size = scratch.size;
    // **These two buffers hold one block's unknowns, and the block is the caller's.** Sized here,
    // against `size`, because `prepare()` sizes them before `blockScratch_` exists (so they were
    // always empty) and because the block a rescue runs on is not necessarily block 0 or the
    // widest one: `solveDense` writes `size` doubles through `ptcNext_.data()`, and a buffer that
    // is shorter than the block corrupts the heap -- the jtm45 corpus throw, where the next
    // engine's `prepare()` then dies. Growing only, so a steady-state retry allocates nothing.
    if (ptcX_.size() < static_cast<size_t>(size)) {
        ptcX_.assign(static_cast<size_t>(size), 0.0);
    }
    if (ptcNext_.size() < static_cast<size_t>(size)) {
        ptcNext_.assign(static_cast<size_t>(size), 0.0);
    }
    std::vector<double>& anchor = rescueGuess_;            // x_k: the previous accepted solution
    std::vector<double>& x = ptcX_;
    anchor.assign(previous.begin(), previous.end());
    x.assign(previous.begin(), previous.end());
    seedLimiterHistoriesFrom(scratch, block, anchor);

    // The PTC damping and the device step limiters are both step reducers: together they
    // double-limit the step, and the limiters are evaluated at a point that is not the iterate.
    // The pseudo-transient term is the damping here, so the limiters are off for this rung.
    freeNewton_ = free;
    const auto releaseLimiters = [this]() { freeNewton_ = false; };
    double h = kPtcInitialH * kPtcSweepH;
    double fPrev = -1.0;
    double bestResidual = HUGE_VAL;
    for (int32_t outer = 0; outer < kPtcOuterSteps; ++outer) {
        // Pseudo-transient inner Newton: assemble F at x, add D (x - x_k)/h with D = |A_ii|,
        // solve for the next iterate. The augmentation is a conductance to the anchor's own
        // voltage, so it relaxes x toward x_k along the same rows a parasitic capacitance would.
        for (int32_t inner = 0; inner < kPtcInnerSteps; ++inner) {
            assembleResidualSystem(blockIdx, x.data(), inputSample, dt, GMIN_SIEMENS);
            const double residual = maxRelativeResidual(blockIdx, x.data());
            if (residual < bestResidual) bestResidual = residual;
            const double lambda = 1.0 / h;
            if (lambda > kPtcNegligible) {
                for (int32_t node = 1; node < block.nodeCount; ++node) {
                    const size_t diag = static_cast<size_t>(node) * static_cast<size_t>(size) + static_cast<size_t>(node);
                    const double scale = std::max(std::fabs(scratch.matrix[diag]), GMIN_SIEMENS);
                    const double g = scale * lambda;
                    scratch.matrix[diag] += g;
                    scratch.rhs[static_cast<size_t>(node)] += g * anchor[static_cast<size_t>(node)];
                }
            }
            solveDense(scratch.matrix.data(), scratch.rhs.data(), size, scratch.denseRowOrder.data(), ptcNext_.data());
            bool finite = true;
            for (int32_t i = 0; i < size; ++i) {
                if (!std::isfinite(ptcNext_[static_cast<size_t>(i)])) { finite = false; break; }
            }
            if (!finite) { releaseLimiters(); return false; }
            std::copy(ptcNext_.begin(), ptcNext_.begin() + size, x.begin());
        }
        assembleResidualSystem(blockIdx, x.data(), inputSample, dt, GMIN_SIEMENS);
        const double fNow = maxRelativeResidual(blockIdx, x.data());
        if (fNow < bestResidual) bestResidual = fNow;
        // SER: grow the pseudo-time by the ratio of successive residual norms. A growing residual
        // retreats toward the anchor (h shrinks) instead of overshooting.
        if (fPrev > 0.0 && fNow > 0.0) {
            h *= fPrev / fNow;
        } else {
            h *= 4.0;
        }
        h = std::min(h, kPtcMaxH);
        fPrev = fNow;
        if (h >= kPtcMaxH) break;
    }

    // **The acceptance test is the ordinary one.** From the PTC iterate, run the same solve a
    // direct attempt runs -- the same convergence test, the same gmin, the step limiters back
    // on -- and accept only if it converges and is finite. A PTC iterate that is merely close
    // is never an answer; a failed check costs only this final attempt.
    releaseLimiters();
    SolveResult r = scratch.eliminate
        ? iterateEliminated(blockIdx, inputSample, dt, state, x, scratch.solutionA.data(), false)
        : iterate(blockIdx, inputSample, dt, state, x, scratch.solutionA.data(), false);
    totalIterations_ += r.used;
    rescueIterations_ += r.used;
    freeNewtonIterations_ += r.used;
    if (!r.converged || bjtOnExponentialCap(block, scratch.solutionA.data())) return false;
    for (int32_t i = 0; i < size; ++i) {
        if (!std::isfinite(scratch.solutionA[static_cast<size_t>(i)])) return false;
    }
    if (r.used > maxIterationsObserved_) maxIterationsObserved_ = r.used;
    advanceBlockReactiveState(blockIdx, dt, scratch.solutionA.data());
    previous = scratch.solutionA;
    return true;
}



bool Engine::rescueByFreeNewton(size_t blockIdx, double inputSample, double dt) {
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    // The limiter histories are the previous voltage each limiter damps against, and this
    // attempt starts from `previous`, so they are seeded from it rather than left at the
    // abandoned attempt's last (diverged) iterate.
    seedLimiterHistoriesFrom(scratch, block, previous);
    freeNewton_ = true;
    SolveResult r = scratch.eliminate
        ? iterateEliminated(blockIdx, inputSample, dt, state, previous, scratch.solutionA.data(), false)
        : iterate(blockIdx, inputSample, dt, state, previous, scratch.solutionA.data(), false);
    freeNewton_ = false;
    totalIterations_ += r.used;
    rescueIterations_ += r.used;
    freeNewtonIterations_ += r.used;
    if (!r.converged || bjtOnExponentialCap(block, scratch.solutionA.data())) return false;
    for (int32_t i = 0; i < scratch.size; ++i) {
        if (!std::isfinite(scratch.solutionA[i])) return false;
    }
    if (r.used > maxIterationsObserved_) maxIterationsObserved_ = r.used;
    advanceBlockReactiveState(blockIdx, dt, scratch.solutionA.data());
    previous = scratch.solutionA;
    return true;
}

bool Engine::rescueByGminRamp(size_t blockIdx, double inputSample, double dt) {
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    rescueGuess_.assign(previous.begin(), previous.end());
    for (double gmin = GMIN_STEPPING_START_SIEMENS; gmin > GMIN_SIEMENS; gmin /= GMIN_STEPPING_RATIO) {
        SolveResult r = iterate(blockIdx, inputSample, dt, state, rescueGuess_, scratch.solutionA.data(), false, gmin, 1.0);
        totalIterations_ += r.used;
        rescueIterations_ += r.used;
        timeStepCutSubSteps_++;
        if (!r.converged) return false;
        for (int32_t i = 0; i < scratch.size; ++i) {
            if (!std::isfinite(scratch.solutionA[i])) return false;
        }
        rescueGuess_.assign(scratch.solutionA.begin(), scratch.solutionA.begin() + scratch.size);
    }
    SolveResult fin = iterate(blockIdx, inputSample, dt, state, rescueGuess_, scratch.solutionA.data(), false);
    totalIterations_ += fin.used;
    rescueIterations_ += fin.used;
    if (!fin.converged) return false;
    for (int32_t i = 0; i < scratch.size; ++i) {
        if (!std::isfinite(scratch.solutionA[i])) return false;
    }
    if (fin.used > maxIterationsObserved_) maxIterationsObserved_ = fin.used;
    advanceBlockReactiveState(blockIdx, dt, scratch.solutionA.data());
    previous = scratch.solutionA;
    return true;
}

bool Engine::rescueByTimeStepCut(size_t blockIdx, double inputSample, double dtFull) {
    // The caller owns the total budget (`kRescueBudgetFactor`); the cut ladder spends from it.
    if (!solveSpan(blockIdx, 0.0, 0.5, inputSample, dtFull, 1)) return false;
    if (rescueIterations_ >= rescueBudget_) return false;
    return solveSpan(blockIdx, 0.5, 1.0, inputSample, dtFull, 1);
}

double Engine::processMnaBlock(size_t blockIdx, double inputSample) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    double dt = mnaDtOverride_ > 0.0 ? mnaDtOverride_ : 1.0 / options_.sampleRate;

    for (int32_t sIdx : scratch.opampStampIndices) {
        scratch.opampHistory[static_cast<size_t>(sIdx)] = OpAmpHistory{};
    }

    const bool rescueCandidate = scratch.timeStepCutEligible;

    assembleSampleMatrix(blockIdx, dt, inputSample);

    SolveResult res;
    if (scratch.eliminate) {
        res = iterateEliminated(blockIdx, inputSample, dt, state, previous, scratch.solutionA.data(), false);
    } else {
        res = iterate(blockIdx, inputSample, dt, state, previous, scratch.solutionA.data(), false);
    }
#ifdef V2_PROFILE_TIMERS
    profile_totalSamples_++;
#endif

    lastIterationCount_ = res.used;
    lastConverged_ = res.converged;
    totalIterations_ += res.used;
    if (res.used > maxIterationsObserved_) {
        maxIterationsObserved_ = res.used;
    }

    double held = (block.outputNode.has_value() && *block.outputNode < scratch.size) ? previous[*block.outputNode] : 0.0;

    bool nonFinite = false;
    for (int32_t i = 0; i < scratch.size; ++i) {
        if (!std::isfinite(scratch.solutionA[i])) {
            nonFinite = true;
            break;
        }
    }

    // Mirrors reference-runtime.ts: a returned iterate with a junction on its exponential
    // truncation is a fixed point of a flattened law, not a solution of the circuit. It is
    // reported non-converged, so it counts as a failed sample and is retried like one.
    const bool clamped = !nonFinite && bjtOnExponentialCap(block, scratch.solutionA.data());
    lastConverged_ = res.converged && !clamped;

    lastRescueIterations_ = 0;
    if ((!res.converged || clamped) && rescueCandidate) {
        // **A failed sample is retried, cheapest rung first, and the rungs share one budget.**
        //
        // Rung 1 (`rescueByFreeNewton`) is the one the evidence supports: the same equations,
        // the same convergence test and the same gmin, from the previous accepted solution, with
        // the engine's four step reducers off -- the FET gate and drain limiters, the op-amp step
        // damping and the under-relaxation brake. Those keep an iterate near the branch it
        // started on, which is exactly wrong for a sample where a bistable stage has to change
        // branch: it needs one step larger than the limiter's ceiling, so the limited iterate
        // cycles around the unstable midpoint and ends non-finite.
        //
        // Rung 2 (`rescueByPseudoTransient`) relaxes the state along a pseudo-time toward the
        // previous solution (F(x) + |A_ii|/h (x - x_k) = 0, h grown by switched evolution
        // relaxation then removed) for the samples whose undamped step diverges.
        //
        // Rung 3 (`rescueByTimeStepCut`) re-solves the sample in halves, recursively, at a
        // smaller dt, for folds that live in the capacitive part of the circuit.
        //
        // Each rung is accepted only by the ordinary convergence test at the standard gmin, so
        // a rescue is a root of the same equations, not a weakened answer. The budget
        // (`kRescueBudgetFactor`) is one direct solve's cap in total: two of the three rungs
        // usually never run.
        captureBlockSnapshot(blockIdx, directSnapshots_[blockIdx]);
        rescueIterations_ = 0;
        rescueBudget_ = static_cast<int64_t>(options_.maxNewtonIterations) * kRescueBudgetFactor;
        freeNewton_ = false;
        bool rescued = rescueByFreeNewton(blockIdx, inputSample, dt);
        if (rescued) {
            freeNewtonRescues_++;
        }
        if (!rescued) {
            restoreBlockSnapshot(blockIdx, directSnapshots_[blockIdx]);
            seedLimiterHistoriesFrom(scratch, block, previous);
            rescued = rescueByTimeStepCut(blockIdx, inputSample, dt);
            if (rescued) timeStepCutSamples_++;
        }
        if (!rescued) {
            restoreBlockSnapshot(blockIdx, directSnapshots_[blockIdx]);
            rescued = rescueByPseudoTransient(blockIdx, inputSample, dt, true);
            if (rescued) ptcRescues_++;
        }
        lastRescueIterations_ = static_cast<int32_t>(rescueIterations_);
        if (rescued) {
            lastConverged_ = true;
            lastIterationCount_ = res.used + static_cast<int32_t>(rescueIterations_);
            return (block.outputNode.has_value() && *block.outputNode < scratch.size) ? scratch.solutionA[*block.outputNode] : 0.0;
        }
        restoreBlockSnapshot(blockIdx, directSnapshots_[blockIdx]);
        lastConverged_ = false;
    }

    if (nonFinite) {
        return held;
    }

    const double* stateSource = (clamped || (!res.converged && res.worstDelta >= 0.05)) ? previous.data() : scratch.solutionA.data();

    advanceBlockReactiveState(blockIdx, dt, stateSource);

    if (!clamped && (res.converged || res.worstDelta < 0.05)) {
        std::memcpy(previous.data(), scratch.solutionA.data(), static_cast<size_t>(scratch.size) * sizeof(double));
    }
    if (!res.converged || clamped) {
        return held;
    }
    return (block.outputNode.has_value() && *block.outputNode < scratch.size) ? scratch.solutionA[*block.outputNode] : 0.0;
}


int32_t Engine::composedDcPosition(const Block& block) {
    if (!block.router.has_value() || block.positions.size() <= 1 || block.router->positions < 2) return 0;
    const auto& router = *block.router;
    bool readable = true;
    double fraction = 0.0;
    if (router.port.has_value()) {
        if (router.port->referenceVolts > 0.0) {
            double volts = 0.0;
            auto sIt = blockIndexById_.find(router.port->block);
            if (sIt != blockIndexById_.end()) {
                size_t sIdx = sIt->second;
                int32_t node = router.port->node;
                if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[sIdx].size())) {
                    volts = blockOperatingPoints_[sIdx][node];
                }
            }
            fraction = std::abs(volts) / router.port->referenceVolts;
        } else {
            readable = false;
        }
    } else {
        fraction = getControl(router.controlId);
    }
    if (!readable || !std::isfinite(fraction)) return 0;
    const int32_t last = router.positions - 1;
    double scaled = std::round(fraction * static_cast<double>(last));
    if (scaled < 0.0) scaled = 0.0;
    if (scaled > static_cast<double>(last)) scaled = static_cast<double>(last);
    const size_t detent = static_cast<size_t>(scaled);
    int32_t posIdx = detent < router.routes.size() ? router.routes[detent] : -1;
    return posIdx;
}

bool Engine::composedDcTransfer(size_t blockIdx, double tap, double& gain, double& offset) {
    const auto& block = program_.blocks[blockIdx];
    gain = 0.0;
    offset = 0.0;
    int32_t posIdx = composedDcPosition(block);
    if (posIdx < 0 || posIdx >= static_cast<int32_t>(block.positions.size())) return false;
    const auto& position = block.positions[static_cast<size_t>(posIdx)];
    bool hasTap = false;
    for (const auto& op : position.ops) {
        if (op.op == PrimitiveOp::Op::DelayTap || op.op == PrimitiveOp::Op::DelayTapFractional ||
            op.op == PrimitiveOp::Op::DelayTapReverse || op.op == PrimitiveOp::Op::FilterDcblock ||
            op.op == PrimitiveOp::Op::Mix || op.op == PrimitiveOp::Op::DelayPush) {
            if (op.op == PrimitiveOp::Op::DelayTap || op.op == PrimitiveOp::Op::DelayTapFractional ||
                op.op == PrimitiveOp::Op::DelayTapReverse) hasTap = true;
        } else {
            return false;
        }
    }
    if (!hasTap) return false;
    auto evalOnce = [&](std::unordered_map<std::string, double>& lines, double tapValue) -> double {
        std::vector<double> temps(position.ops.size(), 0.0);
        for (size_t oi = 0; oi < position.ops.size(); ++oi) {
            const auto& op = position.ops[oi];
            if (op.op == PrimitiveOp::Op::DelayPush) {
                double value = tapValue;
                if (op.input.kind == PrimitiveOp::Source::Kind::Const) value = op.input.value;
                else if (op.input.kind == PrimitiveOp::Source::Kind::Temp) {
                    value = (op.input.temp >= 0 && static_cast<size_t>(op.input.temp) < temps.size()) ? temps[static_cast<size_t>(op.input.temp)] : 0.0;
                }
                lines[op.line] = value;
            } else if (op.op == PrimitiveOp::Op::FilterDcblock) {
                if (op.out >= 0 && static_cast<size_t>(op.out) < temps.size()) temps[static_cast<size_t>(op.out)] = 0.0;
            } else if (op.op == PrimitiveOp::Op::Mix) {
                double acc = 0.0;
                for (const auto& term : op.terms) {
                    double g = term.gain;
                    if (term.swept) {
                        TaperKind taper = TaperKind::Linear;
                        const std::vector<TaperTablePoint>* table = nullptr;
                        for (const auto& ctrl : program_.controls) {
                            if (ctrl.id == term.sweepControl) { taper = ctrl.taper; table = ctrl.taperTable.size() >= 2 ? &ctrl.taperTable : nullptr; break; }
                        }
                        g = term.sweepMin + controlTaperFraction(taper, table, getControl(term.sweepControl)) * (term.sweepMax - term.sweepMin);
                    }
                    double value = tapValue;
                    if (term.source.kind == PrimitiveOp::Source::Kind::Const) value = term.source.value;
                    else if (term.source.kind == PrimitiveOp::Source::Kind::Temp) {
                        value = (term.source.temp >= 0 && static_cast<size_t>(term.source.temp) < temps.size()) ? temps[static_cast<size_t>(term.source.temp)] : 0.0;
                    }
                    acc += value * g;
                }
                if (op.out >= 0 && static_cast<size_t>(op.out) < temps.size()) temps[static_cast<size_t>(op.out)] = acc;
            } else {
                double v = 0.0;
                auto lIt = lines.find(op.line);
                if (lIt != lines.end()) v = lIt->second;
                if (op.out >= 0 && static_cast<size_t>(op.out) < temps.size()) temps[static_cast<size_t>(op.out)] = v;
            }
        }
        if (position.out < 0 || static_cast<size_t>(position.out) >= temps.size()) return 0.0;
        return temps[static_cast<size_t>(position.out)];
    };
    auto settle = [&](double tapValue, double& settled) -> bool {
        std::unordered_map<std::string, double> lines;
        double previous = 0.0;
        bool havePrevious = false;
        for (int32_t pass = 0; pass < 1024; ++pass) {
            double published = evalOnce(lines, tapValue);
            if (havePrevious && std::abs(published - previous) <= 1e-12 * std::max(1.0, std::abs(published))) {
                settled = published;
                return true;
            }
            previous = published;
            havePrevious = true;
        }
        return false;
    };
    // Settle at the live tap first (proves the loop contracts); the affine
    // form then comes from two fresh settles, offset at tap 0, gain above it.
    double live = 0.0;
    if (!settle(tap, live)) return false;
    double atZero = 0.0;
    double atOne = 0.0;
    if (!settle(0.0, atZero)) return false;
    if (!settle(1.0, atOne)) return false;
    offset = atZero;
    gain = atOne - atZero;
    return true;
}

double Engine::clockedDelaySeconds(const PrimitiveOp& op) const {
    int32_t blockIdx = op.clockedPinBlockIndex;
    if (blockIdx < 0 || static_cast<size_t>(blockIdx) >= blockOperatingPoints_.size()) {
        return std::numeric_limits<double>::infinity();
    }
    const auto& solution = blockOperatingPoints_[static_cast<size_t>(blockIdx)];
    int32_t row = op.clockedPinRow;
    if (row < 0 || static_cast<size_t>(row) >= solution.size()) {
        return std::numeric_limits<double>::infinity();
    }
    // The source's branch unknown is current into its positive terminal from the
    // circuit; the pin supplies current out, so the law reads the negated value.
    double amps = -solution[static_cast<size_t>(row)];
    if (!(amps > 0.0) || !std::isfinite(amps)) {
        return std::numeric_limits<double>::infinity();
    }
    double seconds = op.clockedLineOffsetSeconds + op.clockedLineSecondsPerAmp / amps;
    return (std::isfinite(seconds) && seconds > 0.0)
        ? seconds
        : std::numeric_limits<double>::infinity();
}

void Engine::initialiseClockedLine(ComposedLine& line, double dsNow) {
    if (!line.clocked.has_value()) return;
    auto& st = *line.clocked;
    int32_t capacity = std::max(2, line.lengthCapacity);
    // The rounding sizes only the seeded silence that precedes the first real write. It is
    // not a rounding of the delay: every written sample is read one fractional period later,
    // so a static delay is law * fs samples after its write. Mirrors
    // `ReferenceRuntime.initialiseClockedLine`.
    double requested = std::isfinite(dsNow)
        ? std::round(dsNow * composedRate())
        : static_cast<double>(capacity);
    int32_t initial = std::min(capacity, static_cast<int32_t>(std::max(2.0, requested)));
    st.initialized = true;
    st.phase = 1.0;
    st.writeAbs = initial;
    st.readIndex = 0;
    st.pendingSeconds = dsNow;
    std::fill(st.phaseRing.begin(), st.phaseRing.end(), 0.0);
    for (int32_t index = 0; index < initial; ++index) {
        st.phaseRing[static_cast<size_t>(index % line.capacity)] =
            static_cast<double>(index) / static_cast<double>(initial);
    }
    line.writeIndex = initial % line.capacity;
    line.currentLengthSamples = initial;
    line.targetLengthSamples = initial;
}

void Engine::processComposedBlock(size_t blockIdx) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    if (block.positions.empty()) return;
    // Which program is running, read from the selector pin the knob drives. Resolved
    // once per sample rather than per op: a mode cannot change mid-sample, and
    // re-reading it inside the loop would let a half-executed graph mix two programs'
    // temporaries.
    // -1 means the source declares no program at this detent, which is a statement rather
    // than a gap. Handled below by passing the input through.
    int32_t posIdx = 0;
    if (block.router.has_value() && block.positions.size() > 1 &&
        block.router->positions >= 2) {
        const auto& router = *block.router;
        // Two ways to reach the control, and the source says which. A node is the stronger
        // claim: the wiper drives something the solver produces. A scanned control has no
        // node, because the chip that reads it sits behind a path the source cannot state,
        // so the position is taken directly -- the road clockControl already travels.
        bool readable = true;
        double fraction = 0.0;
        if (router.port.has_value()) {
            if (router.port->referenceVolts > 0.0) {
                double volts = 0.0;
                if (scratch.routerBlockIdx >= 0 &&
                    static_cast<size_t>(scratch.routerBlockIdx) < blockOperatingPoints_.size()) {
                    size_t sIdx = static_cast<size_t>(scratch.routerBlockIdx);
                    int32_t node = router.port->node;
                    if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[sIdx].size())) {
                        volts = blockOperatingPoints_[sIdx][node];
                    }
                }
                fraction = std::abs(volts) / router.port->referenceVolts;
            } else {
                readable = false;
            }
        } else {
            // Scanned control by resolved index (was a string map lookup per sample).
            fraction = (scratch.routerControlIdx >= 0 &&
                        static_cast<size_t>(scratch.routerControlIdx) < controlValues_.size())
                ? controlValues_[static_cast<size_t>(scratch.routerControlIdx)]
                : getControl(router.controlId);
        }
        if (readable && std::isfinite(fraction)) {
            // **Detents, not an even split across declared programs.** An N-detent control
            // puts detent k at k/(N-1) of full scale, so the reading rounds to the nearest
            // detent. Dividing by the number of declared programs would smear four modes
            // across an eleven-position knob and land them where the undeclared ones live.
            const int32_t last = router.positions - 1;
            double scaled = std::round(fraction * static_cast<double>(last));
            if (scaled < 0.0) scaled = 0.0;
            if (scaled > static_cast<double>(last)) scaled = static_cast<double>(last);
            const size_t detent = static_cast<size_t>(scaled);
            posIdx = detent < router.routes.size() ? router.routes[detent] : -1;
        }
    }

    double tap = 0.0;
    if (block.audioIn.has_value()) {
        if (scratch.audioInBlockIdx >= 0 &&
            static_cast<size_t>(scratch.audioInBlockIdx) < blockOperatingPoints_.size()) {
            size_t inIdx = static_cast<size_t>(scratch.audioInBlockIdx);
            int32_t node = block.audioIn->node;
            if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[inIdx].size())) {
                tap = blockOperatingPoints_[inIdx][node];
            }
        }
    }

    // A hold sampler's recording is erased when its program is selected afresh, as the TS console.
    {
        if (scratch.lastComposedPos != posIdx) {
            scratch.lastComposedPos = posIdx;
            if (posIdx >= 0 && static_cast<size_t>(posIdx) < scratch.composedLineMaps.size() &&
                scratch.composedLineMaps[static_cast<size_t>(posIdx)] != nullptr) {
                for (auto& [_, line] : *scratch.composedLineMaps[static_cast<size_t>(posIdx)]) {
                    line.holdState = 0; line.holdLength = 0; line.holdIndex = 0; line.holdGateWas = false;
                }
            }
        }
    }
    if (posIdx < 0 || posIdx >= static_cast<int32_t>(block.positions.size())) {
        // A detent the source declares no program for. The chip is doing something the packet
        // does not model, so the block makes no claim and passes its input through. Publishing
        // zero would be silence, which is indistinguishable from a severed net.
        macroOut_[blockIdx] = tap;
        return;
    }

    const auto& position = block.positions[static_cast<size_t>(posIdx)];
    if (static_cast<size_t>(posIdx) >= scratch.composedLineMaps.size() ||
        scratch.composedLineMaps[static_cast<size_t>(posIdx)] == nullptr) return;
    double sampleRate = composedRate() > 0.0 ? composedRate() : 48000.0;

    // Reused publish buffer, sized to the widest position at prepare (was a per-sample vector).
    // The bounds check still uses this position's op count, exactly as before.
    double* tempsData = scratch.composedTemps.data();
    int32_t tempsSize = static_cast<int32_t>(position.ops.size());
    std::fill(scratch.composedTemps.begin(), scratch.composedTemps.end(), 0.0);
    auto publish = [&](int32_t index, double value) {
        if (index < 0 || index >= tempsSize) {
            throw std::runtime_error("composed block \"" + block.id + "\" addresses temp " + std::to_string(index) + " outside its op list");
        }
        tempsData[index] = value;
    };
    auto readSource = [&](const PrimitiveOp::Source& source) -> double {
        if (source.kind == PrimitiveOp::Source::Kind::Input) return tap;
        if (source.kind == PrimitiveOp::Source::Kind::Const) return source.value;
        if (source.temp >= 0 && source.temp < tempsSize) return tempsData[source.temp];
        return 0.0;
    };
    // Pre-resolved per-position op references (end of prepare): line pointers, gate and
    // mix-sweep control indices, filter/pitch/tracker pointers. Missing lines read as
    // nullptr and abort the publish exactly as the map misses did.
    const std::vector<ComposedLine*>* opLines = (static_cast<size_t>(posIdx) < scratch.composedOpLines.size())
        ? &scratch.composedOpLines[static_cast<size_t>(posIdx)] : nullptr;
    const std::vector<int32_t>* opGateIdx = (static_cast<size_t>(posIdx) < scratch.composedOpGateIdx.size())
        ? &scratch.composedOpGateIdx[static_cast<size_t>(posIdx)] : nullptr;
    const std::vector<int32_t>* opDecayIdx = (static_cast<size_t>(posIdx) < scratch.composedOpDecayIdx.size())
        ? &scratch.composedOpDecayIdx[static_cast<size_t>(posIdx)] : nullptr;
    const std::vector<std::vector<int32_t>>* mixTermIdx = (static_cast<size_t>(posIdx) < scratch.composedMixTermIdx.size())
        ? &scratch.composedMixTermIdx[static_cast<size_t>(posIdx)] : nullptr;
    auto readControlByIdx = [&](int32_t idx, const std::string& fallbackId) -> double {
        if (idx >= 0 && static_cast<size_t>(idx) < controlValues_.size()) return controlValues_[static_cast<size_t>(idx)];
        return getControl(fallbackId);
    };
    auto taperOf = [&](int32_t idx) -> TaperKind {
        if (idx >= 0 && static_cast<size_t>(idx) < controlTapers_.size()) return controlTapers_[static_cast<size_t>(idx)];
        return TaperKind::Linear;
    };
    auto tableOf = [&](int32_t idx) -> const std::vector<TaperTablePoint>* {
        if (idx >= 0 && static_cast<size_t>(idx) < controlTaperTables_.size()) return controlTaperTables_[static_cast<size_t>(idx)];
        return nullptr;
    };
    // Read length with kernel shaping: DDL rounds whole samples above 1,
    // BBD reads fractionally above 0 with two headroom slots, and only its
    // parameter scale rounds. Mirrors the delay kernels branch for branch.
    // `op` rides along for the modes whose law constants travel per op
    // (`clock-law`); the other modes ignore it.
    auto tapLength = [&](PrimitiveOp::LengthMode mode, ComposedLine& line, double minLen, double headroom, bool roundLen, const PrimitiveOp* op = nullptr) -> double {
        double cap = static_cast<double>(line.lengthCapacity) - headroom;
        auto shape = [&](double x) -> double {
            double v = roundLen ? std::round(x) : x;
            return std::min(cap, std::max(minLen, v));
        };
        if (mode == PrimitiveOp::LengthMode::Clock) {
            if (std::abs(line.currentLengthSamples - line.targetLengthSamples) > 1e-6) {
                double alphaSmooth = 1.0 - std::exp(-1.0 / (0.010 * sampleRate));
                line.currentLengthSamples += (line.targetLengthSamples - line.currentLengthSamples) * alphaSmooth;
            } else {
                line.currentLengthSamples = line.targetLengthSamples;
            }
            return shape(line.currentLengthSamples);
        }
        if (mode == PrimitiveOp::LengthMode::Modulation && block.modulation.has_value()) {
            double modVolts = 0.0;
            if (scratch.modBlockIdx >= 0 &&
                static_cast<size_t>(scratch.modBlockIdx) < blockOperatingPoints_.size()) {
                size_t mIdx = static_cast<size_t>(scratch.modBlockIdx);
                int32_t node = block.modulation->node;
                if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[mIdx].size())) {
                    modVolts = blockOperatingPoints_[mIdx][node];
                }
            }
            if (scratch.composedDcPtr == nullptr) return cap;
            auto& dc = *scratch.composedDcPtr;
            if (!dc.modSeeded) {
                dc.modDcEstimate = modVolts;
                dc.modSeeded = true;
            } else {
                double alphaMod = 1.0 / (kModulationDcSeconds * sampleRate);
                dc.modDcEstimate += alphaMod * (modVolts - dc.modDcEstimate);
            }
            double base = line.targetLengthSamples;
            double denominator = std::abs(modVolts) < 1e-6 ? 1e-6 * (modVolts < 0.0 ? -1.0 : 1.0) : modVolts;
            double raw = dc.modDcEstimate / denominator;
            double scale = std::isfinite(raw) ? clamp(raw, kModulationScaleMin, kModulationScaleMax) : 1.0;
            return shape(base * scale);
        }
        if (mode == PrimitiveOp::LengthMode::ClockLaw && op != nullptr && block.clockLaw.has_value()) {
            // The open-OX2 relaxation law, absolute in the slow node's solved
            // voltage: delay = stages × R × C × ln((VDD − V0)/(VDD − Vth))
            // with V0 = max(V − Vf, floor). Mirrors the reference runtime's
            // `clock-law` branch guard for guard; the law constants travel in
            // the program, the 1e-9 floors are the contract between consoles.
            double volts = 0.0;
            if (scratch.clockLawBlockIdx >= 0 &&
                static_cast<size_t>(scratch.clockLawBlockIdx) < blockOperatingPoints_.size()) {
                size_t cIdx = static_cast<size_t>(scratch.clockLawBlockIdx);
                int32_t node = block.clockLaw->node;
                if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[cIdx].size())) {
                    volts = blockOperatingPoints_[cIdx][node];
                }
            }
            double v0 = std::max(volts - op->clockLawVfVolts, op->clockLawFloorVolts);
            double chargeSpan = op->clockLawVddVolts - v0;
            double thresholdSpan = op->clockLawVddVolts - op->clockLawVthVolts;
            if (!(op->clockLawROhms > 0.0) || !(op->clockLawCFarads > 0.0) ||
                !(op->clockLawStages > 0.0) || !(chargeSpan > 1e-9) || !(thresholdSpan > 1e-9)) {
                return cap;
            }
            double chargeSeconds = op->clockLawROhms * op->clockLawCFarads * std::log(chargeSpan / thresholdSpan);
            if (!std::isfinite(chargeSeconds) || !(chargeSeconds > 0.0)) {
                return cap;
            }
            return shape(op->clockLawStages * chargeSeconds * sampleRate);
        }
        if (mode == PrimitiveOp::LengthMode::Parameter) {
            // Same two sources as the TS console's `composedParameterScale`, never both: a
            // scanned control by position through its taper, or a solved node against its
            // reference. Neither leaves the tap at capacity, the cited maximum.
            bool driven = false;
            double scale = 0.0;
            if (line.hasSweep && line.sweepTapped) {
                // Tap interval by resolved control index (was a string map lookup per sample).
                double interval = -1.0;
                if (line.sweepControlIndex >= 0 &&
                    static_cast<size_t>(line.sweepControlIndex) < tapByControl_.size()) {
                    const auto& tapSt = tapByControl_[static_cast<size_t>(line.sweepControlIndex)];
                    if (tapSt.intervalSeconds > 0.0) interval = tapSt.intervalSeconds;
                }
                if (interval <= 0.0) {
                    // Untapped: the law's stated default interval, as the TS console.
                    for (const auto& ctrl : program_.controls) {
                        if (ctrl.id == line.sweepControl) { interval = ctrl.tapDefaultSeconds; break; }
                    }
                }
                if (interval > 0.0) {
                    double floor = std::min(cap, std::max(0.0, line.floorSamples));
                    double tapped = interval * line.sweepRatio * sampleRate;
                    return shape(std::min(cap, std::max(floor, tapped)));
                }
                return cap;
            }
            if (line.hasSweep) {
                // Taper, table and position by resolved control index (was a program scan
                // plus a string map lookup per sample). A missing index reads the 0.5
                // default, exactly as getControl did.
                scale = controlTaperFraction(taperOf(line.sweepControlIndex), tableOf(line.sweepControlIndex),
                                             readControlByIdx(line.sweepControlIndex, line.sweepControl));
                driven = true;
            } else if (block.parameter.has_value() && block.parameter->referenceVolts > 0.0) {
                double volts = 0.0;
                if (scratch.paramBlockIdx >= 0 &&
                    static_cast<size_t>(scratch.paramBlockIdx) < blockOperatingPoints_.size()) {
                    size_t pIdx = static_cast<size_t>(scratch.paramBlockIdx);
                    int32_t node = block.parameter->node;
                    if (node >= 0 && node < static_cast<int32_t>(blockOperatingPoints_[pIdx].size())) {
                        volts = blockOperatingPoints_[pIdx][node];
                    }
                }
                scale = std::abs(volts) / block.parameter->referenceVolts;
                driven = true;
            }
            if (driven) {
                double floor = std::min(cap, std::max(0.0, line.floorSamples));
                return shape(floor + (cap - floor) * scale);
            }
        }
        return cap;
    };

    int32_t opPosition = 0;
    ComposedFilter* filterPtr = (static_cast<size_t>(posIdx) < scratch.composedFilterPtrs.size())
        ? scratch.composedFilterPtrs[static_cast<size_t>(posIdx)] : nullptr;
    std::unordered_map<int32_t, ComposedPitch>* pitchPtr = (static_cast<size_t>(posIdx) < scratch.composedPitchPtrs.size())
        ? scratch.composedPitchPtrs[static_cast<size_t>(posIdx)] : nullptr;
    std::unordered_map<int32_t, ComposedTracker>* trackerPtr = (static_cast<size_t>(posIdx) < scratch.composedTrackerPtrs.size())
        ? scratch.composedTrackerPtrs[static_cast<size_t>(posIdx)] : nullptr;
    for (size_t oIdx = 0; oIdx < position.ops.size(); ++oIdx) {
        const auto& op = position.ops[oIdx];
        ComposedLine* opLine = (opLines != nullptr && oIdx < opLines->size()) ? (*opLines)[oIdx] : nullptr;
        if (op.op == PrimitiveOp::Op::DelayTap || op.op == PrimitiveOp::Op::DelayTapFractional) {
            if (opLine == nullptr) return;
            auto& line = *opLine;
            bool fractional = (op.op == PrimitiveOp::Op::DelayTapFractional);
            double effectiveLength = 0.0;
            // A clocked line is read by integrated clock phase, never by a movable tap.
            // Mirrors the TS console branch for branch; see `DelayLengthSpec`'s
            // `clocked-line`. `prepare` already refused any other op for this mode.
            if (op.length == PrimitiveOp::LengthMode::ClockedLine) {
                if (!line.clocked.has_value() || !fractional) return;
                auto& st = *line.clocked;
                double dsNow = clockedDelaySeconds(op);
                if (!st.initialized) initialiseClockedLine(line, dsNow);
                double target = st.phase - 1.0;
                // The longest delay the ring can hold: a stopped clock parks the read at
                // the oldest representable sample rather than reading past the buffer.
                int64_t minIndex = std::max<int64_t>(0, st.writeAbs - (line.lengthCapacity - 2));
                if (st.readIndex < minIndex) st.readIndex = minIndex;
                int64_t next = st.readIndex + 1;
                while (next < st.writeAbs) {
                    double phaseAtNext = st.phaseRing[static_cast<size_t>(next % line.capacity)];
                    if (phaseAtNext > target) break;
                    st.readIndex = next;
                    next += 1;
                }
                int64_t i0 = st.readIndex;
                double p0 = st.phaseRing[static_cast<size_t>(i0 % line.capacity)];
                double frac = 0.0;
                if (next < st.writeAbs) {
                    double p1 = st.phaseRing[static_cast<size_t>(next % line.capacity)];
                    if (p1 > p0) frac = clamp((target - p0) / (p1 - p0), 0.0, 1.0);
                }
                double s0 = line.buffer[static_cast<size_t>(i0 % line.capacity)];
                double s1 = line.buffer[static_cast<size_t>(next % line.capacity)];
                publish(op.out, s0 + frac * (s1 - s0));
                st.pendingSeconds = dsNow;
                line.currentLengthSamples = static_cast<double>(st.writeAbs) - (static_cast<double>(i0) + frac);
                line.targetLengthSamples = line.currentLengthSamples;
                effectiveLength = line.currentLengthSamples;
            } else if (!fractional) {
                effectiveLength = tapLength(op.length, line, 1.0, 0.0, true);
                int32_t readIndex = (line.writeIndex - static_cast<int32_t>(effectiveLength) + line.capacity) % line.capacity;
                publish(op.out, line.buffer[readIndex]);
            } else {
                effectiveLength = tapLength(op.length, line, 0.0, 2.0, op.length == PrimitiveOp::LengthMode::Parameter, &op);
                double dInt = std::floor(effectiveLength);
                double frac = effectiveLength - dInt;
                int32_t readIndex0 = (line.writeIndex - static_cast<int32_t>(dInt) + line.capacity) % line.capacity;
                int32_t readIndex1 = (line.writeIndex - static_cast<int32_t>(dInt) - 1 + line.capacity) % line.capacity;
                double s0 = line.buffer[readIndex0];
                double s1 = line.buffer[readIndex1];
                publish(op.out, s0 + frac * (s1 - s0));
            }
        } else if (op.op == PrimitiveOp::Op::DelayTapReverse) {
            if (opLine == nullptr) return;
            auto& line = *opLine;
            // Same law as the TS console's `reverseRead`: two heads half an even segment apart,
            // reading 2p + 1 back, weighted sin^2(pi p / L) so the weights sum to 1.
            double lengthSamples = tapLength(op.length, line, 2.0, 0.0, true);
            int32_t longest = 2 * (line.capacity / 4);
            int32_t segment = std::min(longest, std::max<int32_t>(2, 2 * static_cast<int32_t>(std::round(lengthSamples / 2.0))));
            int32_t phase = line.reversePhase % segment;
            double out = 0.0;
            for (int32_t offset : {0, segment / 2}) {
                int32_t p = (phase + offset) % segment;
                double s = std::sin(M_PI * static_cast<double>(p) / static_cast<double>(segment));
                int32_t readIndex = (((line.writeIndex - (2 * p + 1)) % line.capacity) + line.capacity) % line.capacity;
                out += s * s * line.buffer[readIndex];
            }
            line.reversePhase = (phase + 1) % segment;
            publish(op.out, out);
        } else if (op.op == PrimitiveOp::Op::HoldLoop) {
            if (opLine == nullptr) return;
            auto& line = *opLine;
            // Gate control by resolved index (was a program scan + map lookup per sample).
            int32_t gateIdx = (opGateIdx != nullptr && oIdx < opGateIdx->size()) ? (*opGateIdx)[oIdx] : -1;
            const bool gate = op.gateMin + controlTaperFraction(taperOf(gateIdx), tableOf(gateIdx),
                readControlByIdx(gateIdx, op.gateControl)) * (op.gateMax - op.gateMin) >= 0.5;
            const bool rising = gate && !line.holdGateWas;
            line.holdGateWas = gate;
            // Same state machine as the TS console's `holdLoop`.
            double out = 0.0;
            bool looping = false;
            if (line.holdState == 0) {
                if (rising) { line.holdState = 1; line.holdLength = 0; }
            } else if (line.holdState == 2 && rising) {
                line.holdState = 0; line.holdLength = 0; line.holdIndex = 0;
            }
            if (line.holdState == 1) {
                if (gate && line.holdLength < line.capacity) {
                    line.buffer[line.holdLength] = readSource(op.input);
                    line.holdLength += 1;
                } else {
                    line.holdState = line.holdLength > 0 ? 2 : 0;
                    line.holdIndex = 0;
                    looping = line.holdState == 2;
                }
            } else if (line.holdState == 2) {
                looping = true;
            }
            if (looping) {
                out = line.buffer[line.holdIndex];
                line.holdIndex = (line.holdIndex + 1) % line.holdLength;
            }
            publish(op.out, out);
        } else if (op.op == PrimitiveOp::Op::DelayPush) {
            if (opLine == nullptr) return;
            auto& line = *opLine;
            line.buffer[line.writeIndex] = readSource(op.input);
            if (line.clocked.has_value()) {
                auto& st = *line.clocked;
                if (!st.initialized) return;
                // The phase of this write is the integrated clock phase before it; the
                // period is the one the tap measured this sample. A stopped clock adds
                // nothing and the read pointer holds, which is what stopped means.
                st.phaseRing[line.writeIndex] = st.phase;
                st.writeAbs += 1;
                double ds = st.pendingSeconds;
                if (std::isfinite(ds) && ds > 0.0 && composedRate() > 0.0) {
                    st.phase += 1.0 / (ds * composedRate());
                }
            }
            line.writeIndex = (line.writeIndex + 1) % line.capacity;
            } else if (op.op == PrimitiveOp::Op::Mix) {
                double acc = 0.0;
                // A direct input term enters AC-coupled: the block's operating
                // point rides the output (added back at the macro source), so
                // the line must not carry it a second time. Mirrors TS.
                double inputDc = (scratch.composedDcPtr != nullptr) ? scratch.composedDcPtr->dcOperatingPoint : 0.0;
                for (size_t tIdx = 0; tIdx < op.terms.size(); ++tIdx) {
                    const auto& term = op.terms[tIdx];
                    double gain = term.gain;
                    if (term.swept) {
                        // Same reading as the TS console: the knob's position through its
                        // own taper, spread across the declared range. Index pre-resolved.
                        int32_t sweepIdx = (mixTermIdx != nullptr && oIdx < mixTermIdx->size() &&
                                            tIdx < (*mixTermIdx)[oIdx].size()) ? (*mixTermIdx)[oIdx][tIdx] : -1;
                        gain = term.sweepMin + controlTaperFraction(taperOf(sweepIdx), tableOf(sweepIdx),
                            readControlByIdx(sweepIdx, term.sweepControl)) * (term.sweepMax - term.sweepMin);
                    }
                    double value = readSource(term.source);
                    if (term.source.kind == PrimitiveOp::Source::Kind::Input) value -= inputDc;
                    acc += value * gain;
                }
                publish(op.out, acc);
            } else if (op.op == PrimitiveOp::Op::FilterDcblock) {
            if (scratch.composedDcPtr == nullptr) return;
            auto& dc = *scratch.composedDcPtr;
                double x = readSource(op.input);
                double alpha = 1.0 / (1.0 * sampleRate);
                dc.dcEstimate += alpha * (x - dc.dcEstimate);
                publish(op.out, x - dc.dcEstimate);
        } else if (op.op == PrimitiveOp::Op::Comb) {
            if (filterPtr == nullptr) return;
            if (op.index < 0 || op.index >= static_cast<int32_t>(filterPtr->combs.size())) return;
            auto& st = filterPtr->combs[op.index];
            // A Depth knob sets this comb's decay. Re-derived only when the position has moved:
            // it costs a pow, and the knob changes far slower than audio. Same reading as the TS
            // console: the position through the control's own taper, spread across min..max.
            if (!op.decayControl.empty()) {
                int32_t decayIdx = (opDecayIdx != nullptr && oIdx < opDecayIdx->size()) ? (*opDecayIdx)[oIdx] : -1;
                double position = readControlByIdx(decayIdx, op.decayControl);
                if (position != st.depthPosition) {
                    st.depthPosition = position;
                    double decay = op.decayMin + controlTaperFraction(taperOf(decayIdx), tableOf(decayIdx), position) * (op.decayMax - op.decayMin);
                    st.gain = reverbCombGain(st.seconds, decay);
                }
            }
            // The tank's input coupling, as in the TS console: a 5 V brick
            // cannot carry a steady DC level into its echo memory, where it
            // would be multiplied by 1 / (1 - gain).
            double raw = readSource(op.input);
            // The first sample charges the coupling, exactly as a capacitor is charged at
            // power-up, so a steady level is not a step. See the TS console's comment.
            if (!st.primed) {
                st.dcX1 = raw;
                st.dcY1 = 0.0;
                st.primed = true;
            }
            double inVal = raw - st.dcX1 + st.dcPole * st.dcY1;
            st.dcX1 = raw;
            st.dcY1 = inVal;
            double delayed = st.buffer[st.index];
                st.buffer[st.index] = inVal + st.gain * delayed;
                st.index = (st.index + 1) % static_cast<int32_t>(st.buffer.size());
                publish(op.out, delayed);
        } else if (op.op == PrimitiveOp::Op::Allpass) {
            if (filterPtr == nullptr) return;
            if (op.index < 0 || op.index >= static_cast<int32_t>(filterPtr->allpasses.size())) return;
            auto& st = filterPtr->allpasses[op.index];
            double inVal = readSource(op.input);
            double delayed = st.buffer[st.index];
            double out = delayed - REVERB_ALLPASS_GAIN * inVal;
                st.buffer[st.index] = inVal + REVERB_ALLPASS_GAIN * delayed;
                st.index = (st.index + 1) % static_cast<int32_t>(st.buffer.size());
                publish(op.out, out);
        } else if (op.op == PrimitiveOp::Op::PitchShift) {
            if (pitchPtr == nullptr) return;
            auto sIt = pitchPtr->find(opPosition);
            if (sIt == pitchPtr->end()) return;
            auto& st = sIt->second;
            // Static transposition by asynchronous resampling (row 5),
            // mirroring the TS interpreter op for op: write takes every
            // input sample, the read pointer advances `ratio` per output
            // sample through linear interpolation, wrapping by whole
            // windows at the history edges. No crossfade, no formants.
            auto slot = [&](int64_t position) -> int32_t {
                int64_t m = position % PITCH_HISTORY;
                if (m < 0) m += PITCH_HISTORY;
                return static_cast<int32_t>(m);
            };
            st.buffer[slot(st.writeAbs)] = readSource(op.input);
            st.writeAbs += 1;
            double base = std::floor(st.readAbs);
            double frac = st.readAbs - base;
            int64_t i0 = static_cast<int64_t>(base);
            double s0 = st.buffer[slot(i0)];
            double s1 = st.buffer[slot(i0 + 1)];
            publish(op.out, s0 + frac * (s1 - s0));
            st.readAbs += st.ratio;
            while (st.readAbs > static_cast<double>(st.writeAbs)) {
                st.readAbs -= PITCH_WINDOW;
            }
            while (st.readAbs <= static_cast<double>(st.writeAbs) - PITCH_HISTORY) {
                st.readAbs += PITCH_WINDOW;
            }
        } else if (op.op == PrimitiveOp::Op::PitchTracker) {
            if (trackerPtr == nullptr) return;
            auto sIt = trackerPtr->find(opPosition);
            if (sIt == trackerPtr->end()) return;
            auto& st = sIt->second;
            st.buffer[st.writeAbs % TRACK_WINDOW] = readSource(op.input);
            st.writeAbs += 1;
            st.sinceUpdate += 1;
            if (st.sinceUpdate >= TRACK_HOP) {
                st.sinceUpdate = 0;
                // Reused estimator window (was a per-sample vector allocation).
                std::vector<double>& window = scratch.pitchWindow;
                window.assign(TRACK_WINDOW, 0.0);
                for (int32_t i = 0; i < TRACK_WINDOW; ++i) {
                    window[static_cast<size_t>(i)] = st.buffer[(st.writeAbs + i) % TRACK_WINDOW];
                }
                st.estimate = trackPitchFundamental(window, sampleRate);
            }
            publish(op.out, st.estimate);
        } else {
            throw std::runtime_error("composed block \"" + block.id + "\" names a DSP primitive this runtime does not implement");
        }
        opPosition += 1;
    }
    if (position.out >= 0 && position.out < tempsSize) {
        macroOut_[blockIdx] = tempsData[position.out];
    } else {
        macroOut_[blockIdx] = 0.0;
    }
}

double Engine::solveSubSample(double subInput) {
    // Sample `n` is the circuit at `t = n / sampleRate`, counted from
    // `prepare`. Set here so every block in this sample sees one time, and
    // advanced below so buffer boundaries are invisible. `elapsedSamples_`
    // counts sub-samples and `options_.sampleRate` is the solver rate, so
    // every seconds-derived quantity (tap intervals, shift detectors, delay
    // lengths sized at `prepare`) stays correct under oversampling, exactly
    // as the reference console's `solveSubSample` does.
    timeSeconds_ = static_cast<double>(elapsedSamples_) / options_.sampleRate;
    double result = 0.0;

    for (size_t bIdx : orderedBlockIndices_) {
        const auto& block = program_.blocks[bIdx];

        if (block.kind == BlockKind::Composed) {
            processComposedBlock(bIdx);
        } else {
            double out = processMnaBlock(bIdx, subInput);
            mnaSolves_++;
            if (!lastConverged_) heldSolves_++;
            if (block.outputNode.has_value()) {
                result = out;
            }
        }
    }

    elapsedSamples_++;
    return result;
}

double Engine::processHeldSample(double sample) {
    // Every block is solved, but the result comes from the block that owns
    // the output jack -- not from whichever ran last. The input is **held**
    // across the sub-samples rather than interpolated, and the last
    // sub-sample is the host sample: bit-identical to the behaviour before
    // the band-limited resampler existed, which is what makes factor 1 (and
    // non-power-of-two factors) cost nothing and change nothing. Per-solve
    // telemetry (`lastIterationCount_`, `lastConverged_`) therefore reads the
    // last sub-sample, while `maxIterationsObserved_` accumulates every one.
    double hostResult = 0.0;
    for (int32_t sub = 0; sub < oversample_; ++sub) {
        hostResult = solveSubSample(sample);
    }
    return hostResult;
}

double Engine::processResampledSample(double sample) {
    const auto stages = static_cast<int32_t>(resampleUp_.size());
    // Up cascade: alternate the two scratch buffers, doubling each stage.
    std::vector<double>* cur = &resampleBufA_;
    std::vector<double>* next = &resampleBufB_;
    resampleUp_[0].interpolate(sample, cur->data(), 0);
    int32_t width = 2;
    for (int32_t stage = 1; stage < stages; ++stage) {
        for (int32_t i = 0; i < width; ++i) {
            resampleUp_[static_cast<size_t>(stage)].interpolate(
                (*cur)[static_cast<size_t>(i)], next->data(),
                static_cast<size_t>(2 * i));
        }
        std::swap(cur, next);
        width *= 2;
    }
    // Solve every sub-sample; outputs land in the idle buffer.
    for (int32_t sub = 0; sub < width; ++sub) {
        (*next)[static_cast<size_t>(sub)] =
            solveSubSample((*cur)[static_cast<size_t>(sub)]);
    }
    // Down cascade, highest rate first, halving in place of `next`.
    std::vector<double>* hi = next;
    for (int32_t stage = stages - 1; stage >= 0; --stage) {
        const int32_t half = width / 2;
        for (int32_t i = 0; i < half; ++i) {
            (*hi)[static_cast<size_t>(i)] =
                resampleDown_[static_cast<size_t>(stage)].decimate(
                    (*hi)[static_cast<size_t>(2 * i)],
                    (*hi)[static_cast<size_t>(2 * i + 1)]);
        }
        width = half;
    }
    return (*hi)[0];
}

// ---- Lobatto IIIA integrator --------------------------------------------
// The C++ port of `ReferenceRuntime.processBlockLobatto` with integrator "lobatto3a-tri-dec-op".
// See that function for the equations. Anything changed here is changed there first.

void Engine::prepareLobatto() {
    if (oversample_ != 1) throw std::runtime_error("the lobatto integrator is a factor-1 integrator");
    const double T = 1.0 / options_.sampleRate;
    lobatto_.assign(program_.blocks.size(), LobattoBlock{});
    for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
        const auto& block = program_.blocks[bIdx];
        if (block.kind == BlockKind::Composed) continue;
        auto& scratch = blockScratch_[bIdx];
        auto& lob = lobatto_[bIdx];
        if (scratch.eliminate) throw std::runtime_error("the lobatto integrator does not handle pre-eliminated blocks");
        size_t capacitors = 0;
        for (const auto& stamp : block.stamps) {
            if (stamp.kind == StampKind::Inductor || stamp.kind == StampKind::SpringReverb) {
                throw std::runtime_error("the lobatto integrator does not handle inductors or spring tanks");
            }
            if (stamp.kind == StampKind::Capacitor) ++capacitors;
        }
        for (int32_t sIdx : scratch.sampleLinearStampIndices) {
            const auto& stamp = block.stamps[static_cast<size_t>(sIdx)];
            if (stamp.kind == StampKind::Capacitor) {
                lob.caps.push_back(LobattoCap{ stamp.a, stamp.b, stamp.stateIndex, stamp.farads / T });
            } else {
                lob.plainSampleStamps.push_back(sIdx);
            }
        }
        if (lob.caps.size() != capacitors) throw std::runtime_error("the lobatto integrator expects every capacitor in the per-sample set");
        // The op-amp dominant pole is stepped over half a sample at each stage.
        for (int32_t sIdx : scratch.opampStampIndices) {
            const auto& stamp = block.stamps[static_cast<size_t>(sIdx)];
            const double alpha = opAmpPoleAlpha(stamp.openLoopGain, opAmpGainBandwidthHz(stamp), T / 2.0, options_.sampleRate);
            const double lw = opAmpHalfSwing(*stamp.railHigh, *stamp.railLow) / (alpha * stamp.openLoopGain);
            scratch.opampAlpha[static_cast<size_t>(sIdx)] = alpha;
            scratch.opampLinearWidth[static_cast<size_t>(sIdx)] = lw;
        }
        for (auto& oa : scratch.fastOpAmpDamp) {
            oa.alpha = scratch.opampAlpha[static_cast<size_t>(oa.sIdx)];
            oa.linearWidth = scratch.opampLinearWidth[static_cast<size_t>(oa.sIdx)];
        }
        for (auto& oa : scratch.hotOpAmps) {
            if (oa.hasRails) {
                oa.alpha = scratch.opampAlpha[static_cast<size_t>(oa.sIdx)];
                oa.linearWidth = scratch.opampLinearWidth[static_cast<size_t>(oa.sIdx)];
            }
        }
        lob.fastInputRows.clear();
        lob.fastMatrixEligible = true;
        for (int32_t sIdx : lob.plainSampleStamps) {
            const auto& st = block.stamps[static_cast<size_t>(sIdx)];
            if (st.kind == StampKind::InputSource) {
                // Same rule as the trapezoid fast path: a multi-channel stamp reads
                // inputValues_[channel], which this precomputed path cannot feed from a
                // single scalar, so a block carrying one falls back to the full
                // applyStamp path. A one-input stamp keeps the fast path unchanged.
                if (st.inputChannel >= 0) {
                    lob.fastMatrixEligible = false;
                } else {
                    lob.fastInputRows.push_back(block.nodeCount + st.sourceIndex);
                }
            } else {
                lob.fastMatrixEligible = false;
            }
        }
        lob.matrixBuilt = false;
        lob.diodeHistory = scratch.diodeHistory;
        lob.bjtHistory = scratch.bjtHistory;
        lob.triodeHistory = scratch.triodeHistory;
        lob.opampHistory = scratch.opampHistory;
        lob.fetHistory = scratch.fetHistory;
        const size_t opamps = scratch.opampStampIndices.size();
        lob.rawStart.assign(opamps, 0.0);
        lob.midRaw.assign(opamps, 0.0);
        lob.midPoint.assign(opamps, 0.0);
        lob.endShape.assign(opamps, 0.0);
        const size_t n = static_cast<size_t>(scratch.size);
        for (LobattoStage* stage : { &lob.mid, &lob.end }) {
            stage->sampleMatrix = scratch.baseMatrix;
            stage->sampleRhs = scratch.baseRhs;
            stage->matrix = scratch.baseMatrix;
            stage->rhs = scratch.baseRhs;
            stage->x.assign(n, 0.0);
            stage->next.assign(n, 0.0);
            stage->needFull = true;
        }
        lob.controlGen = 0;
    }
    const ResampleStageSpec spec = resampleStageSpec(0);
    const std::vector<double> prototype = designHalfBand2x(spec.taps, spec.beta);
    lobattoHalfBands_.reserve(2);
    lobattoHalfBands_.emplace_back(prototype);
    lobattoHalfBands_.emplace_back(prototype);
    {
        std::vector<size_t> orderPos(program_.blocks.size(), program_.blocks.size());
        for (size_t k = 0; k < orderedBlockIndices_.size(); ++k) orderPos[orderedBlockIndices_[k]] = k;
        for (size_t bIdx = 0; bIdx < program_.blocks.size(); ++bIdx) {
            if (program_.blocks[bIdx].kind == BlockKind::Composed) continue;
            auto& fresh = lobatto_[bIdx].midFreshPublishers;
            for (const auto& stamp : program_.blocks[bIdx].stamps) {
                if (stamp.kind != StampKind::MacroAudioSource || stamp.macroBlockIndex < 0) continue;
                const size_t p = static_cast<size_t>(stamp.macroBlockIndex);
                if (p >= orderPos.size() || orderPos[p] >= orderPos[bIdx]) continue;
                if (std::find(fresh.begin(), fresh.end(), p) == fresh.end()) fresh.push_back(p);
            }
        }
    }
    lobattoMidOut_ = 0.0;
    lobattoHostT_ = T;
    lobattoMacroMid_.assign(program_.blocks.size(), 0.0);
    mnaDtOverride_ = 0.0;
    resampleLatencyHost_ = cascadeLatencyHostSamples(1);
}

void Engine::assembleLobattoSampleMatrices(size_t blockIdx, double uMid, double uEnd, double tStart, double T) {
    auto& scratch = blockScratch_[blockIdx];
    auto& lob = lobatto_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    const int32_t size = scratch.size;

    const bool controlsRebuilt = lob.controlGen != static_cast<uint64_t>(controlGeneration_);
    if (controlsRebuilt) {
        scratch.controlMatrix = scratch.baseMatrix;
        scratch.controlRhs = scratch.baseRhs;
        std::vector<double> emptyState(block.stateCount * 2 + 16, 0.0);
        std::vector<double> emptySolution(size, 0.0);
        for (int32_t cIdx : scratch.controlStampIndices) {
            applyStamp(block.stamps[cIdx], scratch.controlMatrix.data(), scratch.controlRhs.data(), size, block, T,
                       emptyState, emptySolution.data(), 0.0, false, 1.0, static_cast<int32_t>(blockIdx), cIdx);
        }
        for (int32_t col = 0; col < size; ++col) scratch.controlMatrix[col] = 0.0;
        scratch.controlMatrix[0] = 1.0;
        scratch.controlRhs[0] = 0.0;
        lob.controlGen = static_cast<uint64_t>(controlGeneration_);
        lob.matrixBuilt = false;
    }

    if (lob.fastMatrixEligible && !controlsRebuilt && lob.matrixBuilt) {
        for (int32_t which = 0; which < 2; ++which) {
            LobattoStage& stage = which == 0 ? lob.mid : lob.end;
            double* __restrict rhs = stage.sampleRhs.data();
            const double* __restrict cRhs = scratch.controlRhs.data();
            for (int32_t row : scratch.touchedSampleRhsRows) rhs[row] = cRhs[row];
            const double inp = which == 0 ? uMid : uEnd;
            for (int32_t row : lob.fastInputRows) rhs[row] = inp;
            for (const LobattoCap& cap : lob.caps) {
                const double vn = state[cap.state];
                const double iN = state[cap.state + 1];
                const double src = which == 0 ? 2.5 * cap.g * vn + 0.5 * iN : -(4.0 * cap.g * vn + iN);
                rhs[cap.a] += src;
                rhs[cap.b] -= src;
            }
            rhs[0] = 0.0;
        }
        timeSeconds_ = tStart + T;
        return;
    }

    for (int32_t which = 0; which < 2; ++which) {
        LobattoStage& stage = which == 0 ? lob.mid : lob.end;
        if (controlsRebuilt || scratch.touchedSampleMatrixOffsets.empty()) {
            stage.sampleMatrix = scratch.controlMatrix;
            stage.sampleRhs = scratch.controlRhs;
            stage.needFull = true;
        } else {
            for (int32_t off : scratch.touchedSampleMatrixOffsets) stage.sampleMatrix[off] = scratch.controlMatrix[off];
            for (int32_t row : scratch.touchedSampleRhsRows) stage.sampleRhs[row] = scratch.controlRhs[row];
        }
        timeSeconds_ = which == 0 ? tStart + T / 2.0 : tStart + T;
        // A composed block's output reaches this block through a macro-audio-source stamp, which reads `macroOut_`
        // (the end-stage value). The mid stage reads the mid-pass value of a composed block that ran before this block.
        if (which == 0) for (size_t pub : lob.midFreshPublishers) std::swap(macroOut_[pub], lobattoMacroMid_[pub]);
        for (int32_t sIdx : lob.plainSampleStamps) {
            applyStamp(block.stamps[sIdx], stage.sampleMatrix.data(), stage.sampleRhs.data(), size, block, T,
                       state, previous.data(), which == 0 ? uMid : uEnd, false, 1.0, static_cast<int32_t>(blockIdx), sIdx);
        }
        if (which == 0) for (size_t pub : lob.midFreshPublishers) std::swap(macroOut_[pub], lobattoMacroMid_[pub]);
        double* matrix = stage.sampleMatrix.data();
        double* rhs = stage.sampleRhs.data();
        for (const LobattoCap& cap : lob.caps) {
            const double vn = state[cap.state];
            const double iN = state[cap.state + 1];
            // Mid diagonal block 3g (triangular iteration matrix), end diagonal block 4g.
            stampConductance(matrix, size, cap.a, cap.b, (which == 0 ? 3.0 : 4.0) * cap.g);
            const double src = which == 0 ? 2.5 * cap.g * vn + 0.5 * iN : -(4.0 * cap.g * vn + iN);
            rhs[cap.a] += src;
            rhs[cap.b] -= src;
        }
        for (int32_t col = 0; col < size; ++col) matrix[col] = 0.0;
        matrix[0] = 1.0;
        rhs[0] = 0.0;
        if (scratch.directSlotEligible && block.sparseSchedule.has_value() && !scratch.sparseAbandoned) {
            const SparseSchedule& sched = scratch.repivotedSchedule.has_value()
                ? *scratch.repivotedSchedule
                : *block.sparseSchedule;
            stage.sampleSparseValues.resize(static_cast<size_t>(sched.slots));
            const int32_t* __restrict offsets = sched.gatherOffsets.data();
            for (int32_t s = 0; s < sched.slots; ++s) {
                stage.sampleSparseValues[static_cast<size_t>(s)] = stage.sampleMatrix[static_cast<size_t>(offsets[s])];
            }
        }
    }
    if (lob.fastMatrixEligible) lob.matrixBuilt = true;
}

void Engine::stampLobattoStage(size_t blockIdx, LobattoStage& stage, int32_t iter, double input, double T) {
    auto& scratch = blockScratch_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    auto& state = blockStates_[blockIdx];
    const int32_t size = scratch.size;
    if (scratch.directSlotEligible && block.sparseSchedule.has_value() && !scratch.sparseAbandoned &&
        !stage.sampleSparseValues.empty()) {
        std::memcpy(scratch.sparseValues.data(), stage.sampleSparseValues.data(),
                    stage.sampleSparseValues.size() * sizeof(double));
        std::memcpy(stage.rhs.data(), stage.sampleRhs.data(), static_cast<size_t>(size) * sizeof(double));
        applyHotNonlinearStampsDirectSlot(blockIdx, scratch.sparseValues.data(), stage.rhs.data(), state, stage.x.data());
        return;
    }
    if (stage.needFull || !scratch.canUseSelectiveMatrixCopy) {
        std::memcpy(stage.matrix.data(), stage.sampleMatrix.data(), static_cast<size_t>(size) * size * sizeof(double));
        stage.needFull = false;
    } else {
        const auto& offsets = (iter == 0 && !lobatto_[blockIdx].fastMatrixEligible)
            ? scratch.touchedUnionMatrixOffsets
            : scratch.touchedNonlinearMatrixOffsets;
        for (int32_t off : offsets) stage.matrix[off] = stage.sampleMatrix[off];
    }
    std::memcpy(stage.rhs.data(), stage.sampleRhs.data(), static_cast<size_t>(size) * sizeof(double));
    applyHotNonlinearStamps(blockIdx, stage.matrix.data(), stage.rhs.data(), size, T, state, stage.x.data(), input);
}

void Engine::solveLobattoStage(size_t blockIdx, LobattoStage& stage, bool isMidStage) {
    auto& scratch = blockScratch_[blockIdx];
    const auto& block = program_.blocks[blockIdx];
    const int32_t size = scratch.size;
    double* next = stage.next.data();
    if (block.sparseSchedule.has_value() && !scratch.sparseAbandoned) {
        scheduleSolves_++;
        const SparseSchedule& active = scratch.repivotedSchedule.has_value() ? *scratch.repivotedSchedule : *block.sparseSchedule;
        bool ok = false;
        if (scratch.directSlotEligible && !stage.sampleSparseValues.empty()) {
            stage.rhs[0] = 0.0;
            std::memcpy(scratch.sparseScratchRhs.data(), stage.rhs.data(), static_cast<size_t>(size) * sizeof(double));
            if (scratch.generatedKernel != nullptr) {
                ok = scratch.generatedKernel(scratch.sparseValues.data(), scratch.sparseScratchRhs.data(), scratch.sparseFactors.data(), next, SCHEDULE_PIVOT_FLOOR);
                if (ok) kernelSolves_++;
            } else {
                ok = runSparseSchedulePreGathered(active, scratch.sparseValues.data(), scratch.sparseScratchRhs.data(), scratch.sparseFactors.data(), next);
            }
        } else {
            for (int32_t col = 0; col < size; ++col) stage.matrix[col] = 0.0;
            stage.matrix[0] = 1.0;
            stage.rhs[0] = 0.0;
            if (scratch.generatedKernel != nullptr) {
                const int32_t* __restrict offsets = active.gatherOffsets.data();
                double* __restrict values = scratch.sparseValues.data();
                for (int32_t slot = 0; slot < active.slots; ++slot) values[slot] = stage.matrix[static_cast<size_t>(offsets[slot])];
                std::memcpy(scratch.sparseScratchRhs.data(), stage.rhs.data(), static_cast<size_t>(size) * sizeof(double));
                ok = scratch.generatedKernel(values, scratch.sparseScratchRhs.data(), scratch.sparseFactors.data(), next, SCHEDULE_PIVOT_FLOOR);
                if (ok) kernelSolves_++;
            } else {
                ok = runSparseSchedule(active, stage.matrix.data(), stage.rhs.data(), scratch.sparseValues.data(),
                                       scratch.sparseScratchRhs.data(), scratch.sparseFactors.data(), next);
            }
        }
        if (ok) return;
        scheduleFallbacks_++;
        if (scratch.directSlotEligible && !stage.sampleSparseValues.empty()) {
            // Rare fallback: rebuild stage.matrix by replaying the exact post-limiting
            // operating point already stored in this stage's history (never re-running
            // pnjlim/opamp limiting), while preserving stage.rhs (which already carries
            // Lobatto cross-coupling terms).
            auto& lob = lobatto_[blockIdx];
            auto swapLobHist = [&]() {
                scratch.diodeHistory.swap(lob.diodeHistory);
                scratch.bjtHistory.swap(lob.bjtHistory);
                scratch.triodeHistory.swap(lob.triodeHistory);
                scratch.opampHistory.swap(lob.opampHistory);
                scratch.fetHistory.swap(lob.fetHistory);
            };
            const size_t opamps = scratch.opampStampIndices.size();
            if (isMidStage) {
                swapLobHist();
            } else {
                for (size_t k = 0; k < opamps; ++k) {
                    scratch.opampRawState[static_cast<size_t>(scratch.opampStampIndices[k])] = lob.midRaw[k];
                }
            }
            std::memcpy(stage.matrix.data(), stage.sampleMatrix.data(), static_cast<size_t>(size) * size * sizeof(double));
            scratch.rhs.assign(static_cast<size_t>(size), 0.0);
            replayHotNonlinearStampsToDense(blockIdx, stage.matrix.data(), scratch.rhs.data(), size, blockStates_[blockIdx], stage.x.data());
            if (isMidStage) {
                swapLobHist();
            } else {
                for (size_t k = 0; k < opamps; ++k) {
                    scratch.opampRawState[static_cast<size_t>(scratch.opampStampIndices[k])] = lob.rawStart[k];
                }
            }
            for (int32_t col = 0; col < size; ++col) stage.matrix[col] = 0.0;
            stage.matrix[0] = 1.0;
            stage.rhs[0] = 0.0;
        }
    } else {
        for (int32_t col = 0; col < size; ++col) stage.matrix[col] = 0.0;
        stage.matrix[0] = 1.0;
        stage.rhs[0] = 0.0;
    }
    solveDense(stage.matrix.data(), stage.rhs.data(), size, scratch.denseRowOrder.data(), next);
    stage.needFull = true; // dense elimination overwrites the whole matrix
}

double Engine::processMnaBlockLobatto(size_t blockIdx, double uMid, double uEnd) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    auto& lob = lobatto_[blockIdx];
    auto& state = blockStates_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    const int32_t size = scratch.size;
    const double T = 1.0 / options_.sampleRate;
    const double tStart = static_cast<double>(elapsedSamples_) * T;
    const size_t opamps = scratch.opampStampIndices.size();

    // Both stages start from the previous end stage's limiter histories; the op-amp's is cleared.
    for (int32_t sIdx : scratch.opampStampIndices) {
        scratch.opampHistory[static_cast<size_t>(sIdx)] = OpAmpHistory{};
        lob.opampHistory[static_cast<size_t>(sIdx)] = OpAmpHistory{};
    }
    for (const auto& d : scratch.hotDiodes) lob.diodeHistory[static_cast<size_t>(d.sIdx)] = scratch.diodeHistory[static_cast<size_t>(d.sIdx)];
    for (const auto& q : scratch.hotBjts) lob.bjtHistory[static_cast<size_t>(q.sIdx)] = scratch.bjtHistory[static_cast<size_t>(q.sIdx)];
    for (const auto& f : scratch.hotFets) lob.fetHistory[static_cast<size_t>(f.sIdx)] = scratch.fetHistory[static_cast<size_t>(f.sIdx)];
    for (const auto& e : scratch.hotNlPlan) {
        if (e.kind == 255) {
            const size_t s = static_cast<size_t>(e.idx);
            if (block.stamps[s].kind == StampKind::Triode || block.stamps[s].kind == StampKind::Pentode) {
                lob.triodeHistory[s] = scratch.triodeHistory[s];
            }
        }
    }
    auto swapHistories = [&]() {
        scratch.diodeHistory.swap(lob.diodeHistory);
        scratch.bjtHistory.swap(lob.bjtHistory);
        scratch.triodeHistory.swap(lob.triodeHistory);
        scratch.opampHistory.swap(lob.opampHistory);
        scratch.fetHistory.swap(lob.fetHistory);
    };
    // What each railed op-amp row did at the stamp just made (the histories of that stage must be in).
    auto recordOpamps = [&](const std::vector<double>& x, bool midStage) {
        for (size_t k = 0; k < opamps; ++k) {
            const size_t s = static_cast<size_t>(scratch.opampStampIndices[k]);
            const auto& stamp = block.stamps[s];
            const auto& h = scratch.opampHistory[s];
            const double alpha = scratch.opampAlpha[s];
            const double halfSwing = opAmpHalfSwing(*stamp.railHigh, *stamp.railLow);
            const double raw = boundOpAmpRaw(alpha * stamp.openLoopGain * h.differential + (1.0 - alpha) * scratch.opampRawState[s], halfSwing);
            if (midStage) {
                const double offset = opAmpOffsetVolts(stamp);
                const double pin = x[stamp.plus] - x[stamp.minus];
                const double rawDiff = offset == 0.0 ? pin : pin + offset;
                const bool limited = std::abs(h.step) > h.cap;
                lob.midRaw[k] = raw;
                lob.midPoint[k] = (limited ? h.differential : rawDiff) - offset;
            } else {
                lob.endShape[k] = tanhOneExp(raw / halfSwing);
            }
        }
    };

    assembleLobattoSampleMatrices(blockIdx, uMid, uEnd, tStart, T);
    std::copy(previous.begin(), previous.end(), lob.mid.x.begin());
    std::copy(previous.begin(), previous.end(), lob.end.x.begin());

    bool converged = false;
    int32_t used = 0;
    double worstDelta = 0.0;
    bool lastLimited = false;
    for (int32_t iter = 0; iter < options_.maxNewtonIterations; ++iter) {
        used = iter + 1;
        // Mid stage.
        timeSeconds_ = tStart + T / 2.0;
        limitedIterate_ = false;
        swapHistories();
        stampLobattoStage(blockIdx, lob.mid, iter, uMid, T);
        recordOpamps(lob.mid.x, true);
        swapHistories();
        const bool limitedMid = limitedIterate_;
        {
            // Move (J - J_tri) x_old to the right, so the fixed point is the coupled method's.
            double* rhs = lob.mid.rhs.data();
            const double* xm = lob.mid.x.data();
            const double* xe = lob.end.x.data();
            for (const LobattoCap& cap : lob.caps) {
                const double v = cap.g * (xm[cap.a] - xm[cap.b]) - 0.5 * cap.g * (xe[cap.a] - xe[cap.b]);
                rhs[cap.a] += v;
                rhs[cap.b] -= v;
            }
        }
        solveLobattoStage(blockIdx, lob.mid, true);
        // End stage: the op-amp pole steps on from the mid stage's raw output.
        for (size_t k = 0; k < opamps; ++k) {
            const size_t s = static_cast<size_t>(scratch.opampStampIndices[k]);
            lob.rawStart[k] = scratch.opampRawState[s];
            scratch.opampRawState[s] = lob.midRaw[k];
        }
        timeSeconds_ = tStart + T;
        limitedIterate_ = false;
        stampLobattoStage(blockIdx, lob.end, iter, uEnd, T);
        recordOpamps(lob.end.x, false);
        for (size_t k = 0; k < opamps; ++k) {
            scratch.opampRawState[static_cast<size_t>(scratch.opampStampIndices[k])] = lob.rawStart[k];
        }
        const bool limitedEnd = limitedIterate_;
        {
            double* rhs = lob.end.rhs.data();
            const double* nm = lob.mid.next.data();
            for (const LobattoCap& cap : lob.caps) {
                const double v = 8.0 * cap.g * (nm[cap.a] - nm[cap.b]);
                rhs[cap.a] += v;
                rhs[cap.b] -= v;
            }
            for (size_t k = 0; k < opamps; ++k) {
                const size_t s = static_cast<size_t>(scratch.opampStampIndices[k]);
                const auto& stamp = block.stamps[s];
                const double alpha = scratch.opampAlpha[s];
                if (!(std::abs(lob.midRaw[k]) < OPAMP_SATURATION_BAND * opAmpHalfSwing(*stamp.railHigh, *stamp.railLow))) continue;
                const double cross = (1.0 - lob.endShape[k] * lob.endShape[k]) * (1.0 - alpha) * alpha * stamp.openLoopGain;
                rhs[block.nodeCount + stamp.sourceIndex] += cross * (nm[stamp.plus] - nm[stamp.minus] - lob.midPoint[k]);
            }
        }
        solveLobattoStage(blockIdx, lob.end, false);

        swapHistories();
        const double dm = opAmpStepDamping(blockIdx, lob.mid.x.data(), lob.mid.next.data(), T / 2.0, false);
        swapHistories();
        const double de = opAmpStepDamping(blockIdx, lob.end.x.data(), lob.end.next.data(), T / 2.0, false);
        const double damping = std::min(dm, de);
        if (damping < 1.0) {
            for (int32_t i = 0; i < size; ++i) {
                lob.mid.next[i] = lob.mid.x[i] + damping * (lob.mid.next[i] - lob.mid.x[i]);
                lob.end.next[i] = lob.end.x[i] + damping * (lob.end.next[i] - lob.end.x[i]);
            }
        }
        double deltaMid = 0.0, deltaEnd = 0.0;
        int32_t worst = -1;
        const bool okMid = convergencePass(lob.mid.next.data(), lob.mid.x.data(), size, deltaMid, worst);
        const bool okEnd = convergencePass(lob.end.next.data(), lob.end.x.data(), size, deltaEnd, worst);
        worstDelta = std::max(deltaMid, deltaEnd);
        lastLimited = limitedMid || limitedEnd;
        lob.mid.x.swap(lob.mid.next);
        lob.end.x.swap(lob.end.next);
        if (okMid && okEnd && !limitedMid && !limitedEnd) {
            converged = true;
            break;
        }
    }

    lastIterationCount_ = used;
    lastConverged_ = converged;
    lobattoLastDelta_ = worstDelta;
    lobattoLastLimited_ = lastLimited;
    totalIterations_ += used;
    if (used > maxIterationsObserved_) maxIterationsObserved_ = used;

    const bool hasOut = block.outputNode.has_value() && *block.outputNode < size;
    const double held = hasOut ? previous[*block.outputNode] : 0.0;
    lobattoMidOut_ = held;
    const bool finiteSolution = isAllFinite(lob.mid.x) && isAllFinite(lob.end.x);
    if (!finiteSolution || (!converged && !(worstDelta < lobattoAcceptDelta_))) {
        // Rescue: the sample is solved again as two trapezoid steps of T/2 (the 2x solver's own sub-steps, with its
        // whole retry ladder), from the state this attempt left untouched. Nothing was written to `state`,
        // `previous` or the op-amp pole state above.
        lobattoFallbacks_++;
        double midOut = held, endOut = held;
        lobattoSolveHalfStep(blockIdx, uMid, uEnd, tStart, midOut, endOut);
        lobattoMidOut_ = midOut;
        return endOut;
    }

    const double* xm = lob.mid.x.data();
    const double* xe = lob.end.x.data();
    for (const LobattoCap& cap : lob.caps) {
        const double vn = state[cap.state];
        const double iN = state[cap.state + 1];
        const double vm = xm[cap.a] - xm[cap.b];
        const double ve = xe[cap.a] - xe[cap.b];
        state[cap.state] = ve;
        state[cap.state + 1] = cap.g * (-8.0 * vm + 4.0 * ve + 4.0 * vn) + iN;
    }
    for (int32_t sIdx : scratch.opampStampIndices) {
        const size_t s = static_cast<size_t>(sIdx);
        const auto& stamp = block.stamps[s];
        const double alpha = scratch.opampAlpha[s];
        const double offset = opAmpOffsetVolts(stamp);
        const double halfSwing = opAmpHalfSwing(*stamp.railHigh, *stamp.railLow);
        for (const double* x : { xm, xe }) {
            const double pin = x[stamp.plus] - x[stamp.minus];
            const double differential = offset == 0.0 ? pin : pin + offset;
            scratch.opampRawState[s] = boundOpAmpRaw(alpha * stamp.openLoopGain * differential + (1.0 - alpha) * scratch.opampRawState[s], halfSwing);
        }
    }
    previous = lob.end.x;
    if (!converged) {
        lobattoAccepted_++; // iteration-capped but its last update was below lobattoAcceptDelta_: kept as the answer
        lastConverged_ = true;
    }
    lobattoMidOut_ = hasOut ? xm[*block.outputNode] : 0.0;
    return hasOut ? xe[*block.outputNode] : 0.0;
}

// The sample solved as the 2x trapezoid solver would: two steps of T/2 with the host input at the mid and end of
// the sample, each through `processMnaBlock` and its rescue ladder. `previous` and `state` end at the sample's end.
// The mid-stage solution is copied into the Lobatto mid vector, where the composed blocks' taps read it.
bool Engine::lobattoSolveHalfStep(size_t blockIdx, double uMid, double uEnd, double tStart, double& midOut, double& endOut) {
    const auto& block = program_.blocks[blockIdx];
    auto& scratch = blockScratch_[blockIdx];
    auto& previous = blockOperatingPoints_[blockIdx];
    auto& lob = lobatto_[blockIdx];
    const double T = lobattoHostT_;
    seedLimiterHistoriesFrom(scratch, block, previous);
    mnaDtOverride_ = T / 2.0;
    timeSeconds_ = tStart + T / 2.0;
    midOut = processMnaBlock(blockIdx, uMid);
    const bool okMid = lastConverged_;
    std::copy(previous.begin(), previous.end(), lob.mid.x.begin());
    timeSeconds_ = tStart + T;
    endOut = processMnaBlock(blockIdx, uEnd);
    const bool okEnd = lastConverged_;
    mnaDtOverride_ = 0.0;
    lastConverged_ = okMid && okEnd;
    return lastConverged_;
}

// A composed block runs once per stage, at the stage rate (`composedRate()`), so a delay line or filter sees the
// two-per-sample signal the 2x solver gives it and nothing is held across the sample. Each pass reads the tap block's
// solution for its own stage, and the mid pass's output is kept for the blocks that read it at their mid stage.
void Engine::lobattoRunComposedStages(size_t blockIdx) {
    const auto& block = program_.blocks[blockIdx];
    const double T = lobattoHostT_;
    const double tStart = static_cast<double>(elapsedSamples_) * T;
    const int32_t inIdx = blockScratch_[blockIdx].audioInBlockIdx;
    const bool swapTap = block.audioIn.has_value() && inIdx >= 0 && static_cast<size_t>(inIdx) < lobatto_.size() &&
                         !lobatto_[static_cast<size_t>(inIdx)].mid.x.empty() &&
                         lobatto_[static_cast<size_t>(inIdx)].mid.x.size() == blockOperatingPoints_[static_cast<size_t>(inIdx)].size();
    if (swapTap) blockOperatingPoints_[static_cast<size_t>(inIdx)].swap(lobatto_[static_cast<size_t>(inIdx)].mid.x);
    timeSeconds_ = tStart + T / 2.0;
    processComposedBlock(blockIdx);
    if (swapTap) blockOperatingPoints_[static_cast<size_t>(inIdx)].swap(lobatto_[static_cast<size_t>(inIdx)].mid.x);
    lobattoMacroMid_[blockIdx] = macroOut_[blockIdx];
    timeSeconds_ = tStart + T;
    processComposedBlock(blockIdx);
}

double Engine::processLobattoSample(double sample) {
    double pair[2];
    lobattoHalfBands_[0].interpolate(sample, pair, 0);
    double result = 0.0;
    for (size_t bIdx : orderedBlockIndices_) {
        const auto& block = program_.blocks[bIdx];
        if (block.kind == BlockKind::Composed) {
            lobattoRunComposedStages(bIdx);
            continue;
        }
        const double out = processMnaBlockLobatto(bIdx, pair[0], pair[1]);
        mnaSolves_++;
        if (!lastConverged_) heldSolves_++;
        if (block.outputNode.has_value()) result = lobattoHalfBands_[1].decimate(lobattoMidOut_, out);
    }
    elapsedSamples_++;
    return result;
}

double Engine::processSample(double inputSample) {
    if (!prepared_) return 0.0;

    double result;
    if (!lobatto_.empty()) {
        result = processLobattoSample(inputSample);
    } else if (resampleUp_.empty()) {
        result = processHeldSample(inputSample);
    } else {
        result = processResampledSample(inputSample);
    }
    // The previous host sample's input, for the time-step-cut sub-step source ramp: the
    // input is a straight line between the two host samples, so a sub-step reads its value
    // at the sub-step's own time.
    lastHostInput_ = inputSample;
    return result;
}

void Engine::processBlock(const float* input, float* output, size_t numFrames) {
    for (size_t i = 0; i < numFrames; ++i) {
        double in = input ? static_cast<double>(input[i]) : 0.0;
        double out = processSample(in);
        output[i] = static_cast<float>(out);
    }
}

void Engine::processBlockMulti(const std::vector<std::vector<float>>& inputs, size_t numChannels, size_t numFrames, const std::vector<float*>& outputs) {
    if (outputs.size() != outputChannelCount_) {
        throw std::runtime_error("processBlockMulti: program declares " + std::to_string(outputChannelCount_) +
                                 " output channel(s) but " + std::to_string(outputs.size()) + " output buffer(s) were given");
    }
    // Multi-channel rendering is correct ONLY on the held path. Per-channel resampling
    // and per-channel Lobatto would mean duplicating the whole half-band cascade /
    // staged-matrix machinery per input channel; that is not implemented, and rendering
    // one channel and calling it multi-channel is worse than refusing -- so refuse the
    // unsupported combination loudly instead of silently dropping channels.
    if (!prepared_) {
        throw std::runtime_error("processBlockMulti: prepare(sampleRate) was never called");
    }
    if (!lobatto_.empty() || !resampleUp_.empty()) {
        throw std::runtime_error(
            "processBlockMulti: multi-channel rendering requires the held path "
            "(oversample 1 with a trapezoid integrator, or an \"auto\" that resolved to "
            "trapezoid); per-channel resampling and Lobatto are not implemented");
    }
    const size_t channels = (numChannels < inputs.size()) ? numChannels : inputs.size();
    for (size_t i = 0; i < numFrames; ++i) {
        // Stage this host sample's per-channel values so each input-source stamp that
        // carries a `channel` reads its own channel. A one-channel program has a single
        // input-source stamp with NO `channel`, so it reads the scalar `inputs[0][i]`
        // below -- bit-identical to processBlock. A channel buffer shorter than the block
        // reads 0, the same `?? 0` the reference applies to a missing sample.
        const size_t toStage = (channels < inputValues_.size()) ? channels : inputValues_.size();
        for (size_t c = 0; c < toStage; ++c) {
            inputValues_[c] = (i < inputs[c].size()) ? static_cast<double>(inputs[c][i]) : 0.0;
        }
        const double scalar = (inputs.empty() || i >= inputs[0].size()) ? 0.0 : static_cast<double>(inputs[0][i]);
        outputs[0][i] = static_cast<float>(processSample(scalar));
        for (size_t c = 1; c < outputLocations_.size(); ++c) {
            const auto& at = outputLocations_[c];
            const auto& solved = blockOperatingPoints_[at.first];
            outputs[c][i] = (static_cast<size_t>(at.second) < solved.size()) ? static_cast<float>(solved[static_cast<size_t>(at.second)]) : 0.0f;
        }
    }
}

#ifdef V2_PROFILE_TIMERS
Engine::Profile Engine::getProfile() const {
    return Profile{profile_assemble_ns_, profile_factor_ns_, profile_backsub_ns_, profile_converge_ns_, profile_totalIters_, profile_totalSamples_};
}
void Engine::resetProfile() {
    profile_assemble_ns_ = 0;
    profile_factor_ns_ = 0;
    profile_backsub_ns_ = 0;
    profile_converge_ns_ = 0;
    profile_totalIters_ = 0;
    profile_totalSamples_ = 0;
}
#endif

} // namespace vessel_dsp::v2
