---
'@holoscript/engine': patch
---

A shut valve in `HydraulicSolver` lets nothing through. Before, the pipe still carried all the water that was asked for, at an impossible pressure. What it cuts off has its elevation as head, and `getStats().unserved` and `getUnserved()` name the junctions that ask for water and get none.
