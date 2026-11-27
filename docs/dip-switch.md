# DIP switch (1 to 12 ways)

Phase 2 of the DIP-switch work (the board footprint was phase 1, in the website repo: `docs/board-editor.md`
"DIP switches"). This is the model: what a DIP switch is in a `.vdsp`, what core validates, and what the panel
reads. The schematic symbol is phase 3 (the website editor's), and the per-way controls are phase 4 (below).

## What it is

A DIP switch is **one `switch` component** whose terminals are the package's pins, `1` to `2N`, and which
**declares N devices**, each a two-terminal `switch`, one per way. Way k joins pin k and pin 2N+1-k, where the two
rows of a DIP package put them: pins 1 to N down one row, N+1 to 2N back up the other, so pin k stands across from
pin 2N+1-k. It is the package-of-devices construct of `device-construct-design.md`, with N copies of one device
kind.

```yaml
- id: SW1
  kind: switch
  sourceTypeName: Circuit.Switch
  terminals: ["1", "2", "3", "4"]        # each with a position, as any terminal
  devices:
    - { id: way1, kind: switch, terminals: ["1", "4"] }
    - { id: way2, kind: switch, terminals: ["2", "3"] }
  properties:
    SwitchKind: dip
    Ways: 2
```

- `SwitchKind: dip` says what it is. `dip`, `DIP switch`, `dip-switch`, `dip_switch` and `dipswitch` all read as
  one (case, spaces, hyphens and underscores ignored; a whole-value match, so `dipole` is not).
- `Ways` is a whole number from 1 to 12 (KiCad's `SW_DIP_SPSTx01` to `x12`; CTS 206 and 208 are 6 and 8 ways).
- The terminals are named `1` to `2N`.
- `dipSwitchDevices(ways)` writes the `devices` list; `dipSwitchTerminalNames(ways)` the pins;
  `dipSwitchWayPins(ways, way)` a way's two pins.

## Why the ways are declared

A `switch` of 2N terminals that declares no devices is read as one selector: one pole, 2N-1 throws. For a DIP
switch that compiles into a circuit no switch position can match, and it does so silently. So **the ways are
declared, not inferred**, and a component that says `SwitchKind: dip` without them is an error
(`dip-switch-devices-invalid`). With them the compiler needs no change: it reads them as N independent
two-terminal switch devices, `SW1.way1` to `SW1.wayN`, each on the nodes of its two pins
(`packages/compiler/tests/dip-switch.test.ts`).

## What core validates

`validateDipSwitch(component)`, called from `validateDocument`; empty for anything that does not state
`SwitchKind: dip`. All three are errors:

| code | when |
|---|---|
| `dip-switch-ways-invalid` | `Ways` is missing, or not a whole number from 1 to 12 (never repaired into range) |
| `dip-switch-terminals-invalid` | the terminals are not exactly `1` to `2N` |
| `dip-switch-devices-invalid` | the devices are not `way1` to `wayN`, each a `switch` over pin k and pin 2N+1-k |
| `dip-switch-closed-invalid` | `ClosedWays` lists something that is not a way: not a whole number from 1 to N |

## The panel

`extractPanel` reads a DIP switch as one `SwitchControl` with `switchKind: "dip"`, `ways: N`, `poles: N` and
`positions: 2`: N independent on/off poles. A `Ways` that is out of range does not throw there (validation reports
it); the pin count stands in, two pins to a way, held at 12. Every other switch kind has no `ways`.

## The controls: one on/off per way

Each way is its own control. The compiler names a way's control for the way's address, `SW1.way2`, which is also the id of
the device it drives: a declared control with that id (or label) is used, and when the document declares none the compiler
makes one, as it does for any switch no declared control names. So an N-way switch has N controls, two positions each, and
**none for the package as a whole**. (A ganged part states one control for all its devices, which is why this is DIP's own rule:
the ways are independent.) A way whose two pins are on one node is a fixed bridge and gets none.

Where a way rests is the part's own property, `ClosedWays`: the closed way numbers, comma separated.

```yaml
properties: { SwitchKind: dip, Ways: 4, ClosedWays: "2,3" }   # ways 2 and 3 rest closed, 1 and 4 open
```

Absent or empty means every way rests open: a DIP switch is a configuration switch, so its rest state is stated or open, never
guessed from where it sits in the circuit (the guess other unpositioned switches get). `dipSwitchClosedWays(component, ways)`
reads it, and an entry that is not a way is reported by validation, not repaired.

Why a part property and not the control's `defaultPosition`: that is the panel's claim about where a control ships, and a
library that does not carry it back (core's own interchange parse until the fix for it is released) loses the rest state of every
switch on each save. When a panel declares a `defaultPosition` for a way, it wins and the compiler warns
(`control-position-disagrees`) if it differs from `ClosedWays`.

A document that wants the ways off the player's panel puts their controls in a group with `role: hidden`; the website editor
does so by default.

## What it does not do yet

- **Panel extraction.** `extractPanel` still reads a DIP switch as one `SwitchControl` (`ways: N`, `poles: N`), not as N controls.
- **A schematic symbol in core's preview.** Core's own symbol preview (`preview/symbols`) still draws any switch it does not know as
  an SPST. The symbol that matters, N stacked SPST rows in one box (pins 1 to N down the left, 2N to N+1 down the right), is the
  website editor's (phase 3, `docs/editor.md` there, `chart-model.ts` `drawDipSwitch`), which reads the same `SwitchKind` and pin
  pairs and writes the `devices` list itself until it has this release.
- **Release.** The website pins `@vessel-dsp/core` from npm; this lands in the repo first and reaches the website
  with the next core release.

## The board

The board footprint reads the same two facts (`SwitchKind` and the terminal count) and the same pin pairs:
`tools/vero/vero_format.py` `is_dip_switch` and `packages/board` `isDipSwitch` in the website repo. A DIP switch is a
`dip<2N>` part with `package=dipsw` there, body 9.78 mm x (2.54 N + 2.18) mm.
