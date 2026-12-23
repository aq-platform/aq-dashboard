# Work label contract follow-up

Task `4f42bfc4-7aac-4745-8b5b-319a44820b8b`, follow-up to `30034cff`, checked 2026-12-16 against dashboard baseline `cdead43dc352abf3f7eaed6805d56761c7b809ec` and approved read-only AQ Server #572 source `ec2f4a7e854379950d935d76fd1daf8e896ed8a2`.

## Contract and implementation

[Contract comparison and fixture provenance](../../contracts/proposed/work-label-progress/README.md) records every progress field, request selector, bounds, adapter validation differences and the four byte-identical sample files. Server examples originated in dashboard `9f54a24754bd2d6359799df198098d597a1d3f95`; they are sample expectations, not live captures. Server protocol and implementation were read in `/aq/projects/a22afccc-d61a-5f77-aef8-9fd73311c68a`; that checkout was not changed and no Server build was needed.

The single Find tasks field submits plain terms as `q` (server union of title/body text and exact label membership) and `label:<value>` as `label` with no `q`. The field, label summary, state controls, page layout and routes are unchanged. No new label page or controls were added. Readiness chips and counts belong to task `ada62696` and were not changed.

The query cache includes the search and label. Both list implementations retain scope and filters in URLs; Gantt sends search and exact label to each scoped project's task list, marks server matches and includes related dependency context. The all-project Gantt reads project task lists rather than the compact all-project endpoint. Gantt retains the List lifecycle/Running selection in the URL for a return to List; the dependency timeline does not apply that List chip predicate. Its existing unfinished-task and dependency-context behavior is preserved.

All-project List with `state=running` and a nonempty search uses `/api/human/work/tasks` with `state=running` and `q` or `label` in the same request. Without search it retains the existing swarm-based Running list. Project List applies Running using the task page's `executions` (active task held by an unended attempt); its Graph list request carries `q`/`label`, and open-page scanning and the execution predicate remain local. This distinction is already in the baseline; changing readiness integration is outside this task.

Project task rows expose Graph `labels` and can offer chips, as can the inspector. The compact all-project task response omits labels, so those rows cannot expose label chips. Exact search remains available through Find tasks; there is no speculative detail fetch or fabricated chip data.

## Regression coverage and checks

`src/features/work/LabelProgress.test.tsx` adds a project/all-project × List/Gantt matrix for title text, a plain label, an exact label and clearing. It checks the actual query parameters, URL scope/state/view, one search field, server matches in List and Gantt, and project-scoped progress. Clearing can reuse a cached unfiltered query, so a new network request is not required. Two additional all-project cases verify Running together with plain/exact label search, the rendered Running row, and preservation across a Gantt/List round trip. A project case verifies that exact label search combines with execution facts to show only the running task. Existing coverage verifies combined text + exact label + completed state, reload/back/forward, chip links, server totals, unavailable reads and ignored label filters.

Fixture comparison command (exit 0, all four files byte-identical):

```sh
for file in contracts/proposed/work-label-progress/*.json; do cmp "$file" "/aq/projects/a22afccc-d61a-5f77-aef8-9fd73311c68a/protocol/human-graph/v1/examples/work-label-progress/${file##*/}" || exit; done
sha256sum contracts/proposed/work-label-progress/*.json
```

The SHA-256 command exited 0; digests are in the contract README. Build caches and dependencies are under `/tmp`, linked through ignored `node_modules`; no application build output is retained in this workspace.

Final local verification (all commands run from `/aq/work`):

| Exact command | Outcome |
| --- | --- |
| `pnpm test -- src/features/work/LabelProgress.test.tsx src/api/adapters/labelProgress.test.ts src/features/work/taskWork.test.ts` | Exit 0; 3 files, 59 tests passed, including 7 added cases. |
| `pnpm typecheck` | Exit 0; application, Node and test TypeScript projects checked. |
| `pnpm lint` | Exit 0; repository build/release script syntax lint passed (this script does not lint TS/TSX). |
| `test -d /opt/aq-browser` | Exit 1; browser absent, so no local screenshots/preflight. |

The test run emits jsdom's existing `HTMLCanvasElement.getContext()` warning; assertions pass. Earlier iterations failed on dependency linking and new test setup/assertions (project-list capability, cached clearing, nested chip list items); those were corrected before the final successful run. Dependencies used the frozen lockfile and `/tmp/aq-pnpm-store`. No dependency versions changed. No full suite, application build, Server tests or release preflight was run; no runtime code changed. The final source diff was read with `diff -u` against pre-edit copies because this checkout has no `.git`; `/aq/main` is also absent.

## Desktop and phone evidence

The assignment's operator evidence is the source for unchanged deployed UI, dashboard `cdead43d`:

| Evidence supplied by operator | Coverage |
| --- | --- |
| List and Gantt in project and all-project scopes | Current Find tasks workflow and scope/view composition |
| 1440px desktop and 390px phone filter and summary screenshots | Existing responsive filter and summary presentation |
| Successful Running + exact label request | Deployed combined-filter request |
| All four sample fixtures matched Server byte for byte | Independently reproduced locally at the approved pin |
| Release preflight passed Overview and Providers | Preview route skipped because no result was configured |

No screenshot filenames, URLs or preflight command transcript were supplied in the brief; this record attributes that evidence to the operator rather than claiming a new browser run or independent visual review. `test -d /opt/aq-browser` fails in this sandbox (no installed browser). No browser was downloaded and no local screenshots were taken. The source changes are tests, comments and documentation, so there is no changed visual subset requiring new screenshots. Existing UI differences and full-page design acceptance remain as recorded by the operator.

For a future UI or readiness change, recheck desktop 1440px and phone 390px in both scopes and views: enter plain text/label, submit exact `label:...`, clear it, combine Running with label in List, switch views and return, and expand the label summary. Check request filters, readable text, no clipping, keyboard/touch clearing and visible navigation exits. A configured result preview remains a release preflight follow-up.

## Release preflight and commands (reference only)

No release, tag, push or deployment was performed. Operator preflight on `cdead43d` passed Overview and Providers with preview explicitly skipped, per the brief; that is not a full preview check or a new candidate preflight. This sandbox has no browser or configured target/result, so a fresh live/candidate preflight cannot be run here. The repository's [release instructions](../release-preflight.md) and `.github/workflows/release.yml` remain authoritative.

Commands for the release operator, not executed by this task (set the variables to the approved target and an existing preview-bearing result):

```sh
pnpm lint
pnpm typecheck
pnpm test
VITE_SCOPED_PLAYBOOKS=true pnpm test
VITE_SCOPED_PLAYBOOKS=true pnpm build
pnpm exec playwright install --with-deps chromium
pnpm release:preflight --target "$AQ_RELEASE_TARGET_URL" --bundle dist --result "$AQ_RELEASE_RESULT"
# After the authorized release/deployment, verify the served digest and preview:
pnpm release:preflight --target "$AQ_RELEASE_TARGET_URL" --live --expect-digest "$AQ_RELEASE_EXPECT_DIGEST" --result "$AQ_RELEASE_RESULT"
```

The existing tag-triggered Dashboard release workflow builds the official manifest/archive and runs candidate preflight before publication. Do not omit its configured preview check for a release; `--no-result` records an explicit skipped route only. Publishing or changing Server's dashboard pin is not part of this task.
