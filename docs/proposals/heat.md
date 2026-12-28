# Heat: things have a temperature, and it changes them

Status: a proposal, 2026-12-28. **Nothing of it is built.** It adds three words to the language, so it waits for Joseph's yes. It stands on `material` deciding how a thing falls (private trial, same day).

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

The pan gets hot, its wooden handle stays cool for a good while, and the ice melts.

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
3. **Glow.** Steel shows a dull red from about 500 °C and brighter above, as real steel does.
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

200 things with 800 touches took under a hundredth of a millisecond a step in a bare trial of the sums on a computer. A phone has not been tried, and drawing the change will cost more than the sums.

## Size and order

A guess, before anything is built: about 200 lines, in three parts, each of use alone.

1. Temperature, touching, air and glow, with `stays_at` and `clock`.
2. Ice melts, water steams and boils down.
3. Wood chars and burns.

Tests take what is expected from the physics: heat is neither made nor lost between two things, ice needs 334 kJ a kilo to melt, and copper is ahead of wood. A build with any of these broken has to fail.

## What Remains After This Plan

- Water does not flow or fill a cup, and molten metal does not run. That is the next step, and a harder one.
- Nothing swells, cracks or bends from heat, and hot air does not rise.
- Fire does not jump through the air to what it does not touch.
- Nobody is hurt by heat, and nothing here is fit for cooking safely or for engineering.
- Other targets (Unity, Unreal, Quest) would not follow the words, and would have to say so.
- Whether the house AI writes the words well is not known until it is tried.

## To choose

- **`clock`:** 1 unless said (suggested, because it is true), or 60 unless said (more to see at once).
- **`stays_at`:** this word, or another for "it keeps its temperature".
