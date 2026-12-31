// Heritage museum: what happens to an artifact
// Too damaged and its origin can not be told. Damaged, and it is restored before it is shown.
// The scene is in `12-heritage-revival-museum.holo`, how it behaves in `12-heritage-revival-museum.hsplus`; this is what it decides.

// 0: origin unknown, 1: restore it, 2: show it
function nextStep(condition: f64): i32 {
  if (condition <= 0.2) { return 0 }
  if (condition < 0.7) { return 1 }
  return 2
}

// Worn, but known: 1.
function main(): i32 {
  return nextStep(0.45)
}
