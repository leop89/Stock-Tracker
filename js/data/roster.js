// Congress roster: compact the public congress-legislators dataset and match
// free-text member names ("Hon. A. Mitchell McConnell, Jr.") to legislators.
// Pure: no fetching here (see sources.js), so it is unit-testable and shared with
// the scheduled data job.
import { cleanName } from "./normalize.js";
import { COMMITTEE_AREAS } from "./areas.js";

/**
 * @typedef {{b:string,f:string,n:string,l:string,o:string,c:"House"|"Senate",p:string,s:string,d?:number}} Legislator
 * @typedef {{legs:Legislator[], comm:Record<string,string[]>, names:Record<string,string>}} Roster
 */

/** Shrink the three upstream files (~2 MB) to what the app needs (~60 KB). */
export function compactRoster(legislators, committees, membership) {
  const legs = legislators.map((L) => {
    const term = L.terms[L.terms.length - 1] || {};
    const party = String(term.party || "").toLowerCase();
    return {
      b: L.id.bioguide,
      f: L.name.first || "",
      n: L.name.nickname || "",
      l: L.name.last || "",
      o: L.name.official_full || `${L.name.first || ""} ${L.name.last || ""}`.trim(),
      c: term.type === "sen" ? "Senate" : "House",
      p: party.startsWith("democrat") ? "D" : party.startsWith("republican") ? "R" : party ? "I" : "N/A",
      s: term.state || "",
      ...(typeof term.district === "number" ? { d: term.district } : {})
    };
  });
  const names = {};
  for (const c of committees) {
    names[c.thomas_id] = c.name
      .replace(/^(House|Senate) (Permanent Select |Select |Special )?Committee on (the )?/, "$1 ")
      .replace(/^United States Senate Caucus on/, "Senate Caucus on");
  }
  const comm = {};
  for (const [id, members] of Object.entries(membership)) {
    if (id.length !== 4) continue; // skip subcommittees
    for (const m of members) if (m.bioguide) (comm[m.bioguide] ??= []).push(id);
  }
  return { legs, comm, names };
}

export function normName(s) {
  return cleanName(s).toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[.,'"()-]/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv|md|dds|phd|facs)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

/**
 * Build a name matcher over a roster.
 * Strategy: the trailing tokens of the name must equal the legislator's last name
 * (handles multi-word surnames like "Wasserman Schultz"); prefer the same chamber;
 * break remaining ties by first name, nickname or initial. Ambiguous → null.
 */
export function createRosterIndex(roster) {
  const byLast = new Map();
  const memo = new Map();
  for (const leg of roster?.legs ?? []) {
    const lastTokens = normName(leg.l).split(" ");
    const key = lastTokens[lastTokens.length - 1];
    if (!byLast.has(key)) byLast.set(key, []);
    byLast.get(key).push({ leg, lastTokens, firsts: [leg.f, leg.n, leg.o.split(" ")[0]].map(normName).filter(Boolean) });
  }

  function find(name, chamber) {
    if (!name) return null;
    const key = `${name}|${chamber || ""}`;
    if (memo.has(key)) return memo.get(key);
    const tokens = normName(name).split(" ").filter(Boolean);
    let cands = (byLast.get(tokens[tokens.length - 1]) ?? []).filter(({ lastTokens }) => {
      if (lastTokens.length > tokens.length) return false;
      const offset = tokens.length - lastTokens.length;
      return lastTokens.every((t, i) => tokens[offset + i] === t);
    });
    if (chamber === "House" || chamber === "Senate") {
      const same = cands.filter((c) => c.leg.c === chamber);
      if (same.length) cands = same; // members who switched chambers fall back to any
    }
    if (cands.length > 1) {
      const given = tokens.slice(0, -1);
      cands = cands.filter((c) => given.some((t) => c.firsts.some((f) => f === t || (t.length === 1 && f[0] === t))));
    }
    const result = cands.length === 1 ? cands[0].leg : null;
    memo.set(key, result);
    return result;
  }

  function committees(leg) {
    if (!leg) return [];
    return (roster.comm[leg.b] ?? []).map((id) => ({ id, name: roster.names[id] || id, areas: COMMITTEE_AREAS[id] ?? [] }));
  }

  return { find, committees, size: roster?.legs?.length ?? 0 };
}
