import { defineConfig } from 'vitest/config';

// The first test to load TensorFlow.js pays its cold start (tfjs-node is tried, then the
// pure-JS backend loads), which can exceed vitest's 5 s default on a freshly installed machine.
export default defineConfig({ test: { testTimeout: 30_000, hookTimeout: 30_000 } });
