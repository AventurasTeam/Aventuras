import { defineConfig } from 'vitest/config'

// No sveltekit() plugin: plain unit tests of TS logic stay fast. `#lib` resolves through the
// `imports` field in package.json.
export default defineConfig({
  test: {
    environment: 'node',
    // `npm test` runs only `app`: the scripts' tests start git hundreds of times, which takes over
    // a minute on Windows. CI runs both.
    projects: [
      { test: { name: 'app', include: ['src/**/*.test.ts'] } },
      { test: { name: 'scripts', include: ['scripts/**/*.test.{js,ts}'] } },
    ],
  },
})
