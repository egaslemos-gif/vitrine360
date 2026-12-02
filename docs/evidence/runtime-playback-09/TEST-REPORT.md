# RUNTIME-PLAYBACK-09 — TEST REPORT

Passed: 112/112

| ID | Name | Result |
|----|------|--------|
| CMDDB-001 | migration file | PASS |
| CMDDB-002 | table | PASS |
| CMDDB-003 | unique commandId | PASS |
| CMDDB-004 | indexes in migration | PASS |
| CMDDB-005 | FK device/tenant | PASS |
| CMDDB-006 | tenant isolation columns | PASS |
| CMDDB-007 | payload serialization | PASS |
| CMDDB-008 | timestamp fields | PASS |
| CMDDB-009 | status constraints QUEUED | PASS |
| CMDDB-010 | migration idempotency | PASS |
| ENQ-001 | authorized enqueue | PASS |
| ENQ-002 | wrong tenant device | PASS |
| ENQ-003 | unknown device | PASS |
| ENQ-004 | disabled device | PASS |
| ENQ-005 | invalid command type via service | PASS |
| ENQ-006 | invalid payload | PASS |
| ENQ-007 | server commandId | PASS |
| ENQ-008 | server issuedAt | PASS |
| ENQ-009 | server expiresAt | PASS |
| ENQ-010 | SESSION_BOUND without session fails | PASS |
| POLL-001 | auth device bearer | PASS |
| POLL-002 | unauthenticated bearer null | PASS |
| POLL-003 | wrong bearer | PASS |
| POLL-004 | empty queue | PASS |
| POLL-005 | one command | PASS |
| POLL-006 | multiple commands | PASS |
| POLL-007 | batch limit | PASS |
| POLL-008 | tenant isolation poll | PASS |
| POLL-009 | device isolation | PASS |
| POLL-010 | expired excluded | PASS |
| CLAIM-001 | one claimant | PASS |
| CLAIM-002 | concurrent claim | PASS |
| CLAIM-003 | lease set | PASS |
| CLAIM-004 | lease expiration redelivery | PASS |
| CLAIM-005 | re-delivery attempts | PASS |
| CLAIM-006 | no duplicate active claim | PASS |
| CLAIM-007 | expired lease reclaim | PASS |
| CLAIM-008 | command expiry beats lease | PASS |
| ACK-001 | APPLIED | PASS |
| ACK-002 | REJECTED | PASS |
| ACK-003 | DUPLICATE ack status | PASS |
| ACK-004 | EXPIRED status | PASS |
| ACK-005 | STALE_SESSION | PASS |
| ACK-006 | wrong device | PASS |
| ACK-007 | wrong tenant | PASS |
| ACK-008 | invalid ACK status | PASS |
| ACK-009 | duplicate ACK | PASS |
| ACK-010 | concurrent ACK | PASS |
| SESSION-001 | session match dispatch | PASS |
| SESSION-002 | stale session | PASS |
| SESSION-003 | reload new session | PASS |
| SESSION-004 | new session after enqueue | PASS |
| SESSION-005 | device session mismatch | PASS |
| TTL-001 | valid TTL | PASS |
| TTL-002 | expired not claimed | PASS |
| TTL-003 | near expiry still delivered | PASS |
| TTL-004 | expiry during delivery | PASS |
| TTL-005 | expiry during ACK handled | PASS |
| TTL-006 | offline until expiry | PASS |
| TTL-007 | cleanup | PASS |
| IDEMP-001 | first dispatch | PASS |
| IDEMP-002 | duplicate dispatch | PASS |
| IDEMP-003 | duplicate after retry | PASS |
| IDEMP-004 | same commandId cross tenant deny | PASS |
| IDEMP-005 | same commandId cross device deny | PASS |
| IDEMP-006 | ACK duplicate | PASS |
| SEC-001 | no bearer in row | PASS |
| SEC-002 | no JWT in payload | PASS |
| SEC-003 | no R2 secret | PASS |
| SEC-004 | no signed URL storage | PASS |
| SEC-005 | tenant isolation | PASS |
| SEC-006 | device isolation | PASS |
| SEC-007 | RBAC permission manage_devices | PASS |
| SEC-008 | replay expired deny | PASS |
| SEC-009 | expired deny | PASS |
| SEC-010 | command collision unique | PASS |
| SEC-011 | wrong bearer | PASS |
| SEC-012 | cache disabled on routes | PASS |
| CONC-001 | two polls | PASS |
| CONC-002 | three polls | PASS |
| CONC-003 | concurrent ACK | PASS |
| CONC-004 | claim expiry race | PASS |
| CONC-005 | enqueue poll race | PASS |
| CONC-006 | ACK retry race | PASS |
| CONC-007 | same commandId | PASS |
| CONC-008 | different commands same device | PASS |
| PLAYER-001 | PLAY | PASS |
| PLAYER-002 | PAUSE | PASS |
| PLAYER-003 | STOP | PASS |
| PLAYER-004 | NEXT | PASS |
| PLAYER-005 | PREVIOUS | PASS |
| PLAYER-006 | RESTART | PASS |
| PLAYER-007 | SEEK | PASS |
| PLAYER-008 | SET_VOLUME | PASS |
| PLAYER-009 | SET_MUTED | PASS |
| PLAYER-010 | SET_REPEAT_MODE | PASS |
| PLAYER-011 | poller module | PASS |
| PLAYER-012 | no SSE in poller | PASS |
| OFFLINE-001 | queued while offline | PASS |
| OFFLINE-002 | remains queued | PASS |
| OFFLINE-003 | reconnect before expiry | PASS |
| OFFLINE-004 | reconnect after expiry | PASS |
| OFFLINE-005 | stale session | PASS |
| OFFLINE-006 | duplicate delivery idempotent | PASS |
| MAP-001 | separate commands route | PASS |
| MAP-002 | sync untouched for commands | PASS |
| MAP-003 | no redis dependency | PASS |
| MAP-004 | admin enqueue route | PASS |
| MAP-005 | ack route | PASS |
| MAP-006 | ordering createdAt | PASS |
| MAP-007 | legacy tv.js not wired | PASS |
| MAP-008 | transport constants | PASS |
