import { readFile } from "node:fs/promises";
import { activeOffer, catalogUrl, compareQuotes, condition, pretty } from "./ranking.mjs";
import { dollars, fetchText, htmlRows, refresh } from "./pricing.mjs";

export const models = [
  ["gpt-6.2-sol", "GPT-6.2 Sol", ""],
  ["gpt-6.2-astra", "GPT-6.2 Astra", "gpt-6.2-astra/"],
  ["gpt-5.4-mini", "GPT-5.4 Mini", "gpt-5.4-mini/"],
];
export const origin = "https://happymia00.github.io/gpt-api-price-ranking/";

const time = value => Date.parse(value) || 0;
const validRates = values => Array.isArray(values) && values.length === 2 &&
  values.every(value => Number.isFinite(value) && value > 0);
const isHttps = url => typeof url === "string" && url.startsWith("https://");
const quoteId = q => JSON.stringify([q[0], q[3]]);
const latest = dates => dates.filter(t => time(t)).sort((a, b) => time(b) - time(a))[0];

function validate(snapshot) {
  if (snapshot?.version !== 1 || !time(snapshot.attemptedAt) || !Array.isArray(snapshot.data) ||
    snapshot.data.length !== models.length || !models.every(([id]) =>
      snapshot.data.some(model => model.id === id && model.type === "文本" &&
        Array.isArray(model.quotes) && model.quotes.some(quote => quote[0] === "OpenAI") &&
        model.quotes.every(quote => typeof quote[0] === "string" && validRates(quote.slice(1, 3)) &&
          isHttps(quote[3]) && typeof quote[4] === "string") &&
        validRates(model.now) && time(model.ownCheckedAt) && isHttps(model.ownUrl) &&
        validRates(model.ownRegular?.rates) && time(model.ownRegular.checkedAt)))) {
    throw new Error("Invalid saved price snapshot");
  }
  return snapshot;
}

function merge(seed, published) {
  const newest = (a, b, i) => time(b?.[i]) > time(a?.[i]) ? b : a;
  return {
    ...seed,
    checkedAt: latest([seed.checkedAt, published.checkedAt]),
    attemptedAt: latest([seed.attemptedAt, published.attemptedAt]),
    data: seed.data.map(model => {
      const previous = published.data.find(item => item.id === model.id);
      const quotes = new Map(model.quotes.map(q => [quoteId(q), q]));
      for (const q of previous.quotes) {
        const key = quoteId(q);
        quotes.set(key, quotes.has(key) ? newest(quotes.get(key), q, 6) : q);
      }
      const own = time(previous.ownCheckedAt) > time(model.ownCheckedAt) ? previous : model;
      const standard = newest(model.ownRegular, previous.ownRegular, "checkedAt");
      return {...model, now:own.now, ownCheckedAt:own.ownCheckedAt, ownUrl:own.ownUrl,
        ownRegular:standard, quotes:[...quotes.values()]};
    })
  };
}

const directReaders = {
  APIKO: html => {
    const row = htmlRows(html).find(([tier]) => /^≤\s*272,?000 tokens$/.test(tier));
    if (!row) return null;
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const cap = text.match(/Max output\s+(\d+K)\s+APIKO cap/i)?.[1];
    const terms = "Input above 272K tokens costs more per request.";
    return { rates:[dollars(row[1])[0], dollars(row[2])[0]],
      terms: cap ? `Paid API: max ${cap} output tokens per request. ${terms}` : terms,
      short: cap ? `${cap} max out · >272K in costs more` : ">272K in costs more" };
  },
  Zurelay: html => {
    const rows = htmlRows(html);
    const input = rows.find(([meter]) => meter === "Input per 1M tokens");
    const output = rows.find(([meter]) => meter === "Output per 1M tokens");
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const topUp = text.match(/Top up from \$(\d+(?:\.\d+)?)/i)?.[1];
    const hasLong = /Prompts over 272K tokens/i.test(text) &&
      rows.some(([meter]) => meter === "Input, long prompts per 1M tokens");
    return { rates:[dollars(input?.[1])[0], dollars(output?.[1])[0]],
      terms:[topUp && `Minimum prepaid top-up is $${topUp}.`, hasLong && "Input above 272K tokens costs more per request."].filter(Boolean).join(" "),
      short:[topUp && `$${topUp} min. top-up`, hasLong && ">272K in costs more"].filter(Boolean).join(" · ") };
  },
  OpenAI: text => {
    const pricing = text.split(/^## Pricing\s*$/im)[1]?.split(/^## /m)[0];
    const input = pricing?.match(/^\|\s*Input\s*\|\s*\$([\d.]+)\s*\|\s*(?:1M tokens)?\s*\|?\s*$/im);
    const output = pricing?.match(/^\|\s*Output\s*\|\s*\$([\d.]+)\s*\|\s*(?:1M tokens)?\s*\|?\s*$/im);
    return {rates:[Number(input?.[1]), Number(output?.[1])], terms:"Official on-demand text rate. Context and account terms can affect the bill."};
  }
};

async function directQuote(q) {
  const [provider, , , source] = q;
  try {
    const url = provider === "OpenAI" ? source + ".md" : source;
    const results = directReaders[provider](await fetchText(url));
    if (!validRates(results?.rates)) return null;
    return [provider, ...results.rates, source, results.terms, q[5], new Date().toISOString(), null, results.short ?? null];
  } catch (error) {
    console.warn(provider, source, error.message);
    return null;
  }
}

export async function loadPrices({ refreshNow = false } = {}) {
  const seed = validate(JSON.parse(await readFile(new URL("../../data/price-snapshot.json", import.meta.url))));
  if (!refreshNow) return seed;
  let prior = seed;
  try {
    const response = await fetch(new URL("prices.json", origin), {cache:"no-store", signal:AbortSignal.timeout(8000)});
    if (response.ok) prior = merge(seed, validate(await response.json()));
    else if (response.status !== 404) console.warn("Previous Pages snapshot returned HTTP", response.status);
  } catch (error) {
    console.warn("Previous Pages snapshot:", error.message);
  }

  const checks = prior.data.flatMap(m => m.quotes.filter(q => Object.hasOwn(directReaders, q[0]))
    .map(quote => ({model:m.id, quote})));
  const [automated, direct] = await Promise.all([
    refresh(prior),
    Promise.all(checks.map(async check => ({ ...check, fresh:await directQuote(check.quote) })))
  ]);
  const directByModel = new Map(automated.data.map(m => [m.id, new Map()]));
  for (const {model, quote, fresh} of direct) {
    if (fresh) directByModel.get(model).set(quoteId(quote), fresh);
  }
  const data = automated.data.map(m => ({
    ...m, quotes:m.quotes.filter(q => !condition(q)).map(q => directByModel.get(m.id).get(quoteId(q)) ?? q)
  }));
  const checkedAt = latest([prior.checkedAt, ...data.flatMap(m => [
    m.ownCheckedAt, m.ownRegular?.checkedAt, ...m.quotes.map(q => q[6])
  ])]);
  const attemptedAt = new Date().toISOString();
  const snapshot = validate({version:1, data, checkedAt, attemptedAt});
  console.log("Price check completed", attemptedAt);
  return snapshot;
}

export function rankedModel(model, attemptedAt, now = Date.now()) {
  const comparison = compareQuotes(model, {scope:"regular"}, now);
  const offer = activeOffer(model, now);
  const rows = comparison.ranks.map(({quote, rank, value}) => ({
    provider:quote[0], input:quote[1], output:quote[2], source:quote[3], terms:quote[4],
    checkedAt:quote[6], manual:quote[7] === "manual", short:quote[8], value, rank,
  }));
  const ofox = rows.find(row => row.provider === "Ofox");
  if (offer && ofox) {
    const [input, output] = offer.rates;
    Object.assign(ofox, { input, output, value:Number((3*input + output).toFixed(9)), source:offer.source,
      terms:"Published Ofox sale rate. Valid through " + offer.end + ".", checkedAt:offer.checkedAt,
      sale:true, manual:false });
  } else if (ofox) {
    ofox.source = catalogUrl;
  }
  rows.sort((a, b) => a.value - b.value || a.provider.localeCompare(b.provider));
  rows.forEach((row, i) => {
    row.rank = i && rows[i-1].value === row.value ? rows[i-1].rank : i + 1;
  });
  return {model:{id:model.id, name:pretty(model.id)}, rows, official:comparison.official,
    checkedAt:latest(rows.map(row => row.checkedAt)), attemptedAt};
}
