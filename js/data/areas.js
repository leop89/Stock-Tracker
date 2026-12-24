// Policy areas: which industries a ticker belongs to, and which areas each committee
// plausibly oversees. Used for the committee-overlap flag. This is a heuristic map,
// deliberately coarse; it surfaces leads, not conclusions.

export const AREA_LABELS = {
  defense: "Defense",
  energy: "Energy",
  finance: "Finance",
  health: "Health",
  tech: "Tech",
  telecom: "Media & telecom",
  transport: "Transport",
  agriculture: "Agriculture & food",
  consumer: "Consumer",
  realestate: "Real estate",
  industrial: "Industrial"
};
export const areaLabel = (a) => AREA_LABELS[a] ?? "Other";

const TICKER_LISTS = {
  tech: "AAPL MSFT NVDA AMD INTC AVGO QCOM TXN MU AMAT LRCX KLAC ADI MRVL NXPI ON MCHP ORCL CRM ADBE NOW INTU IBM CSCO ACN SNOW PLTR PANW CRWD FTNT ZS NET DDOG MDB SHOP SQ XYZ PYPL UBER ABNB GOOGL GOOG META AMZN NFLX TSLA DELL HPQ HPE SMCI ARM TSM ASML SAP SONY WDAY TEAM ADSK ANET CDNS SNPS TTD COIN HOOD",
  telecom: "T VZ TMUS CMCSA CHTR GOOGL GOOG META NFLX DIS WBD PARA ROKU SPOT",
  defense: "LMT RTX NOC GD BA LHX HII TXT LDOS BAH CACI SAIC KTOS AVAV HEI TDG PLTR AXON PSN",
  energy: "XOM CVX COP EOG OXY PSX MPC VLO SLB HAL BKR DVN FANG HES APA KMI WMB OKE ET EPD NEE DUK SO D AEP EXC SRE XEL PCG ED CEG VST FSLR ENPH SEDG LNG CTRA EQT",
  finance: "JPM BAC WFC C GS MS SCHW BLK BX KKR AXP COF USB PNC TFC V MA PYPL SQ XYZ COIN HOOD SPGI MCO ICE CME CB PGR AIG MET PRU TRV ALL BRK.B BRK-B AFL MMC AON FIS FI ALLY SOFI",
  health: "UNH JNJ LLY PFE MRK ABBV ABT TMO DHR BMY AMGN GILD CVS CI ELV HUM CNC MDT SYK BSX ISRG ZTS VRTX REGN BIIB MRNA BNTX MCK CAH COR HCA DXCM IDXX A IQV BDX EW GEHC NVO AZN GSK SNY TEVA",
  transport: "UPS FDX UNP CSX NSC DAL UAL AAL LUV ALK JBLU CHRW ODFL JBHT TSLA GM F RIVN LCID UBER LYFT CCL RCL NCLH BA",
  agriculture: "ADM BG DE CTVA FMC MOS CF NTR TSN HRL CAG GIS K KHC MDLZ PEP KO MO PM SJM CPB",
  consumer: "WMT COST TGT HD LOW MCD SBUX NKE PG CL KMB DG DLTR KR AMZN",
  realestate: "AMT PLD CCI EQIX PSA O SPG WELL DLR VICI AVB EQR LEN DHI PHM NVR Z",
  industrial: "CAT DE HON GE MMM EMR ETN ITW PH CMI URI VMC MLM NUE FCX DOW LIN APD"
};

export const TICKER_AREAS = (() => {
  const out = {};
  for (const [area, list] of Object.entries(TICKER_LISTS)) {
    for (const t of list.split(" ")) (out[t] ??= []).includes(area) || out[t].push(area);
  }
  return out;
})();

/** Capitol Trades issuer.sector slugs → areas */
const SECTOR_AREAS = {
  "information-technology": ["tech"],
  "communication-services": ["telecom", "tech"],
  energy: ["energy"],
  utilities: ["energy"],
  financials: ["finance"],
  "health-care": ["health"],
  industrials: ["industrial"],
  "consumer-staples": ["consumer", "agriculture"],
  "consumer-discretionary": ["consumer"],
  "real-estate": ["realestate"],
  materials: ["industrial"]
};

/** @type {[RegExp, string][]} */
const COMPANY_KEYWORDS = [
  [/pharma|therapeut|biotech|bioscience|medical|health|surgical|genomic/i, "health"],
  [/\bbank|bancorp|financial|capital one|insurance|asset management/i, "finance"],
  [/petroleum|\boil\b|natural gas|energy|power|electric|utilit|solar/i, "energy"],
  [/aerospace|defen[cs]e|lockheed|raytheon|northrop/i, "defense"],
  [/semiconductor|software|technolog|micro devices/i, "tech"],
  [/airline|railroad|railway|logistics|freight|shipping/i, "transport"]
];

/** Committee thomas_id → areas it plausibly oversees. Unlisted committees map to none. */
export const COMMITTEE_AREAS = {
  HSAG: ["agriculture"], SSAF: ["agriculture"],
  HSAS: ["defense"], SSAS: ["defense"],
  HLIG: ["defense", "tech"], SLIN: ["defense", "tech"],
  HSBA: ["finance", "realestate"], SSBK: ["finance", "realestate"],
  HSWM: ["finance", "health"], SSFI: ["finance", "health"],
  HSBU: ["finance"], SSBU: ["finance"], JSEC: ["finance"], JSTX: ["finance"],
  HSIF: ["energy", "health", "tech", "telecom", "consumer"],
  HSII: ["energy"], SSEG: ["energy"],
  SSEV: ["energy", "transport", "industrial"],
  HSPW: ["transport", "industrial"],
  SSCM: ["tech", "telecom", "transport", "consumer"],
  HSSY: ["tech", "defense", "energy"],
  HSJU: ["tech", "telecom"], SSJU: ["tech", "telecom"],
  HSHM: ["defense", "tech"], SSGA: ["defense", "tech"],
  HSED: ["health"], SSHR: ["health"],
  HSVR: ["health"], SSVA: ["health"],
  HSFA: ["defense"], SSFR: ["defense"],
  HSZS: ["tech", "defense"],
  SPAG: ["health"]
};

/** Areas for a trade: explicit ticker map → source sector → company-name keywords. */
export function tradeAreas(trade) {
  if (TICKER_AREAS[trade.ticker]) return TICKER_AREAS[trade.ticker];
  if (trade.sector && SECTOR_AREAS[trade.sector]) return SECTOR_AREAS[trade.sector];
  const out = [];
  for (const [re, area] of COMPANY_KEYWORDS) if (re.test(trade.company) && !out.includes(area)) out.push(area);
  return out;
}
