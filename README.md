# Vicis Works

**Shift handovers for the factory floor.** *Your turn, fully briefed.*

Vicis Works turns each shift's Jira activity into a handover the next shift can't miss. The incoming supervisor sees the three things they must know, confirms each one as read, and takes the turn. The outgoing supervisor leaves notes on the issues they are about. When a machine fails the way it failed before, Vicis shows how it was fixed last time. The same handover is on a Jira board, in Rovo chat, in Confluence, and in any MCP agent.

*Vicis* is Latin for "a turn". Every shift is a turn, and no turn should start blind.

**What's new:** shift-log and CMMS tools ask people to write the handover at the end of a tired shift. Vicis Works builds it from the work already logged in Jira, and adds three things they don't have together:

1. **Read and sign before taking over.** The turn can't be taken until each Must know item is confirmed as read, on the board, in Rovo or through MCP.
2. **Plant memory at the moment of failure.** When a machine fails the same way again, the fix from last time appears on the board, on the Jira issue and in Vicis's answer, without anyone searching.
3. **One handover for people and agents.** The same ranking rules and the same five actions serve the Shift Board, the Rovo agent and any MCP client, so everyone gets the same answer.

![Vicis in Rovo chat beside the Shift Board, briefing the incoming supervisor on the night shift](docs/screenshots/shift-board-with-vicis.png)

| Looking for | Section |
|---|---|
| The problem and who has it | [Why shift handover matters](#why-shift-handover-matters) |
| How it follows safety guidance | [Built the way a good handover works](#built-the-way-a-good-handover-works) |
| Design decisions | [Designed for the floor](#designed-for-the-floor) |
| MCP | [The handover for any agent (MCP)](#the-handover-for-any-agent-mcp) |
| Architecture, security, tests | [How it uses the Atlassian platform](#how-it-uses-the-atlassian-platform), [Engineering](#engineering) |
| Trying it | [Try it in five minutes](#try-it-in-five-minutes) |

## One night on Line 3

This is the demo story the app sets up on your own site, placed on the shift that just ended.

At 00:30 a hydraulic oil leak spreads across the walkway beside Conveyor-2. At 03:10 Moulder-07's barrel zone 3 hits 265°C. Maintenance finds the cooling water filter half blocked, cleans it and restarts at 80% speed, with one rule: don't go back to full speed until thermocouple TC-3 is checked. At 04:00 quality quarantines 1,200 cap housings with short shots. At 06:35 Raj, the night supervisor, leaves a note: keep Moulder-07 at 80%.

At 07:00 the day supervisor opens the Shift Board. The leak, the quarantine and Moulder-07 are the three things to know, in that order. They tick each one before they can take the turn. Next to Moulder-07, the board says it has overheated twice in the last 120 days, and that last time the cause was a failing TC-3 and a blocked filter. The TC-3 check is due by 09:00, and they know it before anyone takes Moulder-07 back to full speed.

## Why shift handover matters

A plant on three shifts hands over 1,095 times a year. Each time, what the last shift learned has to reach the next one.

When it doesn't, the cost can be severe. The UK Health and Safety Executive notes that the Cullen Report into the Piper Alpha disaster found failure of information transmission at shift handover to be one contributing factor, and that most handover accidents involved planned maintenance work ([HSE, shift handover](https://www.hse.gov.uk/humanfactors/topics/shift-handover.htm)). In a plant that already logs its breakdowns, safety issues and quality holds in Jira, the information exists. What is missing is a handover built from it.

**Who it's for:** production and maintenance supervisors in plants that raise maintenance, safety and quality work in Jira or Jira Service Management. Plants that log breakdowns only in a separate CMMS need those issues in Jira first (see [Limits](#limits-and-whats-next)).

## Built the way a good handover works

HSE describes an effective handover in three parts, written as well as spoken, with support from "logs and computer displays". Each part is a feature:

| What a good handover needs (HSE) | How Vicis Works does it |
|---|---|
| Preparation by the outgoing person | **End of shift** tab: what was raised this shift so far, open items nobody updated, and notes for the next shift, posted on the issue and signed |
| The handover itself, in writing | Built when the shift ends, ranked the same way every time, and kept as a Confluence page |
| Cross-checking by the incoming person | **Start of shift**: confirm each Must know item as read; only then can the turn be taken, with a record of who took over and when |
| Extra care with maintenance that spans shifts | **Carry-overs**: every open item comes forward with how many shifts it has been open, and items nobody updated this shift are named as gaps |

On top of HSE's three parts, **plant memory** brings back the last fix when a machine fails the same way again.

Vicis Works supports the face-to-face handover and the walk of the line. It does not replace them: it makes sure both people start from the same written facts.

## What it does

- **Shift Board**, in four tabs, one per job:
  - **Start of shift:** the **3 things you must know** as a checklist. The incoming supervisor ticks each one as read, a tracker shows progress, and **Take the turn** unlocks once all three are ticked. A turn taken by mistake can be given back by the person who took it.
  - **Board:** every open item as a card, in a column for its production line. Each line is *Running*, *Watch* or *Stopped* (only a line-down issue stops a line; safety issues get their own flag), with what was **fixed** on the shift below.
  - **End of shift:** this shift so far, and the outgoing supervisor's notes for the next shift.
  - **Settings:** Plant settings, for Jira admins only.
- **Plant memory.** When a machine has had the same kind of problem in the last 120 days, the board and Vicis show when, and how it was fixed. A *Happened before?* glance shows the same on the Jira issue, where the maintenance tech already works.
- **Automatic handover.** An hourly job builds the handover within the hour after a shift ends and publishes it to Confluence; opening the board builds it at once. Later refreshes don't change the page, so it stays a record of what was handed over.
- **Vicis, the Rovo agent.** Ask *"Has Moulder-07 overheated before?"* and get the past incidents, how they were fixed and the known-fix page in Confluence. Vicis can also act: *"I'm taking over"* takes the turn after you confirm the Must know items, and *"Tell the next shift…"* leaves a note.
- **MCP tools.** The same five actions for any agent (see [below](#the-handover-for-any-agent-mcp)).
- **Set up demo data.** One click on a fresh site creates a demo plant in the viewer's own time zone (Jira project, 12 issues, Confluence pages).

Electronic logbooks such as Shiftconnector or j5, and CMMS apps such as MaintainX, are separate systems that people fill in by hand. Vicis Works builds the handover from work already in Jira.

## Designed for the floor

- **Three items, not thirty.** Only the top three go on the checklist, so it gets read. Every other safety and line-down item stays at the top of the Board tab.
- **A gate, not a reminder.** Take the turn stays locked until each Must know item is ticked. The same rule applies when the turn is taken through Rovo or MCP.
- **Colour only where it means something.** Red and amber are for safety and line status; everything else is plain text, so a stopped line stands out.
- **One tab per job.** The incoming supervisor starts on Start of shift. In the last hour of a shift the board opens on End of shift instead, with this shift so far already loaded.
- **Plain English.** Short sentences and no jargon, for supervisors who read English as a second language.
- **Works without AI.** The ranking is plain rules, so the board works the same when Rovo is off.
- **Notes land on the right shift.** A note written in the first 45 minutes of a shift, while the outgoing supervisor is finishing up, goes with the handover they just gave.

## The handover for any agent (MCP)

The five Rovo actions are also exposed as MCP tools through `rovo:mcp`:

| Tool | Does |
|---|---|
| `get-shift-brief` | The last (or current) shift's handover: Must know, lines, notes, gaps, who took the turn |
| `get-carry-overs` | Everything still open, longest-open first, optionally for one line |
| `get-line-history` | Past incidents for a line or machine, how they were fixed, and related Confluence pages |
| `take-the-turn` | Takes the turn, only after the person confirms each Must know item |
| `leave-handover-note` | Saves a note for the next shift, optionally as a signed comment on the issue |

Every call is checked against the signed-in person's own Jira permissions, and a call that doesn't say who is asking gets nothing. An open skill, [`skills/vicis-works/SKILL.md`](skills/vicis-works/SKILL.md), tells any agent how to run a handover with these tools. An example exchange in Claude Code:

> **User:** Brief me on the last shift.
> *The agent calls `get-shift-brief` and lists the three Must know items: the oil leak, the quality hold, Moulder-07.*
> **User:** I've read all three. I'm taking over.
> *The agent calls `take-the-turn` with the three keys in `mustKnowRead`.*
> **Agent:** Done: you've taken the turn for the night shift's handover.

If the person hasn't confirmed the items, `take-the-turn` records nothing and returns the items to show first.

To connect: a site admin turns on tools at **admin.atlassian.com → your site → Connected apps → Vicis Works → View app details → Tools → Enable tools**, for both the Jira and the Confluence installation. Then add `https://mcp.atlassian.com/forge/1863eba7-363a-4109-9d82-3756a9248dae` as an MCP server (for example `claude mcp add --transport http vicis-works <url>`) and sign in.

## How it uses the Atlassian platform

| Forge module | What it does in Vicis Works |
|---|---|
| `jira:globalPage` (UI Kit) | The Shift Board |
| `jira:issueGlance` | *Happened before?* on each plant issue |
| `scheduledTrigger` | Builds each handover after its shift ends and publishes it to Confluence |
| `rovo:agent` + 5 `action`s | Vicis: three read actions and two write actions; Rovo asks the person to confirm each write |
| `rovo:mcp` | The same five actions as MCP tools, with an open `SKILL.md` |
| Confluence REST | One page per handover, and known-fix pages found by machine and line label |
| Forge storage (KVS) | Handovers, notes, read ticks, the turn record, Plant settings |

No outside servers: the app declares no external network access, so plant data stays inside Atlassian, and the Forge CLI reports it as eligible for Runs on Atlassian.

```
Jira (PLANT project)                      Vicis Works (Forge)
 issues · components = lines   ──JQL──▶   handover.js ──▶ brief.js (ranking rules)
 labels = category / machine                   │                 │
 comments = shift notes                        ▼                 ▼
                                          Forge KVS        Shift Board (UI Kit)
                                               │
                         Rovo agent ◀── actions ──▶ rovo:mcp tools
                                               │
                                     Confluence handover pages
```

| Concept | In Jira |
|---|---|
| Production line | Component (`Line 1`, `Line 2`, `Line 3`) |
| Category | Label: `safety`, `line-down`, `breakdown`, `quality-hold` (anything else is a task). Issue types named *Safety*, *Breakdown* or *Quality Hold* also work. |
| Machine | Label `machine-<name>`, e.g. `machine-moulder-07` |
| Shift notes | Issue comments |

## Engineering

- **One set of actions, three ways in.** The board, the Rovo agent and the MCP tools call the same service functions, with the same rules for reading and writing.
- **Rules, not a model, decide what matters.** Ranking is plain code in [`src/lib/brief.js`](src/lib/brief.js): safety first, then lines that are down, quality holds, breakdowns, with points for priority, activity and age.
- **Fast first screen.** The board shows the stored handover at once and refreshes it from Jira in the background; independent reads run in parallel.
- **Plant time.** Shifts follow the plant's own time zone, daylight saving included, with three 8-hour or two 12-hour shifts starting at any hour.
- **Tested.** 76 tests with `node:test`: shift maths across time zones, ranking, plant memory, Confluence pages, permissions, read-and-sign through agents, simultaneous turns, and the board and actions with Forge mocked.

**Security**

- The app reads as itself, so it checks each person's own Jira permissions on every call: browse the plant project to read, Add Comments to post a note, Jira admin for settings and demo data.
- If Jira's permission check is unavailable, people can still read the handover, so a safety item is never hidden at shift change, but every change is refused.
- Take the turn is saved with a conditional write: two people pressing it at the same moment can't both get it.
- Notes are capped at 500 characters and post only on issues in the plant project.
- No external network access; every scope is explained [below](#why-the-app-asks-for-these-scopes).

## Try it in five minutes

You need a Jira and Confluence Cloud site with **Rovo enabled**.

1. Install Vicis Works from its installation link, in Jira and in Confluence.
2. In Jira, open **Apps → Vicis Works · Shift Board**.
3. Click **Set up demo data** (Jira admins only). The app does the work itself, so there is no access screen to approve. In about a minute it creates:
   - a company-managed Jira project `PLANT` ("Plant Floor") with Line 1–3 components and 12 issues: the story of the shift that just ended in your time zone, plus the plant's history
   - a Confluence space `PLANT` with two labelled known-fix pages
4. The board shows the handover for the shift that just ended. Click **Ask Vicis** (or open Rovo chat and pick **Vicis**) and try:
   - *Brief me on the last shift*
   - *Has Moulder-07 overheated before?*
   - *What's been open longest?*
   - *I'm taking over* (Vicis lists the Must know items to confirm first; Rovo asks you to confirm the write)
   - *Tell the next shift the PP top-up is due at 16:00*
5. On **Start of shift**, tick each Must know item as read, then **Take the turn**. Open **Board** to see every open item by line, and **End of shift** to leave a note. On **Settings** (Jira admins only), change the time zone or **Reset demo story**. Open Moulder-07's issue and click **Happened before?** under Details.
6. *Optional:* connect an MCP client (see [MCP](#the-handover-for-any-agent-mcp)).

If your site already has a `PLANT` project, change the project key under Plant settings first, so the demo doesn't mix with your own issues.

### Why the app asks for these scopes

| Scope | Why |
|---|---|
| `read:jira-work`, `read:jira-user` | Read the plant's issues and show who did what |
| `write:jira-work` | Post handover notes as issue comments; demo setup creates issues |
| `manage:jira-project`, `manage:jira-configuration`, `write:project:jira`, `write:project.component:jira` | **Set up demo data** only: create the PLANT project and its line components |
| `read:space:confluence`, `read:page:confluence`, `search:confluence` | Find known-fix pages for a machine (plant memory) |
| `write:page:confluence` | Write each shift's handover page |
| `write:space:confluence`, `write:label:confluence`, `read:label:confluence`, `write:confluence-content` | **Set up demo data** only: create the demo space and label its pages |
| `storage:app` | Keep handovers, notes, read ticks, the turn record and Plant settings |

The project and space scopes are used only when a Jira admin clicks **Set up demo data** or **Reset demo story**.

## Using it with your own Jira labels

Vicis Works reads four categories from labels or issue types: `safety`, `line-down`, `quality-hold` and `breakdown`. A plant that already uses other labels maps them in **Plant settings > Your own labels**, for example `safety: hse, near-miss; line-down: stoppage`. Machines are labels starting with `machine-`, and production lines are Jira components. Jira admins also set the plant's time zone, project, Confluence space and lines there.

## Limits and what's next

- Vicis Works reads a plant's work from Jira. A plant that logs breakdowns only in a separate CMMS needs those issues in Jira first.
- One handover per plant per shift. Plants with one supervisor per line would want a handover per line.
- Next: a handover per line, an import from common CMMS exports, and the board in more languages.

## Why we built it

Shift handover is where plants lose what they learned. A fix found at 3 AM is forgotten by the next breakdown, and a near miss mentioned in passing never reaches the people who need it. Vicis Works exists so that every shift starts with what the last one knew. We keep it small, predictable and honest about what it doesn't know, because a supervisor on the floor has no time for a tool that guesses.

---

## For developers

### Project layout

```
manifest.yml               Forge modules: global page, issue glance, scheduled trigger, Rovo agent, actions, rovo:mcp
src/index.js               Forge entry points (scheduler, Rovo actions / MCP tools)
src/lib/                   Pure logic (shifts, brief ranking, the demo story), unit tested, no Forge imports
src/services/              Jira search, storage, Confluence, handover, notes and turn, permissions, settings, demo setup
src/resolvers/             Shift Board backend
src/actions/               Read actions: shift brief, carry-overs, line history
src/frontend/              Shift Board and issue glance (UI Kit)
scripts/seed.mjs           Demo data from the command line (same story as Set up demo data)
skills/vicis-works/        SKILL.md for MCP agents
tests/                     node:test: pure logic, plus services and actions with Forge mocked
```

### Setup

You need Node.js 22 or later (the app runs on Forge's `nodejs22.x` runtime; use whatever Node version your Forge CLI asks for) and an [Atlassian developer site](https://go.atlassian.com/cloud-dev) with **Rovo enabled**.

```bash
npm install -g @forge/cli
forge login                      # use an Atlassian API token
npm install
forge register                   # writes your app ID into manifest.yml
forge deploy
forge install --site <your-site>.atlassian.net --product jira
forge install --site <your-site>.atlassian.net --product confluence   # for handover pages and plant memory
```

### Demo data from the command line

**Set up demo data** on the board is the easiest way. From the command line, with the `PLANT` project already in place:

```bash
cp .env.example .env             # fill in site URL, email and API token
npm run seed -- --clean          # wipe earlier seed issues, then create the demo story around the shift that just ended
```

Then click **Rebuild handover** on the Shift Board. Seed issues carry their real-world timestamps in an issue property (`vicis`), because Jira won't let you back-date `created`. With `CONFLUENCE_SPACE_KEY` set, the seed also creates the two known-fix pages, labelled like the Jira issues (`machine-moulder-07`, `line-3`), so `get-line-history` returns them as `relatedPages`.

### Confluence

Handover pages and plant-memory search are on by default (`publishToConfluence` and `confluenceSpaceKey` in [`src/lib/config.js`](src/lib/config.js)). The space (default `PLANT`) must exist; **Set up demo data** creates it. After a deploy that adds scopes, run `forge install --upgrade`. If the space is missing, the board shows no Confluence link.

### Development

```bash
npm test                         # unit and service tests
forge lint                       # manifest and code checks
forge tunnel                     # live-reload against your dev site
forge logs                       # scheduler and action logs
```
