// What the Dark Lepus page is handed and what it is shown. The shapes mirror view() in server/lepus/view.js.
//
// This folder imports nothing from the app: whatever it needs from its host arrives through LepusHost.

/** The two things the page needs from whatever app it lives in. */
export interface LepusHost {
  /** The URL to ask for an /api/lepus/... path (the host adds whatever it needs to let the request through). */
  apiUrl(path: string): string;
  /** Call `handler` whenever the run may have changed somewhere else. Returns the way to stop. */
  onChange(handler: () => void): () => void;
}

export type Risk = 'low' | 'medium' | 'high';
/** `debrief`: back, with the debrief still to collect. `held`: picked up. `veteran`: standing down. `cleaning`: a ship waiting on its title. */
export type CrewStatus = 'ready' | 'reporting' | 'out' | 'debrief' | 'injured' | 'held' | 'veteran' | 'cleaning';
export type Mood = 'pleased' | 'content' | 'sour';
export type Band = 'low' | 'middling' | 'high';
export type ConditionBand = 'sound' | 'worn' | 'damaged' | 'failing';
export type ExposureBand = 'low' | 'rising' | 'high' | 'critical';

/**
 * `progress` is the percentage to the next rank: 100 once the skill has stopped. `peaked`: it has reached its ceiling,
 * and the commander has been told. `lift`: ranks lent by the bay's master. `band`: the assessor's reading of the
 * ceiling. `standing`: where this agent's ceiling ranks among the roster's.
 */
export interface SkillView {
  id: string; name: string; ladder: string; rank: number; rankName: string; progress: number;
  peaked: boolean; lift: number; band: Band | null; standing: { place: number; of: number } | null;
}
/** Simulation debug view only: the rank a skill stops at. */
export interface CeilingView { id: string; rank: number; rankName: string }
/** Simulation debug view only: what a real run never shows. */
export interface HiddenView { quality: string | null; traits: Record<string, number>; tenure: string; mood: number; sourFor: number; company: string; load: number }
/** Rested or worn: sharp (worked within the last day, and not tired), fresh, tired or worn out. */
export type Rest = 'sharp' | 'fresh' | 'tired' | 'wornOut';
/** How an agent stands with the bay's master, from the jobs the two of them did together. */
export type Stance = 'trusts' | 'atOdds' | 'neutral';
export interface Most { name: string; times: number }

/** How the roster would stand with one agent as the bay's master, from the jobs each has done with them. */
export interface MasterStance { trusts: string[]; atOdds: string[]; neutral: number }
/**
 * What making an agent the bay's master would mean. `price` is nothing when they are standing down. `read`: how much
 * of a veteran's closer read of a team their record has earned. The lift goes to anyone ranked under `rankName`.
 */
export interface MasterOffer extends MasterStance { price: number; blocked: string | null; skillName: string; rankName: string; read: 'full' | 'half' | 'none' }
/** One way of making room for a candidate: what it costs in all, the recruit's coin included, and what stops it. */
export interface RoomPrice { total: number; blocked: string | null }

export interface GearPiece { grade: number; damaged: boolean; max: number; nextPrice: number | null; repairPrice: number | null }
/** One line of an agent's own record. `day` is null for something from before records were kept. */
export interface StoryLine { day: number | null; kind: string; text: string }
/** Two agents who have been on a job together. `aState` and `bState`: still on the roster, now the master, or gone. */
export interface BondView {
  a: string; b: string; aState: 'here' | 'master' | 'gone'; bState: 'here' | 'master' | 'gone';
  jobs: number; won: number; failed: number; last: { kind: string; day: number; result: 'won' | 'failed' | 'pulled out' } | null;
}
/** The crew's shared history: how the group has done since the bay was bought, and every pair that has worked together. */
export interface CrewView {
  days: number; sent: number; won: number; failed: number; pulledOut: number; killed: number; left: number; stoodDown: number;
  bonds: BondView[];
}
export interface Ribbon { id: string; name: string; text: string }

export interface AgentView {
  id: string; name: string; nickname: string | null; spec: string; specName: string; bestAt: string;
  /** Their own picture (1.82.0): agent-<spec>-<face>. */
  face: number | null;
  /** The read they were given when they approached (1.83.0); none for those who joined before. */
  read: RecruitRead | null;
  /** The skill their specialization stands on. */
  ownSkill: string;
  /** Set on a score (1.76.0): the crew they want, for whom, and the daily tick they let it go on. */
  wants: { killers: string | null; fallen: string | null; untilDay: number } | null;
  /** Losses lived through, or long service, have made them cold about it: no heat from wanting a score. */
  hardened: boolean; losses: number;
  /**
   * Out on a mission, or back with its debrief waiting (1.77.0): which mission, the phase it is in ('back' once it is
   * home), the play time to go in minutes, and whether the team is holding for the commander's word.
   */
  job: { missionId: string; kindName: string; phase: 'in' | 'job' | 'out' | 'low' | 'done' | 'back'; minutes: number; waiting: boolean } | null;
  /** The ship that has become theirs, by name (1.77.0). */
  theirShip: string | null;
  /** Who they fell out with and are to go out with next, by name (1.84.1): null for everyone else. */
  fellOutWith: string | null;
  status: CrewStatus; reserve: boolean; readyInSeconds: number | null;
  /** Away from the bay for a while and due back, as on a day off: null for a recruit who has yet to report. */
  awayOn: string | null;
  skills: SkillView[];
  record: { missions: number; successes: number; riskiest: number; injuries: number; arrests: number };
  joinedDay: number; flownMost: Most | null;
  heat: number; mood: Mood; notice: boolean;
  /** Why they feel as they do, in their own words: "Unhappy: left at the bay while others went." Null when there is nothing to say. */
  moodSays: string | null;
  /** How they are on top of what they can do. `home`: a residence of their own, or null for the den's shared rooms. */
  rest: Rest; home: 'quiet' | 'fine' | null; stance: Stance;
  /** For a veteran who is standing down: who would work better under them as master, who worse, and how many have too little history. */
  asMaster: MasterStance | null;
  /** Making them the bay's master, at any point in their time with it. Null for the 07. */
  master: MasterOffer | null;
  gear: { weapon: GearPiece; suit: GearPiece };
  ribbons: Ribbon[];
  /** Their own record, newest first, and who they have worked with most. */
  story: StoryLine[];
  closest: { name: string; jobs: number; won: number; failed: number } | null;
  allPeaked: boolean; assessed: boolean;
  /** What a potential check costs in salvage, when one can be bought for this agent. */
  checkPrice: number | null;
  held: { day: number; kind: string; bail: number } | null;
  /** Docks at the bay until an injury ends, when the bay has a medical track. */
  healsInDocks: number | null;
  elite3: string | null; canBuyRank: string[];
  /** Null outside a simulation's debug view: a real run never shows them. */
  ceilings: CeilingView[] | null;
  hidden: HiddenView | null;
}

export interface HullView {
  id: string; name: string; role: string; roleLabel: string; seats: number;
  tier: number; tierName: string; price: number; cleanTicks: number; flashy: boolean;
}
export interface HullOffer extends HullView { blocked: string | null }

export interface ShipView extends HullView {
  hull: string; hullName: string; status: CrewStatus; readyInSeconds: number | null;
  condition: number; band: ConditionBand; repairCost: number; scrapValue: number; repairs: number;
  missions: number; flownMostBy: Most | null; broughtBy: string | null;
  /** Its own record, newest first (1.77.0). */
  story: { day: number; text: string }[];
  /** The agent it has become the ship of, once they have flown it often enough: their name and id. */
  owner: string | null; ownerId: string | null;
  /** Its fittings (1.78.0): levels of heat sinks and thrusters (`speed`) and of shields and weapons (`arms`). */
  fit: { speed: number; arms: number };
  /** What the next level of each line costs in salvage, or why it cannot be had. */
  fitting: Record<FitLine, { price: number | null; blocked: string | null }>;
  /** How much of its lift on the odds ceiling it has in the state it is in: null when it has none to give. */
  lift: 'full' | 'half' | 'none' | null;
  /** Its plaudits, in the order earned (1.79.0): honours from its own record. They change no odds. */
  plaudits: { id: string; name: string; text: string; day: number }[];
  /** A specialist hull's nickname, given by its first plaudit of its own kind. A general hull never has one. */
  nickname: string | null;
  /** A bar on its card for every ten missions. */
  tally: number;
}

/** The two lines of fittings (1.78.0). */
export type FitLine = 'speed' | 'arms';

/** `hull`: the ship's hull, for its icon; null when the ship is gone or there was none. */
export interface TeamMember {
  agent: string | null; ship: string | null; hull: string | null; riskiest: boolean;
  /** Flew their ship (1.76.0). Teams sent before pilots were named have nobody marked. */
  pilot?: boolean;
}

/**
 * The master's read of a team's chances, as the commander is told it: a word on whether the job will be won and a
 * word on the way out, never a figure. `by` is whose read it is (null for a team sent before reads existed).
 * `grade` is how good the read is. The figures behind the words (`win`, `clean`, `margin`) come only with a
 * simulation's debug view.
 */
export type Verdict = 'no' | 'unsure' | 'maybe' | 'probably' | 'easy';
export type Way = 'rough' | 'either' | 'clean';
export type ReadQuality = 'rough' | 'fair' | 'good' | 'sharp';
export interface Read { verdict: Verdict; way: Way; by: string | null; grade?: ReadQuality; win?: number; clean?: number; margin?: number }
/** One thing that is for a team or against it, without the figure: `key` is the part of the odds it comes from. */
export interface Reason { key: string; side: 'for' | 'against'; size: 'slight' | 'plain' | 'strong' }

export interface MissionView {
  id: string; kind: string; kindName: string; risk: Risk; minutes: number;
  /** The job's level: a rank (0 to 10) on the main skill's ladder, and that rank's name. */
  level: number; levelName: string;
  status: 'out' | 'back' | 'collected'; team: TeamMember[];
  /** Which team home it was, counted through the run (1.84.0): debriefs are listed by it. Null while the team is out. */
  backOrder?: number | null;
  approach: 'quiet' | 'loud'; profile: 'quiet' | 'high';
  /** What the commander was told of the team's chances when it was sent. */
  read: Read;
  /** Sent on long odds for the whole ready roster: the master's word on its best team. A win pays for certain. */
  longOdds: LongOddsWord | null;
  /** Simulation debug view only: the true chances the team was sent at, and the read behind the master's word. */
  truth?: { odds: number; clean: number; read: { win: number; clean: number } | null };
  /** Each phase's result, as it happens. */
  track: { in: 'clean' | 'seen' | null; job: 'won' | 'failed' | 'dropped' | null; out: 'clean' | 'hot' | 'bought' | 'low' | 'cooled' | null };
  /** While the team is out: the phase it is in ('low' is lying low on the way out) and the play time left in it. */
  phase?: 'in' | 'job' | 'out' | 'low' | 'done';
  remainingSeconds?: number | null;
  /** The question the team is holding on, if any. */
  question?: Question | null;
  /** Simulation debug view only: what the debrief will say. */
  sealed?: {
    success: boolean; aborted: boolean; coins: number; salvage: number; exposure: number;
    injured: (string | null)[]; dead: string | null; arrested: (string | null)[];
    shipsLost: (string | null)[]; shipsDamaged: (string | null)[]; gear: string[];
  };
  /** `counted`: the debrief's account of who and what made the difference, in words. Empty for older debriefs. */
  /** `collectedAt`: the play time it was collected at (1.77.0); null for a debrief collected before that was kept. */
  debrief?: { lines: string[]; counted: string[]; success: boolean; aborted: boolean; coins: number; salvage: number; day: number; lost?: Memorial | null; saluted?: boolean; collectedAt?: number | null };
}

/** `call` is the master's word on a choice that is a gamble; `truth` the true chance, in a simulation's debug view only. */
export interface Choice { id: string; label: string; note: string; call: Verdict | null; truth: number | null; coins: number | null; minutes: number | null; canAfford: boolean }
export interface Question { key: string; title: string; text: string; heldSeconds: number; choices: Choice[] }

export interface Offer {
  kind: string; kindName: string; risk: Risk; minutes: number;
  /** The job's level: the rank (0 to 10) the team is measured against, named on the main skill's ladder. */
  level: number; levelName: string;
  main: string; mainId: string; second: string | null; secondId: string | null;
  edge: string[]; edgeIds: string[]; wants: string | null; wantsRole: string | null;
  /** How the team goes in and comes out, and what that wants. */
  approach: 'quiet' | 'loud'; approachHull: string; approachRole: string; approachPilot: string;
  /** Work where more guns in space help: each ship after the first adds a little, unless it is a cargo hull. */
  wing: boolean;
  /** High-profile work heats the team and exposes the bay. */
  profile: 'quiet' | 'high';
  /** Work the board offers only for cause: a breakout for someone held, a cover-up. */
  special: 'breakout' | 'coverup' | 'revenge' | null; target: string | null;
  /** What a win brings: salvage for certain, and a coin at this chance. */
  salvage: number; coinChance: number; coins: number;
  /** Who it is for and against (1.80.0): factions of the bay's system. A job for a rival of the aligned faction pays 150%. */
  giver: string | null; against: string | null; rival: boolean;
  /** The target's word for the organization, when it is wary of it or worse. */
  againstWord: string | null;
  /** The work is against the commander's own aligned faction (1.84.2). */
  againstLead: boolean;
  /** Their leaders, when the commander has named them (1.81.0), and the keys their pictures go by. */
  giverLeader: string | null; againstLeader: string | null; giverKey: string | null; againstKey: string | null;
  /**
   * Long odds: even the best team the ready roster could field gets "Could get lucky, I suppose" or "NO WAY" from the
   * master. A win then pays `coins` for certain, on top of the rest. Null otherwise.
   */
  longOdds: { word: LongOddsWord; coins: number } | null;
}
/** The master's two words that make a mission long odds. */
export type LongOddsWord = 'unsure' | 'no';
/** What whoever read for the bay said of a candidate when they approached (1.83.0), best first. */
export type RecruitWord = 'allTheWay' | 'goodFind' | 'something' | 'doubt' | 'notWorth';
export interface RecruitRead { word: RecruitWord; by: string }

export interface CandidateView {
  name: string; spec: string; specName: string; bestAt: string; skills: SkillView[]; assessed: boolean;
  /** The picture they come with (1.82.0). */
  face: number | null;
  /** What whoever reads for the bay makes of them (1.83.0). */
  read: RecruitRead | null;
  /** The skill their specialization stands on. */
  ownSkill: string;
  /** Null outside a simulation's debug view. */
  ceilings: CeilingView[] | null; hidden: HiddenView | null;
  hull: string; hullName: string; hangarFull: boolean; canAccept: boolean; reason: string | null;
  /** What they are, and what taking them on costs: most are ordinary; now and then one is experienced, and rarely senior. */
  tier: CandidateTier; tierName: string; price: number;
  /** The roster is full: taking them on means making room, and `room` lists every way to. */
  full: boolean;
  room: {
    /** A bigger roster: the next level of the Intel and roster track. Null at its top. */
    expand: (RoomPrice & { level: number; roster: number; trackName: string }) | null;
    /** Each agent on the roster, and the ways they could give up their seat. */
    agents: { id: string; name: string; specName: string; status: CrewStatus; ways: (RoomPrice & { how: 'swap' | 'master' | 'reserve' | 'walk' })[]; asMaster: MasterStance }[];
  } | null;
}

export type CandidateTier = 'ordinary' | 'experienced' | 'senior';

/**
 * Something that has come up at the bay, waiting on an answer. Each answer says what it takes (`coins`, `salvage`)
 * and what stops it; one of them always asks nothing. Left unanswered, it is let lie when the day turns.
 */
export interface EventView {
  key: string; title: string; text: string; day: number;
  choices: { id: string; label: string; note: string; coins: number | null; salvage: number | null; blocked: string | null }[];
}

export interface TrackView {
  id: string; name: string; runBy: string; level: number; max: number; price: number | null; canBuy: boolean;
  /** What stands in the way of the next level beyond docking and coins (the Runner the maintenance track needs); null otherwise. */
  reason: string | null;
  /** What each level does, level 0 to 3. */
  lines: string[];
  /** What whoever is master says of this track while the bay is running into what it can do (1.84.2), and who says it. */
  suggests: string | null; suggestsBy: string | null;
}

export interface BayView {
  station: string; boughtDay: number; docked: boolean; actionOpen: boolean; actionsLeft: number; actionNote: string; nextActionInSeconds: number;
  exposure: { value: number; band: ExposureBand; coverupAt: number };
  dark: { untilDay: number; ticksLeft: number } | null;
  canGoDark: boolean; darkCut: number; darkTicks: number;
  /** Its system (1.80.0), and why it is dark when the rules that let it be here no longer hold. */
  system: string | null; shut: string | null;
  /** `face`: which of the two pictures an agent who holds the seat is shown with, once the commander has picked one (1.88.0). */
  master: { name: string; keeper: boolean; lift: boolean; nickname: string | null; skill: string | null; skillName: string | null; rankName: string | null; face: 'f' | 'm' | null };
  /** Whose read of a team it is, and how good it is. */
  read: { by: string; grade: ReadQuality };
  /** The den's shared rooms: the level they are at, every level with what a night there takes off, and how much a day off counts. */
  lodging: { level: number; rooms: { id: string; name: string; rest: number; price: number }[]; dayOff: number };
  berths: { total: number; used: number; runners: number; runnerBerths: number; higher: number; bayBerths: number };
  tracks: TrackView[];
  /** Dark Lepus has gone to ground (1.85.0): the bay is closed for the rest of the run, and nothing starts there. */
  closed: boolean;
}

/**
 * Dark Lepus's legend (1.85.0): its tier in words, and where it stands on a meter that runs to the top tier
 * (`share`, 0 to 1; each tier's `from` is where it starts along the meter). The page draws no figures from it.
 */
export interface LegendView {
  tier: string; name: string; index: number; top: boolean; share: number;
  tiers: { id: string; name: string; from: number }[];
}

/**
 * Orion's hunt (1.85.0), as far as the page is told: the keeper's word for how near it is and what he says of it,
 * and whether a false trail can be laid (`trail` is null once the reckoning has come). Never where it stands.
 */
export interface HuntView {
  stage: 'far' | 'trail' | 'close' | 'door' | 'here' | 'over' | 'ground';
  word: string; says: string;
  trail: { coins: number; can: boolean; blocked: string | null; laid: number } | null;
}

/** One part of the score: what is counted, what one of it is worth, and what that comes to. */
export interface ScorePart { id: string; label: string; n: number; each: number; points: number }
/** The run's end (1.85.0): how the reckoning went, the legend's tier then, and the score as it was counted, once. */
export interface FinalView {
  id: string; mode: 'sim' | 'real'; ending: 'untouchable' | 'ground'; endingName: string; tier: string; tierName: string;
  day: number; dock: number; playSeconds: number; score: number; parts: ScorePart[];
}
/** A past run's end, from the scores file beside the saves: a run's end with when it was kept. */
export interface PastRun extends FinalView { savedAt?: string }

/** The page's tabs. */
export type TabId = 'board' | 'agents' | 'hangar' | 'bay' | 'ledger' | 'journal';

/**
 * One thing that needs the commander. `tier` is how pressing: 0 the reckoning and Orion's hounds through the door
 * (1.85.0), 1 a mission event, 2 a candidate, 3 a random event,
 * 4 their own work at the station, 5 an agent, 6 upkeep. `art` names its picture slot in the lepus-art folder, and
 * `tab` the tab that deals with it. A team's question and something that has come up at the bay carry their answers
 * (`answer` names the action that gives one), a question's each with the master's word on it.
 */
export interface Need {
  tier: number; id: string;
  kind: 'question' | 'exposed' | 'back' | 'candidate' | 'event' | 'errand' | 'contact' | 'veteran' | 'notice' | 'held' | 'sour' | 'repair' | 'train' | 'suggest' | 'hunt' | 'reckoning';
  art: string; tab: TabId; title: string; text: string;
  missionId?: string;
  /** The agent it is about: the Agents tab opens on them. */
  agentId?: string;
  answer?: 'decide' | 'answerEvent';
  choices?: { id: string; label: string; note: string; call: Verdict | null; coins: number | null; salvage: number | null; canAfford: boolean; blocked: string | null }[];
}

/** One of a station's people: who they are, and the name the commander reported for them (null until they have). */
export interface PersonRole { id: 'bartender' | 'trader' | 'contact'; label: string; name: string | null }

/**
 * What only a real run has: where the game's journal has the commander, and their own work at the bay's station.
 * `place`: docked, on foot at the station they are docked at, away (left since the last dock), or unknown (no dock
 * seen since the run began). Times are ISO strings from the journal.
 */
export interface RealView {
  startedAt: string | null; heardAt: string | null; inGame: boolean;
  /** Whose run it is, by the name the game gives; and whether another commander is in the game on this computer now. */
  commander: string | null; otherCommander: boolean;
  place: 'unknown' | 'docked' | 'onFoot' | 'away';
  dayTurnedAt: string | null; tickSeen: boolean; quietGapMinutes: number; dayHours: number;
  /** The station whose people matter: the bay's, or before there is one the aligned-faction station docked at. */
  people: {
    station: string; forBay: boolean; canName: boolean; named: number; of: number; roles: PersonRole[];
    /** The aligned faction's leader (1.81.0), named from its services screen. */
    leader: { faction: string; name: string | null };
  } | null;
  /** `untried`: the journal line that proves it has not registered in this run yet. */
  errand: { kind: string; name: string; text: string; ask: string; salvage: number; untried: boolean } | null;
  errandNote: string; errandsDone: number;
  /** `taken`: on-foot jobs in hand that count toward it. */
  contact: { text: string; prize: string; daysLeft: number; taken: number } | null;
  contactNote: string; contactJobsDone: number;
}

/** What beginning a real run needs: the factions the journal has shown the commander's standing with, Allied first. */
export interface Setup {
  /** Each with the ports and outposts it ran at your last dock at each, and its rivals: the factions seen where it is (1.80.0). */
  factions: { name: string; standing: string; allied: boolean; ports: { station: string; system: string | null }[]; rivals: string[] }[];
  heardAt: string | null; inGame: boolean;
  /** The commander the journal has now: the run that begins follows them. */
  commander: string | null;
  docked: { station: string; faction: string | null } | null;
  rules: { onFootMission: number; onFootRival: number; bay: number; quietGapMinutes: number; dayHours: number };
}

export interface RollRow { n: number; at: number; day: number; what: string; chance: number | null; value: number | null; result: string }
export interface LedgerRow { at: number; day: number; cur: 'coins' | 'salvage'; delta: number; why: string; balance: number }
/**
 * One line of the wall. A ship that was someone's own carries a score (1.77.0): `killers`, the crew behind its loss,
 * and whether that was settled or let go.
 */
export interface WallRow {
  kind: 'agent' | 'ship' | 'left' | 'retired' | 'bay'; name: string; detail: string; day: number; text: string; memorial?: Memorial;
  score?: string; killers?: string; settled?: { by: string[]; day: number } | null; closed?: boolean;
}

/**
 * An agent who did not come back (1.76.0): what the wall keeps of them. A death from before memorials has only what
 * its save still held, so any part can be missing.
 */
export interface Memorial {
  name: string; spec: string | null; specName: string | null; nickname: string | null; rank: number | null; tier: 'ordinary' | 'experienced' | 'senior';
  /** Their own picture (1.82.0); null for a death from before it. */
  face?: number | null;
  joinedDay: number | null; missions: number | null; won: number | null; ribbons: string[];
  moments: { day: number | null; text: string }[]; how: string | null;
  killers: string; words: { by: string; text: string }; score: string;
  settled: { by: string[]; day: number } | null;
  /** Nobody was set on the crew any more, and the score went unsettled. */
  closed: boolean;
  /** What they could do (1.77.0): every skill for a death since; only the ones the debriefs named for an older one. */
  skills?: { id: string; name: string; rank: number; rankName: string; peaked: boolean }[];
}

export interface LepusView {
  mode: 'sim' | 'real';
  leadFaction: string;
  clock: { playSeconds: number; day: number };
  coins: number;
  salvage: number;
  /** `away`: a real run's commander has left the station since. `onFoot`: they have got out there. */
  dock: { seq: number; station: string; faction: string | null; isBay: boolean; leadControlled: boolean; away: boolean; onFoot: boolean } | null;
  /** What needs the commander, most pressing first. */
  needs: Need[];
  /** Something that has come up at the bay and waits on an answer. */
  event: EventView | null;
  /** Two who fell out and are to go out together next (1.84.1), while both are with the bay. */
  feud: { a: { id: string; name: string }; b: { id: string; name: string } } | null;
  bay: BayView | null;
  /** Dark Lepus's legend (1.85.0). */
  legend: LegendView;
  /** Orion's hunt (1.85.0), as far as the page is told. */
  hunt: HuntView | null;
  /** The run's end and its score (1.85.0); null until the reckoning has come. */
  final: FinalView | null;
  /** Past runs' scores, the latest first (1.85.0). Added by the server's answer. */
  past?: PastRun[];
  /** What each faction makes of the organization (1.80.0): the aligned faction first, then the bay's system. */
  regard: RegardRow[];
  /** The leaders' pictures there are (1.81.0), by faction key, with when each was saved. Added by the server's answer. */
  pictures?: Record<string, number>;
  canBuyBay: { ok: boolean; checks: { label: string; ok: boolean }[] } | null;
  candidate: CandidateView | null;
  /** The missions on the board, to choose between. Empty, with the reason, when there is nothing to choose. */
  /** `sending`: a team has gone from this dock, and more can go on what is left while the commander is here (1.83.0). */
  board: { offers: Offer[]; reason: string | null; sending?: boolean };
  agents: AgentView[];
  ships: ShipView[];
  missions: MissionView[];
  /** The crew's shared history. Null before there is a bay. */
  crew: CrewView | null;
  /** Teams holding on a question. */
  questions: number;
  wall: WallRow[];
  /** Day 0's date, "YYYY-MM-DD", for the game's calendar (1.77.0); null when the run has none. */
  calendar: { day0: string | null };
  ledger: LedgerRow[];
  feed: { at: number; day: number; kind: string; text: string }[];
  stats: Record<string, number | null>;
  rules: {
    /** Each skill's ladder, rank 0 to Elite III (11), for the rank meter's hover. */
    ladders: Record<string, string[]>;
    prices: {
      bay: number; recruit: number; onFootMission: number; onFootRival: number; training: number; doctor: number; eliteIII: number;
      reserve: number; reserveJob: number; release: number; residence: number; rushCleanSalvage: number;
      /** Making an agent the bay's master before their time is up. */
      masterEarly: number;
      /** Taking a candidate on, by what they are. */
      recruitBy: Record<CandidateTier, number>;
      /** Coins that pay any one price set in salvage, in its place. There is no rate between the two. */
      inPlaceOfSalvage: number;
    };
    rosterCap: number; teamCap: number; topRank: number; gateMinutes: number; reportMinutes: number;
    hulls: HullOffer[];
    /** Fittings (1.78.0): the two lines, each level's price in salvage, the levels a ship holds and the top of a line. */
    fittings: { lines: { id: FitLine; name: string }[]; price: number[]; capacity: number; max: number };
    cascade: { seenJob: number; seenOut: number; failedJobOut: number };
    /** A session's points, the rank training reaches, and a session as a share of a rank. */
    training: { points: number; reach: number; share: number };
    heat: { max: number; free: number; coverupAt: number };
    /** The regard meter (1.81.0): its reach either way, a notch for each job's worth, and where each word starts. */
    regard: { cap: number; step: number; bands: { word: string; from: number }[] };
  };
  /** Simulation only: docks made with the Next dock button since the day last turned. */
  simLoop: { docksSinceTick: number } | null;
  /** A real run only. */
  real: RealView | null;
  debug: {
    rng: { seed: number; state: number; rolls: number };
    recruit: { counted: number; everyNthDock: number; chance: number; nextCheckOnCountedDock: number };
    log: RollRow[];
    /** Where Orion's hunt stands, in steps of its length, and what the next false trail would put it back (1.85.0). */
    hunt: { at: number; length: number; trails: number; nextTrail: number; arrived: boolean; over: string | null } | null;
    legendPoints: number;
    /** What the run would score as it stands. */
    score: { total: number; parts: ScorePart[] };
  } | null;
}

/** A team, and which of the board's missions it is for (its place on the board; the first when left out). */
export interface Team {
  offer?: number; assignments: { agentId: string; shipId: string | null }[]; riskiest: string | null;
  /** Who flies each ship, by ship id, where the commander chose (1.76.0); the rest are the best pilot aboard. */
  pilots?: Record<string, string>;
}

export type Fit = 'good' | 'neutral' | 'poor';
export interface JobParts { base: number; main: number; second: number; team: number; edge: number; fit: number; gear: number; tier: number; wing: number; condition: number; arms: number; wants: number; regard?: number }

/** One faction's regard for the organization, in its word (1.80.0). */
export interface RegardRow {
  name: string; word: string; aligned: boolean; local: boolean; calls: number;
  /** Whether it still gives the organization work (1.84.2): one that is wary of it, or worse, does not. */
  givesWork: boolean;
  /** Where it stands and where it stood when the day turned, for the meter (1.81.0); null while unaware. Never shown as figures. */
  position: number | null; dayStart: number | null; moved: 'up' | 'down' | null;
  /** Its leader's name, when the commander has given it, and the key their picture goes by. */
  leader: string | null; key: string;
}
export interface MoveParts { base: number; pilot: number; edge: number; fit: number; tier: number; condition: number; heat: number; trusty: number; speed: number }

/**
 * What the commander is told about a team before it is sent: the master's read of its chances, and what is for it and
 * against it. `odds`, `clean` and `phases` are the true figures and what they are made of: a simulation's debug view
 * only, null everywhere else.
 */
export interface Preview {
  ok: boolean; problems: string[];
  read: Read | null;
  reasons: { move: Reason[]; job: Reason[] } | null;
  odds: number | null; clean: number | null;
  phases: {
    in: { odds: number; parts: MoveParts; fit: Fit };
    job: { odds: number; parts: JobParts; fit: Fit };
    out: { odds: number; parts: MoveParts; fit: Fit };
  } | null;
  /** Coins the 07 charges for this job. */
  fee: number;
  /** Who would fly each ship, by ship id: as chosen, or the best pilot aboard (1.76.0). */
  flyers: Record<string, string> | null;
}

export interface Summary {
  docks: number; minutesPerLoop: number; onFootEvery: number; tickEvery: number; playMinutes: number;
  bayBoughtAtDock: number | null; onFootMissions: number; coinsFromOnFoot: number; coinsFromAgents: number;
  coinsSpent: number; coinsNow: number; coinsChange: number; candidates: number; recruits: number;
  missionsSent: number; missionsPassed: number; questions: number; successes: number; failures: number; injuries: number; deaths: number;
  shipsLost: number; shipsBought: number; agentsNow: number; shipsNow: number;
  salvageFromJobs: number; salvageSpent: number; salvageNow: number; arrests: number; shipsDamaged: number; gearDamaged: number;
  wentDark: number; baysLost: number; left: number; retired: number; exposureNow: number | null;
  /** Orion (1.85.0): the keeper's word as the run stands, and the reckoning when it came in these docks. */
  huntWord: string; reckoningAtDock: number | null; ending: string | null; score: number | null;
}

/** A request body for /api/lepus/act, /api/lepus/sim or /api/lepus/real. */
export type Body = { type: string } & Record<string, unknown>;
export type Send = (body: Body) => Promise<void>;
/** What every tab is handed. */
export interface TabProps { view: LepusView; busy: boolean; act: Send }
