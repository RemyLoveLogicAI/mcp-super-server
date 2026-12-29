# Experimental tools (not part of the build)

These files are early prototypes. They are kept for reference but are excluded
from the `@mss/tools` build (`tsconfig.json` only includes `src/**/*`, and
`experimental` is listed in `exclude`).

Why they were moved out of `src/`:

- `agora-intake-harness.ts`, `direct-voice-bridge.ts`, `handshake-middleware.ts`,
  `pixel-hq-ultra.ts` and `sandbox-factory.ts` import a `tool()` helper from
  `@mss/tools`, which the package does not export, and their handlers have
  untyped parameters.
- `naughty-gate.ts` imported `ToolGate`, `GateContext`, `GateResult` and
  `ToolDescriptor` from `@mss/core/contracts`, which does not export them. It now
  defines those types locally.

`ws`, `@types/ws` and `uuid` are declared in `packages/tools/package.json` so
these files resolve their imports if they are revived.

To bring one back: implement or import a real `tool()` helper, type the handler
parameters, move the file into `src/`, and export it from `src/index.ts`.
