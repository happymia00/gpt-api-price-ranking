import { createHash } from "node:crypto";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cardHeight, cardWidth, renderShareCard } from "./share-card.mjs";
import { quoteNote } from "./quote-notes.mjs";

const models = [
  ["gpt-6.2-sol", "GPT-6.2 Sol", ""],
  ["gpt-6.2-astra", "GPT-6.2 Astra", "gpt-6.2-astra/"],
  ["gpt-5.4-mini", "GPT-5.4 Mini", "gpt-5.4-mini/"],
];
const origin = "https://happymia00.github.io/gpt-api-price-ranking/";
const feedUrl = "https://ofox-gpt-price-review-b93f1288f2eb259fcd0f8ead.mia885008.chatgpt.site/api/rankings";
const ofoxCatalogUrl = "https://api.ofox.ai/v2/models/catalog?limit=500&include=provider_price";
const usage = "3M uncached input + 1M output";
const workload = `${usage} · USD regular rates`;
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);
const money = value => Number.isFinite(value) ? new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 2,
  maximumFractionDigits: Math.abs(value) < 1 ? 7 : 4,
}).format(value) : "—";
const date = new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Singapore", hour12: false,
});
const shortDate = new Intl.DateTimeFormat("en-SG", {
  month: "short", day: "numeric", timeZone: "Asia/Singapore",
});
const cardDate = new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium", timeZone: "Asia/Singapore",
});

function checked(when, manual = false, compact = false) {
  if (!when || !Number.isFinite(Date.parse(when))) return compact ? "No check date" : "Check date unavailable";
  const full = date.format(new Date(when)) + " SGT";
  return (manual ? "Manual · " : "") + '<time datetime="' + escape(when) + '" title="' + escape(full) + '">' +
    escape(compact ? shortDate.format(new Date(when)) : full) + "</time>";
}

async function fetchOfoxCatalog() {
  const response = await fetch(ofoxCatalogUrl, {signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error(`Ofox catalog returned HTTP ${response.status}`);
  const { data } = await response.json();
  if (!Array.isArray(data)) throw new Error("Unexpected Ofox catalog response");
  return { data, checkedAt: new Date().toISOString() };
}

async function snapshot(id, catalog) {
  const url = new URL(feedUrl);
  url.search = new URLSearchParams({model:id, scope:"regular", mode:"mix", input:"3", output:"1"});
  const response = await fetch(url, {signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error(id + " price feed returned HTTP " + response.status);
  const data = await response.json();
  if (data.model?.id !== id || data.scope !== "regular" || !data.workload || data.input !== 3 || data.output !== 1 ||
    !Number.isFinite(Date.parse(data.checkedAt)) || !Array.isArray(data.rows) || !data.rows.length ||
    data.rows.some(row => typeof row.provider !== "string" || !Number.isFinite(row.value) || !Number.isInteger(row.rank))) {
    throw new Error("Unexpected comparison data for " + id);
  }
  const model = catalog.data.find(model => model.id === `openai/${id}`);
  const channel = model?.provider_price;
  const rates = channel?.pricing ?? model?.pricing;
  const input = Number.parseFloat(rates?.input) * 1e6;
  const output = Number.parseFloat(rates?.output) * 1e6;
  const ofox = data.rows.find(row => row.provider.toLowerCase() === "ofox");
  if (!ofox || ![input, output].every(rate => Number.isFinite(rate) && rate > 0)) {
    throw new Error(`${id} has no comparable Ofox catalog quote`);
  }
  Object.assign(ofox, {
    input, output, value: Number((input * data.input + output * data.output).toFixed(9)),
    source: ofoxCatalogUrl, checkedAt: catalog.checkedAt, manual: false,
    terms: channel?.provider_type
      ? `Ofox public channel rate (${channel.provider_type.replaceAll("_", " ")}). Other channels can have different prices.`
      : "Ofox published catalog rate.",
  });
  data.rows.sort((first, second) => first.value - second.value);
  data.rows.forEach((row, index) => {
    const previous = data.rows[index - 1];
    row.rank = previous && Math.abs(row.value - previous.value) < 1e-9 ? previous.rank : index + 1;
  });
  return data;
}

function render(model, data, { leaders, ofox, tieNote, image }) {
  const [id, label, path] = model;
  const url = origin + path;
  const assets = path ? "../" : "./";
  const ties = data.rows.filter(row => row.rank === 1).length;
  const title = label + " API price ranking";
  const quoteForm = new URL("https://github.com/happymia00/gpt-api-price-ranking/issues/new");
  quoteForm.search = new URLSearchParams({ template: "price-quote.yml", title: `Price quote: ${label}`, model: label });
  const ofoxModel = new URL(`https://ofox.ai/models/openai/${id}`);
  ofoxModel.search = new URLSearchParams({ utm_source: "github_pages", utm_medium: "referral", utm_campaign: "gpt_api_price_ranking", utm_content: id });
  const official = data.official?.source?.startsWith("https://") && Number.isFinite(data.official.value) ? data.official : null;
  const description = "Compare " + data.rows.length + " published " + label +
    " provider quotes for the same workload. See token rates, quote sources and check dates.";
  const topQuotes = leaders.map(row => `#${row.rank} ${row.provider} ${money(row.value)}`).join(" · ");
  const ofoxQuote = ofox ? `Ofox ${money(ofox.row.value)} (rank #${ofox.row.rank})` : "";
  const socialDescription = [topQuotes, tieNote, ofoxQuote, workload].filter(Boolean).join(". ") + ".";
  const socialNotes = leaders.filter(row => row.note).map(row => `${row.provider} ${row.note.short}.`).join(" ");
  const socialAlt = [`${label}.`, socialDescription, socialNotes, `Checked ${cardDate.format(new Date(data.checkedAt))} SGT.`].filter(Boolean).join(" ");
  const nav = models.map(([modelId, name, href]) =>
    `<a href="${escape(assets + href)}"${modelId === id ? ' aria-current="page"' : ""}>${escape(name)}</a>`).join("");
  const cards = leaders.map((row, index) =>
    `<li${row.rank === 1 ? ' class="leader"' : ""}>
      <a class="quote-link" href="#quote-${index}" aria-label="View quote for ${escape(row.provider)}" aria-describedby="rank-${index} quote-cost-${index} quote-context-${index}">
        <span class="rank" id="rank-${index}"><span class="visually-hidden">Rank </span>${row.rank}</span>
        <span class="provider"><strong>${escape(row.provider)}</strong>
          <small id="quote-context-${index}">${row.note ? escape(row.note.short) : checked(row.checkedAt, row.manual, true)}</small>
        </span>
        <span class="cost"><strong id="quote-cost-${index}">${money(row.value)}</strong><small class="view">View quote</small></span>
      </a>
    </li>`).join("");
  const rows = data.rows.map((row, index) => {
    const link = row.source?.startsWith("https://")
      ? `<a href="${escape(row.source)}" aria-label="Original quote from ${escape(row.provider)}">Original quote</a>` : "Source unavailable";
    return `<tr id="quote-${index}" role="row">
      <td role="cell" class="place">${row.rank}</td>
      <th role="rowheader" scope="row" class="provider">${escape(row.provider)}</th>
      <td role="cell" class="number total">${money(row.value)}</td>
      <td role="cell" class="number input" data-unit="Input / 1M">${money(row.input)}</td>
      <td role="cell" class="number output" data-unit="Output / 1M">${money(row.output)}</td>
      <td role="cell" class="evidence">${link}
        <small>${checked(row.checkedAt, row.manual)}</small>
        ${row.note ? `<p class="terms-note">${escape(row.note.detail)} <a href="${escape(row.note.source)}">Terms checked <time datetime="${row.note.checkedOn}">${cardDate.format(new Date(row.note.checkedOn))}</time></a></p>` :
          row.terms ? `<details><summary>View terms</summary><p>${escape(row.terms)}</p></details>` : ""}
      </td>
    </tr>`;
  }).join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)} | GPT API Price Ranking</title>
  <meta name="description" content="${escape(description)}">
  <link rel="canonical" href="${escape(url)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escape(title)}">
  <meta property="og:description" content="${escape(socialDescription)}">
  <meta property="og:url" content="${escape(url)}">
  <meta property="og:image" content="${escape(image)}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="${cardWidth}">
  <meta property="og:image:height" content="${cardHeight}">
  <meta property="og:image:alt" content="${escape(socialAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escape(title)}">
  <meta name="twitter:description" content="${escape(socialDescription)}">
  <meta name="twitter:image" content="${escape(image)}">
  <meta name="twitter:image:alt" content="${escape(socialAlt)}">
  <link rel="stylesheet" href="${assets}ranking.css">
  <script src="${assets}share.js" defer></script>
</head>
<body>
<main>
  <header class="page-head">
    <h1>GPT API Price Ranking</h1>
    <p>Published by <a href="#method">Ofox</a></p>
    <div class="share-area">
      <button id="share-ranking" hidden data-url="${escape(url)}" data-title="${escape(title)}" data-text="${escape(socialDescription)}">Share ranking</button>
      <input hidden id="share-url" aria-label="Copy ranking link" readonly>
      <span id="share-status" role="status"></span>
    </div>
  </header>
  <nav class="models" aria-label="Models">${nav}</nav>
  <section class="ranking" aria-labelledby="lowest">
    <div class="ranking-head">
      <h2 id="lowest">${ties > 1 ? `${ties} tied for lowest` : "Lowest quotes"}</h2>
      <p>${usage}<span>USD total across requests</span></p>
      <a class="all" href="#all-quotes">All quotes (${data.rows.length})</a>
    </div>
    <ol class="leaders">${cards}</ol>
    ${tieNote ? `<p class="tie-note"><a href="#all-quotes">${escape(tieNote)}</a></p>` : ""}
    <div class="price-references">
      ${official ? `<a class="reference" href="${escape(official.source)}"><span>OpenAI list price</span><strong class="number">${money(official.value)}</strong></a>` : ""}
      ${ofox ? `<div class="reference ofox-reference"><a class="ofox-quote" href="#quote-${ofox.index}"><span>Ofox quote <small>Rank #${ofox.row.rank}</small></span><strong class="number">${money(ofox.row.value)}</strong></a><a class="ofox-model" href="${escape(ofoxModel.href)}">View on Ofox<span class="visually-hidden"> for ${escape(label)}</span></a></div>` : ""}
    </div>
    <p class="checked">Last comparison feed check ${checked(data.checkedAt)}</p>
  </section>
  <section class="quotes" id="all-quotes" aria-labelledby="quotes-title">
    <div class="quotes-heading">
      <h2 id="quotes-title">${escape(label)} provider prices</h2>
      <a class="suggest-quote" href="${escape(quoteForm.href)}">Suggest a price or correction</a>
    </div>
    <table role="table">
      <caption class="visually-hidden">Prices in USD for ${usage}</caption>
      <thead role="rowgroup"><tr role="row"><th scope="col">Rank</th><th scope="col">Provider</th><th scope="col">Cost</th><th scope="col">Input / 1M</th><th scope="col">Output / 1M</th><th scope="col">Source and check date</th></tr></thead>
      <tbody role="rowgroup">${rows}</tbody>
    </table>
  </section>
  <section class="method" id="method">
    <h2>How this ranking works</h2>
    <p>We multiply published short-context rates by total input and output across requests. Quotes are ranked by cost within the regular-rate scope. Equal prices share a rank. Route, region, per-request limits and account terms can affect what you pay.</p>
    <p>Pricing data comes from Ofox's public comparison feed. Ofox also appears in the ranking and uses its public catalog channel rate where available. Each provider's original quote and check status are listed above.</p>
  </section>
  <footer><a href="https://github.com/happymia00/gpt-api-price-ranking">Source and update process on GitHub</a></footer>
</main>
</body>
</html>`;
}

const catalog = await fetchOfoxCatalog();
const data = await Promise.all(models.map(([id]) => snapshot(id, catalog)));
await mkdir("dist/social", {recursive:true});
await Promise.all(["ranking.css", "share.js", "social.png"].map(file => copyFile(file, join("dist", file))));
await Promise.all(models.map(async (model, index) => {
  const [id, label, path] = model;
  const { rows, checkedAt } = data[index];
  rows.forEach(row => { row.note = quoteNote(row.source); });
  const leaders = rows.slice(0, 3);
  const ofoxIndex = rows.findIndex(row => row.provider.toLowerCase() === "ofox");
  const ofox = ofoxIndex >= leaders.length ? { row: rows[ofoxIndex], index: ofoxIndex } : null;
  const lastRank = leaders.at(-1).rank;
  const extraTies = rows.slice(leaders.length).filter(row => row.rank === lastRank);
  const tieNote = extraTies.length === 1 ? `${extraTies[0].provider} also tied at #${lastRank}` :
    extraTies.length > 1 ? `${extraTies.length} more tied at #${lastRank}` : "";
  const png = renderShareCard({ model: label, leaders, ofox: ofox?.row, workload, tieNote, money,
    checkDate: `${cardDate.format(new Date(checkedAt))} SGT` });
  const imagePath = `social/${id}.png`;
  const version = createHash("sha256").update(png).digest("hex").slice(0, 12);
  const image = `${origin}${imagePath}?v=${version}`;
  const folder = join("dist", model[2]);
  await mkdir(folder, {recursive:true});
  await Promise.all([
    writeFile(join("dist", imagePath), png),
    writeFile(join(folder, "index.html"), render(model, data[index], { leaders, ofox, tieNote, image })),
  ]);
}));
await writeFile("dist/sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  models.map(model => `  <url><loc>${escape(origin + model[2])}</loc></url>`).join("\n") + "\n</urlset>\n");
await writeFile("dist/robots.txt", "User-agent: *\nAllow: /\nSitemap: " + origin + "sitemap.xml\n");
await writeFile("dist/.nojekyll", "");
console.log("Built " + data.map((model) => model.model.name + " (" + model.rows.length + " quotes)").join(", "));
