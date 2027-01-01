---
"@invinite-org/chartlang-compiler": minor
"@invinite-org/chartlang-host-worker": minor
"@invinite-org/chartlang-runtime": minor
"@invinite-org/chartlang-adapter-kit": minor
"@invinite-org/chartlang-host-quickjs": patch
---

A runtime error can now name the line in the author's script. Compile with `sourcemap: "external"`, pass the map to `createWorkerHost(...).load()` and set the new `onScriptError`: it gets `{ message, source, line, column }`. Without it, `onWorkerError` gets every error as before. A consumer with its own worker uses the new exports `readScriptErrorPositions` and `createScriptPositionMapper`.

An error in an imported script or in a second export does not stop the script. Its `dep-error` diagnostic now names the line as `sourcePosition`, on the first bar it happens, and it waits for the next drain. For a worker of your own: `createScriptRunner` takes `locateScriptError`, and the diagnostic carries `positions`.

The compiler's sourcemap was wrong: it led to the compiler's printed text, not to the author's, and listed core's files under paths of the build machine. It now leads to the lines the author wrote, in imported `.chart` files too, and holds those files alone. `moduleSource` is unchanged, with and without a map.

The message of a worker error no longer contains the `data:` address of the module.
