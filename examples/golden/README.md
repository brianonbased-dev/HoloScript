# Golden examples: things you can touch

A golden example is a small scene whose answer was worked out on paper first. The program has to match the paper,
not the other way round. `packages/r3f-renderer/src/__tests__/golden.test.ts` reads the scene from its file,
compiles it and lets it go, as Studio does.

After any change to the language, the physics or what things are made of, run it:

```
cd packages/r3f-renderer && npx vitest run src/__tests__/golden.test.ts
```

## `slopes.holo`, after half a second

`g` is 9.81 m/s². The physics starts half a step late, so `t` is 0.4972 s.

| | | Sum | Paper | Run | May be off by |
|---|---|---|---|---|---|
| P2 | An apple falls | `g t² / 2` | 1.213 m | 1.213 m | 1% |
| P3 | Wood on a wooden slope of 20° | `tan 20° = 0.36`, less than 0.5 | stays | 0.0000 m | 0.5 mm |
| P4 | Wood on a wooden slope of 35° | `g (sin 35° - 0.5 cos 35°) t² / 2` | 0.199 m | 0.199 m | 1% |
| P5 | An apple rolls down 20° | `5/7 g sin 20°`, less what rolling loses | 0.237 m | 0.238 m | 1% |
| P6 | An apple slips on ice at 30° | `g (sin 30° - 0.05 cos 30°)`, less the same | 0.478 m | 0.480 m | 1% |

**What is a guess.** How well each thing grips (wood 0.5, apple 0.4, ice 0.05) is the house's own number. So is what
rolling loses: 0.35 m/s² and 0.4 of its speed each second. With nothing lost, the apple in P5 would go 0.296 m.

**What it found.** At first the run was 2.5% ahead of the paper in P5 and P6. What rolling loses was taken off the way
sideways and not off the way down. That is mended.

**What this does not show.** The sums check that the program does what these numbers ask for. They do not check the
numbers against real fruit. Blocks never tip over here, and these two would not in life either: they are as wide as
they are high, and tip only past 45°.

## `melting.holo`: how long a cube of ice lasts

Still air takes 5 W/m² for each degree, and light goes to and fro: together 9.64 for ice in a room of 20 °C. The air
also leaves dew on ice, which warms it, or dries it, which cools it: 5/66 W/m² for each pascal between them. All this,
`q`, melts 917 kg/m³ that take 334,000 J/kg. A cube that melts alike on every side is gone after `917 x 334000 x width / 2q`,
and after the share `x` of that time `(1 - x)³` is left.

| | | `q`, W/m² | Half left, paper | Run | A thousandth left, paper | Run |
|---|---|---|---|---|---|---|
| M1 | as written | 234.8 | 1.495 h | 1.500 h | 6.521 h | 6.450 h |
| M2 | twice as wide | 234.8 | 2.989 h | 2.983 h | 13.042 h | 12.967 h |
| M3 | a room of 10 °C | 94.1 | 3.731 h | 3.717 h | 16.278 h | 16.083 h |
| M4 | dry air | 146.5 | 2.396 h | 2.383 h | 10.454 h | 10.333 h |
| M5 | a room of -5 °C | | never | never | never | never |

They may be off by 2%. The run is some 1% ahead, as the ice is made smaller in steps of a hundredth. The last crumb, under
4 mm, goes sooner than on paper: all is gone after 7.02 h and not 7.25 h.

## `drying.holo`: a soaked board, and a wet steel ball

Inside wood water moves by `1.5e-11 m²/s x π² x (1/a² + 1/b² + 1/c²)`, and the air takes it from the side as it takes heat.

| | | Paper | Run | May be off by |
|---|---|---|---|---|
| D1 | 2 cm thick: from a quarter of its weight in water to an eighth | 21.67 days | 21.83 days | 2% |
| D2 | 4 cm thick | 83.04 days | 83.33 days | 2% |
| D3 | the ball, in air of 50%: as cold as it gets, and when it is dry | 15.52 °C, 86.3 min | 15.52 °C, 86.3 min | 0.1 °C, 1% |
| D4 | in dry air | 10.37 °C, 38.6 min | 10.40 °C, 38.7 min | the same |
| D5 | in air of 80% | 18.28 °C, 230.4 min | 18.28 °C, 230.2 min | the same |

The ball is as cold as it gets where what the air and light bring is what drying takes, which is how a wet-bulb
thermometer works. My first sum for the minutes (91.4, 43.3, 235.7) left out that the ball starts warm and dries faster
while it cools. The run showed that; the sum was mended and not the program.

## `mould.holo`: when mould comes on a dry beam

Mould waits 14.2 days in the middle at 20 °C and 100%, twice as short for each 10 °C, and `humidity^12.72` times as fast.
Each beam has a wait of its own: two in three are within 1.5 times of the middle.

| | | Paper | Run | May be off by |
|---|---|---|---|---|
| G1 | the middle one of 99 beams, at 95% | 27.27 days | 29.75 days | 15% |
| | two in three are within | 1.5 times | 1.56 times | 15% |
| G2 | 30 °C | 0.5 times as long | 0.505 | 2% |
| G3 | 85% | 4.116 times as long | 4.113 | 2% |
| G4 | 75%, or frost | never | not in 1000 days | |

99 draws are off by 5% in two of three tries, and by 10% in one of twenty. That is why G1 may be off by more.

**What is a guess or the house's own** in these three stands in `docs/proposals/decay.md`, `air.md` and `wet.md`.

## What the scenes are compiled to

The same test keeps what thirteen scenes are compiled to, in `src/__tests__/golden/`. If one changes,
look at what changed before you take it. `npx vitest run src/__tests__/golden.test.ts -u` takes it.

## Still without a golden example

Fruit drying out, browning, softening and the ripening gas, mould that spreads, rot that eats wood, threads and beetles
have tests of their own, but no scene file with answers worked out on paper first. No other AI family has checked the sums
above yet. None of these checks the program against a real cube of ice, board or beam.
