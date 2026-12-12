// server/journal/commodityKey.js
//
// One key for a commodity, whichever way a source names it (1.64.0).
//
// The app meets a commodity under three spellings: the game's symbol (journal MarketBuy "Type", EDDN
// "name": heliostaticfurnaces), a raw token ($agriculturalmedicines_name;), and the name on the market
// screen (Microbial Furnaces). The commander's own market reads carry the screen name and, as the id,
// sometimes a dictionary id that is NOT the game's symbol (microbialfurnaces). So nothing can be matched on
// the id alone: the key is the screen name, flattened — taken from the row when it has one, else looked up
// from the symbol in the price mirror, which is keyed by the game's symbols.
import { keyOf } from './marketHistory.js';
import { COMMODITY_PRICE_MIRROR } from './commodityPricesMirror.js';

/** "$agriculturalmedicines_name;" → "agriculturalmedicines"; "Gold" → "gold". */
export function symbolOf(id) {
  return String(id || '').trim().toLowerCase().replace(/^\$/, '').replace(/_name;?$/, '').replace(/[^a-z0-9]/g, '');
}

/** The screen name for a game symbol, or null when the mirror does not know it. */
export function nameOfSymbol(id) {
  const row = COMMODITY_PRICE_MIRROR[symbolOf(id)];
  return row && row.name ? row.name : null;
}

/** A readable name for a row: its own when it has one that is not a raw token, else the mirror's, else the symbol. */
export function commodityName({ name, commodityId, symbol } = {}) {
  const own = name && !/^\$/.test(String(name)) && !/_name;?$/i.test(String(name)) ? String(name) : null;
  // A row whose "name" is just its id again (journal-derived rows: "cmmcomposite") reads better from the mirror.
  const viaSymbol = nameOfSymbol(symbol || commodityId) || nameOfSymbol(name);
  if (own && viaSymbol && symbolOf(own) === symbolOf(viaSymbol)) return viaSymbol;
  return own || viaSymbol || String(symbol || commodityId || name || '');
}

/** The matching key for a row from any source. '' when the row names nothing. */
export function commodityKey(row = {}) {
  return keyOf(commodityName(row));
}
