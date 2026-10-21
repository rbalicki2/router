---
'@tanstack/router-plugin': minor
---

Export `parseSplitModuleId` and `createSplitModuleId`, which read and create the ids of the modules the code splitter creates (`posts.tsx?tsr-split=component`), so build tooling can tell which route file and split grouping each chunk holds without parsing the `tsr-split` query itself.
