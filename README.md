# Vicis Works

**Shift handovers for the factory floor.** *Your turn, fully briefed.*

*Vicis* is Latin for "a turn". Every shift is a turn, and no turn should start blind.

Vicis Works is an Atlassian Forge app for Jira, Confluence and Rovo, made by Team Soona for the people who run a plant floor shift after shift.

At 7 AM the night supervisor is tired and in a hurry. The machine that nearly failed at 3 AM gets mentioned on a scribbled note, or not at all. Vicis Works turns each shift's Jira activity into a handover the next shift can't miss.

**Who it's for:** production and maintenance supervisors in plants that already track breakdowns, safety issues and quality holds in Jira (common where maintenance and engineering teams share Jira with IT, or where a CMMS is too heavy for a small plant). Vicis Works adds the shift layer Jira doesn't have.

- **Shift Board**, in four tabs, one per job:
  - **Start of shift:** the **3 things you must know** as a checklist. The incoming supervisor ticks each one as read (read-and-sign), a progress tracker shows where they are, and **Take the turn** unlocks once all three are ticked.
  - **Board:** every open item as a card, in a column for its production line, like a kanban board. Each line is *Running*, *Watch* or *Stopped* (only a line-down issue stops a line; safety issues get their own flag; hover a tag for what it means), with what was **fixed** on the shift below.
  - **End of shift:** the outgoing supervisor's notes for the next shift.
  - **Settings:** Plant settings, for Jira admins only.
- **Plant memory on the Jira issue.** A *Happened before?* glance on each plant issue shows how the same problem on that machine was fixed last time, where the maintenance tech already works.
- **Plant memory on the board.** When a machine on the board has had the same problem before, the board shows when, and how it was fixed, without anyone asking.
- **Both sides of the handover.** The outgoing supervisor leaves notes for the next shift (optionally posted on the issue). The incoming supervisor **takes the turn**, so there's a record of who took over and when.
- **Automatic handover.** An hourly scheduled job builds the handover as soon as a shift ends and publishes it to Confluence as a searchable history.
- **Vicis, the Rovo agent.** Ask *"Has Moulder-07 overheated before?"* and get the past incidents, how they were fixed and the known-fix page in Confluence. Vicis can also act: *"I'm taking over"* takes the turn, and *"Tell the next shift…"* leaves a note.
- **MCP tools.** The same five actions (three read, two write) are exposed through `rovo:mcp`. An open-source skill, [`skills/vicis-works/SKILL.md`](skills/vicis-works/SKILL.md), tells any agent how to use them.
- **Set up demo data.** One click on a fresh site creates a demo plant in the viewer's own time zone (Jira project, 12 issues, Confluence pages), so anyone can try it in a minute.

**How it differs from shift-log tools** (electronic logbooks such as Shiftconnector or j5, and CMMS apps such as MaintainX): those are separate systems that people must fill in at the end of a shift. Vicis Works builds the handover from work already logged in Jira, ranks it with plain, testable rules rather than AI (so the board always works and always gives the same answer), and offers the same handover to people, to Rovo and to any MCP agent.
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

Jira admins set the plant's **time zone**, Jira project, Confluence space and lines under **Plant settings** at the bottom of the board (defaults in [`src/lib/config.js`](src/lib/config.js)). Shifts are three 8-hour shifts (default 07–15, 15–23, 23–07) or two 12-hour shifts, starting at any hour, in plant time with daylight saving included.

## Project layout

```
manifest.yml               Forge modules: global page, scheduled trigger, Rovo agent, actions, rovo:mcp
src/index.js               Forge entry points
src/lib/                   Pure logic (shifts, brief ranking, the demo story) — unit tested, no Forge imports
src/services/              Jira search, storage, Confluence, handover, notes and turn, permissions, settings, demo setup
src/resolvers/             Shift Board backend (getBoard, regenerate, acknowledge, giveBackTurn, leaveNote, saveSettings, demoSetup)
src/actions/               Rovo actions / MCP tools (shift brief, carry-overs, line history; notes and turn in src/index.js)
src/frontend/index.jsx     Shift Board UI (UI Kit)
scripts/seed.mjs           Demo data from the command line (same story as Set up demo data)
tests/                     node:test: pure logic, plus services and actions with Forge mocked
```

## Try it in five minutes

You need a Jira and Confluence Cloud site with **Rovo enabled**.

1. Install Vicis Works from its installation link, in Jira and in Confluence.
2. In Jira, open **Apps → Vicis Works · Shift Board**.
3. Click **Set up demo data** (Jira admins only). The app does the work itself, so there is no access screen to approve. In about a minute it creates:
   - a company-managed Jira project `PLANT` ("Plant Floor") with Line 1–3 components and 12 issues: the story of the shift that just ended in your time zone, plus the plant's history
   - a Confluence space `PLANT` with two labelled known-fix pages
4. The board then shows the handover for the shift that just ended: the demo story is always placed on that shift. Click **Ask Vicis** (or open Rovo chat and pick **Vicis**) and try:
   - *Brief me on the last shift*
   - *Has Moulder-07 overheated before?*
   - *What's been open longest?*
   - *I'm taking over* (Vicis takes the turn for you; Rovo asks you to confirm first)
   - *Tell the next shift the PP top-up is due at 16:00*
5. On **Start of shift**, tick each Must know item as read, then **Take the turn**. Open **Board** to see every open item by line, and **End of shift** to leave a note for the next shift. On **Settings** (Jira admins only), change the time zone or **Reset demo story** to place the story on the shift that just ended again. Open a demo issue such as Moulder-07's and click **Happened before?** under Details to see plant memory on the issue itself.
6. *Optional, MCP tools from an outside agent:* a site admin turns on tools for the app at **admin.atlassian.com → your site → Connected apps → Vicis Works → View app details → Tools → Enable tools**, for both the Jira and the Confluence installation (it can take a minute to apply). Then add `https://mcp.atlassian.com/forge/1863eba7-363a-4109-9d82-3756a9248dae` as an MCP server in your client (for example Claude Code: `claude mcp add --transport http vicis-works <url>`), sign in, and ask it to brief you on the last shift. [`skills/vicis-works/SKILL.md`](skills/vicis-works/SKILL.md) tells the agent how to use the tools.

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
| `storage:app` | Keep handovers, notes, the turn record and Plant settings |

The project and space scopes are used only when a Jira admin clicks **Set up demo data** or **Reset demo story**.

### Permissions

Vicis Works reads and writes as the app, so it checks each person's own Jira permissions: only people who can browse the plant project see it on the board or through Vicis, and only Jira admins can set up or reset the demo and change Plant settings. Posting a note on an issue also needs the person's Add Comments permission, and notes and comments are signed with the person's name. If Jira can't answer a permission check, reading the handover stays allowed but every change is refused, and Rovo or MCP calls that don't say who is asking get nothing.

## Setup

You need Node.js 22 or later (the app runs on Forge's `nodejs22.x` runtime; use whatever Node version your Forge CLI asks for) and an [Atlassian developer site](https://go.atlassian.com/cloud-dev) with **Rovo enabled**. The app works on the Jira project with the key `PLANT`; **Set up demo data** on the board creates it if it's missing.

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

Each handover becomes a page titled `Handover: <shift>` when its shift ends. Later refreshes of the board don't change the page, so it stays a record of what was handed over; **Rebuild handover** updates it on purpose. If the space is missing, the board just shows no Confluence link.

## Development

```bash
npm test                         # unit tests: shift maths, brief ranking, Confluence, dates, demo story
forge lint                       # manifest and code checks
forge tunnel                     # live-reload against your dev site
forge logs                       # scheduler and action logs
```

## Using it with your own Jira labels

Vicis Works reads four categories from labels or issue types: `safety`, `line-down`, `quality-hold` and `breakdown`. A plant that already uses other labels maps them in **Plant settings > Your own labels**, for example `safety: hse, near-miss; line-down: stoppage`. Machines are labels starting with `machine-` (for example `machine-moulder-07`), and production lines are Jira components.

## Why we built it

Shift handover is where plants lose what they learned. A fix found at 3 AM is forgotten by the next breakdown, and a near miss mentioned in passing never reaches the people who need it. Vicis Works exists so that every shift starts with what the last one knew. We keep it small, predictable and honest about what it doesn't know, because a supervisor on the floor has no time for a tool that guesses.
