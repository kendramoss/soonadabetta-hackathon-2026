# Vicis Works: a guide for judges

Vicis Works is a factory shift handover app for Jira, built on Atlassian Forge. When a shift ends, it builds the handover from the factory's Jira issues. The next supervisor must confirm each Must know item before the app records that they have taken over, and the same rule holds when an AI agent gives the briefing.

This page gets you from install to the main features in about 10 minutes.

## Links

| What | Link |
|---|---|
| Demo video (2 min 35 s) | https://youtu.be/iEeDldVoerc |
| Install link | https://kendramoss.github.io/vicis-works/install/ |
| App ID | `1863eba7-363a-4109-9d82-3756a9248dae` |
| MCP server | `https://mcp.atlassian.com/forge/1863eba7-363a-4109-9d82-3756a9248dae` |
| Website | https://kendramoss.github.io/vicis-works/ |

## What you need

- A Jira Cloud site where you are a site admin
- Confluence on the same site, for the handover pages
- Rovo turned on, for Ask Vicis. The Shift Board works without it.

No other accounts or keys are needed.

## Install and set up (about 2 minutes)

1. Open the install link, click **Get app**, choose your site and keep both **Jira** and **Confluence** ticked.
2. In Jira, open **Apps → Vicis Works · Shift Board**.
3. Click **Set up demo data**. In about a minute it creates a demo factory in your browser's time zone: a Jira project `PLANT` with 12 issues, and a Confluence space `PLANT` with two known-fix pages.

**If your site already has a project with the key `PLANT`:** open **Settings** first, change the Jira project key and the Confluence space key to keys your site doesn't use, pick your time zone, and click **Save settings**. Then set up the demo data.

## What to try (about 8 minutes)

| # | Try this | What you should see |
|---|---|---|
| 1 | Open **Start of shift** | Photos from the floor first, then one Must know card: an oil leak, a quality hold and an overheating machine |
| 2 | Click **Take the turn** before ticking anything | It stays locked |
| 3 | Tick each Must know card as read | The next unread card comes up and a bar fills. Take the turn unlocks once all are ticked |
| 4 | Click **Take the turn** | Your name and the time are recorded. **Give it back** undoes it |
| 5 | Look at the Moulder-07 card | "Happened before": how often it has overheated in 120 days, and how it was fixed last time |
| 6 | Click **Ask Vicis** and type *Has Moulder-07 overheated before?* | Past incidents with issue keys, how each was fixed, and links to the Confluence fix pages |
| 7 | Ask Vicis *I'm taking over* | Vicis lists the Must know items to confirm first. Nothing is recorded until you do |
| 8 | Open **End of shift** and click **Draft handover** | A draft handover from this shift's Jira work, shown to you before anything is saved |
| 9 | Open the Confluence space `PLANT` | Handover pages, one per shift. A new one builds itself when a shift ends |

**Settings → Reset demo story** puts the story back on the latest shift at any time.

## Try it with your own AI agent (optional, about 3 minutes)

1. A site admin opens **admin.atlassian.com → your site → Connected apps → Vicis Works → View app details → Tools** and turns on tools for both Jira and Confluence.
2. Add the MCP server address above to any MCP client, such as Claude Code, and sign in.
3. Ask it to *brief me on the last shift*, then say *I'm taking over*.

The app answers "Not recorded yet" with the Must know items to read. It records the turn only when every item comes back confirmed. Set your client to ask you before it writes.

## Where it meets the judging criteria

| Criterion | Where to look |
|---|---|
| Technological implementation | One Forge app: Jira pages, an issue glance and issue panel, workflow validators, a scheduled trigger, a Rovo agent with eight actions and a `rovo:skill`, and the same actions as `rovo:mcp` tools. 303 automated tests. See [How it uses the Atlassian platform](README.md#how-it-uses-the-atlassian-platform) in the README |
| Design | One card at a time, photos before words, colour kept for warnings, and a layout that fits a phone |
| Potential impact | Shift handovers in factories that already log their work in Jira. Every takeover is recorded |
| Innovation | The confirmation rule is enforced by the app itself, so it holds for people and for AI agents alike |
| Presentation | The demo video above, and the Devpost write-up |

## If something doesn't work

- **The board shows your own issues, not the demo:** your site already has a `PLANT` project. Change the keys in **Settings** first, as described above.
- **Ask Vicis is missing:** Rovo isn't turned on for your site. Everything else still works.
- **No Confluence page:** Confluence isn't on the site, or the app wasn't installed there. The board still works.
- **The MCP client can't see the tools:** the tools must be turned on in admin.atlassian.com for both Jira and Confluence.

The demo factory, its people, machines and incidents are made up, and the photos are AI-generated.
