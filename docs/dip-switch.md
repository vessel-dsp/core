# DIP switch (1 to 12 ways)

Phase 2 of the DIP-switch work (the board footprint was phase 1, in the website repo: `docs/board-editor.md`
"DIP switches"). This is the model: what a DIP switch is in a `.vdsp`, what core validates, and what the panel
reads. The schematic symbol (phase 3) and the per-way panel controls (phase 4) are not built.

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

## The panel

`extractPanel` reads a DIP switch as one `SwitchControl` with `switchKind: "dip"`, `ways: N`, `poles: N` and
`positions: 2`: N independent on/off poles. A `Ways` that is out of range does not throw there (validation reports
it); the pin count stands in, two pins to a way, held at 12. Every other switch kind has no `ways`.

## What it does not do yet

- **One control per way.** The compiler binds a switch component's control to its first device only (a ganged
  package states one control), so until phase 4 only `way1` of a DIP switch is adjustable and ways 2 to N rest
  open (position 0, the switch default). Phase 4 gives each way its own on/off control, probably in an internal
  group, and the rest state each way takes from the document.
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
