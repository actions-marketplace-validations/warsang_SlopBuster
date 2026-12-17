# Releasing

The npm package, the MCP registry entry and the Gemini CLI extension are three publications of one
version, and the registry refuses to run while the first disagrees with it. This page is the sequence, and
the three files that have to move together.

```mermaid
flowchart TD
  M[a merged change] --> B[bump package.json, server.json and gemini-extension.json together]
  B --> T[the suite, the gate, and a build]
  T --> PUB[npm publish]
  PUB --> REL[publish a GitHub release]
  REL --> REG[registry.yml: mcp-publisher over OIDC]
  REG -->|the two versions disagree| STOP[the workflow exits 1]
  REG -->|they agree| LISTED[the server is listed for that version]
  STOP --> B
```

## What a publish actually ships

`package.json` `files` decides, and it is wider than the entry points:

| Path | Why it travels |
| --- | --- |
| `dist/` | the compiled bins: `slopbuster` and `slopbuster-mcp` |
| `src/` | so a reader can follow a finding to the rule that made it |
| `skills/` | the runbooks an agent installs |
| `docs/` | the pages those runbooks cite |
| `integrations/` | the hook and the plugin manifest |
| `schema/` | the config schema an editor autocompletes from |

So a documentation or skill change is a release-worthy change: consumers of the npm package read the copy
frozen at the published version.

## The sequence

```bash
npm ci
node --test "test/**/*.test.ts"     # the suite
node bin/slopbuster.ts check        # the gate, adapters included
npm run build                       # dist/, which the package entry points use
npm version 0.2.0 --no-git-tag-version   # moves package.json and package-lock.json, never server.json
```

Then set `version` in `server.json` and in `gemini-extension.json` to the same value, because `registry.yml`
compares all three and exits 1 before it contacts the registry. Commit the three in one commit: a package
published at a version the registry never heard of is invisible to MCP clients, a registry entry pointing
at an unpublished version is a broken install, and a Gemini extension whose version is behind its tag never
updates for the people who installed it.

```bash
npm publish                         # needs a maintainer token
gh release create v0.2.0 --title "0.2.0" --notes-file <notes>
```

The release event is what runs `registry.yml`. It authenticates with the workflow's own OIDC identity
(`./mcp-publisher login github-oidc`), which proves the `io.github.warsang` namespace without storing a
token, and publishes with `--skip-existing`, so re-running it for an already listed version is safe.

`gh release create` also leaves the tag behind, which is the second half of the Gemini CLI gallery's
requirements: the crawler looks for a `gemini-extension.json` at the root of a repository that carries the
`gemini-cli-extension` topic, and it crawls tagged repositories. A repository with the manifest and the topic
but no tag is not listed.

## Why there is no publish workflow

Publishing npm needs an `NPM_TOKEN` this repository does not hold, and a workflow that cannot run is worse
than two commands a maintainer types. The registry half is automated because GitHub OIDC makes it possible
without a secret; the npm half is not, because nothing here can mint a token.

Shortcut: `npm publish` stays manual until an `NPM_TOKEN` exists in the repository. Replace it when that
secret is added, which is when the release job can run the publish and this page loses its second half.

## Checklist before you publish

- `package.json` and `server.json` carry the same version, and it is not one already on npm
  (`npm view slopbuster version`).
- `CHANGELOG`-shaped notes exist in the release body, naming what an upgrading user notices.
- `npm pack --dry-run` lists the files you expect from the table above.
- The gate is green on the commit you are publishing, not on the branch you remember.
