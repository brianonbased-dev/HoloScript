// Wildfire response: whom to send
// A faint reading is not a fire. A strong fire takes helicopters, a weaker one a crew on the ground.
// The scene is in `07-wildfire-response-swarm.holo`, how it behaves in `07-wildfire-response-swarm.hsplus`; this is what it decides.

// 0: no fire, 1: ground crew, 2: helicopter, 3: a fire, and nobody free
function dispatch(intensity: f64, crewsFree: i32, helicoptersFree: i32): i32 {
  if (intensity <= 0.3) { return 0 }
  if (intensity > 0.7) {
    if (helicoptersFree > 0) { return 2 }
    return 3
  }
  if (crewsFree > 0) { return 1 }
  return 3
}

// A strong fire, and the only helicopter is out. The crews are not sent into it: 3.
function main(): i32 {
  return dispatch(0.8, 4, 0)
}
