---
"@invinite-org/chartlang-host-worker": patch
---

The package now asks for the exact runtime, core and adapter-kit whose code its `worker-boot.js` contains, so a new runtime always brings a new host-worker with it. Until 1.8.2 a runtime release could leave the older one in the worker. The first line of `worker-boot.js` names the versions inside.
