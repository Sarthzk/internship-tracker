import { defineConfig } from "vitest/config";

// Plain unit tests: no Worker runtime, no network. Add the Workers pool when D1 tests arrive (W3).
export default defineConfig({ test: { include: ["app/**/*.test.ts", "workers/**/*.test.ts"] } });
