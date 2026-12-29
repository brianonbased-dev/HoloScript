# Heat: things have a temperature, and it changes them

Status: **part 1 is a private trial**, 2026-12-28 (temperature, touching, air, glow). Joseph said yes to building it on one machine, with a clock of 1 unless said. Parts 2 and 3, where things melt, boil and burn, are not built. Landing it needs a yes of its own. It stands on `material` deciding how a thing falls (private trial, same day).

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

The pan gets hot and its wooden handle stays cool for a good while. The ice warms; it melts only once part 2 is built.

## The three words

| Word | Means | When it is not said |
| --- | --- | --- |
| `temperature: 90` | How warm it is when the scene opens, in °C. On `environment`, the air. | As warm as the air, and the air is 20 |
| `stays_at: true` | It keeps that temperature, as a stove or a fire does. | It warms and cools |
| `clock: 60` | Heat goes this many times faster than real life. Falling does not. | 1, as in real life |

`temperature` is already in some examples, for a sensor, a lamp's colour and an AI's setting. Those are other blocks, and stay as they are. On an object of its own it does nothing today.

## What happens

1. **Touching.** Two things that touch even out. Copper passes heat on fast, wood hardly.
2. **Air.** Everything goes slowly towards the temperature of the air.
3. **Glow.** Steel shows a dull red from about 500 °C and brighter above, as real steel does. Only a thing with a `material` does. A flame has none, so it keeps the colour it was given, a blue one too, and still heats what it touches.
4. **Change.** At its own temperature ice melts: it shrinks while it takes in heat, and leaves a wet patch. Wood that gets hot enough chars, burns, gives heat of its own and is used up. Water steams near 100 °C and boils down. Gold and copper melt near 1,064 °C and 1,085 °C; glass goes soft and does not melt all at once.

What each stuff does comes from its real numbers, in the one table that already has its weight and bounce. No scene has to say them.

## Why a clock is needed

Worked out from textbook numbers, not measured in a build:

| | In real life |
| --- | --- |
| An ice cube of 3 cm, in a room of 20 °C, on air alone | about 2 hours |
| A 5 cm steel cube cooling two thirds of the way in still air | about 50 minutes |
| A litre of water from 20 °C to boiling, on 2 kW with none lost | about 3 minutes |

True, and dull to watch. With `clock: 60` an hour goes by in a minute, and everything still happens in the right order.

## How it would be worked out

One temperature for each thing or part, and heat going between those that touch. That is fair for metal, stone, glass and ice at the sizes people make. It is not for a thick log or a loaf, where the outside is hot long before the middle: there the thing is too even. The house has a finer way (`ThermalSolver`, a grid inside one thing). It is not used here: it knows no melting, and Harbor's desk found on 2026-12-27 that a side nobody has described stays cold for ever and drains the rest. That wants curing before anything leans on it.

As built, 200 things with one of them hot take 1 ms, ten times a second, on a computer, and a scene that says no temperature next to nothing. A phone has not been measured.

## Size and order

In three parts, each of use alone. The guess was 200 lines for all three; part 1 alone came to 234, about 30 of them numbers in the table. So the guess was too low.

1. Temperature, touching, air and glow, with `stays_at` and `clock`.
2. Ice melts, water steams and boils down.
3. Wood chars and burns.

Tests take what is expected from the physics: heat is neither made nor lost between two things, ice needs 334 kJ a kilo to melt, and copper is ahead of wood. A build with any of these broken has to fail.

## What Remains After This Plan

- Water does not flow or fill a cup, and molten metal does not run. That is the next step, and a harder one.
- Nothing swells, cracks or bends from heat, and hot air does not rise.
- Heat does not cross the air to what is near and not touching: a hot stove does not warm a wall beside it.
- Nobody is hurt by heat, and nothing here is fit for cooking safely or for engineering.
- Other targets (Unity, Unreal, Quest) would not follow the words, and would have to say so.
- Whether the house AI writes the words well is not known until it is tried.

## Settled

- **`clock`** is 1 unless said, because that is true (Joseph, 2026-12-28).
- **`stays_at: true`** keeps its name (Harbor's desk, 2026-12-28). Written as `stays_at: 400` it does nothing, and whatever reads the scene warns and says what to write (`HS1014`). The scene still opens.
