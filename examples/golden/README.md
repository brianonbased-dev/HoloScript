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

## `repeat.holo`: said once and made many times

Copy `n` is turned `(n - 1) x turn` about the middle and then moved `(n - 1) x move`: `x = r cos`, `z = -r sin`, as a
turn to the left seen from above. In a repeat inside another the inner number comes first.

| | | Paper | Run | May be off by |
|---|---|---|---|---|
| R1 | 8 posts, 45° apart, at 1.5 m. Post 2, 4 and 7 | (1.0607, -1.0607), (-1.0607, -1.0607), (0, 1.5) | the same | 0.5 mm |
| | each leans 20° outwards. The way its top points, post 2 and 7 | (0.2418, 0.9397, -0.2418), (0, 0.9397, 0.3420) | the same | 0.0005 |
| R2 | 12 treads, 30° and 0.2 m apart. Tread 4, 8 and 12 | (0, 0.7, -0.5), (-0.433, 1.5, 0.25), (0.433, 2.3, 0.25) | the same | 0.5 mm |
| R3 | a grid of 3 by 2: "Pin 2 3" | (-2, 0.05, -2.5) | the same | 0.5 mm |
| R4 | how many of each | 1, 8, 12, 6, 3 | the same | none |
| R5 | balls let go 0.5, 1 and 1.5 m up: the third after half a second | 0.327 m high | 0.327 m | 2% |
| | and after 3 s all lie on the slab | 0.04 m | the same | 5 mm |

## `cut.holo`: holes

| | | Sum | Paper | Run | May be off by |
|---|---|---|---|---|---|
| C1 | a ball of 5 cm over a hole of 6 cm | it goes through and lies on the slab | 0.025 m | 0.0245 m | 1 mm |
| C2 | a ball of 7 cm over the same hole | `√(3.5² - 3²) = 1.8 cm` over the plate | 0.328 m | 0.328 m | 1 mm |
| C3 | a marble in a cup with a floor of 1 cm | floor and half the marble | 0.020 m | 0.0196 m | 1 mm |
| C4 | the plate and the cup, in steel | what is left, times 7850 | 5.836, 1.227 kg | 5.839, 1.219 kg | 1%, 2% |
| C5 | ice with a hole of 2 cm through its 4 | `(48/120) / (64/96) = 0.6` times as long | 0.897 h | 0.900 h | 2% |

A round thing is drawn with 32 flat sides, which takes 0.6% off it. Things may rest 0.5 mm in each other.

## `temperature.holo`: a hot ball and a cold one in a dry room

Air and light take `5 + 0.9σ(Ta² + Ts²)(Ta + Ts)` from each square metre and degree, added up in steps of 0.05 s.
Two blocks that touch even out at `2G/C`, with `G = A / (0.1/50 + 1/2000)`, and the air does the rest.

| | | Paper | Run | May be off by |
|---|---|---|---|---|
| T1 | a steel ball of 4 cm and 100 °C is at 60 | 24.97 min | 24.87 min | 1% |
| T2 | and at 30 | 80.14 min | 79.78 min | 1% |
| T3 | one of 8 cm is at 60 | 49.93 min | 49.72 min | 1% |
| T4 | in air of 0 °C the small one is at 50 | 26.66 min | 26.55 min | 1% |
| T5 | one of -60 °C is at 0 | 65.02 min | 64.73 min | 1% |
| T6 | blocks of 10 cm, 60 and -20 °C: half as far apart | 5.22 min | 5.17 min | 2% |
| | and they meet at | 20 °C | the same | 0.5 °C |
| T8 | blocks of 2 cm: the same | 23.46 s | 23.40 s | 1% |
| T7 | one that nothing is said of | 20 °C | the same | 0.05 °C |

**What it found.** T6 was 6% ahead of the paper at first. To see whether things touch the program takes each side to be
2.5 mm further out, and it reckoned the heat with that size too: 6% too much between blocks of 10 cm, and 41% between
blocks of 2 cm. That is mended, and T8 was added for it.
What is left in T6 is that the program lets the air at the sides that touch as well, which on paper gives 5.16.

## `round.holo`: round things on a hot plate

The plate stays at 100 °C and the air at 20 °C. A ball rests on one tiny spot, and most of its heat goes through the thin
wedge of air round that. The paper has the ball in 120,000 pieces, with the spot as wide as Hertz has it. The program has a
short rule for that, and is not given the paper's numbers.

| | | Paper | Run | Before | May be off by |
|---|---|---|---|---|---|
| R1 | a copper ball of 4 cm is at 60 °C | after 11.38 min | 11.27 min | 1.07 min | 3% |
| | and ends at | 76.6 °C | 76.6 °C | 96.1 °C | 3% of what it rose |
| R2 | one of steel is at 40 °C | after 25.94 min | 25.95 min | 0.80 min | 3% |
| | and ends at | 50.1 °C | 50.0 °C | 93.9 °C | 3% |
| R3 | one of glass is at 30 °C | after 19.36 min | 20.68 min | 5.07 min | 9% |
| | and ends at | 35.1 °C | 34.5 °C | 50.7 °C | 5% |
| R4 | a steel cube of 4 cm lies flat and is at 60 °C | after 1.65 min | 1.65 min | 1.65 min | 1% |
| | and ends at | 94.95 °C | 94.77 °C | 94.77 °C | 1% |

**What it found.** A ball used to touch with a patch 5 mm deep, and its own size was taken 2.5 mm too big, so that it also
touched what was up to 10 mm off. Between 10 and 65 times too much heat went into metal balls on paper; into glass and fruit
of 2 to 20 cm between 0.3 and 5 times as much as should.

**What is a guess or not there.** That air fills a gap of 13 micrometres even where things touch is the house's 2000 watts
read backwards. Real metal is rougher or smoother than that, and bare metal passes more. Only what is one plain ball is
taken to be round: a strawberry, a lying cylinder and the inside of a bowl still touch as boxes do. What presses on a ball
from above does not count. None of this was checked against a real ball.

## `humidity.holo`: a cold ball in damp air

While the ball is colder than the dew point the air leaves dew on it, and that warms it: `5/66 W/m²` for each pascal.

| | | Dew point | Paper, from 2 to 15 °C | Run | May be off by |
|---|---|---|---|---|---|
| H1 | 90% | 18.3 °C | 33.62 min | 33.48 min | 1% |
| H2 | 50% | 9.3 °C | 53.09 min | 52.87 min | 1% |
| H3 | 30% | 1.9 °C, so none | 55.40 min | 55.17 min | 1% |
| H4 | dry | | 55.40 min | 55.17 min | 1% |

The dew itself is not kept: it does not wet the ball and does not dry from it. What `humidity` does to what is wet stands
under `drying.holo`, and to mould under `mould.holo`.

**Each of the 56 answers in these four (`repeat`, `cut`, `temperature`, `humidity`) was changed, one at a time, and each turned its own test red.**

## `fruit.holo`: apples and strawberries left alone at 20 °C

No two are alike, so the paper answers for the middle one of its kind, and the run takes the middle one of 396. Chance
alone puts that off by some 2 to 6%. How many times as much or as long is asked of one and the same fruit, and is exact.

Water goes through the skin at `skin x pascals between the juice and the air`, and a ball has `3/(radius x density)` of skin
to the kilogram. Browning and the glue halve again and again. An apple's gas grows from 0.05 to 1 millionth in the days it
waits, then to 200, and its glue goes 30 times as slowly without it. 0.45 of that stays.

| | | Paper | Run | May be off by |
|---|---|---|---|---|
| F1 | an apple of 8 cm in air of 50%: lost in ten days | 2.246% of its weight | 2.218% | 5% |
| F2 | a strawberry of 3 cm: lost in a day | 4.146% | 4.250% | 5% |
| F3 | the apple in air of 80% loses | 0.3846 times as much | 0.3843 | 2% |
| F4 | one twice as wide | 0.5034 times as much | 0.5031 | 2% |
| F5 | at 5 °C | 0.2246 times as much | 0.2244 | 2% |
| B1 | a cut apple: how brown after 2 h and after 6 h | 0.5 and 0.875 | 0.498 and 0.874 | 8%, 5% |
| B2 | at 10 °C | twice as long | the same | 1% |
| | at -5 °C | never | not in 5 days | |
| S1 | a strawberry's glue after 9 and 18 days | 0.5 and 0.25 | 0.515 and 0.265 | 8%, 16% |
| A1 | an apple's gas takes hold | after 9 days | between 8 and 10 | 1 day |
| A2 | its glue is at 0.6, by 6001 apples drawn on paper | after 43.45 days | 0.590 after 43.5 | 4% |
| A3 | gas 8 cm from a ripe apple, `Q/4πD x (1/0.08 - 1/0.3)` | 0.2684 millionths | 0.2647 | 2% |

A3 is 1.4% under, as a drawn ball is that much smaller than a round one.

**Each of the 15 answers here was changed, one at a time, and each turned its own test red.**

**What is a guess or the house's own** here stands in `docs/proposals/fruit.md` and `decay.md`.

## What the scenes are compiled to

The same test keeps what nineteen scenes are compiled to, in `src/__tests__/golden/`. If one changes,
look at what changed before you take it. `npx vitest run src/__tests__/golden.test.ts -u` takes it.

## Still without a golden example

Mould that spreads, a strawberry that spoils sooner in an apple's gas, bruises, rot that eats wood, threads and beetles
have tests of their own, but no scene file with answers worked out on paper first. Another AI family, Gemini, worked out the
slopes anew and agreed on 2027-01-01. Nobody has checked the other sums yet. None of these checks the program against real ice, wood or fruit.
