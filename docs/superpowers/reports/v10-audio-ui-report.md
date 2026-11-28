# V10 audio workbench report

Implemented Task 3 in `src/AudioWorkbench.tsx`, `src/audio-workbench.css`, and `tests/audio-phase-ui-v10.e2e.ts` without resetting the existing workspace.

## Interfaces and behavior

- Required `context: AudioQueueContext` and `phaseContexts: Record<'next' | 'arriving', AudioQueueContext>`; `onApply(file: File | null, library: AudioLibraryState)` returns the complete immutable library snapshot containing both phases.
- `next` / `arriving` tabs expose 预备播报队列 / 到站播报队列. Legacy missing phase appears in next. Add, clear, remove and reorder operate on the visible phase; reorder swaps the correct global array positions even when phases are interleaved.
- Station, terminal label, mismatch action, fallback text and Chinese/English fallback language are editable and persisted. Terminal is explicitly a label. Empty fallback text advertises `{station}` and defaults to current station through the engine; other supported tokens are shown.
- Preview/download compile the selected tab with its complete phase-specific context, including message tokens, using the fifth `renderAudioQueue` context argument. Apply compiles the actual scene and returns both queues. An empty matching actual queue applies `null`, allowing silence to replace an older recording.
- Speech language selection uses the engine's `getAudioFallbackLanguage` helper. New items explicitly default to `zh-CN`; old metadata-derived or explicit values remain untouched. An existing custom locale such as `en-GB` is displayed as an additional option.
- The whole dialog handles file drops centrally, including its fixed footer and nested children; propagation is stopped and the import lock prevents overlapping imports. External scene phase changes synchronize the default editing tab and abort obsolete workbench synthesis.
- Existing metadata, notes, search, sort, current-model priority, waits, volumes and persistence paths remain intact.

## Verification

- RED: the new footer-drop test expected one imported asset and received zero before implementation. The legacy-phase test also reproduced the absent arrival tab. A subsequent run caught count text in tab accessible names; stable phase labels fixed that boundary.
- GREEN after review fixes: `npx playwright test tests/audio-phase-ui-v10.e2e.ts tests/audio-workbench.e2e.ts --reporter=line` → **10/10 passed**, including all three existing workbench tests.
- Review RED→GREEN: an English-metadata legacy item showed Chinese while posting `en-US`, and its arrival-tab `{messageZh}` expansion contained `下一站` rather than `到了`; both failures were observed and then fixed. A separate English-import test observed the incorrect inferred `en-US`, then verified the new explicit Chinese default. The legacy item's `fallbackLanguage` remains absent in IndexedDB after viewing and compiling.
- Actual WAV validation: arrival-tab download was **0.6 s**, application while the scene remained next was **0.2 s**, and changing the scene to arrival regenerated **0.6 s** from the full applied snapshot.
- Browser checks cover scrolled footer drop, nested bubbling drop with exactly one import, legacy data, phase-local reorder/clear, rule persistence, empty apply and external phase synchronization.
- `npm run build` → TypeScript and Vite production build passed.
- Full `npm test` after review fixes → **504 passed, 1 failed**. The remaining assertion was `tests/expanded-data.test.ts` / “a ring arrival keeps an explicitly enabled terminal without circulation text”, expecting the removed automatic arrival terminal prefix. Root and display implementer were notified because that file belongs to Task 1.
- Visual QA: inspected desktop 1440×1080 and mobile 390×844 screenshots. Mobile dialog/body widths equaled scroll widths (376/376 and 361/361), with no horizontal overflow and footer controls visible.

## Remaining concerns

No known workbench defects remain from the focused checks. The unrelated arrival assertion above and the complete integrated browser/MP4 acceptance run remain with root/Task 1. Real system speech synthesis is covered by the engine/server tasks; UI verification covers its configuration and token defaults.
