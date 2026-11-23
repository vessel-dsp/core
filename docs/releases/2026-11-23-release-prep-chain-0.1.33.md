# Release prep: chain 0.1.33 / player 0.2.31 (2026-11-23, SIMD128 NAM kernel)

**Status: PREPARED (2026-11-23, in a fresh release clone; one push of `main`, two release tags).** Owner
approval 2026-11-23: "go ahead" (land workbench board-p2 row 82: core commit + chain/player publish + pins).
Base: core `origin/main` `60914a4c6d63370e4cc926f7f9425249ea64902c` (chain 0.1.32 / player 0.2.30).
Core 0.19.0, compiler 0.23.0 and runtime 0.20.1 are unchanged and not tagged.

## What ships

| package | from | to | why |
|---|---|---|---|
| chain | 0.1.32 | 0.1.33 | `nam-engine-patches/simd-gemm.patch` (new `core/NAM/simd_gemm.h`, two call sites), applied by `build-nam-engine.sh` with `-DNAM_SIMD_GEMM`; rebuilt `nam-engine.wasm` |
| player | 0.2.30 | 0.2.31 | exact re-pin of chain 0.1.33; no source change |

## Evidence (workbench `thoughts/shared/2026-11-22-nam-cost-row82/`, RESULT.md and `data/review/`, `data/mac/`)

- **Identity:** `build-nam-engine.sh` at `60914a4` reproduces the shipped `c1196b70...`; with this change it
  produces `2109985000455cc509f7e657f564cb70bfbbb34476bc6235bbcb1b7513efaad5` (535,300 B), the committed file
  (reviewer rebuild in a fresh clone, emsdk 3.1.74). Glue unchanged.
- **Accuracy (bounded, not exact):** arm vs 0.1.32 engine through `NamNode`, three bundled captures x chord and
  rock takes: worst residual -110.8 dB, worst peak 1.35e-5 vs bound 4.15e-5. Seven synthetic shapes pass.
  Controls: baseline vs itself and vs `-O0` exact; one-sample shift and an output-scale weight x1.001 fail.
- **Cost:** blackbox2 Chromium 159, grouped clock capped at 8 groups per callback, 5 installs per cell
  alternated: `deluxe-57` 0.677 -> 0.268 ms (chord), 0.669 -> 0.271 (rock); EVH and Princeton -57 to -59 %.
  Owner's Mac: Chrome 157 -55 %, Safari 27 -53 % on the NAM; the five-stage rig 2.31 -> 1.82 ms (Chrome) and
  2.48 -> 2.04 ms (Safari) on the chord take, rig dropouts 4 -> 0 and 14 -> 0.
- **Known regression:** 2-4 channel synthetic WaveNets are 21-118 % slower (fixed overhead); no bundled capture.
- **Gates in this clone:** see the release commit's record below.

## Gates run in the release clone (2026-11-23)

- `git apply` of the workbench patch on `60914a4`: clean (trailing-whitespace warnings inside the embedded source patch only).
- `nam-engine.wasm` sha256 `2109985000455cc509f7e657f564cb70bfbbb34476bc6235bbcb1b7513efaad5`.
- `bun install --frozen-lockfile`: exit 0.
- `bun run typecheck`: clean.
- `bun test tests/package.test.ts tests/chain tests/simulation.test.ts tests/player packages/player/tests`: 305 pass / 0 fail.
- `bun run --cwd packages/chain pack:dry-run` and `bun run --cwd packages/player pack:dry-run`: exit 0 (chain packs `nam-engine/nam-engine.wasm` 535.3 kB).
- Not run: the player browser proof (its legacy 2e-3 bound fails identically on the base at every release since 0.19.0; the owner's Mac A/B page is this release's browser evidence).
