---
name: vicis-works
description: Brief a factory supervisor on the last shift, list what is still open, and look up whether a line or machine has failed before, using the Vicis Works MCP tools (get-shift-brief, get-carry-overs, get-line-history). Use for shift handover, "what happened on night shift", "what's still open", "has Moulder-07 overheated before" and "who fixed it" questions.
---

# Vicis Works: shift handover skill

Vicis Works is an Atlassian Forge app. It reads a plant's Jira project (`PLANT` by default) and Confluence space, and exposes three MCP tools through `rovo:mcp`. This skill tells any agent how to use them well.

## Tools

| Tool | Use it for | Inputs |
|---|---|---|
| `get-shift-brief` | "What happened?", "Brief me", "Any safety issues?", vague questions | `shift`: `latest` (default, the shift that just ended), `current` (in progress), or a key like `2026-12-07-C` |
| `get-carry-overs` | "What's still open?", "What's overdue?", "What's been open longest?" | `line` (optional): `Line 3`, `L3` or `3` |
| `get-line-history` | "Has this happened before?", "Who fixed it?" | `line` and/or `machine` (`moulder-07`, `Moulder 7`, or a family such as `conveyor`), `days` (default 120) |

Shift keys are `YYYY-MM-DD-A|B|C`: A is morning (07–15), B afternoon (15–23), C night (23–07, dated by the day it starts).

## How to answer

1. **Safety first**, then lines that are stopped, then quality holds, then breakdowns. The tools already rank items in this order. Keep it.
2. **Cite issue keys** (`PLANT-12`) for every item, so the supervisor can open it.
3. **Use the tools' dates.** `happened`, `openedAt` and `resolvedAt` are the real event times. Jira's created dates are not, so don't use or mention them.
4. **Check deadlines against `now`.** `get-shift-brief` and `get-carry-overs` return the plant's local time. If a note says "check by 09:00" and `now` is later, say it is overdue.
5. **Shift in progress:** if `inProgress` is true, first say what was raised this shift (`newThisShift`, or "nothing new yet"), then what is still open from earlier shifts.
6. **Link the plant's memory.** When `get-line-history` returns `relatedPages`, link them by title: they hold known fixes and SOPs.
7. **Don't guess.** If a tool returns a `note` that a line or machine doesn't exist, say so and list the real ones. Never invent keys, people or fixes.
8. **Be short.** Supervisors read this on the floor: one line per item, plain words.

## Example

> **User:** Brief me on the last shift.
>
> *Call `get-shift-brief` with `shift: "latest"`.*
>
> **Agent:** Night shift, 23:00–07:00. Line 1 is stopped, Line 3 is on watch.
> 1. **Safety:** hydraulic oil leak on the walkway beside Conveyor-2 (PLANT-…). Slip hazard; area coned off.
> 2. **Quality hold:** short shots on batch 4471 (PLANT-…). 1,200 pieces quarantined; don't release until QA re-inspects.
> 3. **Breakdown:** Moulder-07 overheating, barrel zone 3 alarm (PLANT-…). The TC-3 check was due by 09:00 and is now overdue.
>
> *(Issue keys come from the tool results; never write them from memory.)*
>
> Ask: "Has Moulder-07 overheated before?" or "What's been open longest?"
