// Robot training: is a skill ready for the real robot
// It must have been tried often enough, succeed often enough, and lose little on the way to reality.
// The scene is in `05-robot-training-metaverse.holo`, how it behaves in `05-robot-training-metaverse.hsplus`; this is what it decides.

// 0: train on, 1: ready to be tried on the robot
function readyToTransfer(successes: i32, episodes: i32, window: i32, percentNeeded: i32): i32 {
  if (episodes < window) { return 0 }
  if (successes * 100 >= percentNeeded * episodes) { return 1 }
  return 0
}

// 0: train on, 1: try it on the robot, 2: it holds there too
function stage(successes: i32, episodes: i32, gap: f64, gapAllowed: f64): i32 {
  if (readyToTransfer(successes, episodes, 20, 85) == 0) { return 0 }
  if (gap <= gapAllowed) { return 2 }
  return 1
}

// 17 of 20 is just enough, and the gap is within what is allowed: 2.
function main(): i32 {
  return stage(17, 20, 0.25, 0.3)
}
