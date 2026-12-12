# Completion adapters

The desktop companion consumes local completion records, not Codex-specific logs.
`lib/events.mjs` is the shared validation, deduplication, persistence and audio boundary.
`lib/adapters/codex.mjs` translates verified Codex completion information into that boundary.
`lib/codex.mjs` remains the version-sensitive Codex transcript reader.

## Event contract (version 1)

```js
await publishCompletion(home, {
  source: 'codex',             // stable tool namespace
  toolName: 'Codex',           // visible tool label
  sessionId: 'actual-session', // supplied by the host
  turnId: 'actual-turn',       // stable across duplicate callbacks
  status: 'completed',        // completed | failed | cancelled
  completedAt: new Date().toISOString(),
  title: '',                  // only a verified host title; never infer from prompts
  projectName: 'my-project',  // optional project basename, not its full path
  tokens: null,               // unknown is null, not zero
  usageSource: 'unavailable'
});
```

Only completed events are currently persisted and produce merit/audio. Failure and
cancellation events do not create success notifications. Keys hash source + session +
turn, preserving existing Codex record identities. Cross-tool identical IDs do not collide.
Prompt text, code, raw transcript paths and arbitrary launch commands are not retained
in normalized records. Arbitrary return targets remain null. The Windows UI derives a
fixed Codex or WorkBuddy chat URI only from a validated session UUID. Their successful
OS protocol dispatch marks the notification read, without a client selection receipt.
DSH requires an exact request/session acknowledgement, its registered desktop window
in the foreground, and a fresh matching focused-chat report. Ambiguous desktop windows
or a background-only selection retain the reminder. Claude verifies a live process,
session and foreground terminal, or resumes the same session after its process exits.
Failures keep the notification for retry; a separate close button dismisses it.

## Capabilities

| Adapter | Status | Visible identity | Return to chat |
|---|---|---|---|
| Codex | Implemented; requires trusted hooks | Local session-index title | Local desktop protocol |
| Claude Code | Implemented command hooks; validated with CLI 2.1.258 | Explicit custom title in transcript, otherwise unnamed | Exact terminal focus / same-session resume; terminal limits apply |
| DeepSeek Harness | Implemented Cordis plugin; desktop E2E on 0.2.1-rc.5 | Host session-title service | Client selection acknowledgement |
| WorkBuddy | Implemented native plugin hooks; desktop E2E on 5.8.2 | Host title metadata | Fixed workbuddy://chat protocol; OS dispatch confirmation |

Build/install instructions and limits: [INSTALL-TOOLS.md](INSTALL-TOOLS.md).

Do not treat shared event tests using another tool namespace as an actual integration.
Each additional host needs verified lifecycle semantics, stable round identities,
usage semantics and its own packaging/install instructions. The visual and audio code
stays shared, but a single universal installation package is not promised.

WorkBuddy consumes successful root FinalStop events, not intermediate Stop. The verified
generation_id maps to conversationRequestId in the transcript; usage sums unique model
response totals for that generation. Cancelled/error/child/truncation-recovery events do
not award merit. Missing usage stays unknown. Its installer uses the desktop app's own
plugin manager and preserves the other installed plugins.

## Desktop behavior

Idle: the wooden fish with always-visible merit for the local calendar day; the context menu shows total merit. Daily merit refreshes across midnight and remains visible during notifications. Completed rounds: a persistent unread
tool/chat-title notification, with merit as secondary feedback. Concurrent arrivals
are sorted by completion time within each polling batch and queued for visual display. Clicking the body opens a local Codex thread through its registered codex://threads/<uuid>?hostId=local protocol; a separate close button dismisses the current notification; unread entries survive restarts. Codex titles are read from local session_index.jsonl metadata, falling back to an unnamed task when unavailable.
Audio currently runs at event publication, independently of the visual queue: simultaneous
rounds can overlap in sound. Serial audio and exact sound/animation synchronization remain
follow-up work, rather than verified features of this version.

Completion animation now has its own queue, independent of unread notifications. An
unacknowledged notification cannot block a later task's strike. Restored unread records
do not replay strikes. The DSH adapter reports load time, heartbeat, event/turn/delivery
counts and errors to `dsh-status.json`, without saving prompt or response content.
On DSH 0.2.2-rc.3, the adapter matches the live Agent to its session and checks
delegation ownership through `subagents.rootOf()`. Older hosts keep using
`agents.roots()`. Sessions whose live root cannot be verified do not award merit.

Existing records without the new identity fields stay readable and retain their totals;
missing historical labels are not reconstructed from user conversations.
