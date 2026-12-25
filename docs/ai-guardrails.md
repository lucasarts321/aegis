# AI call guardrails

Every AI request the app makes goes through one path. Live calls are **off**, and no button or command turns them on yet. While they are off the coach behaves as before.

## Path

1. [useAiPlan.ts](../src/ai/useAiPlan.ts) takes a fully read live shop from the coach. The phone shows the local plan straight away.
2. [planner.ts](../src/ai/planner.ts) decides when to ask. [key.ts](../src/ai/key.ts) decides whether this is still the same shop.
3. [ai.rs](../src-tauri/src/ai.rs) holds the switch, the key, the saved plans, the limits and the record. It is the only code in the app that contacts OpenAI.
4. [present.ts](../src/ai/present.ts) checks the plan against the shop. Prices and gold left always come from the shop. A plan that cannot be followed is not shown.

## When it asks again

- **Same shop:** cards read in another order, attack speed or magic resistance moving, or a detail that could not be read for a moment. Gold moving by an amount that neither breaks the plan nor reaches something it left out.
- **A change:** a purchase, a reroll, another price, a life gained or lost, another fight, a socket filled, or gold that breaks the plan or reaches something new.

The shop must hold still for 1.5 seconds first, or 4 seconds while lives, the next fight, the reroll price or sockets are still unread.

## Limits

| Limit                    | Value                                               |
| ------------------------ | --------------------------------------------------- |
| Per run                  | $1.00 or 60 calls                                   |
| Per day                  | $3.00 or 150 calls                                  |
| Calls at once            | 1                                                   |
| Longest wait for a reply | 30 seconds                                          |
| After a failure          | 1 minute without calls, at most 2 failures per shop |

A call starts only if the most it could cost still fits. That amount is recorded before sending and replaced by the real cost afterwards. A call that times out keeps counting in full, because it may have been billed.

`ai.sqlite3` in the app's data folder holds `plans` and `calls` (time, run, model, result, cost, seconds). The run is this PC's own session number and is never sent. The key and the request text are not stored.

## Checks

- `node --test tests/ai-guard.test.mjs` and `cargo test ai::`
- `node tests/ai-guard-ui.mjs` after `npm run build` and the `local_ocr` test: off, on, restarted and failing, with made-up replies.

## Before switching it on

- With a 9 second reply, a plan was on screen for 21 to 33% of shop time in those recordings, because each purchase starts a new call.
- The PC's own call and the voice still use the local plan, so they could disagree with the phone.
