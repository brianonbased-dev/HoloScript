// Disaster robotics: how hard the next exercise is
// Each scenario is 5 hundredths harder than the one before, up to 100.
// The scene is in `13-disaster-robotics-swarm.holo`, how it behaves in `13-disaster-robotics-swarm.hsplus`; this is what it decides.

function harder(complexity: i32): i32 {
  if (complexity + 5 > 100) { return 100 }
  return complexity + 5
}

function after(start: i32, scenarios: i32): i32 {
  var complexity: i32 = start
  var done: i32 = 0
  while (done < scenarios) {
    complexity = harder(complexity)
    done = done + 1
  }
  return complexity
}

// From 30, ten scenarios later: 80.
function main(): i32 {
  return after(30, 10)
}
