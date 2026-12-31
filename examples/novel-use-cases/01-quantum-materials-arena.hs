// Quantum materials arena: which candidate ranks first
// A simulated material scores by how near its energy is to -1.17, times how sure the run was.
// The scene is in `01-quantum-materials-arena.holo`, how it behaves in `01-quantum-materials-arena.hsplus`; this is what it decides.

function distance(a: f64, b: f64): f64 {
  if (a > b) { return a - b }
  return b - a
}

function score(energy: f64, fidelity: f64): f64 {
  return (1.0 - distance(energy, 0.0 - 1.17)) * fidelity
}

// 1 or 2: the better of two. A tie stays with the first.
function better(firstEnergy: f64, firstFidelity: f64, secondEnergy: f64, secondFidelity: f64): i32 {
  if (score(secondEnergy, secondFidelity) > score(firstEnergy, firstFidelity)) { return 2 }
  return 1
}

// The first is nearer to the energy, but its run was much less sure: 2.
function main(): i32 {
  return better(0.0 - 1.17, 0.6, 0.0 - 1.07, 0.95)
}
