# V10 audio rules report

Task 2 implemented in `src/audio-library.ts`, `tests/audio-conditions-v10.test.ts`, and `tests/audio-conditions-v10.e2e.ts`. Prior dirty work remains intact; no commit, reset, UI, App, or server edits were made by this implementer.

## Contract

- `AudioQueueItem` adds optional `phase`, `terminalTag`, `station`, `mismatch`, `fallbackText`, and `fallbackLanguage`, with backward-compatible IndexedDB validation.
- `AudioQueueContext = { phase: 'next' | 'arriving'; station: string; stationEn: string; messageZh: string; messageEn: string }`.
- `resolveAudioQueue(queue: readonly AudioQueueItem[], context: AudioQueueContext): AudioQueueItem[]` removes disabled, wrong-phase, and mismatched skip entries without changing its input. Missing phase means next. Whitespace-only station means all stations. Station comparisons trim both Chinese station values. Terminal tags do not filter.
- `getAudioFallbackLanguage(item: AudioQueueItem, asset: AudioAsset): string` exposes the same language resolution used internally by synthesis, so the workbench can display the effective language for legacy entries.
- `renderAudioQueue(assets, queue, signal?, onProgress?, queueContext?)` preserves the original four parameter types and its `Promise<File>` return. Without context all enabled entries retain legacy behavior. With context skipped entries contribute neither waits nor decode operations. Empty resolution retains the existing empty-queue error; callers can use the resolver first and represent silence with `null`.
- A mismatched speak entry reads no original recording bytes and uses `POST /api/speech` with `{ text, language }`, decoding the returned WAV and applying the existing wait, volume, duration limit, and output format. Source-cache entries and generated speech remain separate, including when one asset appears as both recorded and spoken entries.
- Empty/whitespace fallback text means `{station}`. Supported substitutions: `{station}`, `{stationEn}`, `{messageZh}`, `{messageEn}`. Plain/custom text, quotes, and control characters travel through JSON.
- English/Chinese language labels normalize to `en-US`/`zh-CN`. An explicit valid BCP47 culture is canonicalized and preserved, including `en-GB`. Explicit language overrides metadata. Unspecified language defaults to Chinese except English metadata. Invalid explicit languages and synthesis failures remain visible; no wrong-station recording fallback occurs.
- Speech fetch and response-body reads share a 35-second deadline, allowing the server's 30-second error to arrive. Parent abort cancels the HTTP request, closes the decoder, and preserves `AbortError`. Deadline abort cancels the HTTP request and produces a visible timeout error.

## Verification

RED before implementation:

- `npm test -- tests/audio-conditions-v10.test.ts`: 12 expected failures/1 existing compatibility pass. Missing helper, missing optional-field validation, and old recording-decode path reproduced the missing behavior. An initially deferred rejection assertion warning was corrected in the test before GREEN.
- `npx playwright test tests/audio-conditions-v10.e2e.ts`: 4 expected failures. Demonstrated missing resolver, skipped waits counted into 600 seconds, absent speech requests, and silent fallback to playable original recording on speech failure.

GREEN after implementation:

- `npm test -- tests/audio-conditions-v10.test.ts tests/audio-library.test.ts`: **24/24 passed**, including new selection/validation/cancel/deadline cases and all 11 legacy unit tests.
- `npx playwright test tests/audio-conditions-v10.e2e.ts tests/audio-library.e2e.ts`: **9/9 passed**, including new tests and all five legacy browser cases.
- Actual browser Web Audio codec and IndexedDB are exercised. Speech HTTP responses are deterministic real PCM WAV fixtures. Assertions verify output sample amplitudes, waits, total frames, mixed speech/recording sources, persisted source bytes and metadata, both phases, preserved prior library after invalid edits, language/template payloads, and a visible server failure.

Full-suite tests, production build, native speech, and App/UI/MP4 integration checks remain with the root implementer as explicitly requested to avoid racing active integration changes. No focused failures remain.

## Rulings and concerns

- Preserve legacy entries without rewriting phase into storage; default them at selection time. This retains source data and requires no database migration/version change.
- Preserve explicit BCP47 languages and use a 35-second client deadline after coordination with the server owner.
- The engine intentionally keeps the legacy empty-render error; App/workbench must resolve first and use silence (`null`) when no item applies.
- Native Windows synthesis and unsupported installed voices are server/integration responsibilities. Deterministic engine browser tests do not claim to validate installed voices.

## Review follow-up: workbench language display

Root review identified that the workbench displayed Chinese for an English-metadata legacy entry whose synthesis used English. The existing language resolver is now exported as `getAudioFallbackLanguage(item, asset)` and synthesis calls that same helper. Behavior remains unchanged; UI can display the resolved language and explicitly default newly added entries to Chinese.

- RED: two new helper tests failed with `getAudioFallbackLanguage is not a function`; all existing 13 focused tests remained green.
- GREEN: `npm test -- tests/audio-conditions-v10.test.ts tests/audio-library.test.ts` passed **26/26**, including English metadata → `en-US` and explicit Chinese overriding English metadata → `zh-CN`.
- Browser regression: `npx playwright test tests/audio-conditions-v10.e2e.ts tests/audio-library.e2e.ts` passed **9/9** after the export/internal-call change.
- Scope stayed limited to the audio engine, its focused unit tests, and this report. UI changes belong to the workbench implementer.
