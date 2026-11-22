# Dependency overrides

Why `overrides` in package.json looks the way it does.

Every entry here exists to pull a transitive dependency out of a published
advisory range. npm resolves a transitive package to whatever its parent asks
for, so when the parent has not yet released a bump, an override is the only
way to move it. Each one below names the advisory it answers and the condition
under which it can be deleted -- check that condition before removing an entry,
because dropping one silently reintroduces the vulnerability.

Plain ASCII only, like the rest of this repository.

## Direct dependencies that were bumped instead

These needed no override, only a version bump, and are recorded here because
the reason is not visible from the version number alone:

| Package | To | Advisory |
| --- | --- | --- |
| `next` | 15.5.28 | GHSA-2464-fhr4-w9xw (critical: unauthenticated RCE in the image optimization API when SVG files are served), GHSA-p3m5-59mp-jv5r (App Router server-action DoS), GHSA-4jqv-mc3x-m676 and GHSA-mcj8-r9mp-w47p (SSG/ISR cache poisoning) |
| `nodemailer` | 10.3.1 | Four `addressparser` defects that deliver mail to an address the header does not name (GHSA-85x2-q946-cp5h, GHSA-8c8m-p3m8-cjg8, GHSA-m943-m63m-w62w, GHSA-g73g-hqqh-jr95), plus GHSA-4ffr-jq9g-5ffx (pre-auth DoS in the SMTP AUTH regexes). The addressparser four are the ones that matter here: this app sends real mail to real users. |
| `@azure/identity` | 4.14.1 | Pulls `@azure/msal-node` >= 7.1.0, which fixes GHSA-xcx6-jx8p-x3h5 (the authorization code flow may disclose parameters to an attacker-controlled endpoint). 4.13.2 pinned msal-node to ^5.1.5, so this could not be fixed by an override alone. |
| `zod` | 4.6.7 | GHSA-mrhx-c7xc-m3w5 (memory exhaustion while validating oversized constrained collections). There is no patched 3.x: the fix lands only in 4.6.6, so the major bump is forced. See the note at the bottom. |

## Direct dependencies added for a capability

| Package | Why | What it costs |
| --- | --- | --- |
| `pdfjs-dist` 4.10.38 | Reading text out of uploaded PDFs (`src/lib/knowledge/extract/pdf.ts`). A PDF's text is positioned glyph runs with their own font encodings, usually inside compressed streams; a hand-rolled reader works on the files you tested and silently returns nothing for the rest. Apache-2.0, so it passes the licence gate. | About 37MB installed, plus an optional dependency on `@napi-rs/canvas` (another 33MB of prebuilt native binaries for every platform). Canvas is only used to RASTERISE a page, which this code never does -- it reads `getTextContent()` and nothing else -- but `npm ci` in the Dockerfile installs optional dependencies, so both land in the image. Removing it would mean an override pointing the optional dependency at an empty package, which is the kind of trick that breaks confusingly on the next upgrade; the 33MB is recorded here instead as a known, deliberate cost. |

## The overrides

| Entry | Advisory and reason |
| --- | --- |
| `undici: ^7.30.1` | Seventeen advisories against 7.0.0 - 7.30.0, from TLS certificate validation bypass (GHSA-2m5v-pch6-74hx, GHSA-qrxm-fqhp-jwvm, GHSA-w293-vg96-wgc3) through cache poisoning and cross-user disclosure (GHSA-4w7w-5xrc-9h26, GHSA-2jfj-6hjv-fm6j) to a long tail of DoS. Reached through `@ai-sdk/provider-utils`, which asks for ^7.28.0. |
| `fast-uri: ^3.1.9` | Six advisories: scheme spoofing and injection (GHSA-w74x-v6f9-j3xg, GHSA-333x-w4r6-6crp), host confusion (GHSA-58mr-gqgx-xq4g, GHSA-wjr9-j795-jxcr, GHSA-hrr3-gc8f-f4qj) and path equivalence (GHSA-xhq7-xmqj-769h). Reached through `ajv`, which asks for ^3.0.1. |
| `sharp: ^0.35.5` | GHSA-wq5f-xc86-pv6w, a librsvg flaw (CVE-2026-96889). An optional dependency of `next`, whose range is `^0.34.3 \|\| ^0.35.5`; the override removes the chance of resolving down the 0.34 branch. |
| `source-map-js: ^1.2.2` | GHSA-68fv-2mgg-jv7q, event-loop DoS via indexed source-map section offsets. Reached through `postcss`. |
| `qs: ^6.17.1` | GHSA-6pq8-jhm2-2vcw, uncaught TypeError in `qs.stringify` with `arrayFormat: 'comma'`. Reached through `stripe`. |
| `postcss-selector-parser: ^6.1.5` | GHSA-rj75-hqrm-r3gf, quadratic complexity in flat selector parsing. Needed as an override rather than a bump because `@tailwindcss/typography` pins it to exactly 6.0.10. |
| `@azure/msal-node: ^7.1.2` | GHSA-xcx6-jx8p-x3h5. Redundant today, since `@azure/identity` 4.14.1 already asks for ^7.1.0; kept so that no future path can resolve msal-node back below 7.1.0 without the install failing loudly. |

### `minimatch: ^11.0.3` and the `test-exclude` entry beside it

GHSA-g3hv-75wg-m249 (denial of service via globparts amplification) covers
every minimatch below 11.0.1 -- which, at the time of writing, is every version
anything depends on. The newest eslint asks for ^10.2.6, the newest
`@eslint/eslintrc` for ^3.1.5, the eslint plugins for ^3.1.2: there is no
upgrade path, so the override is the whole fix.

The catch is that minimatch moved its main export to a named one at v7. Its CJS
build now exports `{ minimatch, Minimatch, match, filter, ... }` and the module
object itself is no longer callable, so pre-v7 code written as
`require('minimatch')(path, pattern)` throws a TypeError under this override.
Every consumer in this tree was checked against that:

- eslint, `@eslint/eslintrc` and `@humanwhocodes/config-array` destructure
  `{ Minimatch }`, and glob 7 reads `minimatch.Minimatch` -- all fine, the
  named exports still exist.
- `multimatch` calls `minimatch.match(...)`, which v11 still exports -- fine.
  (It is only reachable through `javascript-obfuscator`, an optional dependency
  of `capjs-core`.)
- `test-exclude` 6 calls `minimatch(...)` as a callable default, and would
  throw. It is the one real incompatibility.

`test-exclude` is how `babel-plugin-istanbul` decides which files to
instrument, so the breakage would only appear under `jest --coverage` -- a
plain `npm test` would stay green and hide it. Hence:

```json
"test-exclude": { ".": "^8.0.0", "glob": "^14.0.3" }
```

Version 8 imports `{ minimatch }` and keeps the same `TestExclude` class, so
`babel-plugin-istanbul` 6 is unaffected. It does pull `glob` ^13.0.6, which is
inside GHSA-3g3m-2fjr-6pw4 (>= 9.0.0 <= 14.0.1), so its glob is pinned forward
to 14. That pin is deliberately scoped to `test-exclude` rather than global:
jest 29 reaches `glob` 7 by five other paths, glob 7 is outside the advisory
range, and a global glob 14 would replace a callback API with a promise one and
break the runner.

Both entries can go once eslint and jest depend on minimatch >= 11.0.1
themselves. Verify with `jest --coverage`, not `npm test`.

### `deepmerge: 4.1.2` -- a deliberate downgrade

GHSA-gcqx-w48m-w2h4 (`mergeObject()` allows prototype poisoning of returned
objects) covers 4.2.0 through 4.3.1, and 4.3.1 is the newest release there is.
There is no version to move forward to, so this moves back instead: 4.1.2
predates the regression and is outside the range.

Its only consumer is `jest-config`, which asks for ^4.2.2 and uses
`deepmerge(a, b, { isMergeableObject })` -- an option 4.1.2 supports. Dev-only;
nothing ships it.

Replace this with a forward bump as soon as deepmerge publishes above 4.3.1.

## Note on the zod 4 bump

zod 4 keeps every API this codebase uses, including the ones it deprecates
(`z.string().email()`, `.uuid()`, `.datetime()`, `.strip()`, `z.ZodIssueCode`),
and the codebase already read validation failures through `error.issues` rather
than the `error.errors` alias that v4 drops. One thing did change: `z.ZodTypeAny`
now parses to `unknown` where v3 parsed to `any`, which surfaced in
`parseActivityContent` in `src/lib/course-builder/schemas.ts` -- see the comment
there.

Error message text also changed (`Invalid input: expected string, received
number` where v3 said `Expected string, received number`). Several API routes
return `issue.message` straight to the client, so user-visible validation
wording shifted slightly. No test asserted on it.
