# Heat: things have a temperature, and it changes them

Status: **part 1 is in**, 2026-12-30 (temperature, touching, air, glow: #807, and a flame that keeps its colour: #837). **Melting is in** too, same day (#841): ice, gold and copper. **Boiling and burning are built** and wait for a review and a yes. Decay is not built. Wind and a lid have [a plan of their own](./air.md).

```holo
composition "Breakfast" {
  environment { skybox: "day" temperature: 20 clock: 60 }
  object "Stove" { geometry: "box" material: "steel" temperature: 400 stays_at: true }
  object "Pan"   { geometry: "cylinder" material: "steel" on_top_of: "Stove"
    object "Handle" { geometry: "box" material: "wood" position: [0.3, 0, 0] }
  }
  object "Ice"   { geometry: "box" scale: [0.03, 0.03, 0.03] material: "ice" on_top_of: "Pan" temperature: -5 }
}
```

The pan gets hot and its wooden handle stays cool for a good while. The ice warms to 0 °C, stays there while it melts, and leaves a wet patch no wider than the pan.

## The three words

| Word | Means | When it is not said |
| --- | --- | --- |
| `temperature: 90` | How warm it is when the scene opens, in °C. On `environment`, the air. | As warm as the air, and the air is 20 |
| `stays_at: true` | It keeps that temperature, as a stove or a fire does. | It warms and cools |
| `clock: 60` | Heat goes this many times faster than real life. Falling does not. | 1, as in real life |

`temperature` is already in some examples, for a sensor, a lamp's colour and an AI's setting. Those are other blocks, and stay as they are. On an object of its own it is how warm that object is.

## What happens

1. **Touching.** Two things that touch even out. Copper passes heat on fast, wood hardly.
2. **Air.** Everything goes slowly towards the temperature of the air.
3. **Glow.** Steel shows a dull red from about 500 °C and brighter above, as real steel does. Only a thing with a `material` does. A flame has none, so it keeps the colour it was given, a blue one too, and still heats what it touches.
4. **Melting.** Ice melts at 0 °C, gold at 1,064 °C and copper at 1,085 °C. A melting thing gets no warmer, however hot the stove, until all of it has melted. It shrinks on its foot and leaves a pool 3 mm deep; what does not fit on the thing under it has run off. What lies on it comes down with it. An animation that moves it or changes its size makes it no less melted. With `stays_at: true` a thing never melts, however hot it is.
5. **Boiling.** `material: "water"` stays at 100 °C while it takes heat in, and its level falls until it is gone. Steam rises over it for as long as it boils. The pool that ice leaves does the same on something hot enough.
6. **Burning.** Wood gets black from 250 °C, for good, and burns from 350 °C. Some goes from every side, so a stick gets thin and stays long. It keeps itself hot, its flames heat what is in them, and wood in them catches fire. Its side has a warmth of its own, apart from its middle: a log catches within a minute or two while it is still cool inside. Cooled below 350 °C it goes out. So **one thick log that is cold inside goes out by itself, and three side by side burn on**, as in a hearth. Nobody told it to: it follows from the heat. With `stays_at: true` it is a fire that lasts and is not used up.
7. **Near and not touching.** What is hot warms what is near it by its light, less from further off and far more when it is hotter; a fire does too.
8. **Still to come.** Glass and butter go soft over a range of temperatures and do not melt all at once.

| | Melts at | A kilo takes | The liquid weighs |
| --- | --- | --- | --- |
| Ice | 0 °C | 334 kJ | 1,000 kg/m³ |
| Gold | 1,064 °C | 64 kJ (sources say 63 to 67) | 17,300 kg/m³ |
| Copper | 1,085 °C | 206 kJ (most sources; two say less) | 8,020 kg/m³ |

Water boils at 100 °C and takes 2,256 kJ a kilo, as a search of reference tables gave it ([one of them](https://www.engineeringtoolbox.com/water-properties-d_1573.html); the pages themselves were not opened). A kilo takes about 4,186 J for each degree before that. Water stirs itself, so heat is not held up on its way in: 2,000 W a square metre and degree is taken for all of it. That is a guess between still warm water (hundreds) and a hard boil (thousands), and no source was found for it, so how soon a pot boils can be out by several times. How much goes for the heat it gets is not a guess.

Wood catches fire from a flame at about 350 to 390 °C on its surface, by a study of four woods found in a search ([where it was found](https://publications.iafss.org/publications/aofst/1/380/view)). That 0.65 mm a minute goes from each side is the usual figure for building with softwood, from memory: a search did not confirm it. So a stick of 2 cm burns for about 15 minutes. Of a fire's heat a quarter goes out as light: 0.32 and 0.17 were measured in burning plants and grass, says a search ([one](https://nvlpubs.nist.gov/nistpubs/TechnicalNotes/NIST.TN.2314.pdf), [two](https://www.fs.usda.gov/nrs/pubs/jrnl/2012/nrs_2012_kremens_001.pdf)). A kilo of wood gives 12.5 MJ, as one study of pine and spruce had it. How much of the light something gets goes by how wide it looks from the middle of the fire. Two numbers are guesses, and say how lively a fire is: its own flames give back 12 kW a square metre, enough for small wood to stay alight, and a side in a flame of 800 °C takes 50 W a square metre for each degree.

The heats of melting were compared across several reference tables. The weights of the liquids are textbook figures from memory, and nobody has looked them up yet; they decide only how wide the pool is.

What each stuff does comes from its real numbers, in the one table that already has its weight and bounce. No scene has to say them.

Checked against one real test, not tuned to it: cubes of 1 inch on plates at about 22 °C took about 72 minutes on average, some 13 minutes less on metal than on plastic ([a student's experiment](https://pages.cs.wisc.edu/~zhaot/stat424-final-project.pdf), read through a search summary; its plates are not described to us). Here, on a plate of 25 cm by 1 cm, it is 38 minutes on steel and 151 on plastic. So metal is ahead as it should be, and the time can be out by about two times.

## Why a clock is needed

Worked out from textbook numbers, not measured in a build:

| | In real life |
| --- | --- |
| An ice cube of 3 cm, in a room of 20 °C, on air alone | about 6 and a half hours; dew and moving air make a real one faster |
| A 5 cm steel cube cooling two thirds of the way in still air | about 50 minutes |
| A litre of water from 20 °C to boiling, on 2 kW with none lost | about 3 minutes |

True, and dull to watch. With `clock: 60` an hour goes by in a minute, and everything still happens in the right order.

## How it would be worked out

One temperature for each thing or part, and heat going between those that touch. That is fair for metal, stone, glass and ice at the sizes people make. It is not for a thick log or a loaf, where the outside is hot long before the middle: there the thing is too even. The house has a finer way (`ThermalSolver`, a grid inside one thing). It is not used here: it knows no melting, and Harbor's desk found on 2026-12-27 that a side nobody has described stays cold for ever and drains the rest. That wants curing before anything leans on it.

As built, 200 things with one of them hot take 1 ms, ten times a second, on a computer. Things that can burn cost more: 20 burning logs about 1 ms, 200 of them some 20, and a scene that says no temperature next to nothing. A phone has not been measured.

## Size and order

In three parts, each of use alone. The guess was 200 lines for all three; part 1 alone came to 234, about 30 of them numbers in the table, and melting to 170 more. So the guess was too low.

1. Temperature, touching, air and glow, with `stays_at` and `clock`.
2. Ice and metals melt (in); then water steams and boils down (built); then glass and butter go soft.
3. Wood chars and burns (built).

**Decay branches from melting** (Joseph, 2026-12-30). An apple rotting, iron rusting and ice melting are the same kind of thing: something is used up little by little, how much is left is kept, it looks different as it goes, and it leaves something behind. What they share is only that count of what is left. What drives each is kept apart, so that one is never taken for another (Joseph, same day):

| | Melting | Drying | Rotting | Rusting |
| --- | --- | --- | --- | --- |
| Warmth | drives it, at one temperature | faster | faster, then stops when too hot or frozen | faster |
| Humidity of the air | dew on cold ice adds heat | slower | needs damp | needs damp |
| Wind | faster | faster | dries it, so slower | little |
| Oxygen | none | none | decides which kind of rot | needs it |
| Salt | melts ice below 0 °C | little | slower | faster |
| Time alone | nothing | nothing | nothing | nothing |

That table says which way each goes, from general knowledge; no rate in it is measured yet. Each cause is to be a number of its own, and a test for each has to change that one alone. `humidity` would be a new word on `environment`, beside `temperature`, so it waits for a yes, as do the others. Until then the air here is still and dry, and the trial says so. Decay also needs real rates for each stuff, and what rots (fruit, leaves) is not in the table. It gets a proposal of its own before anything is built.

Tests take what is expected from the physics: heat is neither made nor lost between two things, ice needs 334 kJ a kilo to melt, and copper is ahead of wood. A build with any of these broken has to fail.

## What Remains After This Plan

- Butter, wax and chocolate are not in the table: no measured numbers for butter were found that could be trusted, and none were made up. Steel and stone do not melt.
- What has melted does not freeze again, nor does water. An ice cube in a warm room gets no water or dew from the air, so real ones go faster.
- Water boils at 100 °C however high up the scene is, and with salt in it or not. Below that it does not dry up: that goes by how damp the air is, and waits for `humidity`. An open pot in real life loses heat that way too, so it takes longer to boil than here. The steam is a look: it warms nothing, and there is as much of it over a simmer as over a hard boil.
- Water does not flow or fill a cup, and molten metal does not run. That is the next step, and a harder one.
- Whether a log lives or dies hangs on the two guesses above. That one dies and three live was seen with the numbers as they were first set, and no real hearth was measured. A log said to be 400 °C is so all through, and burns on alone.
- Only by a flame or by light does a side catch before its middle: wood lying on a hot stove warms as a whole, and too slowly. Black wood does not keep heat off, nothing smoulders, and there is no smoke and no ash: what has burned is gone.
- Fire does not run along a thing: it is alight all over or not at all.
- A fire here always has air enough, and wood is always dry. Only `wood` burns: cloth, foam, rubber and plastic would in real life, and do not here.
- Flames are a look. No more than 16 things show them at once, and as many show steam; more than that still burn and boil.
- Nothing swells, cracks or bends from heat, and hot air does not rise.
- Nothing gives shade: a fire warms what is behind a wall as if the wall were not there. What touches a stove gets its heat by touching alone, which for metal and ice misses 1 to 2 in a hundred and for plastic much more. A flame that is said to be of no material heats only what it touches.
- Nobody is hurt by heat, and nothing here is fit for cooking safely or for engineering.
- Other targets (Unity, Unreal, Quest) would not follow the words, and would have to say so.
- Whether the house AI writes the words well is not known until it is tried.

## Settled

- **`clock`** is 1 unless said, because that is true (Joseph, 2026-12-28).
- **`stays_at: true`** keeps its name (Harbor's desk, 2026-12-28). Written as `stays_at: 400` it does nothing, and whatever reads the scene warns and says what to write (`HS1014`). The scene still opens.
