import { useState } from 'react';

interface FaqItem {
  question: string;
  answer: React.ReactNode;
  category: string;
}

const faqItems: FaqItem[] = [
  {
    category: 'Surface Mining',
    question: 'Why does the Companion page turn into the approach?',
    answer: (
      <>
        <p>
          While an approach run is in progress (1.97.0) the Companion page shows the run in place of its usual
          cards: the coach&rsquo;s word, the pad once it is granted, the Approach page&rsquo;s graph, and the
          run&rsquo;s phases. The NPC threat banner and the cargo-scan warning still show above it.
        </p>
        <p className="mt-2">
          <strong>The graph</strong> (1.97.1) is altitude against distance to the target, both on log axes so
          the last few kilometres get the room. Your run so far is the solid line, coloured by phase, with the
          ship at its head and a dot at each mark. The dashed line is your shortest clean run there, in the ship
          you are flying when it has one on file and otherwise in the hull named beside &ldquo;vs shortest&rdquo;.
          The shaded band is where your clean runs have been, and the two thin dashed lines are the glide corridor.
          You fly left to right; the target is at the right-hand end. On a first visit there is nothing on file
          to compare with, so the run is drawn alone. Under the graph, one line of figures: distance to the
          target, altitude, the HUD countdown, and how far ahead or behind the shortest run you are. Slope,
          closing speed and the time from 100 km are on the Approach page.
        </p>
        <p className="mt-2">
          <strong>Show companion</strong> brings the usual cards back for the rest of that run, with the
          approach as one line at the top; tap that line to go back. The page returns to normal by itself at the
          dock or touchdown, with a line for 20 seconds saying how the run went, or straight away when the run
          is dropped (leaving the body, a jump, a reload).
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'What does the Approach page measure?',
    answer: (
      <>
        <p>
          Every descent from orbital cruise to a pad or a surface-mining site, sampled once a second and
          measured against your shortest run at that target. A run opens on <code>ApproachBody</code>;
          <code>ApproachSettlement</code> names the port and its coordinates; the Glide Mode status flag
          brackets the glide; <code>DockingRequested</code> and <code>DockingGranted</code>, then the
          &ldquo;DockingComputer&rdquo; music track for the hand-off and any retake; <code>Docked</code> or
          <code>Touchdown</code> closes it. Position comes from Status.json, which only carries it from
          orbital cruise onward, and distances are measured on the body&rsquo;s radius.
        </p>
        <p className="mt-2">
          The reference is your shortest clean run: a ghost line on the slope and ahead or behind in the live
          figures. The recommended entry is two numbers from the HUD: the range to cross the orbital-cruise
          line at and the countdown to show there, taken from your own crossings at that site that were on
          track and at 0:07 or over. A site with fewer than three borrows the ones from other sites on the same
          body. The overlay shows the target until the line, then how the crossing went. A glide whose flag
          clears more than 5 km above where
          glides usually end at that site counts as broken and stays out of the reference (3 km is taken as
          usual until a site has three glides on file); the corridor is nominal until three clean glides set your own. Runs
          live in <code>approach-runs.jsonl</code> next to the exe.
        </p>
        <p className="mt-2">
          In orbital cruise the overlay may show one of two speed words. Both read the countdown on your HUD,
          steadied over two seconds because the one-second figure jumps. <strong>DECREASE SPEED</strong> shows
          after a hot or a sharp entry once that countdown is at 0:05 or under, from the line down to 150 km,
          and stays until it is back to 0:07. Below 150 km it is not said, and while the countdown still reads
          0:05 or under down there the line is left blank. <strong>INCREASE SPEED</strong> shows above 40 km,
          while the pitch needed to your fastest run&rsquo;s glide point is under 45&deg;, after three readings
          in a row of 0:08 or over that are also at least four seconds above your fastest run&rsquo;s at that
          altitude, and never after a hot entry.
        </p>
      </>
    ),
  },
  // --- About ---
  {
    category: 'About',
    question: 'What is ED Colony Architect?',
    answer: (
      <>
        <p>
          ED Colony Architect is a companion app for Elite Dangerous focused on
          colonization, expansion scouting, and hauling logistics. It runs entirely
          on your local machine &mdash; a single executable that serves a web UI
          you open in your browser.
        </p>
        <p className="mt-2"><strong>Core features:</strong></p>
        <ul className="list-disc ml-5 mt-1 space-y-1">
          <li><strong>Colonization dashboard</strong> &mdash; Track all your colony projects, stations, tier advancement, and commodity progress in one place.</li>
          <li><strong>Hauling sessions</strong> &mdash; Start a session, and the app tracks every contribution, calculates what you still need to buy, and shows load lists.</li>
          <li><strong>Expansion scouting</strong> &mdash; Search for nearby systems, score them for colonization potential, and compare candidates side-by-side.</li>
          <li><strong>In-game overlay</strong> &mdash; Real-time overlay messages via EDMC showing scores, commodity needs, load lists, and discovery callouts.</li>
          <li><strong>Chat commands</strong> &mdash; Type <code>!colony</code> commands in any in-game chat to trigger overlay responses on demand.</li>
          <li><strong>Market sourcing</strong> &mdash; Find where to buy commodities using local market snapshots and live Ardent Insight data.</li>
          <li><strong>Journal history</strong> &mdash; Analyze years of gameplay across all your journal files &mdash; systems visited, distance travelled, discoveries, combat, trade, and more.</li>
          <li><strong>Gallery</strong> &mdash; Screenshot gallery for your colonies and installations.</li>
          <li><strong>Asteroid &amp; Surface Mining</strong> &mdash; Two ledgers: rocks and hotspots for ring mining, signals and deposits for the Rhino. Rates, values, photos, ratings.</li>
          <li><strong>Co-pilot</strong> &mdash; Three voiced personas (Wren, Tycho, K2) that react to what you are doing, with live generation or a curated canned corpus.</li>
          <li><strong>Radar &amp; Threats</strong> &mdash; What other commanders are doing within 200 ly, and who is building towards your systems.</li>
          <li><strong>Reward info</strong> &mdash; The three facts a mission board never tells you about an item reward.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'About',
    question: 'What is the design philosophy?',
    answer: (
      <>
        <p>
          <strong>Standalone-first, API-augmented, game-integrated.</strong>
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-2">
          <li>
            <strong>Standalone-first</strong> &mdash; The app works entirely from
            local files. Your Elite Dangerous journal files are the primary data
            source. All project data, settings, scouted systems, and market snapshots
            are stored in <code>colony-data.json</code> next to the executable on
            your PC. No account, no login, no cloud dependency.
          </li>
          <li>
            <strong>API-augmented</strong> &mdash; External APIs enrich the experience
            but are never required. Spansh provides body data for systems you haven&rsquo;t
            personally scanned. Ardent Insight provides live market prices. If these
            services are down, everything still works from your local data.
          </li>
          <li>
            <strong>Game-integrated</strong> &mdash; The in-game overlay (via EDMC)
            and chat commands (<code>!colony</code>) let you interact with the app
            without alt-tabbing. The journal watcher processes events in near-real-time
            so the overlay reacts within 2&ndash;3 seconds of in-game actions.
          </li>
        </ul>
      </>
    ),
  },

  {
    category: 'About',
    question: 'Credits & data sources',
    answer: (
      <>
        <p>
          This app stands on the shoulders of community work. Specifically:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-2">
          <li>
            <strong>CMDR Mechan&rsquo;s <em>Elite Dangerous Colonization Mega Guide</em></strong> &mdash;
            the authoritative reference for colonization mechanics, base inheritable
            economies, strong/weak link rules, body modifiers, system scoring,
            and per-facility data. The installation-type catalog in this app uses
            its <code>systemScore</code> values (Appendix C) and its strong-link /
            economy modifier semantics for the build-optimizer logic.
            <br />
            Find it linked from the &ldquo;Colonization Mega Guide&rdquo; thread
            on the Frontier Forums or via{' '}
            <a href="https://www.youtube.com/c/Astyrrean" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              CMDR Mechan&rsquo;s YouTube channel
            </a>.
          </li>
          <li>
            <strong>Raven Colonial</strong> by CMDR Grinning2001 &mdash; canonical
            installation type list (the 55 entries that seed
            <code> src/data/installationTypes.ts</code>), the per-installation build
            requirements and total haul tonnage (60 build types) plus the
            body/system economy buffs &mdash; both extracted offline to{' '}
            <code>ravenBuildTypes.json</code> / <code>ravenBodyBuffs.json</code> to
            power the commodity build-recommender &mdash; and the colonization bridge
            plotter that complements this app for system planning.
          </li>
          <li>
            <strong>Spansh galaxy data</strong> by CMDR Spansh &mdash; powers the
            Sources page system lookups, War &amp; Peace conflict search, and
            scouting reports. Free public API.
          </li>
          <li>
            <strong>Ardent Insight</strong> &mdash; live commodity market data
            for the Sources page. Updated continuously from EDDN traders&rsquo;
            uploads.
          </li>
          <li>
            <strong>EDSM &amp; INARA</strong> &mdash; engineer blueprint references,
            station / station-type lookups, faction data. EDSM also supplies the
            arrival traffic report (one request per jump, 10-minute cache).
          </li>
          <li>
            <strong>EDDN firehose</strong> &mdash; the Proximity Radar subscribes to the
            public EDDN relay (one persistent socket, a few KB/s) for live anonymized
            activity. Nothing is ever uploaded by this app — listen-only.
          </li>
          <li>
            <strong>EDMC (Elite Dangerous Market Connector)</strong> &mdash;
            provides the in-game overlay socket this app pushes messages to.
          </li>
        </ul>
        <p className="mt-2">
          User&rsquo;s own build-plan reference (Col 173 Sector AX-J d9-52) supplied
          the per-facility commodity tonnage data for the 8 most-built installation
          types. Empirical medians from your own completed projects can be regenerated
          via <code>tools/backfill-installation-builds.mjs</code>.
        </p>
      </>
    ),
  },

  // --- Getting Started ---
  {
    category: 'Getting Started',
    question: 'How does this app read my journal data?',
    answer: (
      <>
        <p>
          The <strong>server process</strong> (the exe) reads your Elite Dangerous
          journal files directly from disk. Any browser on any device can then
          view the same data &mdash; Chrome, Firefox, Safari, iPad, Surface, all
          work. No browser permission dialog, no File System Access API, no
          lost connection if Chrome loses focus.
        </p>
        <p className="mt-2">
          <strong>Initial sync</strong> (tap &ldquo;Sync All from Journal&rdquo;)
          reads every Journal.*.log file in your folder, parsing Docked, FSDJump,
          ColonisationContribution, Market, Location, Scan and other events to
          build a complete picture of your colonization progress, scouted systems,
          carrier cargo, etc.
        </p>
        <p className="mt-2">
          <strong>Live watcher</strong> polls the active journal file every 2
          seconds and Cargo.json / Market.json every 5 seconds. When Elite
          Dangerous writes new events, the server reads only the new bytes,
          parses them, and pushes updates to every connected client (PC, iPad,
          Surface, etc.) via Server-Sent Events.
        </p>
        <p className="mt-2 text-muted-foreground text-xs">
          Journal folder is auto-detected at: C:\Users\YourName\Saved Games\Frontier
          Developments\Elite Dangerous. Override via the <code>ED_JOURNAL_DIR</code>
          environment variable if yours is elsewhere.
        </p>
      </>
    ),
  },
  {
    category: 'Getting Started',
    question: 'Do I need to re-sync every time I open the app?',
    answer: (
      <>
        <p>
          All project data, settings, scouted systems, and gallery images are
          persisted server-side in <code>colony-data.json</code> (and{' '}
          <code>colony-images/</code> for gallery files) next to the executable.
          You do <strong>not</strong> lose data between sessions, and every
          connected device sees the same data.
        </p>
        <p className="mt-2">
          However, the journal folder permission is not persisted across browser
          restarts in all configurations. If the app says &quot;No folder
          selected&quot; on the Settings page, click &quot;Select Folder&quot;
          again to re-grant access. A quick sync from the Dashboard will catch
          up on any events that happened while the app was closed.
        </p>
      </>
    ),
  },
  {
    category: 'Getting Started',
    question: 'What happens if I have very old journal files in the folder?',
    answer: (
      <p>
        The app handles mixed journal file formats correctly. Elite Dangerous
        changed its journal filename format from <code>Journal.YYMMDD...</code>{' '}
        to <code>Journal.YYYY-MM-DDTHH...</code> over the years. Files are
        sorted by modification date (not filename) so the correct &quot;latest&quot;
        file is always identified, regardless of naming format. Old files are
        still read during initial sync for historical data.
      </p>
    ),
  },

  // --- Journal Sync & History ---
  {
    category: 'Journal Sync & History',
    question: 'What does the journal sync actually extract?',
    answer: (
      <>
        <p>
          The initial sync reads <strong>every</strong> journal file in your folder &mdash;
          potentially hundreds of files spanning years of gameplay. It extracts:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Colonization data</strong> &mdash; Construction depots, contribution events, system claims, beacon placements, and completed projects.</li>
          <li><strong>Station &amp; system knowledge</strong> &mdash; Every system you&rsquo;ve visited and every station you&rsquo;ve docked at, with coordinates, population, station types, and market IDs.</li>
          <li><strong>Fleet Carrier data</strong> &mdash; Carrier buy events, callsigns, market IDs, and cargo transfer history.</li>
          <li><strong>Exploration data</strong> &mdash; Body scans, FSS discoveries, and FSSAllBodiesFound events used for expansion scoring.</li>
          <li><strong>Market snapshots</strong> &mdash; Full commodity listings from Market.json captures at stations and carriers.</li>
        </ul>
        <p className="mt-2">
          This means the app knows about hundreds or thousands of systems and stations
          from your personal history, which powers features like the expansion scouting
          (marking systems you&rsquo;ve already visited) and the &ldquo;Sources&rdquo; page
          (finding commodity sellers from stations you&rsquo;ve docked at).
        </p>
      </>
    ),
  },
  {
    category: 'Journal Sync & History',
    question: 'What is the Journal History page?',
    answer: (
      <>
        <p>
          The Journal History page (accessible from the navigation) performs a deep scan
          of <strong>all</strong> your journal files and compiles lifetime statistics:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Travel</strong> &mdash; Total jumps, distance travelled, unique systems visited, stations docked at, most-visited systems with dates.</li>
          <li><strong>Exploration</strong> &mdash; Systems honked, bodies scanned, surfaces mapped, first discoveries (Earth-likes, water worlds, ammonia worlds), planet landings, exploration earnings.</li>
          <li><strong>Combat</strong> &mdash; Bounties collected, combat bonds, deaths, interdictions and escapes.</li>
          <li><strong>Trade</strong> &mdash; Tons bought/sold, credits spent/earned, missions completed, top traded commodities, colonization contributions.</li>
          <li><strong>Game stats</strong> &mdash; Time played, current wealth, farthest distance from Sol, engineers used.</li>
        </ul>
        <p className="mt-2">
          It also includes a <strong>system search</strong> so you can look up any system
          and see how many times you visited it and when.
        </p>
        <p className="mt-2">
          Since v1.28.9 the scan runs <strong>on the server with a persistent, incremental
          cache</strong> (journal-stats.json): the page loads instantly from cache, only{' '}
          <em>new</em> journal data is ever read (the active file resumes from its exact byte
          offset), and it auto-catches-up in the background when new files exist. The first
          scan is the only long one — and the page works from network devices like iPads.
        </p>
      </>
    ),
  },

  // --- Proximity Radar ---
  {
    category: 'Proximity Radar',
    question: 'What is the Proximity Radar?',
    answer: (
      <>
        <p>
          The 🛰️ Radar page is a live sensor console: <strong>commander activity within
          200 ly of your position</strong>, from the public EDDN firehose blended with a
          7-day Spansh lookback, re-centering on every jump. Layers: colonization/build
          activity (the headline), high-score sites from your own scouted data, atmosphere
          leads, conflicts, power/faction, and anonymous traffic.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Zoom</strong> — 25/50/100/200 ly buttons; an "N ON SCOPE · +M BEYOND" counter tracks what the zoom hides.</li>
          <li><strong>2D/3D</strong> — 3D tilts the disc; drag to orbit. The vertical stems are height above/below the galactic plane.</li>
          <li><strong>✦ SAG A*</strong> rides the rim as the orientation anchor — a compass N means little this close to the core.</li>
          <li><strong>Tap any blip</strong> to identify it (works on iPad — nothing depends on hover). ⛶ FULL covers the whole screen.</li>
          <li><strong>Populated systems can never be prospects</strong> — anything with confirmed population is not colonizable, so it only counts as traffic.</li>
        </ul>
        <p className="mt-2">
          Honesty rules are load-bearing: EDDN is anonymized (activity, never identities),
          counts are hedged &ldquo;that I&rsquo;ve heard of,&rdquo; and an empty scope means
          <em> quiet</em>, not empty space. If the badge reads LINK DOWN, the app&rsquo;s server
          (the exe) stopped answering — not EDDN.
        </p>
      </>
    ),
  },
  {
    category: 'Proximity Radar',
    question: 'Are the radar counts unique players?',
    answer: (
      <>
        <p>
          The <strong>ACTIVE NEARBY</strong> stat is unique-ish people: every EDDN message
          carries an anonymized-but-stable uploader ID, and the stat counts distinct IDs
          within your selected zoom range over 15 minutes. One commander jumping through
          ten systems counts once. (Caveat: the ID is per tool install, so one player
          running two upload tools counts twice.)
        </p>
        <p className="mt-2">
          The <strong>blips</strong> are messages, not people — one busy commander scanning
          a system pings repeatedly. And everything shares one blind spot: only players
          running an upload tool (EDMC etc.) are audible at all. Every number is a floor.
        </p>
      </>
    ),
  },
  {
    category: 'Proximity Radar',
    question: 'What is the arrival traffic report (🚦)?',
    answer: (
      <>
        <p>
          On every hyperspace arrival the overlay shows local traffic from two sources:
          <strong> EDSM&rsquo;s passage log</strong> (&ldquo;~466 today · 1,735 this wk&rdquo; —
          logged <em>visits</em> by EDSM-feeding players, not unique people) and{' '}
          <strong>our own unique count</strong> — distinct anonymized uploaders heard in that
          system over 24 h (true unique, but only what this exe personally heard while running).
        </p>
        <p className="mt-2">
          The EDSM fetch fires at StartJump — during the FSD charge — so the number is cached
          before you land. Exactly one EDSM request per jump, 10-minute cache, no polling.
          The Companion page&rsquo;s 🚦 button pushes the same report to the overlay on demand,
          and the radar readout shows it as CENTER TRAFFIC.
        </p>
      </>
    ),
  },

  // --- Expansion Scouting & Scoring ---
  {
    category: 'Expansion Scouting',
    question: 'What is the ✨ epic view flag?',
    answer: (
      <>
        <p>
          A geometry flag (no score points) marking systems with a genuinely spectacular
          sight, calibrated against real benchmarks. It fires on any of:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Twin worlds</strong> — sibling bodies ≥20° in each other&rsquo;s sky (HIP 47126 ABCD 1 a/b: 24.7°, co-orbiting 4,194 km apart).</li>
          <li><strong>Ring-edge moon</strong> — a landable orbiting within 5% of its parent&rsquo;s ring edge (d9-52 2 a: 1.01×), or <em>inside</em> the rings (HIP 52629 2 a: 0.35×).</li>
          <li><strong>Big-sky parent</strong> — a landable moon whose parent fills ≥45° of sky.</li>
          <li><strong>Tight stellar binary</strong> — two stars within 0.1 AU.</li>
        </ul>
        <p className="mt-2">
          It renders as a small ✨ chip on the row (hover for a summary) with full reasons
          in the expanded panel — deliberately not a banner. Systems scored before a
          threshold change keep their old flag until rescored (&ldquo;Rescore stale&rdquo; on the Expansion page re-checks flagged systems scored before the current rules).
        </p>
      </>
    ),
  },
  {
    category: 'Expansion Scouting',
    question: 'Which Bodies filter bucket should I scan?',
    answer: (
      <>
        <p>
          The buckets mirror the measured yield across the commander&rsquo;s own scored
          systems (Aug 2026): <strong>41+ bodies → ~53% score ≥60</strong>; 21&ndash;40 →
          ~26%; 10&ndash;20 → ~7%; 1&ndash;9 → ~0.4% (skip it). Body count alone means
          little — the score only counts <em>qualifying</em> bodies (landable, non-icy
          unless atmospheric, &lt;2.5 Earth masses) and caps that at 15 points; the rest is
          composition. But compact gems exist: d9-52 (126) and HIP 47126 (94) both live in
          the 10&ndash;20 bucket. Scan 21+ first for yield, sweep 10&ndash;20 for the gems.
        </p>
      </>
    ),
  },
  {
    category: 'Expansion Scouting',
    question: 'Why is Top Expansion Candidates filtered by region?',
    answer: (
      <>
        <p>
          Once your scouting spans multiple regions (Bubble turf + Colonia), a global
          top-10-by-score stops meaning anything — Colonia elites bury Bubble candidates
          that are actually reachable from your colonies. Scouted systems cluster
          automatically by coordinates (2,000 ly link distance), labeled by nearest
          landmark (Bubble / Colonia / Sag A*), and the candidates panel defaults to the
          region <em>you are currently standing in</em>. Switch regions (or All) with the
          dropdown. System links on the Expansion page open in a <strong>new tab</strong> so
          clicking one never throws away your search results.
        </p>
      </>
    ),
  },
  {
    category: 'Expansion Scouting',
    question: 'How does the colonization scoring system work?',
    answer: (
      <>
        <p>
          Each system is scored on how suitable it is for colonization. The score is
          a sum of category points, with a theoretical maximum around 230+:
        </p>
        <table className="mt-2 text-xs w-full">
          <thead>
            <tr className="border-b border-border">
              <th className="text-left py-1 pr-4">Category</th>
              <th className="text-left py-1 pr-4">Points</th>
              <th className="text-left py-1">Details</th>
            </tr>
          </thead>
          <tbody className="text-muted-foreground">
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Star Type</td>
              <td className="py-1 pr-4">up to 60</td>
              <td className="py-1">Black Hole/Neutron: 20, O-type: 18, Wolf-Rayet: 15 (hazardous), White Dwarf: 12, B-type: 8, Carbon: 6, A-type: 4</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Atmospheres</td>
              <td className="py-1 pr-4">diminishing</td>
              <td className="py-1">1st: 15, 2nd: 12, 3rd: 9, each additional: 5. Icy atmospheric worlds get half points. Distance decay applies for primary star bodies.</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Oxygen Bonus</td>
              <td className="py-1 pr-4">up to 45</td>
              <td className="py-1">+15 per oxygen atmosphere, <strong>non-icy bodies only</strong>. Distance decay applies.</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Exotic Atmospheres</td>
              <td className="py-1 pr-4">up to 50</td>
              <td className="py-1">Bonus for rare <strong>non-icy</strong> landable atmospheres: Neon / Silicate Vapour +25, Argon-rich +12, Water / Methane-rich +8, Methane / Argon +4. Distance decay applies. Icy bodies score nothing here.</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Rings</td>
              <td className="py-1 pr-4">up to 30</td>
              <td className="py-1">+15 per ringed landable body</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Proximity</td>
              <td className="py-1 pr-4">up to 20</td>
              <td className="py-1">+3 per pair of qualifying bodies within 100 Ls of each other</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Economy Diversity</td>
              <td className="py-1 pr-4">up to 15</td>
              <td className="py-1">+5 per unique non-Refinery economy type (Extraction, Industrial, Agriculture, High Tech, Tourism, Military)</td>
            </tr>
            <tr>
              <td className="py-1 pr-4 text-foreground">Body Count</td>
              <td className="py-1 pr-4">up to 15</td>
              <td className="py-1">+2 per qualifying body (landable, non-icy unless atmospheric, under 2.5 Earth masses)</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-muted-foreground text-xs">
          <strong>Distance decay:</strong> Bodies orbiting the primary star lose points
          based on distance &mdash; full value under 4,000 Ls, 70% at 4&ndash;10K Ls,
          40% at 10&ndash;20K Ls, 15% beyond 20K Ls. Secondary star bodies are not penalized.
        </p>
      </>
    ),
  },
  {
    category: 'Expansion Scouting',
    question: 'What bodies qualify for scoring?',
    answer: (
      <>
        <p>A body must meet all of these criteria to be counted as a qualifying colonization body:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Must be a planet</strong> (not a star or belt cluster)</li>
          <li><strong>Must be landable</strong></li>
          <li><strong>Must be under 2.5 Earth masses</strong></li>
          <li><strong>Must not be an icy body</strong> &mdash; unless it has an atmosphere (atmospheric icy worlds are valid colonization targets)</li>
        </ul>
        <p className="mt-2">
          Economy classification is derived from body properties: subtype (High Metal Content
          = Extraction, Rocky Ice = Industrial + Refinery), parent star type (Neutron/Black Hole
          = High Tech + Tourism, Brown Dwarf = Military), rings (Extraction), and biological/geological
          signals (Agriculture/Extraction).
        </p>
      </>
    ),
  },
  {
    category: 'Expansion Scouting',
    question: 'Where does the scoring data come from &mdash; Spansh or journal?',
    answer: (
      <>
        <p>Scoring uses a <strong>two-step process</strong>:</p>
        <ol className="list-decimal ml-5 mt-2 space-y-2">
          <li>
            <strong>&ldquo;Scan Journals&rdquo;</strong> &mdash; Extracts and caches exploration
            data (honks, FSS scans, body details) from your game logs. This does <em>not</em> score
            anything &mdash; it just prepares the data for use when scouting.
          </li>
          <li>
            <strong>&ldquo;Scout&rdquo; button</strong> &mdash; Scores an individual system. When
            you click Scout, the app checks your journal cache first, then queries Spansh. It picks
            whichever source has better data:
            <ul className="list-disc ml-5 mt-1 space-y-1">
              <li><strong>Spansh preferred</strong> when it has the same or more bodies (richer multi-commander data)</li>
              <li><strong>Journal preferred</strong> when you scanned strictly more bodies than Spansh has</li>
            </ul>
          </li>
        </ol>
        <p className="mt-2 text-muted-foreground text-xs">
          Systems with cached journal data show a {'\u{1F4D3}'} icon next to the Scout button. You can
          also use &ldquo;Scout All&rdquo; to batch-score all visible systems. The &ldquo;Rescore&rdquo;
          button re-fetches from Spansh for updated data. A system Spansh only knows the position of shows as
          {'\u26AC'} unclassified instead of a score &mdash; it is not empty, nobody has scanned it &mdash; and
          &ldquo;Rescore stale&rdquo; re-fetches only the visible systems a fetch can teach something about: Spansh holds
          more bodies than the record saw, the record still has no scan total, or an epic flag predates the current
          rules. Scan totals themselves come from the radius search, no fetch needed.
        </p>
      </>
    ),
  },

  // --- War & Peace (BGS conflicts) ---
  {
    category: 'War & Peace',
    question: 'What is the War & Peace tab for?',
    answer: (
      <>
        <p>
          Find systems near you with active <strong>conflicts</strong> &mdash; faction states like
          War, Civil War, or Election. Combat zones spawn during <span className="text-red-400">War</span>
          and <span className="text-orange-400">Civil War</span>; Election is mission-only (no CZs).
          Useful for finding combat work, BGS pushes, or Naval-rank progression.
        </p>
        <p className="mt-2">
          Reference defaults to your current commander system. Adjust radius, conflict states, system
          allegiance, and combatant allegiance. The combatant filter is a post-filter that catches
          systems where the controlling faction is NOT in your power but a minor faction at conflict IS.
        </p>
      </>
    ),
  },
  {
    category: 'War & Peace',
    question: 'How fresh is the War & Peace data?',
    answer: (
      <>
        <p>
          Spansh data is community-aggregated and updates daily-ish. Faction states only change weekly
          on the BGS tick (<strong>Thursday 07:00 UTC</strong>), so search results are cached server-side
          per tick. Cache hits are free; cache misses fire a single Spansh API call.
        </p>
        <p className="mt-2 text-amber-400/90">
          Spansh can be days behind reality. Use the <strong>Scout</strong> button on a candidate
          before flying &mdash; that pulls live EDSM data and gives you the actually-current state.
        </p>
      </>
    ),
  },
  {
    category: 'War & Peace',
    question: 'What does the Scout button do?',
    answer: (
      <>
        <p>
          Click the row to expand it, then hit <strong>🔍 Scout system</strong>. Server fetches in parallel:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>EDSM</strong> for live faction states (closer to real-time than Spansh)</li>
          <li><strong>Spansh</strong> system dump for full station / installation detail</li>
        </ul>
        <p className="mt-2">The synthesized scout report shows:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Conflict pairs</strong> &mdash; "Faction A vs Faction B" with allegiance tags. Marked "multiple conflicts" if 3+ same-state factions exist (verify in-game CZ list).</li>
          <li><strong>Combat anchors</strong> &mdash; installations / settlements owned by war factions, sorted by distance from arrival. Surface CZs spawn near these.</li>
          <li><strong>Service stations</strong> &mdash; refuel + repair + rearm sorted by distance, so you know where to bounce between fights.</li>
          <li><strong>Notes</strong> &mdash; warnings about multiple simultaneous conflicts, missing data sources.</li>
        </ul>
        <p className="mt-2">Reports persisted in <code>scoutedConflicts[systemAddress]</code> and stay valid until the next BGS tick.</p>
      </>
    ),
  },
  {
    category: 'War & Peace',
    question: 'Why does the in-game CZ list show different factions than the app?',
    answer: (
      <>
        <p>
          In a system with multiple simultaneous wars (especially high-population systems), the app
          can tell you "Faction X is in some war here" but Spansh / EDSM don't expose the exact faction
          pairing. ED's in-game Conflict Zone list shows "[Faction A] vs [Faction B]" per CZ &mdash; pick
          the CZ where your aligned faction is one of the two combatants.
        </p>
        <p className="mt-2">
          The Scout report's "Conflict pairs" section uses a heuristic: if exactly 2 factions share a
          state, they're paired. With 3+ same-state factions, it lists them all and warns to verify
          in-game.
        </p>
      </>
    ),
  },

  // --- In-Game Overlay ---
  {
    category: 'In-Game Overlay',
    question: 'What do I need for the in-game overlay to work?',
    answer: (
      <>
        <p>The overlay requires three things:</p>
        <ol className="list-decimal ml-5 mt-2 space-y-1">
          <li>
            <strong>EDMC (Elite Dangerous Market Connector)</strong> must be
            running. Running it as administrator seems to improve reliability.
          </li>
          <li>
            <strong>EDMCModernOverlay plugin</strong> must be installed and
            enabled in EDMC. Install it from:{' '}
            <a
              href="https://github.com/KaivnD/EDMCModernOverlay"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline"
            >
              github.com/KaivnD/EDMCModernOverlay
            </a>
          </li>
          <li>
            The &quot;Enable overlay notifications&quot; checkbox must be
            checked on the Settings page of this app.
          </li>
        </ol>
        <p className="mt-2">
          The app connects to EDMCModernOverlay&rsquo;s legacy TCP server on
          port 5010. You&rsquo;ll see{' '}
          <code>[Overlay] Connected to EDMCModernOverlay</code> in the app&rsquo;s
          server window when the connection is established.
        </p>
      </>
    ),
  },
  {
    category: 'In-Game Overlay',
    question: 'The overlay is connected but I don\'t see anything in-game',
    answer: (
      <>
        <p>
          <strong>Display mode matters.</strong> EDMCModernOverlay works most
          reliably in <strong>Borderless Windowed</strong> or{' '}
          <strong>Windowed</strong> mode. Fullscreen (exclusive) mode does not
          always work &mdash; the overlay window may not render on top of the
          game.
        </p>
        <p className="mt-2">
          If you switched from Fullscreen to Borderless, you may need to restart
          both Elite Dangerous and EDMC for the overlay to initialize correctly.
        </p>
        <p className="mt-2">
          Also check the EDMCModernOverlay settings in EDMC &mdash; the overlay
          window dimensions need to be large enough for your monitor resolution.
          On high-resolution or ultrawide displays, the default overlay window
          may be too small, causing text to render outside the visible area.
        </p>
      </>
    ),
  },
  {
    category: 'In-Game Overlay',
    question: 'What triggers overlay messages?',
    answer: (
      <>
        <p>
          Overlay messages are triggered by specific journal events detected by
          the live watcher. You must have an <strong>active hauling session</strong>{' '}
          for market-related messages to appear. Current triggers:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-2">
          <li>
            <strong>FSD Jump into a system</strong> &mdash; Shows the scouting
            score if the system has been scored. If the system has stations with
            market data relevant to your active project, shows which commodities
            you still need to buy. Also flags missing gallery images in
            colonized systems.
          </li>
          <li>
            <strong>Docked at your Fleet Carrier</strong> &mdash; Shows what to
            load from the carrier for your active project (quantities matched to
            remaining needs).
          </li>
          <li>
            <strong>Docked at a station</strong> &mdash; Shows which commodities
            available at this station you still need to buy. Only commodities
            where &quot;need to buy&quot; is greater than zero are shown (already
            subtracts what&rsquo;s on your FC and in your ship hold).
          </li>
          <li>
            <strong>Body scan (in unscored systems)</strong> &mdash; Highlights
            noteworthy bodies: ringed landables, oxygen atmospheres, nitrogen
            atmospheres.
          </li>
          <li>
            <strong>FSS All Bodies Found</strong> &mdash; Triggers automatic
            system scoring via Spansh data.
          </li>
        </ul>
        <p className="mt-2 text-muted-foreground text-xs">
          Overlay messages appear for ~10 seconds. The &quot;need to buy&quot;
          calculation is: required &minus; provided &minus; myFcStock &minus; shipStock.
          Only your FC cargo counts, not squadron carriers.
        </p>
      </>
    ),
  },
  {
    category: 'In-Game Overlay',
    question: 'Do I need an active hauling session for overlay messages?',
    answer: (
      <>
        <p>
          <strong>Not for all messages.</strong> Overlay messages fall into two categories:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-2">
          <li>
            <strong>Always active</strong> (no session needed):
            <ul className="list-disc ml-5 mt-1 space-y-0.5 text-muted-foreground">
              <li>System scouting scores on FSD jump</li>
              <li>Body scan highlights (ringed landables, oxygen/nitrogen atmospheres)</li>
              <li>First footfall notifications for unvisited landable bodies</li>
              <li>FSS All Bodies Found scoring</li>
              <li>Missing gallery image reminders</li>
              <li>Colony welcome messages</li>
            </ul>
          </li>
          <li>
            <strong>Requires active session</strong>:
            <ul className="list-disc ml-5 mt-1 space-y-0.5 text-muted-foreground">
              <li>&ldquo;Buy here&rdquo; commodity suggestions when docking at stations</li>
              <li>FC load list when docking at your Fleet Carrier</li>
              <li>&ldquo;Need:&rdquo; commodity list when jumping into a system with known markets</li>
              <li>Project progress updates on contributions</li>
            </ul>
          </li>
        </ul>
        <p className="mt-2 text-muted-foreground text-xs">
          Start a hauling session from the Dashboard by selecting a project and clicking
          &ldquo;Start Session&rdquo;. The session tracks your contributions and enables
          the market-related overlay messages.
        </p>
      </>
    ),
  },
  {
    category: 'In-Game Overlay',
    question: 'Can I trigger overlay messages on demand from in-game chat?',
    answer: (
      <>
        <p>
          Yes! Type commands in any in-game chat channel (local, system, etc.)
          using the <code>!colony</code> prefix. The app detects SendText journal
          events and responds with overlay messages.
        </p>
        <p className="mt-2 font-medium">Available commands:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li>
            <code>!colony needs</code> &mdash; Shows your active project&rsquo;s
            progress and top commodities you still need to buy (subtracts FC and
            ship cargo).
          </li>
          <li>
            <code>!colony haul</code> &mdash; Shows project needs summary plus
            what to load from your Fleet Carrier. Same as docking at your FC.
          </li>
          <li>
            <code>!colony score</code> &mdash; Shows the scouting score for the
            system you&rsquo;re currently in.
          </li>
          <li>
            <code>!colony status</code> &mdash; Shows overall project status
            and active session info.
          </li>
          <li>
            <code>!colony help</code> &mdash; Shows a quick reminder of
            available commands in the overlay.
          </li>
        </ul>
        <p className="mt-2 text-muted-foreground text-xs">
          Commands are case-insensitive. You must have the journal watcher
          running (live connection to your journal folder). Other players
          cannot see the overlay &mdash; only you.
        </p>
      </>
    ),
  },

  // --- Journal Watcher ---
  {
    category: 'Journal Watcher',
    question: 'How quickly does the app detect in-game events?',
    answer: (
      <>
        <p>
          The live journal watcher polls the active journal file every{' '}
          <strong>2 seconds</strong>. When new data is detected, there is an
          additional <strong>500ms debounce</strong> to batch rapid event bursts
          (Elite Dangerous often writes several events at once, e.g. Docked +
          Music + LoadGame).
        </p>
        <p className="mt-2">
          In practice, expect overlay messages to appear <strong>2&ndash;3
          seconds</strong> after the in-game event.
        </p>
        <p className="mt-2">
          <strong>Companion files</strong> are polled independently every{' '}
          <strong>5 seconds</strong>, regardless of journal activity:
        </p>
        <ul className="list-disc ml-5 mt-1 space-y-1">
          <li>
            <strong>Cargo.json</strong> &mdash; Updated by the game when your
            ship cargo changes (buying, selling, transferring, collecting). Keeps
            the ship cargo display and overlay calculations current automatically.
          </li>
          <li>
            <strong>Market.json</strong> &mdash; Updated by the game when you
            open the commodities market screen at a station. Captures a market
            snapshot so the station appears as an acquisition source and the
            overlay can show &quot;Buy here&quot; on future visits.
          </li>
        </ul>
      </>
    ),
  },
  {
    category: 'Journal Watcher',
    question: 'The watcher seems to miss events or watch the wrong file',
    answer: (
      <>
        <p>
          The watcher selects the most recently modified journal file as the
          &quot;active&quot; file. If the wrong file is selected, try:
        </p>
        <ol className="list-decimal ml-5 mt-2 space-y-1">
          <li>
            Make sure Elite Dangerous is running and has written at least one
            event (e.g. enter the galaxy map briefly).
          </li>
          <li>
            Re-sync from the Dashboard &mdash; this re-initializes the watcher
            and picks up the correct file.
          </li>
        </ol>
        <p className="mt-2">
          The watcher starts reading from the <strong>end</strong> of the active
          file after sync, so only new events are processed. Events that
          happened before the sync are captured during the initial sync itself.
        </p>
      </>
    ),
  },

  // --- Projects & Data ---
  {
    category: 'Projects & Data',
    question: 'How is "need to buy" calculated?',
    answer: (
      <>
        <p>For each commodity in a colonization project:</p>
        <pre className="mt-2 bg-muted rounded p-3 text-xs overflow-x-auto">
          remaining = requiredQuantity - providedQuantity{'\n'}
          needToBuy = max(0, remaining - myFcStock - shipStock)
        </pre>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li>
            <strong>requiredQuantity</strong> &mdash; total tons needed by the
            construction site (from ColonisationConstructionDepot journal event).
          </li>
          <li>
            <strong>providedQuantity</strong> &mdash; tons already delivered
            (from ColonisationContribution events).
          </li>
          <li>
            <strong>myFcStock</strong> &mdash; tons of this commodity currently
            on your Fleet Carrier (from Market.json when docked at your FC, or
            estimated from CargoTransfer events).
          </li>
          <li>
            <strong>shipStock</strong> &mdash; tons currently in your ship hold
            (from Cargo.json).
          </li>
        </ul>
        <p className="mt-2 text-muted-foreground text-xs">
          Squadron carrier cargo is tracked separately and does not reduce your
          &quot;need to buy&quot; figure.
        </p>
      </>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'A commodity my build needs sits under "Other" on the project page. Why?',
    answer: (
      <>
        <p>
          The project page lists every commodity the construction depot asks for. The app keeps its
          own list of colonisation commodities to group them into Heavy, Medium and Light; a
          commodity that is not on that list yet is shown in an <strong>Other</strong> group after
          Light. Nothing else is different about it: its tonnage counts, it is matched against the
          hold and the carrier, and the project page, the Sources page and Buy Here find it in your
          market reads.
        </p>
        <p className="mt-2">
          Before 1.64.1 such a line was not drawn at all. A Large Tourism Settlement asks for seven
          goods no other building had asked for (Animal Meat, Beer, Coffee, Fish, Liquor, Tea,
          Wine), and the page showed 14 of its 21 lines. Those seven are on the list now, in Medium.
        </p>
      </>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'Why do station types sometimes reset after syncing?',
    answer: (
      <p>
        Station types (e.g. &quot;Agricultural Settlement: Large&quot;) are read
        from journal events. If you manually set a station type in the UI but a
        later journal sync processes an older event with a different type, it may
        overwrite your manual selection. The app preserves manual overrides when
        the journal event uses a generic type like &quot;Settle&quot;, but more
        specific journal types take precedence. If this happens repeatedly, try
        setting the type after the final sync.
      </p>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'How do I find stations matching a specific economy?',
    answer: (
      <>
        <p>
          On the <strong>Sources</strong> page, the <em>Browse Market Data</em> section has an
          <strong> Economy</strong> filter row (chips below the search box). Select one or more
          economies (Industrial, High Tech, Refinery, etc.) to keep only stations with that economy
          in their mix. Cross-references your <code>knownStations</code> dossier so it includes any
          station you&rsquo;ve docked at, not just those with live market data.
        </p>
        <p className="mt-2">
          Each result row shows the top 1&ndash;2 economy names as small badges so you can see why
          it matched. Empty filter = all economies match.
        </p>
      </>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'Where do travel times in Sources come from?',
    answer: (
      <>
        <p>
          Travel times are extracted from your <code>SupercruiseExit</code> &rarr; <code>Docked</code>
          journal events (or supercruise drop &rarr; dock for surface stations). The app builds a
          per-ship matrix keyed by <code>fromMarketId:toMarketId:shipId</code>.
        </p>
        <p className="mt-2">
          The displayed value is the <strong>average of your last 10 trips</strong> with outliers
          (&gt;2&times; median) trimmed &mdash; kills the "I went AFK on the way" data points. The
          fallback chain is: from your current dock first, then from your fleet carrier, then from
          your most-recent dock; the badge tells you which one (<em>via FC</em> / <em>via last</em>).
          Hover for trip count.
        </p>
      </>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'Can I assign bodies to stations/installations?',
    answer: (
      <p>
        Body assignment requires the system&rsquo;s body data to be available.
        If the body picker is empty or disabled, the system hasn&rsquo;t been
        scanned or scored yet. Visit the system page and either perform an FSS
        scan in-game (the app picks up Scan events), or click &quot;Fetch from
        Spansh&quot; to pull body data from the online database. Once bodies are
        loaded, the assignment dropdown will populate.
      </p>
    ),
  },

  // --- Commodity Production ---
  {
    category: 'Commodity Production',
    question: 'How do I find what to build to produce a commodity?',
    answer: (
      <>
        <p>
          Open the <strong>commodity build-recommender</strong> from a system page
          and pick a commodity. The app maps it to the economy that produces it
          (e.g. <strong>Medical Diagnostic Equipment &rarr; High&nbsp;Tech</strong>)
          and shows, for that system, four routes to producing it:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Existing producers</strong> &mdash; stations you already have whose economy makes it.</li>
          <li><strong>Expansion targets</strong> &mdash; build on the <em>same body</em> as an existing producer to reinforce that economy.</li>
          <li><strong>Colony-port paths</strong> &mdash; bodies whose base inheritable economy matches; a colony-type port built there inherits it.</li>
          <li><strong>Supporting hubs</strong> &mdash; a specialized installation (e.g. a Scientific Outpost / High&nbsp;Tech Hub) that supplies the economy directly, for when no body carries the base economy.</li>
        </ul>
        <p className="mt-2">
          <strong>Every commodity is covered</strong> &mdash; including the
          colonization construction goods (Steel, CMM Composite, Building
          Fabricators, Structural Regulators&hellip;) and medicines/tech goods that
          were previously missing from the table.
        </p>
      </>
    ),
  },
  {
    category: 'Commodity Production',
    question: 'How does it know which body to build on?',
    answer: (
      <>
        <p>
          Each candidate body is scored for the <strong>production buff</strong> it
          gives the target economy, using Raven Colonial&rsquo;s economy model.
          Every qualifying condition is worth <strong>&plusmn;0.4</strong>, buffed
          bodies are ranked first, and a{' '}
          <span className="text-purple-300">✨ +0.4 buff</span> badge explains why.
        </p>
        <p className="mt-2">Body-derived buffs currently applied:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>High&nbsp;Tech / Tourism</strong> &mdash; +0.4 on Earth-like / Water / Ammonia worlds, +0.4 per bio signal, +0.4 per geo signal.</li>
          <li><strong>Agriculture</strong> &mdash; +0.4 on Earth-like / Water worlds or bodies with bio signals; &minus;0.4 on icy bodies.</li>
        </ul>
        <p className="mt-2">
          <strong>Worked example:</strong> ask for Medical Diagnostic Equipment and
          the app points at the best High-Tech host in your system &mdash; e.g.
          &ldquo;✨ +0.8 on [body] &mdash; bio signals, geo signals&rdquo; &mdash;
          not just the build type.
        </p>
        <p className="mt-2 text-muted-foreground text-xs">
          Extraction / Refinery / Industrial buffs key off the body&rsquo;s reserve
          level and volcanism, which aren&rsquo;t in the recommender&rsquo;s body
          context yet, so those show neutral (not wrong) for now.
        </p>
      </>
    ),
  },
  {
    category: 'Commodity Production',
    question: 'Where does the commodity and build-tonnage data come from?',
    answer: (
      <>
        <p>
          Three data sets, all bundled with the app &mdash; no live API calls at
          runtime:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-2">
          <li>
            <strong>Commodity &rarr; economy table</strong> &mdash; which economy
            produces each commodity (from the ED wiki). Bulk colonization materials
            (Steel, CMM Composite, Water&hellip;) follow the wiki&rsquo;s
            category pattern and list both plausible producers; if one ever points
            at the wrong economy it&rsquo;s a one-line data fix.
          </li>
          <li>
            <strong>Raven Colonial build data</strong>{' '}
            (<code>ravenBuildTypes.json</code>, 60 installations) &mdash;
            authoritative total haul tonnage per installation, shown when an
            installation&rsquo;s itemized requirement list isn&rsquo;t mapped
            instead of a vague tier-typical range.
          </li>
          <li>
            <strong>Raven Colonial body buffs</strong>{' '}
            (<code>ravenBodyBuffs.json</code>) &mdash; the &plusmn;0.4 economy
            rules used for the body scoring above. See{' '}
            <em>Wiki &rarr; &ldquo;Colony economy production buffs&rdquo;</em> for
            the full table.
          </li>
        </ul>
      </>
    ),
  },

  // --- Fleet Carrier ---
  {
    category: 'Fleet Carrier',
    question: 'How does the app track my Fleet Carrier cargo?',
    answer: (
      <>
        <p>Two methods, in order of accuracy:</p>
        <ol className="list-decimal ml-5 mt-2 space-y-1">
          <li>
            <strong>Market.json snapshot</strong> (most accurate) &mdash; When
            you dock at your Fleet Carrier, Elite writes a Market.json file. The
            app reads this to get exact cargo counts. This is marked as
            &quot;exact&quot; in the UI.
          </li>
          <li>
            <strong>CargoTransfer estimation</strong> (fallback) &mdash; The app
            tracks CargoTransfer journal events (loading/unloading at a carrier)
            and accumulates them to estimate what&rsquo;s on board. This is
            marked as &quot;estimate&quot; and may drift over time.
          </li>
        </ol>
        <p className="mt-2">
          For the most accurate readings, dock at your FC periodically during
          hauling sessions. The Market.json snapshot resets the estimate.
        </p>
      </>
    ),
  },
  {
    category: 'Fleet Carrier',
    question: 'My commodity is on my FC but the project tracker says I need to buy more — why?',
    answer: (
      <>
        <p>
          The app only tracks <strong>commodities you have set to sell</strong> in your FC&rsquo;s
          in-game Commodities Market. Items physically on the carrier without a sell order do not
          appear in <code>Market.json</code> &mdash; the app has no way to see them.
        </p>
        <p className="mt-2">
          To make a commodity visible to the project tracker:
        </p>
        <ol className="list-decimal ml-5 mt-1 space-y-1">
          <li>Dock at your FC</li>
          <li>Open the Commodities Market</li>
          <li>Set a sell order for the commodity</li>
          <li>Open the market again so Elite writes the updated <code>Market.json</code></li>
        </ol>
      </>
    ),
  },
  {
    category: 'Fleet Carrier',
    question: 'I set the sell order but I don\'t want other commanders buying my hauled cargo. What do I do?',
    answer: (
      <>
        <p>
          <strong>Set the sell price absurdly high</strong> &mdash; e.g. 999,999,999 credits per ton.
          This still creates a real sell order (so <code>Market.json</code> lists it and the app
          tracks it), but no commander will buy at that price.
        </p>
        <p className="mt-2">
          If your FC docking access is set to <em>All</em> or <em>Squadron + Friends</em>, this is
          the safe way to make your stockpile visible to the app without risking it being bought out
          by passing players. You only need a sell order to <em>exist</em> &mdash; the price doesn&rsquo;t
          have to be sane.
        </p>
        <p className="mt-2 text-muted-foreground text-sm">
          Setting docking access to <em>Owner only</em> also works, but isolates you from squadron
          help.
        </p>
      </>
    ),
  },

  {
    category: 'Fleet Carrier',
    question: 'How is "Free Cargo" on the Companion page calculated?',
    answer: (
      <>
        <p>
          The Companion page shows live free space on your Fleet Carrier as:
        </p>
        <p className="mt-2 font-mono text-sm bg-muted/50 px-3 py-2 rounded">
          Free = 25,000 &minus; Modules &minus; Current Cargo
        </p>
        <ul className="list-disc ml-5 mt-3 space-y-1">
          <li>
            <strong>25,000t</strong> &mdash; the fixed Frontier max for Fleet
            Carriers. Hardcoded. (Squadron carriers have a different cap and
            aren&rsquo;t supported here yet.)
          </li>
          <li>
            <strong>Modules</strong> &mdash; tons consumed by installed services
            (refinery, shipyard, etc.). Set this once in{' '}
            <strong>Settings &rarr; Fleet Carrier &rarr; FC Capacity</strong>.
            You can read the value off Carrier Management &rarr; Cargo tab in
            game.
          </li>
          <li>
            <strong>Current Cargo</strong> &mdash; the sum of everything in your
            FC market, tracked from Market.json reads when you dock. The
            timestamp under the number tells you how fresh that snapshot is.
          </li>
        </ul>
        <p className="mt-2">
          The number turns yellow under 5,000t and red under 1,000t. If you
          haven&rsquo;t set Modules yet you&rsquo;ll see a warning &mdash; until
          then the math assumes 0t of services.
        </p>
      </>
    ),
  },

  // --- On Foot ---
  {
    category: 'On Foot',
    question: 'What does the On Foot page do, and how does the pickup list know what I need?',
    answer: (
      <>
        <p>
          It keeps two things for on-foot work. The <strong>pickup list</strong> is what the upgrade you are working
          toward still needs. The <strong>log</strong> is every time on the ground, from leaving the ship to boarding
          it again.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>The target</strong> &mdash; pick it on the page or on the 2nd Screen card: a suit or weapon grade, a suit or weapon modification, or an Odyssey engineer step. On the page it is an open chooser with five tabs (1.89.0). <em>Suits</em> and <em>Weapons</em> are a grid: a row for each suit or weapon maker, a column for each grade step, each square saying &ldquo;ready&rdquo; or how many kinds are still to find; the step you are on, from your last loadout, is outlined, and a maker&rsquo;s row names your own weapons of that make. <em>Suit mods</em>, <em>Weapon mods</em> and <em>Engineers</em> are buttons, the ready ones first, then the fewest still to find, with a box to type part of a name or of an engineer&rsquo;s. What you picked shows above it with a Clear button. The 2nd Screen card keeps a drop-down, sorted the same way.</li>
          <li><strong>What you hold</strong> &mdash; read from the game&rsquo;s own ship locker and backpack files, so it is as current as the game. Items that belong to a mission are not counted.</li>
          <li><strong>Where to look</strong> &mdash; each item lists where it turns up by the codes on a settlement&rsquo;s buildings (CMD, HAB, IND, LAB, MED and so on): lockers for goods and components, data ports for data. It also lists the places your own journals show you picked it up before.</li>
          <li><strong>On the overlay</strong> &mdash; step out after a landing and the missing items show in game with where to look. Each one that goes into the backpack ticks its line down, and a last line says when everything is in hand. When an on-foot mission&rsquo;s target is met, a line names the station to return to.</li>
          <li><strong>The log</strong> &mdash; the settlement and who holds it, the mission, kills that paid a bounty by enemy type, what was picked up, downloaded, used and thrown. Getting into the SRV and back out is the same outing. A walk around a port where nothing was taken or shot at is left out.</li>
          <li><strong>The walk</strong> &mdash; a landing can show the track you walked, north up, with a mark for each bounty kill and each download. The track comes from the surface tracker, which adds a point about every 15 m. Pickups are listed, not marked (1.94.0).</li>
        </ul>
        <p className="mt-2">
          <strong>Why kills say &ldquo;at least&rdquo;:</strong> a kill that pays no bounty leaves nothing in the
          journal. Two figures are exact: kills with a bounty, and a massacre mission&rsquo;s own count when the game
          reports its target met. Together they give a floor, never a total.
        </p>
        <p className="mt-2">
          Recipes and where things turn up are from the Elite Dangerous Odyssey Materials Helper by Jixxed; item
          names are from EDCD/FDevIDs. The figures are Frontier&rsquo;s.
        </p>
      </>
    ),
  },
  {
    category: 'On Foot',
    question: 'How does the on-foot health warning work?',
    answer: (
      <>
        <p>
          While you are on foot outside the social areas, the app reads the game&rsquo;s status file four times a
          second and puts a warning in the in-game overlay, large and mid-screen, before your health is critical
          (1.86.0). It needs EDMCModernOverlay, like every other overlay line.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>First loss of health</strong> &mdash; amber, <em>TAKING DAMAGE 90%</em>, for four seconds, and again at each further loss. It is the earliest sign the status file gives: the file has no figure for the suit&rsquo;s shield.</li>
          <li><strong>60% or less</strong> &mdash; red, <em>HEALTH 55%: HIT H</em>, for six seconds at each loss.</li>
          <li><strong>35% or less, or the game&rsquo;s own low-health flag</strong> &mdash; a red block with <em>CRITICAL: HIT H NOW</em>. It stays up until you heal.</li>
          <li><strong>Medkits</strong> &mdash; each warning says how many you hold, from the same backpack count the pickup list uses, or <em>NO MEDKITS</em> when you hold none.</li>
          <li><strong>The key</strong> &mdash; H unless you type another in Settings, under In-Game Overlay. It is only ever what you type: the game&rsquo;s bindings are not read.</li>
          <li><strong>Where it is silent</strong> &mdash; in a concourse, in a hangar and in the ship. An on/off switch is in Settings beside the key.</li>
          <li><strong>The test button</strong> &mdash; <em>Test health warnings</em> in Settings shows the three, four seconds each, wherever you are, so you can judge their size and place while standing safe.</li>
          <li><strong>The fight log</strong> &mdash; during a fight, every change of health and of the game&rsquo;s status flags is printed to the exe&rsquo;s window with its time, starting with the half minute before the first hit. It ends once health has not changed for half a minute.</li>
        </ul>
        <p className="mt-2">
          The three levels are first settings, to be tuned from a logged fight. The status file gives a health figure
          and no figure or flag for the suit&rsquo;s shield, as the journal manual documents it: the fight log is
          there to show whether any flag follows the shield. From the status file the app takes its time, health,
          oxygen and the two flag fields, and nothing else.
        </p>
      </>
    ),
  },
  {
    category: 'On Foot',
    question: 'Is there a map while I am walking around a settlement?',
    answer: (
      <>
        <p>
          Yes (1.90.0). While you are on the ground after a landing, the 2nd Screen&rsquo;s On Foot card and the
          &ldquo;On foot now&rdquo; card on the On Foot page draw the walk as it happens, north up.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>The green dot</strong> &mdash; where you stand, with a pointer the way you face. It is your position as the game&rsquo;s status file gives it, asked for again every three seconds.</li>
          <li><strong>The blue line</strong> &mdash; your track on this visit. The tracker keeps a point about every 15 m walked, so a dashed line joins the last kept point to the dot.</li>
          <li><strong>The marks</strong> &mdash; a triangle where the ship landed, a dashed ring at the settlement&rsquo;s centre, a blue diamond for each download, a red cross for each bounty kill. Pickups are not marked (1.94.0): each dot sat on the nearest kept point of the track, up to four minutes from where the thing was taken, so 68 of them on one walk showed nothing and hid the rest.</li>
          <li><strong>The fainter grey lines</strong> &mdash; your tracks from the latest six earlier visits to the same settlement, with their downloads: where the ground has been walked before.</li>
          <li><strong>How much it shows</strong> (1.94.0) &mdash; a window 100 m across that follows you. The minus and plus buttons step it through 50, 100 and 200 m, <em>Whole walk</em> shows all of this visit, and the choice is kept on that device. Earlier visits no longer widen the picture.</li>
          <li><strong>Pins</strong> (1.94.0) &mdash; a purple square where you took a shot of a terminal, and an amber dot with its name and key code for each locker you ticked off while on foot there (see the key codes answer). They are kept for the settlement and drawn again on later visits. A ticked locker is grey with a check. Names and key codes are written where the map is close enough to tell pins apart (two pixels to the metre or more); further out the pins are drawn bare, so press plus. A pin goes by its short name (&ldquo;Locker 3&rdquo;) unless another of that name is pinned within 25 m, when both keep their full names.</li>
          <li><strong>The line under the map</strong> &mdash; which way you face, and how far the ship is and in which direction.</li>
        </ul>
        <p className="mt-2">
          It draws where you have been, not the buildings: the game gives no plan of a settlement, and the journal
          names neither the room you are in nor the container you take a thing from. So the map learns a terminal
          from your shot of it and a locker from your tick, and cannot place either by itself. A walk around a port
          has no map, because the game gives no position inside a station.
        </p>
        <p className="mt-2">
          While you are on foot the card reads top to bottom as it is used (1.94.0): the mission, the map, the key
          codes. What you picked up, downloaded and used is one line of counts; tap it for the lists.
        </p>
      </>
    ),
  },
  {
    category: 'On Foot',
    question: 'Can the app keep the key codes from a settlement terminal?',
    answer: (
      <>
        <p>
          Yes (1.91.0), from a screenshot. The game writes nothing about a terminal to its journal, so the codes
          exist only on the screen. Open the terminal&rsquo;s <em>Facilities</em> screen, select a room and press F10.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>What is read</strong> &mdash; the lockers of the room that is selected and the key code printed under each, exactly as printed. A locker with no code printed is kept as having none. One shot reads one room.</li>
          <li><strong>Where it shows</strong> &mdash; on the in-game overlay for about 20 seconds, down the left; on the 2nd Screen&rsquo;s On Foot card; and on the &ldquo;On foot now&rdquo; card, each room with when it was read.</li>
          <li><strong>Where it is kept</strong> &mdash; per settlement, in <code>settlement-terminals.json</code> beside the app, and shown again the next time you are on foot there.</li>
          <li><strong>What it needs</strong> &mdash; the Anthropic API picked in Settings, with a key file beside the app, and &ldquo;Read settlement terminals from F10 shots&rdquo; switched on (it is on unless you switch it off). It costs one read per shot, inside the monthly spend cap.</li>
          <li><strong>With the co-pilot off</strong> (1.92.0) &mdash; it still works. An F10 taken while you are on foot at a settlement is read for a terminal only: nothing is described, kept on the photo or said. Every such shot costs a read, whether or not it shows a terminal, and the tally in Settings counts them as &ldquo;Terminal reads&rdquo;. A shot taken anywhere else is not read.</li>
          <li><strong>With the co-pilot reading your screenshots</strong> &mdash; that one read takes the terminal in too; there is no second read. For a terminal it says one short line confirming the room and how many key codes it read, or nothing (1.93.1); it is told what the shot is for and never to remark on you stopping to take it.</li>
          <li><strong>A row cut off by the scrolling list</strong> (1.93.1) &mdash; left out, not guessed at. Scroll and take another shot to add it.</li>
          <li><strong>Ticking a locker off</strong> (1.94.0) &mdash; on the On Foot page and the 2nd Screen card each locker, case or container is a large row: tap it when it is done and it is struck through with the time; tap again to untick. <em>Clear marks</em> unticks the whole settlement. A tick stays until you do one or the other: the app does not know when the game refills a locker.</li>
          <li><strong>Where a locker is</strong> (1.94.0) &mdash; a tick made while you are on foot at that settlement pins the locker on the map where you stand, with its key code, for this visit and later ones. The latest such tick moves the pin, so tick at the locker. A tick made from the SRV pins nothing. Clearing the marks leaves the pins.</li>
          <li><strong>Where a terminal is</strong> (1.94.0) &mdash; where you stood when you took the shot. One terminal lists every room of the settlement, so a shot places the terminal, not the room it shows. Shots taken within 10 m of each other count as one terminal.</li>
        </ul>
        <p className="mt-2">
          Not known: whether a code is the same on a later visit, which is why every room shows its date.
        </p>
      </>
    ),
  },

  // --- Dark Lepus (the add-on game) ---
  {
    category: 'Dark Lepus',
    question: 'What is Dark Lepus, and what is the simulation?',
    answer: (
      <>
        <p>
          Dark Lepus is a game on top of the game. You run a shadow network of that name from Bay 42a, an off-the-books
          bay at a port or outpost your aligned faction controls. The page shows one of two runs, picked with the switch under its
          title. <strong>Your run</strong> is played from your own game: the game&rsquo;s journal moves it (the next entry).
          The <strong>Simulation</strong> is played from its own strip of controls above the tabs, with a button for each
          thing the journal would report, on a save of its own (<code>dark-lepus-sim.json</code>): it is there so the rules and the numbers
          can be tried and tuned without flying, and nothing done in it touches your run. Everything below is the same in
          both. The page has six tabs: Board, Agents, Hangar, Bay 42a, Ledger and Journal; a count beside a tab&rsquo;s
          name means something there is waiting for you.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Void coins and salvage</strong> &mdash; two currencies, neither to do with your credits. Coins are the rare one: an on-foot mission you complete yourself for the aligned faction mints 5. Salvage is the everyday one: every mission your agents win brings some. The next entry says what each buys.</li>
          <li><strong>The bay</strong> &mdash; costs 9 coins, bought while docked at a port or outpost the aligned faction controls, with Allied standing: somewhere with a concourse, where on-foot mission givers stand, never a settlement, a fleet carrier or a megaship (1.80.0). Everything below happens only while you are docked at it.</li>
          <li><strong>Recruits</strong> &mdash; once you have the bay, a candidate may approach on every other dock at a station with a faction (a 1 in 3 chance, never at a carrier). You see their specialization and five skills, each ranked on one of the game&rsquo;s own ladders, and what whoever reads for the bay makes of them, in a few words (1.83.0): with the keeper reading, his face says it, and hovering over it or tapping it gives his words. The agent&rsquo;s card keeps that read. How far to trust it is yours to learn. Taking one on costs 1 coin (2 for an experienced one, 3 for a senior), passing is free, and the offer is gone at your next dock. A recruit reports 10 minutes of play time later with the entry hull that fits their work, if the hangar has a berth. The roster starts at 3.</li>
          <li><strong>Names</strong> &mdash; a candidate&rsquo;s first name and surname are each drawn from a hundred (1.84.0; there were 28). Neither is given twice in a run until all hundred have been used, and a candidate never shares a first name or a surname with anyone on your books.</li>
          <li><strong>The gate</strong> &mdash; one action per dock at the bay, and only for a dock made 5 minutes of play time or more after the last action. Launching and coming straight back opens nothing, and does not count as another dock for recruiting either. Sending teams, passing on the board, and a training session taken as the action each use it. Buying, repairing and collecting debriefs do not. Sending is one action however many teams go (1.83.0): once a team has gone, more can go on the rest of the board while you are still docked, and whatever is not taken goes when you leave. Anyone left at the bay feels it then, once.</li>
          <li><strong>Mission opportunities</strong> &mdash; they come and go (1.74.0). New ones come up at every dock at the bay that counts (1.97.2; before, they came up by chance, more often as the Intel and roster track went up). What nobody took up lapses when the day turns. A breakout for someone held, or a cover-up the bay has cause for, is offered whenever there is cause. On the Board they are folded to one line (how many, which, and whether anyone is ready to go) until you open them.</li>
          <li><strong>The board</strong> &mdash; three missions to choose between, each with its own risk and level, and one of them always work a ready agent specializes in. Each card says what a win brings in salvage, the chance of a coin, and whether the work is high profile. Pick a mission, then up to three ready agents, give each a seat in a ready ship, and say who takes the riskiest job. Before you send anyone you are shown the master&rsquo;s read of the team&rsquo;s chances, with what is for the team and what is against it, and the same team can be tried against each mission. What is up stays until you send a team, pass, or the day turns: docking again does not redraw it. A young organization is offered nothing at high risk (1.96.0): until five teams have been sent, every mission the board draws is low or medium risk, in the proportion the two always had. A score to settle is high risk whenever it is offered. Five is a starting figure.</li>
          <li><strong>Levels and skill fit</strong> &mdash; every mission has a level: a rank on the same ladder as the skills, drawn within three ranks of the best rank a ready agent holds in the job&rsquo;s own main skill (1.83.0; it was the best rank in any skill, which put most work beyond the roster in its weaker trades). So now and then a job is well beneath the team, and now and then well beyond it. The riskiest job is the job&rsquo;s main work, so whoever takes it is the one measured against that level in the main skill, at 4 points a rank; the second skill goes by the team&rsquo;s best, at 2. Both are added above the job and taken off below it. Someone more than two ranks below the job in every skill it names, and in Piloting, adds nothing to the odds and is likelier to be hurt, but still learns from going. No team gets more than 90%, except where a ship lifts that ceiling (the ships entry).</li>
          <li><strong>The riskiest job</strong> &mdash; one agent takes it, and it is the main work of the mission: the Stealth work on a heist, the lead ship on a ship massacre. Your best in that skill gives the team its best chance. Anyone weaker costs it 4 points for each rank they are below your best, and learns the most: 50% more than the others. Whoever takes it is also 50% more likely to be hurt if the way out goes wrong, takes a degree more heat on high-profile work, and is the likeliest to be the one who does not come back when someone does not. On on-foot work theirs is the weapon that counts.</li>
          <li><strong>The master&rsquo;s read</strong> &mdash; you are never shown a team&rsquo;s chances as a figure. The bay&rsquo;s master gives a word on the job: NO WAY, Could get lucky I suppose, Yeah maybe, Probably, or Might be too easy for that crew; and a word on the way out: rough, could go either way, or clean. The word can be wrong. Each mission on the board carries its own error, set when it goes up and kept while it is there, so asking again changes nothing. With the keeper reading, his face says the word when you pick a team: hover over it or tap it for his words (1.83.0). The keeper&rsquo;s read is rough; a veteran made master reads better, and each level of the Intel and roster track sharpens it, through fair and good to sharp. A gamble among a question&rsquo;s choices gets the master&rsquo;s word too. The dice go by the true chances, which show only with &ldquo;show what is hidden&rdquo;.</li>
          <li><strong>Three phases</strong> &mdash; a mission is 10, 20 or 40 minutes of play time for low, medium or high risk: getting in (a quarter of it), the job (half) and getting out (a quarter). Getting in and out is flown: your best pilot against the mission&rsquo;s level, better with the right hull and the right kind of pilot for the approach. On-foot massacres, the two ship missions and breakouts go in loud (a battle hull, a Combat pilot); everything else goes in quiet (a smuggler hull, an Evasion pilot). The right hull for the approach adds 12 points getting in and out, a team in nothing but the opposite kind loses 10, and a general hull is neutral either way (1.79.0: the right hull was 7). A team seen going in finds the job 15 points harder and the way out 10; a failed job makes the way out 10 harder again.</li>
          <li><strong>Who flies</strong> &mdash; every ship sent has a pilot, chosen when the team is seated, or else the best pilot aboard (1.76.0). Getting in and getting out are measured on whoever flies the ship the riskiest job rides in, and an Evasion or Combat pilot&rsquo;s edge counts only when that pilot is the one flying. On work done on foot, whoever takes the riskiest job goes in on foot, so someone else aboard their ship flies it, unless they are alone in it. On ship work (a ship assassination, a ship massacre, smuggling) the riskiest job is flying the lead ship, so whoever takes it flies it. The debrief says who flew them in.</li>
          <li><strong>Questions</strong> &mdash; when a phase goes wrong the team asks what to do and <em>holds</em> until you answer, however long that takes. You can answer from this page anywhere, not only at the bay. Seen going in: press on, change the approach, or pull them out for 3 coins. A job going wrong: cut losses or push through. A way out gone hot: run it, lie low, or buy a way out for 2 coins. About one clean entry in four turns up an opening: stick to the job or go for more (a harder job, twice the salvage, a coin twice as likely).</li>
          <li><strong>The pilot&rsquo;s skill</strong> &mdash; getting in and getting out start at 85%, 75% or 65% by risk. The pilot&rsquo;s Piloting moves that 7 points for each rank over or under the job, and a specialist flying the approach (an Evasion pilot on quiet work, a Combat pilot on loud) adds 15, up to 90%, or the ceiling the ship lifts (1.77.0, 1.78.0). A pilot also counts when the way out does go wrong: a tenth less harm for each rank over the job, a specialist counting one more, and a tenth more for each rank under, from 60% to 150% of it: injuries, ships lost or damaged, and the chance of a death.</li>
          <li><strong>Who a death falls on</strong> &mdash; it can fall on anyone who went, and when a ship is destroyed, on someone aboard it (1.77.0). A ship in poor shape makes a death likelier by as much as it makes losing the ship: 1.2 times worn, 1.6 times damaged, 2.2 times failing. The agent on the riskiest job is three times as likely as each of the others to be the one, but it is never locked on them. Lying low on a hot way out takes the mission&rsquo;s whole play time again and halves the harm, and that includes the chance of a death (1.76.0).</li>
          <li><strong>A death</strong> &mdash; the debrief opens with them (1.76.0): their face, their record, how it happened and who did it, and the last word from whoever worked with them most. o7 folds it down to a line; the wall on the Bay 42a tab keeps the whole of it. The crew behind it get a name.</li>
          <li><strong>Settling the score</strong> &mdash; everyone who worked with the fallen wants that crew, the closest the longest. While anyone does, a &ldquo;Settle the score&rdquo; mission is on the board whatever the dice say, except while a team is out settling it (1.83.0): high risk, loud, Combat first, at the level of the mission they were killed on. It pays nothing. A team with someone who wants them gets an edge on it, as much as a specialist&rsquo;s. Won, the score is settled: the wall says who did it, and everyone who went earns the Settled ribbon. Left alone, it cools after a few daily ticks and is let go, unsettled. A ship that was an agent&rsquo;s own and is destroyed is a score the same way, with its owner the one who wants them (1.77.0); their card says &ldquo;Wants revenge on&rdquo; the crew, and until when.</li>
          <li><strong>Daring</strong> &mdash; some agents are daring, hidden like every trait (1.77.0). After a clean way in with no opening, the boldest on a team may want to push a mission a step riskier: low to medium, or medium to high, never past high. You can let them (the job and the way out get as hard as the riskier work&rsquo;s, and a win pays and teaches as it does) or rein them in (nothing changes, and they do not like it). The most daring sometimes do not ask, and the debrief says so. Pushed to high risk, a mission can kill, as any high-risk work can.</li>
          <li><strong>Hot heads and hardened ones</strong> &mdash; these are professionals: nobody grieves on the clock, and nobody works worse for it. But an agent who has not lost anyone before is not careful while a score is open: a degree of heat on every mission they go on until it is settled or let go. Each loss they live through, and long service, hardens them: they let a score go sooner and stop drawing heat over it. Their card says so.</li>
          <li><strong>Out on a mission</strong> &mdash; on the Agents tab an agent&rsquo;s line says which phase their team is in and the play time to go, that it is holding for your word, or that it is back with the debrief waiting (1.77.0). A click on it opens the Board.</li>
          <li><strong>Dates</strong> &mdash; the page dates a run&rsquo;s days as the game does: the real date, 1,286 years on (1.77.0). A simulation counts from the day it began, your run from when its day last turned. The header shows the run&rsquo;s current date.</li>
          <li><strong>Debriefs</strong> &mdash; collected at the bay, free, and listed in the order the teams came home (1.84.0): those waiting to be collected the first home first, and those you have read the latest home first, whatever order they were sent or collected in. A coin a won mission pays shows in the Journal too, with where it came from (1.79.0). Nobody is hurt, picked up or killed, and no ship is damaged or destroyed, unless the way out went wrong. The debrief brings the salvage and any coin, grows the skills the job used (most for the agent on the riskiest job and for anyone working above their own rank), and lands whatever the mission cost: heat, wear, damage, injuries, an arrest. One death at most, and outside high-risk work nobody dies unless the team was sent with less than a 30% chance.</li>
        </ul>
        <p className="mt-2">
          <strong>Next dock</strong> passes one haul loop of play time and docks you at the bay; the day turns by
          itself every 8 docks. The daily tick heals an injury, cools heat, eases the bay&rsquo;s exposure and cleans a
          ship&rsquo;s title. <strong>Fast-forward</strong> plays many haul loops in one go, in a plain fixed way: it sends its
          best team on whichever mission gives the best chance (it goes by the true chances, not the master&rsquo;s read), passes when that chance is under 50%, gives every
          question the plain answer, bails whoever is held, repairs a ship under half condition and goes dark when the
          bay is critical. It buys no levels, gear or training. <strong>The dice</strong>: tick &ldquo;show what is hidden&rdquo; to
          see every roll, the sealed results, and what each agent hides. The same seed and the same clicks replay the
          same game. The numbers behind all of it are starting guesses, kept in one file,{' '}
          <code>server/lepus/rules.js</code>.
        </p>
        <p className="mt-2">
          A save from an earlier build is carried forward the first time this one opens it, and a copy of the old file
          is kept beside it (<code>dark-lepus-sim.v3-backup.json</code>). Not built yet: the shadow cast and its
          scenes, the legend, the hunt, crew upkeep, and shadowing an agent yourself.
        </p>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: how do I play it from my own game?',
    answer: (
      <>
        <p>
          Pick <strong>Your run</strong> under the page&rsquo;s title, choose your aligned faction and begin. The list is the
          factions the game&rsquo;s journal has shown your standing with, the ones you are Allied with first; nothing is
          typed in. The choice holds for the whole run. It starts at zero: nothing you did before it began counts. From
          then on only the game moves it. There is no panel of buttons, and the dice are never shown.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Docks</strong> &mdash; every dock is read, with the faction that runs the station. A fleet carrier has no faction, so nobody approaches you there. Loading back into the game where you logged out is the same dock, not a new one.</li>
          <li><strong>Leaving</strong> &mdash; the bay&rsquo;s work is done while you are docked at it. Once you undock, sending a team, collecting a debrief, buying and repairing all wait for your next dock there. Answering a team&rsquo;s question and taking on a candidate work from anywhere.</li>
          <li><strong>Play time</strong> &mdash; counted from the journal while a game is loaded. A quiet stretch counts for 2 minutes at most, so time spent parked or away from the keyboard is not play time. A mission&rsquo;s 10, 20 or 40 minutes and the 5-minute gate between bay actions run on it.</li>
          <li><strong>Coins</strong> &mdash; an on-foot mission you complete for your aligned faction mints 5, once for each mission.</li>
          <li><strong>The day</strong> &mdash; turns with the galaxy&rsquo;s daily tick. With no tick seen it turns 24 hours after it last did, and never twice within 12 hours. Time away is not counted against you: a week away is one day turned when you come back, not seven.</li>
          <li><strong>With the app closed</strong> &mdash; what the game wrote meanwhile is read when the app next starts: the docks, the play time and any mission completed all count.</li>
          <li><strong>A candidate</strong> &mdash; approaches at a dock, as in the simulation, and is gone at your next dock. Answer on the Board tab before then.</li>
          <li><strong>Your name, and what it never reads</strong> &mdash; it reads your commander name, to say whose run it is (your call, 1.73.0). It never reads your credit balance. If another commander plays on the same computer, their sessions are read past, their name is never kept, and the Journal tab says your run is waiting.</li>
        </ul>
        <p className="mt-2">
          The Journal tab shows what the journal last said: where it has you, your play time, the last line read, and when
          the day last turned. Your run is kept in <code>dark-lepus.json</code> beside the app. &ldquo;Put this run aside&rdquo;, at
          the foot of that tab, stops it and keeps a copy (<code>dark-lepus.abandoned-backup.json</code>); a new run
          then starts at zero.
        </p>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what are the station’s people, errands and the contact’s work?',
    answer: (
      <>
        <p>They are your own work at the bay&rsquo;s station, and only your run has them: each is proved by something the game writes to its journal.</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>The station&rsquo;s people</strong> &mdash; the bartender, the Pioneer Supplies trader and your aligned faction&rsquo;s contact. The game writes no names to its journal, so you type each one as the game shows it, in the panel beside the tabs. A name is taken, on your word, once the journal has had you on foot at that station (out of your ship while docked there). Until you name someone the page only ever speaks of their role. A name can be changed later.</li>
          <li><strong>Bay 42a needs them known</strong> &mdash; the bay can be bought only at a station where all three are named. So it needs a station with a concourse: a settlement has no bar to name anyone at.</li>
          <li><strong>Errands</strong> &mdash; a small job from the keeper, for 300 salvage. One comes up with a dock at the bay (one made 5 minutes of play time or more after the last that counted), one a day at most, and only one is open at a time. It asks you to buy anything at Pioneer Supplies at the bay&rsquo;s station, or to sell or trade anything at the bar there, and it is paid the moment the journal shows it. Passing on one costs nothing; the next comes after the day turns.</li>
          <li><strong>An untried proof</strong> &mdash; a trade at the bar is marked untried until one has registered in your run. If yours does not show, pass on the errand: nothing is lost.</li>
          <li><strong>The contact&rsquo;s work</strong> &mdash; now and then (a 1 in 6 chance at a dock at the bay that counts, with nothing already on offer) your aligned faction&rsquo;s contact has work that pays a prize on top of the mission&rsquo;s own 5 coins: 3 coins more, a hull for the hangar with its title clean, or the next level of one of the bay&rsquo;s tracks. The card says which.</li>
          <li><strong>What counts</strong> &mdash; an on-foot mission for your aligned faction, taken while you are docked at the bay&rsquo;s station, and completed. The game does not say who offered a mission, only which faction it was for. A mission that fails or is abandoned leaves the offer standing. An offer nobody takes up lapses after 3 daily ticks, and after one ends there is nothing from the contact for 3 daily ticks. Passing on it is free.</li>
          <li><strong>A prize that cannot be given</strong> &mdash; if the hangar has no berth for the hull when the mission is done, it is paid at the hull&rsquo;s price in coins; if the track is already at its top, 3 coins.</li>
          <li><strong>While the bay is dark</strong> &mdash; no errand and no contact&rsquo;s work comes up.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what happens when the roster is full, and who can be the master?',
    answer: (
      <>
        <p>
          A candidate still approaches when every seat is taken, at the same rate as before, and is still gone at your
          next dock. Taking them on then means making room, and it is settled on their card, wherever you met them.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>In someone&rsquo;s place</strong> &mdash; an agent who is not out on a mission is let go, and the candidate has their seat: the release (1 coin) and the recruit&rsquo;s own price. Their ship stays in the hangar.</li>
          <li><strong>A bigger roster</strong> &mdash; the next level of the Intel and roster track, bought from the card: 3, 5 or 8 coins plus the recruit&rsquo;s. The roster goes from 3 to 4, 5 and 6, and the level brings whatever else it brings.</li>
          <li><strong>A new master</strong> &mdash; an agent is made the bay&rsquo;s master, which takes them off the roster: 1 coin plus the recruit&rsquo;s.</li>
          <li><strong>A veteran&rsquo;s future</strong> &mdash; someone who is standing down still fills a seat until it is settled. Their card offers master (free), the 07 (1 coin, if the reserve is empty) or walk (free), with the recruit&rsquo;s coin on top. They are never let go for a coin.</li>
          <li><strong>Fast-forward</strong> &mdash; never makes room. It takes a candidate only when a seat is free.</li>
        </ul>
        <p className="mt-2"><strong>The master, at any time.</strong> Any agent can be made master at the bay, from their card on the Agents tab, when they are not out on a mission, being held, or still on their way. It costs 1 coin before their time is up and nothing once they are standing down. What a master is worth follows who they were:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>The lift</strong> &mdash; a rank in the master&rsquo;s best skill, for anyone ranked under the master in it. A master who is a Soldier teaches nothing to a Gladiator.</li>
          <li><strong>The read</strong> &mdash; a master reads a team as well as a veteran once they have flown 50 missions, half as much closer from 10, and no better than the keeper under that.</li>
          <li><strong>Who works well under them</strong> &mdash; the card names who would work better and who worse, from the missions each has done with them.</li>
          <li><strong>No mood, no traits</strong> &mdash; a master is off the roster for good, and nothing about it troubles them again.</li>
        </ul>
        <p className="mt-2"><strong>Close-knit agents.</strong> A hidden trait, in degrees like the others. Each agent takes the roster as they find it the day they join, and a full starting crew of three troubles nobody. When someone is taken on past the size they are used to:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>A little close-knit</strong> &mdash; they say so once, mind it that day, and are used to it.</li>
          <li><strong>More</strong> &mdash; they sour over a spell of eight bay actions, and then get used to the new size.</li>
          <li><strong>A great deal</strong> &mdash; they never get used to it. They stay sour for as long as the roster is bigger than when they joined, and give notice in the end. Bringing the roster back down, or keeping their spirits up some other way, is what holds them.</li>
          <li><strong>A comrade let go</strong> &mdash; a close-knit agent also takes it badly when someone they have worked with is let go, twice over when the two had done five missions or more together. Someone made master, kept as the 07, or walking out on good terms has not been let go.</li>
          <li><strong>Who counts</strong> &mdash; only agents on the roster. The master and the 07 neither add to its size nor mind it.</li>
        </ul>
        <p className="mt-2">
          Measured at a pace of 7.5 minutes a loop over 100 docks (1.72.0): growing the roster from three to six with
          nobody looked after loses about one and a half agents to a sour spell; a fine address for whoever is unhappy
          brings that to about three quarters of one. Jealousy adds little to either, about one agent in twenty runs.
        </p>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what is “What needs you”, and how do I give it pictures?',
    answer: (
      <>
        <p>
          One list of whatever is waiting on you, the most pressing first, so that docking at the bay does not mean reading
          five tabs. It shows as a card at the top of the Dark Lepus page, and as a panel that pops up top right on
          whatever page of the app is open.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>The order</strong> &mdash; Orion ahead of everything (1.85.0: the reckoning at the dock it comes at, Orion&rsquo;s hounds through the door, Orion at the door), then a mission event (a team holding for your word, the bay close to being found, a team back with its debrief), a candidate, something that has come up at the bay, your own work at the station (an errand, the contact&rsquo;s work), an agent who needs you (standing down, notice given, being held, unhappy), then upkeep (ships and gear to repair, exposure that is high).</li>
          <li><strong>When it pops up</strong> &mdash; when you dock at the bay with anything waiting. A team&rsquo;s question and a candidate pop at once, wherever you are, because neither can wait: the candidate is gone at your next dock.</li>
          <li><strong>Acting from it</strong> &mdash; a team&rsquo;s question is answered on the panel itself, and so is something that has come up at the bay, while you are docked there. Everything else has one button, to the tab that deals with it.</li>
          <li><strong>When it goes</strong> &mdash; by itself after 45 seconds, unless a team is waiting on an answer, or when you dismiss it. It follows your run once that has begun, else the simulation, and it never draws over the Dark Lepus page, which shows the same list.</li>
          <li><strong>The co-pilot says so when you land</strong> &mdash; with the co-pilot on, after you dock it says what is waiting in your run (1.96.0): the most pressing thing, and a count of the rest. For example &ldquo;Dark Lepus: the espionage team is back, and two more are waiting.&rdquo; At Bay 42a it speaks for a team holding for your word, a team back, a candidate, something that has come up, an errand, the contact&rsquo;s work, an agent who needs you, and work on the board while this dock&rsquo;s action is open. Anywhere else it speaks only for a team holding for your word and a candidate. Orion, the bay&rsquo;s exposure and upkeep are left to this list, and the simulation is never spoken for. Each thing is said at one landing and not again until it changes; that is kept while the app runs and not in the save, so after the app is started again whatever is still waiting is said once more. The words are ready-made: they cost nothing, have no figure in them, and are the same whoever your co-pilot is. They wait their turn like every other line: five seconds after the dock at the soonest, never in a fight, and when the co-pilot has just said its own line about the dock, only once its usual gap between lines has passed (about 20 seconds at Normal chatter, about 50 at Quiet). They are dropped if you undock first or two minutes pass unsaid, and offered again at your next landing.</li>
        </ul>
        <p className="mt-2">
          <strong>Pictures.</strong> Each kind of thing has a plain emblem until you give it a picture. Make a folder named{' '}
          <code>lepus-art</code> beside the app and put a <code>.png</code>, <code>.jpg</code> or <code>.webp</code> in it under
          one of these names; it shows the next time that thing comes up, with no restart. They are shown square (96 pixels
          on the panel, 36 in the list) and cropped to fit, so a square picture of 512 pixels a side is plenty.
          A <strong>wide</strong> picture (at least 1.3 times as wide as it is tall, such as a 16:9 render or a screenshot)
          is shown differently on the pop-up panel (1.87.0): as a banner across its top, in place of the square, when
          it is the picture of the item that leads the panel. The list on the Dark Lepus page keeps the squares.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><code>seen</code>, <code>opening</code>, <code>wrong</code>, <code>hot</code> &mdash; a team&rsquo;s four questions: seen going in, an opening, the job going wrong, the way out hot.</li>
          <li><code>back</code> &mdash; a team is back with its debrief. <code>exposed</code> &mdash; the bay is close to being found.</li>
          <li><code>candidate</code> &mdash; someone wants in. <code>errand</code> and <code>contact</code> &mdash; your own work at the station.</li>
          <li><code>veteran</code>, <code>notice</code>, <code>held</code>, <code>sour</code> &mdash; an agent standing down, giving notice, being held, or unhappy. The <code>held</code> picture also heads a held agent&rsquo;s card (1.83.0), shown wide there.</li>
          <li><code>keeper</code>, <code>keeper-easy</code>, <code>keeper-probably</code>, <code>keeper-maybe</code>, <code>keeper-unsure</code>, <code>keeper-no</code> &mdash; the keeper&rsquo;s face (1.83.0): as he is, on the Bay 42a tab&rsquo;s master line, and for each of his words: in place of the word when you pick a team, beside it on teams out and debriefs, and on a candidate&rsquo;s read. A word with no picture yet shows as words. Shown round.</li>
          <li><code>master-f</code> and <code>master-m</code>, each also with <code>-easy</code>, <code>-probably</code>, <code>-maybe</code>, <code>-unsure</code> and <code>-no</code> (as in <code>master-f-easy</code>) &mdash; the master&rsquo;s face (1.88.0), for an agent who holds the master&rsquo;s seat. The game keeps no gender for anyone, so you pick: the Bay 42a tab&rsquo;s master line shows both faces, and tapping one shows the master with it everywhere the keeper&rsquo;s face would be. Tap the other at any time to change it. It is kept with that master, so whoever takes the seat next starts with none picked, and it chooses a picture and nothing else. Until one is picked, and for any word with no picture yet, the master&rsquo;s read shows as words.</li>
          <li><code>repair</code> &mdash; ships or gear to mend. <code>event</code> &mdash; something has come up at the bay. <code>hunt</code> and <code>reckoning</code> &mdash; Orion closing in, and the run&rsquo;s end (1.85.0).</li>
        </ul>
        <p className="mt-2">
          <strong>Pictures across the tabs and of the ships</strong> (1.73.0), in the same folder and the same way. A tab without
          its own picture shows the hangar&rsquo;s until it has one, and with neither looks as it always did.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><code>hangar</code> &mdash; the Hangar tab, and every tab still without its own. <code>training</code> &mdash; the Bay 42a tab. <code>board</code> &mdash; the Board.</li>
          <li><code>bunks</code>, <code>cabins</code>, <code>quarters</code> &mdash; the Agents tab, following the level the den&rsquo;s rooms are fitted to.</li>
          <li><code>hull-sidewinder</code>, <code>hull-eagle</code>, <code>hull-adder</code>, <code>hull-cobra_mk_v</code>, <code>hull-vulture</code>, <code>hull-copperhead</code>, <code>hull-python</code>, <code>hull-fer_de_lance</code>, <code>hull-corsair</code>, <code>hull-anaconda_mk_ii</code>, <code>hull-kestrel_mk_ii</code>, <code>hull-caspian_explorer</code> &mdash; a ship&rsquo;s picture, also as <code>.svg</code>, in place of its drawn icon: a wedge for a general hull, a fighter, or a hauler, sized by tier.</li>
          <li><code>agent-marksman-1</code> to <code>agent-marksman-8</code>, and the same for every specialization (<code>combat_pilot</code>, <code>evasion_pilot</code>, <code>enforcer</code>, <code>infiltrator</code>, <code>lifter</code>, <code>spy</code>, <code>saboteur</code>, <code>persuader</code>, <code>advocate</code>) &mdash; a face in place of an agent&rsquo;s drawn one (1.82.0: eight for each, from four). Each agent is given one of their own when they approach: never one an agent of their kind on the books is wearing, the least worn first, so pictures 1, 2 and 3 are given first and one comes round again only after its wearer has gone. The memorial wall keeps the face of the dead. An agent whose picture has not been made yet keeps a drawn face rather than borrowing another&rsquo;s. Square pictures suit it best: they are shown round.</li>
          <li>The nine ship drawings the folder starts with are from the <em>Elite Ships Colouring Book 2025</em> by CMDR Qohen Leth / Marc Milon, under the <a className="underline" href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">Creative Commons Attribution-NonCommercial-ShareAlike 4.0</a> licence. Changed for this app: each is cut from its page, without its name or the page&rsquo;s mark. They stay on your computer: the folder is kept out of the app&rsquo;s repository.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: why is an agent pleased or unhappy, and what counted on a mission?',
    answer: (
      <>
        <p><strong>Why they feel as they do.</strong> Everything that moves an agent&rsquo;s mood is remembered with its cause, and each cause fades as the mood it made eases.</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>On their card</strong> &mdash; once their mood is some way from even, a line under their name gives the one or two things that weigh most: &ldquo;Unhappy: left at the bay while others went, and did not like the ship they were given.&rdquo; It reads Pleased, In good heart, On their mind or Unhappy, by how far it has gone.</li>
          <li><strong>They tell you</strong> &mdash; an agent who turns sour says so, and why, in &ldquo;What happened&rdquo; and on the what-needs-you list, once for each sour spell. One who gives notice says what weighs on them.</li>
          <li><strong>What it can be</strong> &mdash; the work or the lack of it, the ship they were given, training (their own, or others&rsquo; when they have had less), missions going well or badly, their own ship and who flies it, the company they were sent in, being hurt or picked up, the bay&rsquo;s exposure, their rooms or their address, a bigger roster, a comrade let go, others being favoured, a quarrel and who you backed in it, a day off given or refused.</li>
          <li><strong>Training and attention</strong> &mdash; a session pleases whoever is trained. A jealous agent who has had fewer sessions minds one going to someone else, and lets it go once they have had one of their own (1.77.0). Being left at the bay counts only when a team goes without them, never for someone else&rsquo;s training.</li>
          <li><strong>What stays hidden</strong> &mdash; the traits behind it, and how strongly an agent holds each. The reason is how you learn them.</li>
        </ul>
        <p className="mt-2"><strong>What counted.</strong> Every debrief, won or failed, ends with up to four lines in words and ranks, never points:</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>What helped most</strong> &mdash; the two largest things for the team: the agent on the riskiest job against the mission&rsquo;s level, the second skill, the flying, a specialization, the hull, the weapon, a second ship, the form they left in. When that agent&rsquo;s own part was the largest, it says they carried it, and their service record says so too.</li>
          <li><strong>What was against them</strong> &mdash; the two largest things on the other side: a skill under the job, the wrong hull, a ship sent out damaged, heat, being seen going in, going for more.</li>
          <li><strong>How close it was</strong> &mdash; never in doubt, a near thing, against the odds, it nearly held, or bad luck. Nothing when it went about as expected.</li>
          <li><strong>The master&rsquo;s word</strong> &mdash; when what you were told was a word away from the truth and well away from it, the debrief says the job was harder, or easier, than the master said.</li>
        </ul>
        <p className="mt-2">
          It is taken from what the team&rsquo;s chances were made of when they left, which is now kept on the mission. Debriefs
          collected before 1.71.0, and a team pulled out, have none.
        </p>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what are long odds, and what comes up at the bay?',
    answer: (
      <>
        <p>
          <strong>Long odds.</strong> A mission on the board is long odds when even the best team you could send on it, from
          everyone ready, gets &ldquo;Could get lucky, I suppose&rdquo; or &ldquo;NO WAY&rdquo; from the master. The board marks it,
          with what it pays: won anyway, 1 coin for certain, 2 for NO WAY, on top of whatever else the mission pays. It is judged
          as the team leaves, on everyone ready then, so a thin team sent while someone better sits at the bay is not long
          odds. Breakouts and cover-ups never are. Sent anyway, it costs what any mission that goes wrong costs.
        </p>
        <p className="mt-2">
          <strong>What comes up at the bay.</strong> Now and then, at a dock at the bay that counts (1 in 5, one a day at
          most, never while the bay is dark), a short situation comes up, with an answer that always asks nothing. It is on
          &ldquo;What needs you&rdquo; and answered there while you are docked at the bay. Left unanswered, it is let lie when
          the day turns.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>An inspector</strong> asks why the bay draws the power it does &mdash; pay 300 salvage or a coin; send your best ready agent in Politics to talk (exposure down 5, or up 5 if it goes badly); or let it lie (up 2).</li>
          <li><strong>Two of yours have fallen out</strong> &mdash; back one (pleased) against the other (not); send them out together next (a mission won together mends it, a failure makes it worse); or let it lie (both sour a little). Two with a failed mission behind them are likelier to be the two. The Journal names the two, and when they are to go out together next, each carries a pill saying who with, on the Agents tab and where a team is picked, until they have gone (1.84.1).</li>
          <li><strong>A day off</strong> &mdash; whoever is most worn asks. Given, they are away 20 minutes of play time and come back rested and pleased; refused, they mind a little.</li>
          <li><strong>A crate off someone&rsquo;s manifest</strong> &mdash; take it (400 salvage, exposure up 3), or leave it.</li>
          <li><strong>A hull with a dirty title</strong> &mdash; an entry hull for 600 salvage or a coin, clean in 2 daily ticks. Not with the hangar full.</li>
          <li><strong>Talk about pad 42</strong> &mdash; lie low (this dock&rsquo;s action; exposure down 6), have the keeper deal with it (1 coin; down 10), or let it lie (one time in three it sticks: up 5).</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: are some candidates better than others, and do agents get jealous?',
    answer: (
      <>
        <ul className="list-disc ml-5 space-y-1">
          <li><strong>Ordinary</strong> &mdash; most candidates, for 1 coin. What they can become is hidden, as it always was.</li>
          <li><strong>Experienced</strong> &mdash; about 1 candidate in 8, for 2 coins. They start at the fourth or fifth rank of their own skill, better in the rest, and are never one who stops short.</li>
          <li><strong>Senior</strong> &mdash; about 1 candidate in 25, for 3 coins. They start at the sixth or seventh rank of their own skill, and that skill can go all the way to the top of the ladder; Elite III above it is a coin, as for anyone.</li>
          <li><strong>How you know</strong> &mdash; the candidate&rsquo;s card and &ldquo;What needs you&rdquo; say experienced or senior. With the roster full, making room is priced with their own coins on top.</li>
          <li><strong>How often</strong> &mdash; measured at 7.5 minutes a loop: about 16 candidates by dock 100. An experienced one turned up in 41% of runs by dock 30 and 87% by dock 100; a senior in 21% by dock 30 and 55% by dock 100.</li>
        </ul>
        <p className="mt-2">
          <strong>Jealousy</strong> is a sixth hidden trait, in degrees like the others. A jealous agent minds someone else
          being given what they have not got: a residence, a better grade of weapon or suit, the master&rsquo;s role over a
          longer record of their own, or a place on the roster bought for more coins than theirs. They mind it once each
          time, by how jealous they are, and say so (&ldquo;thinks others are being favoured&rdquo;). Given the same, they let
          it go. Nobody minds being passed over for a master who is standing down, which costs nothing.
        </p>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what do coins and salvage buy?',
    answer: (
      <>
        <p>Major things cost coins. Light upgrades and repairs cost salvage. There is no rate between the two, but a coin can always be paid in place of a salvage price: one coin covers any one repair, grade, check or tick, whatever its size, and the coin button sits beside the salvage one. Salvage never buys what coins buy.</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Where coins come from</strong> &mdash; 4 for each on-foot mission you complete for the aligned faction (1.80.0: it was 5), and 6 for one you complete for a rival of it. A mission for any other faction pays nothing. A mission your agents win pays 1 coin (3 on high-risk work) only now and then, by the mission&rsquo;s level from the bottom of the ladder to the top: 1, 1, 2, 3, 5, 8, 13, 21, 34, 55 and 89%. A mission that was long odds for everyone you had ready pays 1 coin for certain when it is won, 2 when the master&rsquo;s word was NO WAY, on top of that.</li>
          <li><strong>What coins buy</strong> &mdash; Bay 42a (9); a recruit (1, an experienced one 2, a senior 3); making an agent the master before their time is up (1); a hull (1, 2, 3 or 4 by tier); a level on one of the bay&rsquo;s tracks (3, then 5, then 8); a training session (1, or the dock&rsquo;s action); the doctor (1); bail (1, 2 after high-risk work, 1 less with an Advocate ready); keeping a veteran on as the 07 (1, and 1 for each mission they do); letting an agent go (1); Elite III in one skill (1); a daily tick off a ship&rsquo;s title cleaning (1); pulling a team out (3); buying a team a way out (2).</li>
          <li><strong>Where salvage comes from</strong> &mdash; every won mission: 100 for low risk, 200 for medium, 300 for high, and 100 more for every three levels of the mission. 150% with the hull the job wants (1.79.0: it was 125%), 50% when only the opposite kind went, the same with a general hull, and 200% when the team went for more. Breakouts and cover-ups bring none: they pay in what they fix.</li>
          <li><strong>What salvage buys</strong> &mdash; ship repairs (8, 14, 20 or 26 a point of condition by tier, a tenth more for each earlier repair of that ship); a grade of gear (300 times the grade) and its repair (100 times the grade); a potential check (500, or 250 at the assessor&rsquo;s second level); a daily tick off a title cleaning (500). Each of these can be paid with one coin in its place. Scrapping a hull returns 100 to 400.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: how do ships, gear and Bay 42a’s levels work?',
    answer: (
      <>
        <ul className="list-disc ml-5 space-y-1">
          <li><strong>Twelve hulls, four tiers</strong> &mdash; entry: Sidewinder (general, 1 seat), Eagle (battle, 1), Adder (smuggler, 2). Second: Cobra Mk V (3), Vulture (2), Copperhead (3; it replaced the Type-8 Transporter in 1.97.0, and a Type-8 already in the hangar became a Copperhead). Third: Python (2), Fer-de-Lance (2), Corsair (2). Top: Anaconda Mk II (3), Kestrel Mk II (1), Caspian Explorer (4). A hull&rsquo;s tier adds 3 points a tier wherever it is flown: on the way in and out when it suits the approach, and on a mission that wants its kind of hull, where a general hull&rsquo;s tier counts too. On-foot work counts only the seats.</li>
          <li><strong>Berths</strong> &mdash; the bay&rsquo;s own pad holds 4 hulls of the entry tier. Anything bigger needs an Operation Runner, which is the first level of the ships track: 4 more berths for a hull of any tier, and 4 more with a second Runner.</li>
          <li><strong>Title cleaning</strong> &mdash; a bought hull above the entry tier waits while its title is cleaned: one daily tick, two for the top tier. A coin or 500 salvage takes a tick off.</li>
          <li><strong>Attention</strong> &mdash; a hull of the third tier or the top one draws it: a degree of heat for whoever flies it and a point of exposure for the bay, every mission.</li>
          <li><strong>Condition</strong> &mdash; every mission wears a ship 6 points, and 18 when it failed (1.77.0: it was 3 and 9); the maintenance track brings that down to 5, 4 and 3. When a way out goes wrong a ship is damaged 30, 45 or 60 times in a hundred for low, medium or high risk, 50% more often after a failed mission, and loses 25 to 45 points. Sound is 75 and up, worn 50, damaged 25, failing below that. A ship can be sent in any state: worn costs 5 points on the way in and out, damaged 12 and failing 20, the same on a flown job (1.78.0: it was 2, 6 and 12). On a bad way out a worn ship is 1.5 times as likely to be destroyed, a damaged one 2.2 times and a failing one 3 times, and everyone aboard it is that much likelier to come back hurt. A pilot with 8 missions in a ship, and a ship with 20, have a small edge.</li>
          <li><strong>A ship of their own</strong> &mdash; a ship one agent has flown on six missions becomes theirs (1.77.0), and the debrief, their record and the ship&rsquo;s card say so. The board seats them at its controls unless you name someone else. Flying it they get 5 points getting in and out, in place of the 2 for a ship they know, and a tenth less harm when the way out goes wrong, as a rank of Piloting would give. They like to fly it, and mind someone else flying it or bringing it home hurt. Destroyed while they are on the roster, it is a score like a death: the wall names the crew behind it, its owner wants revenge, and a &ldquo;Settle the score&rdquo; mission goes on the board.</li>
          <li><strong>General and specialist hulls</strong> &mdash; each tier has a general hull, a battle hull and a smuggler hull (1.79.0: the page called the last two fighter and cargo room). A general hull is the baseline: it is never the wrong hull for any mission. A specialist hull pays on its own kind of work: 12 points getting in and out on its approach, and on a job that wants it 12 points and 150% of the pay. Only a team in nothing but the opposite kind pays for it: 10 points, and 50% of the pay on such a job.</li>
          <li><strong>Plaudits</strong> &mdash; a ship earns honours from its own record (1.79.0), shown on its Hangar card with the day it earned each, and a bar for every ten missions it has flown, the fifth struck through as on a tally. <em>Hard to kill</em>: came home at under a quarter of its condition. <em>Through the fire</em>: brought its team home through five ways out that went wrong (a way out bought does not count). <em>Clean ten</em>: ten clean ways out in a row. <em>Ten quiet runs</em> (a smuggler hull) and <em>Ten fights won</em> (a battle hull): ten wins of its own kind. Plaudits change no odds, like an agent&rsquo;s ribbons.</li>
          <li><strong>A specialist&rsquo;s nickname</strong> &mdash; the first plaudit of a specialist hull&rsquo;s own kind gives it a name in the bay: a smuggler might become &ldquo;the Ghost&rdquo; or &ldquo;Nightjar&rdquo;, a battle hull &ldquo;the Black Dagger&rdquo; or &ldquo;Iron Widow&rdquo;. It is drawn from the run&rsquo;s seed and the ship&rsquo;s name, never from the dice, and no two ships share one. A general hull never has a nickname.</li>
          <li><strong>The ceiling a ship lifts</strong> &mdash; nothing else goes past 90%, but a ship lifts that ceiling on what it takes part in (1.78.0): getting in and getting out, for the ship the riskiest job rides in, and on ship work the job itself, for the best of the ships sent. A second-tier hull lifts it 2 points, a third-tier 4 and a top-tier 6, and each level of the fitting that applies one more (heat sinks and thrusters getting in and out; shields and weapons on ship assassination and ship massacre). All of it while the ship is sound, half while worn, none once damaged. On-foot work stays at 90%.</li>
          <li><strong>Harder to destroy</strong> &mdash; the higher the tier, the less likely a ship is to be destroyed on a bad way out: 0.8 times an entry hull&rsquo;s chance at the second tier, 0.65 at the third and half at the top (1.78.0).</li>
          <li><strong>Fittings</strong> &mdash; a ship can be tailored to its work at the bay, two levels in all: two of one line, or one of each (1.78.0). Each level costs 500 salvage for the first and 1,000 for the second, or a coin in place of either. A level can be taken out to make room for another; nothing comes back for it. <em>Heat sinks and thrusters</em>: 5 points a level getting in and getting out, on the ship the riskiest job rides in, and a point a level on the ceiling it lifts. <em>Shields and weapons</em>: on a bad way out the ship is three quarters as likely to be destroyed or damaged at level 1 and half at level 2, everyone aboard it as much less likely to come back hurt, and a death as much less likely, going by the least protected ship sent; the ship wears by the same share less on every mission; and on ship assassination and ship massacre, 5 points a level to the job and a point a level on its ceiling, going by the best-armed ship sent. Fittings go with the ship if it is destroyed.</li>
          <li><strong>A ship&rsquo;s record</strong> &mdash; behind a click on its Hangar card (1.77.0): every mission it went on, who flew it and who went along, each time it came home hit, its repairs, and whose ship it became. The last forty lines are kept.</li>
          <li><strong>More than one ship</strong> &mdash; on ship massacres and ship assassinations more guns help: each ship after the first adds 3 points to the job, if it is a battle or a general hull. A smuggler hull adds nothing. Every ship that goes takes the wear and the risk of the mission, less what its shields take off.</li>
          <li><strong>Gear</strong> &mdash; every agent has a weapon and a suit, from grade 1. The weapon of whoever takes the riskiest job adds 1.5 points a grade to on-foot work. A suit cuts its wearer&rsquo;s chance of injury a tenth a grade. A failed mission damages a piece one time in four for each agent on it; a won mission with a bad way out, 8 times in a hundred. Damaged gear does nothing until it is repaired.</li>
          <li><strong>The bay&rsquo;s levels</strong> &mdash; eight tracks on the Bay 42a tab, three levels each. <em>Training</em>: a session teaches more and reaches a higher rank. <em>Ships</em>: a Runner, a second Runner, then 4.5 points a tier. <em>Gear</em>: the top grade goes from 2 to 5. <em>Medical</em>: an injury ends after 6, 4 or 2 docks at the bay instead of waiting for the daily tick. <em>Intel and roster</em>: 4 then 5 mission opportunities at a time, a roster of 4, 5 then 6, and at the top two actions a dock. <em>Assessment</em>: potential checks, then cheaper ones with agents ranked against each other, then everyone assessed free. <em>Cover</em>: heat cools faster, missions add less of it, and exposure falls faster. <em>Maintenance</em> (needs a Runner): less wear, cheaper repairs, a top-tier title cleaned a day sooner.</li>
          <li><strong>What training reaches</strong> &mdash; a training session teaches a skill up to 4/10 at the Training track&rsquo;s start, then 6/10, 8/10 and 10/10 as the track goes up. A skill past that still grows on missions, and is left out of the Train list without having stopped: only a skill at its ceiling says peak.</li>
          <li><strong>The keeper&rsquo;s suggestions</strong> &mdash; when the bay starts to run into what a track can do, whoever is master says so (1.84.2): once, at the dock at the bay where it first holds, in the Journal and on &ldquo;What needs you&rdquo;, and after that beside the track on the Bay 42a tab for as long as it holds. Four tracks are ever suggested. <em>Training</em>, when an agent&rsquo;s own trade has gone as far as the bay&rsquo;s training teaches. <em>Gear</em>, when someone carries the top grade the track allows. <em>Intel and roster</em>, when every seat is taken. <em>Ships</em>, when no berth is free and the next level brings a Runner. It is said again only when the next level&rsquo;s limit starts to bite.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what are heat and exposure, and what does a failed mission cost?',
    answer: (
      <>
        <ul className="list-disc ml-5 space-y-1">
          <li><strong>A failed mission costs</strong> &mdash; two degrees of heat on everyone who was on it, a way out that is 10 points harder, three times the wear on the ships and a 50% higher chance of damage, a one-in-four chance of damaged gear for each agent, a higher chance of injury and arrest if the way out goes wrong, and 4 points of exposure for the bay (8 when the work was high profile).</li>
          <li><strong>Heat</strong> &mdash; how hot each agent is running, 0 to 10, shown on their card. Loud work and high-risk work are high profile: a degree for everyone who goes and one more for whoever takes the riskiest job. Being seen going in adds a degree, a failed mission two, a hull that draws attention one. Past 2 degrees it costs the team a point a degree on the way in and out. It cools a degree each time an agent is ready and sits a bay action out, and a degree when the day turns. Resting people is how it is managed.</li>
          <li><strong>Arrests</strong> &mdash; when a way out goes wrong, each agent is picked up 2 times in a hundred, plus 3 for each degree of heat, and 50% more often after a failed mission. Someone held is off the roster until bailed or broken out: while they are held the board carries a breakout for them, except while a team is out on one (1.83.0). Their card shows them behind bars. Each daily tick they may talk (1 in 10, 2 in 10 if they were sour), which exposes the bay.</li>
          <li><strong>Exposure</strong> &mdash; how close Bay 42a is to being found, 0 to 100, on the Bay 42a tab. Failed missions raise it most; high-profile missions, hulls that draw attention, arrests (5) and talk (15) add to it, and so do your aligned faction losing ground and Orion&rsquo;s hounds (1.80.0, below). It falls 1 each daily tick. Low under 25, rising under 50, high under 75, then critical, which the page says aloud. At 100 the bay is found: the roster scatters and the hangar is seized. Your coins and salvage stay, and the bay can be bought again.</li>
          <li><strong>Going dark</strong> &mdash; ordered at the bay: its exposure drops by two fifths, and no work starts there for two daily ticks. Teams already out still come home.</li>
          <li><strong>Regard</strong> &mdash; what each faction makes of Dark Lepus (1.80.0), from the work the organization does: up with the faction a job was for, down with the faction it was against, your own on-foot work and your agents&rsquo; alike. It is the organization&rsquo;s, never yours: your standing stays the game&rsquo;s own figure. It shows only in words: <em>unaware</em> (no dealings yet), <em>knows of it</em>, <em>tolerates</em>, <em>approves</em>, <em>wary</em> and <em>wants it stopped</em>. A job moves it 2 points; the words start at 2 (tolerates), 6 (approves), &minus;2 (wary) and &minus;6 (wants it stopped). It eases a point back toward nothing every three daily ticks. The Regard card on the Bay 42a tab lists your aligned faction first, then the bay&rsquo;s system, each on a graded meter (1.81.0): a coloured stretch for each word, a notch for each job&rsquo;s worth, a dot where the faction stands and a ring where it stood when the day turned, with an arrow when it has moved since. It shows no figures.</li>
          <li><strong>Leaders</strong> &mdash; each faction&rsquo;s leader, as you name them (1.81.0). The game writes no names to its journal, so a name is taken on your word, typed as the game shows it on the services screen of a station the faction runs. An unnamed leader is only ever &ldquo;the leader of&rdquo; their faction: the add-on never invents one. In your own run, your aligned faction&rsquo;s leader is one of the people you name before buying Bay 42a, with the bay station&rsquo;s bartender, Pioneer Supplies trader and contact. Rivals&rsquo; leaders can be named on the Regard card, in a simulation too. A named leader appears beside their faction on the Regard card and the board, in the Journal when the faction&rsquo;s regard changes or it calls in Orion, and in a debrief&rsquo;s &ldquo;Done for&rdquo; line.</li>
          <li><strong>Leaders&rsquo; pictures</strong> &mdash; click a face on the Regard card to give a leader a picture (1.81.0): open a screenshot, drag and zoom until the face sits in the circle, and save. Or hit <em>Use my next F10</em> in that panel and take the screenshot in the game (1.93.0): the next F10 you press after the button opens in the circle by itself, on whichever screen you hit it, and a shot taken earlier is never used. It waits until you press F10 or hit Stop waiting. The page crops the picture to a small square and sends only that. It is kept in the lepus-art folder beside the saves, named by the faction, so it carries over to a new run. Replace it or take it away at any time.</li>
          <li><strong>Rivals</strong> &mdash; a rival of your aligned faction is another faction in a system where your aligned faction is present. An on-foot mission you complete for one pays 6 coins, against 4 for your aligned faction (1.80.0). The journal knows it from the mission&rsquo;s faction effects, which name the faction it raised and the system it raised it in.</li>
          <li><strong>The board&rsquo;s people</strong> &mdash; each mission on the board names who it is for, from the factions of the bay&rsquo;s system as the journal last read them, and, for every kind but smuggling, who it is against (1.80.0). Your aligned faction&rsquo;s work comes first (1.96.0): while it gives the organization work, the board&rsquo;s first mission is its own, and each mission after that is as likely to be its as every other faction&rsquo;s there together (a half, a starting figure; before, every faction was as likely as the next). A job for a rival of your aligned faction pays 150% of the salvage, and its chance of a coin is 1.5 times the usual. A faction that is wary of the organization, or worse, gives it no work, your aligned faction included: the Board names who gives none (1.84.2), and a mission against your aligned faction says so on its tile. An on-foot mission you do for a faction moves it up, and regard eases a point back every three daily ticks. Work against one is 5 points harder (10 when it wants the organization stopped), and an agent is 1.5 times as likely to be picked up (twice as likely when it wants the organization stopped).</li>
          <li><strong>Your aligned faction losing ground</strong> &mdash; each time the journal reads the bay&rsquo;s system (when you jump in or load there), your aligned faction&rsquo;s share of its influence is set against the last reading (1.80.0). Only the part of a fall below half the system counts: a faction that holds most of it does not mind. Each point counted adds 10 to the bay&rsquo;s exposure, scaled by the faction&rsquo;s regard for the organization: 50% when it approves, 75% when it tolerates it, 100% when it knows of it or is unaware, 150% when it is wary and 200% when it wants it stopped. A fall of a tenth of a point or less is the readings&rsquo; own drift, and the reading where a war starts is skipped, since the game sets both sides of a war equal.</li>
          <li><strong>Orion called in</strong> &mdash; a faction other than yours that wants the organization stopped may call in Orion at a daily tick (1.80.0): a 2% chance while the bay&rsquo;s exposure is low, 5% rising, 10% high and 20% critical. Orion&rsquo;s hounds add 5 to the bay&rsquo;s exposure, and the Journal says who called. Each call also brings Orion&rsquo;s hunt closer (1.85.0).</li>
          <li><strong>Dark Lepus&rsquo;s legend</strong> &mdash; the organization&rsquo;s name, from what your agents win (1.85.0). It only grows. A won mission adds its size: 1, 2 or 3 for low, medium or high risk, plus 1 for every three levels of the job. A cover-up adds nothing: its whole purpose is that nobody hears of it. The legend climbs through four tiers: <em>a rumour</em>, <em>a name the shadows use</em> from 60, <em>a name the rivals plan around</em> from 180, and <em>a name that needs no explaining</em> from 400. The Bay 42a tab shows it on a meter that runs to the top tier, with a notch where each tier starts and no figures. The Journal says when a tier is reached, and so does the debrief of the mission that reached it.</li>
          <li><strong>Orion&rsquo;s hunt</strong> &mdash; Orion is hunting Dark Lepus, and the hunt is the run&rsquo;s hidden clock (1.85.0). Every bay action brings it closer (teams sent from a dock, the board passed on, a training session taken as the dock&rsquo;s action), least while the bay&rsquo;s exposure is low and more as it rises. A faction calling in Orion brings it closer too. Time away from the game costs nothing. Nothing shows where it stands: the keeper says how near it is in one of four words, <em>far off</em>, <em>on the trail</em>, <em>close</em> and <em>at the door</em>, on the Bay 42a tab and once in the Journal each time the word changes. While Orion is at the door it stays on &ldquo;What needs you&rdquo;. This page gives no figures for the hunt, on purpose.</li>
          <li><strong>A false trail</strong> &mdash; once Orion is on the trail, the keeper can lay a false trail from Bay 42a for 1 coin, on the Bay 42a tab (1.85.0). It puts the hunt back, and each one buys less than the last: the keeper says what it bought in his own words. It is not a bay action. None can be laid while Orion is far off, or once the hounds have found the door.</li>
          <li><strong>The reckoning</strong> &mdash; when the hunt has run its course, Orion&rsquo;s hounds have found the door, and the reckoning comes at your next dock at Bay 42a (1.85.0). The legend decides it, with what teams already home have won counted first. At the top tier Dark Lepus is <em>untouchable</em>: the hounds are called off, the hunt is over, no faction&rsquo;s call brings them back, and the bay carries on. Below it, Dark Lepus <em>goes to ground</em>: Bay 42a closes for the rest of the run. Nothing in it is taken away: the roster, the hangar and the wall stay to read, a team still out comes home and its debrief can be collected, and nothing new starts. Either way nobody in the light learns whose it was.</li>
          <li><strong>The score</strong> &mdash; counted once, at the reckoning, and locked: nothing afterwards changes it (1.85.0). A point for each point of Dark Lepus&rsquo;s legend; 3 for each on-foot mission you did for your aligned faction (your own legend); for each agent still with the bay 5, plus 2 for each rank of their own skill and 3 for each ribbon; 25 for each master made; 5 for each level of the bay&rsquo;s tracks; 1 for each mission won; up to 100 for secrecy, the share of bay actions taken while exposure was low, an action at rising exposure counting half; 200 for the untouchable ending; and 150 off for each bay lost. The reckoning card at the top of the page shows what it counted. Secrecy is counted from 1.85.0 on.</li>
          <li><strong>Past runs</strong> &mdash; each run&rsquo;s end and score is kept in <code>dark-lepus-scores.json</code> beside the saves, so a fresh run does not lose it (1.85.0). The reckoning card and the Bay 42a tab list them, best first. A simulation started over after its reckoning is copied aside first, as <code>dark-lepus-sim.ended-backup.json</code>. Your own run is put aside from the Journal tab, as before, and a copy is kept.</li>
          <li><strong>A run from before 1.85.0</strong> &mdash; carried forward, its hunt starts from nothing: what it did before does not count toward it. Its legend is made up from its record: each won mission whose debrief is still kept adds its size, and each older win adds the kept wins&rsquo; average. A lost bay keeps both the legend and the hunt.</li>
          <li><strong>Beginning your run</strong> &mdash; you pick your aligned faction from the factions the journal has shown your standing with, and a run begins only when you are Allied with it and it runs a port or outpost you have docked at (1.80.0). The start card lists those ports and outposts, from your newest journals and anything since, and the faction&rsquo;s rivals.</li>
          <li><strong>When the rules stop holding</strong> &mdash; if you dock at Bay 42a and your aligned faction no longer runs the station, or you are no longer Allied with it, the bay goes dark: no new work starts there, and teams already out still come home (1.80.0). It opens again at the first dock where both hold. Nothing is lost.</li>
          <li><strong>Cover-ups</strong> &mdash; while an agent runs at 5 degrees or more, or the bay&rsquo;s exposure is 50 or more, the board carries a cover-up, except while one is under way (1.83.0): Politics work, with an edge for an Advocate. Winning it takes 3 degrees off every agent and 15 off the bay&rsquo;s exposure.</li>
          <li><strong>How the two meet</strong> &mdash; heat is on a person, exposure on the place. A hot agent is picked up more often, and each one picked up adds 5 to the bay, with 15 more if they talk. An agent at 5 degrees or more who sleeps in the den&rsquo;s own rooms adds 1 a night; a quiet address keeps their heat off the bay. A failed or loud mission does both at once. The other way, exposure never heats anyone: from 50 it sours them a little at each bay action, the nervous most. The cover-up is the one mission that settles both.</li>
          <li><strong>What comes up at the bay</strong> &mdash; an inspector let lie adds 2, or 5 if the one sent to talk makes it worse, and takes 5 off if they talk the inspector round; a crate taken adds 3; talk about pad 42 left to lie sticks one time in three and adds 5, lying low takes 6 off and the keeper 10. Talk about the place moves the place&rsquo;s exposure, never an agent&rsquo;s heat.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: where do the agents sleep, and what is form?',
    answer: (
      <>
        <ul className="list-disc ml-5 space-y-1">
          <li><strong>Weariness</strong> &mdash; a mission tires whoever goes: 1, 2 or 3 for low, medium or high risk, and 1 more on the riskiest job. An agent is tired at 5 and worn out at 8, and nobody gets past 10. Sitting a bay action out rests nobody: only a night&rsquo;s sleep (the daily tick) takes it off, and a day with no mission in it counts as two nights. Someone out on a mission at the tick gets no night at home.</li>
          <li><strong>Form</strong> &mdash; on a mission an agent works above or below their own rank, by how they are. Mood: pleased is half a rank up, sour a rank down. Rest: sharp (worked within the last day and not tired) is half a rank up; tired is a rank down; worn out, two. Company: some like to work alone and some with others, and sent the way they like is half a rank up, the other way half a rank down. The master: see below. A team is sent on the form it had when it left. The 07 has no form.</li>
          <li><strong>The company they like</strong> &mdash; hidden, like the traits. An agent says which it is the first time they are sent each way, in the debrief, and it moves their mood.</li>
          <li><strong>The den&rsquo;s rooms</strong> &mdash; everything is at the den&rsquo;s station. Everyone sleeps in the bay&rsquo;s bunks to begin with: a night there takes 4 off. Cabins take 6 and cost 1,500 salvage to fit out; private quarters take 8 and cost 3,000. Each is fitted out once, for everyone, on the Bay 42a tab, and a coin can be paid in place of the salvage.</li>
          <li><strong>A residence</strong> &mdash; one agent&rsquo;s own, on the station, for a coin, from their card on the Agents tab. A night there takes all their weariness off. A quiet address also cools them two degrees a night, where the rest cool one, and keeps their heat off the bay. A fine address lifts their mood at once and every day after, withdraws notice, and adds a point to the bay&rsquo;s exposure each day.</li>
          <li><strong>Heat comes home</strong> &mdash; an agent still running at 5 degrees or more after the night, asleep in the den&rsquo;s own rooms, adds a point to the bay&rsquo;s exposure.</li>
          <li><strong>Standing</strong> &mdash; an ambitious agent expects lodging to match their record: a bunk for a newcomer, a cabin from 10 missions, private quarters or a residence from 50 missions or at Elite in their own skill. Lodged below that they sour a little every night, and say so once; above it, the reverse. An agent with no ambition does not care.</li>
          <li><strong>The master&rsquo;s affinity</strong> &mdash; the game keeps who has worked with whom. Under the keeper everyone is neutral. When a veteran is made master, each agent&rsquo;s missions with them decide how they work under them: a win together counts one in favour and a failure together two against. Three or more in favour and they work half a rank above themselves; two or more against, half a rank below. Before you choose, the veteran&rsquo;s card names who would work better under them and who worse.</li>
        </ul>
      </>
    ),
  },
  {
    category: 'Dark Lepus',
    question: 'Dark Lepus: what do I learn about an agent, and what stays hidden?',
    answer: (
      <>
        <ul className="list-disc ml-5 space-y-1">
          <li><strong>Hidden</strong> &mdash; every candidate is rolled a quality, a ceiling in each skill, six traits (ambition, ship pride, grudge, nerve, close-knit, jealousy) and how long they mean to stay. None of it is ever shown in a real run. About three candidates in ten stop within two ranks of where they start, half go a fair way, and one in five can reach the top of the ladder. They look alike on the day. An experienced or senior candidate is never one who stops short like that, and a senior&rsquo;s own skill can always go to the top: that is the one thing about a candidate&rsquo;s future you are told.</li>
          <li><strong>A skill that has stopped</strong> &mdash; the one thing you are told. When a skill reaches its ceiling the debrief says so, once: plainly for a side skill, in full for their own, and once more when all five are done. The skill then reads &ldquo;peak&rdquo; on their card. Someone who turns out not to be worth their place can be let go for a coin, which frees it.</li>
          <li><strong>Training, in ranks</strong> &mdash; a rank is 100 points, so a session at the first level of the Training track is 40% of a rank. An agent&rsquo;s card says how many sessions it takes to their next rank, and the skill&rsquo;s ladder shows what one session adds, in a paler fill (1.76.0). While this dock&rsquo;s action is unused a session is free, and the Agents tab says so in a line at the top, as does What needs you; sending a team uses the same action.</li>
          <li><strong>Coins</strong> &mdash; a coin amount on a button, a pill or the header shows as the figure and a drawn void coin; sentences keep the word.</li>
          <li><strong>Faces</strong> &mdash; every agent has a drawn face (1.75.0), the same for as long as they are with you and the same as when they were a candidate: the look comes from their name. What they do shows as gear (a flight helmet for the pilots, a scope for a marksman, a hood for an infiltrator, and so on); chevrons show how far they are in their own skill, one from 4/10, two from 7/10 and three gold at the top; a candidate&rsquo;s rim is silver when they are experienced and gold when they are senior.</li>
          <li><strong>Ranks</strong> &mdash; the game&rsquo;s own ladders, with Elite I and Elite II above Elite. Elite III is not earned: it is bought for a coin, for one skill that has reached Elite II, once for each agent. Each skill shows its place out of 10 (0 at the bottom, 10 at Elite II) and a ladder of ten segments, the next one part-filled by the progress toward it; Elite III lights a gold eleventh, as 11/10. The rank&rsquo;s own name comes after, and hovering the ladder lists every rank on it.</li>
          <li><strong>The assessor</strong> &mdash; with the assessment track, a potential check reports each skill&rsquo;s ceiling as low, middling or high. Never a number.</li>
          <li><strong>Injuries</strong> &mdash; an agent under the job is likelier to be hurt, 15% for each rank they are under it, and less likely when over it. An injury lasts until the daily tick; the doctor ends it for a coin, and a medical track shortens it.</li>
          <li><strong>Mood</strong> &mdash; pleased, content or sour, on their card. The ambitious want work, the riskiest part of it most, and mind being left at the bay when a team goes without them; the ship-proud care what hull they are given and what state it is in; a failed mission, an injury or an arrest weighs most on the nervous. Good humour fades by itself; a grievance eases only once its cause stops, slowly for those who hold a grudge. A pleased agent works half a rank above themselves and a sour one a rank below (see form, in the lodging entry). Someone sour for long enough gives notice, which shows on their card, and goes their own way three bay actions later unless they come round.</li>
          <li><strong>Tenure</strong> &mdash; some are here for good, some for a set number of missions (80 to 250), some until they have peaked and a while after. Over their last ten missions they say so. Then they stand down, and what happens next is yours to settle: keep them on as the 07 (in reserve, off the roster, a coin a mission, fading without work), make them the bay&rsquo;s master (anyone ranked under them in their best skill works a rank higher in it), or let them walk, with a place on the wall. The master&rsquo;s role can also be given before then, for coins: see the entry on a full roster.</li>
          <li><strong>The crew&rsquo;s history</strong> &mdash; the Agents tab opens with the crew: how many teams have been sent, won and failed, who has been lost, and a row for every pair of agents that has worked together, with their missions together, how many were won and failed, and the last one. Someone who is gone stays in it. Each agent&rsquo;s card carries their own service record, newest first: when they joined, each mission with who they went with and how it ended, each ribbon, each time they were hurt or picked up, each rank gained and each skill that stopped. The last forty lines are kept.</li>
          <li><strong>Ribbons</strong> &mdash; earned from an agent&rsquo;s own record: a first win, ten, fifty and a hundred missions, a win against the odds, the riskiest part of a high-risk win, ten clean ways out in a row, three injuries survived, coming home after being held, reaching Elite, reaching their peak, and a mission done from the reserve. The first ribbon that carries a name gives them the one nickname they keep.</li>
        </ul>
      </>
    ),
  },

  // --- Station Dossier / Visit Tracking ---
  {
    category: 'Station Dossier',
    question: 'What is the arrival briefing on the Companion page?',
    answer: (
      <>
        <p>
          A card that appears on the Companion page once you target a station in the system you are
          in (the app reads the game&rsquo;s status file every five seconds), and stays current
          through the drop, the approach, the docking request, clearance or denial, the dock, and each
          time you open the market. It stands until you undock or jump. After you undock, a nav lock
          that still names the station you just left does not bring it back; a new target does, and so
          does dropping in there again.
          Everything on it is for the ship you are flying: its own hold, its free space and the pad it
          needs. It states facts and leaves the call to you.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Who runs it</strong> &mdash; the owner, its influence and which way it last moved, your standing, its state, and a &#9733; when it is one of your starred factions. A surface port names its owner on approach and a conflict names who holds a staked station; otherwise the owner is the one at your last dock, with its age. When the owner is in a conflict: one line with the opponent, the status and the score.</li>
          <li><strong>Buying here feeds &hellip;</strong> &mdash; a stacked meter of the tonnage you bought and the profit you sold in this system over the last 30 days, by the faction that ran the station at each dock, with this station&rsquo;s owner picked out. It is rebuilt at each start from every purchase and sale in your journals.</li>
          <li><strong>Not scored yet</strong> &mdash; what you bought, sold and completed per faction in this system since the last tick, and the day before against what that faction&rsquo;s influence read before and after the tick that scored it.</li>
          <li><strong>For the build</strong> &mdash; with a hauling session started: what this station stocks that the project still needs after the carrier and the hold, closest to done first, and the hold drawn as a bar with one fill of the free space.</li>
          <li><strong>Carry out</strong> &mdash; up to three commodities stocked here that a buyer in this system or within 50 ly pays at least 5,000 cr/t more for, ranked by profit for the load.</li>
          <li><strong>Wanted here</strong> &mdash; up to three things this station buys, each with the nearby source that fills the hold for most, at 1,000 cr/t or more.</li>
          <li><strong>Aboard</strong> &mdash; what is in the hold that is not for the build, priced here and at the best nearby buyer.</li>
          <li><strong>Flown</strong> &mdash; a line you have flown before carries the profit per tonne you made last time; other routes flown from this station in the last 60 days are listed under it.</li>
        </ul>
        <p className="mt-2">
          <strong>How a load is counted:</strong> the smallest of your hold, the seller&rsquo;s stock
          and the buyer&rsquo;s demand. A buyer or source good for less than a quarter of the hold is
          not listed. <strong>Which stations count:</strong> the same system or within 50 ly, a price
          no older than 30 days, and a pad your ship can use (pads on file, else stations of the same
          type, else a hull of that size having docked there; an unknown pad rules a station out only
          for a ship that needs a large one). Fleet carriers, construction docks and colonisation
          ships never count; as buyers neither do on-foot settlements, goal markets or a demand of
          999,999.
        </p>
        <p className="mt-2">
          <strong>Whose prices:</strong> every price carries its age and its source, your own market
          read or another pilot&rsquo;s upload. The exe keeps the latest price list other
          pilots&rsquo; tools upload for stations within 100 ly of you, for a week
          (<code>eddn-markets.json</code>), and quotes whichever is newer. Until you open the market
          at the station itself, its own lines come from your last read or the last upload.
        </p>
        <p className="mt-2">
          The pads are drawn only when they matter: no pad takes your ship, or exactly one does. A
          station your ship cannot dock at shows the pads and who runs it, and no trade lines. Fleet
          carriers and construction sites are not briefed. The in-game overlay is unchanged.
        </p>
      </>
    ),
  },
  {
    category: 'Station Dossier',
    question: 'How do I log whether a place is in the light or the dark?',
    answer: (
      <>
        <p>
          On the 2nd Screen (1.95.0). Whenever the game gives your position on a body, on the ground or
          flying below 5 km, a card shows two buttons: <strong>Light</strong> and <strong>Dark</strong>. A
          tap keeps the time, the body and your position from the game&rsquo;s status file. Nothing is
          typed, no screenshot is read, nothing is sent anywhere and it costs nothing.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>What the app works out</strong> &mdash; the journal&rsquo;s scans say how long a body takes to turn and how long each orbit above it takes. They do not say which way it faced at any moment, which way round the game counts longitude, which star lights the ground, or where in its year the body is, and none of that is assumed. The app lists every way the light could move over the body, sets your marks against each, and keeps the ways that fit.</li>
          <li><strong>A place, never a body</strong> &mdash; one side of a body is lit while the other is dark, so two installations on the same body can be one in the light and one in the dark at the same moment. Every answer is for one place. The card heads its buttons &ldquo;Light or dark here&rdquo; with the name of the place you are at and the body it is on, or &ldquo;your position on&rdquo; that body when you are away from every place on file (1.97.1). Marks made at other places on the body are not answers for where you are: they narrow how the light moves over the whole body, which is why the card counts them.</li>
          <li><strong>What it says</strong> &mdash; light or dark at a place only when every way that is left agrees, with the window in which it next changes: &ldquo;Dark &middot; light between Wed, Dec 16 19:10 and Thu, Dec 17 03:40&rdquo;. Otherwise it says it is not known, and shows what you last marked there.</li>
          <li><strong>Where it shows</strong> &mdash; on the card, for where you are; behind &ldquo;places&rdquo; on the card, for the surface places of the system you are in that are on a body with a mark; and as one line on the arrival briefing, beside the gravity, when the station you are coming in to is on a body.</li>
          <li><strong>What narrows it most</strong> &mdash; a light mark and a dark mark at one place, both made on the ground, some minutes to a few hours apart. That is a sunset or a sunrise caught, and it fixes the cycle there. Marks at two places well apart on the body say which way round the light runs, which the estimate for any other place needs. Marks near the equator and far from it, between them, teach the season: far from the equator the hour of sunset turns on it. One mark alone says nothing of later.</li>
          <li><strong>What does not count as a sunset caught</strong> &mdash; two marks so close together that the sun has moved less than half a degree in height between them, and two marks of which one was made from up high: from there the sun is seen over ground that is already dark. Each still counts for what it says alone.</li>
          <li><strong>A body that keeps one face to its star</strong> &mdash; the light there may never move. That stays open until one place on the body has been marked both light and dark from the ground; from then on the light is taken to move. Any light mark and any dark mark at that place count, whatever was marked there between the two (1.97.1: before, a mark made from up high between them hid it). This is a choice of the app&rsquo;s, not arithmetic: on a tilted body lit by the star it faces, that star nods in the sky, and a place on the very edge of the dark is light and dark by turns under a light that goes nowhere. So the choice is undone when your marks fit a light that never moves plainly better (by more than one mark, and more than a tenth of them: a starting figure). Where the light never moves and the star does not nod, a place is what you marked it.</li>
          <li><strong>Slack</strong> &mdash; a place is called light only with the sun at least 2&deg; clear of the level horizon, and dark only with it 2&deg; under: a starting figure. The slack is wider for a star close enough to look large and for a mark made from above the ground. Near a pole of a tilted body nothing is called until the marks have settled the season.</li>
          <li><strong>Undo, and a slip of the finger</strong> &mdash; undo is beside the mark on the card, for an hour. The other button within two minutes at the same place takes the first tap&rsquo;s place, and the card says &ldquo;in place of&rdquo;: left as two marks they would read as the light changing between them. Two minutes is a starting figure. A mark that cannot be true together with the newer ones is left out of the estimate and counted on the card.</li>
          <li><strong>What it needs</strong> &mdash; a scan of the body in your journal, and of each thing it circles up to a star. For a body in a pair, the pair&rsquo;s shared centre is scanned along with either of the two. The card says which is missing; marks are kept either way.</li>
          <li><strong>Where it is kept</strong> &mdash; your marks, in <code>daylight-marks.json</code> beside the app. How bodies turn and where surface places are is read from the journal at each start and kept nowhere.</li>
        </ul>
        <p className="mt-2">
          Times are your device&rsquo;s own clock. The app cannot see the sky: an estimate rests on your
          marks, and a mark tapped the wrong way misleads it until you undo it. Not known, and not assumed:
          whether the game lights a moon from the star it circles or from a brighter one further out. The
          marks decide. The app takes one star to light a body: were the game to light a moon from two at
          once, marks on the side facing the nearer one would not fit, and would be counted as left out.
        </p>
      </>
    ),
  },
  {
    category: 'Station Dossier',
    question: 'What is the dock welcome overlay? When does it fire?',
    answer: (
      <>
        <p>
          On DockingGranted (during approach &mdash; not after touchdown), the
          overlay fires a personal welcome for the station. It shows:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li>The visit number you&rsquo;re about to complete (e.g. &ldquo;180th visit&rdquo;)</li>
          <li>A rank badge when the station is in your top 20 most-visited (&ldquo;#3 most-visited&rdquo;)</li>
          <li>How long you&rsquo;ve been visiting this station (&ldquo;4 months of history&rdquo;)</li>
          <li>Faction-change alert if the controlling faction changed since your last visit</li>
          <li>Current faction state &mdash; Boom / Bust / War / Expansion / Election etc.</li>
          <li>Milestone bursts at 10, 25, 50, 100, 250, 500 visits</li>
          <li>Month and year anniversaries of your first dock</li>
        </ul>
        <p className="mt-2"><strong>v1.4.0 added a second info banner</strong> on actual Docked event:</p>
        <ul className="list-disc ml-5 mt-1 space-y-1">
          <li><strong>Economy</strong> &mdash; e.g. <code>🏭 Industrial</code> or <code>🔥 Refinery · 💻 High Tech (mixed)</code> if the station has a strongly mixed economy</li>
          <li><strong>Noteworthy services</strong> &mdash; Cartographics, Interstellar Factors, Tech Broker, Material Trader (with type derived from system economy: Raw / Manufactured / Encoded), Black Market</li>
          <li><strong>&ldquo;Established by you on…&rdquo;</strong> &mdash; for any station that matches a completed colonization project, shows the establishment date and how long ago</li>
        </ul>
        <p className="mt-2">
          Fleet carriers, colonisation ships, Trailblazer NPCs, and construction
          sites are excluded &mdash; they&rsquo;re not &ldquo;places&rdquo; for
          dossier purposes.
        </p>
      </>
    ),
  },
  {
    category: 'Station Dossier',
    question: 'Why does the visit count sometimes look wrong?',
    answer: (
      <>
        <p>
          Visit count is keyed by MarketID. Frontier reuses the same MarketID
          across a station&rsquo;s full lifecycle: construction depot &rarr;
          colonisation ship &rarr; finished station. So your &ldquo;180 docks at
          Ma Gateway&rdquo; count includes every dock at that MarketID, including
          the ones that happened while it was still called &ldquo;Planetary
          Construction Site: Vidal Cultivations&rdquo;.
        </p>
        <p className="mt-2">
          The station name shown is always the most recent one &mdash; if you
          renamed a station, or the construction site completed and became a
          real station, the dossier updates to the new name automatically after
          the next Sync All.
        </p>
      </>
    ),
  },

  // --- Target Alerts / Position ---
  {
    category: 'Target Alerts & Position',
    question: 'How does the Companion target alert work?',
    answer: (
      <>
        <p>
          When you target a system in the galaxy map (FSDTarget event), the
          Companion page banner updates with:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Star type</strong> &mdash; the primary star&rsquo;s friendly name (e.g. &ldquo;Red Dwarf (M)&rdquo;), from the FSDTarget star class</li>
          <li><strong>Mass code &amp; colonization outlook</strong> &mdash; see below; works even for systems Spansh has never seen</li>
          <li><strong>Visited</strong> &mdash; whether you&rsquo;ve jumped to this system before (from knownSystems)</li>
          <li><strong>Spansh</strong> &mdash; whether Spansh has body data for it (body count shown if yes)</li>
          <li><strong>Score / stars</strong> &mdash; the cached scouting score and star count if you&rsquo;ve scored it before</li>
          <li><strong>Colonised</strong> &mdash; if the system is flagged as colonised</li>
          <li><strong>Body string</strong> &mdash; highlights from the scoring run if available</li>
        </ul>
        <p className="mt-2">
          <strong>Mass code &amp; colonization outlook.</strong> Procedural system
          names carry a single letter (a&ndash;h, the &ldquo;mass code&rdquo;) just
          after the boxel block &mdash; e.g. Col&nbsp;173&nbsp;Sector&nbsp;AX-J&nbsp;
          <em>d</em>9-52. It tracks total system mass (a&nbsp;=&nbsp;lightest,
          h&nbsp;=&nbsp;heaviest), and analysis of ~1.4M Spansh systems shows it
          tracks colonization value too: body count, landable count, and
          interesting (non-icy) atmospheres all climb a&rarr;d, peaking around
          code&nbsp;d and falling at&nbsp;e (hot massive stars). Combined with the
          primary star class, the banner gives a per-jump outlook
          (&ldquo;body-rich&rdquo; &rarr; &ldquo;skip&rdquo;) so you can judge an
          unexplored target from its name alone &mdash; a brown-dwarf primary at
          code&nbsp;a is a likely lone iceball; a code&nbsp;c&ndash;d system with an
          F/G/K/A primary is the sweet spot. The banner also shows
          name-derived <strong>odds</strong> for that signature, measured across
          ~1.4M systems: the chance of a non-icy atmosphere body, of a ringed
          brown dwarf, and of an oxygen world (as a multiple of the galaxy
          baseline). These tilt the odds &mdash; the rare jackpots (oxygen
          worlds) stay a confirm-on-arrival roll even in the best buckets.
        </p>
        <p className="mt-2">
          Route plotted via NavRoute? The banner summarises the whole route
          (hop count, destination, how many stops you&rsquo;ve visited, how many
          Spansh has).
        </p>
      </>
    ),
  },
  {
    category: 'Target Alerts & Position',
    question: 'What does the &ldquo;via&rdquo; tag next to Current System mean?',
    answer: (
      <>
        <p>
          Every time your location is updated, it&rsquo;s tagged with how the
          app figured it out:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><code>FSDJump</code> &mdash; supercruise jump to the system</li>
          <li><code>CarrierJump</code> &mdash; fleet carrier jump</li>
          <li><code>Location</code> &mdash; on game load / spawn</li>
          <li><code>Docked</code> &mdash; self-heal from a dock event</li>
          <li><code>SupercruiseExit</code> &mdash; self-heal from supercruise drop</li>
          <li><code>Journal Read</code> &mdash; manual System View &ldquo;Check journal&rdquo; button</li>
          <li><code>Server</code> &mdash; SSE update from another device</li>
        </ul>
        <p className="mt-2">
          This is diagnostic. If you see an old source and a recent timestamp,
          something unusual is going on &mdash; useful evidence when reporting
          issues.
        </p>
      </>
    ),
  },
  {
    category: 'Target Alerts & Position',
    question: 'What is the NPC threat alert?',
    answer: (
      <>
        <p>
          When a pirate or interdictor NPC sends threatening chatter (events
          matching <code>$Pirate_*</code>, <code>$InterdictorNPC_*</code>, or
          known attack/demand phrases), the app fires:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li>A red overlay message in-game (10 second TTL)</li>
          <li>A flashing red banner at the top of the Companion page (auto-dismiss after 15s)</li>
          <li>A feed entry with 🚨 icon</li>
        </ul>
      </>
    ),
  },

  // --- Co-pilot ---
  {
    category: 'Co-pilot',
    question: 'Why is my co-pilot (Tycho/Wren/K2) quiet, or only using canned lines?',
    answer: (
      <>
        <p>
          Co-pilot lines come from two paths: a <strong>curated canned pool</strong> (instant,
          free, always available) and <strong>live generation</strong> via the local{' '}
          <code>claude</code> CLI on the host PC, which requires a logged-in Claude
          subscription there. If live generation fails for any reason — CLI missing, login
          expired, timeout — the canned pool speaks instead, so a moment is never dead air.
        </p>
        <p className="mt-2">
          If lines feel canned-only, check the exe&rsquo;s terminal: it logs which path each
          line took (&ldquo;live failed — canned fallback spoke&rdquo; means live is down).
          An auth failure is fixed by opening <code>claude</code> in a terminal on the host
          and logging back in. Network devices (iPads) hear whatever the host produces —
          the co-pilot runs server-side, so there is no per-device setup.
        </p>
      </>
    ),
  },

  {
    category: 'Co-pilot',
    question: 'Can the co-pilot use my Anthropic API credits, and what are station opinions?',
    answer: (
      <>
        <p>
          Yes. In Settings, set <strong>Live lines written by</strong> to <strong>Anthropic API</strong>, then
          create a file called <code>anthropic-key.txt</code> beside the exe with your API key on one line. The
          server alone reads it — it is never stored in <code>colony-data.json</code>, never sent to other
          devices and never logged; Settings only shows whether it was found. Each call is priced from the
          API&rsquo;s own usage figures into <code>copilot-spend.json</code>, and the co-pilot falls back to its
          canned lines once this month&rsquo;s cap (default $100) is reached.
        </p>
        <p className="mt-2">
          On the API the co-pilot also gives <strong>station opinions</strong>: when docking is granted, the
          active persona says what it thinks of the place, built only from what the app knows — pads, economy
          mix, owner and wars, the world under it, your history there, who else is docking right now. Every fact
          and number in the line is checked against that sheet before it is said; it is remembered, so the next
          visit builds on it, and a 👎 drops it. Each call sends that moment&rsquo;s prompt to Anthropic (and,
          when it reads a screenshot, a scaled copy of the shot); nothing else leaves this PC. It never pays
          twice for the same news: a moment whose facts it already spoke about in the last three hours stays
          quiet, or takes a free canned line.
        </p>
      </>
    ),
  },

  {
    category: 'Co-pilot',
    question: 'Does the co-pilot look at my screenshots?',
    answer: (
      <>
        <p>
          On the Anthropic API, yes: every F10 is read once. The shot gets a short factual description and
          Sights tags, kept on the photo and shown under it in the gallery viewer. A shot of the station
          services screen also keeps the station&rsquo;s representative &mdash; title, name and greeting &mdash; on
          that station, shown on its system page, but only when the screen names the station you are docked at.
        </p>
        <p className="mt-2">
          Every line it writes about a shot is spoken &mdash; a paid line is never thrown away &mdash; unless you
          are in a fight, in the ship or on foot. The only text the app changes is your commander name (to &ldquo;Commander&rdquo;), a
          carrier callsign (to the carrier&rsquo;s name) and a ship called &ldquo;she&rdquo;; the photo notes
          what was changed. A station screen whose representative it already knows gets a remark on something
          else, or nothing. Your commander name, credits and other players are never kept. Shots taken on the
          ground while you are surface mining are deposit records and are not read. A scaled copy of the shot
          goes to Anthropic; the original stays in Pictures. Turn it off with <strong>Co-pilot looks at your
          screenshots</strong> in Settings.
        </p>
      </>
    ),
  },

  {
    category: 'Co-pilot',
    question: 'Who are Wren, Tycho and K2?',
    answer: (
      <>
        <p>
          Three personas, one seat. Pick one in the Cockpit page or Settings; the others stay silent.
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Wren</strong> &mdash; human, on a headset mic. Deadpan, needles you as an equal, buries the number mid-sentence. Her voice runs through a comms filter because a human voice on a radio should.</li>
          <li><strong>Tycho</strong> &mdash; a machine plugged into the ship. Leads with the number, lands warm wit as the closer. Space teacher and GalNet reader; his humour and honesty are dials in Settings.</li>
          <li><strong>K2</strong> &mdash; a reprogrammed security droid. Verdict first, then the number as evidence. Dry, no processing on the voice.</li>
        </ul>
        <p className="mt-2">
          They speak in the first person, only about what the journal actually shows, and never name each other. They recommend; they do not give orders, and they are nobody&rsquo;s yes-man.
        </p>
      </>
    ),
  },
  {
    category: 'Co-pilot',
    question: 'What does the co-pilot react to?',
    answer: (
      <>
        <p>Journal and Status events, weighted by how much they matter right now (a salience arbiter decides what is worth interrupting for):</p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li>Docking and launching &mdash; including the auto-dock handoff, where you are, how often you have been here, what is distinctive about the place.</li>
          <li>Jumps and arrivals &mdash; the system&rsquo;s state, a faction shift or population jump since last time, oxygen or ammonia on the body you are approaching.</li>
          <li>Damage, in four tiers by hull, with escalation; low fuel; carrier fuel below 300 tritium; supercruise overcharge and assist.</li>
          <li>Mining &mdash; ring drops, hotspots, streaks and records; surface tonnes speak through their own overlay line, not the co-pilot.</li>
          <li>Your hired crew, your tenure together, the ship you are in (a single-seat hull exiles the persona to the cargo hold), and what the radar hears within 50 ly.</li>
          <li>Colony Watch &mdash; on login, what changed within 15 ly of each of your colonies while you were away, including someone else&rsquo;s construction sites.</li>
        </ul>
        <p className="mt-2">
          <strong>In a fight it says nothing.</strong> In the ship, combat music holds every line until the music
          ends. On foot (1.93.1), where the journal has no such music on file to go by, being shot at or making a
          kill holds every line for two minutes after the latest one, and the hold ends at once when you are back
          aboard. A kill that pays no bounty writes nothing to the journal, so a long lull inside a raid can let a
          line through.
        </p>
        <p className="mt-2">
          <strong>On foot</strong> (1.93.1) it takes the app&rsquo;s own on-foot log as the answer to where you are,
          including a session that starts on foot. Its quiet-moment lines are written for the cockpit, so it keeps
          them to itself until you are back aboard, and a shot at you is not reported as hull damage: only the
          game&rsquo;s own hull-damage line is. Driving the SRV is as it was.
        </p>
        <p className="mt-2">
          Chattiness is a slider (Chatty / Normal / Quiet). &ldquo;What&rsquo;s on your mind?&rdquo; and &ldquo;What&rsquo;s the news?&rdquo; ask on demand.
        </p>
      </>
    ),
  },
  {
    category: 'Co-pilot',
    question: 'Why does the co-pilot only talk about hauling sometimes?',
    answer: (
      <>
        <p>
          Because hauling talk is tied to the <strong>Start Session</strong> button, not to a guess. With a session active, dock lines say the next action &mdash; buy here, load off the carrier &mdash; and never the remaining total. With no session, the same dock is fair game for flavour: the economy, the station, the faction, a black market. Two registers, one explicit switch.
        </p>
        <p className="mt-2">
          Construction and lead chatter from the radar is voiced only within 50 ly; anything farther stays on the Radar page.
        </p>
      </>
    ),
  },
  {
    category: 'Co-pilot',
    question: 'How does the voice work, and why does Wren sound like a radio?',
    answer: (
      <>
        <p>
          Voice is off by default; toggle it in the Cockpit header or Settings. Lines are synthesised on the host PC with Windows speech (SAPI) into audio the browser plays through Web Audio, so every device &mdash; iPad included &mdash; hears the same thing.
        </p>
        <p className="mt-2">
          The fiction decides the signal path. Wren is a person on a mic, so her voice goes through a comms filter (band-limited, gritty, a little hiss). Tycho and K2 are software plugged into the ship, so they are dry: no processing, separated by pitch alone. Each persona&rsquo;s delivery contour follows its writing rule &mdash; Wren rises into the payoff she buries, K2 falls away from the verdict he leads with.
        </p>
      </>
    ),
  },
  {
    category: 'Co-pilot',
    question: 'What do the 👍 / 👎 buttons do?',
    answer: (
      <>
        <p>
          Every line the co-pilot speaks is logged. Rating it feeds two things: the reasons behind a 👎 (wrong facts, off-character, repetitive) are how the prompts get fixed, and 👍&rsquo;d live lines can be promoted into the free canned corpus &mdash; templatised from their logged inputs, so a good line about one station generalises to the next. A tap costs nothing and is the only way the corpus improves.
        </p>
        <p className="mt-2">
          The Cockpit page lists the last 50 lines the co-pilot said, read from its own record when the page opens (1.96.0): the newest in the seat with the time it was said, the rest under it in a scrolling list, newest first, each with its time. So a line you heard while another page was open, or before a reload, is there to rate. Click a line to rate it or leave a note; one you have rated shows its thumb.
        </p>
      </>
    ),
  },

  // --- Sell Cargo ---
  {
    category: 'Sell Cargo',
    question: 'What does the Sell Cargo page show, and where do its prices come from?',
    answer: (
      <>
        <p>
          Your ship&rsquo;s hold (Cargo.json) and your carrier&rsquo;s goods at the top, then one row per commodity with three prices, each with a place: <strong>here</strong> is what the station you are docked at pays, from its own snapshot; <strong>local</strong> is the best buyer within the range you pick (20 / 50 / 100 / 500 ly); <strong>galaxy</strong> is the best within one carrier jump, or the overall top of book when that beats it, with its distance. Every cell shows tonnes &times; price, and the footer totals a <em>sell everything</em> per column. Green marks the best of the three on each line.
        </p>
        <p className="mt-2">
          Two sources feed it. <strong>Your own market records</strong> &mdash; every station whose commodities screen you have opened in the last 30 days &mdash; which is how the domain&rsquo;s stations show up whether or not anyone uploads them; a row marked <em>only in your records</em> is one Ardent has never heard of. And <strong>Ardent</strong> (EDDN-fed, live listings, carriers excluded), the same source as the Sources page. Your record beats Ardent&rsquo;s when it is newer. Search any of 335 commodities to price one you do not hold, and give it a tonnage so the value column works.
        </p>
      </>
    ),
  },
  {
    category: 'Sell Cargo',
    question: 'Why is a buyer I can see on Inara missing, and why does Colonia never appear?',
    answer: (
      <>
        <p>
          Two rules. A buyer&rsquo;s <strong>demand must cover your load</strong> &mdash; a station wanting 5 t at a huge price cannot take 44 t, so it is skipped rather than shown. And <strong>anything beyond 10,000 ly of you is not your galaxy</strong>: Colonia&rsquo;s outposts post the top price on every board and are 22,000 ly from the bubble, so they are ignored for the top of book and for the daily history sample alike. (From Colonia, the rule ignores the bubble instead.)
        </p>
        <p className="mt-2">Ardent&rsquo;s live listings do know the 2026 surface commodities; its summary report does not, which is why the page never uses it. A buyer showing demand of 999,999 is a <strong>Community Goal</strong> market &mdash; real, generous, and gone when the goal ends &mdash; and is tagged <em>community goal &middot; limited time</em> rather than shown with a demand figure.</p>
      </>
    ),
  },
  {
    category: 'Sell Cargo',
    question: 'What is the sparkline under a commodity, and what is Trade nearby?',
    answer: (
      <>
        <p>
          <strong>Price history</strong>, recorded from 4 September 2026 because nobody else keeps one: every market you open (only when a price moved or the day changed), a daily galaxy-wide sample from Ardent&rsquo;s buyers for the surface commodities and anything you hold or searched, and your own sales from the last year of journals. Tap the commodity name for the twelve-month chart: galactic average, your best market, the galaxy top and median, and what you sold at. A year is kept; older lines are pruned on load. The question &ldquo;is 240k an aberration?&rdquo; has an answer after a few weeks of it.
        </p>
        <p className="mt-2">
          <strong>Trade nearby</strong> pairs the lowest buy (stock for a load) with the highest sell (demand for a load) within the same range, per commodity, from Ardent&rsquo;s per-system boards for the populated systems you know plus your own records, and ranks them by profit per load of the ship you are in. Read the freshness on both legs before you fly it &mdash; a stale leg is how arbitrage goes wrong.
        </p>
      </>
    ),
  },
  {
    category: 'Fleet Carrier',
    question: 'How does the app know what is on my carrier now, and what does &ldquo;not itemised&rdquo; mean?',
    answer: (
      <>
        <p>
          A transaction ledger. The journal records every move <em>you</em> make at your own carrier &mdash; a CargoTransfer while docked at it, a buy or sell against its market, tritium to the tank &mdash; and the app replays all of it from the day you bought the carrier, then keeps it current. For anything nobody else can touch (mined ore, goods with no trade order) that is exact to the tonne.
        </p>
        <p className="mt-2">
          What the journal never sees is other players trading against your orders: a visitor filling a buy order or buying from a sell order writes nothing. So the carrier&rsquo;s own market read is taken as the truth for what is on a sell order (the correction shows in the transactions as <em>reconciled</em>), and CarrierStats &mdash; written every time you dock at the carrier or it jumps &mdash; is the total everything must add up to. <strong>Not itemised</strong> is the difference: tonnes the game says are aboard that no transaction or order accounts for, typically goods that arrived through buy orders. Dock at the carrier and open its market to bring the sell orders back in line.
        </p>
        <p className="mt-2">
          Anything that was ever on a sell order and has not been anchored by a market read is <strong>named, not counted</strong>, because a visitor could have taken any of it. <strong>Set a baseline</strong> on the Fleet Carrier page: type the tonnes from the carrier&rsquo;s inventory screen (or tap <em>none</em>), and it is recorded as a dated transaction that anchors the commodity from then on.
        </p>
      </>
    ),
  },

  // --- Asteroid Mining ---
  {
    category: 'Asteroid Mining',
    question: 'What does the Asteroid Mining page and its overlay actually tell me?',
    answer: (
      <>
        <p>
          Four things, all measured. <strong>Is this rock worth it</strong> &mdash; an expected credit total, not a material list: the prospector&rsquo;s proportions become tonnes through a per-material yield table calibrated from your own log, and tonnes become credits at the best live non-carrier buyer within 500 ly (Ardent) or your own visited-market average. &ldquo;Worth it&rdquo; is the median rock of the ring you are in, from your own history, never a fixed number. <strong>Is it one I am hunting</strong> &mdash; target hits (yours, and anything a live mission demands) fire regardless of value. <strong>Has collection stopped</strong> &mdash; stated as facts (elapsed silence, limpets, last collector launch), never a guessed cause. <strong>Am I about to run out of hold</strong> &mdash; on effective ore space.
        </p>
        <p className="mt-2">
          The page adds what the cockpit cannot: live missions with their real Cr/t and deadline, rings ranked for your current targets, the target and ignore sets edited on the rocks themselves, the prospected-rock log with measured rate per ring, and trophies and streaks. Hotspots are attributed from the nav lock; rings are indexed from your own DSS scans. Anything refined while you are in the SRV belongs to Surface Mining, not here.
        </p>
      </>
    ),
  },

  // --- Materials ---
  {
    category: 'Materials',
    question: 'What is the Materials page?',
    answer: (
      <>
        <p>
          Your engineering material inventory, from the journal&rsquo;s Materials snapshot and the pickup events after it (run <strong>Sync All from Journal</strong> once to seed it). Four tabs: <strong>inventory</strong> by category with grade and cap, <strong>trade</strong> with material-trader yields including cross-line trades, <strong>engineering</strong> with blueprints and how many grades your stock covers, and <strong>colony bodies</strong>, which lists every body in your colony systems that carries a raw material, with its share of the surface mix from your own scans (Spansh&rsquo;s figure only where you have no scan), nearest to your current system first, with a switch for richest first. The surface-mining overlay uses the same grades and caps to say how much room you have for what a deposit or a brain-tree grove drops.
        </p>
      </>
    ),
  },

  // --- Architect's Domain ---
  {
    category: "Architect's Domain",
    question: 'What are the Domain Records, and where do Notable Surface finds come from?',
    answer: (
      <>
        <p>
          Records are facts about ground you hold, never about what you chose to pull: <strong>Most Mining Signals</strong> (the body with the most planetary mining signals, from a DSS or the count you typed from the map), <strong>Richest Signals</strong> (the body whose signals promise the most &mdash; each signal counted as its three highest-priced commodities, one deposit each), <strong>Highest Ground Reached</strong> (on foot, landed or in the SRV; jumps filtered out) and <strong>Most Hotspots</strong> (the DSS-mapped ring with the most hotspots, from your own scans).
        </p>
        <p className="mt-2">
          <strong>Notable Surface</strong> lists brain trees on domain bodies from two sources: the flag you set by hand on the System Bodies tab, and the groves on the Surface Mining page &mdash; a <em>grove here</em> pin or a Codex entry &mdash; with grove counts and harvested units.
        </p>
      </>
    ),
  },

  // --- Surface Mining ---
  {
    category: 'Surface Mining',
    question: 'How does the app count rigs, and how is a signal&rsquo;s expected value worked out?',
    answer: (
      <>
        <p>
          Rigs per deposit default to one; the app&rsquo;s estimate is the largest single collection at the deposit divided by what a full rig holds &mdash; <strong>12 t</strong> since Frontier&rsquo;s patch of 4 September 2026, 9 t before it, and each collection divides by the capacity in force at its own time. Pick a rig count on the deposit to confirm or correct the estimate; a count you set is never overwritten.
        </p>
        <p className="mt-2">
          A signal&rsquo;s expected value, on <em>rank by expected value</em> and the Domain page&rsquo;s Richest Signals, is the sum of its <strong>three</strong> highest-priced expected commodities, one tonne each &mdash; three because the Rhino&rsquo;s refinery holds three, so a six-commodity signal is worked as its best three. Prices are your best market this month within reach, else the galactic average.
        </p>
        <p className="mt-2">
          Logging out on a body and back in starts a new visit: the journal&rsquo;s Location event at login carries the position, so two evenings at one signal are two visits with two clocks, and <em>Where to go back</em> is not diluted by the night in between.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'What is the Surface Mining page, and how is it different from Asteroid Mining?',
    answer: (
      <>
        <p>
          Asteroid mining is rock-centric: a prospector fingerprint, a hotspot, a ring. Surface mining with the Rhino has no rock &mdash; it is a fixed <strong>deposit</strong> at a latitude and longitude on a body, found under a <strong>signal</strong> (the game&rsquo;s &ldquo;Planetary Mining Location Signal (N)&rdquo;), worked by rigs and emptied in bursts. So it has its own ledger and its own page, and the two never mix: the asteroid module ignores anything refined while you are in the SRV.
        </p>
        <p className="mt-2">The page is organised the way you navigate: <strong>bodies &rarr; signals &rarr; deposits</strong>. Tap a signal row to see its deposits, photos, ratings and tags.</p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'How does it know which signal I am at?',
    answer: (
      <>
        <p>
          Nav-lock the signal in the left panel before you drop. The lock puts the signal&rsquo;s own index into Status.json, and the drop from supercruise is recorded against it &mdash; the same way ring hotspots are attributed. Everything you collect until the next drop belongs to that signal.
        </p>
        <p className="mt-2">
          Dropped without a lock, or moved without going back to supercruise? The hero shows a signal box: type the number and press <strong>Enter</strong> to say &ldquo;this visit is really Signal N&rdquo; (nothing else moves), or tap <strong>moved here</strong> to start a new visit from now. A move the app missed while the exe was closed is restored from the journal at the next launch.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'Why is a body listed under &ldquo;Needs a DSS&rdquo; when the system map shows its signal count?',
    answer: (
      <>
        <p>
          Because the journal only writes the count when you DSS the body (<code>SAASignalsFound</code>). The map shows server data the journal never carries &mdash; verified across every journal file on this machine: no other event ever mentions a planetary mining location. So type the number you can see into the card&rsquo;s <strong>signals</strong> box. A later DSS replaces it; retype it to correct it; leave it empty and press Enter to clear it. Icy bodies are greyed with ❄, since an ice ball is a skip by your own rule.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'How do I record what a signal holds without driving to it?',
    answer: (
      <>
        <p>
          From orbit, nav-lock a signal and the <strong>Targeting</strong> strip appears: type what the panel lists and press Enter, or open a signal row&rsquo;s <strong>edit</strong> mode and tap the chips &mdash; commodities this body and this system have already shown or given up. <strong>done</strong> closes it. A signal holds at most six commodities; at six the chips stop offering and the row says so.
        </p>
        <p className="mt-2">
          Anything you have already pulled at a signal counts as expected there and cannot be tagged again. A tag added by mistake gets a × in edit mode; pulled commodities are journal facts and have none. Retractions are append-only &mdash; the tag and the correction both stay in the history. Spelling is normalised to the price table&rsquo;s.
        </p>
        <p className="mt-2">
          <strong>Find</strong> chips above the bodies filter every signal in scope by what it holds; <strong>rank by expected value</strong> orders signals by the sum of galactic-average prices of their commodities, one deposit of each.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'What do F10 screenshots have to do with deposits?',
    answer: (
      <>
        <p>
          F10 is the only at-will journal event that carries your latitude and longitude, so a shot of the deposit panel is a position marker with the commodity, mineral amount and density in the picture. A surface shot is a <em>candidate</em> until you name what it is a deposit of &mdash; F10 is also the Sights key and how you show the co-pilot things, so an untagged shot is just a shot in the system&rsquo;s F10 roll. Name it from the signal&rsquo;s chips or type it, and it becomes a deposit.
        </p>
        <p className="mt-2">
          On promotion the gallery copy is re-encoded from a 31 MB BMP to a JPEG; the original in the game&rsquo;s screenshot folder is untouched. Deposit photos are utility images: they never appear in the system or installation galleries. Once a deposit is logged you can <strong>remove photo</strong> &mdash; the app&rsquo;s copy always, the original only if you tick it. The position, signal, commodity, amount and density stay.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'What are the landing and driving ratings?',
    answer: (
      <>
        <p>
          Your own scores, 1 easy to 5 brutal, inside a signal row. <strong>Landing</strong> is filed under the hull you are flying &mdash; read from the journal, never typed &mdash; with its landing-pad size, because a Caspian is not a Type-11. For a hull the ship table does not know, the page asks for the pad size once (S / M / L) and remembers it. <strong>Driving</strong> is per signal. Both show as chips on the row and on the &ldquo;Where to go back&rdquo; cards.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'Where do the prices come from, and why is something unpriced?',
    answer: (
      <>
        <p>
          A baked galactic-average table (an Ardent snapshot) that works offline, with the 2026 surface commodities added. Prices you tell the app override the snapshot; they reach the page, the overlay and the co-pilot from one table, and a test fails if the server copy drifts from it. &ldquo;Unpriced&rdquo; means neither the snapshot nor you have given a number yet.
        </p>
        <p className="mt-2">
          The overlay&rsquo;s per-tonne line carries only that tonne&rsquo;s facts (<code>⛏ Thortveitite +1t @ 130k · 12t this collection · Signal 7</code>); the visit total gets its own line when a collection ends, so a cheap tonne never reads as if it were worth the visit.
        </p>
      </>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'How are rates measured, and what can the game not tell the app?',
    answer: (
      <>
        <p>
          A <strong>collection</strong> is a burst of refined tonnes while in the SRV (a gap over a minute closes it). A <strong>visit</strong> runs from the drop to the last collection at that signal, giving t/h; visits to the same signal sum into credits per hour, which is what &ldquo;Where to go back&rdquo; ranks by. Deposits are collections within 300 m of each other for the same commodity.
        </p>
        <p className="mt-2">Verified against the journal, not assumed:</p>
        <ul className="list-disc ml-5 mt-1 space-y-1">
          <li>Rig deployment, rig progress and the 9/9 fill are HUD-only. Nothing is written to disk, so there is no per-rig cycle time.</li>
          <li>Mineral amount and density exist only on the HUD panel &mdash; you tag them from the photo.</li>
          <li>Position exists only in Status.json, which the game overwrites and never archives. Anything refined while the exe was closed is restored to the body and the signal, but has no coordinates.</li>
        </ul>
      </>
    ),
  },

  {
    category: 'Surface Mining',
    question: 'Can the app steer me to a deposit, or back to the ship?',
    answer: (
      <>
        <p>
          Yes. <strong>Steer here</strong> on any deposit, on a signal&rsquo;s recall spot, or <strong>back to the ship</strong> in the hero sets one compass target. From then on, every Status tick, you get distance, bearing and the turn against your heading &mdash; on the in-game overlay, in the hero, and in a large card on the Companion page for the iPad. Within 50 m it says you&rsquo;re there and clears.
        </p>
        <p className="mt-2">
          Each signal panel also has a <strong>map</strong>: local metres around the signal, north up &mdash; deposits sized by tonnage and coloured by commodity, the ship&rsquo;s landing spot, the <strong>recall spot</strong> (the tonnage-weighted point with the least total driving to your deposits &mdash; terrain is yours to judge on arrival), your live position and heading, and your drive as a grey line. The drive is recorded from now on while you are near the surface; the app cannot reconstruct earlier ones, because positions before this build exist only at events.
        </p>
      </>
    ),
  },

  // --- Radar & Threats ---
  {
    category: 'Radar & Threats',
    question: 'What does the co-pilot voice from the radar?',
    answer: (
      <>
        <p>
          The Radar page shows everything heard on EDDN within 200 ly. The co-pilot only <em>speaks</em> about what is close enough to act on: construction and lead pushes within 50 ly, and atmospheric leads only when the atmosphere is <strong>oxygen or ammonia on a non-icy body</strong>. A methane ice ball is still a lead on the page; it is not worth a sentence in the cockpit.
        </p>
      </>
    ),
  },
  {
    category: 'Radar & Threats',
    question: 'What is the Threats page?',
    answer: (
      <>
        <p>
          An encroachment watch on the systems you flagged as yours to lose. It watches a <strong>radius</strong>, not the system: colonisation spreads by claim hops of about 15 ly, so a 50 ly ring is roughly three hops of warning &mdash; enough to act on. Watching the target itself would only report the loss. Each entry shows whether Spansh knows the system at all.
        </p>
      </>
    ),
  },

  // --- Rewards ---
  {
    category: 'Rewards',
    question: 'What is the Reward Info page for?',
    answer: (
      <>
        <p>
          A mission board offers an item instead of credits and tells you nothing useful about it. The page states the three facts that decide it and stops:
        </p>
        <ul className="list-disc ml-5 mt-2 space-y-1">
          <li><strong>Is it worth more?</strong> Units × galactic average sell, against the credits you give up.</li>
          <li><strong>Is it unlock related?</strong> An engineer or tech-broker gate, and whether yours is already done &mdash; engineer progress is read from the journal.</li>
          <li><strong>Is it a colonisation commodity?</strong> Whether an active build needs it, and how much is outstanding.</li>
        </ul>
        <p className="mt-2">
          For a material, the only number that matters is room: <strong>Grade N · held/cap · room for X</strong>. Materials cannot be bought at any price and overflow is lost.
        </p>
        <p className="mt-2">
          It renders no verdict. The trade-off between cash, hold space and a hauling loop is yours and changes by the hour.
        </p>
      </>
    ),
  },
  {
    category: 'Rewards',
    question: 'Why is it a manual lookup? And what does the board actually show?',
    answer: (
      <>
        <p>
          The journal never sees the reward menu: <code>MissionAccepted</code> carries only the cash figure, and <code>MissionCompleted</code> records what you chose. The options exist only on screen, so this is a second-screen lookup.
        </p>
        <p className="mt-2">
          Read the board carefully: <strong>&ldquo;63 units / 49,856,676 CR&rdquo; means you receive both</strong>. The real cost of taking the item is the cash option minus that figure &mdash; usually small, which makes item rewards far better than they look.
        </p>
      </>
    ),
  },

  // --- APIs & External Services ---
  {
    category: 'APIs & External Services',
    question: 'What external APIs and services does this app use?',
    answer: (
      <>
        <p>The app connects to the following external services:</p>
        <ul className="list-disc ml-5 mt-2 space-y-2">
          <li>
            <strong>Spansh API</strong> (<code>spansh.co.uk/api</code>) &mdash;
            System and body data for scouting scores. Used for system lookups by
            name, fetching full system dumps (body details, ring types,
            atmosphere types), and auto-completing system names. Proxied through
            the local server to avoid CORS. Rate-limited to 1 request/second.
            <br />
            <span className="text-muted-foreground text-xs">
              Spansh does <strong>not</strong> provide live market/commodity data.
            </span>
          </li>
          <li>
            <strong>EDMCModernOverlay</strong> (TCP <code>127.0.0.1:5010</code>) &mdash;
            In-game overlay display. The app&rsquo;s server connects to the
            overlay&rsquo;s legacy TCP socket and sends JSON messages for rendering
            on top of the game window. Requires EDMC + the EDMCModernOverlay plugin.
          </li>
          <li>
            <strong>Elite Dangerous Journal Files</strong> (local filesystem) &mdash;
            All player activity data comes from journal files, Market.json, and
            Cargo.json written by the game. Read via the browser&rsquo;s File System
            Access API. No data is sent to any remote server.
          </li>
          <li>
            <strong>Ardent Insight API</strong> (<code>api.ardent-insight.com</code>) &mdash;
            Live market and commodity pricing data sourced from EDDN (Elite
            Dangerous Data Network). Provides commodity prices, station
            import/export listings, and supply/demand data. No authentication
            required, no enforced rate limits (but be respectful).
            <br />
            <span className="text-muted-foreground text-xs">
              Ardent excludes Fleet Carrier markets by default. Data freshness
              defaults to last 30 days. See{' '}
              <a
                href="https://ardent-insight.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                ardent-insight.com
              </a>{' '}
              and{' '}
              <a
                href="https://github.com/iaincollins/ardent-api"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                GitHub
              </a>.
            </span>
          </li>
        </ul>
        <p className="mt-2 text-muted-foreground text-xs">
          All API calls are made from the local server process and proxied to the
          browser. No authentication or API keys are required for Spansh or Ardent.
        </p>
      </>
    ),
  },

  // --- Network Access ---
  {
    category: 'Network Access',
    question: 'Can I access the app from my iPad, phone, or another PC?',
    answer: (
      <>
        <p>
          Yes! The app is accessible from any device on your local network. When
          the server starts, the console window shows a <strong>Network URL</strong>{' '}
          with an access token:
        </p>
        <pre className="mt-2 bg-muted rounded p-3 text-xs overflow-x-auto">
          Network URL (for other devices):{'\n'}
          http://yourpc:5173?token=a3f8c2e1d4b7...
        </pre>
        <p className="mt-2">
          Copy this full URL (including the <code>?token=</code> part) and open
          it on your other device. The token is required for security &mdash; it
          prevents unauthorized access on your network.
        </p>
        <p className="mt-2">
          <strong>All devices share the same data.</strong> Changes made on one
          device are saved to <code>colony-data.json</code> on the PC running
          the server. Refresh any other connected device to see updates.
        </p>
        <p className="mt-2 text-muted-foreground text-xs">
          <strong>Note:</strong> Journal reading happens on the server (the exe),
          not in the browser. Any device can trigger a sync or refresh &mdash;
          they all hit the same server endpoints. iPad, Surface, Firefox,
          Safari: full functionality.
        </p>
      </>
    ),
  },
  {
    category: 'Network Access',
    question: 'Where is my data stored?',
    answer: (
      <>
        <p>
          All app data is stored in <code>colony-data.json</code> in the same
          folder as the executable. This is a plain JSON file that you can back
          up, copy, or inspect. The token is stored in{' '}
          <code>colony-token.txt</code> alongside it.
        </p>
        <p className="mt-2">
          <strong>Previously</strong>, data was stored in the browser&rsquo;s
          IndexedDB (tied to a single browser). If you&rsquo;re upgrading from
          an older version, existing data is automatically migrated to the server
          file on first launch.
        </p>
      </>
    ),
  },

  {
    category: 'Network Access',
    question: 'What works on network devices vs. the host PC?',
    answer: (
      <>
        <p>
          The journal reader runs on the server (the exe), not in the browser.
          Every device &mdash; PC, iPad, Surface, phone &mdash; gets the same
          functionality. The only thing still tied to the gaming PC is the
          in-game overlay, because that&rsquo;s displayed on top of the game
          window itself.
        </p>
        <table className="mt-2 text-xs w-full">
          <thead>
            <tr className="border-b border-border">
              <th className="text-left py-1 pr-4">Feature</th>
              <th className="text-left py-1 pr-4">Host PC</th>
              <th className="text-left py-1">Network devices</th>
            </tr>
          </thead>
          <tbody className="text-muted-foreground">
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">View dashboard &amp; projects</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'}</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Expansion scouting &amp; scoring</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'}</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Colony chain planner</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'}</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Gallery &amp; image upload</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'} Take photos directly!</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Edit projects &amp; settings</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'}</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Journal sync &amp; live watcher</td>
              <td className="py-1 pr-4">{'\u2705'} (server)</td>
              <td className="py-1">{'\u2705'} (can trigger Sync All)</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">FC cargo refresh</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'} Refresh button on FC page</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Start/stop hauling sessions</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">{'\u2705'}</td>
            </tr>
            <tr className="border-b border-border/30">
              <td className="py-1 pr-4 text-foreground">Live position / jump / dock updates</td>
              <td className="py-1 pr-4">{'\u2705'} Live via SSE</td>
              <td className="py-1">{'\u2705'} Live via SSE</td>
            </tr>
            <tr>
              <td className="py-1 pr-4 text-foreground">In-game overlay</td>
              <td className="py-1 pr-4">{'\u2705'}</td>
              <td className="py-1">N/A (displays on game window)</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2 text-muted-foreground text-xs">
          Sync journals from the host PC first, then all devices see the
          resulting data (projects, scores, markets). Network devices are ideal
          for browsing data, managing projects, uploading photos, and using the
          planner while away from the PC.
        </p>
      </>
    ),
  },

  // --- Troubleshooting ---
  {
    category: 'Troubleshooting',
    question: 'I see "A listener indicated an asynchronous response" errors in the console',
    answer: (
      <p>
        This is a Chrome extension error, not from this app. It typically comes
        from other browser extensions (ad blockers, etc.) interfering with
        message channels. It is harmless and can be safely ignored.
      </p>
    ),
  },
  {
    category: 'Troubleshooting',
    question: 'The app is running but nothing appears when I sync',
    answer: (
      <>
        <p>Check these common issues:</p>
        <ol className="list-decimal ml-5 mt-2 space-y-1">
          <li>
            Make sure the journal folder exists at{' '}
            <code>C:\Users\YourName\Saved Games\Frontier Developments\Elite Dangerous</code>
            {' '}and contains files like <code>Journal.YYYY-MM-DDTHHMMSS.log</code>.
            If ED is installed to a non-standard location, set{' '}
            <code>ED_JOURNAL_DIR</code> env var before launching the exe.
          </li>
          <li>
            Check the exe terminal for a <code>[Watcher] Started — watching ...</code>
            {' '}line. If you see <code>Journal dir not found</code>, the path
            is wrong.
          </li>
          <li>
            Browser-wise, any modern browser works &mdash; Chrome, Edge, Firefox,
            Safari, iPad Safari all support the full app. Journal reading is
            server-side.
          </li>
          <li>
            Port 5173 must be free. If something else is using it, stop that
            service or change <code>PORT</code> env var before launching.
          </li>
        </ol>
      </>
    ),
  },
  {
    category: 'Troubleshooting',
    question: 'Can I back up or transfer my data?',
    answer: (
      <p>
        Yes. Go to Settings and use <strong>Export Backup</strong> to save all
        your data (projects, systems, installations, settings) as a JSON file.
        Use <strong>Import Backup</strong> on another machine or browser to
        restore it. You can also directly copy the <code>colony-data.json</code>{' '}
        file from the server folder. Gallery images are stored separately and
        are not included in either backup method.
      </p>
    ),
  },
  {
    category: 'Sell Cargo',
    question: 'What is Sell at\u2026, and what do the green, amber and red mean?',
    answer: (
      <>
        <p>
          Type a system and every commodity you hold is priced at its best-paying station there, from Ardent&rsquo;s full listing for the system plus your own snapshot if you docked. One comparison decides the colour: the share of the <strong>best buyer known</strong> anywhere. Green, 85% or better &mdash; sell here. Amber, 70 to 85% &mdash; close call. Red, under 70% &mdash; take it elsewhere. The summary line above the table names the three groups, and the &times;mean figure under each price is a fact, not a colour.
        </p>
        <p className="mt-2">
          &ldquo;Best there&rdquo; is per commodity, so the stations differ down the column. If you will dock at one station only, read the station name on each line before you sell.
        </p>
      </>
    ),
  },
  {
    category: 'Sell Cargo',
    question: 'Why did the page show a buyer in another system when a better one was in the system I was in?',
    answer: (
      <p>
        Ardent&rsquo;s nearby listings never include the system you ask from (a thousand rows at 50 ly, none at distance zero), and until 1.58.1 the Local and Galaxy columns were built from those lists alone. The system&rsquo;s own listing now joins the within-range candidates at distance zero, so a buyer next door shows in both columns. Sell at&hellip; always asked for the system&rsquo;s own listing, which is why it disagreed with the main table.
      </p>
    ),
  },
  {
    category: 'Sell Cargo',
    question: 'How does the app know a station is a community-goal market, and why are goal prices ignored when valuing rigs and rocks?',
    answer: (
      <p>
        From the journal: the latest <code>CommunityGoal</code> event lists every current goal with its system, market and expiry, and the app keeps the ones still ahead. It used to read a demand of 999,999 as a goal &mdash; but big stations post far larger demand for ordinary goods, so the tag spread across half the page. A goal market is a real buyer, and the Sell page shows it as one, tagged; but its 8&times; is gone when the goal ends, so &ldquo;your best market&rdquo;, the visited-markets average, the galaxy&rsquo;s best buyer and the daily history sample all skip goal markets when valuing surface rigs and asteroid rocks.
      </p>
    ),
  },
  {
    category: 'Sell Cargo',
    question: 'Why does the page appear at once now, with some prices marked as still checking Ardent?',
    answer: (
      <p>
        The first paint uses your own market records and whatever Ardent answered in the last hour; the rest is looked up in the background (three at a time, one nearby call per commodity, a carrier jump out) and the page refreshes itself when the full plan lands. Changing the range no longer refetches anything. Before this, a full carrier of 43 commodities meant a four-minute blank page.
      </p>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'What does Covered shade on the signal map?',
    answer: (
      <p>
        The ground the Rhino&rsquo;s mineral scanner has swept: the drive, drawn as a stroke 2 km either side (the scanner&rsquo;s reach), this visit in blue and earlier evenings in grey. Unshaded ground inside the rings is a gap you have not scanned. The track holds SRV and on-foot samples only &mdash; an approach glide in the ship is never a drive &mdash; and every sample within a site&rsquo;s 5 km radius is kept whatever its age, so gaps read across evenings.
      </p>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'How do I narrow My systems to one colony?',
    answer: (
      <p>
        With <strong>My systems</strong> selected, a row of chips appears: <strong>all</strong>, then one per colony with surface data, each with its count of bodies carrying signals, the current system first. Pick one and the bodies list, Needs a DSS, the find-by-commodity chips, visits and materials narrow to it. The pick is remembered per browser; <strong>all</strong> or the current-system chip clears it.
      </p>
    ),
  },
  {
    category: 'Surface Mining',
    question: 'Tonnes refined right after a transfer showed up as a deposit at the ship. Why?',
    answer: (
      <p>
        A full hold cannot take the refinery&rsquo;s finished bins, so they wait; the moment a transfer empties the hold they drop in, a second or two later, with the Rhino parked at the ship. Live, that opened a fresh collection at the ship&rsquo;s position. Since 1.58.0 a collection that opens within ten seconds of a transfer takes the position of the latest earlier collection of the same commodity on that body &mdash; the rig those tonnes came from. The correction is made when the ledger is read, so history is repaired too.
      </p>
    ),
  },
  {
    category: 'Co-pilot',
    question: 'What does the co-pilot say on the surface, and how does it know I recalled the ship?',
    answer: (
      <>
        <p>
          Canned lines only, so nothing arrives a minute late: an arrival line keyed by the driving band you rated the signal (never the number), the hold filling with the ship near or far (it never promises to move it), the ship going up on its own, a nudge after a while on site for the most valuable commodity logged there, and stepping out on foot keyed by the body&rsquo;s scanned temperature. It is silent while combat music plays.
        </p>
        <p className="mt-2">
          There is no journal event for a recall, but the game tells on itself: the moment the ship&rsquo;s AI takes over it re-emits <code>SAASignalsFound</code> for every mapped body in range, while you are sitting in an SRV or standing on the surface where the scanner cannot fire. A Liftoff inside five seconds of that burst means the ship is leaving; nothing means it is coming, about thirty seconds out. That is the &ldquo;on my way&rdquo; line.
        </p>
      </>
    ),
  },
  {
    category: 'Map',
    question: 'What is the Populated layer, and where does it come from?',
    answer: (
      <p>
        Every populated system across 700 ly of HIP 47126 and 500 ly of Praea Euq AT-U d2-47, in three population bands. It is seeded from the Spansh galaxy dump &mdash; <code>scripts/extract-populated-galaxy.mjs</code> pulls every populated system out of the dump once, then <code>scripts/gen-populated-systems.mjs</code> keeps only the two bubbles (the regional dumps cannot feed it: their 700 ly sphere is centred 103 ly from HIP 47126 and misses the Sol side of the bubble) &mdash; and kept current from the journal stream: every FSDJump, Location or CarrierJump with a population, from EDDN or your own journal, updates <code>populated-systems.json</code> beside the exe. EDDN is a push stream the app already subscribes to, so this costs no extra requests. Hover the toggle for the count, the seed date and how many the stream has added.
      </p>
    ),
  },
  {
    category: 'Map',
    question: 'Where do the region borders and landmarks come from?',
    answer: (
      <p>
        The 42 galactic regions are the klightspeed community region map (MIT licence, vendored under <code>scripts/vendor/</code>, regenerated with <code>scripts/gen-galactic-regions.mjs</code>), validated against Spansh&rsquo;s region names for 690 of 690 systems. Landmarks &mdash; Colonia, the nebulae, Founders World &mdash; are placed only from coordinates in your own data, never by eye. No galaxy is drawn underneath: the spiral arms never matched the game&rsquo;s, and the region names are the ones that mean something.
      </p>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'Where do my F10 screenshots go?',
    answer: (
      <>
        <p>
          Into the F10 roll of the system you took them in, unless you press <strong>Record this spot</strong> within three minutes before or after: then the shot is a picture of that spot. Until 1.63.2 an unclaimed shot was filed into the pictures of the nearest body the journal named, so a cockpit shot taken near body 2 b became a picture of 2 b, and a shot taken docked sat under a body named after the station.
        </p>
        <p className="mt-2">
          The roll is on the system page, under System Screenshots, as <em>F10 shots taken here</em>. Open a shot and <strong>Make it a picture of &hellip;</strong> moves it into the pictures of the body or station it was taken at, or the system&rsquo;s when the journal named neither. Shots that record a surface-mining deposit stay on the Surface Mining page. Unclaimed shots that were already among body pictures were moved to their rolls once, at the first start of 1.63.2, after a copy of <code>colony-gallery.json</code> went to <code>backups/</code>; nothing was deleted.
        </p>
        <p className="mt-2">
          A shot is known by its file name and its time, never the name alone, because the game reuses file names. A shot taken while the exe was closed is filed at the next start only when the file in your Pictures folder was written at the shot&rsquo;s own time, and one you delete from the gallery is not filed again.
        </p>
      </>
    ),
  },
  {
    category: 'Projects & Data',
    question: 'Why did my gallery BMPs become JPEGs?',
    answer: (
      <p>
        An F10 screenshot is a 31.6 MB BMP at 3440&times;1440, and 33 of them had grown to a gigabyte. Since 1.58.0 every gallery copy is re-encoded to JPEG at quality 90 (about 1.2 MB) &mdash; as it lands, at startup for anything still on disk, and on demand with <code>POST /api/gallery/convert</code>. Old <code>.bmp</code> links keep resolving. The originals in your Pictures folder are never touched.
      </p>
    ),
  },
];

// Group FAQ items by category
function groupByCategory(items: FaqItem[]) {
  const groups: { category: string; items: FaqItem[] }[] = [];
  for (const item of items) {
    const existing = groups.find((g) => g.category === item.category);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.push({ category: item.category, items: [item] });
    }
  }
  return groups;
}

function FaqAccordion({ item, isOpen, onToggle }: { item: FaqItem; isOpen: boolean; onToggle: () => void }) {
  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/50 transition-colors"
      >
        <span className="text-sm font-medium text-foreground">{item.question}</span>
        <span className={`text-muted-foreground transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}>
          &#x25BE;
        </span>
      </button>
      {isOpen && (
        <div className="px-4 pb-4 text-sm text-muted-foreground leading-relaxed border-t border-border pt-3">
          {item.answer}
        </div>
      )}
    </div>
  );
}

export function FaqPage() {
  const [openItems, setOpenItems] = useState<Set<number>>(new Set());
  const groups = groupByCategory(faqItems);

  const toggleItem = (index: number) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const expandAll = () => {
    setOpenItems(new Set(faqItems.map((_, i) => i)));
  };

  const collapseAll = () => {
    setOpenItems(new Set());
  };

  let globalIndex = 0;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">FAQ &amp; Help</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Frequently asked questions about ED Colony Architect
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={expandAll}
            className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded border border-border hover:bg-muted/50 transition-colors"
          >
            Expand all
          </button>
          <button
            onClick={collapseAll}
            className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded border border-border hover:bg-muted/50 transition-colors"
          >
            Collapse all
          </button>
        </div>
      </div>

      <div className="space-y-8">
        {groups.map((group) => {
          const groupItems = group.items.map((item) => {
            const idx = globalIndex++;
            return (
              <FaqAccordion
                key={idx}
                item={item}
                isOpen={openItems.has(idx)}
                onToggle={() => toggleItem(idx)}
              />
            );
          });

          return (
            <div key={group.category}>
              <h3 className="text-lg font-semibold text-foreground mb-3 flex items-center gap-2">
                {group.category === 'About' && '🛰️'}
                {group.category === 'Getting Started' && '🚀'}
                {group.category === 'Journal Sync & History' && '📖'}
                {group.category === 'Expansion Scouting' && '🔭'}
                {group.category === 'In-Game Overlay' && '🖥️'}
                {group.category === 'Journal Watcher' && '📋'}
                {group.category === 'Projects & Data' && '📊'}
                {group.category === 'Commodity Production' && '🏗️'}
                {group.category === 'Fleet Carrier' && '⚓'}
                {group.category === 'Co-pilot' && '🎙️'}
                {group.category === 'Surface Mining' && '⛏️'}
                {group.category === 'Radar & Threats' && '📡'}
                {group.category === 'Rewards' && '🎁'}
                {group.category === 'APIs & External Services' && '🔌'}
                {group.category === 'Network Access' && '📱'}
                {group.category === 'Troubleshooting' && '🔧'}
                {group.category}
              </h3>
              <div className="space-y-2">{groupItems}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
