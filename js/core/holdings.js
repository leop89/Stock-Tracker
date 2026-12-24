// State and local officials' yearly statements of what they own. Pure functions over
// data/holdings.json, where a holding is [ticker, low, high (0 = no upper limit), soldDate?].

export const PLACES = { WA: "Washington State", SF: "San Francisco" };
export const LEVELS = { statewide: "Statewide", legislature: "Legislature", judge: "Judges", county: "County, port and utility", city: "City" };

const isHeld = ([, , , sold]) => !sold;
export const personKey = (p) => `${p.place}|${p.name}|${p.title}|${p.body}`;

/** Adds what the page sorts and shows by: stocks still held and their combined range. */
export function preparePeople(json) {
  return json.people.map((p) => {
    const held = p.holdings.filter(isHeld);
    return {
      ...p, key: personKey(p), stocks: held.length,
      low: held.reduce((sum, h) => sum + h[1], 0),
      high: held.some((h) => !h[2]) ? 0 : held.reduce((sum, h) => sum + h[2], 0),
      text: [p.name, p.title, p.body, PLACES[p.place], ...p.holdings.flatMap(([t]) => [t, json.names[t] ?? ""])].join("\n").toLowerCase()
    };
  });
}

/** Everyone matching the place, office and text; then, separately, only holders of one stock. */
export function selectPeople(people, { place, level, held, find }) {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const pool = people.filter((p) => (place === "all" || p.place === place) && (level === "all" || p.group === level) && words.every((w) => p.text.includes(w)));
  return { pool, shown: held ? pool.filter((p) => p.holdings.some((h) => h[0] === held && isHeld(h))) : pool };
}

/** The stocks most of these people own: [{ticker, n}] */
export function mostHeld(people, limit = 12) {
  const count = new Map();
  for (const p of people) for (const h of p.holdings) if (isHeld(h)) count.set(h[0], (count.get(h[0]) ?? 0) + 1);
  return [...count].map(([ticker, n]) => ({ ticker, n })).sort((a, b) => b.n - a.n || (a.ticker < b.ticker ? -1 : 1)).slice(0, limit);
}

/** Sorted by value means by the least they could own, then the most. */
export function sortPeople(people, { key, dir }) {
  const top = (p) => p.high || Infinity, rank = (p) => Object.keys(LEVELS).indexOf(p.group); // statewide offices first
  const by = {
    name: (a, b) => a.name.localeCompare(b.name),
    office: (a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title) || a.body.localeCompare(b.body),
    stocks: (a, b) => a.stocks - b.stocks,
    value: (a, b) => a.low - b.low || (top(a) === top(b) ? 0 : top(a) - top(b))
  }[key];
  return [...people].sort((a, b) => dir * by(a, b) || a.name.localeCompare(b.name));
}

/** CSV: one line per holding. */
export function holdingsTable(people, names) {
  return {
    name: "state-local-holdings.csv",
    header: ["Name", "Office", "Place", "State or city", "Ticker", "Stock", "At least", "At most (blank: no limit)", "Sold", "Statement covers up to", "Filed", "Official statement"],
    rows: people.flatMap((p) => p.holdings.map(([t, low, high, sold = ""]) => [p.name, p.title, p.body, PLACES[p.place], t, names[t] ?? "", low, high || "", sold, p.asOf, p.filed, p.url]))
  };
}
