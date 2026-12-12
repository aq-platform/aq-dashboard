# Scoped playbooks D5

Delivered behind the existing default-off `VITE_SCOPED_PLAYBOOKS` flag, against contract mocks:

- Render Description Markdown and edit it in a plain textarea. Save sends exact Markdown and its read revision, without compiling. A stale save preserves the draft and requires explicit reload.
- After Save, ask whether to Compile or Not now. Compile sends the saved revision; shared query invalidation refreshes the tree to Compiling. Not now retains Edited and not compiled.
- Children read their parent's description by parent ID, read-only, with a parent link.
- Add asks only for name, scope and purpose. It presets Server or the selected project, uses the chosen scope, then opens the created ID's Description tab.
- Delete confirms first, supports 204, and lists all assignments from a `playbook_assigned` refusal with project/default and role Settings links.
- Unsaved text uses the existing warning helper, router blocking and beforeunload. Stay preserves the draft; navigation requires explicit discard.

## Integration

Resolved the four startup merge conflicts in ScopedLibrary.tsx, ScopedLibrary.module.css, ScopedLibrary.test.tsx and scopedPlaybooks.ts. Preserved main's Compile and Versions views and its handler factory. Description uses the current shared read hook and `playbookTab` URL parameter. Tab changes create history entries so Back participates in the unsaved-text guard. Add and Delete clear stale step selection. Mock description writes share the factory's playbook/revision state with existing compile/history routes; compile-version descriptions remain separate.

## Checks in this sandbox

```sh
pnpm typecheck
# passed
pnpm test src/features/playbooks/ScopedEditing.test.tsx src/features/playbooks/ScopedLibrary.test.tsx src/features/playbooks/Playbooks.test.tsx
# 35 passed, including current Compile/Versions and flag-off regressions
pnpm test src/features/playbooks/ScopedEditing.test.tsx
# final expanded D5 tests: 9 passed
VITE_SCOPED_PLAYBOOKS=true VITE_FIXTURE_BUILD=true pnpm exec vite build --mode mock --outDir /tmp/aq-scoped-dist
# passed; existing chunk-size advisory
pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort --outDir /tmp/aq-scoped-dist
# served the compiled fixture build for browser checks
```

The added chosen-scope test initially failed because its Scope selector matched both shell and dialog; scoped the selector to the dialog and used the available project fixture, then reran successfully. jsdom also emits its existing canvas getContext advisory.

Dependencies, browser downloads, extracted Debian browser libraries, fonts, caches and build outputs reside under `/tmp`. Checks used a temporary `node_modules` symlink to `/tmp/aq-d5-node_modules`, removed before handoff.

Browser environment and command:

```sh
export FONTCONFIG_FILE=/tmp/aq-fonts.conf
export LD_LIBRARY_PATH=/tmp/aq-browser-libs/usr/lib/x86_64-linux-gnu:/tmp/aq-browser-libs/lib/x86_64-linux-gnu
export VITE_SCOPED_PLAYBOOKS=true
export PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright
pnpm exec playwright test tests/scoped-playbooks.spec.ts --grep 'description editing' --output=/tmp/aq-d5-results --workers=2
# 3 passed: 1440, 390 and 320 pixels, no D5 axe violations or page overflow
```

## Visual subset and limits

Reference: docs/design/06-playbooks.png, product design section 8 and the existing scoped library composition. Delivered subset: Description editor, compile prompt, Add/Delete dialogs and unsaved-text warning. Existing shared tokens, desktop panes and compact list/detail navigation are retained.

The D5 axe checks exclude the existing D2 tree and check editor/dialog reflow and WCAG A/AA at 1440, 390 and 320 pixels. Full-page tree accessibility is outside this increment and was not requalified here. No live server or Settings assignment editor was verified. Settings links carry project scope and role to the existing route. No commit, push or AQ result-client invocation was performed.

Reviewed actual compiled-preview captures: `/tmp/scoped-description-1440.png`, `/tmp/scoped-description-390.png`, `/tmp/scoped-add-320.png`, `/tmp/scoped-delete-390.png`, plus viewport-only `/tmp/scoped-add-320-viewport.png` and `/tmp/scoped-description-320-viewport.png`. Reviewer: implementation agent. The editor preserves desktop pane proportions; phone controls and modal content wrap within the viewport and remain reachable by scrolling. Full-page captures include fixed-navigation artifacts, so viewport-only captures were checked separately. Captures and browser traces remain outside the retained worktree.
