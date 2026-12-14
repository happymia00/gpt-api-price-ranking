import {catalogUrl, promotion, promoUrl} from './ranking.mjs';
const standard = '文本';

export async function fetchText(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OfoxPriceCheck/1.0)', Accept: '*/*' },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url));
}

const round = value => Number(value.toPrecision(10));
const rates = (input, output, factor = 1) => {
  if (input == null || output == null || input === '' || output === '') return null;
  const result = [Number(input) * factor, Number(output) * factor];
  return result.every(value => Number.isFinite(value) && value > 0) ? result.map(round) : null;
};

export function htmlRows(text) {
  return [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(row =>
    [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map(cell =>
      cell[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    )
  );
}

export const dollars = value => [...String(value).matchAll(/\$\s*([0-9]+(?:\.[0-9]+)?)/g)].map(m => Number(m[1]));

function nextPayload(html) {
  return [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g)]
    .map(item => JSON.parse(item[1])).join('');
}

function embeddedModels(text, key) {
  const data = nextPayload(text), marker = '{"' + key + '":"gpt-';
  const models = new Map();
  for (let i = data.indexOf(marker); i >= 0; i = data.indexOf(marker, i + marker.length)) {
    let quoted = false, nest = 0, end = i;
    for (; end < data.length; end++) {
      const char = data[end];
      if (char === '\\' && quoted) { end++; continue; }
      if (char === '"') quoted = !quoted;
      if (quoted) continue;
      if (char === '{') nest++;
      if (char === '}' && --nest === 0) break;
    }
    const entry = JSON.parse(data.slice(i, end + 1));
    models.set(entry[key], entry);
  }
  return models;
}

async function ownRates() {
  const offer = promotion(Date.now());
  if (offer) {
    const values = htmlRows(await fetchText(promoUrl)).map(([model, input, output]) => {
      const id = model?.match(/openai\/(gpt-[a-z0-9.-]+)/)?.[1];
      if (!id || model.includes('Gemini')) return null;
      const a = dollars(input)[0], b = dollars(output)[0];
      if (id === 'gpt-transcribe' && Number.isFinite(a) && a > 0) return [id,[a,null]];
      const pair = rates(a,b);
      return pair && [id,pair];
    }).filter(Boolean);
    return {url:promoUrl, values:new Map(values)};
  }
  return catalogRates();
}

function catalogRates() {
  return fetchJson(catalogUrl).then(catalog => ({url:catalogUrl, values:regularRatesFromCatalog(catalog)}));
}

export function regularRatesFromCatalog(catalog) {
  const values = new Map();
  for (const row of catalog.data) {
    if (!row.id.startsWith('openai/gpt-') || row.is_deprecated || !row.pricing || row.id === 'openai/gpt-image-1.5') continue;
    const id = row.id.slice(7), price = row.pricing;
    const input = id.includes('transcribe') ? price.audio : price.input;
    const output = id.includes('image') ? price.output_image : price.output;
    if (id === 'gpt-transcribe') {
      const perSecond = Number(price.input_audio_per_second);
      if (Number.isFinite(perSecond) && perSecond > 0) values.set(id,[round(perSecond*3600),null]);
    } else {
      const pair = rates(input,output,1e6);
      if (pair) values.set(id,pair);
    }
  }
  return values;
}

async function tokenCatalog(url, prices) {
  const items = await fetchJson(url), values = new Map();
  for (const model of items.data) {
    if (!model.id.startsWith('openai/gpt-')) continue;
    const pair = prices(model.pricing);
    if (pair) values.set(model.id.slice(7),pair);
  }
  return values;
}

async function cometRates() {
  const models = embeddedModels(await fetchText('https://www.cometapi.com/pricing/'),'id');
  return new Map([...models].map(([id,row]) => {
    const price = row.pricing;
    if (!price || price.currency !== 'USD / M Tokens') return [id,null];
    const formula = price.billing_expr?.match(/\bp\s*\*\s*([0-9.]+)\s*\+\s*c\s*\*\s*([0-9.]+)/);
    return [id,rates(price.input ?? formula?.[1],price.output ?? formula?.[2],Number(price.ratio))];
  }).filter(([,pair])=>pair));
}

async function poolRates(group) {
  const url = 'https://app.apipool.dev/models?group='+group+'&vendor=openai';
  const values = new Map();
  for (const row of htmlRows(await fetchText(url))) {
    const id = row[0]?.match(/\b(gpt-[a-z0-9.-]+)\b/)?.[1], price = row[2];
    if (!id || !price?.includes('per 1M tokens') || /image|audio/i.test(price)) continue;
    const pair = rates(...dollars(price));
    if (pair) values.set(id,pair);
  }
  return values;
}

const perToken = (input, output) => rates(input, output, 1e6);
const usdPerMillion = values => values?.find(line => line.unit === 'perMTokens' && line.currency === 'USD')?.value;

async function defaultGroupRates(url) {
  const catalog = await fetchJson(url);
  const group = catalog.group_ratio?.default;
  if (!Number.isFinite(group)) return new Map();
  const values = new Map();
  for (const row of catalog.data) {
    if (!/^gpt-[a-z0-9.-]+$/.test(row.model_name) || !row.enable_groups?.includes('default') || row.quota_type !== 0) continue;
    const discount = row.group_discounts?.default ?? row.discount ?? 1;
    const firstTier = row.billing_expr?.match(/tier\("[^"]+",\s*([^)]*)\)/)?.[1];
    const coefficients = firstTier?.match(/\bp\s*\*\s*([\d.]+).*?\bc\s*\*\s*([\d.]+)/);
    const input = row.model_ratio * 2;
    const pair = row.billing_mode === 'tiered_expr'
      ? rates(coefficients?.[1], coefficients?.[2], group * discount)
      : rates(input, input * row.completion_ratio, group * discount);
    if (pair) values.set(row.model_name, pair);
  }
  return values;
}

async function poyoRates(url) {
  const allowedModels = new Set(['gpt-6.2-sol','gpt-6.2-astra','gpt-6.1-sol','gpt-6-sol','gpt-6-astra']);
  const values = new Map();
  for (const [id, input, output] of htmlRows(await fetchText(url))) {
    if (!allowedModels.has(id)) continue;
    const pair = rates(dollars(input)[0], dollars(output)[0]);
    if (pair) values.set(id, pair);
  }
  return values;
}

const frontierModels = ['gpt-6.2-sol','gpt-6.2-astra'];
const bedrockModel = id => 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-' +
  id.replace('.', '-') + '.html';

async function bedrockRates() {
  const results = await Promise.allSettled(frontierModels.map(async id => {
    const html = await fetchText(bedrockModel(id));
    const table = html.match(/Standard\s+—\s+Commercial Regions, short context[^<]*<\/h3>([\s\S]*?<\/table>)/)?.[1] ?? '';
    const row = htmlRows(table).find(([option]) => option === 'Global CRIS');
    return [id, row ? rates(dollars(row[1])[0], dollars(row[4])[0]) : null];
  }));
  return new Map(results.filter(result => result.status === 'fulfilled' && result.value[1]).map(result => result.value));
}

const comparableModels = [...frontierModels, 'gpt-5.4-mini', 'gpt-5.3-codex'];
const greatRouterModel = id => 'https://www.greatrouter.com/en/models/' + id.replace('.', '-');
const aisaModel = id => 'https://aisa.one/catalog/models/' + id;
const evoLinkModel = id => 'https://evolink.ai/' + id.replace('.', '-');
const kieModel = id => 'https://kie.ai/' + id.replace('.', '-');

async function readModelPages(ids, modelLink, price) {
  const results = await Promise.allSettled(ids.map(async id => {
    const html = await fetchText(modelLink(id));
    return [id, price(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))];
  }));
  return new Map(results.filter(result => result.status === 'fulfilled' && result.value[1]).map(result => result.value));
}

const supplementalCatalogs = {
  'Amazon Bedrock': {
    modelLink: bedrockModel,
    read: bedrockRates,
    note: 'Standard Global Cross-Region Inference (CRIS), up to 272K input tokens per request. In-Region and Geo rates differ.',
  },
  GreatRouter: {
    modelLink: greatRouterModel,
    read: () => readModelPages(comparableModels, greatRouterModel, text => {
      const section = text.split('Published base prices')[1]?.split('USD / 1M tokens')[0] ?? '';
      const amounts = section.match(/Input\s+(?:≤\s*272\s*K:\s*)?\$\s*([\d.]+)[\s\S]*?Output\s+(?:≤\s*272\s*K:\s*)?\$\s*([\d.]+)/);
      return rates(amounts?.[1], amounts?.[2]);
    }),
    note: 'Published base rate in USD. Where tiered, this is the short-context rate. Account discounts may differ.',
  },
  AIsa: {
    modelLink: aisaModel,
    read: () => readModelPages(comparableModels, aisaModel, text => {
      const amounts = text.match(/How it’s priced\s+Input\s+\$([\d.]+)\s*\/\s*1M tokens\s+Output\s+\$([\d.]+)\s*\/\s*1M tokens/);
      return rates(amounts?.[1], amounts?.[2]);
    }),
    note: 'USD rates published by AIsa, billed against the AIsa account balance.',
  },
  'Vercel AI Gateway': {
    url: 'https://ai-gateway.vercel.sh/v1/models',
    modelLink: id => 'https://vercel.com/ai-gateway/models/openai/' + id,
    price: row => perToken(row.pricing?.input, row.pricing?.output),
  },
  'NanoGPT': {
    url: 'https://nano-gpt.com/api/v1/models?detailed=true',
    modelLink: id => 'https://nano-gpt.com/models/text/openai/' + id,
    price: row => row.pricing?.unit === 'per_million_tokens' && row.pricing.currency === 'USD'
      ? rates(row.pricing.prompt, row.pricing.completion) : null,
  },
  'LLM Gateway': {
    url: 'https://api.llmgateway.io/v1/models',
    unqualified: true,
    price: row => perToken(row.pricing?.prompt, row.pricing?.completion),
  },
  'OrcaRouter': {
    url: 'https://api.orcarouter.ai/v1/models',
    price: row => rates(row.pricing?.prompt_per_million, row.pricing?.completion_per_million),
  },
  'Kilo Gateway': {
    url: 'https://api.kilo.ai/api/gateway/models',
    price: row => perToken(row.pricing?.prompt, row.pricing?.completion),
  },
  'OpenCode': {
    url: 'https://opencode.ai/zen/v1/models',
    unqualified: true,
    price: row => rates(row.cost?.text?.input?.price, row.cost?.text?.output?.price),
  },
  'Requesty': {
    url: 'https://router.requesty.ai/v1/models',
    note: 'Managed pay-as-you-go rates include the 5% markup published at requesty.ai/pricing.',
    price: row => rates(row.input_price, row.output_price, 1.05e6),
  },
  'AIHubMix': {
    url: 'https://aihubmix.com/api/v1/models',
    unqualified: true,
    price: row => row.pricing_source === 'billing_config' ? rates(row.pricing?.input, row.pricing?.output) : null,
  },
  'ZenMux': {
    url: 'https://zenmux.ai/api/v1/models',
    price: row => rates(usdPerMillion(row.pricings?.prompt), usdPerMillion(row.pricings?.completion)),
  },
  'CrazyRouter': {
    url: 'https://crazyrouter.com/api/pricing',
    read: defaultGroupRates,
    note: 'Current default group from the provider billing catalog. Short-context rates.',
  },
  'PoYo.ai': {
    url: 'https://poyo.ai/hub/gpt-6-2-api-pricing',
    read: poyoRates,
    note: 'Standard published rates at $0.005 per prepaid credit.',
  },
  'EvoLink': {
    modelLink: evoLinkModel,
    read: () => readModelPages(frontierModels, evoLinkModel, text => {
      const price = text.match(/EvoLink Default rates per 1M tokens are \$([\d.]+) for input, \$([\d.]+) for output/i);
      return rates(price?.[1], price?.[2]);
    }),
    note: 'Public default rates up to 272K prompt tokens. Account rates may differ.',
  },
  'Kie.ai': {
    modelLink: kieModel,
    read: () => readModelPages(frontierModels, kieModel, text => {
      const price = text.match(/Pricing:\s*Input [\d.]+ credits \/ 1M tokens \(≈ \$([\d.]+)\).*?Output [\d.]+ credits \/ 1M tokens \(≈ \$([\d.]+)\)/i);
      return rates(price?.[1], price?.[2]);
    }),
    note: 'Estimated prepaid credit conversion shown by Kie.ai. Higher top-up tiers can change effective cost.',
  },
  'Routeway': {
    url: 'https://api.routeway.ai/v1/models',
    unqualified: true,
    price: row => row.pricing?.input?.unit === '1M tokens' && row.pricing?.output?.unit === '1M tokens'
      ? rates(row.pricing.input.price_per_million_t, row.pricing.output.price_per_million_t) : null,
  },
  'APIYI': {
    url: 'https://api.apiyi.com/api/pricing',
    read: defaultGroupRates,
    note: 'Provider catalog default group only.',
  },
  'LaoZhang API': {
    url: 'https://api.laozhang.ai/api/pricing',
    read: defaultGroupRates,
    note: 'Provider catalog default group only.',
  },
  'AvalAI': {
    url: 'https://api.avalai.ir/public/models',
    unqualified: true,
    price: row => row.min_tier === 0 ? rates(row.pricing?.input, row.pricing?.output) : null,
    note: 'Public model catalog entry without a minimum service tier.',
  },
  'Xpersona': {
    url: 'https://www.xpersona.co/v1/pricing',
    unqualified: true,
    price: row => rates(row.retail?.inputPer1M, row.retail?.outputPer1M),
    note: 'Minimum per-request charge applies. Retail rates from the provider catalog.',
  },
};

async function supplementalRates(catalog) {
  const values = new Map();
  for (const row of (await fetchJson(catalog.url)).data) {
    const publishedId = row.id ?? row.model_id;
    if (typeof publishedId !== 'string') continue;
    const id = publishedId.replace(/^openai\//, '');
    if (!/^gpt-[a-z0-9.-]+$/.test(id) || (!catalog.unqualified && publishedId === id)) continue;
    const price = catalog.price(row);
    if (price) values.set(id, price);
  }
  return values;
}

const sources = {
  Ofox: ownRates,
  OpenRouter: () => tokenCatalog('https://openrouter.ai/api/v1/models', p => rates(p.prompt,p.completion,1e6)),
  CometAPI: cometRates,
  'APIPool/official': () => poolRates('official'),
  ...Object.fromEntries(Object.entries(supplementalCatalogs).map(([name, catalog]) => [
    name, () => catalog.read ? catalog.read(catalog.url) : supplementalRates(catalog)
  ])),
};

function sourceKey(quote) {
  if (quote[0] === 'APIPool') return 'APIPool/' + (quote[3].includes('group=discount') ? 'discount' : 'official');
  return quote[0];
}

export async function refresh(previous) {
  const active = Boolean(promotion(Date.now()));
  const readers = active ? {...sources, 'Ofox catalog':catalogRates} : sources;
  const dirs = await Promise.all(Object.entries(readers).map(async ([name,read]) => {
    try {
      const result = await read();
      if ((result.values instanceof Map ? result.values : result).size === 0) throw new Error('No comparable rates');
      return [name,result];
    } catch (error) {
      console.warn(name, String(error.message));
      return [name,null];
    }
  }));
  const catalogs = Object.fromEntries(dirs), checkedAt = new Date().toISOString();
  const data = structuredClone(previous.data);
  let matched = 0;
  const updates = new Set();
  for (const model of data) {
    const own = catalogs.Ofox?.values.get(model.id);
    if (own) {
      model.now = own;
      model.ownCheckedAt = checkedAt;
      model.ownUrl = catalogs.Ofox.url;
      updates.add('Ofox');
      matched++;
    }
    const regularCatalog = active ? catalogs['Ofox catalog'] : catalogs.Ofox;
    const regular = regularCatalog?.values.get(model.id);
    if (regular) {
      model.ownRegular = {rates:regular, checkedAt};
      if (active) {
        updates.add('Ofox catalog');
        matched++;
      }
    }
    if (model.type !== standard) continue;
    for (const quote of model.quotes) {
      const source = sourceKey(quote);
      const value = catalogs[source]?.get(model.id);
      if (!value) continue;
      [quote[1],quote[2]] = value;
      quote[4] = supplementalCatalogs[source]?.note ?? quote[4];
      quote[6] = checkedAt;
      if (quote[7] === 'manual') quote.length = 7;
      updates.add(source);
      matched++;
    }
    const existing = new Set(model.quotes.map(quote => quote[0]));
    for (const [name, catalog] of Object.entries(supplementalCatalogs)) {
      const price = catalogs[name]?.get(model.id);
      if (!price || existing.has(name)) continue;
      const url = catalog.modelLink?.(model.id) ?? catalog.url;
      const note = catalog.note ?? 'Standard text rates from the provider catalog.';
      model.quotes.push([name, ...price, url, note, 'Provider listing', checkedAt]);
      updates.add(name);
      matched++;
    }
  }
  return {
    data,
    checkedAt: matched ? checkedAt : previous.checkedAt,
    attemptedAt: checkedAt,
    matched,
    sources: [...updates],
    unavailable: dirs.filter(([,result])=>!result).map(([key])=>key)
  };
}
