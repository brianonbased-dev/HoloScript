---
'@holoscript/absorb-service': patch
---

Amazon secret keys are now masked wherever a file names them, in code, JSON, XML, `.env` files and commands. So are secrets of other storage services under Amazon's names, when quoted or when they hold `=`. Any quoted value whose name ends in `secret`, and `AWS_SESSION_TOKEN`, is masked too. Saved graphs from older versions are rebuilt once; the old files stay on disk until cache cleanup, so replace any key they may hold.
