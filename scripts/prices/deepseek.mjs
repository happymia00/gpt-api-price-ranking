import { references } from "./flash-references.mjs";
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
  ["Novita", "https://api.novita.ai/v3/openai/models"],
  ["NanoGPT", "https://nano-gpt.com/api/v1/models?detailed=true"],
  ["Requesty", "https://router.requesty.ai/v1/models"],
  ["DeepSeek", docs],
  ["Cloudflare Workers AI", "https://developers.cloudflare.com/workers-ai/platform/pricing/"],
  ["B.AI", "https://docs.b.ai/zh-Hans/llmservice/models/deepseek-v4-1-flash/"],
];

function providerTable(body,id,provider) {
  const table = htmlRows(body);
  if (provider === "B.AI") {
    if (!table.some(row=>row.includes(id))) return null;
    const pair = name => {
      const row = table.find(r=>r[0]===name);
      return [1,4].map(i=>Number(row?.[i]?.match(/^\$([\d.]+)$/)?.[1]));
    };
    return {Peak:pair("高峰时段"),"Off-peak":pair("空闲时段")};
  }
  const line = table.find(row=>row[0]==="@cf/deepseek-ai/"+id)?.[1];
  const parts = line?.match(/^\$([\d.]+) per M input tokens .*?\$([\d.]+) per M output tokens$/);
  if(!parts) return null;
  const pair = parts.slice(1).map(Number);
  return {Peak:pair,"Off-peak":pair};
}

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

function perMillion(pair, factor = 1e6) {
  return pair.map(value => Number((Number(value) * factor).toPrecision(10)));
}

function catalogRates(rows, id, provider) {
  const row = rows.find(item => !item.is_deprecated &&
    (item.id === "deepseek/" + id || item.id === id));
  const p = row?.pricing;
  if (!p) return null;
  let rates;
  if (provider === "Novita") {
    rates = [p.prompt?.price_per_m_decimal, p.completion?.price_per_m_decimal].map(Number);
  } else if (provider === "NanoGPT") {
    if (p.unit !== "per_million_tokens" || p.currency !== "USD") return null;
    rates = [p.prompt, p.completion].map(Number);
  } else if (provider === "Requesty") {
    if (row.id !== "deepseek/" + id) return null;
    rates = perMillion([row.input_price, row.output_price], 1.05e6);
  } else {
    rates = perMillion([p.input ?? p.prompt, p.output ?? p.completion]);
  }
  return { Peak: rates, "Off-peak": rates };
}

async function loadRoutes(id, seed, saved) {
  const model = "deepseek/" + id;
  const source = "https://openrouter.ai/api/v1/models/" + model + "/endpoints";
  const data = await fetchText(source).then(text => JSON.parse(text).data).catch(() => null);
  const providers = new Map();
  const checkedAt = new Date().toISOString();
  if (data?.id === model && Array.isArray(data.endpoints)) {
    for (const row of data.endpoints) {
      if (row.model_id !== model || row.status !== 0 || !row.provider_name || !row.tag) continue;
      if (row.service_tier || /spot|batch|flex/i.test(row.tag)) continue;
      const [input, output] = perMillion([row.pricing?.prompt, row.pricing?.completion]);
      if (![input, output].every(v => Number.isFinite(v) && v > 0)) continue;
      const value = Number((3 * input + output).toFixed(9));
      const provider = row.provider_name;
      if (providers.has(provider) && providers.get(provider).value <= value) continue;
      providers.set(provider, { provider, input, output, value, tag: row.tag, quantization: row.quantization });
    }
  }
  if (providers.size) {
    const rows = [...providers.values()].sort((a,b) => a.value - b.value || a.provider.localeCompare(b.provider));
    return { id, source, checkedAt, rows };
  }
  const previous = [saved, seed].flatMap(snapshot => snapshot?.routes ?? [])
    .filter(item => item.id === id && item.source === source)
    .sort((a,b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))[0];
  return previous ? { ...previous, retained: true } : null;
}

export async function loadDeepSeek(refresh) {
  const file = new URL("../../data/deepseek.json", import.meta.url);
  const seed = await readFile(file, "utf8").then(JSON.parse).catch(error => {
    if (error.code !== "ENOENT" || !refresh) throw error;
    return { quotes: [] };
  });
  if (!refresh) return seed;
  const saved = await fetchText(origin + "deepseek.json").then(JSON.parse).catch(() => null);
  const extra = references(seed,saved);
  const quotes = [];
  await Promise.all(sources.map(async ([provider, source]) => {
    const table = ["B.AI","Cloudflare Workers AI"].includes(provider);
    const body = await fetchText(source).then(text => table || source === docs ? text : JSON.parse(text).data)
      .catch(() => null);
    for (const [id] of releases) {
      if(provider==="B.AI" && id!==releases[0][0]) continue;
      const rates = !body ? null : table ? providerTable(body,id,provider) : source === docs ? officialRates(body, id) : catalogRates(body, id, provider);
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
  const routes = await Promise.all(releases.map(([id]) => loadRoutes(id, seed, saved)));
  return { attemptedAt: new Date().toISOString(), quotes, references:await extra, routes: routes.filter(Boolean) };
}

export function deepRanking(snapshot, [id, , , period]) {
  const rows = snapshot.quotes.filter(q => q.id === id).map(q => {
    const [input, output] = q.rates[period];
    const direct = q.provider === "DeepSeek";
    const terms = q.provider === "Requesty" ? "DeepSeek route with the 5% managed pricing markup included." :
      direct ? period + " direct rate for " + id + "." :
      "Published catalog rate for " + id + ". Provider terms may vary.";
    const short = [q.provider==="B.AI" && "Before promos", q.provider==="Cloudflare Workers AI" && "Paid access", direct && period + " rate", q.retained && "Earlier quote"].filter(Boolean).join(" · ");
    return { ...q, input, output, terms, short,
      value: Number((3 * input + output).toFixed(9)) };
  }).sort((a,b) => a.value - b.value || a.provider.localeCompare(b.provider));
  const official = rows.find(row => row.provider === "DeepSeek");
  if (!official || rows.length < 3) throw new Error("Missing DeepSeek benchmark for " + id);
  rows.forEach((row,i) => {
    row.rank = i && row.value === rows[i-1].value ? rows[i-1].rank : i + 1;
  });
  return { rows, official, references:id===releases[0][0]?snapshot.references:null, routes: snapshot.routes?.find(item => item.id === id), attemptedAt: snapshot.attemptedAt,
    checkedAt: rows.map(row => row.checkedAt).sort().at(-1) };
}
