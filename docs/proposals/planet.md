# Planet: a scene says what world it is on, and day, night and seasons follow

Status: **built as a draft**, 2026-12-31, not merged. Asked for by Joseph, in his words: "we need worlds to have weather like reality it constantly changes its alive through rotation and gravity."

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

The programs are in `packages/core/src/compiler/__tests__/golden-output/new-words/scenes/`. Their full answers, as they were agreed, stand at the end of this page.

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

The planets there are by name. Tables print the year of Mars as 687 days of Earth; here it is 668.6 of its own. Looked up on 2026-12-31 by web search, for NASA's own tables could not be opened from here: the Moon's day (29.53 days), tilt and gravity, and Mars' day, tilt and gravity. Worked out from what was found: both years, and Mars' sunlight from how far it is from the sun. Mars' air is a round guess.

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

Built, and each checked as the last column says. A fault was planted for each and turned its check red.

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

## Faults that were planted

Each turned its own check red: the turning ignored; the tilt ignored; the year ignored; the latitude ignored, or north and south mixed up; the gravity ignored in falling, in jumping, or in pendulums; the sunlight ignored; the air ignored; heat lost between two layers; a held thing that moves; a held thing that stops the rest; a scene without `planet` that changes; two runs that differ; a wrong word let through; an export that loses the planet and does not say so.

## What the build had to choose

- **A sky that is named is held whole.** With `skybox` the light is the one that goes with that sky, and the page's, as today. The sun does not light the scene, so that it has not two. The hours, the warmth and the gravity go on.
- **On a planet the sun is the light.** The lamps every scene is given when it names none are left out, and so are the page's own. Lamps the scene writes itself stay: they are what is seen by at night.
- **The sun casts shadows** unless the scene says `shadows: false`.
- **Things warm and cool with the air** without being told, as they do in a scene that says how damp it is. So ice melts and puddles dry there.
- **Nights can be seen in.** A real night is a million times darker than a noon. Here the stars give enough light to walk by.
- **Without weight** a visitor still comes down from a jump, very slowly, or they would be gone for good.

## How far the warmth can be trusted

The ground, the air and what lies under them are three stores of heat, and what goes from one comes to the next: the books balance to one part in a thousand million, and a leak of a thousandth turns the check red.

Six of its numbers were **fitted** so that June and December at 33 degrees north are both inside the agreed ranges. The ranges were not touched. So those two months do not prove it. What it was not fitted to:

| Place | It gives | Really | |
| --- | --- | --- | --- |
| The Moon's equator, noon and end of night | 108 and -173 °C | about 120 and -170, from memory | close |
| 41 degrees north, 21 January | 8 to 14 °C | New York is about -3 to 4, from memory | **far too warm** |

It warms far places too much in winter, as it has no snow, no cloud and no cold wind. It is a day and a year that feel right near 33 degrees, and it is no forecast.

## What Harbor settled

1. `year` is in the planet's own days, so `day` has one meaning. A warning stands where the table is printed.
2. `latitude` and `start` stand beside `planet`: they are about the scene, and one planet serves many scenes.
3. 45 is the latitude when none is said, and it stays on the list of what is taken when nothing is said.
4. In a scene with a planet, `gravity` is said once, inside `planet`. One written outside must not quietly win over it. In a scene with no planet `gravity` means what it means today.
5. The warmth ranges are one test and not three: one run's coldest, warmest and swing have to be inside all of them at once. They are never widened after a build.

## What is not in this

Wind, cloud, rain, damp from the sea, `water` and `sky_look`. A planet that does not turn. The Moon in the sky, eclipses, a second sun. A world that keeps going while nobody is in it: here a scene opens at its `start` each time. Hills that shade the ground.

## What Remains After This Plan

- Grok's lane writes the beach in plain code, for comparison, from these answers alone and without sight of the build. If it cannot, another family that is not Claude, Gemini or Harbor does. Until it has been run, what the joining gains over plain code is **unproven**.
- What it has to show: the way the layers join has to catch a fault the plain one misses, in no more than twice the code, or it goes. That was Gemini's condition.
- No real phone has been measured. Gemini's condition, less than a thousandth of a second for each picture and less than a tenth to open, has to be met on one before stage 2.
- The warmth away from 33 degrees, above all in winter.
- Mars' sky is nearly black here. The real one is lit by dust, and there is no word for dust.
- Wood still burns and a metal still shines as in a lit room where there is no air or no sun.
- When Studio cannot open a scene it names the line, and not yet what is wrong there. The checker does say.
- The ten exports say that the planet is lost. None of them turns yet.
- Real places the builder has not seen come in stage 2.

## The four answers, as they were agreed

### planet-beach

Heights are degrees above the ground, held to half a degree. Below the ground is a minus number.

| Scene opens on | Sun at noon | Sun at midnight | Sunrise | Sunset | Light for |
| --- | --- | --- | --- | --- | --- |
| 21 June, as written | 80.4 | -33.6 | 4:55 | 19:05 | 14 h 11 min |
| 20 March | 57.0 | -57.0 | 6:00 | 18:00 | 12 h 0 min |
| 21 December | 33.6 | -80.4 | 7:05 | 16:55 | 9 h 49 min |

Times are held to 5 minutes. By hand: at noon the height is 90 - 33 + 23.4 in June, 90 - 33 in March and
90 - 33 - 23.4 in December.

- The scene opens at noon. Twelve seconds later it is midnight, and after 24 it is noon again, by itself.
- The sun comes up in the east (+x) and at noon stands in the south (+z). In June at noon it is seen
  towards (0, 0.986, 0.166). The pole's noon shadow points north and is 0.34 long (2 / tan 80.4). In
  December it is 3.0 long.
- With `latitude: -33` June is midwinter: the noon height is 33.6, and the sun stands in the north.
- While the sun is below the ground it lights nothing. The sky keeps some light until the sun is 18 below.
- The air is warmest between 12:00 and 17:00, and coldest within an hour and a half of sunrise.
- Its warmth, in °C, on a day a few days into the run:

| | Coldest | Warmest | Between them |
| --- | --- | --- | --- |
| June | 14 to 29 | 19 to 43 | 4.9 to 14.5 |
| December | 4 to 13 | 16 to 22 | 6 to 15 |

  These are San Diego (32.7 north) and Phoenix (33.4 north), NOAA daily records 1991 to 2020: June 16.9 and
  21.7, 25.8 and 40.2; December 9.7 and 18.6, 7.3 and 19.1. About three
  degrees are allowed outside them, except between coldest and warmest in June, which is as measured.
- Gravity is 9.81, as it is today.
- The same program run twice gives the same numbers, each and every one.

Without the marked lines the scene is what it is today, to the last number.

### planet-own

- The sun is 50.0 high at noon and -30.0 at midnight, held to half a degree. (90 - 50 + 10, and 50 + 10 - 90.)
- Midnight is 15 hours after noon and the next noon is 30 hours after it. It is light for 17 h 1 min of the
  30, held to 5 minutes. On the scene's clock face 12:00 is always noon, so sunrise is at 5:11 and sunset at 18:49.
- `year` counts this planet's own days. After 50 of them, a quarter of the year, the sun is 39.7 high at noon.
  After 100 it is 30.0. After 200 it is 50.0 again.
- The ball falls 5 metres and lands after **1.64 seconds**, at 6.1 metres a second (the root of 2 x 5 / 3.7).
  On Earth: 1.01 seconds. Held to 0.02 seconds.
- A visitor who jumps with the same push goes 2.65 metres up (9.81 / 3.7). On Earth: 1 metre.
- A pendulum 1 metre long goes there and back in 3.27 seconds. On Earth: 2.01.
- The sunlight above the air is 585 watts a square metre (0.43 x 1361). The scene is colder than the same
  one with `sunlight: 1`, at every hour.
- With `air: 0.6` the noon sky is blue. With `air: 0` it is black and the day and night are further apart.
- `planet: { }` with nothing in it is Earth.

The checker refuses, by name and saying what is allowed:

| Written | Why |
| --- | --- |
| `planet: "erth"` | There is no such planet. The ones there are: earth, moon, mars |
| `day: 0`, or less | A planet that does not turn is not in this pair |
| `year: 0`, or less | |
| `tilt: 120` | 0 to 90 |
| `latitude: 200` | -90 to 90 |
| `gravity: -3`, `sunlight: -1`, `air: -1` | 0 or more |
| `start: "yesterday"` | A date and an hour, as "2027-06-21 12:00" |
| `planet: { moons: 2 }` | Not one of a planet's words |
| `day: 30` outside `planet` | It belongs in `planet: { }` |

An export that cannot keep the word says so: "The planet is lost: this scene has no day, night or seasons
there". None may drop it silently.

### planet-moon

- The Moon: `day` 708.7 hours, `tilt` 1.5, `gravity` 1.62, `sunlight` 1, `air` 0, `year` 12.37 of its own days.
- The sun is 90.0 high at noon and -90.0 at midnight, 354 hours later, held to half a degree.
- The sky is black at noon, with the floor in full sun. When the sun goes down it is dark at once.
- The floor in the sun is above 90 °C at noon. By the end of the night it is below -100.
  (By hand: a dark surface that takes in 89 of every 100 watts of 1361 and gives them back as heat is at 109.)
- The ball falls 5 metres in **2.48 seconds** (the root of 2 x 5 / 1.62), held to 0.02.
- A jump with the same push goes 6.06 metres up.
- Nothing is blown and no puddle gives its damp to the air, for there is none.

### planet-pinned

- The sun goes as in planet-beach: 80.4 at noon, -33.6 at midnight, up at 4:55 and down at 19:05.
- The air is 12 °C at every hour.
- The fog is the one written, near 2 and far 30, at noon and at midnight. It is darker at night, because the
  light on it is gone.
- The fog changes what is seen and nothing else: a puddle dries as fast as in the same scene without `fog`.
- Take `temperature` out and the air warms and cools as in planet-beach, with the fog still there.

Each word that is there today holds its own thing: `temperature` the warmth of the air, `humidity` its damp,
`fog` the fog, `ambient_light` that light, `skybox` the picture of the sky with the lights that come with it.
`gravity` is written inside `planet`.
