// The factor-1 integrator a test measures, stated rather than inherited.
//
// `prepare()` resolves the integrator itself: a program Lobatto can take runs it at factor 1 (19.5 host samples of
// latency, an output half-band that rings on sharp edges, two iterations on a linear block), every other program and
// every factor above 1 runs the trapezoid. A test whose claim is the trapezoid's own -- zero latency, an analytic
// value read from a sampled peak, an iteration count of one, `output[0]` at a DC level -- pins it here, so the claim
// stays about the formulation it names. A test about the engine's default, or about agreement between the two
// consoles, passes no pin and follows the default on both.
export const TRAPEZOID = { integrator: "trapezoid" } as const;
