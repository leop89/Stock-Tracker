// True filing dates for House documents, from the Clerk's yearly index files
// (public_disc/financial-pdfs/2015FD.zip, an XML list of every document filed).
// The volunteer House data from before 2020 often gives the trade's own date, or the date
// the member was notified, as the "disclosure date", so those can't be trusted.
import { inflateRawSync } from "node:zlib";
import { toISODate } from "../js/lib/format.js";

/** Contents of the first entry in a zip whose name ends with `suffix`, or null. */
export function unzipEntry(buf, suffix) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return null;
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(p) === 0x02014b50; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const at = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + nameLen).toLowerCase().endsWith(suffix)) {
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const data = buf.subarray(start, start + size);
      return method === 8 ? inflateRawSync(data) : method === 0 ? data : null;
    }
    p += 46 + nameLen + extra + comment;
  }
  return null;
}

/** @returns {Map<string,string>} document ID → ISO filing date */
export function parseHouseIndex(xml, into = new Map()) {
  for (const [, body] of xml.matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
    const id = body.match(/<DocID>\s*(\d+)\s*<\/DocID>/)?.[1];
    const date = toISODate(body.match(/<FilingDate>\s*([\d/]+)\s*<\/FilingDate>/)?.[1]);
    if (id && date) into.set(id, date);
  }
  return into;
}

export async function houseFilingDates(get, log, from = 2013, to = 2022) {
  const dates = new Map();
  for (let y = from; y <= to; y++) {
    try {
      const buf = await get(`https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${y}FD.zip`, 60_000);
      const xml = buf && unzipEntry(buf, ".xml");
      const before = dates.size;
      if (xml) parseHouseIndex(xml.toString("utf8"), dates);
      log(`  House index ${y}: ${dates.size - before} documents`);
    } catch (err) { log(`  House index ${y} failed: ${err.message}`); }
  }
  return dates;
}
