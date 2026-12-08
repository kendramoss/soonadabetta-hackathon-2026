# Vicis Works

**Shift handovers for the factory floor.** *Your turn, fully briefed.*

*Vicis* is Latin for "a turn". Every shift is a turn, and no turn should start blind.

Vicis Works is an Atlassian Forge app for **Codegeist 2026**, built for the *Apps for Specialized Industries* category by Team Soona.

At 7 AM the night supervisor is tired and in a hurry. The machine that nearly failed at 3 AM gets mentioned on a scribbled note, or not at all. Vicis Works turns each shift's Jira activity into a handover the next shift can't miss:

- **Shift Board.** Red/amber/green status for every production line, the **3 things you must know**, everything **carried over** (and for how many shifts), and what got **resolved**.
- **Take the turn.** The incoming supervisor signs that they've read the handover, so there's a record of who took over and when.
- **Automatic handover.** An hourly scheduled job builds the brief as soon as a shift ends. It can also publish it to Confluence as a searchable history.
- **Vicis, the Rovo agent.** Ask follow-ups such as *"Has Moulder-07 overheated before?"* and get the past incidents, how they were fixed and who fixed them, with links.
- **MCP tools.** The same actions are exposed through `rovo:mcp`, so other AI agents can ask *"What happened on night shift?"* An open-source skill, [`skills/vicis-works/SKILL.md`](skills/vicis-works/SKILL.md), tells any agent how to use them.
- **Set up demo data.** One click on a fresh site creates a demo plant (Jira project, 12 issues, Confluence pages), so anyone can try it in a minute.

## How it works

```
Jira (PLANT project)                      Vicis Works (Forge)
 issues · components = lines   ──JQL──▶   handover.js ──▶ brief.js (deterministic ranking)
 labels = category / machine                   │                 │
 comments = shift notes                        ▼                 ▼
                                          Forge KVS        Shift Board (UI Kit)
                                               │
                         Rovo agent ◀── actions ──▶ rovo:mcp tools
                                               │
                                     Confluence handover pages (optional)
```

The Shift Board ranking is **deterministic**: safety first, then lines that are down, then quality holds, then breakdowns, with bonuses for priority, activity this shift and age. It doesn't depend on an AI model, so the board always works. The Rovo agent handles the conversation on top of it.

### Data model

| Concept | In Jira |
|---|---|
| Production line | Component (`Line 1`, `Line 2`, `Line 3`) |
| Category | Label: `safety`, `line-down`, `breakdown`, `quality-hold` (anything else is a task). Issue types named *Safety*, *Breakdown* or *Quality Hold* also work. |
| Machine | Label `machine-<name>`, e.g. `machine-moulder-07` |
| Shift notes | Issue comments |

Shifts, lines, time zone and the project key are set in [`src/lib/config.js`](src/lib/config.js). The defaults are three 8-hour shifts in MYT (07–15, 15–23, 23–07).

## Project layout

```
manifest.yml               Forge modules: global page, scheduled trigger, Rovo agent, actions, rovo:mcp
src/index.js               Forge entry points
src/lib/                   Pure logic (shifts, brief ranking, the demo story) — unit tested, no Forge imports
src/services/              Jira search, KVS storage, Confluence publishing, handover orchestration, demo setup
src/resolvers/             Shift Board backend (getBoard, regenerate, acknowledge, demoSetup)
src/actions/               Rovo actions / MCP tools (shift brief, carry-overs, line history)
src/frontend/index.jsx     Shift Board UI (UI Kit)
scripts/seed.mjs           Demo data from the command line (same story as Set up demo data)
tests/                     node:test unit tests
```

## Try it (judges)

You need a Jira and Confluence Cloud site with **Rovo enabled**, and Jira admin rights (to create a project).

1. Install Vicis Works from the installation link on the Devpost page, in Jira and in Confluence.
2. In Jira, open **Apps → Vicis Works · Shift Board**.
3. Click **Set up demo data**. If Atlassian asks to **Allow access**, allow it, then click the button again. In about a minute the app creates:
   - a company-managed Jira project `PLANT` ("Plant Floor") with Line 1–3 components and 12 issues: one night shift's story plus the plant's history
   - a Confluence space `PLANT` with two labelled known-fix pages
4. The board then shows the handover for the shift that just ended: the demo story is always placed on that shift. Click **Ask Vicis** (or open Rovo chat and pick **Vicis**) and try:
   - *Brief me on the last shift*
   - *Has Moulder-07 overheated before?*
   - *What's been open longest?*

The button appears only while the `PLANT` project is missing or empty.

## Setup

You need Node.js 24.22+ (for Forge CLI 16) and an [Atlassian developer site](https://go.atlassian.com/cloud-dev) with **Rovo enabled**. The app works on the Jira project with the key `PLANT`; **Set up demo data** on the board creates it if it's missing.

```bash
npm install -g @forge/cli
forge login                      # use an Atlassian API token
npm install
forge register                   # writes your app ID into manifest.yml
forge deploy
forge install --site <your-site>.atlassian.net --product jira
forge install --site <your-site>.atlassian.net --product confluence   # for handover pages and plant memory
```

Open **Apps → Vicis Works · Shift Board** in Jira. To talk to the agent, open Rovo chat and pick **Vicis**.

### Demo data

The easiest way is **Set up demo data** on the board (see *Try it* above). From the command line, with the `PLANT` project already in place:

```bash
cp .env.example .env             # fill in site URL, email and API token
npm run seed                     # creates the demo story around the shift that just ended
npm run seed -- --clean          # wipe earlier seed issues first, then recreate
```

Then click **Rebuild handover** on the Shift Board. Seed issues carry their real-world timestamps in an issue property (`vicis`), because Jira won't let you back-date `created`.

If you set `CONFLUENCE_SPACE_KEY`, the seed also creates two "plant memory" pages (the Moulder-07 fix and the Line 3 start-up SOP). They carry the same labels as the Jira issues (`machine-moulder-07`, `line-3`), so `get-line-history` returns them as `relatedPages` and Vicis links them.

### Confluence

Handover pages and plant-memory search are on by default (`publishToConfluence` and `confluenceSpaceKey` in `src/lib/config.js`; the Confluence scopes are in `manifest.yml`).

1. Have a Confluence space with the key in `confluenceSpaceKey` (default `PLANT`). **Set up demo data** creates it.
2. Install the app in Confluence too (`forge install --product confluence`), and accept new scopes after a deploy with `forge install --upgrade`.

Each handover becomes a page titled `Handover: <shift>`. Rebuilding a shift updates its page rather than creating a duplicate. If the space is missing, the board just shows no Confluence link.

## Development

```bash
npm test                         # unit tests: shift maths, brief ranking, Confluence, dates, demo story
forge lint                       # manifest and code checks
forge tunnel                     # live-reload against your dev site
forge logs                       # scheduler and action logs
```

## Roadmap for the hackathon

- [x] Shift Board, automatic handover, sign-off
- [x] Rovo agent with three actions, exposed through `rovo:mcp`
- [x] Seed script with the demo storyline
- [x] In-app **Set up demo data**, so judges can test in their own site
- [x] `app.rovo` metadata (required for `rovo:mcp` deployments from 5 Jan 2027)
- [ ] Production deploy and installation link, demo video, Devpost write-up

Teamwork Graph was dropped: a Codegeist submission can win only one bonus prize, and Vicis Works already enters Best Agents and Atlassian MCP.

## Judging access

The Codegeist 2026 rules require an installation link and setup instructions (above), not repository access.
