// Feature modules loaded after the core app starts. Each module exports
// `install(app)` (may be async) and uses the extension API (docs/extension-api.md).
// Add a line per feature, e.g. './satellites.js'. Failures are logged, never fatal.
export const plugins = [
  './learn/index.js',
  './satellites/satellites.js',
  './meteors/meteors.js',
];
