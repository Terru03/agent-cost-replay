# Contributing

Look at the [open issues](https://github.com/sonnypyo/agent-cost-replay/issues) or submit a minimal synthetic fixture. Never attach private usage files, prompts, paths, account information, confidential prices or identifiers.

## Local checks

1. Install Node.js 22 or 24 and run `npm ci --ignore-scripts`.
2. Add a failing example under `test/`. Derive expected token splits and amounts independently.
3. Run `npm test`, `npm run demo` and `npm run test:browser`. The browser check uses installed Chrome, in-memory files and a fresh profile. Set `SCREENSHOTS` to an existing directory for captures.
4. Serve the playground with `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs` if needed.
5. Explain upstream evidence, version, accounting assumptions, input limits and redaction tests. Update the English and Korean instructions when behavior changes.

## Optional Gemini CLI Core check

In a disposable checkout with Node 22, install the specific version without modifying dependency declarations or the lockfile. This separate integration uses internal formatter paths that may move in future versions. It is excluded from the runtime package and the default tests.

```sh
npm install --ignore-scripts --no-save --package-lock=false --omit=optional @google/gemini-cli-core@0.73.0
node checks/gemini-core.mjs
```

The test supplies three invented API events, two model keys and a synthetic response. It checks the resulting 2,794 tokens, category splits and absence of fixture identifiers. It requires no Google account or live inference.

Keep core code dependency-free. Do not add file discovery, telemetry, a price feed or raw-record logging. Contributions are licensed under MIT.
