# Release prep: core 0.19.0 / compiler 0.23.0 / runtime 0.20.0 / chain 0.1.30 / player 0.2.28 (2026-11-17, op-amp input bias and offset)

**Status: PUBLISHED (2026-11-17; see the release record below).** ~~Status: PREPARED (2026-11-17, on branch `opamp-bias-offset`; no push, no tags, no publish yet).~~
Origin main `05f8940` (the runtime 0.19.1 record) plus the law commit `af3d9c0` (workbench board
row X21) plus this versions/changelog/prep-note commit. Owner approval 2026-11-17: "go ahead".
Core 0.19.0 unchanged, not tagged; stompbox unchanged.

## What ships

| package | from | to | why |
|---|---|---|---|
| core | 0.19.0 | 0.19.0 (unchanged) | no change; not tagged |
| compiler | 0.22.0 | 0.23.0 | registry rows, lowering and three optional `ideal-opamp` stamp fields (a `Stamp` change is a minor) |
| runtime | 0.19.1 | 0.20.0 | both consoles read the new fields (`Program.h`, `ProgramJson.cpp`, `Engine.cpp`, `reference-runtime.ts`); exact compiler pin 0.23.0 |
| chain | 0.1.29 | 0.1.30 | exact re-pin (compiler 0.23.0, runtime 0.20.0) |
| player | 0.2.27 | 0.2.28 | exact re-pin (chain 0.1.30, compiler 0.23.0, runtime 0.20.0) |

## What changed

See `CHANGELOG.md` (top section) and the law commit `af3d9c0`. Spike material, the ngspice deck patch
for the workbench and the worker's logs: `docs/spikes/opamp-bias/`.

## Evidence (before push)

- Package tests in the worktree: compiler 920 / 0, runtime 643 / 0; typecheck 0 (worker).
- Kernel table: programs exported from this compiler over a clean `git archive` of artifacts
  `b9dd49ba1` (145 programs, 2 not ok: `boss-dd-3t`, `sola-sound-mki-tone-bender`, as before), and
  `generate-kernels.ts` writes **137 kernels (556 scheduled blocks, 416 below min ops 64)**, byte-identical
  to the committed `GeneratedKernels.cpp`. No regeneration needed.
- Corpus, worker run on the same extract: 25 of 147 programs move by the new fields only; two-console
  parity 137 passed / 8 failed / 2 skipped, the 8 identical to base and none a mover; Newton deadline
  no new cap hit; ngspice parity verdicts unchanged on the 25 movers with the patched deck.
- Workbench hardware ratchet (TS console via a tsconfig override to this tree): SD-1 −30.1 → −28.6 dB
  on the packet's uPC4558C; −30.8 → −30.2 on the specimen's JRC 4558D
  (workbench `packet-study/boss-sd-1-et521-5108/specimen-ic-jrc4558d-2026-11-17/RESULT.md`).
  TS-9 −30.4 → −30.5, fuzz unchanged. Accepted by the owner 2026-11-17.

## Checklist

1. Versions and exact pins bumped per the table; the release-metadata test moves with them; CHANGELOG
   heading added.
2. Local core `main` checkout NOT TOUCHED (another session's uncommitted edits).
3. Push main fast-forward only; tags one at a time in order (compiler, runtime, chain, player), each
   watched to success and confirmed on npm before the next.

## Release record (published 2026-11-17)

**Status: PUBLISHED.** Main pushed fast-forward `05f8940` -> `11a8338` (no force); four tags pushed one
at a time in order, each run watched to success and each version confirmed on npm before the next. No
reruns, no tag moves, no core tag (core unchanged).

| package | version | tag | publish run | run completed (UTC) | npm time (UTC) |
|---|---|---|---|---|---|
| compiler | 0.23.0 | `compiler-v0.23.0` | 44112908198 success | 2026-11-17T15:20:00Z | 2026-11-17T15:27:06.004Z |
| runtime | 0.20.0 | `runtime-v0.20.0` | 44114523651 success | 2026-11-17T15:32:19Z | 2026-11-17T15:34:20.637Z |
| chain | 0.1.30 | `chain-v0.1.30` | 44115928111 success | 2026-11-17T15:36:55Z | 2026-11-17T15:38:07.683Z |
| player | 0.2.28 | `player-v0.2.28` | 44116645659 success | 2026-11-17T15:40:47Z | 2026-11-17T15:43:48.991Z |

`npm view` dist-tags latest: compiler 0.23.0, runtime 0.20.0, chain 0.1.30, player 0.2.28. Published
`dist/wasm/v2_dsp.wasm` (from the `npm pack` tarball) sha256 `87117323c46ef11d314ea5dfd0e58075d2168eecc5fe7c34f5a066f5cb05f737`,
1,600,042 bytes; the workbench's two wasm copies hash the same after the pin.

Workbench on the published pair (pin bump, board row X21): catalogs regenerated (25 packet entries gain
the bias fields; amp catalog unchanged); typecheck 0; workbench tests 32/0 (120324 expect calls); wasm
parity default 10/10 and the movers `boss-sd-1`, `ibanez-ts808`, `boss-oc-2`, `vemuram-jan-ray`,
`boss-ge-7`, `jhs-morning-glory` PASS; `--mutate` on `boss-sd-1` caught (r = 0.964967). Hardware ratchet
(self-check passed, not updated): SD-1 −28.6 (banked −30.1, +1.6), TS-9 −30.5 (−30.4, −0.1), fuzz −10.9
(0.0), identical to the pre-publish run on the branch.
