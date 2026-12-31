# Fruit: more than one kind, without a pile of code

Status: **a plan, nothing of it is built**, 2026-12-31. Joseph's words: "keep apple but plan fruit". It goes on from [decay](./decay.md), whose apple is built and waits for review.

## The answer in short

- **Each fruit is a material of its own**, with numbers of its own: `apple`, then `strawberry`, `banana`, `orange`.
- **They share one piece of code.** A fruit is a block of numbers and a look. Only what no fruit before it does needs a rule.
- **`fruit` is the family they are in, and not a thing something is made of.** Studio uses it to ask back. It is not written in a scene for now.
- A fruit goes in when its numbers were measured. Until then Studio says that it does not know it, as today.

## Why one word for all would be wrong

| | What was measured | What the apple's numbers would give |
| --- | --- | --- |
| **Strawberry**, 20 °C | 58 of 100 rotten after 8 days ([coating study](https://pmc.ncbi.nlm.nih.gov/articles/PMC13382588/)) | 0 of 100 |
| Strawberry, 25 °C | 5.8, 11.5 and 28 % of its weight lost after 2, 4 and 6 days ([another](https://pmc.ncbi.nlm.nih.gov/articles/PMC9002491/)) | about 1 % in 6 days for an apple; more for something that small |
| **Banana**, 25 °C, 70 % humidity | yellow by day 6, brown between 9 and 12, not to be sold by 15; 18.6 % of its weight lost by day 12 ([coating study](https://pmc.ncbi.nlm.nih.gov/articles/PMC13803885/)) | 2.7 % lost by day 12 at an apple's size, and still good |
| Banana, 5 °C | **its peel goes grey after 4 days**; at 13 °C it does not in 61 ([study of cold](https://pmc.ncbi.nlm.nih.gov/articles/PMC9515583/)) | keeps longer the colder it is |
| **Mandarin**, 25 °C, mould put in a cut | nothing seen for a day and a half, then 26 mm wide at 60 hours ([study of the mould](https://pmc.ncbi.nlm.nih.gov/articles/PMC6920975/)) | about 18 mm wide by then, and it starts at once |

The bananas are the plainest case. In a fridge an apple keeps longer, and a banana goes grey. No number put into the apple's rule gives that.

These pages were opened on 2026-12-31. The first column is theirs; the second was worked out with the apple's code. Humidity in the second row is not known here, and the bananas had been in plastic bags, so neither is ready to be a number in the table.

## The strawberry's numbers so far

Joseph chose it as the next one, 2026-12-31, to be built once the apple has landed. Opened the same day:

| | What was measured | So, to begin with |
| --- | --- | --- |
| How long it waits, at 20 °C | 58 of 100 rotten by day 8 ([coating study](https://pmc.ncbi.nlm.nih.gov/articles/PMC13382588/)) | half of them within about a week; an apple takes 143 days |
| How far apart two are in that | not found | **a guess is needed** |
| How fast a spot spreads, 20 °C | from a 3 mm wound to 26.1 mm wide in 6 days, grey mould ([a yeast study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10573041/)) | 1.9 mm a day each way, its start with it. **The apple's rule gives 2.2** |
| The same at 16 °C | from 4 mm to 20.4 in 8 days ([another](https://pmc.ncbi.nlm.nih.gov/articles/PMC6200042/)) | 1.0 mm a day. The apple's rule gives 1.3 |
| How it goes with warmth | after 5 days, none bad at 4 °C and all of them in many groups at 25 ([a kefir study](https://pmc.ncbi.nlm.nih.gov/articles/PMC13717806/), groups of 11) | faster than twice for 10 °C: with twice, half would still be good |
| Water through its skin | 4.9 × 10⁻⁹ m/s, from 2.1 to 9.1 over 104 fruits ([skin study](https://pmc.ncbi.nlm.nih.gov/articles/PMC8118533/)) | about 1.9 × 10⁻⁹ in the apple's units if that was at 22 °C: **7 times an apple's**, and 1.35 times more or less |
| When it is past selling | over 6 % of its weight lost ([a storage study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7500797/), by a search summary); one page says 2.5 to 3 % | when it wrinkles is not the same thing. Not found |

**What that says about the plan:** the rot spreads in it nearly as in an apple. What makes a strawberry a strawberry is that it hardly waits, that its skin lets water out, and that it is small. So the shared rule holds, and one number that is now the same for all (twice as fast for each 10 °C) has to become each fruit's own.

One check does not come out: with this skin a berry of 3 cm would lose about 11 % in 2 days at 25 °C and 50 %, and 5.8 was measured. Those were wrapped in film, so it can still be right. It needs berries that lay open.

## What a scene would say

```holo
composition "Fruit bowl" {
  environment { skybox: "day" temperature: 20 humidity: 50 clock: 100000 }
  object "Apple" { geometry: "sphere" radius: 0.04 material: "apple" color: "#aa1111" }
  object "Berry" { geometry: "sphere" radius: 0.015 material: "strawberry" color: "#cc1122" }
}
```

Only the apple works today. The rest is as it is for wood and ice: a name says what the thing is made of, and everything follows from that. Each new name is a new word, so each needs a yes from another AI family.

## What `fruit` itself does

Today `material: "fruit"` gives plastic, and Studio says on the page that it does not show that material.

**In this plan it gets a better answer.** Studio says: "Which fruit? I know apple and strawberry." That is [look first, ask last](./ask-first.md): if the thing is called "Strawberry", it is not asked. A thing called "Fruit" is.

Not chosen, and why:

- **`fruit` rots like an apple.** It looks right and is wrong, and nobody is told.
- **`fruit` takes the middle of all of them.** No such fruit exists, so nothing could be held against it.
- **A `family:` line in the scene, with each fruit taking from it.** It would let people make their own fruit from one that is there. That is a bigger thing, about all materials and not only fruit, and belongs with the ways to [borrow](./borrow.md) and change what others made.

## What is shared, and what each brings

| | Shared by all, built for the apple | What each brings |
| --- | --- | --- |
| Waiting, then a spot that spreads | the rule | how long, how fast, between which °C |
| Drying through the skin | the rule | how much its skin lets through, how much of it is water |
| No two alike | drawn from the name | how far apart they are |
| Kinds of rot | brown, blue, grey | which it gets, and how often |
| Folds and sagging | the drawing | when it wrinkles, how soft it gets |

Three things no apple does. Each is a rule, and comes only with the fruit that needs it:

1. **Too cold hurts it** (banana). Below some warmth it goes grey by the day, though nothing rots.
2. **It ripens** (banana): green, yellow, spotted, brown, all over at once and not from one spot.
3. **The mould waits, then runs** (orange). An apple's rot starts at once in a cut. This one takes a day and a half first.

## Order and size

1. **Strawberry.** It fits the rules there are, so it is numbers, a look and tests, and one number of the apple's that each then has for itself: about 40 lines of code. It is also the best proof that the sharing works. If it needs a rule of its own, this plan is wrong and stops there.
2. **Studio asks "which fruit?"** About 20 lines, and no new word.
3. **Orange.** One rule more, and a mould that comes white and then green.
4. **Banana.** Two rules more, and a shape that is not a ball. The biggest of them, about 100 lines.

The sizes are guesses. Rot that goes from one fruit to the next, step 2 of [decay](./decay.md), helps every fruit, and is worth more after there are two of them.

Before any of it: the apple has to be ruled on and landed.

## How it is known to work

- In one bowl at 20 °C the strawberries are gone in a week or two, and most of the apples are as they were.
- By day 8, about 58 of 100 strawberries are bad. Those from the study are used to set the number, so a second store has to agree with it before it goes in.
- **Every apple goes just as it did before.** Its tests are not touched, and all stay green.
- A banana in a fridge is grey while the apple beside it is fresh.
- `material: "fruit"` is never drawn as something else without a word about it.
- Each of these goes red when its rule is broken on purpose.

## What Remains After This Plan

- No fruit here has all its numbers. For the strawberry: how far apart two are, when it wrinkles, its weight and share of water, and a second store that was watched day by day. For the banana: what it does between 5 and 13 °C. The mandarins were cut and given mould, so how long a whole one keeps is not known.
- Four pages with more of them are on sites this session cannot open: two universities, one research store and a preprint site.
- One fruit is one kind. A Gala and a Granny Smith are both `apple`.
- No pips, juice, peel or flesh inside. A cut fruit is one stuff all through.
- Berries in a heap rot faster, because they touch and are squeezed. Not here.
- Bread, leaves, vegetables and meat are no fruit. Some of the code would do for them, and the numbers would not.
- One ripe fruit makes others ripen, through the air. That is known in general and not planned.
- People cannot add a fruit of their own.
