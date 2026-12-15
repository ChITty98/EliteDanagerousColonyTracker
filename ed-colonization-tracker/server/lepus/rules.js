// server/lepus/rules.js
//
// Every table and number the add-on game (Dark Lepus, run from Bay 42a) plays by, in one place. The full build, 1.67.0.
//
// The tables follow the design doc. A number marked PLACEHOLDER is a starting guess, there to be tuned in simulation
// mode; nothing here is read from the game.
//
// This folder is built to leave the app one day: it imports nothing from outside itself (tests/lepus-boundary.test.mjs
// fails if it does). Journal lines, a folder to save in and a "something changed" callback are handed to it.

// 2: three phases and questions. 3: skill ceilings, and a board of several offers. 4: the full build: salvage, ranks
// to Elite II, ship tiers and condition, gear, heat, exposure, arrests, traits and mood, tenure, the bay's levels.
// 5: the master's read: each mission on the board carries the error in what the commander is told of it.
// 6: lodging and form: each agent's weariness, the company they like, where they sleep.
// 7: the close-knit trait: how big a roster each agent joined, and the size they have got used to.
// 8: the jealousy trait, and what each agent was taken on as (ordinary, experienced or senior).
// 12: each ship's fittings (1.78.0).
// 13: each ship's plaudits, its counts toward them, and a specialist hull's nickname (1.79.0).
// 14: regard, the board's factions, the bay's system and the aligned faction's last reading there, Orion's callers (1.80.0).
// 15: leaders' names, and where each faction's regard stood as the day began (1.81.0).
// 16: each agent's own face, and how often each face has been worn (1.82.0).
// 17: the dock teams last went from (several teams at one dock), and the read each candidate was given (1.83.0).
// 18: when each team got home and which team home it was, for the order of debriefs (1.84.0).
// 19: the hunt, the legend, the run's end and its score, and how exposed the bay was at each of its actions (1.85.0).
// 20: the Copperhead replaces the Type-8 Transporter as the second tier's smuggler hull (1.97.0).
export const SAVE_VERSION = 20;

// ---- play time, in seconds ----
export const GATE_SECONDS = 5 * 60;            // between two Bay 42a actions, and between two docks that count
export const RECRUIT_REPORT_SECONDS = 10 * 60; // a recruit reports to the bay this long after joining
export const MISSION_SECONDS = { low: 10 * 60, medium: 20 * 60, high: 40 * 60 };

// ---- void coins: the rare currency. Major things cost coins: the bay, its levels, recruits, ships ----
export const COINS = {
  onFootMission: 4,                               // one on-foot mission completed for the aligned faction (1.80.0: was 5)
  onFootRival: 6,                                 // and one for a rival of it, where the aligned faction is present (1.80.0)
  bay: 9,
  recruit: 1,
  // Candidates come in three kinds (the commander's prices, 2026-11-17): most are ordinary; now and then one is
  // experienced, and rarely one is senior.
  recruitBy: { ordinary: 1, experienced: 2, senior: 3 },
  hull: [1, 2, 3, 4],                             // by tier, entry to top (the commander's call)
  agentMission: 1,                                // what a won agent mission can pay
  agentHighRisk: 3,                               // and a won high-risk one
  // The chance a won job pays a coin, by the job's level 0 to 10. A coin from agents is a rarity until the work is
  // near the top of the ladder. PLACEHOLDER
  agentChance: [0.01, 0.01, 0.02, 0.03, 0.05, 0.08, 0.13, 0.21, 0.34, 0.55, 0.89],
  pullOut: 3,                                     // pulling a team out once it has been seen going in. PLACEHOLDER
  wayOut: 2,                                      // buying a team a way out when the exit goes wrong. PLACEHOLDER
  level: [3, 5, 8],                               // a bay track's first, second and third level. PLACEHOLDER
  training: 1,                                    // a training session, when it is not the dock's action
  doctor: 1,                                      // the doctor puts an injured agent back on their feet now
  eliteIII: 1,                                    // the rank above the ladder, for a skill that has reached its top
  reserve: 1,                                     // keeping a veteran on as the 07
  reserveJob: 1,                                  // and each job the 07 does
  release: 1,                                     // letting an agent go (the commander's call, 2026-11-17)
  // Making an agent the bay's master before their time is up (the commander's call, 2026-11-17: "available at any
  // time (coin cost though)"; free when they are standing down). It was 3 at first, and the commander asked whether
  // it was worth that: it is not (one rank, in one skill, for agents under the master, and a seat given up), and the
  // rules on the lift and the read already stop a fresh recruit being a cheap master. So it costs what a release does.
  masterEarly: 1,
  residence: 1,                                   // a residence of their own for one agent: the top tier of lodging takes a coin
  bail: { base: 1, highRisk: 2, advocate: 1 },    // an Advocate who is ready takes one off
  // There is no rate between coins and salvage (the commander's call, 2026-11-17). A coin can always be paid in
  // place of a price that is set in salvage, and one coin covers any one such price, whatever its size.
  inPlaceOfSalvage: 1,
};

// ---- salvage: the everyday currency. Light upgrades and repairs cost salvage, or a coin in its place. PLACEHOLDER ----
export const SALVAGE = {
  unit: 100,                                      // a won job brings unit x (byRisk + 1 per `perLevels` job levels)
  byRisk: { low: 1, medium: 2, high: 3 },
  perLevels: 3,
  check: [null, 500, 250, 0],                     // a potential check, by the assessment track's level (none before it)
  rushClean: 500,                                 // one daily tick off a ship's title cleaning
  gearGrade: 300,                                 // x the grade being bought
  gearRepair: 100,                                // x the piece's grade
  repairPerPoint: [8, 14, 20, 26],                // a point of a ship's condition, by tier
  repairRepeat: 0.1,                              // each repair of the same ship costs this much more than the last
  repairCut: 0.15,                                // and each maintenance level takes this much off
  scrap: 100,                                     // x (tier + 1): what a scrapped hull returns
};

export const TEAM_CAP = 3;
export const RECRUIT = { everyNthDock: 2, chance: 1 / 3 }; // checked on every other dock; the chance is a PLACEHOLDER

// The simulation's "Next dock" button: one haul loop as the commander flies it. From their journals (2026-11-17):
// a median 7.5 minutes between home station docks, and about 8 counted docks on a play day.
export const SIM_LOOP = { minutes: 8, docksPerDay: 8 };

// ---- skills: each ranked on one of the game's own ladders, with Elite I and II above Elite ----
// Elite III is not earned: it is bought with a coin for a skill that has reached Elite II, one skill per agent.
export const RANK_POINTS = 100;                   // points per rank
export const TOP_RANK = 10;                       // Elite II: as far as work and training take anyone
export const BOUGHT_RANK = 11;                    // Elite III
export const SKILL_IDS = ['combat', 'stealth', 'tech', 'piloting', 'politics'];
const ABOVE = ['Elite', 'Elite I', 'Elite II', 'Elite III'];
export const SKILLS = {
  combat: { name: 'Combat', ladder: 'Mercenary', ranks: ['Defenceless', 'Mostly Defenceless', 'Rookie', 'Soldier', 'Gunslinger', 'Warrior', 'Gladiator', 'Deadeye', ...ABOVE] },
  stealth: { name: 'Stealth', ladder: 'Explorer', ranks: ['Aimless', 'Mostly Aimless', 'Scout', 'Surveyor', 'Trailblazer', 'Pathfinder', 'Ranger', 'Pioneer', ...ABOVE] },
  tech: { name: 'Tech', ladder: 'Exobiologist', ranks: ['Directionless', 'Mostly Directionless', 'Compiler', 'Collector', 'Cataloguer', 'Taxonomist', 'Ecologist', 'Geneticist', ...ABOVE] },
  piloting: { name: 'Piloting', ladder: 'Combat', ranks: ['Harmless', 'Mostly Harmless', 'Novice', 'Competent', 'Expert', 'Master', 'Dangerous', 'Deadly', ...ABOVE] },
  politics: { name: 'Politics', ladder: 'Trade', ranks: ['Penniless', 'Mostly Penniless', 'Peddler', 'Dealer', 'Merchant', 'Broker', 'Entrepreneur', 'Tycoon', ...ABOVE] },
};

// ---- ships: the commander's list, four tiers by three roles. Seats are the game's own ----
// The three roles by the design doc's names (1.79.0: shown as "fighter" and "cargo room" before).
export const HULL_ROLES = { general: 'general', battle: 'battle', smuggler: 'smuggler' };
export const TIER_NAMES = ['entry', 'second', 'third', 'top'];
export const HULLS = {
  sidewinder: { name: 'Sidewinder', tier: 0, role: 'general', seats: 1 },
  eagle: { name: 'Eagle', tier: 0, role: 'battle', seats: 1 },
  adder: { name: 'Adder', tier: 0, role: 'smuggler', seats: 2 },
  cobra_mk_v: { name: 'Cobra Mk V', tier: 1, role: 'general', seats: 3 },
  vulture: { name: 'Vulture', tier: 1, role: 'battle', seats: 2 },
  // 1.97.0: the Copperhead (Faulcon DeLacy's medium smuggling ship, update 4.5) replaces the Type-8 Transporter, a
  // cargo hauler, as the second tier's smuggler hull. Three seats, a pilot and two multicrew, per a third-party first
  // look; Frontier's own page has not been checked. A save that owned a Type-8 is carried over (migrate.js, v19 to v20).
  copperhead: { name: 'Copperhead', tier: 1, role: 'smuggler', seats: 3 },
  python: { name: 'Python', tier: 2, role: 'general', seats: 2 },
  fer_de_lance: { name: 'Fer-de-Lance', tier: 2, role: 'battle', seats: 2 },
  corsair: { name: 'Corsair', tier: 2, role: 'smuggler', seats: 2 },
  anaconda_mk_ii: { name: 'Anaconda Mk II', tier: 3, role: 'general', seats: 3 }, // three: the commander's count
  kestrel_mk_ii: { name: 'Kestrel Mk II', tier: 3, role: 'battle', seats: 1 },
  caspian_explorer: { name: 'Caspian Explorer', tier: 3, role: 'smuggler', seats: 4 },
};
// Berths, title cleaning, condition. The doc sets the berths, the cleaning times and that a flashy hull draws
// attention; every other figure is a PLACEHOLDER.
export const SHIPS = {
  bayBerths: 4,                                   // entry hulls only, in the bay's one medium pad
  runnerBerths: 4,                                // each Operation Runner adds four, for a hull of any tier
  cleanTicks: [0, 1, 1, 2],                       // daily ticks before a bought hull's title is clean, by tier
  flashyTier: 2,                                  // from this tier up a hull draws attention
  tierBonus: [0.03, 0.03, 0.03, 0.045],           // points of odds per tier, by the ships track's level
  wear: [6, 5, 4, 3],                             // condition lost per mission, by the maintenance track's level (1.77.0: was 3, 2.5, 2, 1.5)
  wearFailed: 3,                                  // x that when the job failed: the ship was run hard
  damageChance: { low: 0.3, medium: 0.45, high: 0.6 }, // per ship, when the way out goes wrong
  damageFailed: 1.5,                              // x that after a failed job
  damage: [25, 45],                               // condition lost when it is hit
  bands: [['sound', 75], ['worn', 50], ['damaged', 25], ['failing', 0]],
  // On the way in and out, and on a flown job (1.78.0: was -2, -6 and -12 points).
  bandOdds: { sound: 0, worn: -0.05, damaged: -0.12, failing: -0.2 },
  // On a bad way out: x the chance the ship is destroyed, the chance each agent aboard it comes back hurt, and the
  // chance of a death (1.78.0: was 1.2, 1.6 and 2.2, and the crew's injuries did not count it).
  bandLoss: { sound: 1, worn: 1.5, damaged: 2.2, failing: 3 },
  trusty: { agentMissions: 8, agent: 0.02, shipMissions: 20, ship: 0.01 }, // an agent in a hull they know; an old hull
  // Their ship (1.77.0): once an agent has piloted the same ship this often it is theirs. Flying it, getting in and out
  // gets this edge in place of the one for a hull they know, and they count a rank higher when the way out goes wrong.
  theirs: { after: 6, edge: 0.05, steady: 1, againEvery: 5 },
  storyCap: 40,                                   // the most a ship's own record keeps
  // Harder to destroy the higher its tier (1.78.0): x the chance a ship is destroyed on a bad way out.
  sturdy: [1, 0.8, 0.65, 0.5],
  // A ship lifts the 90% ceiling on what it takes part in (1.78.0): getting in and out for the ship the riskiest job
  // rides in, and the job itself on ship work. Points over 90% by hull tier, the whole of it while sound, half while
  // worn, none once damaged.
  lift: { tier: [0, 0.02, 0.04, 0.06], byBand: { sound: 1, worn: 0.5, damaged: 0, failing: 0 } },
};

// ---- fittings (1.78.0): a ship tailored to its work, two levels in all, bought at the bay ----
// Heat sinks and thrusters help a team get in and out; shields and weapons soften a bad way out, wear the ship less,
// and help on the two combat ship jobs. A ship holds two levels in all: two of one (a runner, a gunship) or one of
// each. Every figure is a PLACEHOLDER until measured.
export const FITTINGS = {
  lines: {
    speed: { name: 'Heat sinks and thrusters' },
    arms: { name: 'Shields and weapons' },
  },
  ids: ['speed', 'arms'],
  max: 2,                   // levels in one line
  capacity: 2,              // levels in all, on any one ship
  price: [500, 1000],       // salvage for level 1, then level 2 (a coin can stand in, as for every salvage price)
  points: 0.05,             // a level: getting in and out (heat sinks), or the job on the two combat ship jobs (shields)
  protect: [1, 0.75, 0.5],  // shields by level: x the chance the ship is destroyed or damaged and its crew hurt, and x its wear
  lift: 0.01,               // a level of the fitting that applies, on the ceiling the ship lifts
};

// ---- plaudits (1.79.0): a ship's honours, earned from its own record. They change no odds, like an agent's ribbons ----
// A specialist hull's specialty plaudit gives it a nickname; a general hull never has one. Every figure is a PLACEHOLDER.
export const SHIP_PLAUDITS = {
  tallyEvery: 10,   // a bar on its card for every ten missions
  hardToKill: { name: 'Hard to kill', text: 'Came home at under a quarter of its condition.', under: 25 },
  throughFire: { name: 'Through the fire', text: 'Brought its team home through five ways out that went wrong.', needs: 5 },
  cleanTen: { name: 'Clean ten', text: 'Ten clean ways out in a row.', needs: 10 },
  quietRuns: { name: 'Ten quiet runs', text: 'Ten quiet missions won.', needs: 10, role: 'smuggler' },
  tenFights: { name: 'Ten fights won', text: 'Ten loud missions won.', needs: 10, role: 'battle' },
};
export const SHIP_NICKNAMES = {
  smuggler: ['the Ghost', 'Whisper', 'the Grey Lady', 'Nightjar', 'the Shade', 'Quiet Mercy', 'Low Tide', 'the Moth', 'Velvet Glove', 'Silent Sister', 'Dark Water', 'the Lantern Thief'],
  battle: ['the Black Dagger', 'Iron Widow', 'the Butcher', 'Red Wake', 'Hammerfall', 'the Grudge', 'Blood Tithe', 'Last Word', 'the Wolf', 'Bad Omen', 'the Undertaker', 'Crimson Vow'],
};

// ---- gear: a weapon and a suit for each agent, in grades. Every figure is a PLACEHOLDER ----
export const GEAR = {
  pieces: { weapon: 'weapon', suit: 'suit' },
  start: 1,
  maxByLevel: [2, 3, 4, 5],                       // the top grade, by the gear track's level
  weaponPerGrade: 0.015,                          // odds on on-foot work, per grade over the first, for whoever does the main skill
  suitPerGrade: 0.1,                              // off that agent's chance of injury, per grade over the first
  damage: { failed: 0.25, badExit: 0.08 },        // per agent: a failed job, or a won one with a bad way out
};

// ---- specializations: two per skill; a recruit arrives with one, and with the starter hull that fits it ----
export const SPECS = {
  marksman: { name: 'Marksman', skill: 'combat', hull: 'sidewinder', bestAt: 'On-foot assassinations; kills at range' },
  enforcer: { name: 'Enforcer', skill: 'combat', hull: 'sidewinder', bestAt: 'Close quarters and explosives; massacres and breakouts' },
  infiltrator: { name: 'Infiltrator', skill: 'stealth', hull: 'sidewinder', bestAt: 'Getting in and out unseen' },
  lifter: { name: 'Lifter', skill: 'stealth', hull: 'sidewinder', bestAt: 'Taking goods and samples' },
  spy: { name: 'Spy', skill: 'tech', hull: 'sidewinder', bestAt: 'Data and intel' },
  saboteur: { name: 'Saboteur', skill: 'tech', hull: 'sidewinder', bestAt: 'On-foot sabotage of power and production' },
  combat_pilot: { name: 'Combat pilot', skill: 'piloting', hull: 'eagle', bestAt: 'Ship assassinations, ship massacres, and getting a team in and out the loud way' },
  evasion_pilot: { name: 'Evasion pilot', skill: 'piloting', hull: 'adder', bestAt: 'Smuggling, breakouts, and getting a team in and out unseen' },
  persuader: { name: 'Persuader', skill: 'politics', hull: 'sidewinder', bestAt: 'Bribery and blackmail' },
  advocate: { name: 'Advocate', skill: 'politics', hull: 'sidewinder', bestAt: 'Bail and cover-ups' },
};

// ---- missions: the skills the job itself names, the specializations with an edge, the hull the job wants, and
// whether the team goes in quiet or loud. `special` marks a kind the board offers only when there is cause: a
// breakout while someone is held, a cover-up while an agent runs hot or the bay is exposed. `wing` marks work where
// more guns in space help: each ship after the first adds a little, unless it is a cargo hull.
export const MISSIONS = {
  onfoot_assassination: { name: 'On-foot assassination', main: 'combat', second: 'stealth', edge: ['marksman'], hull: 'any', approach: 'quiet' },
  ship_assassination: { name: 'Ship assassination', main: 'piloting', second: null, edge: ['combat_pilot'], hull: 'battle', approach: 'loud', wing: true },
  onfoot_massacre: { name: 'On-foot massacre', main: 'combat', second: null, edge: ['enforcer'], hull: 'any', approach: 'loud' },
  ship_massacre: { name: 'Ship massacre', main: 'piloting', second: null, edge: ['combat_pilot'], hull: 'battle', approach: 'loud', wing: true },
  heist: { name: 'Heist', main: 'stealth', second: 'tech', edge: ['lifter', 'infiltrator'], hull: 'any', approach: 'quiet' },
  espionage: { name: 'Espionage', main: 'tech', second: 'stealth', edge: ['spy', 'infiltrator'], hull: 'any', approach: 'quiet' },
  sabotage: { name: 'Sabotage', main: 'tech', second: 'combat', edge: ['saboteur'], hull: 'any', approach: 'quiet' },
  smuggling: { name: 'Smuggling', main: 'piloting', second: 'stealth', edge: ['evasion_pilot'], hull: 'smuggler', approach: 'quiet' },
  bribery: { name: 'Bribery or blackmail', main: 'politics', second: 'tech', edge: ['persuader', 'spy'], hull: 'any', approach: 'quiet' },
  breakout: { name: 'Breakout', main: 'combat', second: 'piloting', edge: ['enforcer', 'evasion_pilot'], hull: 'smuggler', approach: 'loud', special: 'breakout' },
  coverup: { name: 'Cover-up', main: 'politics', second: 'stealth', edge: ['advocate'], hull: 'any', approach: 'quiet', special: 'coverup' },
  // 1.76.0: the crew that killed one of yours. Always high risk and loud; it pays nothing but the score settled.
  revenge: { name: 'Settle the score', main: 'combat', second: 'piloting', edge: ['enforcer', 'marksman'], hull: 'any', approach: 'loud', special: 'revenge' },
};
export const RISKS = ['low', 'medium', 'high'];
export const RISK_WEIGHT = { low: 0.45, medium: 0.35, high: 0.2 }; // how often the board offers each. PLACEHOLDER
// Whose work the board brings, and what a young organization is offered (1.96.0). The commander, 2026-12-13, of a
// run that had seen one board in four docks at the bay, with one job of three for the aligned faction and that one
// high risk: weight it toward the aligned faction, and high risk "doesn't feel right for a young team".
// PLACEHOLDERS, both figures.
export const BOARD = {
  leadShare: 1 / 2,   // of the jobs after the board's first, the share that are the aligned faction's while it gives work
  youngUntil: 5,      // teams sent before the board offers anything at high risk
};

// ---- a job's level: a rank on the same ladder as the skills, 0 to Elite II ----
// The board draws it around the best rank a ready agent holds in the job's OWN skill (1.83.0). Before, it went by the
// best rank in any skill, which put most work beyond the roster in its weaker trades. The spread is wide on
// purpose: now and then a job is well beneath the team, now and then well beyond it.
export const LEVEL = {
  spread: [-3, -2, -1, 0, 1, 2, 3],
  weight: [0.08, 0.14, 0.18, 0.2, 0.18, 0.14, 0.08],   // PLACEHOLDER: measured 2026-11-19
  reach: 2,                            // an extra agent counts only when within this many ranks of the job in one of its skills
  gapCap: 6,                           // ranks above or below the job stop moving the odds past this
};

// ---- a mission runs in three phases: getting in, the job, getting out ----
export const PHASES = ['in', 'job', 'out'];
export const PHASE_SHARE = { in: 0.25, job: 0.5, out: 0.25 }; // of the mission's play time
export const PHASE_NAMES = { in: 'Getting in', job: 'The job', out: 'Getting out' };

// ---- the job itself: the chance it succeeds. Every figure is a PLACEHOLDER ----
// The team is measured against the job's level in the skills the job names.
export const ODDS = {
  base: { low: 0.8, medium: 0.65, high: 0.45 },
  perRankMain: 0.04,      // per rank the team's best agent is above, or below, the job's level in the main skill
  perRankSecond: 0.02,    // and in the second skill
  perExtraAgent: 0.05,    // each agent after the first who is within reach of the job (LEVEL.reach)
  perExtraShip: 0.03,     // on `wing` work, each ship after the first that is a battle or a general hull
  edge: 0.08,             // someone on the team has a specialization with an edge
  // The hull the job wants is in the team (good), or only the opposite kind went (poor). A general hull is never the
  // wrong hull (1.79.0). A specialist hull counts for more on its own work (1.79.0: 0.12, was 0.07).
  fit: { good: 0.12, neutral: 0, poor: -0.1 },
  floor: 0.05,
  ceiling: 0.9,           // the best a well-chosen, well-trained team gets on anything (the commander's call, 2026-11-16)
};
// What the right hull and the wrong one do to the pay (1.79.0: 150% with the right hull, was 125%).
export const REWARD_FIT = { good: 1.5, neutral: 1, poor: 0.5 };

// ---- getting in and getting out: the team's best pilot against the job's level, and the hull for the approach ----
// A quiet approach wants a smuggler hull and an Evasion pilot; a loud one wants a battle hull and a Combat pilot.
// A general hull is neutral either way, and the opposite kind costs. Every figure is a PLACEHOLDER.
export const TRANSIT = {
  base: { low: 0.85, medium: 0.75, high: 0.65 },
  perRank: 0.07,      // 1.77.0: a pilot's Piloting counts for more (it was 4 points a rank)
  edge: 0.15,         // and a specialist flying for more again (it was 8)
  // A pilot also softens a bad way out, past the 90% ceiling on how often one comes: the harm when it goes wrong
  // (injuries, ships lost or damaged, a death) shrinks this much for each rank the pilot is over the job, a
  // specialist counting one more, and grows as much for each rank under, between these limits.
  steady: { perRank: 0.1, specialist: 1, floor: 0.6, ceiling: 1.5 },
  edgeSpec: { quiet: 'evasion_pilot', loud: 'combat_pilot' },
  hullRole: { quiet: 'smuggler', loud: 'battle' },
  fit: { good: 0.12, neutral: 0, poor: -0.1 },   // 1.79.0: the right hull 0.12 (was 0.07)
};

// ---- the cascade: what one phase going wrong does to the next ----
export const CASCADE = {
  seenJob: -0.15,     // seen going in: the job is harder
  seenOut: -0.1,      // and so is the way out
  failedJobOut: -0.1, // a failed job makes the way out harder again
};

// ---- the questions a mission can raise, and what each answer does. Every figure is a PLACEHOLDER ----
export const EVENTS = {
  openingChance: 0.25,                                  // a clean entry turns up something more, one time in four
  adapt: { passOut: -0.1, failJob: -0.25, failOut: -0.15, failHarm: 1.5 }, // seen going in, and changing the approach
  abort: { out: 0.2, harm: 0.5 },                       // pulled out: an easier, gentler way home, and nobody dies
  more: { job: -0.1, pay: 2, learn: 1.5 },              // going for more: a harder job; twice the salvage and learning if it is won
  push: { job: -0.1, failOut: -0.2, failHarm: 1.5 },    // pushing through a job that is going wrong
  lieLow: { share: 1, harm: 0.5 },                      // lying low: the mission's whole play time again (1.76.0, was half), half the harm, deaths too
};
// What fast-forward answers: the plain choice, never one that costs coins.
export const PLAIN_ANSWERS = { seen: 'press', opening: 'stick', wrong: 'cut', hot: 'run', daring: 'rein' };
// 1.77.0: a daring agent may want to push a job a step riskier after a clean entry. Every figure is a PLACEHOLDER.
export const DARING = {
  chance: [0, 0.08, 0.16, 0.25],  // the chance the boldest on the team wants to, by daring 0 to 3, when no opening came up
  riskiest: 1.5,                   // likelier from whoever is on the riskiest job
  unaskedFrom: 3,                  // from this degree they sometimes do not ask
  unasked: 0.4,                    // and how often they do not
};

// ---- what a bad exit costs. Harm only lands when the way out goes wrong. Every figure is a PLACEHOLDER ----
export const HARM = {
  injury: { low: 0.25, medium: 0.4, high: 0.55 },     // per agent
  shipLost: { low: 0.08, medium: 0.15, high: 0.25 },  // per ship; everyone aboard a destroyed ship comes back hurt
  failedJob: 1.25,                                    // both are worse when the job itself failed
  riskiestJob: 1.5,                                   // for the agent on the riskiest job
  perRankUnder: 0.15,                                 // an agent's chance of injury rises this much per rank they are under the job
  gapFloor: 0.4,                                      // and falls by as much per rank over it, between these two limits
  gapCeiling: 2.5,
  againstOddsBelow: 0.3,                              // "well against the odds": sent with less than this chance to succeed
  death: { high: { won: 0.08, failed: 0.16 }, againstOdds: { won: 0.06, failed: 0.12 } }, // per bad exit; one death at most
  deathWeight: { riskiest: 3, other: 1 },             // who it falls on: likelier the riskiest job, never locked to it
};

// ---- how skills grow: from taking part, from the result, most on the riskiest job. PLACEHOLDER ----
// Every job teaches everyone on it a little Piloting as well, at the second skill's rate.
export const GROWTH = {
  takePart: { main: 12, second: 6 },
  success: { main: 12, second: 6 },
  risk: { low: 1, medium: 1.5, high: 2.25 },
  riskiestJob: 1.5,
  perRankGap: 0.25,       // more from a job above the agent's own rank in that skill, less from one below
  gapFloor: 0.25,
  gapCeiling: 2,
};

// ---- heat: how hot each agent is running, 0 to 10. It is managed over time, by resting them. PLACEHOLDER ----
export const HEAT = {
  max: 10,
  highProfile: 1,          // a loud approach, or high-risk work: everyone on it
  riskiest: 1,             // and one more for whoever took the riskiest job on such work
  failed: 2,               // a failed job: everyone on it
  seen: 1,                 // seen going in
  flashy: 1,               // flew in a flashy hull
  missionCut: [0, 0, 1, 1],          // by the cover track's level: each mission adds this much less
  coolPerAction: [1, 1.5, 2, 3],     // by the cover track's level: off each agent who sat a bay action out
  coolPerTick: 1,                    // and off everyone at the bay when the day turns
  free: 2,                 // degrees that cost nothing
  perDegree: 0.01,         // each degree over that, off the way in and the way out
  capMember: 0.08,
  capTeam: 0.12,
  arrest: { base: 0.02, perDegree: 0.03, failed: 1.5 }, // per agent, when the way out goes wrong
  coverupAt: 5,            // an agent this hot puts a cover-up on the board
};

// ---- exposure: how close Bay 42a is to being found, 0 to 100. At 100 the bay is lost. PLACEHOLDER ----
export const EXPOSURE = {
  max: 100,
  bands: [['critical', 75], ['high', 50], ['rising', 25], ['low', 0]],
  failed: 4,               // a failed job
  failedHighProfile: 4,    // and as much again when it was high-profile work
  highProfile: 1,          // any high-profile mission
  flashy: 1,               // each flashy hull on a mission
  arrest: 5,               // each agent picked up
  talk: 15,                // a held agent talks
  talkChance: 0.1,         // per held agent, per daily tick
  talkSour: 0.1,           // and this much likelier when they were sour
  decay: [1, 2, 3, 4],     // off at each daily tick, by the cover track's level
  dark: { ticks: 2, cut: 0.4 }, // going dark: the bay shuts for two daily ticks and loses this share of its exposure
  coverupAt: 50,           // exposure this high puts a cover-up on the board
  // The aligned faction losing ground in the bay's system (1.80.0): only the part of a fall below the line counts, a
  // fall this small or smaller is the readings' own drift, and each point counted adds this much, scaled by the
  // faction's regard for the organization. The commander's home readings, 20 Apr to 17 Nov 2026: 20 falls in 210
  // days, 7 points in all, 2 of them at one war's end. PLACEHOLDER
  hostLoss: { line: 50, ignore: 0.1, perPoint: 10 },
};
export const COVERUP = { heat: 3, exposure: 15 }; // what a won cover-up takes off every agent, and off the bay

// ---- regard (1.80.0): what each faction makes of the organization, from the work it does. PLACEHOLDER ----
// It is the organization's, never the commander's: the commander's standing stays the game's own figure. Shown only
// in words, from the best to the worst; `from` is the least a faction's points can be for the word. A faction the
// organization has never worked for or against is unaware of it.
export const REGARD = {
  words: [['approves', 6], ['tolerates', 2], ['knows of it', -1], ['wary', -5], ['wants it stopped', -Infinity]],
  cap: 12,                 // points either way
  moves: { for: 2, against: 2 },   // a job done: up with who it was for, down with who it was against
  fadeEvery: 3,            // a point back toward nothing every this many daily ticks
  // Work against a faction that is wary of the organization, or worse: its people watch for the organization's.
  odds: { wary: -0.05, 'wants it stopped': -0.1 },
  arrest: { wary: 1.5, 'wants it stopped': 2 },
  noWork: ['wary', 'wants it stopped'],   // a faction this sour gives the organization no work
  rivalPay: 1.5,           // a team's job for a rival of the aligned faction pays 150%, as 6 coins to 4 on foot
  // How hard the aligned faction's loss of ground lands, by its regard for the organization.
  hostLoss: { approves: 0.5, tolerates: 0.75, unaware: 1, 'knows of it': 1, wary: 1.5, 'wants it stopped': 2 },
  // Another faction that wants the organization stopped calls in Orion: the chance at each daily tick, by the bay's
  // exposure band, and the exposure Orion's hounds bring.
  orion: { chance: { low: 0.02, rising: 0.05, high: 0.1, critical: 0.2 }, exposure: 5 },
};

// ---- the hunt (1.85.0): Orion's hunt for Dark Lepus, the run's hidden clock ----
// It is counted in steps and never shown: the keeper says how near it is in one of four words, and nothing else does.
// The page, the FAQ and the changelog say what moves it, never by how much. Every bay action moves it, least while
// the bay's exposure is low; a faction calling in Orion moves it too. A false trail, laid by the keeper for a coin,
// puts it back, each one by less than the last. When it reaches its length the reckoning comes at the next dock at
// the bay. PLACEHOLDERS, measured 2026-11-29 at the commander's pace (8 minutes a loop, 8 docks a day, an on-foot
// mission every 10 docks): with no false trail laid, plain fast-forward reaches the reckoning after 199 / 234 / 256
// bay actions (the 10th, 50th and 90th of 300 runs) and a player who buys levels and trains after 172 / 193 / 213;
// laying one whenever Orion is at the door, that player reaches the legend's top tier in 164 runs of 200, for
// 5 / 16 / 42 coins.
export const HUNT = {
  length: 200,                                              // steps from nothing to the door giving way
  step: { low: 0.75, rising: 1, high: 1.5, critical: 2 },   // a bay action, by the bay's exposure band when it is used
  call: 3,                                                  // a faction calling in Orion
  // The keeper's word for how near it is, nearest first: each from this share of the length.
  stages: [['door', 0.9], ['close', 0.7], ['trail', 0.4], ['far', 0]],
  // A false trail: what it costs, what the first puts the hunt back, how much of the last each one after it is worth,
  // and the least one is ever worth. None can be laid while Orion is still far off: there is no trail to lead astray.
  trail: { coins: 1, first: 20, keep: 0.85, floor: 1 },
  // How the keeper speaks of what a false trail bought, by its size in steps, largest first.
  bought: [['long', 10], ['while', 4], ['little', 0]],
};

// ---- Dark Lepus's legend (1.85.0): the organization's name, from its agents' successes. It only grows ----
// A won mission adds its size: by its risk, and one more for every `perLevels` job levels. A cover-up adds nothing:
// its whole purpose is that nobody hears of it. The tiers are the design doc's, each from the points it starts at.
// The top one is what the reckoning asks for. PLACEHOLDERS, measured with the hunt above.
export const LEGEND = {
  size: { byRisk: { low: 1, medium: 2, high: 3 }, perLevels: 3 },
  tiers: [['rumour', 0], ['shadows', 60], ['rivals', 180], ['known', 400]],
  names: { rumour: 'a rumour', shadows: 'a name the shadows use', rivals: 'a name the rivals plan around', known: 'a name that needs no explaining' },
  silent: ['coverup'],
};

// ---- the score (1.85.0): counted once, when the reckoning comes, and locked. Every weight is a PLACEHOLDER ----
// The parts are the design doc's: the two legends, the agents (ranks, ribbons, masters made, who is still there), the
// bay's levels, missions won, and secrecy. A bay lost counts against it (the commander's call, 2026-11-18).
export const SCORE = {
  legend: 1,           // a point of Dark Lepus's legend
  own: 3,              // the commander's own: an on-foot mission done for the aligned faction
  rank: 2,             // a rank of their own skill, for each agent still with the bay
  ribbon: 3,           // a ribbon one of them holds
  agent: 5,            // each agent still with the bay
  master: 25,          // a master made
  level: 5,            // a level of one of the bay's tracks
  win: 1,              // a mission won
  secrecy: 100,        // the most secrecy is worth: the share of bay actions taken at low exposure
  risingCounts: 0.5,   // an action taken at rising exposure counts this much of one
  untouchable: 200,    // the ending at the legend's top tier
  bayLost: -150,       // a bay found
};
export const ENDINGS = { untouchable: 'untouchable', ground: 'gone to ground' };

// ---- leaders (1.81.0): each faction's leader as the commander names them, and the picture they give ----
export const LEADERS = {
  nameMax: 60,                   // characters in a leader's name
  pictureMax: 2 * 1024 * 1024,   // bytes in a picture as sent: the page crops it to a small square PNG first
  pictureSize: 256,              // the square the page crops a picture to, in pixels
};

// ---- faces (1.82.0): pictures in place of an agent's drawn face, agent-<spec>-1 to perSpec ----
// Each agent is given one of their specialization's when they approach, never one somebody of their kind on the books
// is wearing, the least worn first; a face comes round again only after its wearer has gone.
export const FACES = { perSpec: 8 };

// ---- hidden personality: four traits, each 0 to 3, never shown in a real run. PLACEHOLDER ----
export const TRAITS = {
  ids: ['ambition', 'pride', 'grudge', 'nerve', 'closeKnit', 'jealousy'],   // rolled from the run's dice; daring is drawn apart (people.js)
  names: { ambition: 'Ambition', pride: 'Ship pride', grudge: 'Grudge', nerve: 'Nerve', closeKnit: 'Close-knit', jealousy: 'Jealousy', daring: 'Daring' },
  weight: [0.4, 0.3, 0.2, 0.1],       // how often each degree 0 to 3 turns up
};
// Mood runs -100 to 100 and shows as pleased, content or sour. What moves it leans on the traits.
export const MOOD = {
  min: -100, max: 100, sour: -34, pleased: 34,
  sent: 6, riskiest: 6, benched: -4,                  // x ambition: sent on a job, given the riskiest part, left at the bay
  trained: 4,                                         // a training session is attention
  hullTier: 3, goodFit: 4, poorFit: -6, damagedShip: -5, // x ship pride: the hull they were given
  won: 5,
  failed: [-8, -6, -4, -2],                           // by nerve 0 to 3
  injured: [-16, -12, -8, -4],
  arrested: [-24, -19, -14, -9],
  exposed: [-3, -2, -1, 0],                           // per bay action while the bay's exposure is high or worse
  freed: 10,                                          // bailed out or broken out
  // Toward content at each bay action, by grudge 0 to 3. Good humour always fades; a grievance eases only on an
  // action that did not add to it, so someone who keeps being left at the bay does not get over it.
  decay: [12, 8, 5, 2],

  sourLimit: [null, 8, 5, 3],                         // bay actions spent sour before giving notice, by the highest of ambition, ship pride and close-knit
  whyFrom: 12,                                        // an agent says why they feel as they do once their mood is this far from even
  whyAtLeast: 3,                                      // and names only what has moved it by this much
  // Close-knit agents mind the roster growing past the size they joined at, or have since got used to. A little
  // close-knit: they say so once and mind it that day. More: they sour for a spell and then get used to it. A great
  // deal: they never do, and stay sour for as long as the roster is bigger. Every figure is a PLACEHOLDER.
  // Measured at the commander's pace (2026-11-17, 300 runs of 100 docks, the roster grown from three to six with
  // nobody looked after): at -4 an action 1.36 agents left sour, against 0.51 with the trait switched off (those are
  // the ambitious left at the bay, which a bigger roster does anyway). At these figures it is 1.19, and 0.57 for a
  // commander who gives whoever is unhappy a fine address.
  crowdedOnce: [0, -8, -18, -22],                     // by close-knit 0 to 3: the day someone is taken on past that size
  crowded: -2,                                        // close-knit 2 and 3: each bay action, for each agent over that size
  crowdedSpell: 8,                                    // close-knit 2: bay actions before they are used to the new size
  comradeGone: [0, -6, -10, -14],                     // by close-knit: someone they have worked with is let go
  reined: [0, -4, -7, -10],                           // by daring: held back when they wanted to push a job further (1.77.0)
  comradeClose: 5,                                    // twice that when they had done this many jobs together
  // Jealousy: someone else on the roster is given something this agent has not got (a residence, a better grade of
  // gear, the master's role over a longer record, a place bought at a higher price). Once each time, by how jealous
  // they are; it fades like any mood, and is let go at once when they are given the same. PLACEHOLDER
  jealous: [0, -5, -9, -13],
  jealousTraining: [0, -2, -4, -6],                   // by jealousy: someone with more sessions than them was trained (1.77.0)
  ownShip: 3, shipTaken: -3, shipHurt: -4,            // their own ship (1.77.0): flying it; someone else flying it; it came home damaged under another pilot
  noticeActions: 3,                                   // bay actions to win them back once notice is given
};

// ---- form: how an agent is, on top of what they can do. Every figure is a PLACEHOLDER ----
// On a mission an agent works above or below their own rank, in ranks: by their mood, by how rested they are, by
// whether they are sent in the company they like (a hidden leaning: loner, either, or team player), and by how they
// stand with the bay's master. What shows is the words, never the figures.
export const FORM = {
  mood: { pleased: 0.5, content: 0, sour: -1 },
  load: { low: 1, medium: 2, high: 3, riskiest: 1 },   // the weariness a job adds, and one more on the riskiest job
  tired: 5,                                            // weariness at which an agent is tired
  wornOut: 8,                                          // and worn out
  loadCap: 10,                                         // as worn as anyone gets: a few nights always bring them back
  rest: { sharp: 0.5, fresh: 0, tired: -1, wornOut: -2 }, // sharp: worked within the last day, and not tired
  company: { weight: [0.25, 0.5, 0.25], fit: 0.5, against: -0.5, pleased: 3, minded: -3 }, // how often loner / either / team player; ranks; mood
  // The master's affinity: an agent's history with whoever is made master. A win together counts one in favour, a
  // failure together two against. Under the keeper, who has no history with anyone, everyone is neutral.
  master: { failureWeighs: 2, favour: 3, against: -2, trusts: 0.5, atOdds: -0.5 },
};

// ---- lodging: where the agents sleep. All of it is at the den's station. Every figure is a PLACEHOLDER ----
// Only a night's sleep (the daily tick) takes weariness off, and how much depends on where. The den's shared rooms
// are fitted out with salvage, once, for everyone; a residence is one agent's own and takes a coin.
export const LODGING = {
  rooms: [
    // Measured at the commander's pace (2026-11-17): at three a night in bunks everyone ended up worn out for good.
    // Four keeps an agent going at about two jobs a day, six at three, eight at four.
    { id: 'bunks', name: 'Bunks in the bay', price: 0, rest: 4 },
    { id: 'cabins', name: 'Cabins', price: 1500, rest: 6 },
    { id: 'quarters', name: 'Private quarters', price: 3000, rest: 8 },
  ],
  residence: { quiet: 'A quiet address', fine: 'A fine address' }, // a night there takes all weariness off
  quiet: { coolPerNight: 2 },                    // in place of the usual one degree; and their heat stays off the bay
  fine: { moodOnMove: 20, moodPerNight: 6, exposurePerNight: 1 },
  hotAtHome: { heat: 5, exposure: 1 },           // an agent this hot who sleeps in the den's own rooms adds this to its exposure each night
  dayOff: 2,                                     // a day with no job counts as this many nights
  // An ambitious agent expects lodging to match their record: a bunk will do for a newcomer, the proven want a
  // cabin, a veteran private quarters or a residence. Below that they sour a little each night; above it, the reverse.
  standing: { proven: 10, veteran: 50, eliteRank: 8 },
  slighted: -2,                                  // x ambition, each night
  wellKept: 1,
};

// ---- tenure: how long an agent means to stay. Hidden until its last ten missions. PLACEHOLDER ----
export const TENURE = {
  kinds: ['forGood', 'missions', 'goal'],
  weight: [0.25, 0.5, 0.25],
  missions: [80, 250],                // a set number of missions
  afterPeak: [20, 60],                // or this many more once they have peaked in their own skill
  remarksAt: [10, 5, 1],              // missions left when they say something
};
export const RESERVE = { fade: 2, restore: 20 };   // the 07: points off each skill per bay action, and back per job
export const MASTER = { lift: 1 };                 // ranks the master lends, in their best skill, to anyone ranked under them in it
// The two faces an agent who holds the master's seat can be shown with (1.88.0): the commander picks one, since the
// game keeps no gender for anyone. It chooses a picture and nothing else: no pronoun is ever written from it. The
// pictures are master-<face> and, for each of the five words on a team, master-<face>-<word>.
export const MASTER_FACES = ['f', 'm'];
export const READ_LOOKS = ['easy', 'probably', 'maybe', 'unsure', 'no'];
// What a close-knit agent says the first time the roster outgrows them. Which of the three is theirs is fixed for
// good (the commander's three reasons, 2026-11-17: the smaller scale, the camaraderie, feeling like a number).
// {name} the agent, {was} the size they were used to, as a word.
export const CROWDED_REMARKS = [
  '{name} liked it better when there were {was} of you. A small outfit is a careful one, they say.',
  '{name} misses the days when everyone at the bay knew everyone.',
  '{name} says it is starting to feel like being a number here.',
];
export const SIZE_WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

// Why an agent feels as they do (1.71.0): everything that moves a mood is remembered with its cause, and the agent
// says the one or two that weigh most. Each cause reads one way when it has pleased them and another when it has
// soured them; null where it only ever goes one way. The traits behind it all stay hidden: the reason is the tell.
export const MOOD_WHY = {
  work: ['glad of the work', null],
  benched: [null, 'left at the bay while others went'],
  reined: [null, 'was reined in when they wanted to push a mission further'],
  hull: ['likes the ship they were given', 'did not like the ship they were given'],
  trained: ['glad of the training', null],
  won: ['missions have been going well', null],
  failed: [null, 'missions have been going wrong'],
  company: ['was sent in the company they like', 'was not sent in the company they like'],
  injured: [null, 'was hurt on a mission'],
  arrested: [null, 'was picked up and held'],
  freed: ['was brought home', null],
  exposed: [null, 'thinks the bay is drawing too much attention'],
  rooms: ['is lodged better than their record asks', 'thinks their record has earned better rooms'],
  address: ['likes their address', null],
  comrade: [null, 'a comrade was let go'],
  jealous: [null, 'thinks others are being favoured'],
  trainedOthers: [null, 'minds the training going to others'],
  ownShip: ['flies their own ship', 'minds what happened to their ship'],
  feud: ['has made it up with a comrade', 'has fallen out with a comrade'],
  backed: ['was backed in a quarrel', 'was not backed in a quarrel'],
  dayOff: ['was given a day off', 'was refused a day off'],
};
// A close-knit agent's own reason for minding a bigger roster: the same one of three as their remark.
export const CROWDED_WHY = ['liked it better when the outfit was smaller', 'misses everyone knowing everyone', 'feels like a number here'];

// What counted on a job, for the debrief: the sizes that decide what is worth saying. Every figure is a PLACEHOLDER.
export const AFTERWORD = {
  matters: 0.03,      // a part of the chances smaller than this is not worth a mention
  shown: 2,           // the most that are named on each side
  near: 0.08,         // the deciding roll came within this of going the other way
  easy: 0.4,          // or cleared its chance by this much
  longOdds: 0.5,      // a win sent under this chance was against the odds
  shouldWin: 0.65,    // a failure sent at this chance or better was bad luck
  readOff: 0.08,      // the master's read was this far from the truth, and a word away from it
};

// Long odds (1.72.0): a mission is long odds when even the best team the ready roster could field on it gets
// "Could get lucky, I suppose" or "NO WAY" from the master. It is judged on the best team, not the one sent, so
// that leaving a good agent at home cannot make a job long odds. A win on one pays for certain, on top of the
// job's own coin roll. Measured at the commander's pace (300 runs of 100 docks): taking these when they come up
// earns about 6 more coins per 100 docks, for 11 fewer wins and a death in one run in three.
export const LONG_ODDS = { under: 0.5, prize: { unsure: 1, no: 2 } };

// Things that come up at the bay (1.72.0): by chance at a dock that counts, one a day at most. Each answer's size
// is here; `plain` is the answer that asks nothing of the commander, which is also what an unanswered one gets when
// the day turns. Every figure is a PLACEHOLDER.
export const BAY_EVENTS = {
  chance: 0.2,
  kinds: {
    inspector: {
      title: 'An inspector is asking questions', text: 'A dock inspector wants to know why Bay 42 draws the power it does.', plain: 'lie',
      pay: 300, talk: { base: 0.35, perRank: 0.1, pass: -5, fail: 5 }, lie: 2,
    },
    feud: {
      title: 'Two of yours have fallen out', text: '{a} and {b} are not speaking.', plain: 'lie',
      back: 10, together: { now: -4, won: 12, failed: -6 }, lie: -3,
    },
    dayOff: { title: '{a} asks for a day off', text: '{a} wants a day away from the bay.', plain: 'later', grant: { mood: 10, minutes: 20 }, later: -3 },
    crate: { title: 'A crate off someone’s manifest', text: 'A crate of parts has come off someone else’s manifest on the dock, and nobody has claimed it.', plain: 'leave', salvage: 400, exposure: 3 },
    hull: { title: 'A hull, cheap, with a dirty title', text: 'A dealer on the dock has {hull} whose title will take longer than most to clean.', plain: 'pass', salvage: 600, cleanTicks: 2 },
    // The place's own heat (the commander, 2026-11-17: "when I think of someone talking about the place, I think of
    // the place's heat, like people are keeping an eye on it"): letting it lie risks the bay's exposure, not an agent's heat.
    talk: { title: 'Talk about pad 42', text: 'People on the concourse are asking what is behind pad 42.', plain: 'lie', low: -6, keeper: { coins: 1, exposure: -10 }, sticks: { chance: 1 / 3, exposure: 5 } },
  },
};

// ---- Bay 42a's levels: eight tracks, three levels each, paid in coins ----
export const TRACK_IDS = ['training', 'ships', 'gear', 'medical', 'intel', 'assessment', 'cover', 'maintenance'];
export const TRACKS = {
  training: { name: 'Training', runBy: 'the trainer' },
  ships: { name: 'Ships', runBy: 'the shipwright' },
  gear: { name: 'Gear', runBy: 'the quartermaster' },
  medical: { name: 'Medical', runBy: 'the doctor' },
  intel: { name: 'Intel and roster', runBy: 'the keeper and the board' },
  assessment: { name: 'Assessment', runBy: 'an assessor' },
  cover: { name: 'Cover', runBy: 'the keeper' },
  maintenance: { name: 'Maintenance', runBy: 'a mechanic', needs: 'ships' }, // the Runner's crew: needs a Runner
};
// What each level changes, indexed by the track's level 0 to 3. Every figure is a PLACEHOLDER.
export const TRAINING = { points: [40, 55, 70, 90], rankCap: [4, 6, 8, 10] }; // a session's points, and the rank training reaches
export const MEDICAL = { bayDocks: [null, 6, 4, 2] };                         // an injury ends after this many docks at the bay, or at the daily tick
export const INTEL = {
  // A dock's actions. Sending teams is one action, however many go from that dock (1.83.0).
  offers: [3, 4, 5, 5], roster: [3, 4, 5, 6], actionsPerDock: [1, 1, 1, 2],
  // How often new mission opportunities come up at a dock at the bay that counts, by the track's level. At every dock,
  // whatever the level (1.97.2, the commander's call: the bay is not on every sourcing run, and one dock in three at
  // the track's start left agents with nothing to do). From 1.74.0 it was a third, a half and two thirds, and every
  // dock at the top. Unused ones lapse when the day turns.
  newWork: [1, 1, 1, 1],
  newWorkWords: ['at every dock', 'at every dock', 'at every dock', 'at every dock'],
};
export const RUNNERS = [0, 1, 2, 2];                                          // Operation Runners owned, by the ships track's level
export const CLEAN_FASTER = [0, 0, 1, 1];                                     // ticks off a top-tier hull's title cleaning, by maintenance
export const ASSESS = { bands: [['low', 4], ['middling', 7], ['high', 11]] }; // a ceiling at or under each rank reads as this

// ---- the read of a candidate (1.83.0): how far their own skill could go, said in one of five words ----
// Made once, when they approach, by whoever reads for the bay: the keeper, or a veteran made master. It can be off,
// and the commander learns over time how far to trust it: none of this is shown or told, in the page, the FAQ or the
// changelog. PLACEHOLDERS, measured 2026-11-19.
export const RECRUIT_READ = {
  // Best first: each word, and the lowest ceiling in their own skill, in ranks, that it is said for.
  words: [['allTheWay', 9], ['goodFind', 7], ['something', 5], ['doubt', 3], ['notWorth', -Infinity]],
  margin: 3,              // the keeper with no assessment track: off by up to this many ranks either way
  perAssessLevel: 0.5,    // each level of the assessment track reads this much closer
  veteranMaster: 1,       // a veteran made master this much closer, by their record (READ.masterRecord)
  floor: 1,               // and never closer than this
  lean: 1.5,              // whoever reads rates a candidate of their own trade this much higher
};

// ---- the master's read: what the commander is told of a team's chances. Never the true figure ----
// The bay's master reads each mission on the board, and the read is off: by one error for the chance the job
// succeeds and one for the chance everyone gets out clean, each drawn when the mission goes up, anywhere within the
// margin, and kept while it is there. The margin's two ends are the commander's figures; the split is a PLACEHOLDER.
export const READ = {
  margin: 0.1,             // the keeper as master and no levels: off by up to this much either way
  veteranMaster: 0.04,     // a veteran made master reads this much closer
  // A master's read is earned by their record: all of that from this many missions flown, half from the lower mark,
  // none under it. A master made before anyone could be made one early counts as a veteran.
  masterRecord: [[50, 1], [10, 0.5]],
  perIntelLevel: 0.01,     // and each level of the intel and roster track, this much
  floor: 0.03,             // as close as the read ever gets
  slight: 0.05,            // a reason that moves the odds by less than this reads as "a little"
  strong: 0.1,             // and one that moves them this much or more as "a lot"
  // The commander is never shown a figure (their call, 2026-11-17): the read is boiled down to the master's word.
  // Each list is read in order: the first entry whose limit the read is under. The limits are PLACEHOLDERS.
  verdict: [['no', 0.3], ['unsure', 0.5], ['maybe', 0.65], ['probably', 0.85], ['easy', Infinity]], // will the job be won
  way: [['rough', 0.5], ['either', 0.75], ['clean', Infinity]],                                    // will everyone get out clean
  // How good the read itself is, by its margin: the first entry whose floor the margin is at or over.
  quality: [['rough', 0.09], ['fair', 0.06], ['good', 0.04], ['sharp', 0]],
};

// ---- the real run (1.69.0): what the game's journal feeds, and the commander's own work at the bay's station ----
// A real run is fed by the journal where a simulation is fed by its panel: docks, play time, on-foot missions, what
// is bought on foot, and the commander's name (1.73.0). Nothing else is read: never the credit balance.
export const JOURNAL = {
  quietGapSeconds: 2 * 60,   // a quiet stretch in the journal counts for this much play time at most
  alliedAt: 90,              // the game's own rating of the commander with a faction: Allied from here
  dayHours: 24,              // with no galaxy tick seen, the day turns by itself this long after it last turned
  minDayHours: 12,           // and it never turns twice within this long, whichever turned it
  primeFiles: 6,             // journals read back at start-up, to learn where things stand before anything is fed
  factionsKept: 80,          // standings remembered, the latest first
  systemsKept: 200,          // systems remembered with the factions last read there, the latest first (1.80.0)
  portsKept: 300,            // ports remembered with who ran each at the last dock there (1.80.0)
};

// ---- where Bay 42a can be (1.80.0): a port or outpost, never a settlement, a carrier or a megaship ----
export const PORTS = {
  concourse: 'socialspace',                // a dock whose services list this has a concourse, where on-foot mission givers stand
  notPorts: ['FleetCarrier', 'MegaShip'],  // never a home for the bay, concourse or not
};

// The people on a station's concourse whose names the commander can report. The add-on never names anyone the game
// shows on screen: until a name is typed in, each is only ever their role. {faction} is the run's aligned faction.
export const STATION_ROLES = {
  bartender: { label: 'The bartender', role: 'the bartender', named: '{name} at the bar' },
  trader: { label: 'The Pioneer Supplies trader', role: 'the Pioneer Supplies trader', named: '{name} at Pioneer Supplies' },
  contact: { label: "{faction}'s contact", role: "{faction}'s contact", named: "{name}, {faction}'s contact" },
};
export const PERSON_NAME_MAX = 40;

// Errands: the commander's own small jobs at the bay's station. Each is proved by a line the game writes, and pays
// salvage. One is open at a time, and one a day is asked at most. Every figure is a PLACEHOLDER.
// In the reasons, {trader} and {bartender} are filled with the name the commander reported, or with the role.
export const ERRANDS = {
  salvage: 300,
  kinds: {
    pioneer: {
      name: 'a purchase at Pioneer Supplies',
      ask: 'Buy anything at Pioneer Supplies at {station}.',
      reasons: [
        "The keeper wants the bay's people seen as ordinary custom. Buy something from {trader}, anything at all.",
        "A recruit's kit came up short. Anything bought from {trader} covers it, and the keeper will see it reaches them.",
        '{Trader} notices who stops coming by. Buy something, and stay a regular.',
      ],
    },
    bartender: {
      name: 'a trade at the bar',
      ask: 'Sell or trade anything at the bar at {station}.',
      // What a sale or a trade at a bar writes is from the journal manual: the commander's own journals held none
      // on 2026-11-17, so the page says the proof is untried until one has registered in the run.
      untried: true,
      reasons: [
        'Word crosses the bar before it reaches anyone else. Sell or trade something with {bartender}, and the keeper hears who has been asking after the bay.',
        'The keeper owes the bar a favour that coins cannot settle. Do some business with {bartender} and it is square.',
        "A parcel for the bay came in with the bar's stock. Sell or trade something with {bartender}, so that collecting it looks like nothing.",
      ],
    },
  },
};

// The contact's work: now and then the aligned faction's contact at the bay's station has work worth more than the usual
// coins. The game never says who offered a job, only which faction it was for, so the proof is an on-foot mission for
// the aligned faction, taken while docked at the bay's station, and completed. Every figure is a PLACEHOLDER.
export const CONTACT_WORK = {
  chance: 1 / 6,                 // at each counted dock at the bay, with nothing on offer and no rest running
  restDays: 3,                   // daily ticks after one ends before another can come up
  standsDays: 3,                 // an offer nobody has taken up lapses after this many daily ticks
  prizes: [['coins', 60], ['hull', 25], ['level', 15]],
  coins: 3,                      // the coin prize, on top of the mission's own coins
  hullTier: [50, 30, 15, 5],     // how likely the prize hull is of each tier, among the tiers the hangar can take
  asks: [
    '{Contact} at {station} has work they want done quietly. Take one of their on-foot missions there and see it through.',
    '{Contact} at {station} is short of hands they can trust. Take any on-foot mission from them there and finish it.',
    '{Contact} at {station} has asked after you. Any on-foot mission taken from them there, and completed, counts.',
  ],
};

// ---- fast-forward's plain play ----
export const AUTOPLAY = {
  passBelow: 0.5,     // it passes on a mission when its best team's chance to succeed is under this
  repairBelow: 50,    // it repairs a ship whose condition is under this, when the salvage is there
  darkAt: 75,         // it goes dark when the bay's exposure reaches this
};

// ---- a candidate: hidden quality sets the start and the ceiling. Every figure is a PLACEHOLDER ----
// The pool is weak and wide: three in ten are washouts who start low and stop early, half are solid, and one in
// five is a natural who can reach the top of the ladder. They look alike on the day; what differs is where each
// skill stops. `ceiling` figures are ranks above where the skill STARTS.
export const CANDIDATE = {
  quality: ['washout', 'solid', 'natural'],
  weight: [0.3, 0.5, 0.2],
  own: { washout: [40, 180], solid: [120, 300], natural: [220, 380] },
  ownCeiling: { washout: [0, 2], solid: [2, 5], natural: [5, 8] },
  other: [0, 120],
  otherCeiling: { washout: [0, 2], solid: [0, 2], natural: [1, 3] },
  piloting: [100, 170],               // everyone can fly: nobody starts under the second rank, a pilot least of all
  pilotingCeiling: [1, 3],
  // Not every candidate starts at the bottom (the commander's call, 2026-11-17). An experienced one starts at the
  // fourth or fifth rank of their own skill, and is never a washout. A senior starts at the sixth or seventh, and
  // their own skill is certain to be able to reach the top of the ladder: the find that makes a run. How often each
  // turns up is a PLACEHOLDER; what each costs is in COINS.recruitBy.
  tiers: {
    ordinary: { name: 'Ordinary' },
    experienced: { name: 'Experienced', chance: 1 / 8, own: [400, 599], other: [60, 220], piloting: [150, 260] },
    senior: { name: 'Senior', chance: 1 / 25, own: [600, 799], other: [120, 300], piloting: [200, 320], ownCeiling: 'top' },
  },
  provenQuality: { quality: ['solid', 'natural'], weight: [0.7, 0.3] },   // an experienced or senior candidate's
};

// ---- ribbons and nicknames: from an agent's own record ----
export const RIBBONS = {
  first: { name: 'First mission', text: 'Their first mission won.' },
  ten: { name: 'Ten missions', text: 'Ten missions flown.' },
  fifty: { name: 'Fifty missions', text: 'Fifty missions flown.' },
  hundred: { name: 'A hundred missions', text: 'A hundred missions flown.' },
  odds: { name: 'Against the odds', text: 'Won a mission sent with less than a 30% chance to succeed.' },
  iron: { name: 'Iron', text: 'Took the riskiest part of a high-risk mission, and it was won.' },
  ghost: { name: 'Ghost', text: 'Ten missions in a row with a clean way out.' },
  scar: { name: 'Scar', text: 'Hurt three times, and still on the roster.' },
  walked: { name: 'Walked out', text: 'Picked up, and brought home.' },
  elite: { name: 'Elite', text: 'Reached Elite in their own skill.' },
  peak: { name: 'Peak', text: 'Went as far as they could in their own skill.' },
  martini: { name: 'Martini', text: 'A mission done from the reserve.' },
  score: { name: 'Settled', text: 'Went on the mission that settled the score for one of the crew.' },
};
// One nickname per agent: the first of these ribbons they earn names them.
export const NICKNAMES = { ghost: 'the Ghost', odds: 'Longshot', scar: 'Ironside', iron: 'the Closer', fifty: 'Old Hand' };
export const RIBBON_AT = { ten: 10, fifty: 50, hundred: 100, ghostRun: 10, scars: 3, eliteRank: 8 };

// ---- a death, and the score it leaves (1.76.0). Every figure is a PLACEHOLDER ----
export const PAYBACK = {
  // Who the people behind a job turn out to be: the add-on's own names, nobody the game shows.
  crews: [
    'the Marrow Line', 'the Coldwater Syndicate', 'the Ashgrove crew', 'the Iron Tithe', 'the Pell Street crew', 'the Quiet Hand',
    'the Drift Wardens', 'the Hollins outfit', 'the Saltmen', 'the Grey Tally', 'the Sixth Gate', 'the Brannock crew',
    'the Thornfield outfit', 'the Lowmark Combine', 'the Cinder Club', 'the Dunmore crew', 'the Velvet Hook', 'the Merrow crew',
    'the Slate Assembly', 'the Black Ledger',
  ],
  days: 3,            // daily ticks an agent who worked with the fallen stays set on the score
  closeBonus: 2,      // up to this many more for the closest: one for every `perJobs` jobs they did together
  perJobs: 4,
  hardenedLess: 2,    // a hardened agent lets it go this many ticks sooner (never under one)
  heat: 1,            // degrees of heat on every job while set on a score, until hardened: they are not careful about it
  edge: 0.08,         // on the score job, for a team with someone who wants it: as much as a specialization's edge
  hardenLosses: 2,    // losses lived through before an agent is hardened
  hardenMissions: 40, // or missions flown
  moments: 3,         // the most of the fallen's own record kept on the wall
};
// The last word over the fallen: {first} their first name, {killers} the crew behind it, {jobs} the jobs the speaker
// did with them. Hard and short, and a vow. Never a pronoun that guesses at anyone.
export const LAST_WORDS = {
  general: [
    '{first} never once asked what a mission paid. {killers} are about to find out what this one costs.',
    'We came home without {first}. {killers} will not be that lucky.',
    '{first} had my back for {jobs}. Next mission, I have theirs, and it starts with {killers}.',
    'Nobody kills one of ours and walks away. Put {killers} on the board.',
    '{first} would want the work finished. Then we finish {killers}.',
    'Put {first} on the wall. {killers} go under it.',
  ],
  bySpec: {
    advocate: ['{first} talked us out of more trouble than they ever talked us into. {killers} do not get a conversation.'],
    marksman: ['{first} never needed a second shot. {killers} will not get a second chance.'],
    enforcer: ['{first} always went through the door first. This time we go through theirs: {killers}.'],
    infiltrator: ['{first} got us in and out of places nobody comes back from. {killers} are about to learn how.'],
    lifter: ['{first} could carry anything out of anywhere. We are carrying this one to {killers}.'],
    spy: ['{first} knew everything about everyone. Now we know about {killers}.'],
    saboteur: ['{first} could take anything apart. {killers} are next.'],
    persuader: ['{first} could talk anyone into anything. {killers} are past talking to.'],
    combat_pilot: ['{first} flew us out of worse than this. Now we fly straight at {killers}.'],
    evasion_pilot: ['{first} always found the way home. {killers} will not find a way out.'],
  },
  keeper: ["{first} worked out of this bay. That makes {killers} the bay's business."],
};

// ---- names: the add-on's own people and ships; nobody the game shows on screen ----
// A hundred of each (1.84.0; there were 28, and a run soon had two agents sharing a first name or a surname). The
// first 28 of each are the old lists, in their old order. Each is one word in plain letters: a name is told apart
// into its two parts at the space (core.js agentName).
export const FIRST_NAMES = [
  'Ada', 'Bram', 'Calla', 'Dev', 'Esme', 'Finn', 'Greta', 'Hale', 'Ines', 'Jory', 'Kasia', 'Lev', 'Mara', 'Nico', 'Oona', 'Pax', 'Quill', 'Rhea', 'Soren', 'Tamsin', 'Uli', 'Vera', 'Wim', 'Xan', 'Yara', 'Zeno', 'Idris', 'Lior',
  'Efua', 'Adaeze', 'Nia', 'Zawadi', 'Thandi', 'Laila', 'Nadia', 'Ayla', 'Shirin', 'Priya', 'Meera', 'Asha', 'Aiko', 'Mei', 'Hana', 'Linh', 'Aroha', 'Camila', 'Lucia', 'Ximena', 'Nayeli', 'Freya', 'Anouk', 'Ilse', 'Zora', 'Yael',
  'Kofi', 'Chidi', 'Sekou', 'Juma', 'Sipho', 'Themba', 'Samir', 'Karim', 'Yusuf', 'Emre', 'Darius', 'Omid', 'Arjun', 'Ravi', 'Rohan', 'Kenji', 'Hyun', 'Minh', 'Manu', 'Sione', 'Mateo', 'Rafael', 'Diego', 'Joaquin', 'Luka', 'Teodor',
  'Ayo', 'Femi', 'Amani', 'Tendai', 'Deniz', 'Kiran', 'Yuki', 'Jun', 'Bao', 'Sora', 'Ren', 'Tao', 'Ira', 'Eden', 'Shay', 'Sasha', 'Kai', 'Jules', 'Rio', 'Ari',
];
export const LAST_NAMES = [
  'Achterberg', 'Bexley', 'Corran', 'Dray', 'Eklund', 'Farrow', 'Galt', 'Hesk', 'Imre', 'Jarrah', 'Kell', 'Lazar', 'Marrin', 'Novak', 'Okoro', 'Pryce', 'Quist', 'Rourke', 'Sable', 'Tolliver', 'Underhay', 'Voss', 'Wray', 'Yarrow', 'Zell', 'Brandt', 'Castellan', 'Devane',
  'Mensah', 'Adeyemi', 'Diallo', 'Owusu', 'Nwosu', 'Bello', 'Sesay', 'Traore', 'Otieno', 'Mwangi', 'Tesfaye', 'Abebe', 'Dlamini', 'Nkosi', 'Mokoena', 'Ndlovu', 'Haddad', 'Mansour', 'Karimi', 'Tehrani', 'Khoury', 'Saleh', 'Amrani', 'Darwish',
  'Demir', 'Aksoy', 'Arslan', 'Petrosyan', 'Beridze', 'Iyer', 'Rao', 'Mehta', 'Nair', 'Joshi', 'Desai', 'Pillai', 'Perera', 'Chen', 'Tanaka', 'Park', 'Nguyen', 'Watanabe', 'Huang', 'Kwon', 'Takeda', 'Zhao', 'Santos', 'Reyes', 'Wijaya', 'Rahman',
  'Fonoti', 'Kealoha', 'Parata', 'Ochoa', 'Quintero', 'Cardenas', 'Herrera', 'Ibarra', 'Arroyo', 'Duarte', 'Horvat', 'Lindqvist', 'Halvorsen', 'Aalto', 'Fontaine', 'Brennan', 'Szabo', 'Popescu', 'Janssen', 'Mizrahi', 'Ganbaatar', 'Baptiste',
];
export const SHIP_NAMES = ['Quiet Margin', 'Long Shadow', 'Pale Lantern', 'Second Wind', 'Low Tide', 'Borrowed Time', 'Night Ferry', 'Thin Ice', 'Cold Harbour', 'Last Light', 'Soft Landing', 'Dead Reckoning', 'Paper Moon', 'Slow Burn', 'Grey Heron', 'Small Hours', 'Loose Change', 'Back Road', 'False Dawn', 'Still Water', 'Short Straw', 'Old Habit', 'Winter Coat', 'Stray Signal', 'Black Kite', 'Half Measure', 'Spare Key', 'Far Lamp', 'Dry Thunder', 'Hollow Reed', 'Blind Corner', 'Late Train', 'Salt Road', 'Narrow Door', 'Second Guess', 'Open Secret', 'Dry Season', 'Quiet Word', 'Long Odds', 'Slack Water', 'Cold Start', 'Plain Sight'];
export const SHIP_NAME_MAX = 28;

// ---- debriefs: short pre-written lines. {kind} the job, {lead} the agent on the riskiest job ----
export const DEBRIEF = {
  success: [
    'The {kind} is done. {lead} took the hard part and it held.',
    'Clean work on the {kind}. Nobody else knows how it was done.',
    '{lead} reports the {kind} went to plan.',
    'The {kind} is finished.',
  ],
  failure: [
    'The {kind} fell apart before {lead} could finish it.',
    'No result on the {kind}. The other side was ready for it.',
    '{lead} called the {kind} off before it got worse.',
    'The {kind} failed. Nothing to show for it.',
  ],
};
