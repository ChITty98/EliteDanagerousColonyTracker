# ED Colony Architect

A comprehensive companion app for **Elite Dangerous** colonization gameplay. Track your colonies, scout expansion candidates, plan multi-hop routes, manage fleet carrier logistics, and monitor everything in real-time through an in-game overlay and iPad companion screen.

Built with React, TypeScript, and Node.js. Runs as a standalone Windows `.exe` — no install required.

**Current release: 1.60.40** — see [CHANGELOG.md](CHANGELOG.md) for what changed and when. The app follows a journal-first rule: everything below works from the game's own journal files; external services only add to it.

---

## Features

### Dashboard
Your command center. See all 20+ colonized systems at a glance with tier-based cards (Outpost → Settlement → Colony → Hub), population badges, installation counts, and progress bars for active construction projects. Systems are color-coded by tier with glow effects. A "HERE" badge shows which system you're currently in.

### Map
Interactive 2D galactic map (X/Z plane, top-down) of your colonies by real coordinates, with layers you switch on as you need them: **Colonies** and **Targets** (the systems you are watching), the **Journey** (every major stop from the Commander's Log, drawn as legs), the **42 galactic regions** with their real borders (from the klightspeed community region map, MIT, vendored), **Landmarks** placed only from coordinates in your own data, and **Populated** — every populated system across 700 ly of HIP 47126 and 500 ly of Praea Euq AT-U d2-47, seeded from the populated systems of the Spansh galaxy dump (`scripts/extract-populated-galaxy.mjs` once per dump, then `scripts/gen-populated-systems.mjs`, which keeps only the two bubbles) and kept current from the journal stream: every FSDJump, Location or CarrierJump with a population, from EDDN or your own journal, updates `populated-systems.json`. Three population bands, one path each, so thousands of points pan without lag. Pan, zoom, pinch-to-zoom on iPad; your ship as a pulsing cyan triangle.

### Architect's Domain
A showcase of everything remarkable across your territory. Highlights rare stars (neutron stars, black holes, Wolf-Rayet), special atmospheres (oxygen worlds, ammonia worlds), and notable stations (Coriolis, Orbis, Dodec Spaceport). Expandable drill-down sections for stars, landable bodies, other bodies, and installations — each sorted by rarity. Fully configurable from Settings: choose which types count as "highlights."

### Expansion Scouting
Find your next colony. Search nearby systems by radius, score them for colonization potential, and compare candidates side-by-side. Scoring evaluates landable body count, atmosphere diversity, star rarity, ring presence, agricultural potential, and more. Supports both Spansh API data and your own journal scans — whichever has better data wins.

### Installations
Every site across your colonies in one sortable table: estimated population and its share of the system, the market's economies as the journal last recorded them, Raven Colonial's tech / wealth / development effects, opening and dock dates; a site inside its first days is marked growing. Filter by system, kind or economy; pick an economy to rank sites by its strength.

### War & Peace (BGS conflicts)
Find systems near you with active conflicts — War, Civil War, or Election. Filter by distance, conflict state, system allegiance, and combatant allegiance. Combat zones spawn during War and Civil War; Election is mission-only. Click any result to expand and hit **🔍 Scout system** for a deeper Spansh + EDSM pull: live conflict pairs (X vs Y with allegiance tags), combat anchors (war-faction installations sorted by distance from arrival), and full-service stations (refuel + repair + rearm) for hopping between fights. Cached server-side per BGS tick (Thursday 07:00 UTC) so repeat searches are free.

### Chain Planner
Multi-hop route pathfinder for building colony chains. Set a start and target system, and the planner finds optimal routes where each hop is within 15 ly. Uses a two-phase approach: fast beam search to find candidate routes (no API calls), then detailed scoring of the ~20-30 best routes. Shows hop distances, body counts, and aggregate scores.

### Nearby Candidates
On each system detail page, see two lists: systems within 15 ly (single-hop colonization options) and the top 10 beyond 15 ly. Both include 8-point compass directional arrows showing where each candidate is relative to your current system.

### In-Game Overlay
Integrates with [EDMCModernOverlay](https://github.com/SweetJonnySauce/EDMCModernOverlay) for heads-up display while playing:
- **On jump**: Shows scouting score, colony ownership status, FSS completion
- **On dock**: Lists commodities needed for active construction projects
- **On scan**: Highlights qualifying landable bodies with atmosphere type, gravity, rings
- **On FSS complete**: Confirms all bodies found
- Score color-coded: gold (100+), green (60+), blue (<60)

### Companion Page (iPad Second Screen)
Designed for an iPad propped up next to your monitor:
- **Live event feed** via Server-Sent Events — see jumps, docks, scans, contributions in real-time
- **Current System banner** — always shows where the app thinks you are, how it figured it out (`via FSDJump` / `Docked` / `Server` / etc.), and when it last updated
- **Target Alert banner** — on FSDTarget in galaxy map, shows visited status, Spansh data availability, cached score, and `#N most-visited` rank if applicable
- **Arrival briefing** — from when you target a station in your current system until you undock: who runs it, which faction your trade there feeds, what to buy for the hauling session, what is worth carrying out or bringing in from nearby, all for the ship you are flying (its hold, its pad). Prices carry their age and source: your own read or another pilot's upload
- **Dock Welcome banner** — on DockingGranted (during approach), shows visit number, history duration, faction state, and milestone badges; the arrival briefing takes its place when there is one
- **NPC Threat Alert** — flashing red banner on pirate / interdictor chatter (also fires in-game overlay)
- **FC Free Cargo widget** — live: `25,000 − Modules − Current Cargo` with color coding
- **Remote control buttons** — trigger "Show Score", "Show Needs", "Show Haul", "Show Status", "Buy Here" on the overlay without alt-tabbing
- Works from any device on your local network

### Station Dossier
Every station keeps a dossier tracking:
- Visit count + first/last dock timestamps
- Faction and faction-state history (Boom/Bust/War/etc. transitions)
- Rank among your most-visited stations
- Per-ship average travel time to the station (from journal history, sourcing-relevant trips only, outlier-trimmed)

The overlay welcome on dock pulls from this dossier for personalised messages.

### Fleet Carrier Management
Track cargo across your fleet carrier and squadron carriers. Auto-detects carrier callsign and market ID from journal events. Monitor commodity stock levels and plan deliveries. Set your installed Modules tonnage once in Settings and the app will keep your free space accurate as you load and unload.

### Sessions
Start/stop play sessions tied to specific colonization projects. Tracks commodities hauled, jumps made, stations docked. Session summary popup shows contribution totals when you return.

### Sources Page
Find where to buy commodities. Integrates with the Ardent Insight API for live market data across the galaxy. Shows prices, stock levels, and distance from your current location.

### Journal Stats
Scan your full journal history for exploration data, visit counts, and system knowledge. Rebuilds the knowledge base from all journal files — useful after a fresh install or data reset.

### System Detail Pages
Deep-dive into any system with three tabs:
- **Installations** — all stations, their types, landing pads, economies, services
- **Ship Stable** — every ship from its journal Loadout: where it is and the transfer cost, pad size, jump unladen/laden, cargo, speed and boost, shields, SRV and vessel bays and the last craft launched, rebuy; engineering chips per module; a lifetime panel with jumps, distance flown and carried, systems visited, farthest from Sol, tonnes bought, delivered and refined, bodies scanned and first discovered, credits earned, ship kills and the engineering history
- **Factions** — a page per system: star a faction and project sourcing there buys from its stations first; per faction, what its markets pay for, what it can supply to your projects, in-system loops ending at its stations, what your rigs mined here that it buys, and your mined-goods sales with the influence reading before and after
- **Bodies** — full body tree with star/planet hierarchy, atmosphere classification, gravity, rings, volcanism. Supports journal scans and Spansh data. "Prime" indicators for high-value colonization targets.
- **Nearby Candidates** — expansion scouting from this system

### Asteroid Mining
A mining assist for ring mining, built only from measured data. Every prospected rock gets an expected credit total, not just a material list: proportion → tonnes through a per-material yield table calibrated from your own log, tonnes → credits at the best live non-carrier buyer within 500 ly (Ardent) or your own visited-market average. "Worth it" is the median rock of the ring you are in, from your own history, never a fixed number. Target hits fire regardless of value, stalls are reported as facts (silence, limpets, last collector launch) rather than guessed causes, and hold warnings use effective ore space. Hotspots are attributed from the nav lock, rings are indexed from your DSS scans, and trophies and streaks accumulate per session.

### Commander's Log
A deterministic timeline of everything the journals hold, weighted so a Dodec build or a first discovery outranks a jump: builds with station photos and a searchable *builds* tag (large ports and Dodecs weighted by your Domain Highlights), loop hauls, war nights (conflict zones fought in, kills, bonds earned and redeemed, who for and against), each sitting's hauling and trade (tonnes delivered, loaded to the carrier, bought, sold and the profit), missions, exobiology and bio sales, community goals joined and delivered, vehicle firsts, surface presence on relog, and a searchable station list with the fleet log. Station renames resolve by market id, so a station that changed its name is one entry, not three. No generated prose: every line is an event.

### Surface Mining
The Rhino's page: bodies → signals → deposits, in the order you navigate. Nav-lock a "Planetary Mining Location Signal (N)" before you drop and the visit is filed under it; a login on the surface starts a new visit. Live hero with this visit's tonnes, value and pace; a compass to any deposit, the ship or a recall spot; a signal map from the breadcrumb track (SRV and on-foot samples only — never the ship) with a **Covered** layer shading the 2 km the Rhino's scanner sweeps either side of the drive, this visit brighter than earlier evenings, so unshaded ground inside the rings is a real gap; a **Route** button that orders the rig points over the ground you actually drove, time-costed from your own pace; rigs per deposit with the 4-rig / 3-per-commodity cap shared with the Domain; F10 screenshots as deposit markers, tags from orbit, landing and driving ratings in your own words; queued refinery output after a transfer credited to the rig it came from. Under **My systems**, a row of colony chips narrows the page to one system. The map hoists itself to a *Working now* panel while you are on a signal.

### Sell Cargo
Your ship's hold and your carrier's cargo, priced three ways with a place for each: **here** (the station you are docked at), **local** (the best of your own market records and Ardent's buyers within 20/50/100/500 ly — the system you are in included, which Ardent's nearby lists leave out), and **galaxy** (one carrier jump out, or the overall top of book). Tonnes × price on every line, a sell-everything total per column, any of 335 commodities searchable, a "trade nearby" board of lowest buy → highest sell pairs, and a year of price history per commodity. The page paints at once from your own markets and Ardent's cache and fills the rest in behind. **Sell at…** prices everything you hold at one chosen system with one verdict per line against the best buyer known: green sell here (85% or better), amber close call, red take it elsewhere (under 70%), and a summary line naming the three groups. Community-goal markets are tagged from the journal's own goal list — never from a demand figure — and their prices are never used to value a rig or a rock.

### Fleet Carrier ledger
Carrier cargo is tracked transactionally: every transfer while docked at your carrier, your own buys and sells against its market, and tritium to the tank, replayed from the journals since the carrier was bought. That is exact for ore and anything without a trade order; sell orders are reconciled from the carrier's market read, the game's CarrierStats total is the check, and the remainder is shown as "not itemised". A baseline typed from the carrier's inventory screen anchors what the journal cannot count.

### Co-pilot
A voiced co-pilot with three personas — Wren, Tycho and K2 — that react to what you are doing: jumps, docks, scans, hauling, mining, threats, GalNet news. Lines come from a curated canned corpus or, when the local Claude command line is available, live generation with a breaker that falls back to canned. On the surface it has its own canned beats — arrival by driving band, the hold filling (near or far, never promising to move the ship), the ship going up on its own, a nudge for the most valuable commodity logged at the signal, a **recall** line off the one tell the game leaks (the SAASignalsFound burst when the ship's AI takes over), and stepping out on foot keyed by the body's scanned temperature — and it is silent while combat music plays. Humour and honesty are dials in Settings; the voice runs through the app's own speech path.

Live lines can also run on your own **Anthropic API** credits (Settings → *Live lines written by*): put your key on one line in `anthropic-key.txt` beside the exe; the server alone reads it, prices every call into `copilot-spend.json` and stops at the monthly cap you set. On the API the co-pilot forms **station opinions** when docking is granted — its own take on the place from what the app knows about it (pads, economy mix, owner and wars, the world under it, your history there, who else is docking right now), checked against those facts before it is said and remembered for the next visit. It also reads your **F10 screenshots** (Settings → *Co-pilot looks at your screenshots*): each is described and Sights-tagged on the photo, a station services screen's representative is kept on that station, and it may remark on a shot — never your name, credits or other players. And it never pays twice for the same news: a moment whose facts it already spoke about in the last three hours stays quiet or takes a free canned line.

### Proximity Radar, Chain Watch and Threats
The radar listens to the EDDN firehose and shows what tool-running commanders are doing within 200 ly: builds, atmospheric leads, scans, conflicts. Chain Watch turns colonisation events and Spansh records into named chains near your regions. Threats watches a 50 ly sphere around systems you have flagged as yours to lose. The same feed keeps the Map's Populated layer current. All of it is off with one switch in Settings, because the EDDN feed is about 1.8 GB a day inbound.

### Rewards, Materials, Sights, System View and Wiki
**Rewards** states facts about mission and reward options, never a verdict. **Materials** shows your engineering material inventory from the journal, trader yields and blueprint capacity. **Sights** is the postcard ledger of places you have been, with photos per location. **System View** is an orrery of the current system. The **Wiki** holds the author's scouting reference — mass codes, atmosphere rarity, dramatic skies — and the journal facts behind surface mining and selling.

### On Foot
What you still need to pick up, and a log of every time on the ground. Pick the upgrade you are working toward (a suit or weapon grade, a suit or weapon modification, an Odyssey engineer step) and the **pickup list** shows what it still needs against your ship locker and backpack, where each item turns up by the codes on a settlement's buildings, and where your own journals show you found it before. The list shows on the in-game overlay when you step out after a landing, ticks down as items go into the backpack, and sits on the 2nd Screen. The **log** covers every outing from leaving the ship to boarding it again: the settlement and who holds it, the mission, the kills that paid a bounty by enemy type, what was picked up, downloaded, used and thrown, and the track you walked with a mark for each. While you are on the ground, the 2nd Screen card and the On Foot page draw a **live map** of the walk, north up, with your earlier tracks at the same settlement fainter under it. Press F10 on a settlement terminal's Facilities screen and the **key codes** printed for that room's lockers are read off the shot and kept for the settlement (Anthropic API; a switch in Settings; one read per shot, inside the monthly spend cap). Kill counts are a floor and say so: a kill that pays no bounty leaves nothing in the journal. Recipes and where things turn up are from the [Elite Dangerous Odyssey Materials Helper](https://github.com/jixxed/ed-odyssey-materials-helper) by Jixxed (MIT; the last version that carried those tables in its source); item names are from [EDCD/FDevIDs](https://github.com/EDCD/FDevIDs).

### Dark Lepus (add-on game)
A game on top of the game: **Dark Lepus**, a shadow network you run from **Bay 42a**, an off-the-books bay at a station your aligned faction controls. It has two currencies, neither to do with your credits. Void coins are the rare one (5 for each on-foot mission you complete for that faction, and now and then one from a job): they buy what is major, the bay and its levels, recruits, ships and bail. Salvage is the everyday one, brought by every job your agents win: it pays for repairs, gear and potential checks. Agents are recruited by chance at docks, sent in teams on missions that run in three phases on play time (getting in, the job, getting out), and come back with a debrief. A candidate still approaches when the roster is full: taking them on then means making room, in someone's place, by a bigger roster, or by making an agent the bay's master. Most candidates are beginners; now and then one is experienced, for 2 coins, and rarely one is a senior, for 3, whose own skill can go all the way to the top. When a phase goes wrong the team asks what to do and holds for your answer. A mission that is long odds even for your best ready team pays a coin for certain when it is won, two when the master said NO WAY. Mission opportunities come and go around the roster's level: new ones by chance at a dock at the bay, more often as the Intel and roster track is levelled, and what nobody took up lapses when the day turns. A team is measured against the job in the skills it names, with whoever takes the riskiest job doing its main work. Skills show their place out of 10 on a ten-step ladder. What you are shown of a team's chances is the bay master's word on it, from NO WAY to Might be too easy, never a figure: the word can be wrong, and the master reads better once a veteran holds the role and the bay's intel is levelled. Every agent has a hidden quality, a ceiling in each skill, six traits and a time they mean to stay. One of the traits is being close-knit: such an agent minds the roster growing past the size they joined at, and minds a comrade being let go. Another is jealousy: such an agent minds someone else being given what they have not got. What shows is their mood and, in their own words, why (the traits behind it stay hidden), the heat on them, the moment a skill stops for good, and the remarks of someone near the end of their time. A debrief ends with what counted: who and what helped most, what was against the team, and how close it was. One list, "What needs you", gathers whatever is waiting, the most pressing first; it pops up over whatever page is open when you dock at the bay, and each kind of thing on it can be given a picture by dropping a file into a `lepus-art` folder beside the app. Now and then something comes up at the bay (an inspector, a quarrel, a request for a day off, a crate, a cheap hull with a dirty title, talk about pad 42), answered there; each has an answer that asks nothing, and one left unanswered is let lie when the day turns. A failed job costs: heat on the team, wear and damage to the ships, gear to repair, and exposure for the bay. Heat is managed by resting people; exposure by cover-ups, the bay's cover track and going dark. At 100 the bay is found and lost. Twelve hulls in four tiers (the bigger ones need an Operation Runner), gear in grades and eight tracks of levels for the bay give coins and salvage somewhere to go. A job tires whoever goes, and only a night's sleep takes that off, more of it in better rooms: the den's bunks, cabins and private quarters are fitted out with salvage, and one agent at a time can be given a residence on the station for a coin. A tired agent works below their rank, and so does a sour one, one sent in company they do not like, or one at odds with the master. Agents who run their course stand down, and can stay on in reserve as the 07, become the bay's master, or walk. An agent can also be made master before then, for a coin; a master lends a rank in their best skill to anyone ranked under them in it. The page shows one of two runs, each on a save of its own. **Your run** is played from your own game: from the moment you begin it, with an aligned faction picked from the ones the journal has shown your standing with, the game's journal moves it. Docks and undocking, play time (a quiet stretch counts for two minutes at most), on-foot missions completed for the aligned faction and the galaxy's daily tick all come from the journal, including what was written while the app was closed; the credit balance is never read, and the commander name is read only to say whose run it is. Your run also has your own work at the bay's station: its bartender, Pioneer Supplies trader and faction contact by the names you type in (the bay can only be bought where all three are known), errands for salvage proved by a purchase at Pioneer Supplies or a trade at the bar, and now and then the contact's work, an on-foot job for the aligned faction taken at the bay's station that pays a prize on top of its coins. The **Simulation** is the same game played from a panel that stands in for the journal (dock, on-foot mission, play time, daily tick, fast-forward), with every roll of the dice on show, so the rules and the numbers can be tried without flying. A save from an earlier build is carried forward, and a copy of the old file is kept beside it. The code keeps to two folders (`server/lepus/`, `src/features/lepus/`) that import nothing from the rest of the app, so it can be lifted out later.

---

## Architecture

### Tech Stack
| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript 5.9, Tailwind CSS 4 |
| State | Zustand 5 with persist middleware |
| Routing | React Router 7 |
| Build | Vite 7 |
| Server | Node.js HTTP (embedded in exe) |
| Packaging | Node.js SEA (Single Executable Application) |

### Server-Side Storage
All app data persists in `colony-data.json` next to the executable. No database required. The server exposes REST endpoints that the frontend uses via Zustand's storage adapter:

- `GET /api/state` — fetch full app state
- `PATCH /api/state` — sparse per-key merge (debounced 500ms) so multi-device tabs don't clobber each other
- `GET /api/events` — SSE stream for real-time push to all connected browsers
- `POST /api/events` — broadcast events
- `POST /api/sync-all` — full journal rescan (KB + dossier + travel times + exploration + markets)
- `GET /api/position` — latest position from journals on demand
- `GET /api/watcher-status` — live watcher status
- `GET /api/arrival-briefing` — the briefing for the station being come in to (`null` when there is none); pushed as `arrival_briefing` on the SSE stream
- `GET /api/lepus/state`, `POST /api/lepus/act`, `POST /api/lepus/sim`, `POST /api/lepus/preview`, `POST /api/lepus/real` — the Dark Lepus add-on game. `?run=real` is your own run, `?run=sim` the simulation, `?run=auto` your run once it has begun; `/real` begins a run or puts it aside. A change is pushed as `lepus_changed` on the SSE stream
- `GET /api/onfoot`, `GET /api/onfoot/visit?id=`, `GET /api/onfoot/live`, `POST /api/onfoot/target` — on-foot work: the pickup list and the log of every time on the ground, one visit with its walked track, the walk under way with where you stand now (the live map), and the target being worked toward; a change is pushed as `onfoot_update` on the SSE stream
- `POST /api/refresh-companion-files` — re-read Cargo.json + Market.json (iPad-accessible)
- `POST /overlay` — forward messages to EDMCModernOverlay (TCP port 5010)

### Server-Side Journal Reader
Journal files (`Journal.*.log`, `Cargo.json`, `Market.json`, `NavRoute.json`) are read **by the server process**, not the browser. The server polls every 2 seconds, parses new events, applies state patches directly to `colony-data.json`, and pushes SSE updates to every connected device. Overlay messages go straight to EDMCModernOverlay over TCP. Chat commands (`!colony needs`, `!colony score`, etc.) are dispatched server-side too.

No Chrome tab required on the gaming PC — FC cargo, position, dock welcome, NPC threat alerts, scoring, chat commands all fire from the exe process alone. Close Chrome, play the game, your iPad/Surface still updates live.

### Multi-Device Access
Any device on your local network can access the app at `http://<your-pc>:5173?token=<auto-generated-token>`. Token is generated on first run and saved to `colony-token.txt`. Localhost connections bypass token auth.

iPad, iPhone, Surface, any Firefox or Safari browser gets full functionality — including Sync All, FC cargo refresh, and project management. The File System Access API is no longer required (server owns journal access).

### External Services
| Service | Used for | How often | Without it |
|---------|----------|-----------|------------|
| [Spansh](https://spansh.co.uk) | Scouting, threats, chain watch seed, radar lookback, War & Peace | User-driven at 1.1 s spacing; chain seed once; lookback at most every 5 min; War & Peace cached until the weekly tick | Scouting, threats and lookback stop |
| [EDSM](https://www.edsm.net) | Arrival traffic, factions, colony watch | Once per jump (10 min cache); at most 5 calls per dock | Arrival overlays lose the traffic line |
| [Ardent Insight](https://ardent-insight.com) | Live commodity buyers and prices (EDDN-fed) | Hourly per commodity, cached; Sell page lookups cached an hour; a daily history sample | Prices fall back to your own markets, then the galactic average |
| EDDN firehose (`eddn.edcd.io:9500`) | Proximity radar, chain watch, the Map's populated-systems upkeep | Always on while enabled — about 1.8 GB a day inbound | Radar and chain watch dormant. Switch in Settings |
| GalNet CMS | Co-pilot news beat | Every 30 min | No news lines |
| BGS tick service | Tick awareness | Every 15 min | Tick features dormant |
| GitHub Releases | Update banner | On boot and every 6 h | No update banner |
| Local `claude` command | Co-pilot live lines | One at a time, 20 s timeout, breaker | Canned lines |
| Anthropic API (optional, your key) | Co-pilot live lines, station opinions and screenshot reading, when picked in Settings | One at a time; monthly spend cap | Canned lines |

Browser-side calls are proxied through the server (`/spansh-api/*`, `/edsm-api/*`, `/ardent-api/*`) to avoid CORS. Nothing the journals feed needs the network; every external call fails quiet with a fallback.

### Gallery
Screenshots stored server-side in `colony-images/`. Upload from any device including iOS camera. F10 shots arrive as 31.6 MB BMPs and are re-encoded to JPEG (quality 90, about 1.2 MB) as they land, with anything still on disk converted at startup; the originals in your Pictures folder are never touched. An F10 becomes a picture of a place only when a *Record this spot* press claims it (within three minutes, either order); every other one waits in that system's F10 roll on the system page, where one click makes it a picture of the body or station it was taken at. Images associate with systems and show on system detail pages, dashboard cards, the Architect's Domain, Sights and the Commander's Log.

---

## Scoring Algorithm

Systems are scored for colonization potential based on:

| Factor | Weight | Description |
|--------|--------|-------------|
| Qualifying bodies | Foundation | Landable, <2.5 Earth masses, non-icy (unless atmospheric) |
| Star rarity | High | Black Hole (20pts), Neutron (20), O-class (18), Wolf-Rayet (15), White Dwarf (12) |
| Atmosphere diversity | Medium | Unique atmosphere types across bodies |
| Agricultural worlds | Medium | Bodies suitable for agriculture |
| Ring presence | Low | Bodies with ring systems |
| Pristine reserves | Low | Unspoiled resource deposits |

**Data source priority**: Journal data wins when it has strictly more bodies than Spansh. On tie or Spansh has more, Spansh wins. This ensures the most complete picture.

---

## Tier System

Colonized systems are classified by their installation count:

| Tier | Label | Installations | Card Style |
|------|-------|--------------|------------|
| 1 | Outpost | 1-2 | Slate border |
| 2 | Settlement | 3-4 | Emerald border + glow |
| 3 | Colony | 5-7 | Violet border + glow |
| 4 | Hub | 8+ | Gold border + glow |

Tier is determined by T2/T3 installation points when available, falling back to raw installation count.

---

## Getting Started

### Prerequisites
- Windows 10/11
- Elite Dangerous (for journal data)
- A modern browser — Chrome, Edge, Firefox, Safari all work. The server owns journal access now, so browser choice doesn't matter.
- [Node.js](https://nodejs.org/en/download) v20 or newer — needed to build from source (`npm install`, `npm run build:exe`) or to use the `.bat` launcher; the standalone `.exe` bundles its own and needs nothing installed
- [EDMCModernOverlay](https://github.com/SweetJonnySauce/EDMCModernOverlay) (optional, for in-game overlay)

### Running the App

**Option 1: Standalone Executable (recommended)**
```bash
# Build the exe
npm install
npm run build:exe

# Run it
./ed-colony-architect.exe
```
The build produces two artifacts: `ed-colony-architect.exe` (standalone — bundles Node.js, carries the app icon and version info, no install needed) and a `.bat` fallback launcher that requires Node.js installed on the machine. Use the .exe when available.

**Option 2: Development Mode**
```bash
npm install
npm run dev        # Vite dev server with HMR
# In another terminal:
node server.mjs    # API server for storage + proxies
```

**Option 3: Production Server**
```bash
npm install
npm run build
npm start          # Serves built files + API
```

### First Launch
1. The app opens Chrome automatically at `http://localhost:5173`
2. The journal folder is auto-detected (`C:\Users\<You>\Saved Games\Frontier Developments\Elite Dangerous`); set an override in **Settings** only if yours lives elsewhere
3. Go to **Dashboard** → click **Sync All from Journal** to detect existing colonies and build the knowledge base
4. Play. The server-side journal reader tracks everything from then on; the mining and carrier ledgers backfill themselves from your journal history on first run

### Network Access (iPad/Phone)
The console shows a URL like:
```
Network: http://192.168.1.100:5173?token=abc123...
```
Open this on any device on the same network. Bookmark it on your iPad for quick access.

---

## Configuration

### Settings Page
- **Commander Name** — your CMDR name
- **Ship Cargo Capacity** — auto-detected from Loadout events, manual override available
- **Home System** — reference point for distance calculations
- **Fleet Carrier** — callsign (XXX-XXX format), auto-detected market ID
- **Squadron Carriers** — track multiple fleet carriers
- **Domain Highlights** — configure which star types, atmosphere types, and station types appear as showpieces
- **Overlay** — enable/disable, connection status, test button
- **Co-pilot** — persona (Wren, Tycho, K2), humour and honesty dials, voice
- **Proximity radar** — the EDDN feed on or off (default on); a flip takes effect within a minute
- **Journal folder** — auto-detected; an override field for a non-standard location
- **Data Management** — export/import JSON backups, reset

### Domain Highlights
Toggleable chips for each category:
- **Stars**: Black Hole, Neutron Star, Wolf-Rayet, White Dwarf, O-class, Carbon Star, B-class, A-class, F-class, G-class, K-class, M-class, Brown Dwarf
- **Atmospheres**: Oxygen, Nitrogen, Ammonia, Carbon Dioxide, Sulphur Dioxide, Water, Methane, Argon, Helium, Neon
- **Stations**: Dodec Spaceport, Coriolis Station, Orbis Station, Ocellus Station, Asteroid Base, Megaship, Planetary Port, Surface Station, and more

---

## Data Files

| File | Purpose |
|------|---------|
| `colony-data.json` | All app state (projects, systems, settings, sessions, market snapshots, carrier record) |
| `colony-token.txt` | Auth token for network access |
| `colony-gallery.json`, `colony-images/` | Screenshot metadata and files (JPEG; BMPs are converted on arrival and at startup) |
| `colony-gallery-shots.json` | Game shots you deleted from the gallery (so they are never filed again) and the one-time F10 roll move |
| `backups/` | Timestamped recovery snapshots of the state file |
| `mining-log.jsonl` | Append-only rock log for asteroid mining |
| `mining-rings.json`, `mining-trophies.json`, `mining-annotations.json` | Ring and hotspot index from your scans, trophies and streaks, your notes |
| `surface-mining-log.jsonl`, `surface-mining-annotations.json`, `surface-track.jsonl` | Surface mining ledger, your tags and ratings, the breadcrumb track |
| `market-means.json` | The game's galactic averages, from every market you open |
| `market-history.jsonl` | A year of price history: market reads, daily Ardent samples, your own sales |
| `eddn-markets.json` | Latest price lists other pilots uploaded for stations within 100 ly, kept a week (the arrival briefing's nearby prices) |
| `bgs-ticks.json` | The last 90 tick times seen, so trade can be matched to the tick that scored it |
| `lepus-art/` | Optional pictures for Dark Lepus's "What needs you" list: `seen`, `opening`, `wrong`, `hot`, `back`, `exposed`, `candidate`, `event`, `errand`, `contact`, `veteran`, `notice`, `held`, `sour`, `repair`, each as `.png`, `.jpg` or `.webp`; pictures across the tabs (`hangar`, which also stands in for any tab without its own, `training`, `bunks`, `cabins`, `quarters`, `board`); and one for each hull (`hull-<id>`, also as `.svg`). A plain emblem or a drawn icon stands in for any that is missing. Kept out of the repository |
| `dark-lepus.json` | Your own Dark Lepus run (the add-on game), fed by the game's journal. It exists once you begin a run. Putting a run aside keeps it as `dark-lepus.abandoned-backup.json` |
| `dark-lepus-sim.json` | The Dark Lepus simulation's own save. A save from an earlier build is carried forward the first time it is opened, and the old file is kept beside it as `dark-lepus-sim.v3-backup.json` |
| `onfoot.json` | The upgrade the On Foot pickup list is working toward |
| `settlement-terminals.json` | Key codes read off settlement terminals from your F10 shots, per settlement, each with when it was read |
| `carrier-ledger.jsonl` | The carrier cargo transaction ledger |
| `journal-stats.json` | Lifetime statistics from the journal |
| `chain-watch.json` | The chain-watch frontier ledger |
| `copilot-memory.json`, `copilot-captures.jsonl`, `copilot-characters/` | Co-pilot memory (incl. station opinions), captured lines and ratings, persona portraits |
| `anthropic-key.txt`, `copilot-spend.json` | Your Anthropic API key (optional; you create it) and the monthly API spend ledger |
| `journal-position.json` | Where the journal reader stopped, so the next start carries on from there (events written while the exe was closed are no longer skipped) |

All files are created automatically, live next to the executable, and are ignored by git. Back up `colony-data.json` and the `.jsonl` ledgers to preserve your data.

---

## Project Structure

```
ed-colonization-tracker/
├── src/
│   ├── app/                    # App shell, routing, layout
│   ├── components/             # Shared UI components
│   ├── data/                   # Static datasets (commodities, station types, installations)
│   ├── features/
│   │   ├── carrier/            # Fleet carrier page (transaction ledger, baselines)
│   │   ├── chains/             # Chain Watch
│   │   ├── companion/          # iPad companion page
│   │   ├── copilot/            # Co-pilot page and persona picker
│   │   ├── dashboard/          # Dashboard, tier utils, system cards
│   │   ├── domain/             # Architect's Domain page + helpers
│   │   ├── faq/, wiki/         # FAQ & Help, the reference wiki
│   │   ├── journal-stats/      # Journal history scanner
│   │   ├── map/, system-view/  # Colony map (SVG), orrery
│   │   ├── materials/          # Engineering materials
│   │   ├── mining/             # Asteroid mining page and HUD
│   │   ├── planner/            # Chain route planner
│   │   ├── projects/           # Project CRUD pages
│   │   ├── radar/, threats/    # Proximity radar, threat watch
│   │   ├── rewards/            # Reward decision support
│   │   ├── scouting/           # Expansion scouting, scout map
│   │   ├── sell/               # Sell Cargo
│   │   ├── sessions/           # Play session tracking
│   │   ├── settings/           # Settings page
│   │   ├── sights/             # Postcard ledger
│   │   ├── sources/            # Commodity source finder
│   │   ├── surface-mining/     # Surface (Rhino) mining page
│   │   ├── systems/            # System detail, bodies tab, nearby tab
│   │   └── war-peace/          # BGS conflicts
│   ├── lib/                    # Core algorithms (pathfinder, scorer, utils)
│   ├── services/               # External integrations (journal, overlay, APIs)
│   ├── store/                  # Zustand store, types, gallery store
│   └── styles/                 # Global CSS
├── server/
│   ├── ai/                     # Co-pilot: personas, beats, arbiter, voice, canned corpus
│   ├── chains/                 # Chain watch and threat watch
│   ├── journal/                # Journal reader, processors, mining, surface mining, ledgers, prices
│   ├── radar/                  # EDDN listener (hand-rolled ZMTP), radar state
│   └── update/                 # Self-update check
├── tests/                      # Vitest suites (run with `npm test`)
├── scripts/, tools/            # Generators (price mirror) and repair tools
├── build-exe.mjs               # Standalone exe builder (esbuild bundle → Node SEA → icon)
├── server.mjs                  # Dev/production server
├── vite.config.ts              # Vite configuration
└── package.json
```

---

## Journal Events Processed

The app reads and processes these Elite Dangerous journal events:

**Navigation**: FSDJump, Location, SupercruiseEntry, SupercruiseExit, Docked, Undocked, Status.json (position, heading, altitude, nav lock)
**Exploration**: FSSDiscoveryScan, Scan, SAAScanComplete, SAASignalsFound, FSSAllBodiesFound, CodexEntry, Screenshot
**Colonization**: ColonisationSystemClaim, ColonisationBeaconDeployed, ColonisationConstructionDepot, ColonisationContribution
**Ship**: Loadout, ShipyardSwap, Cargo.json, Market.json (including MeanPrice), MarketBuy, MarketSell
**Mining**: ProspectedAsteroid, MiningRefined, LaunchSRV, DockSRV, Cargo (Vessel SRV), CargoTransfer
**Fleet Carrier**: CarrierBuy, CarrierJump, CarrierStats, CarrierDepositFuel, CarrierTradeOrder, CargoTransfer
**Materials**: Materials, MaterialCollected

---

## Contributing

This is a personal project built with Claude Code. Feature requests and bug reports welcome via GitHub Issues.

## License

MIT
