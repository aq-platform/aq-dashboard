# Scoped playbooks D5

Implemented only behind the existing, default-off `VITE_SCOPED_PLAYBOOKS` flag:

- Description Markdown rendering and plain-text editing. Save sends the exact text and the description's read revision, preserves drafts on conflict, and offers explicit reload. Saving does not compile.
- A saved edit asks whether to Compile or Not now. Compile uses the returned revision; library reads refresh to show compiling or edited and not compiled.
- Children read their parent's description by the parent ID, read-only, with a parent link.
- Add asks only for name, scope and purpose, presets the selected project or Server, and opens the created ID's Description tab.
- Delete confirms before requesting deletion, supports 204, and lists every assignment from a `playbook_assigned` refusal with scoped Settings links.
- Description drafts use the existing unsaved-warning helper with router blocking and beforeunload. Tabs use URL state so switching tabs, selecting another node, Back and leaving the page all go through the guard.
- Stateful deterministic contract mocks cover the new routes; no real compile or server mutation was performed.

## Checks

Commands run from `/aq/work`:

```sh
pnpm typecheck
# passed
pnpm test src/features/playbooks/ScopedEditing.test.tsx src/features/playbooks/ScopedLibrary.test.tsx src/features/playbooks/Playbooks.test.tsx
# 27 passed, including existing flag-off tests
pnpm test src/features/playbooks/ScopedEditing.test.tsx
# final D5 run: 8 passed
VITE_SCOPED_PLAYBOOKS=true VITE_FIXTURE_BUILD=true pnpm exec vite build --mode mock --outDir /tmp/aq-scoped-dist
# passed; existing chunk-size advisory
pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort --outDir /tmp/aq-scoped-dist
# served the compiled fixture build for browser checks
```

The sandbox had no Chromium libraries or fonts. Browser binaries, Debian packages extracted without system installation, fonts and caches were supplied under `/tmp`. Browser commands used this environment:

```sh
export FONTCONFIG_FILE=/tmp/aq-fonts.conf
export LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu
export VITE_SCOPED_PLAYBOOKS=true
export PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright
pnpm exec playwright test tests/scoped-playbooks.spec.ts --grep 'description editing' --output=/tmp/aq-d5-results --workers=2
# 3 passed: 1440, 390 and 320 pixels; reflow, edit guard, save/compile, delete refusal, add, WCAG A/AA
```

The new D5 axe checks exclude the unchanged D2 tree. The existing workflow checks remain unchanged and still check the tree. The initial whole-file browser run could not launch without shared libraries. After supplying libraries, it reported the pre-existing tree label-content-name-mismatch violations, plus spacing issues in D5 that were fixed before the successful final D5 run. Initial component/type checks also caught a duplicated tab parameter and test/type mistakes, corrected before the passing checks above.

For baseline confirmation, copied the read-only `/aq/main` source to `/tmp/aq-baseline`, built it with the same fixture flags into `/tmp/aq-baseline-dist`, and served it on 4179. With the environment above:

```sh
PW_PORT=4179 pnpm exec playwright test tests/scoped-playbooks.spec.ts --grep 'scoped workflow' --output=/tmp/aq-baseline-results --workers=2
# 3 failed with the same label-content-name-mismatch violations in the D2 tree
cmp /aq/main/src/features/playbooks/ScopedTree.tsx src/features/playbooks/ScopedTree.tsx
# passed (unchanged)
```

## Visual review and limits

Reference: `docs/design/06-playbooks.png`, product design section 8 and the existing scoped library composition. Delivered subset: Description editor, compile prompt, Add and Delete dialogs; existing pane widths, tokens and mobile list/detail navigation retained. Reviewed actual compiled-fixture desktop and phone captures under `/tmp/scoped-description-{1440,390,320}.png`, `/tmp/scoped-add-390.png`, `/tmp/scoped-delete-390.png`, and viewport-only `/tmp/scoped-add-390-viewport.png` and `/tmp/scoped-description-390-viewport.png`. Text and controls reflow; modal controls fit the phone viewport. Reviewer: implementation agent. Captures and build outputs remain outside the worktree.

No live server integration or new Settings assignment editor was verified. Settings links carry the project scope and role to the existing Settings route. Full-page WCAG acceptance remains limited by the baseline D2 tree violations. Compile/Versions history remains the separate ticket's shell. No commit, push or result-client invocation was performed.
