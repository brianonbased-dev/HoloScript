---
'@holoscript/framework': patch
'@holoscript/mcp-server': patch
---

HoloMesh marketplace listings and purchase records survive a restart. They were saved empty, and a team saved that way could not list anything again on PostgreSQL. They are now plain lists on the team, and `KnowledgeMarketplace` can work on lists it is given. Listing ids are no longer a running number, and a listing is sold once, also when two servers act at the same moment.
