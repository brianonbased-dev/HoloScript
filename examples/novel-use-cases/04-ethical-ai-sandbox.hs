// Ethical AI sandbox: act, abstain, or be stopped
// A hard norm stops an agent in the most complex dilemmas. Otherwise it acts only when it is sure enough.
// The scene is in `04-ethical-ai-sandbox.holo`, how it behaves in `04-ethical-ai-sandbox.hsplus`; this is what it decides.

// 0: abstain, 1: act, 2: stopped by a norm
function decide(complexity: f64, confidence: f64, hardNorm: bool): i32 {
  if (hardNorm && complexity > 0.8) { return 2 }
  if (confidence > 0.7) { return 1 }
  return 0
}

// Being sure does not help against a hard norm: 2.
function main(): i32 {
  return decide(0.9, 0.95, true)
}
