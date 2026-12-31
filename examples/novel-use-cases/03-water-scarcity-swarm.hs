// Water scarcity swarm: which sectors need water
// A sector is short of water when its sensors say less than 0.2 on average.
// The scene is in `03-water-scarcity-swarm.holo`, how it behaves in `03-water-scarcity-swarm.hsplus`; this is what it decides.

function isDry(first: f64, second: f64, third: f64): bool {
  return (first + second + third) / 3.0 < 0.2
}

function count(dry: bool): i32 {
  if (dry) { return 1 }
  return 0
}

// One wet reading does not save the first sector; the third is just wet enough: 2 of 3.
function main(): i32 {
  return count(isDry(0.1, 0.1, 0.3)) + count(isDry(0.05, 0.1, 0.15)) + count(isDry(0.2, 0.25, 0.3))
}
