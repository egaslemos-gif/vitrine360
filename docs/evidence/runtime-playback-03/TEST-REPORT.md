# RUNTIME-PLAYBACK-03 — TEST REPORT

Passed: 48/48

| ID | Name | Result |
|----|------|--------|
| PLAYLIST-001 | ordered progression | PASS |
| PLAYLIST-002 | last item repeat NONE → ENDED | PASS |
| PLAYLIST-003 | last item repeat PLAYLIST wraps | PASS |
| PLAYLIST-004 | repeat ITEM | PASS |
| PLAYLIST-005 | single item modes | PASS |
| PLAYLIST-006 | empty playlist | PASS |
| PLAYLIST-007 | previous from middle | PASS |
| PLAYLIST-008 | previous threshold | PASS |
| PLAYLIST-009 | restart | PASS |
| PLAYLIST-010 | next during loading | PASS |
| PLAYLIST-011 | next during pause | PASS |
| PLAYLIST-012 | stop during loading | PASS |
| PLAYLIST-013 | ended after stop ignored | PASS |
| PLAYLIST-014 | ended after next ignored | PASS |
| PLAYLIST-015 | stale generation | PASS |
| PLAYLIST-016 | image timer | PASS |
| PLAYLIST-017 | image timer cleanup via generation | PASS |
| PLAYLIST-018 | image pause preserves position | PASS |
| PLAYLIST-019 | image resume | PASS |
| PLAYLIST-020 | video natural duration | PASS |
| PLAYLIST-021 | video explicit duration | PASS |
| PLAYLIST-022 | video ended (natural) | PASS |
| PLAYLIST-023 | video timer cleanup (explicit) | PASS |
| PLAYLIST-024 | audio natural duration | PASS |
| PLAYLIST-025 | audio ended | PASS |
| PLAYLIST-026 | GIF timing (IMAGE path) | PASS |
| PLAYLIST-027 | manifest append soft remap | PASS |
| PLAYLIST-028 | manifest remove current item | PASS |
| PLAYLIST-029 | manifest reorder | PASS |
| PLAYLIST-030 | manifest version | PASS |
| PLAYLIST-031 | rapid next | PASS |
| PLAYLIST-032 | rapid previous | PASS |
| PLAYLIST-033 | next/previous race | PASS |
| PLAYLIST-034 | error during timer | PASS |
| PLAYLIST-035 | repeat stale event | PASS |
| PLAYLIST-036 | empty playlist safety | PASS |
| PLAYLIST-037 | no duplicate timers (PresentationTimer single) | PASS |
| PLAYLIST-038 | no duplicate renderers (adapter key contract) | PASS |
| PLAYLIST-039 | generation increments correctly | PASS |
| PLAYLIST-040 | generation does not tick on timeupdate | PASS |
| PLAYLIST-041 | PresentationTimer pause stops schedule | PASS |
| PLAYLIST-042 | EXPERIENCE hosted timing | PASS |
| PLAYLIST-043 | adapter has no DisplayEngine timer | PASS |
| PLAYLIST-044 | INC-001 single TEXT NEXT stays PLAYING | PASS |
| PLAYLIST-045 | INC-001 multi-item NEXT still LOADING | PASS |
| PLAYLIST-046 | INC-001 native VIDEO same-item wrap uses LOADING | PASS |
| PLAYLIST-047 | Stop→Play recovers via LOADING then READY | PASS |
| PLAYLIST-048 | INC-002 TEXT slide binds title+body markers | PASS |
