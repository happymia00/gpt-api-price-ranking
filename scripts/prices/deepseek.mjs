import { readFile } from "node:fs/promises";
import { fetchText, htmlRows } from "./pricing.mjs";
import { origin } from "./snapshot.mjs";

const docs = "https://api-docs.deepseek.com/quick_start/pricing/";
const releases = [
  ["deepseek-v4.1-flash-1214", "V4.1 Flash 1214", "deepseek/"],
  ["deepseek-v4-pro-0813", "V4 Pro 0813", "deepseek-v4-pro/"],
];
export const deepModels = releases.flatMap(([id, name, path]) =>
  ["Peak", "Off-peak"].map(period => [
    id, "DeepSeek " + name + " · " + period,
    path + (period === "Peak" ? "" : "off-peak/"), period, name,
  ]));

const sources = [
  ["Ofox", "https://api.ofox.ai/v1/models/catalog?limit=500"],
  ["OpenRouter", "https://openrouter.ai/api/v1/models"],
  ["Vercel AI Gateway", "https://ai-gateway.vercel.sh/v1/models"],
  ["OrcaRouter", "https://api.orcarouter.ai/v1/models"],
  ["LLM Gateway", "https://api.llmgateway.io/v1/models"],
  ["Kilo Gateway", "https://api.kilo.ai/api/gateway/models"],
  ["DeepSeek", docs],
];

function officialRates(html, id) {
  const rows = htmlRows(html);
  const versions = rows.find(row => row[0] === "MODEL VERSION");
  const column = versions?.findIndex(v => v.toLowerCase() === id);
  if (!(column > 0)) return null;
  const meter = label => {
    const index = rows.findIndex(row => row.some(cell => cell.includes(label)));
    const low = rows[index]?.slice(-3);
    const high = rows[index + 1];
    if (low?.[0] !== "OFF-PEAK" || high?.[0] !== "PEAK") return [];
    return [high, low].map(row => Number(row[column]?.match(/^\$([\d.]+)$/)?.[1]));
  };
  const input = meter("CACHE MISS");
  const output = meter("1M OUTPUT TOKENS");
  return { Peak: [input[0], output[0]], "Off-peak": [input[1], output[1]] };
}

function catalogRates(rows, id) {
  const row = rows.find(item => !item.is_deprecated &&
    (item.id === "deepseek/" + id || item.id === id));
  const p = row?.pricing;
  if (!p) return null;
  const rates = [p.input ?? p.prompt, p.output ?? p.completion]
    .map(value => Number((Number(value) * 1e6).toPrecision(10)));
  return { Peak: rates, "Off-peak": rates };
}

export async function loadDeepSeek(refresh) {
  const file = new URL("../../data/deepseek.json", import.meta.url);
  const seed = await readFile(file, "utf8").then(JSON.parse).catch(error => {
    if (error.code !== "ENOENT" || !refresh) throw error;
    return { quotes: [] };
  });
  if (!refresh) return seed;
  const saved = await fetchText(origin + "deepseek.json").then(JSON.parse).catch(() => null);
  const quotes = [];
  await Promise.all(sources.map(async ([provider, source]) => {
    const body = await fetchText(source).then(text => source === docs ? text : JSON.parse(text).data)
      .catch(() => null);
    for (const [id] of releases) {
      const rates = !body ? null : source === docs ? officialRates(body, id) : catalogRates(body, id);
      if (rates && Object.values(rates).flat().every(v => Number.isFinite(v) && v > 0)) {
        quotes.push({ id, provider, source, rates, checkedAt: new Date().toISOString() });
      } else {
        const prior = [...seed.quotes, ...(saved?.quotes ?? [])]
          .filter(q => q.id === id && q.provider === provider && q.source === source)
          .sort((a,b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))[0];
        console.warn("Unverified", provider, id);
        if (prior) quotes.push({ ...prior, retained: true });
      }
    }
  }));
  return { attemptedAt: new Date().toISOString(), quotes };
}

export function deepRanking(snapshot, [id, , , period]) {
  const rows = snapshot.quotes.filter(q => q.id === id).map(q => {
    const [input, output] = q.rates[period];
    const direct = q.provider === "DeepSeek";
    const terms = direct ? period + " direct rate for " + id + "." :
      "Published catalog rate for " + id + ". Provider terms may vary.";
    return { ...q, input, output, terms, short: direct ? period + " rate" : "",
      value: Number((3 * input + output).toFixed(9)) };
  }).sort((a,b) => a.value - b.value || a.provider.localeCompare(b.provider));
  const official = rows.find(row => row.provider === "DeepSeek");
  if (!official || rows.length < 3) throw new Error("Missing DeepSeek benchmark for " + id);
  rows.forEach((row,i) => {
    row.rank = i && row.value === rows[i-1].value ? rows[i-1].rank : i + 1;
  });
  return { rows, official, attemptedAt: snapshot.attemptedAt,
    checkedAt: rows.map(row => row.checkedAt).sort().at(-1) };
}
