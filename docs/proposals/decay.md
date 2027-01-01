# Decay: how things rot, dry out and rust

Status: **the first step, an apple that rots and dries out, is built and not merged**, 2026-12-31. It comes in two changes: how it goes, and then how it looks. The rest is a plan. `apple` is a new material word, so another AI family approves it first. Asked for by Joseph: "Decaying should branch from melting", and "Need to include humidity and other variable to not conflate."

Before this an apple in a scene was as fresh after a year as on the first day, and iron still never rusts. An ice cube beside them melts, dries and is gone.

## What it takes from melting

Melting already does five things that decay needs, and they stay one piece of code:

| Melting has | In decay it is |
| --- | --- |
| How much is left, from 1 to 0 | How much of the apple is still sound |
| It looks different as it goes | Brown, then wrinkled |
| It leaves something behind | A small brown dry thing, where ice leaves a pool |
| It starts again when the scene changes the thing | The same |
| `clock` makes it go faster | The same: at `clock: 100000` a day is 0.9 seconds |

**What it does not take is the cause.** Ice melts because heat goes in, and stops when that stops. Rot is something that grows: it goes on at the same warmth, with no heat going in. So the count is shared, and each cause is a number of its own.

## Four things that are not the same

| | What goes | What drives it | What does not |
| --- | --- | --- | --- |
| **Rotting** | Sound flesh, from one place outwards | Warmth, and time since it began | How damp the air is, for fruit |
| **Drying out** | Its water, through the skin | `humidity`, warmth | Rot |
| **Browning** of a cut | Only the colour, on the cut face | Air on it, for minutes to hours | Germs |
| **Rusting** | Iron, from the skin inwards | Damp air, and salt | Germs |

**One finding goes against what was written before.** The table in [heat](./heat.md) said that rotting needs damp. For fruit that is not so: on wounded apples between 75 and 98 % humidity, only warmth made a clear difference, because an apple is wet enough inside ([a study of two moulds](https://pubmed.ncbi.nlm.nih.gov/17390873/), read through a search summary: the page did not open). Damp air keeps an apple from wrinkling. By that summary it does not make it rot. So `humidity` must drive the drying and leave the rot alone, and a test holds that.

Wood is the other way round. It rots only when it is itself wet, above about 30 % water, and not under 20 % ([Wood Handbook](https://research.fs.usda.gov/download/treesearch/37418.pdf)). Air of 90 % brings it to about 20 %. So dry wood indoors never rots, and that is right. Wood in the rain does, and a scene cannot say yet that something is wet.

## How an apple would go

```holo
composition "Fruit bowl" {
  environment { skybox: "day" temperature: 20 humidity: 50 clock: 100000 }
  object "Table" { geometry: "box" scale: [1, 0.05, 1] material: "wood" }
  object "Apple" { geometry: "sphere" radius: 0.04 material: "apple" on_top_of: "Table" }
}
```

1. **It waits.** At 20 °C half of them last about 5 months, and one in twelve less than 5 weeks. Twice as long for every 10 °C colder.
2. **A brown spot starts** at a place of its own on its skin, and spreads round it. Where it was cut or bitten (`cut`), it starts there, and at once.
3. **It wrinkles** meanwhile, faster in dry air. It loses water but is not rotten.
4. **It ends** brown, small and dry, and stays there.

Below freezing, and when it is hot (about 35 °C and up), the rot stops. The scene then shows a frozen or a warm apple, and nothing more happens to it.

## Every apple is different

Joseph, 2026-12-31: "Every apple is different and how it decays." So no two apples in a bowl go alike. Each gets four things of its own:

| Its own | The middle one | Two in three are within | From |
| --- | --- | --- | --- |
| How long it waits, at 20 °C | 143 days | 2.9 times more or less | **measured**, in one store (below) |
| How fast its spot spreads each way, at 25 °C | 3.6 mm a day | 1.3 times | measured, for blue mould only |
| How much its skin lets through | 2.6 × 10⁻¹⁰ kg a second for each square metre and pascal | 1.5 times | measured: in one week some lost 1 % and some 9 % |
| When it wrinkles | 9 % of its weight lost | 1.2 times | measured, from 5 to 14 % |
| Which rot it gets | firm brown 63, blue mould 28, grey mould 9 of 100 | | measured on stored Gala; here it is only a look |
| Where the spot starts | a third at the stem, a quarter at the other end, the rest anywhere; or in its cut | | a guess |

Each is drawn by itself, from the apple's name, with the names of what it is part of, and what is drawn. It is not chance, and one more thing to draw later changes none of these. So the same scene opened twice, or on two phones, shows the same apple going first. Its place does not count for what it is drawn. What it touches, and a ripe apple near it, can bring its rot sooner since 2026-12-31. Of two with one name, the second is another than the first. Nothing has to be written for it, and it needs no new word.

These differences are not causes. Warmth and damp do to each apple what the table further down says, from where that apple starts.

## The numbers, and where they come from

The pages were opened on 2026-12-31, unless it says otherwise. The first draft of this plan went by search summaries, and four of its numbers were wrong: the spots spread about twice too fast, and the apples all went within 45 days.

| | This rule | What was measured |
| --- | --- | --- |
| How long it waits | 9 of 100 are bad after 30 days at 22 °C, 17 after 45, 24 after 60, 38 after 90, 49 after 120 | **8.5, 15.5, 28, 38 and 47** of untreated Golden Delicious at 22 °C ([a coating study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10493510/)). Nothing was followed past 120 days, so later than that is a guess. In another store only 5 to 6 were bad after 45 ([another coating study](https://pmc.ncbi.nlm.nih.gov/articles/PMC3550911/)) |
| How cold slows the waiting | twice as long for each 10 °C | 2 months at 10 °C and 1 at 20, called a rough calculation there ([a white paper](https://postharvest.org/wp-content/uploads/2023/12/Use-of-cold-chains-PEF-white-paper-13-03-final.pdf)) |
| How fast the spot spreads | nothing at 2 °C, its fastest at 25, by the square of the way between | From 7.1 to 36.3 mm wide between day 2 and day 8 at 20 °C ([one study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6435981/)); the rule gives 26 mm more, measured 29. Six strains, 3 days at 25 °C: 22 to 37 mm wide from about 4; the rule gives 22 mm more ([another](https://pmc.ncbi.nlm.nih.gov/articles/PMC3768942/)). In a third, about as wide as the apple after 14 days at 22 to 25 °C ([lab study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10673114/), as the page read it). So one side is brown in two weeks, and the far side after about four |
| The same in a fridge | 1.6 mm wider in 30 days at 4 °C | over 3 mm wide after 30 days, its wound with it (the same study). No number was set by this one |
| Fastest at 25 °C | | [seen in a dish](https://pmc.ncbi.nlm.nih.gov/articles/PMC4930504/), 24 to 27 °C by the strain. That it stops at 35 is a summary's |
| Water lost through the skin | see above, and twice as much for each 20 °C warmer | 20 Jonagolds: 391 ± 67 s/cm at 20 °C and 750 ± 96 at 1 °C; fresh apples 170 to 320 ([how to measure it](https://pmc.ncbi.nlm.nih.gov/articles/PMC11617967/)). That is 1.6 to 4.3 × 10⁻¹⁰ |
| So, in weight | 7.0 % in 45 days at 21.5 °C and 70 %, 5.8 % in 30 days at 22 °C and 65 % | 5.5 to 6.5 %, and 6.4 % (the two coating studies) |
| When it wrinkles | first folds at about 9 % lost, deeper to a third | 5 to 14 %, 9 on average ([US report, 1977](https://ageconsearch.umn.edu/record/313267/files/mrr1059.pdf), as the page read it). Another names 3 to 6 % ([this one](https://pmc.ncbi.nlm.nih.gov/articles/PMC3659274/), at second hand) |
| The same report, in weight | 3 % a week in dry air of 24 °C, always | 5, 8 and 10 % after one, two and three weeks. The first week is faster than here |

One measurement does not fit: [a patent's test](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10021881) had brown 32 mm wide after 3 days at 21 °C, where the rule gives 15 and its wound.

"The page" is the 3D page of twenty apples, made beside this. Its readings were not checked here: that report is on a site this session could not open.

**Not confirmed: that damp does nothing to the rot.** The page of that study did not open here either. It is a guess until somebody reads it, and the test that holds it holds only that the two are kept apart.

From memory, and not looked up: it weighs 850 kg a cubic metre, freezes at −1.7 °C, is 84 % water, and how it takes and passes on heat.

**The skin is the lid here.** By the rule for open water an apple would dry 65 times as fast. So wind, which dries a puddle, does next to nothing to a whole apple, and a lot to a cut one. That needs no new rule: drying gets one more number, how much the skin lets through.

## Kept apart, so that one is never taken for another

| Change only this | Then | And this must not change |
| --- | --- | --- |
| How warm it is | rots and dries faster, up to 25 °C | how much of it there was |
| `humidity` | dries faster in dry air | **the rot, not by a day** |
| Wind | dries a cut face faster | the rot; a whole apple by more than a trace |
| A cut in it | the rot starts at once, and there | how fast it spreads |
| Time alone | the rot goes on | nothing else: frozen, no time is long enough |

And the count has to come out even: sound flesh, rotten flesh and water lost add up to the apple that was there.

## Rust, after that

It is a branch of its own and would come second. What is known:

- Below about 60 % humidity clean iron hardly rusts, by general pages. Above that it does, and salt and dirty air make it much faster.
- The standard for rust ([ISO 9223](https://cdn.standards.iteh.ai/samples/53499/e1f1aefb0a5446ac8308e3ddfce1db8b/ISO-9223-2012.pdf)) has a formula with humidity, warmth, salt and sulphur in it. With clean air it gives nothing at all, so it cannot be used for a room as it stands.
- **It is a matter of looks.** The rate is thousandths of a millimetre a year. The iron is all still there; only its skin turns.

**Two things stop it for now.** No good number for clean damp air was found. And `iron`, `metal` and `chrome` all mean `steel` today: chrome does not rust, so they would have to part first.

## For all things, by what they are made of

Joseph, 2026-12-31: "this same degradation work should be universally to all living and non living things if their in the same domain". So a rule belongs to a way of going, never to one thing. A thing takes part when its material has the numbers for that way.

| Way of going | Same rule for | Stands |
| --- | --- | --- |
| **Rots and dries out** | fruit, vegetables, bread, cheese, meat | Built. The rules name no fruit. Four have numbers: apple, strawberry, orange and [bread](#bread) |
| **Goes on by touch** | all that the same mould can live on | Built, for the moulds of those four |
| **Moulds on its side in damp air** | wood, paper, cloth, leather, leaves | Built for wood and paper: dark specks, and it stays as strong |
| **Rots through when it is wet** | wood, leaves | Waits for a way to say that a thing is wet |
| **Rusts or tarnishes** | steel, copper; gold does not | Waits for a number. Chrome has to part from steel |
| **Fades, cracks, wears** | plastic, rubber, paint, stone, clay, glass | Nothing found yet. Slow: years to thousands of them |

**What is alive is not in it.** A living body mends itself and holds rot off, so it does not go by these rules until it is dead. `flesh` stays as it is: people and animals are made of it. Whether they ever should is Joseph's to say.

A thing gets numbers only when they were found. Without them it stays as it is, and is not made up.

## Bread

Built on 2026-12-31, as the first thing that is not fruit. Joseph: "A and fitting lol". `bread` was a word before, for a colour only, and no scene in the repo used it. Now it has numbers and a look: a crust, and crumb with holes where it is cut. About 90 lines, most of them its look.

It goes by the rules that fruit does. **It needed one thing more: it has no skin** (`bare`). Skin keeps fruit wet outside whatever the air is. Without one:

- **its side is nearly as damp as the air**, so in a closed bag it moulds, and on a table it only goes dry;
- mould has nothing to open, so it dries no faster by it;
- it neither softens nor wrinkles, and a ripe apple does nothing to it.

Wood and paper have no skin either, and go by the same rule (the next part).

| What | Number | From |
| --- | --- | --- |
| Water in it | 45.4 % | [storing study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7824337/), white tin bread |
| Water through its side | 1.65 × 10⁻⁹ | 29.7 % of a roll in 14 days at 23 °C and 65 % ([coating study](https://pmc.ncbi.nlm.nih.gov/articles/PMC8050008/)). How big the roll was is worked out from 100 g of dough |
| When it moulds | 5.6 days at 20 °C, 1.35 times more or less | The first study: seen from day 4, 5 or 6 at about 22 °C |
| How dry stops mould | 0.83 | its commonest mould was seen to sprout from 0.82 at 25 °C (search summary) |
| How its water is held | 0.058 | So that it has 24 g of water to 100 g dry at 0.83, as a fit for half-baked bread has it (search summary, and one of its numbers was left out as small). In very dry air it keeps less here than in life |
| How fast a spot grows | 4 mm a day | **A guess.** 13.4 mm a day for a colony at its best in a dish, and bread is drier |
| How warm | from 0, best at 25, to 33 °C | It sprouts from -0.2 to 33 °C (search summary). Between 0 and 15 °C it goes slower here than was measured |
| How damp its side is | halfway from the air to the inside | **A guess** |
| Weight, heat, when it freezes, how wide its holes are | 250 kg/m³ and so on | **Guesses** |

**The checks, which no number was set by:**

- On day 4 that roll had lost 12.5 %. Here it is 12.7 %.
- At 8 °C none moulded in 10 days. Here the middle one waits for 13.
- In a paper bag with 80.5 % in it, it moulded on day 5 or 6. Here it does as well.

Another test found bread from a shop mouldy later: 60 % on day 8, all on day 13. That is why the spread is wide.

**Not in it:** it does not get harder, though real bread does, and sooner in the fridge. There is no bag: a scene says how damp the air is for all that is in it. One side of a slice is not drier than another. Mould is of one kind, green with a white edge; black and pink ones are left out. Toast and burning are not here. Spots after the first are only a look: what touches the bread gets the mould when the first has come there. Cooking and eating are for another time.

## Damp wood and paper

Two things happen to damp wood, and they are not the same. **Mould** is on its side, comes in weeks, and it stays as strong. **Rot** eats it through, and takes wood that is itself wet, and months. Only mould is built: wood and paper have `water: 0`, so nothing in them dries, shrinks or gets soft.

| What | Number | Where it is from |
|---|---|---|
| When mould shows on wood | weeks = exp(-0.74 ln T - 12.72 ln RH + 61.5), for pine. That is 14 days at 20 °C if all is damp, and 54 at 90 % | [Hukka and Viitanen 1999](https://www.researchgate.net/publication/225738184_A_mathematical_model_of_mould_growth_on_wooden_material), read in a search summary and not in the paper |
| Under how damp nothing comes | 80 % | [the same work](https://web.ornl.gov/sci/buildings/conf-archive/2007%20B10%20papers/162_Viitanen.pdf); others say 75 to 80 |
| When it shows on paper | 20 days at 20 °C and 90 % | the middle of a range from a week to over 130 days, in all sorts of air ([new paper for food](https://www.sciencedirect.com/science/article/pii/S002364382400046X)). That the middle is at 90 % is a guess |

**Held against what set no number:** another laboratory saw the first mould on pine and spruce between day 19 and day 52, at 22 °C and 75 to 95 % ([2022](https://www.mdpi.com/2076-3417/13/1/228)). Here it is day 24 for a middle one at 95 %. From 5 to 30 °C the day is within 36 % of the formula; the warmth goes by the rule that fruit has, and that is where the gap is from.

**Guesses:** how fast it gets darker, how much one piece differs from another, its colour, and that it is the same mould on both. Cardboard is taken for paper.

**Not in it:** wood that is wet. In the same work rot needs air of 95 % or more for months. Nor is paper that got wet, which moulds in a day or two ([wet books](https://pmc.ncbi.nlm.nih.gov/articles/PMC12383548/)). Paper does not burn here yet.

`examples/damp/cellar.holo` has a crate, a board, a box and a book, to take and change.

## Order and size

1. **An apple rots and dries out**, whole or cut. Looks: one brown patch that spreads, then darker and smaller.
2. **It spreads by touch.** An apple that lies against a rotten one starts there. What touches what is already known, from heat. Built on 2026-12-31, for all fruit: see [fruit beside fruit](./fruit.md#fruit-beside-fruit).
3. **Browning** of a cut face, in hours. No measured speed was found yet.
4. **Rust**, when it has its number.
5. **Wood and leaves that rot through**, when a scene can say that something is wet.

Only the first is built, in a file of its own (`rot.ts` of r3f-renderer).

**It changes no scene that there is:** no file in the repo has a thing made of apple. As with the rest, it is worked out only where a scene says a `temperature` or a `humidity`.

**It has worked when** an apple in a warm room is brown long before one in a cold one; the same apple in dry and in damp air rots on the same day, and only the dry one is wrinkled; of six in a bowl no two go on the same day, and it is the same one first each time the scene opens; a bitten one goes first, from the bite; a frozen one stays as it is; and every test in the table above goes red when its rule is broken.

## What Remains After This Plan

- Apples differ in how they rot, not in shape or colour while fresh. Kinds of apple (one that keeps for months, one that does not) are not told apart.
- No juice, no flies and no smell. Mould is a look on the skin; its fur does not stand out from it. Grey and brown rots spread as blue mould does, though they likely do not.
- Other fruit, meat and leaves have no numbers here, and none were made up. `flesh` stays as it is, on purpose: people and animals are made of it.
- One apple is one warmth all through, so half of it in the sun rots like the rest.
- Cooking does not kill the rot. A hot apple waits, and goes on when it is cool.
- Shutting out air (a sealed jar, a store with little oxygen) slows real rot. How much air a thing gets is not kept count of yet; fire waits for that too.
- Salt, sugar and vinegar keep food. Not here.
- The heat that rot gives off is left out. For one apple it is next to nothing; for a compost heap it is not.
- The waiting is the weakest number: one store, one kind of apple, and nothing after 120 days.
- It is as round as the scene makes it: no dent, and no streaks while fresh. A shape of its own would be another new word.
- A stem or a leaf put on it does not come down with it when it sags.
- No bruises or wormholes; a `cut` is the only hurt there is.
- The bitten face does not dry faster than the skin, though a real one does.
- An apple that is moved by the scene is fresh again, as ice is whole again.
- Two copies made by one `repeat` can share a name. Then which one it is counts, so one more at the front changes them.
- Other targets (Unity, Unreal, Quest) would not follow it, and would have to say so.
