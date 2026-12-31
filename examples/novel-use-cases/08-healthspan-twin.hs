// Healthspan twin: does a reading call for an alert
// A reading is declining when it is under four fifths of the last three on average.
// The scene is in `08-healthspan-twin.holo`, how it behaves in `08-healthspan-twin.hsplus`; this is what it decides.

// 0: too few readings to say, 1: stable, 2: declining
function trend(readings: i32, first: f64, second: f64, latest: f64): i32 {
  if (readings < 3) { return 0 }
  if (latest < (first + second + latest) / 3.0 * 0.8) { return 2 }
  return 1
}

// 60, 60 and then 40: the average is 53.3, and 40 is under 42.7. So 2.
function main(): i32 {
  return trend(3, 60.0, 60.0, 40.0)
}
