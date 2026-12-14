# Pump as clock driver into a diode/capacitor multiplier

## Gap
A charge pump (ICL7660 family) with its inverted output unused, CAP+ clocking a Cockcroft-Walton
ladder, compiled open (`charge-pump-no-input`: the supply node has no declared voltage because it
sits behind a series resistor, and the doubler shape did not match). The ladder had no source, so
the stages it feeds sat at 0 V.

## Recognised (typed evidence only: device kinds, terminal roles, connectivity, registry)
In `pumpDerivation`, only when the family's registry entry prints a doubler output impedance, the
pump's inverted output is touched by nothing else, and `pumpDoublerShape` did not match:
1. CAP+ node: not ground, not the input; touched by the pump and capacitors only. Each capacitor's
   far node is a clock node. At least two.
2. From the pump's input node, one forward diode leaves each node (anode to cathode; no LED, no
   zener; each has a resolved forward drop). The chain alternates clock node, storage node (has a
   capacitor to ground, no clock capacitor), clock node, ... and uses every clock node.
3. It ends on a storage node touched by something besides its own diode and capacitor: the output.
4. The output node is not already declared (else the pump is `backed`).

## Voltage
`V_out = V + N*V - sum(Vf)`: V the pump's supply, N the clock nodes found, six diodes for N = 3.
Each stage adds one clock swing (0..V at CAP+) and costs two diodes. Vf comes from the diode's own
registry law at the datasheet doubler's 10 mA (`nominalDiodeDropVolts`), not a literal. Source
resistance is the registry's printed doubler impedance (60 ohm, Renesas FN3179 p10). The supply V
is the declared voltage, one diode below a rail (rule A), or, for this topology only, one series
resistor below a declared positive rail (rail voltage used as is; the I*R drop is load-dependent).

## Not modelled
The ladder's own output impedance (about N-dependent multiples of 1/(f*C)): the registry has no
oscillator frequency. So the rail is a light-load figure and over-reads a loaded build. Families
with no printed doubler impedance (MAX1044, LT1054, TC1044S) get no rule.
