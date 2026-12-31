# Hello World

The simplest HoloScript program - a glowing greeting orb.

## The Scene

```holo
composition "Hello World" {
  environment {
    skybox: "gradient"
    ambient_light: 0.5
  }

  object "Greeting" {
    @glowing

    position: [0, 1.5, -2]
    color: "#00ffff"
    glow_intensity: 1.5

    text: "Hello, HoloScript World!"
    animation: "pulse"
  }
}
```

## What This Does

1. **Creates an orb** at eye level, 2 meters in front of the user
2. **Makes it glow** with a cyan color
3. **Displays text** saying "Hello, HoloScript World!"
4. **Pulses** the orb

## Try It

1. Save as `hello-world.holo`
2. Open in VS Code with HoloScript extension
3. Run **HoloScript: Preview Scene**

## Compile Targets

```bash
# Three.js (Web)
holoscript compile hello-world.holo --target threejs

# Unity
holoscript compile hello-world.holo --target unity

# Output
# ├── dist/threejs/hello-world.js
# └── dist/unity/HelloWorld.cs
```

## Next Steps

- Add [@grabbable](/api/traits#grabbable) to make it interactive
- Add [@physics](/api/traits#physics) for realistic movement
- Browse [more examples](/examples/) for advanced patterns
