# Slice 6 - Support & AI agents

Read the roadmap first. Depends on Slice 1 (SupportTicket models + basic tickets already exist).

## Scope
1. Instant AI support agent (all plans): a chat widget on the Support page that answers from a MyVow
   help knowledge base, via `src/lib/ai/agents.ts supportAgent()`. Can create/escalate a ticket when
   it cannot resolve. Powered by the swappable model interface (future self-hosted Llama).
2. Live chat (paid: STANDER/MIRACLE, feature `support.livechat`): real-time staff<->user chat on top
   of a ticket. Async-first per the roadmap real-time note (light websocket/polling, free/OSS only).
   Free plan: tickets + email + AI agent, with delayed human replies. Miracle: priority routing.
3. Staff support console: queue, claim, reply, close; SLA/priority from plan. Extend the minimal
   staff list+reply from Slice 1.

## Acceptance
- AI agent answers instantly and can open/escalate tickets; all model calls via `src/lib/ai/agents.ts`.
- Paid users get live chat + priority; free users get AI + delayed human replies.
- Staff can work the queue end to end.
