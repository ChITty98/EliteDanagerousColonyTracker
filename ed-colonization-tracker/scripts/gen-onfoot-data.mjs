// Generates server/journal/onFootData.js: what every suit and weapon upgrade, modification and Odyssey engineer
// asks for, and where each item turns up at a settlement.
//
// Sources, read over the network when this is run:
//   - Recipes and where things turn up: the Elite Dangerous Odyssey Materials Helper by Jixxed, at the last commit
//     that carried these tables in its source (MIT licensed). Its copyright and permission notice goes into the
//     generated file. Later versions moved the tables into a closed component; nothing is taken from those.
//   - Item names: EDCD/FDevIDs microresources.csv.
//
// usage: node scripts/gen-onfoot-data.mjs [output file]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMIT = '2e6d4c3e767d2b714ffddc5c9386831d66812916';
const REPO = 'https://github.com/jixxed/ed-odyssey-materials-helper';
const RAW = `https://raw.githubusercontent.com/jixxed/ed-odyssey-materials-helper/${COMMIT}`;
const SRC = `${RAW}/application/src/main/java/nl/jixxed/eliteodysseymaterials`;
const NAMES = 'https://raw.githubusercontent.com/EDCD/FDevIDs/master/microresources.csv';
const out = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'journal', 'onFootData.js'));

const get = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'curl/8' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.text()).replace(/\r\n/g, '\n');
};
const title = (s) => s.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

const [recipesJava, spawnJava, license, csv] = await Promise.all([
  get(`${SRC}/constants/OdysseyBlueprintConstants.java`), get(`${SRC}/constants/SpawnConstants.java`), get(`${RAW}/LICENSE`), get(NAMES),
]);

// ---- item names: symbol (the journal's name), category, English name ----
const KIND = { Component: 'component', Data: 'data', Item: 'item', Consumable: 'consumable' };
const items = {};
for (const line of csv.split('\n').slice(1)) {
  if (!line.trim()) continue;
  const [, symbol, category, ...rest] = line.split(',');
  const name = rest.join(',').trim();
  if (!symbol || !KIND[category] || !name) throw new Error(`unreadable name row: ${line}`);
  items[symbol.trim().toLowerCase()] = { name, kind: KIND[category] };
}

// ---- recipes ----
const SUITS = { MAVERICK: ['utilitysuit', 'Maverick Suit'], DOMINATOR: ['tacticalsuit', 'Dominator Suit'], ARTEMIS: ['explorationsuit', 'Artemis Suit'] };
const MAKERS = { KARMA: ['karma', 'Kinematic Armaments weapon'], TK: ['tk', 'Takada weapon'], MANTICORE: ['manticore', 'Manticore weapon'] };
const GROUP = { SUIT_UPGRADES: 'suit', WEAPON_UPGRADES: 'weapon', SUIT_MODULE_BLUEPRINTS: 'suitMod', WEAPON_MODULE_BLUEPRINTS: 'weaponMod', ENGINEER_UNLOCK_REQUIREMENTS: 'engineer' };
const targets = [];
const skipped = [];
const block = /(SUIT_UPGRADES|WEAPON_UPGRADES|SUIT_MODULE_BLUEPRINTS|WEAPON_MODULE_BLUEPRINTS|ENGINEER_UNLOCK_REQUIREMENTS)\.put\(OdysseyBlueprintName\.([A-Z0-9_]+),([\s\S]*?)\n\s*\)\);/g;
for (const m of recipesJava.matchAll(block)) {
  const [, table, name, body] = m;
  const group = GROUP[table];
  const needs = {};
  for (const k of body.matchAll(/\b(Good|Asset|Data)\.([A-Z0-9_]+),\s*(\d+)/g)) needs[k[2].toLowerCase()] = Number(k[3]);
  const engineers = [...new Set([...body.matchAll(/Engineer\.([A-Z0-9_]+)/g)].map((k) => title(k[1])))];
  const t = { id: name.toLowerCase(), group, label: '', needs };
  if (group === 'suit') {
    const k = name.match(/^([A-Z]+)_SUIT_GRADE_(\d)_(\d)$/);
    if (!k || !SUITS[k[1]]) throw new Error(`unexpected suit upgrade ${name}`);
    Object.assign(t, { suit: SUITS[k[1]][0], from: Number(k[2]), to: Number(k[3]), label: `${SUITS[k[1]][1]}, grade ${k[2]} to ${k[3]}` });
  } else if (group === 'weapon') {
    const k = name.match(/^([A-Z]+)_(\d)_(\d)$/);
    if (!k || !MAKERS[k[1]]) throw new Error(`unexpected weapon upgrade ${name}`);
    Object.assign(t, { maker: MAKERS[k[1]][0], from: Number(k[2]), to: Number(k[3]), label: `${MAKERS[k[1]][1]}, grade ${k[2]} to ${k[3]}` });
  } else if (group === 'engineer') {
    // Two steps per engineer: what gets you the referral to them, and what unlocks them once you have it.
    const who = body.match(/isEngineer(Known|Unlocked)\(Engineer\.([A-Z0-9_]+)\)/);
    if (!who) throw new Error(`no engineer named in ${name}`);
    t.label = who[1] === 'Known' ? `Engineer: referral to ${title(who[2])}` : `Engineer: unlock ${title(who[2])}`;
    t.engineers = engineers.filter((e) => e !== title(who[2]));
  } else {
    const k = name.match(/^(.*)_(KINETIC|LASER|PLASMA)$/);
    t.label = k ? `${title(k[1])} (${k[2].toLowerCase()})` : title(name);
    t.engineers = engineers;
  }
  if (!Object.keys(needs).length) { skipped.push(`${name} (nothing to collect)`); continue; }
  if (targets.some((x) => x.label === t.label && JSON.stringify(x.needs) === JSON.stringify(needs))) { skipped.push(`${name} (same as another entry)`); continue; }
  targets.push(t);
}

// ---- where things turn up ----
const FIELD = {
  DATA_PORTS: 'ports', DATA_PLANET_PORTS: 'planet', DATA_OTHER: 'other', ASSET_LOCKERS: 'lockers', ASSET_PLANET: 'planet',
  GOOD_LOCKERS: 'lockers', GOOD_DEVICES: 'devices', GOOD_OTHER: 'other', GOOD_PLANET: 'planet',
};
const decl = [...spawnJava.matchAll(/static final Map<[^;=]*?>\s+([A-Z_]+)\s*=/g)].map((m) => ({ name: m[1], at: m.index }));
const where = {};
decl.forEach((d, i) => {
  const field = FIELD[d.name];
  if (!field) return;
  const part = spawnJava.slice(d.at, i + 1 < decl.length ? decl[i + 1].at : spawnJava.length);
  for (const e of part.matchAll(/(?:Map\.entry\(|\.put\()(?:Data|Asset|Good)\.([A-Z0-9_]+),\s*List\.of\(([^)]*)\)/g)) {
    const id = e[1].toLowerCase();
    const codes = e[2].split(',').map((c) => c.trim().replace(/^[A-Za-z]+\./, '')).filter(Boolean);
    where[id] = where[id] || {};
    where[id][field] = [...new Set([...(where[id][field] || []), ...codes])];
  }
});

// ---- checks ----
const unknown = new Set();
for (const t of targets) for (const k of Object.keys(t.needs)) if (!items[k]) unknown.add(k);
// An item the names table does not know is left out of the places list; a recipe that needs one stops the run.
const nameless = Object.keys(where).filter((k) => !items[k]);
for (const k of nameless) delete where[k];
if (unknown.size) throw new Error(`items with no name: ${[...unknown].join(', ')}`);
const count = (g) => targets.filter((t) => t.group === g).length;

const notice = license.trim().split('\n').map((l) => `//   ${l}`.trimEnd()).join('\n');
const js = `// What every suit and weapon upgrade, modification and Odyssey engineer asks for, and where each item turns up.
// GENERATED by scripts/gen-onfoot-data.mjs: run that again rather than editing this file.
//
// Recipes and where things turn up are from the Elite Dangerous Odyssey Materials Helper by Jixxed,
// ${REPO}
// at commit ${COMMIT.slice(0, 10)}, the last version that carried these tables in its source, under the MIT license:
//
${notice}
//
// Item names are from EDCD/FDevIDs (microresources.csv). The figures themselves are Frontier's.
// tests/onfoot-data.test.mjs pins the rows that were checked against the game.

export const SOURCE = ${JSON.stringify({ recipes: `${REPO} @ ${COMMIT.slice(0, 10)}`, names: 'EDCD/FDevIDs microresources.csv' })};

/** Every on-foot item by the journal's name: its English name and its kind (item, component, data or consumable). */
export const ITEMS = ${JSON.stringify(items, null, 1).replace(/\n\s+/g, ' ').replace(/ \}, /g, ' },\n  ').replace(/^\{ /, '{\n  ').replace(/ \}$/, ' }\n}')};

/** Every target: \`needs\` is item name to count. Groups: suit, weapon (by maker), suitMod, weaponMod, engineer. */
export const TARGETS = [
${targets.map((t) => `  ${JSON.stringify(t)},`).join('\n')}
];

/**
 * Where an item turns up, by the codes on a settlement's buildings: \`lockers\`, data \`ports\`, \`devices\`,
 * \`planet\` (crash sites, satellites, skimmers) and \`other\` (a mission's objective or reward).
 */
export const WHERE = {
${Object.keys(where).sort().map((k) => `  ${k}: ${JSON.stringify(where[k])},`).join('\n')}
};
`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, js);
console.log(`written ${out}`);
console.log(`items ${Object.keys(items).length} · targets ${targets.length} (suit ${count('suit')}, weapon ${count('weapon')}, suit mods ${count('suitMod')}, weapon mods ${count('weaponMod')}, engineers ${count('engineer')}) · items with a place ${Object.keys(where).length}`);
console.log(`left out: ${skipped.join(', ') || 'none'}`);
console.log(`places left out for want of a name: ${nameless.join(', ') || 'none'}`);
