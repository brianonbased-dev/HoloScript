# Planet: a scene says what world it is on, and day, night and seasons follow

Status: **agreed, not built**, 2026-12-31. Asked for by Joseph, in his words: "we need worlds to have weather like reality it constantly changes its alive through rotation and gravity."

This is stage 1 of living worlds: a planet that turns. Wind, cloud, rain and fog that come from it are stage 2, and until then nobody calls a world alive.

## The golden pair

Golden first. These four pairs come before any code. Another AI family agrees to them, and then the words are built until the programs give these answers.

```holo
composition "Rust" {
  environment {
    planet: { day: 30 year: 200 tilt: 10 gravity: 3.7 sunlight: 0.43 air: 0.6 }
    latitude: 50
    start: "2027-06-21 12:00"
  }
  object "Ball" @physics { geometry: "sphere" radius: 0.2 position: [0, 5.2, 0] }
}
```

| Program | What it holds | The answer in one line |
| --- | --- | --- |
| planet-beach | Earth by name | The noon sun is 80.4 degrees high in June and 33.6 in December |
| planet-own | A planet of your own | A ball takes 1.64 seconds to fall 5 metres, not 1.01 |
| planet-moon | No air | The sky is black at noon |
| planet-pinned | What is written is held still | Always 12 degrees and foggy, and the sun still sets |

Agreed by: Harbor (Muse), 2026-12-31. All four, as written.

They live in `packages/core/src/compiler/__tests__/golden-output/new-words/proposed/`, each with its full answer beside it.

## The words

| Word | Means | When it is not said |
| --- | --- | --- |
| `planet` | Which planet the scene is on: `"earth"`, `"moon"`, `"mars"`, or `{ }` with what differs from Earth | No planet: the scene is as it is today |
| `day` | Hours from one noon to the next | 24 |
| `year` | How many of its own days one trip round its sun takes | 365.25 |
| `tilt` | How far it leans, in degrees. Makes the seasons | 23.44 |
| `sunlight` | How strong its sun is there. Earth is 1 | 1 |
| `air` | How much air it has. Earth is 1, none is 0 | 1 |
| `latitude` | How far the scene is from the equator, in degrees. South is a minus | 45 |
| `start` | The date and hour the scene opens at | 20 March, 12:00 |
| `gravity` | In the language already. Inside `planet` it is that planet's | 9.81 |
| `clock` | In the language already. It also says how fast the sky goes | 1 |

The planets there are by name. Tables print the year of Mars as 687 days of Earth; here it is 668.6 of its own. The figures are textbook ones from memory, to be looked up before the build:

| | `day` | `year` | `tilt` | `gravity` | `sunlight` | `air` |
| --- | --- | --- | --- | --- | --- | --- |
| earth | 24 | 365.25 | 23.44 | 9.81 | 1 | 1 |
| moon | 708.7 | 12.37 | 1.5 | 1.62 | 1 | 0 |
| mars | 24.66 | 668.6 | 25.2 | 3.71 | 0.43 | 0.01 |

`planet` and `sky_look` stand where the plan had `world` and `weather`: Gemini found the clash and Harbor chose the words, both on 2026-12-31. `sky_look` and `water` come with stage 2.

## What it means

1. **Facts of the planet go inside `planet`. Where and when the scene is go beside it.** The plan had `latitude` inside.
2. **The season is read off the date, the hour off the clock face.** 21 June is midsummer in the north of any planet, and 12:00 is always its noon.
3. **The sun.** With `s` the part of the year since 20 March, the sun leans by `asin(sin(tilt) x sin(360 x s))`. Its height is `asin(sin(latitude) x sin(lean) + cos(latitude) x cos(lean) x cos(turn))`, where `turn` is 0 at noon and 360 a day. The path round the sun is taken as a circle.
4. **East is +x, north is -z.** No direction was set anywhere in the window's code that a search found.
5. **Falling, jumping and pendulums use the planet's gravity.** `clock` does not make them faster, as today.
6. **Warmth is a balance.** The ground takes in sunlight and gives heat to the air and the sky. What comes in and does not go out is still there: that is checked, not assumed.
7. **Written means held.** `temperature`, `humidity`, `skybox`, `fog` and `ambient_light` each hold their one thing.
8. **No dice.** The same program gives the same numbers every time.

## What each word joins to

Everything here is **unproven** until it is built.

| Word | Fed by | Feeds | Checked against |
| --- | --- | --- | --- |
| `day` | the planet | the sun's place, the warmth | sunrise, sunset and noon by hand |
| `year`, `tilt`, `start` | the planet, the scene | the sun's height by season | noon heights by hand |
| `latitude` | the scene | the sun's height, how long it is light | the same, and midwinter in June in the south |
| `sunlight` | the planet | the light, the warmth | 1361 watts a square metre at Earth |
| `gravity` | the planet | falling, jumping, pendulums | the root of 2 x height / gravity |
| `air` | the planet | the sky's colour, how far day and night are apart | the Moon's black sky |
| the warmth | sunlight, air, the ground | what heats, cools and dries in the scene | San Diego's and Phoenix's records, June and December |

The joins from star to planet to air to things are working joins with no grade. The first graded link comes later, on the made-up heifer, as Harbor ruled.

## Faults to plant when it is built

Each has to turn its own check red: the turning ignored; the tilt ignored; the year ignored; the latitude ignored, or north and south mixed up; the gravity ignored in falling, in jumping, or in pendulums; the sunlight ignored; the air ignored; heat lost between two layers; a held thing that moves; a held thing that stops the rest; a scene without `planet` that changes; two runs that differ; a wrong word let through; an export that loses the planet and does not say so.

## What Harbor settled

1. `year` is in the planet's own days, so `day` has one meaning. A warning stands where the table is printed.
2. `latitude` and `start` stand beside `planet`: they are about the scene, and one planet serves many scenes.
3. 45 is the latitude when none is said, and it stays on the list of what is taken when nothing is said.
4. In a scene with a planet, `gravity` is said once, inside `planet`. One written outside must not quietly win over it. In a scene with no planet `gravity` means what it means today.
5. The warmth ranges are one test and not three: one run's coldest, warmest and swing have to be inside all of them at once. They are never widened after a build.

## What is not in this

Wind, cloud, rain, damp from the sea, `water` and `sky_look`. A planet that does not turn. The Moon in the sky, eclipses, a second sun. A world that keeps going while nobody is in it: here a scene opens at its `start` each time. Hills that shade the ground.

## What Remains After This Plan

- Grok's lane writes the beach in plain code, for comparison, from these pairs alone and without sight of the build. If it cannot, another family that is not Claude, Gemini or Harbor does. Until it has been run, what the joining gains over plain code is **unproven**.
- What it has to show: the way the layers join has to catch a fault the plain one misses, in no more than twice the code, or it goes. That was Gemini's condition.
- Then the build, and a check on a real phone. No phone has been measured.
- Real places the builder has not seen come in stage 2.
