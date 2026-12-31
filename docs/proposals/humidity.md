# Humidity: how damp the air is, and how things dry

Status: **a plan, nothing is built**, 2026-12-31. It needs one new word, `humidity`, and that waits for a yes. Asked for by Joseph: "Need to include humidity and other variable to not conflate."

In a scene today the air is bone dry in one way and soaking in another: nothing cold ever gets dew, and no water ever dries. Water goes only by boiling. So a puddle stays for ever, a wet floor in the wind stays wet, and a lid cannot make a pot boil sooner ([air](./air.md)).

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

**It is in the language in other places**, all of them left as they are: in weather and climate blocks, for sensors, and for how sound carries. Most of those count in percent, one counts from 0 to 1. Here it is percent, and `humidity: 0.5` gets a warning that asks whether 50 was meant. On `environment` nothing acts on it yet: the reader takes it without a word, and Studio says that it does not show it.

**Not a trait and not on a thing.** How damp the air is belongs to the air. How wet a thing is would be another word, and is not asked for here.

## What happens

One rule does all of it: **water goes from where there is more vapour to where there is less.** Right at wet skin there is as much as air that warm can hold; in the room there is `humidity` of what the room's air can hold.

1. **Water dries up** below 100 °C, slowly when cold and fast when hot. A pool of melted ice does too.
2. **Drying cools.** What goes takes 2,450 kJ a kilo along, so water in a dry room gets cooler than the room, as sweat does.
3. **Dew.** On what is cold enough it goes the other way: the air gives water, and heat with it. Ice melts faster in damp air.
4. **Wind dries**, by the same number that already says how much more heat it carries. A blow dryer needs nothing of its own.
5. **Under a lid the air is full**, so nothing dries, and the pot keeps the heat that drying would take.

## How it would be worked out

- **How much the air can hold**, in hPa: 6.112 · e^(17.62 t / (243.12 + t)), the form in the weather services' guide ([Vömel](https://cires1.colorado.edu/~voemel/vp.html)).
- **How fast it goes:** air that carries heat carries vapour in step with it. So watts taken by drying = watts carried for each degree ÷ 66 Pa × the difference in vapour. Still air has 5 here, wind more. The 66 is the textbook figure for that step, from memory.

So there is no new number to choose. What it gives was worked out by hand and set beside what others have:

| | This rule | Others |
| --- | --- | --- |
| Watts a square metre for each Pa, still air | 0.076 | 0.089 by the formula for swimming pools, and 0.066 as measured on still ones, 74 % of it ([a study](https://www.osti.gov/biblio/653225)) |
| 3.8 litres from 20 °C to boiling, on a fire that does it in 12 minutes with a lid | 12.8 minutes without | about 13¼ ([America's Test Kitchen](https://www.americastestkitchen.com/how-tos/6437-boiling-water-faster-in-a-covered-pot)) |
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

## Order and size

1. Water and pools dry, and are cooled by it. 2. Dew warms what is cold. 3. The air under a lid is full. Each is of use alone. A guess is 100 to 150 lines, and earlier guesses were too low.

A scene changes only where it has water, ice or something else much colder than its air. With 50 as the air's own, **such scenes do change:** ice melts about 40 % faster in still air at 20 °C, and pools slowly go. In the one real test of ice that was found ([heat](./heat.md)) that brings the plastic plate nearer and takes the steel one further off.

**It has worked when** a puddle on a dry day is gone before one on a damp day; wind dries it sooner still; a pot boils sooner with a lid, by about a tenth; ice melts faster in damp air; and every test in the table above goes red when its rule is broken.

## For Joseph

1. **The word:** `humidity` on `environment`, in percent. Suggested: yes.
2. **When it is not said:** 50, because that is an ordinary room, as `temperature` is 20 and `clock` is 1. The other way is that nothing dries or gets dew until a scene says so. Suggested: 50.

## What Remains After This Plan

- **Things do not get wet.** A towel, a plank or a floor holds no water, so washing on a line does not dry. That needs a word for how wet a thing is.
- Dew is not seen: no drops and no fogged glass. It gives its heat, and at first nothing shows it.
- The air of a scene is the same everywhere and never runs full: a boiling pot does not make a kitchen damp. Only under a lid is it other.
- No mist, no rain, and the air does not get damper as it cools at night.
- Frost: below 0 °C the numbers are a little different, and ice does not dry away by itself as it does in a freezer.
- Water with salt in it dries slower; not here.
- Standing drops, ripples and how high up the scene is change real drying, and are not in.
- Other targets (Unity, Unreal, Quest) would not follow the word, and would have to say so.
