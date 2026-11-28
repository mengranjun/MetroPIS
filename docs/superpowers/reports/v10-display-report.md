# V10 display and arrival wording

- Root causes: `buildMessageParts` created its generated terminal prefix without checking the playback phase; generic and line 4 arrivals reused it. The shared TV card explicitly mapped default arrival headings to `到站 / Now at`.
- Fix: generate that prefix only during `next`; map the TV default arrival headings to `当前站 / Current Station`. Next-phase wording, editable terminal templates, literal custom messages, legacy arrival text, explicit custom headings, blank headings, and padded custom headings retain their behavior. Case variants of the old English default remain recognized on arrival.
- Production files: `src/data.ts`, `src/renderer.ts` (one changed line each, layered over the existing dirty workspace).
- Regression files: `tests/arrival-display-v10.test.ts`, `tests/arrival-tv-v10.e2e.ts`. No existing tests required changes.

## Evidence

- Before implementation: `npm test -- tests/arrival-display-v10.test.ts --reporter=dot` failed with **106 failed / 175 passed**, showing `本次终点站…` in ordinary arrivals and endpoint arrivals with terminal templates disabled.
- Before implementation: `npx playwright test tests/arrival-tv-v10.e2e.ts --reporter=line` failed both tests because the real Canvas TV headings were `到站 / Now at`.
- After implementation: `npm test -- tests/arrival-display-v10.test.ts src/data.test.ts tests/terminal-arrival.test.ts tests/announcements-v6.test.ts tests/announcements-v9.test.ts --reporter=dot` passed **401 tests across 5 files**.
- After implementation: `npx playwright test tests/arrival-tv-v10.e2e.ts --reporter=line` passed **2 tests**. Real canvas drawing is exercised in **672 cases**: 56 presets × 2 phases × 2 station types, plus 56 presets × 8 default/custom/blank/casing combinations.
- `git diff --check -- src/data.ts src/renderer.ts tests/arrival-display-v10.test.ts tests/arrival-tv-v10.e2e.ts` passed.

Full-suite and production-build validation are delegated to the parent agent to avoid duplicate concurrent runs. Playwright emitted only the environment's existing `NO_COLOR` / `FORCE_COLOR` warning. No known functional concern remains within this task's scope.
