import {quoteCondition} from './evidence.mjs';

export const promoUrl = 'https://ofox.ai/promo/gpt-api-december-2026';
export const catalogUrl = 'https://api.ofox.ai/v1/models/catalog?limit=500';
const firstStart = Date.parse('2026-12-01T00:00:00+08:00');
const secondStart = Date.parse('2026-12-16T00:00:00+08:00');
const saleEnd = Date.parse('2027-01-01T00:00:00+08:00');
export const defaultModel = 'gpt-6.2-sol';
export const pretty = id => id.replace(/^gpt-/, 'GPT-').replace(/-(sol|astra|luna|terra|mini|nano|pro|codex|image|transcribe|diarize|sunburst|flare)/g, (_, word) => ' ' + word[0].toUpperCase() + word.slice(1));
export const cents = value => Math.round(value * 1e9) / 1e9;

export function promotion(now) {
  if (now < firstStart || now >= saleEnd) return null;
  return now < secondStart
    ? {name:'Year-end sale', end:'Dec 15, 23:59 SGT', until:secondStart}
    : {name:'Holiday API sale', end:'Dec 31, 23:59 SGT', until:saleEnd};
}

export function activeOffer(model, now) {
  const window = promotion(now);
  if (!window || model.ownUrl !== promoUrl || !model.now.some(Number.isFinite) || model.id === 'gpt-image-1.5') return null;
  return {...window, rates:model.now, checkedAt:model.ownCheckedAt ?? null, source:promoUrl};
}

export function condition(quote) {
  return quoteCondition(quote[4], !['直接报价','Ofox rate card','Provider listing'].includes(quote[5]));
}

function getQuotes(model, scope, now) {
  const regular = model.ownRegular;
  const own = regular && model.id !== 'gpt-image-1.5' ? [
    ['Ofox', ...regular.rates, catalogUrl, 'Ofox published catalog rate.', 'Ofox rate card', regular.checkedAt]
  ] : [];
  const offer = activeOffer(model, now);
  if (offer && scope !== 'regular') own.push([
    'Ofox', ...offer.rates, offer.source, 'Promotional rate. ' + offer.name + ' ends ' + offer.end + '.',
    'Ofox rate card', offer.checkedAt
  ]);
  if (model.type !== '文本') {
    const peers = model.media.filter(row => !/USD\/image|USD\/audio sec/.test(row[3]));
    return [...own, ...peers.map(([name, input, output, note, url]) => [name, input, output, url, note, 'Provider listing'])];
  }
  const direct = new Set(model.quotes.map(row => row[0].toLowerCase()));
  const reported = scope === 'all' ? model.others.filter(row => !direct.has(row[0].toLowerCase())) : [];
  return [...own, ...model.quotes, ...reported];
}

function rankQuotes(quotes, score) {
  const groups = new Map();
  for (const quote of quotes) {
    const amount = score(quote);
    if (!Number.isFinite(amount)) continue;
    const value = cents(amount);
    const key = quote[0].toLowerCase();
    if (!groups.has(key) || groups.get(key).value > value) groups.set(key, {quote, value});
  }
  const result = [...groups.values()].sort((a,b) => a.value - b.value || a.quote[0].localeCompare(b.quote[0]));
  let rank = 1;
  result.forEach((item, index) => {
    if (index && item.value !== result[index - 1].value) rank = index + 1;
    item.rank = rank;
  });
  return result;
}

export function compareQuotes(model, {scope = 'regular', mode = 'mix', input = 3, output = 1} = {}, now = Date.now()) {
  const text = model.type === '文本', hourly = model.id === 'gpt-transcribe';
  const workload = text && mode === 'mix';
  const valid = Number.isFinite(input) && Number.isFinite(output) && input >= 0 && output >= 0 && input + output > 0;
  const allQuotes = getQuotes(model, text ? scope : 'regular', now);
  const quotes = allQuotes.filter(quote => !text || scope !== 'regular' || !condition(quote));
  const score = quote => {
    if (!text) return quote[hourly ? 1 : 2];
    if (!workload) return quote[mode === 'in' ? 1 : 2];
    if (!valid || quote[1] == null || quote[2] == null) return null;
    return input * quote[1] + output * quote[2];
  };
  const basis = workload ? (valid ? input + 'M uncached input + ' + output + 'M output' : 'Enter a token workload')
    : hourly ? 'Per audio hour'
    : mode === 'in' && text ? 'Per 1M uncached input tokens'
    : model.type === '图像' ? 'Per 1M image output tokens' : 'Per 1M output tokens';
  const officialQuote = allQuotes.find(row =>
    row[0] === 'OpenAI' && row[3].startsWith('https://developers.openai.com/api/docs/models/'))
    ?? (model.id === 'gpt-4o-transcribe' ? ['OpenAI', 2.5, 10, 'https://developers.openai.com/api/docs/models/gpt-4o-transcribe'] : null);
  const officialPrice = officialQuote && score(officialQuote);
  const official = Number.isFinite(officialPrice) ? {
    label:['gpt-image-1.5','gpt-4o-transcribe'].includes(model.id) ? 'OpenAI archived list price' : 'OpenAI list price',
    source:officialQuote[3], value:cents(officialPrice)
  } : null;
  const regularPrice = model.ownRegular ? score(['Ofox', ...model.ownRegular.rates]) : null;
  const offer = activeOffer(model, now);
  const offerPrice = offer ? score(['Ofox', ...offer.rates]) : null;
  return {basis, hourly, workload, valid, text, official, regularPrice, offerPrice, ranks:rankQuotes(quotes, score)};
}
