import { deepModels, deepRanking, loadDeepSeek } from "./prices/deepseek.mjs";
import { createHash } from "node:crypto";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cardHeight, cardWidth, renderShareCard } from "./share-card.mjs";
import { loadPrices, models, origin, rankedModel } from "./prices/snapshot.mjs";

const usage = "3M uncached input + 1M output";
const workload = `${usage} · USD`;
const measurementId = "G-2EDM9GMEK3";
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
const cardDate = new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium", timeZone: "Asia/Singapore",
});
const day = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Singapore"});
const clock = new Intl.DateTimeFormat("en-SG", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Singapore",
});

function checked(when) {
  if (!when || !Number.isFinite(Date.parse(when))) return "Check date unavailable";
  const full = date.format(new Date(when)) + " SGT";
  return '<time datetime="' + escape(when) + '">' + escape(full) + "</time>";
}

function older(when, attemptedAt) {
  return Boolean(when && day.format(new Date(when)) !== day.format(new Date(attemptedAt)));
}

function ofoxReferral(href, content) {
  const url = URL.parse(href);
  if (!url || url.origin !== "https://ofox.ai") return href;
  url.searchParams.set("utm_source", "github_pages");
  url.searchParams.set("utm_medium", "referral");
  url.searchParams.set("utm_campaign", "gpt_api_price_ranking");
  url.searchParams.set("utm_content", content);
  return url.href;
}

function referenceList(rows, period) {
  if (!rows?.length) return "";
  return `<details class="routes extra">
    <summary>More offers · CNY, routes &amp; plans (${rows.length})</summary>
    <p>Outside the USD ranking. ${period} input / output per million tokens where available. A single quote does not confirm both periods. Community claims are unverified.</p>
    <ul>${rows.map(r=>`<li>
      <span><a href="${escape(r.source)}">${escape(r.provider)} ↗</a><small>${escape(r.label)}</small></span>
      <span><b>${escape(period==="Off-peak" && r.low ? r.low : r.peak)}</b><small>${r.retained?"Earlier source":"Source"} · ${checked(r.checkedAt)}</small></span>
    </li>`).join("")}</ul>
  </details>`;
}

function routeList(routes) {
  if (!routes?.rows.length) return "";
  const items = routes.rows.map(row => `
    <li>
      <span><b>${escape(row.provider)}</b><small>${escape(row.tag)} · ${escape(row.quantization || "Precision unspecified")}</small></span>
      <span><b>${money(row.value)}</b><small>${money(row.input)} in / ${money(row.output)} out</small></span>
    </li>`).join("");
  return `<details class="routes">
    <summary>${routes.rows.length} providers via OpenRouter · from ${money(routes.rows[0].value)}</summary>
    <p>Lowest standard route per provider for the same workload. Input and output rates are per million tokens. These prices require routing through OpenRouter.</p>
    <p>${routes.retained ? "Earlier check" : "Checked"} ${checked(routes.checkedAt)} · <a href="${escape(routes.source)}">Original route prices</a></p>
    <ul>${items}</ul>
  </details>`;
}

function render(model, data, { leaders, ofox, tieNote, image, views }) {
  const [id, label, path, period] = model;
  const deep = Boolean(period);
  const brand = deep ? "DeepSeek" : "OpenAI";
  const heading = deep ? "DeepSeek API Pricing" : "GPT API Price Ranking";
  const snapshotFile = deep ? "deepseek.json" : "prices.json";
  const url = origin + path;
  const assets = "../".repeat(path.split("/").length - 1) || "./";
  const ties = data.rows.filter(row => row.rank === 1).length;
  const title = label + " API price ranking";
  const quoteForm = new URL("https://github.com/happymia00/gpt-api-price-ranking/issues/new");
  quoteForm.search = new URLSearchParams({ template: "price-quote.yml", title: `Price quote: ${label}`, model: label });
  const ofoxModel = ofoxReferral(`https://ofox.ai/models/${brand.toLowerCase()}/${id}`, id);
  const official = data.official?.source?.startsWith("https://") && Number.isFinite(data.official.value) ? data.official : null;
  const description = "Compare " + data.rows.length + " published " + label +
    " provider quotes for the same workload. See token rates, quote sources and check dates.";
  const topQuotes = leaders.map(row => `#${row.rank} ${row.provider} ${money(row.value)}`).join(" · ");
  const ofoxQuote = ofox && leaders.every(row => row !== ofox.row) ? `Ofox ${money(ofox.row.value)} (rank #${ofox.row.rank})` : "";
  const socialDescription = [topQuotes, tieNote, ofoxQuote, workload].filter(Boolean).join(". ") + ".";
  const socialNotes = leaders.filter(row => row.note).map(row => `${row.provider} ${row.note.short}.`).join(" ");
  const socialAlt = [`${label}.`, socialDescription, socialNotes, `Checked ${cardDate.format(new Date(data.checkedAt))} SGT.`].filter(Boolean).join(" ");
  const olderCount = data.rows.filter(row => row.retained || older(row.checkedAt, data.attemptedAt)).length;
  const undatedCount = data.rows.filter(row => !row.checkedAt).length;
  const checkedCount = data.rows.length - olderCount - undatedCount;
  const lastCheck = new Date(data.checkedAt);
  const options = deep ? deepModels.filter(m => m[3] === period) : models;
  const periods = deepModels.filter(m => m[0] === id).map(m =>
    `<a href="${assets + m[2]}"${m[3] === period ? ' aria-current="page"' : ""}>${m[3]}</a>`).join("");
  const nav = options.map(([modelId, name, href]) =>
    `<a href="${escape(assets + href)}"${modelId === id ? ' aria-current="page"' : ""}>${escape(deep ? name.split(" · ")[0].slice(9) : name)}</a>`).join("");
  const cards = leaders.map((row, index) =>
    `<li${row.rank === 1 ? ' class="leader"' : ""}>
      <a class="quote-link" href="#quote-${index}" aria-label="View quote for ${escape(row.provider)}" aria-describedby="rank-${index} quote-cost-${index}${row.short ? ` quote-context-${index}` : ""}">
        <span class="rank" id="rank-${index}"><span class="visually-hidden">Rank </span>${row.rank}</span>
        <span class="provider"><strong>${escape(row.provider)}</strong>
          ${row.short ? `<span class="quote-conditions" id="quote-context-${index}">${row.short.split(" · ").map(condition => `<span>${escape(condition)}</span>`).join(" ")}</span>` : ""}
        </span>
        <span class="cost"><strong id="quote-cost-${index}">${money(row.value)}</strong><small class="view">View quote</small></span>
      </a>
    </li>`).join("");
  const rows = data.rows.map((row, index) => {
    const stale = row.retained || older(row.checkedAt, data.attemptedAt);
    const details = [row.terms, stale ? "Kept from an earlier successful check." : ""].filter(Boolean);
    const source = row.provider === "Ofox" ? ofoxReferral(row.source, `${id}_original_quote`) : row.source;
    const tracksOfox = row.provider === "Ofox" && URL.parse(source)?.origin === "https://ofox.ai";
    const link = source?.startsWith("https://")
      ? `<a href="${escape(source)}"${tracksOfox ? ' data-ofox-entry="original_quote"' : ""} aria-label="Original quote from ${escape(row.provider)}">Original quote</a>` : "Source unavailable";
    return `<tr id="quote-${index}" role="row">
      <td role="cell" class="place">${row.rank}</td>
      <th role="rowheader" scope="row" class="provider">${escape(row.provider)}</th>
      <td role="cell" class="number total">${money(row.value)}${stale ? '<small class="older">Earlier quote</small>' : ""}</td>
      <td role="cell" class="number input" data-unit="Input / 1M">${money(row.input)}</td>
      <td role="cell" class="number output" data-unit="Output / 1M">${money(row.output)}</td>
      <td role="cell" class="evidence">${link}
        <details>
          <summary>Quote details</summary>
          ${details.map(term => `<p>${escape(term)}</p>`).join("")}
          <p class="quote-date">${row.checkedAt ? "Checked " : ""}${checked(row.checkedAt)}</p>
          <a class="back-to-top-three" href="#lowest">Back to top 3</a>
        </details>
      </td>
    </tr>`;
  }).join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)} | ${heading}</title>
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
  <link rel="stylesheet" href="${assets}ranking.css?v=7">
  <script src="${assets}analytics.js" data-measurement-id="${measurementId}" data-model="${escape(id)}" defer></script>
  <script src="${assets}share.js?v=2" defer></script>
</head>
<body class="${deep ? 'deepseek' : 'gpt'}">
<main>
  <header class="page-head">
    <h1>${heading}</h1>
    <p>Published by <a href="#method">Ofox</a> · <a class="family" href="${assets}${deep ? "" : "deepseek/"}">${deep ? "GPT" : "DeepSeek"} ranking ↗</a></p>
    <div class="share-area">
      <button id="share-ranking" hidden data-url="${escape(url)}" data-title="${escape(title)}" data-text="${escape(socialDescription)}">Share</button>
      <input hidden id="share-url" aria-label="Copy ranking link" readonly>
      <span id="share-status" role="status"></span>
    </div>
  </header>
  <nav class="models" aria-label="Models">${nav}</nav>
  ${deep ? `<div class="periods"><nav aria-label="DeepSeek direct pricing">${periods}</nav>
    <details><summary>Peak hours (UTC)</summary><p>Mon–Fri 01:00–04:00 and 06:00–10:00 UTC. Other hours, weekends and Chinese public holidays are off-peak. Time bands apply where published. A single catalog rate does not confirm separate peak and off-peak billing.</p></details></div>` : ""}
  <details class="price-check">
    <summary>
      <span class="check-label"><strong>Daily price check</strong><small>Last successful check</small></span>
      <time class="check-time" datetime="${escape(data.checkedAt)}">
        <strong>${escape(clock.format(lastCheck))}</strong>
        <span><span>SGT</span><span>${escape(cardDate.format(lastCheck))}</span></span>
      </time>
      <span class="check-status">
        <span class="check-coverage"><b>${checkedCount}/${data.rows.length}</b> quotes checked</span>
        <span class="check-action">Check details</span>
      </span>
    </summary>
    <div class="check-details">
      <p>We verified ${checkedCount} of ${data.rows.length} listed quotes on the latest check date. ${olderCount ? `${olderCount} kept their earlier check date. ` : ""}${undatedCount ? `${undatedCount} have no recorded check date.` : ""}</p>
      <p>Latest check attempt ${checked(data.attemptedAt)}. <a href="${assets}${snapshotFile}">View price snapshot</a></p>
    </div>
  </details>
  <section class="ranking" aria-labelledby="lowest">
    <div class="ranking-head">
      <div><h2 id="lowest" tabindex="-1">${ties > 1 ? `${ties} tied for lowest` : "Lowest quotes"}</h2>
      <p>${usage} · USD</p></div>
      <a class="all" href="#all-quotes">All ${data.rows.length} quotes</a>
    </div>
    <ol class="leaders">${cards}</ol>
    ${tieNote ? `<p class="tie-note"><a href="#all-quotes">${escape(tieNote)}</a></p>` : ""}
    <div class="price-references" aria-label="Ofox and ${brand} benchmark prices">
      ${ofox ? `<div class="reference ofox-reference"><a class="ofox-quote" href="#quote-${ofox.index}"><span><b>Ofox</b> <small>#${ofox.row.rank}${ofox.row.sale ? " · Sale" : ""}</small></span><strong class="number">${money(ofox.row.value)}</strong></a><a class="ofox-model" data-ofox-entry="model_page" href="${escape(ofoxModel)}">View on Ofox<span class="visually-hidden"> for ${escape(label)}</span></a></div>` : ""}
      ${official ? `<a class="reference official-reference" href="${escape(official.source)}"><span>${deep ? "DeepSeek " + period.toLowerCase() : "OpenAI list price"} ↗</span><strong class="number">${money(official.value)}</strong></a>` : ""}
    </div>
    ${routeList(data.routes)}
    ${referenceList(data.references,period)}
    ${deep ? "" : `<p class="ranking-views">Ranking page views ${views ? `<b>${escape(views.count)}</b> · ${escape(views.period)} SGT` : "· Collecting data"}</p>`}
  </section>
  <section class="quotes" id="all-quotes" aria-labelledby="quotes-title">
    <div class="quotes-heading">
      <h2 id="quotes-title">${escape(label)} provider prices</h2>
      <a class="suggest-quote" href="${escape(quoteForm.href)}">Suggest a price or correction</a>
    </div>
    <table role="table">
      <caption class="visually-hidden">Prices in USD for ${usage}</caption>
      <thead role="rowgroup"><tr role="row"><th scope="col">Rank</th><th scope="col">Provider</th><th scope="col">Cost</th><th scope="col">Input / 1M</th><th scope="col">Output / 1M</th><th scope="col">Source</th></tr></thead>
      <tbody role="rowgroup">${rows}</tbody>
    </table>
  </section>
  <section class="method" id="method">
    <h2>How this ranking works</h2>
    <p>We multiply published short-context rates by total input and output across requests. ${deep ? "We match the dated release across catalogs. DeepSeek direct uses the selected time band. Other providers use their listed rates. We exclude separate Hosted routes, batch jobs and cached inputs." : "We compare regular listed rates and label the current Ofox sale rate when it applies."} Each provider appears once. Equal prices share a rank. Route, region, per-request limits and account terms can affect what you pay.</p>
    <p>Ofox publishes this comparison and appears in it. The ranking checks providers’ public sources daily and keeps each quote’s original time when a source can’t be verified.</p>
  </section>
  <footer><a href="https://github.com/happymia00/gpt-api-price-ranking">Source and update process on GitHub</a></footer>
</main>
</body>
</html>`;
}

const audience = JSON.parse(await readFile(new URL("../data/ranking-views.json", import.meta.url), "utf8"));
const views = Number.isSafeInteger(audience.pageViews) && audience.pageViews >= 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(audience.from) && /^\d{4}-\d{2}-\d{2}$/.test(audience.through) &&
    audience.through >= audience.from && Date.parse(audience.through) && Date.parse(audience.from)
  ? {
      count:new Intl.NumberFormat("en-US").format(audience.pageViews),
      period:cardDate.formatRange(new Date(audience.from), new Date(audience.through)),
    }
  : null;
const snapshot = await loadPrices({refreshNow:process.argv.includes("--refresh")});
const deepSnapshot = await loadDeepSeek(process.argv.includes("--refresh"));
const pages = [...models, ...deepModels];
const data = models.map(([id]) => rankedModel(snapshot.data.find(row => row.id === id), snapshot.attemptedAt));
data.push(...deepModels.map(model => deepRanking(deepSnapshot, model)));
await mkdir("dist/social", {recursive:true});
await Promise.all(["ranking.css", "share.js", "analytics.js", "social.png"].map(file => copyFile(file, join("dist", file))));
await Promise.all(pages.map(async (model, index) => {
  const [id, label, path, period] = model;
  const deep = Boolean(period);
  const brand = deep ? "DeepSeek" : "OpenAI";
  const heading = deep ? "DeepSeek API Pricing" : "GPT API Price Ranking";
  const snapshotFile = deep ? "deepseek.json" : "prices.json";
  const { rows, checkedAt } = data[index];
  rows.forEach(row => { if (row.short) row.note = {short:row.short}; });
  const leaders = rows.slice(0, 3);
  const ofoxIndex = rows.findIndex(row => row.provider.toLowerCase() === "ofox");
  const ofox = ofoxIndex >= 0 ? { row: rows[ofoxIndex], index: ofoxIndex } : null;
  const lastRank = leaders.at(-1).rank;
  const extraTies = rows.slice(leaders.length).filter(row => row.rank === lastRank);
  const tieNote = extraTies.length === 1 ? `${extraTies[0].provider} also tied at #${lastRank}` :
    extraTies.length > 1 ? `${extraTies.length} more tied at #${lastRank}` : "";
  const png = renderShareCard({ model: label, leaders, ofox: ofoxIndex >= leaders.length ? ofox?.row : null, workload, tieNote, money,
    checkDate: `${cardDate.format(new Date(checkedAt))} SGT` });
  const imagePath = `social/${id}${model[3] ? "-" + model[3].toLowerCase() : ""}.png`;
  const version = createHash("sha256").update(png).digest("hex").slice(0, 12);
  const image = `${origin}${imagePath}?v=${version}`;
  const folder = join("dist", model[2]);
  await mkdir(folder, {recursive:true});
  await Promise.all([
    writeFile(join("dist", imagePath), png),
    writeFile(join(folder, "index.html"), render(model, data[index], { leaders, ofox, tieNote, image, views })),
  ]);
}));
await writeFile("dist/sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  pages.map(model => `  <url><loc>${escape(origin + model[2])}</loc></url>`).join("\n") + "\n</urlset>\n");
await writeFile("dist/robots.txt", "User-agent: *\nAllow: /\nSitemap: " + origin + "sitemap.xml\n");
await writeFile("dist/deepseek.json", JSON.stringify(deepSnapshot, null, 2));
await writeFile("dist/prices.json", JSON.stringify(snapshot, null, 2) + "\n");
await writeFile("dist/.nojekyll", "");
console.log("Built " + data.map((model, index) => pages[index][1] + " (" + model.rows.length + " quotes)").join(", "));
await mkdir("dist/preview/weekend-pass", {recursive:true});
await copyFile("previews/weekend.html","dist/preview/weekend-pass/index.html");
