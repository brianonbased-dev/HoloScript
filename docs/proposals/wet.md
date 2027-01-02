# Wet: a thing that has water in it or on it

Status: **steps 1 and 2 are built, and step 5: the threads and the beetle**, the rest is a plan. 2027-01-01. It has one new word, `wet`. Joseph said yes to it the same day: "add the word wet and build step 1". It waits for a clear from another AI family before it reaches main.

A scene could say how damp the **air** is (`humidity`). It could not say that a **thing** is wet. Three things wait for that: wood that rots through, paper that moulds in a day, and rust.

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

**The word is in the language in other places.** `wet` is how much echo there is in a sound block, and that stays. `wetness`, from 0 to 1, is in eight examples, for materials and weather. The code that draws a scene never reads it, so it does nothing there. This plan leaves it alone. `wet_wood`, `wet_stone` and `wet_concrete` are looks: they shine and never dry. They stay too. `wet: true` on an object was read before without a complaint and did nothing. No scene in the repo had it.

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
| Paper | moulds in two or three days, not in weeks |
| Wood | rots: brown, soft and cracked in squares, over months. Above about 30 % water in it, not under 20 % |
| Iron and steel | rust, while there is water on them |
| Wet wood in a fire | has to boil its water off before it burns |
| Fruit | nothing new: it is wet inside by itself. A wet skin lets mould in sooner, and no number was found for that |

## Step 1, as built

`examples/damp/after-the-flood.holo` shows it, to take and change.

- **Out of the inside.** The air takes from the side only what comes out to it. So thick wood is soon dry outside and dries on for weeks. What the walls of wood hold, up to 30 % of its weight, comes out slowly. What is over stands free in its pores and comes sooner.
- **The look** goes by how wet the side is. What drinks gets darker, up to half the light. A film makes a rough thing darker and smooth as water. On a flat floor that shine is hardly seen.
- **Wood does not burn** while water stands free in it. Over 100 °C the steam drives itself out, and then it catches.
- **`wet` of a whole** is for each part that does not say its own.
- **A mistake is told:** `wet: 0.3` asks whether 30 was meant, and `wet: 300` too. In sound, where it is from 0 to 1, nothing is said.

| Material | Takes up, of its own weight | How fast it comes out of its walls | Where it is from |
|---|---|---|---|
| Wood | 68 % | 1.5 · 10⁻¹¹ m²/s | the room in wood that heavy (1/0.75 − 1/1.54), and two measurements on spruce that a search told of, without saying clearly from which page: to be looked up |
| Paper, cardboard | 220 % | 10⁻¹⁰, a guess | [paper in water](https://www.mdpi.com/2073-4360/18/17/2052) took 2.1 to 2.3 times its weight |
| Cotton | 65 % | 10⁻¹⁰, a guess | [what it holds and does not drip](https://www.feiler.de/en/Interesting-facts/Textile-encyclopedia/Cotton/) |
| Bread | 100 %, a guess | 10⁻¹⁰, a guess | |
| All else | a film of a tenth of a millimetre, a guess | | leather and clay too, which do drink |

Free water comes out at 10⁻⁹ m²/s, a guess. All was read through search summaries.

**Held against what set no number:** a board of an inch gets down to 20 % water on day 55 here, in a room of 20 °C and 50 %. Real ones take 15 to 30 days at the quickest ([Wood Handbook](http://www.woodbodger.com/wp-content/uploads/2012/02/Wood-Handbook-Chapter-13-Drying-and-Control-of-Moisture-Content1.pdf)), and up to 200 ([a table](https://woodycalc.com/wood-drying-time-estimator/)). That is a wide range, so it says only that the speed is not far out.

**Not in step 1:** a wet thing is no heavier and takes no more heat to warm. Dew does not make a thing wet.

## Step 2, as built

`examples/damp/forgotten.holo` shows it: wet papers on a wet beam, and a dry beam beside them.

**Mould.** It asked how damp the air is. Now it asks how damp the side is: the air's share, and what comes out of the thing on top of it. That is the rule of drying, and no new number. While water stands free in it, it is as good as full air, for mould lives between the pages (a guess). There it also comes 2.1 times as soon, which is set by wet paper: mould after two or three days at 20 °C.

So a wet sheet in a dry room dries before it moulds, and a wet pile does not. That is what those who save wet books say: [dry it within 48 hours](https://epa.gov/mold/mold-remediation-schools-and-commercial-buildings-guide-chapter-4).

**Rot through.** Only wood. It takes hold as mould does and then eats, as long as the wood holds more than 30 % water. Damp air alone never brings it there: full air leaves it at 29 %.

| What | Number | Where it is from |
|---|---|---|
| How fast | 4.9 % of the weight in a month at 20 °C | the slope of a formula for brown rot in pine (Viitanen), by a search's summary of [a preprint](https://hal.science/hal-00599240v1/document). A second search could not find the formula again: **to be read at its source** |
| Warmth | 0.14 % more in a month for each degree, to 30 °C | the same formula. That it then falls to nothing at 40 °C is a guess, near the 35 °C that [others](https://research.fs.usda.gov/download/treesearch/42499.pdf) give |
| The most | 65 %, for it leaves what makes wood brown | [a paper on poles](https://woodpreservation.ca/wp-content/uploads/2025/04/morris-2.pdf) |
| How long it waits | as long as the mould, about a week in wet wood | a guess |
| What air puts in wood | 9 % at 50 % humidity, 20 % at 90 % | the formula of the Wood Handbook, at 20 °C |
| The look | dark brown, cracked along the rings, across them and across the grain. No two pieces are as big and no crack is straight | [a handbook](https://research.fs.usda.gov/download/treesearch/42499.pdf). How big the pieces are is a guess |

**Held against what set no number:** blocks in a laboratory lose 20 to 60 % in eight weeks, with the fungus put on them in warm soil. Ours loses about 9 % at that warmth. So it is slower than the laboratory, as wood that catches it by itself should be. How much slower is not known.

**Not in step 2:** how weak it gets is under [It breaks](#it-breaks), and what it weighs and how its corners go is under [Lighter, and uneven](#lighter-and-uneven). In life it is weak long before it looks bad: 5 to 10 % gone takes 20 to 80 % of its strength ([Wood Handbook](https://www.woodweb.com/Resources/wood_eng_handbook/Ch04.pdf)).

## The threads, as built

`examples/damp/creeping.holo` shows it: a wet log, a dry one beside it and a dry one further off. No new word.

White threads begin where the rot took hold and creep on over whatever that touches, stone as well. So they bring rot to wood that would never have got it. **That is the one new rule: a fungus can live in wood that is too dry for it to begin in.**

| What | Number | Where it is from |
|---|---|---|
| Wood it lives on in | over 25 % water, which is air of 96 % and more | [the same laboratory](https://cris.vtt.fi/en/publications/the-critical-moisture-and-temperature-conditions-for-the-growth-o/) for the cellar fungus. To begin by itself it needs 30 % |
| How fast it creeps | 4 mm in a day at 20 °C | 2.5 to 11.3 on a dish for [the cellar fungus](https://www.researchgate.net/publication/242077526_Molecular_Identity_of_Species_and_Isolates_of_the_Coniphora_Cellar_Fungi), 4 to 5 for [dry rot](http://download.e-bookshelf.de/download/0000/0104/53/L-G-0000010453-0002344189.pdf). That wood is at the slow end is a guess |
| Warmth | best at 23 °C | the first of those. That it begins at 3 and stops at 32 is a guess: dry rot is told to live [from 3 to 26](https://en.wikipedia.org/wiki/Serpula_lacrymans), and the cellar fungus to be held back at 30 |
| It dries out | in air under 96 %, unless what it is on is wet | the same laboratory |
| It dies | at 60 °C | a guess |
| The look | white wool at the edge, and cords behind it that go grey | [a page on dry rot](https://ib-rauch.de/Beratung/hausschw-en.html). Cords get up to 8 mm wide there; ours are 3 |

All was read through search summaries.

**Held against what was told before:** Gemini's piece on fungi says that a thread grows at its tip only and that the net joins up behind it. So the edge moves on and nothing grows in between. Nothing else in that piece has a number that is used here.

**It does not carry water.** Some say that dry rot wets dry wood from far off. Others who know buildings say that it can hardly do so. So here a dry room stops it.

**Not in it:** threads do not cross air, go through a wall or come back where they met a second fungus. They do not grow mushrooms. On a thing with more than one side they take the straight way through it, and not round the corner.

## The beetle, as built

`examples/damp/deathwatch.holo` shows it. No new word. **`clock` can go to 1,000,000 now**, ten times more than before, or nobody would see it: a year takes half a minute.

Grubs of the deathwatch beetle live in wood that a fungus has softened, as they do in real beams. They come to any such wood by themselves, as the rot does. They are in the wood for years and are not seen. What is seen is where the beetles come out: a round hole, a heap of dust, and for some weeks the beetle.

| What | Number | Where it is from |
|---|---|---|
| How long a grub eats | 3 years at 20 °C, and two in three between 1.9 and 4.8 | [3 years on average, 2 at the least](http://insectes-nuisibles.cicrp.fr/en/les-insectes-de-a-a-z/xestobium-rufovillosum), and [1 to 13 in a laboratory](https://www.researchgate.net/profile/Steven-Belmain/publication/232557254_The_Biology_of_the_Deathwatch_Beetle/links/0fcfd50865cd5191ff000000/The-Biology-of-the-Deathwatch-Beetle.pdf). Twice as fast for ten degrees more is a guess |
| Wood they live in | over 14 % water | [a surveyor](https://www.marshallsgroup.com/deathwatch%20beetle.aspx), who says that they die under 12 |
| Hole | 3 mm | [museums](https://museumpests.net/wp-content/uploads/2014/03/Deathwatch-Beetle.pdf) |
| Beetle | 7 mm, and lives 45 days | [7 mm, one to two months](https://en.wikipedia.org/wiki/Deathwatch_beetle) |
| They die | at 55 °C inside | [a pest site's figure](https://pestinsight.org/deathwatch-beetle/), near the 56 °C of the rule for wood that is shipped |
| How soft the wood has to be | a tenth eaten by the fungus | a guess |
| How many | 500 holes on a square metre by the end, and 60 on one thing at most | a guess: no count was found |

All was read through search summaries.

### Inside: a cut shows the grubs

`examples/damp/inside.holo` shows it. No new word: the `cut` that opens an apple opens a beam. Each beetle that comes out was one grub with one tunnel. Where a cut side crosses a tunnel it is seen, and so is a grub that happens to be there. **The cut is taken to be there to look in by.** So no beetle comes out of a cut side, and no mould or thread lies on it. Wood that is carved to a shape with `cut` is treated alike, which is not right for that.

| What | Number | Where it is from |
|---|---|---|
| Tunnel | 3 mm wide at its end | [UK beetles](https://www.ukbeetles.co.uk/xestobium-rufovillosum). Half a millimetre at the start is the [youngest grub's length](https://www.english-heritage.org.uk/siteassets/home/learn/conservation/collections-advice--guidance/death_watch_beetle_-_fact_sheet_3.pdf) |
| Which way | along the grain, wandering | told of them by one source; another says across the rings |
| Packed with | bun-shaped pellets | [museums](https://museumpests.net/wp-content/uploads/2014/03/Deathwatch-Beetle.pdf). Half a millimetre each is a guess |
| Grub | 11 mm, cream, hooked | one source says 11, English Heritage 8, Rentokil 25 |
| How long a tunnel is | 20 cm | **a guess: no figure was found** |

All was read through search summaries. By Delesse's rule of 1847 a cut shows as great a share eaten as the whole block has lost. A test holds the program to that within 8 %.

At most 96 pieces of tunnel show on one thing, the widest. Only wood with straight or outward-round sides gets them all: in a ring or a bell they would not know where the outside is.

**Not in it:** what the grubs eat makes the wood no lighter and no weaker; beetles that lay eggs for the next ones, tap, fly or go to other wood; seasons, for they come out in spring. Other beetles, ants and termites eat sound wood too, and are not here.

### Lighter, and uneven

Brown rot was drawn as neat blocks, all alike. Real wood has no such tiles. Now it cracks by the tree it was sawn from: along its year rings, from the middle of the tree outwards, and across the grain. Each crack wanders, and opens at its own time and width.

**Corners crumble.** A corner is open on two sides, so the fungus takes it first, unevenly and by up to a centimetre. It begins once a twentieth of the weight is gone, and goes on with what is eaten. How deep and how ragged are guesses. Threads, tunnels and holes go along with it. What bumps into the wood still meets its whole shape.

**It weighs less**, by the share that is eaten: a beam of 3.75 kg with a fifth gone weighs 3 kg, if `@physics` lets it fall. A weight that the scene says stays as it says.

**Not in it:** the water in wet wood weighs nothing yet; the wood does not get thinner as a whole; where the fungus has reached only one end, the weight still goes by the whole beam.

### It breaks

A beam that rot is in breaks where it bears more than is left of its strength. That is the sum in any textbook: how hard it is bent there by its own weight and by all that lies on it, between what it stands on and where it stands out past that, over how thick and wide it is.

| What | How much | From |
| --- | --- | --- |
| Sound pine | 107 MPa at 12 % of water, 76 at 18 %, 49 from 23 % on | [a US road agency's wood tables](https://www.fhwa.dot.gov/publications/research/safety/04097/sec140.cfm) |
| Strength against weight | 1 to 18 % eaten takes 5 to 70 % of the strength. Ours leaves e^(-6.7 x eaten), which gives 6 and 70 % | [brown rot on Douglas fir, told in a later test](https://research.fs.usda.gov/treesearch/5698) |
| Early on | 30 % of the strength gone at 5 % of the weight, with nothing to see. Ours: 28 % | [ten years in the ground, treated pine](https://pmc.ncbi.nlm.nih.gov/articles/PMC7465449/) |
| Late | 90 % gone at 54 %, 96 % at 66 %. Ours: 97 and 99 % | [beech, by another kind of rot](https://pmc.ncbi.nlm.nih.gov/articles/PMC10056366/) |

The first two were read in search results only, for both pages are out of reach from where this was built. They still need reading at their source. The last two were found by Gemini (Google), in ring 11 of its map "Below the visible". Late in the rot ours is weaker than that beech. Pine eaten that far by brown rot was not found measured.

**On paper:** `examples/damp/rotten-beam.holo` has a beam of 2 m, 8 cm high and 10 wide, on posts 1.8 m apart, with a stone of 39 kg on it. That breaks when about half of it is eaten. The run does too, within two hundredths. The dry one beside it holds.

**How it comes down:** its two parts turn over the edges they stand on until they meet what is below. What stood out past its post goes down at its far end. The broken ends are ragged by about a centimetre, for rotten wood breaks short. That is a guess.

**Not in it:** sound wood never breaks, whatever lies on it; what the scene holds in place, without `@physics`, does not break; a stone that falls on it counts as one that lies there, and who walks on it weighs nothing; wood that bears a load for years breaks under less; it breaks once, does not sag before, and its parts do not slide off their posts; a `cut` makes it no weaker, and a broken end with a deep cut in it is filled in; between more than two posts each stretch counts as a beam of its own, so it breaks a little early; the tunnels do not show in the broken ends.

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

**No number was found yet for** how soon rust is seen on wet iron.

By hand, with the rule for drying: still air at 20 °C and 50 % takes 1 to 3 mm of water a day. So a film of a tenth of a millimetre is gone in one to three hours. A soaked board 3 cm thick holds about 5 mm for each side. That would be 2 to 5 days if the water came out freely. In a real board it does not, and it takes far longer.

## Kept apart, so that one is never taken for another

| Change only this | Then | And this must not change |
|---|---|---|
| `wet` | paper moulds sooner, wood can rot | how damp the air is |
| `humidity` | it dries slower | how wet it began |
| The material | wood drinks, steel does not | how fast a bare pool dries |
| Warmth | it dries faster, and rots faster up to about 30 °C | how much it can take |

## Order and size

Each is a change of its own, with faults planted in it, and a picture for Joseph.

1. **The word, the look and drying.** Built.
2. **Wet paper moulds fast, and wet wood rots through.** Built.
3. **What touches water drinks.** About 50.
4. **Rust.** About 100. First `iron`, `steel` and `chrome` have to part: today they are one material, and chrome does not rust.

5. **The threads of the fungus, and the deathwatch beetle**, both asked for by Joseph. Built.

## What Remains After This Plan

- **Rain** that makes things wet, and water that runs off or drips.
- **Swelling and bending:** a wet board warps, and wet paper goes wavy. Not here.
- **Heavier and slippery:** none of it is here.
- **Salt**, which makes rust many times faster.
- **Frost in wet things**, which cracks stone.
