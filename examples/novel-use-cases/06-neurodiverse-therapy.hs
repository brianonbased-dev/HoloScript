// Neurodiverse therapy: how much the room should do
// A guest who is overwhelmed gets a calmer room at once, whatever else is true.
// The scene is in `06-neurodiverse-therapy.holo`, how it behaves in `06-neurodiverse-therapy.hsplus`; this is what it decides.

// 1 to 5: how strong light and sound are
function nextIntensity(now: i32, stress: f64, comfort: f64): i32 {
  if (stress > 0.8) { return 1 }
  if (stress > 0.5 && now > 1) { return now - 1 }
  if (comfort > 0.75 && now < 5) { return now + 1 }
  return now
}

// Calm and at ease, so a step up: 4.
function main(): i32 {
  return nextIntensity(3, 0.2, 0.9)
}
