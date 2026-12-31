# State & Actions Reference (`.hsplus`)

Complete reference for state management, actions, computed values, and reactive systems in `.hsplus` format.

## State Block

Declare reactive state variables:

```holoscript
composition "Game" {
  state {
    score: 0
    playerHealth: 100
    isGameActive: false
    position: { x: 0, y: 0, z: 0 }
    inventory: []
  }
}
```

## Actions Block

Define functions that modify state:

```holoscript
composition "Game" {
  state {
    score: 0
    health: 100
  }

  actions {
    incrementScore(points) {
      state.score += points;
      console.log("Score:", state.score);
    }

    takeDamage(amount) {
      state.health -= amount;

      if (state.health <= 0) {
        this.gameOver();
      }
    }

    gameOver() {
      console.log("Game Over! Final score:", state.score);
    }
  }
}
```

## Computed Values

Derive values from state:

```holoscript
composition "Game" {
  state {
    playerHealth: 100
  }

  computed {
    healthPercent: () => {
      return (state.playerHealth / 100) * 100;
    }

    isPlayerAlive: () => {
      return state.playerHealth > 0;
    }
  }
}
```

## Watchers

React to state changes:

```holoscript
composition "Game" {
  state {
    playerHealth: 100
    score: 0
  }

  watch {
    playerHealth: (newValue, oldValue) => {
      console.log("Health changed from", oldValue, "to", newValue);

      if (newValue < 25 && oldValue >= 25) {
        console.log("WARNING: Low health!");
      }
    }

    // Watch with options
    score: {
      immediate: true,
      handler: (score) => {
        console.log("Current score:", score);
      }
    }
  }
}
```

## Reactive UI Bindings

Bind UI to state:

```holoscript
composition "Game" {
  state {
    score: 0
    health: 100
  }

  object "ScoreDisplay" {
    type: "ui"
    uiType: "text"
    position: { x: 10, y: 10 }

    bind: {
      text: "`Score: ${state.score}`"
    }
  }

  object "HealthBar" {
    type: "ui"
    uiType: "progressBar"
    position: { x: 10, y: 40 }

    bind: {
      value: "state.health",
      max: 100,
      color: "state.health < 25 ? '#ff0000' : '#00ff00'"
    }
  }
}
```

## Calls on Values

In the steps of a `.holo` action or event, a call runs on the value it is written on.

| On a   | You can ask for                                                                                                                                                                         |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| number | `toFixed` `toLocaleString` `toString`                                                                                                                                                   |
| text   | `toUpperCase` `toLowerCase` `trim` `includes` `indexOf` `startsWith` `endsWith` `slice` `substring` `split` `replace`, and `length` or a letter by its number                           |
| list   | `push` `pop` `shift` `unshift` `splice` `slice` `concat` `includes` `indexOf` `join` `reverse`, and with a function `map` `forEach` `filter` `find` `findIndex` `some` `every` `reduce` |

```holo
on(Knob, "turned") {
  state.angle = "Angle: " + event.angle.toFixed(1)
  state.place = event.position.map(v => v.toFixed(2)).join(", ")
}
```

Any other name is refused. `toLocaleString()` writes a number the way the device's language does; give it a language, as in `n.toLocaleString("en-US")`, to always get the same.

## Everyday Helpers

Steps can use these by name, in the browser and in a program without a scene:

| For                                         | You can write                                                                                                                                             |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| rounding                                    | `round(x)` `floor(x)` `ceil(x)`, or `Math.round(x)` and so on                                                                                             |
| the smallest, the largest, without its sign | `min(a, b)` `max(a, b)` `abs(x)`                                                                                                                          |
| chance                                      | `random()`, from 0 up to 1: `floor(random() * 6) + 1` throws a die                                                                                        |
| more maths                                  | `Math.` with `sqrt` `cbrt` `pow` `hypot` `sign` `trunc` `sin` `cos` `tan` `asin` `acos` `atan` `atan2` `exp` `log` `log2` `log10`, and `Math.PI` `Math.E` |
| time                                        | `Date.now()`, in thousandths of a second                                                                                                                  |
| what is in a record                         | `Object.keys(o)` `Object.values(o)` `Object.entries(o)`, `Array.isArray(x)`                                                                               |
| to and from text                            | `String(x)` `Number(t)` `parseInt(t)` `parseFloat(t)`, `JSON.stringify(o)` `JSON.parse(t)`                                                                |

A name of your own comes first: with an action or a state called `round`, `round` is yours. `new Date()` and `max(...list)` are not understood; for a list write `list.reduce((a, b) => max(a, b))`.

## Panels on the Screen

In the browser, a `ui` block puts panels over the scene. It can stand inside the composition or after it.

```holo
composition "Studio" {
  object "Lamp" { geometry: "sphere"  light: { power: 40, warm: true } }
}

ui LampControls {
  panel "Lamp" {
    section "Light" {
      text "Power" { value: () => `${Lamp.light.power.toFixed(1)} W` }
      slider "Dim" {
        min: 0, max: 100, value: 40, step: 5,
        onChange: (v) => { Lamp.light.power = v }
      }
      checkbox "Warm" { value: true, onChange: (v) => { Lamp.light.warm = v } }
      button "Off" -> () { Lamp.light.power = 0 }
    }
  }
}
```

- The parts are `section`, `text`, `button`, `slider`, `checkbox`, `dropdown` (with `options`) and `color_picker`. A word that is none of these is left out with a warning.
- A `text` whose value is `() => ...` is worked out again about ten times a second, and at once after a control is used. It says `—` while a value it needs is not there.
- What is written on a thing, `Lamp.light.power`, can be read and changed. To change it does not by itself change how the thing looks.
- A control starts at the `value` written for it. It does not move when a step changes what it stands for.
- A panel folds when its title is pressed, and starts folded on a narrow screen. It is part of the page, so it does not show inside a headset.

## Local Object State

Objects can have their own state:

```holoscript
template "Enemy" {
  state {
    health: 50
    isAlive: true
  }

  actions {
    takeDamage(amount) {
      this.state.health -= amount;

      if (this.state.health <= 0) {
        this.die();
      }
    }

    die() {
      this.state.isAlive = false;
      this.destroy();
    }
  }

  geometry: "box"
  color: "red"
}
```

## State Persistence

```holoscript
composition "Game" {
  state {
    score: 0
    inventory: []
  }

  persist {
    include: ["score", "inventory"]
    storage: "localStorage"
    key: "game_save"
    autoSave: true
    autoSaveInterval: 30000  // 30 seconds
  }
}
```

## Complete Example

```holoscript
composition "TargetPractice" {
  state {
    score: 0
    timeRemaining: 60.0
    isGameActive: false
    hits: 0
    misses: 0
  }

  computed {
    accuracy: () => {
      const total = state.hits + state.misses;
      if (total === 0) return 0;
      return ((state.hits / total) * 100).toFixed(1);
    }

    timeFormatted: () => {
      const minutes = Math.floor(state.timeRemaining / 60);
      const seconds = Math.floor(state.timeRemaining % 60);
      return `${minutes}:${seconds.toString().padStart(2, '0')}`;
    }
  }

  actions {
    startGame() {
      state.isGameActive = true;
      state.score = 0;
      state.timeRemaining = 60.0;
      state.hits = 0;
      state.misses = 0;
    }

    hitTarget(points) {
      if (!state.isGameActive) return;

      state.score += points;
      state.hits += 1;
    }

    missedShot() {
      if (!state.isGameActive) return;
      state.misses += 1;
    }

    updateTimer(deltaTime) {
      if (!state.isGameActive) return;

      state.timeRemaining -= deltaTime;

      if (state.timeRemaining <= 0) {
        state.timeRemaining = 0;
        this.endGame();
      }
    }

    endGame() {
      state.isGameActive = false;
      console.log("Game Over! Score:", state.score);
      console.log("Accuracy:", computed.accuracy + "%");
    }
  }

  watch {
    timeRemaining: (time) => {
      if (time <= 10 && time > 0) {
        console.log("WARNING: Only", Math.floor(time), "seconds left!");
      }
    }
  }

  on_update(deltaTime) {
    actions.updateTimer(deltaTime);
  }

  // UI with reactive bindings
  object "ScoreUI" {
    type: "ui"
    uiType: "text"
    position: { x: 10, y: 10 }

    bind: {
      text: "`Score: ${state.score}`"
    }
  }

  object "TimerUI" {
    type: "ui"
    uiType: "text"
    position: { x: 10, y: 40 }

    bind: {
      text: "`Time: ${computed.timeFormatted}`",
      color: "state.timeRemaining <= 10 ? '#ff0000' : '#ffffff'"
    }
  }
}
```

## Key Concepts

- **State**: Reactive data that triggers updates
- **Actions**: Functions that modify state
- **Computed**: Derived values from state
- **Watch**: Side effects on state changes
- **Bind**: Connect UI to state reactively
- **Persist**: Save state to storage

## Next Steps

- [Event Handlers Reference](./reference-hsplus-events)
- [Modules & Imports Reference](./reference-hsplus-modules)
- [Interactive Game Comparison](./comparison-interactive-game)
