# Wet: a thing that has water in it or on it

Status: **a plan, nothing is built.** 2027-01-01. It asks for one new word, `wet`. That needs Joseph's yes, and a clear from another AI family before it reaches main. Asked for by Joseph: "put damp wood up as a draft, then plan wet."

Today a scene can say how damp the **air** is (`humidity`). It cannot say that a **thing** is wet. Three things wait for that: wood that rots through, paper that moulds in a day, and rust.

## The word

```holo
composition "After the flood" {
  environment { skybox: "studio" temperature: 20 humidity: 90 clock: 100000 }
  object "Floor" { geometry: "box" scale: [2, 0.04, 2] position: [0, -0.02, 0] material: "stone" wet: true }
  object "Beam"  { geometry: "box" scale: [1, 0.1, 0.1] material: "wood" wet: true on_top_of: "Floor" }
  object "Book"  { geometry: "box" scale: [0.13, 0.03, 0.18] material: "paper" wet: 30 on_top_of: "Beam" }
}
```

| Word | Means | When it is not said |
|---|---|---|
| `wet: true` | Soaked: as much water as it can take, the same as `wet: 100` | Dry, as now |
| `wet: 30` | 30 percent of what it can take | |

It is how wet the thing **begins**. After that the air, the warmth and the wind go on with it. It is in percent because `humidity` is.

**The word is in the language in other places.** `wet` is how much echo there is in a sound block, and that stays. `wetness`, from 0 to 1, is in eight examples, for materials and weather. The code that draws a scene never reads it, so it does nothing there. This plan leaves it alone. `wet_wood`, `wet_stone` and `wet_concrete` are looks: they shine and never dry. They stay too. `wet: true` on an object is read today without a complaint and does nothing, so no scene breaks.

**Other ways that were looked at:** `soaked: true` cannot say a little. `moisture: 0.3` is what a builder says of wood, in percent of its dry weight, and means nothing for steel. `water` is a material already.

## What happens

One thing decides the rest: **does the material drink?**

1. **Wood, paper, cloth and bread drink.** The water is inside. They get darker and heavier, and dry slowly.
2. **Stone, steel, glass and plastic do not.** The water is a thin film on them. They shine, and are dry within hours.
3. **Drying is the rule that is there already**, from [humidity](./humidity.md): warm, dry and windy dries faster, and drying cools. Under a lid nothing dries.
4. **What touches water drinks from it.** A post in a pond stays wet at its foot and dry at its top. So no second word is needed for what stays wet.
5. **Then the ways of going** ([decay](./decay.md)) ask the thing how wet it is, and not only the air.

| What | When it is wet |
|---|---|
| Paper | moulds in a day or two, not in weeks |
| Wood | rots: brown, soft and cracked in squares, over months. Above about 30 % water in it, not under 20 % |
| Iron and steel | rust, while there is water on them |
| Wet wood in a fire | has to boil its water off before it burns |
| Fruit | nothing new: it is wet inside by itself. A wet skin lets mould in sooner, and no number was found for that |

## What real life says so far

| What | Number | Where it is from |
|---|---|---|
| Wood rots at | 30 to 80 % water by its dry weight | [a Finnish review of brown rot](https://sarjaweb.vtt.fi/pdf/publications/1996/P268.pdf) |
| and is best for it at | 24 to 32 °C, and lives from 10 to 35 | [Forest Products Laboratory](https://research.fs.usda.gov/download/treesearch/42499.pdf) |
| How much is gone | 20 to 60 % of the weight in 8 weeks, in a laboratory that helps it along | [a test with blocks in soil](https://research.fs.usda.gov/download/treesearch/64534.pdf) |
| When wet paper moulds | in a day or so when it is warm | [a guide to wet books](https://pmc.ncbi.nlm.nih.gov/articles/PMC12383548/) |
| Steel counts as wet outdoors | over 80 % humidity and above 0 °C | the standard for it, by [a study of steel in a city and by the sea](https://pmc.ncbi.nlm.nih.gov/articles/PMC11679332/) |
| How fast it rusts there | about 8 thousandths of a millimetre a year, in a city where it was wet 27 % of the time | the same study, which looks at others too |
| How much darker wet sand is | sends back 9 % of the light, and dry 18 % | Ångström, by [a page that tells of it](https://world-of-physics.com/blog/why-wet-things-look-darker/); [why it is so](https://www.detlefkaiser.de/images/Why_some_things_are_darker_when_wet.pdf) |

All were read through search summaries and not opened. Each is to be read at its source, or named as a guess, before it goes in.

**No number was found yet for three things:** how much water paper and cloth take, how fast the water inside a board gets to its side, and how soon rust is seen on wet iron.

By hand, with the rule for drying: still air at 20 °C and 50 % takes 1 to 3 mm of water a day. So a film of a tenth of a millimetre is gone in one to three hours. A soaked board 3 cm thick holds about 5 mm for each side. That would be 2 to 5 days if the water came out freely. In a real board it does not, and it takes far longer. That is the number that matters most.

## Kept apart, so that one is never taken for another

| Change only this | Then | And this must not change |
|---|---|---|
| `wet` | paper moulds sooner, wood can rot | how damp the air is |
| `humidity` | it dries slower | how wet it began |
| The material | wood drinks, steel does not | how fast a bare pool dries |
| Warmth | it dries faster, and rots faster up to about 30 °C | how much it can take |

## Order and size

Each is a change of its own, with faults planted in it, and a picture for Joseph.

1. **The word, the look and drying.** About 120 lines.
2. **Wet paper moulds fast, and wet wood rots through.** About 80.
3. **What touches water drinks.** About 50.
4. **Rust.** About 100. First `iron`, `steel` and `chrome` have to part: today they are one material, and chrome does not rust.

## What Remains After This Plan

- **Rain** that makes things wet, and water that runs off or drips.
- **Swelling and bending:** a wet board warps, and wet paper goes wavy. Not here.
- **Heavier and slippery:** the weight can go to falling in step 1. Wet floors being slippery is not here.
- **Salt**, which makes rust many times faster.
- **Frost in wet things**, which cracks stone.
