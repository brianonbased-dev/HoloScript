# Humidity: how damp the air is, and how things dry

Status: **built, and waits for a review**, 2026-12-31. It has one new word, `humidity`; Joseph said yes to it and to 50 where nothing is said, the same day. Asked for by Joseph: "Need to include humidity and other variable to not conflate."

Before this the air was bone dry in one way and soaking in another: nothing cold ever got dew, and no water ever dried. Water went only by boiling. So a puddle stayed for ever, in wind too, and a lid could not make a pot boil sooner ([air](./air.md)).

## The word

```holo
composition "Washing day" {
  environment { skybox: "day" temperature: 20 humidity: 40 clock: 600 }
  object "Floor"  { geometry: "box" scale: [3, 0.1, 3] material: "stone" }
  object "Puddle" { geometry: "cylinder" radius: 0.2 height: 0.003 material: "water" on_top_of: "Floor" }
}
```

| Word | Means | When it is not said |
| --- | --- | --- |
| `humidity: 40` | How damp the air is, in percent of the most it can hold when it is that warm. 0 is bone dry, 100 is fog. On `environment`, beside `temperature` | 50, an ordinary room |

**It is in the language in other places**, all of them left as they are: in weather and climate blocks, for sensors, and for how sound carries. Most of those count in percent, one counts from 0 to 1. Here it is percent, and `humidity: 0.5` gets a warning that asks whether 50 was meant.

**Not a trait and not on a thing.** How damp the air is belongs to the air. How wet a thing is would be another word, and is not asked for here.

## What happens

One rule does all of it: **water goes from where there is more vapour to where there is less.** Right at wet skin there is as much as air that warm can hold; in the room there is `humidity` of what the room's air can hold.

1. **Water dries up** below 100 °C, slowly when cold and fast when hot. A pool of melted ice does too.
2. **Drying cools.** What goes takes 2,450 kJ a kilo along, so water in a dry room gets cooler than the room, as sweat does.
3. **Dew.** On what is cold enough it goes the other way: the air gives water, and heat with it. Ice melts faster in damp air.
4. **Wind dries**, by the same number that already says how much more heat it carries. A blow dryer needs nothing of its own.
5. **Under a lid the air is full**, so nothing dries, and the pot keeps the heat that drying would take.

## How it is worked out

- **How much the air can hold**, in hPa: 6.112 · e^(17.62 t / (243.12 + t)), the form in the weather services' guide ([Vömel](https://cires1.colorado.edu/~voemel/vp.html)).
- **How fast it goes:** air that carries heat carries vapour in step with it. So watts taken by drying = watts carried for each degree ÷ 66 Pa × the difference in vapour. Still air has 5 here, wind more. The 66 is the textbook figure for that step, from memory.

So there is no new number to choose. What it gives was worked out by hand before it was built, and set beside what others have:

| | This rule | Others |
| --- | --- | --- |
| Watts a square metre for each Pa, still air | 0.076 | 0.089 by the formula for swimming pools, and 0.066 as measured on still ones, 74 % of it ([a study](https://www.osti.gov/biblio/653225)) |
| 3.8 litres from 20 °C to boiling, on a fire that does it in 12 minutes with a lid | 12.8 minutes without; 12.7 as built | about 13¼ ([America's Test Kitchen](https://www.americastestkitchen.com/how-tos/6437-boiling-water-faster-in-a-covered-pot)) |
| Heat that dew gives ice, against what air of 20 °C gives it | 43 % at `humidity: 50`, 97 % at 80, takes 11 % away at 20 | "of equal importance" in hot damp wind ([1960](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/melting-of-ice-in-a-hot-humid-stream-of-air/61A23909481AFDA667C9798586F21615)) |
| A puddle in a still room of 20 °C and 50 % | 1 to 3 mm a day, by how much the floor keeps it warm | no measured figure was found |

The pages were read through a search summary, not opened. The pot was taken to be 24 cm wide, which the test does not say; 20 to 28 cm gives 12.5 to 13.1. Nothing was tuned to it. Pools have been found to differ from their formula by up to eight times, so a real puddle can be well out.

A finer form of the rule, for water near boiling, was tried and dropped: by it an open pot on 2 kW never boils.

## Kept apart, so that one is never taken for another

Drying hangs on five things. Each is a number of its own, and each gets a test that changes it and nothing else:

| Change only this | Then | And this must not change |
| --- | --- | --- |
| How warm the water is | warmer dries faster | the boiling point |
| `humidity` | damper dries slower; at 100 not at all when the water is as warm as the air | what dry things do: a steel cube cools the same at 0 and at 100 |
| Wind | faster | anything at `humidity: 100` and the same warmth |
| How much of it is open to the air | twice the surface loses twice as much | how fast each part of it goes |
| Time alone | nothing: with none of the others there is no drying | |

And two counts have to come out even: water that left the pool plus water still in it is what was there, and the heat it took along is what the pool lost.

## What this gives to the rest

- **The lid** gets its last part: the pot boils sooner with it.
- **Decay** needs it. Things rot and rust when damp. Mould wants roughly 70 to 90 % ([Forest Products Laboratory](https://webarchive.library.unt.edu/eot2008/20090115200555/http:/www.fpl.fs.fed.us/documnts/pdf1999/carll99a.pdf), by a search summary). Decay still gets a plan of its own.
- **Fire** gets wet wood later on, once a thing can be said to be wet.

## What was built

In `damp.ts` and `heat.ts`, all three parts: drying, dew, and the full air under a lid. Where it says more than the plan did:

- **It is worked out only where a scene says how warm a thing is, or says `humidity`.** Ice in a picture that says neither stays as it is, as before.
- **Water dries from what looks up**, and melting ice from every side.
- **`stays_at: true` never dries**, as it never melts.
- **Drying and the warmth of the air are worked out together**, in one step, so that a thin film gets as cool as a wet thermometer and no cooler.

A scene changes only where it has water, ice or something else much colder than its air. With 50 as the air's own, **such scenes do change:** ice melts about 20 % faster in still air at 20 °C (as built: 21 % at `humidity: 50` and 48 % at 80, because the room around it warms it too, about as much as the air does), and pools slowly go. In the one real test of ice that was found ([heat](./heat.md)) that brings the plastic plate nearer and takes the steel one further off.

**It has worked when** a puddle on a dry day is gone before one on a damp day; wind dries it sooner still; a pot boils sooner with a lid, by about a tenth; ice melts faster in damp air; and every test in the table above goes red when its rule is broken.

## Settled

- **The word** is `humidity`, on `environment`, in percent (Joseph, 2026-12-31).
- **When it is not said** it is 50, an ordinary room, as `temperature` is 20 and `clock` is 1 (Joseph, 2026-12-31).

## What Remains After This Plan

- **Things do not get wet.** A towel, a plank or a floor holds no water, so washing on a line does not dry. That needs a word for how wet a thing is.
- Dew is not seen: no drops and no fogged glass. It gives its heat, and the water of it is not added to anything.
- Under a lid vapour does not warm the lid before the water boils.
- Water that dries is drawn less deep and, for its last 3 mm, fainter. It stays as wide, where a real puddle also gets smaller at its edge. Hot water that does not boil shows no steam.
- The air of a scene is the same everywhere and never runs full: a boiling pot does not make a kitchen damp. Only under a lid is it other.
- No mist, no rain, and the air does not get damper as it cools at night.
- Frost: below 0 °C the numbers are a little different, and ice does not dry away by itself as it does in a freezer.
- Water with salt in it dries slower; not here.
- Standing drops, ripples and how high up the scene is change real drying, and are not in.
- Other targets (Unity, Unreal, Quest) would not follow the word, and would have to say so.
