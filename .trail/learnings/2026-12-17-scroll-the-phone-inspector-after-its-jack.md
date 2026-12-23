---
title: Scroll the phone inspector after its content can reach the requested depth
author: Jack
date: 2026-12-17
branch: recovery/overview-234
id: l-88629297
scope: repo
status: active
src: agent
touches:
  - tests/work-p1-qa-fixes.spec.ts
---

## Decided
Retry the scroll together with the position check. The heading renders before the body is tall enough for the browser to honor the requested position.

## Tried and ruled out
Polling the position alone left it at 547 px. The CI trace showed the inspector details and sessions arriving after the scroll. Changing sticky layout or relaxing the depth assertion would hide the race.

## Watch out
Keep the independent geometry, focus and hit-target assertions. A heading being visible does not imply the full document has loaded.

In the code: tests/work-p1-qa-fixes.spec.ts, phone P1-02, run 49934645740.
