# Moving air: a blow dryer, a breath, and a lid on the pot

Status: **wind is built up to its spinning, and waits for a review; the lid is built (Part B); the breath is a plan**, 2026-12-30. Asked for by Joseph: a blow dryer that melts an ice cube and spins it, a person who blows the steam off a pot, and a lid on the pot. It is also the ground that burning, drying and decay will stand on.

In a scene today the air is still and dry, and it has one temperature ([heat](./heat.md)). All three ideas need the same thing: air that goes somewhere and carries something. So this is one piece of work in two parts, and not three effects.

## Part A: wind

```holo
object "Dryer" {
  geometry: "cylinder" position: [-0.5, 0.1, 0] temperature: 60 stays_at: true
  @wind(direction: [1, 0, 0], strength: 8, radius: 0.8, falloff: "linear")
}
```

**No new word.** `@wind` is in the language with `direction`, `strength` (metres a second), `radius`, `falloff` and gusts. Studio's window does not act on it. On a thing that has a `temperature`, the air it blows is that warm; else it is as warm as the scene's air.

| Wind does | How it is worked out | How sure |
| --- | --- | --- |
| Carries heat | More watts for each degree on the sides it reaches. Still air has 5 here. Blown air is put at 10 to 250 W/m²K ([COMSOL](https://www.comsol.com/blogs/modeling-natural-and-forced-convection-in-comsol-multiphysics)), and a rule of thumb, 12.12 − 1.16v + 11.6√v ([Engineering Toolbox](https://www.engineeringtoolbox.com/convective-heat-transfer-d_430.html)), gives about 32 at 5 m/s and 37 at 10 | the size of it is; the rule was made for something else |
| Pushes | Half the weight of the air × speed² × the side it hits × a number for the shape | textbook; not looked up yet |
| Spins | The same push, off the middle: it turns what it does not hit evenly. A cube square to the wind only slides | the turning is new here: today only balls roll and nothing else turns |
| Makes ice slippery | A melting thing stands on its own water, so it holds on less | which way, yes; how much is to be looked up |
| Bends steam and flame | Each puff goes along with the air it is in | a look |

**What was built, where it differs from the table above** (`wind.ts`):

- **A wind comes out of a thing**, as wide as the thing is, and goes straight on. Everything has a shape in Studio, so there is no wind without one yet.
- **How much heat it carries** goes by the rule of Ranz and Marshall for a ball, 0.6 √Re ∛Pr: 3.4 √(speed ÷ size) W/m²K besides still air. It says that a small thing feels wind more, which the rule of thumb above does not. A 4 cm cube gets 76 at 20 m/s.
- **Air that has slowed down has mixed with the air of the scene** as much, and is that much less warm.
- **A real dryer** blows about 20 m/s at about 100 °C, not 8 at 60 ([a patent](https://patents.google.com/patent/US11457713), [a measurement](https://arxiv.org/pdf/2603.12640)).
- **How well a shape catches wind** is put at 1, and 0.5 for a ball. Tables give 0.8 to 1.05 for a cube.
- **What it turns** gets its corners to a third of the wind's speed at most, as the cups of a wind meter do. That is from memory.
- **Melting ice holds on with 0.02**, a choice between the 0.002 and 0.1 that were measured ([Journal of Glaciology](https://www.cambridge.org/core/journals/journal-of-glaciology/article/ice-friction-wear-features-and-their-dependence-on-sliding-velocity-and-temperature/BA93FF3B7A4C51829AB743F81C6B505B), [friction of melting ice](https://resolve.cambridge.org/core/services/aop-cambridge-core/content/view/B8BBCAB73AB9199FF126ABD74C888D13/S0260305500010910a.pdf/friction-of-melting-ice.pdf)). Cold ice has 0.05.
- **It does not touch how a fire burns.** Wind both feeds a fire and cools it, and which wins is not worked out. It leans the flames over and no more.
- **Gusts** are not in, and Studio says so.

**A person who blows** is a wind that lasts a second, from where they look, on a tap: a move beside walk and jump, or `on_click` on the pot. Breath is about as warm as skin, so it cools hot soup and hardly melts ice. The steam comes back, because the pot still boils.

**Order:** 1. it carries heat; 2. it bends steam and flame; 3. it pushes; 4. it spins; 5. the breath.

**It has worked when** a dryer melts a cube several times sooner than still air as warm; one aimed at an edge turns it and one aimed at the middle does not; steam goes the way the wind goes and is back within seconds after it; and the heat that comes in is what went through the sides, no more.

## Part B: the lid

No new word here either: a lid is a thing that lies on the pot (`on_top_of: "Pot"`).

1. **Whether it closes** is read from the shapes: it touches the rim all round and is over the water. A smaller or slanting one leaves a gap, and steam goes out there.
2. **Steam that meets it turns back to water** for as long as the lid is cooler than 100 °C, and gives it the 2,256 kJ a kilo that it took. So the lid gets hot, by the same numbers that boil the pot. What turned back is water in the pot again.
3. **Once the lid is hot**, only what its own top gives off to the air turns back; the rest pushes out at the rim, and that is where steam is drawn.
4. **Rattling** comes last, and only as a look: the pressure of steam under a lid is not worked out.

**What was built** (`lid.ts`), where it differs:

- **Which thing is a lid** is looked up in 24 directions from the water: out to the wall it stands in, up to what lies over that, and back down to the rim. The share of them without a gap is how much of the steam meets the lid.
- **Steam gives a cold lid 10,000 W/m²K**, the least of the 10,000 to 50,000 given for a film of water ([Thermopedia](https://thermopedia.com/de/content/652/), read through a search summary).
- **The lid touches the pot with its rim only**, measured in the same directions. By their boxes it would have been with all of its width, ten times as much.
- **It keeps in what it can cool away, and no more.** In a 16 cm steel pot, 100 minutes on a low fire took 6 % of the water without a lid and 2 % with one; on a high fire 60 % and 58 %. A lid matters when it simmers.
- **Water that boils is worked out in steps of at most 10 seconds now.** At `clock: 3000` an open pot lost 38 % where it should lose 60 %.
- **Not in:** rattling; water dries only by boiling, so below 100 °C a lid keeps nothing in; the pool that ice leaves takes no lid; a lid gives heat to the air from below as well as from its top, so it turns back somewhat more than it should.

**What to expect.** It boils only a little sooner: in one test about 12 minutes with a lid and 13¼ without, for 4 quarts ([America's Test Kitchen](https://www.americastestkitchen.com/how-tos/6437-boiling-water-faster-in-a-covered-pot)). What a lid mostly does is keep the water in. No test that weighed the water was found. The small gain comes largely from drying below 100 °C, which a scene does not have, so **here a lid would not make a pot boil sooner until `humidity` is in**.

**It has worked when** a covered pot still has water long after an open one is dry; the water that is left and the steam that got out add up to what was there; and taking the lid off lets the steam rise at once.

## What this gives to the rest

| Next piece | Needs from here |
| --- | --- |
| **Burning** ([heat](./heat.md)) | Wind brings a fire more air and leans the flame over; too much blows a small one out. A lid takes its air away and puts it out. Burning is built first, in still air (as of the same day it is, and waits for a review). It still needs a place for "how much air gets to it" |
| **Humidity and drying** | A lid is the first closed room: what is in the air under it is kept count of. `humidity` on `environment` is the same count for the open air. It is a new word and waits for a yes |
| **Decay** | Drying (wind, humidity) and air that is shut out, each a cause of its own as in the table in [heat](./heat.md) |
| **Flowing water** | What drips off the lid, and what the wind blows off a table |
| **Weather** | Wind on `environment` instead of on one thing: the same `@wind`, everywhere |

**One rule for all of them:** wind, warmth, damp and air supply are kept as four separate numbers, and each has a test that changes that one alone. So a thing that dries is never taken for one that melts.

## Size

A guess, and the last guess for heat was too low: 250 lines for wind with the pushing and spinning, 120 for the lid. Spinning is the hard one. Each part is of use alone and gets a review of its own.

## What Remains After This Plan

- Air does not flow round things: there is no shelter behind a wall unless it is worked out by a straight line from the wind, which is what is planned.
- Hot air does not rise by itself, and a room does not get warmer or damper from what is in it.
- Nothing is lifted, broken or bent by wind. Cloth in the wind is another road that exists already.
- What is made of parts, and has no shape of its own, is not pushed or turned. A long thing that stands askew in an even wind does not turn into it.
- What it turns is held back by what it hits, and that is not turned or knocked away by the turning. The pool of a melting thing that slides goes along with it in steps, and leaves no trail.
- Wind does not go round corners or spread out, and nothing that is blown on blows back on the dryer.
- A phone has not been measured.
- The numbers with a link came from a search and its summary; the pages themselves were not opened. They are to be read before the piece that uses them is built.
