---
name: router-ts-probe
description: Exercise loozo angular-router _generated and _core TypeScript sources in a fresh Node process with the checkout's Angular Router. Use to check a route identity, snapshot, guard, resolver or seeded input before a build. For an AOT or browser claim use router-data-app-probe or router-consumer-probe. Run oracles through oracle-gaps.
---

# Exercise router sources with Angular

Set `skill` to the absolute path of this skill's directory.

Choose the exact installed checkout under review. Work in a disposable archive with its own frozen install for a changed-source comparison. Inspect the package instructions, commit, version, and relevant SPEC and ADR first. Run from the package directory so the project selects its pinned Node runtime. This loader uses Node 24's TypeScript transformation and synchronous module hooks.

```bash
cd "$checkout/packages/angular-router" || exit 1
export PKG="$(pwd -P)"
scripts="$skill/scripts"
node --version
node --experimental-transform-types --import "$scripts/source.mjs" "$scripts/reuse.mjs"
```

The example routes to A, injects a page handle, then reuses the same ActivatedRoute for B. It checks both successful navigations and the actual generated identities before expecting A's data read to throw. Angular can copy route configs. Check the destination carried by the snapshot rather than comparing the config to the original object.

For resolver presence, precedence or the ancestry passed to canActivateChild, run the same command with ancestor.mjs in place of reuse.mjs. It checks Angular's own root, the two generated destinations, a parent's committed undefined and the child's own undefined overriding a defined value. Verify membership with Object.hasOwn before comparing values. A missing property also reads as undefined. The seed shape used for hydration has a separate owner and never goes through this guard.

For another scenario, copy the closer example to scratch and edit the copy. Load Angular's compiler first. Resolve framework dependencies from PKG and load the specific source files by URL. The hook redirects the internal core alias and relative JavaScript specifiers only from the two router source trees. Keep the scope teardown. Start a new process per variant so Angular globals and module singletons start fresh.

Record the observed values or the exact refusal, version and source hashes. Run unchanged, altered and restored copies with the same probe. Verify that a failing variant reaches the intended assertion and the restore matches the original. Identify any controlled premise, such as a custom reuse strategy or a synthetic seed. Use the retained build and browser suites for packaging, rendering and hydration claims.
