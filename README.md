# GPT API Price Ranking

[Open the price ranking](https://happymia00.github.io/gpt-api-price-ranking/)

Compare published quotes for GPT-6.2 Sol, GPT-6.2 Astra and GPT-5.4 Mini. Each model has a shareable link and a card with its lowest quotes. The full table links each price to its original source and shows when it was checked.

Prices are in USD for 3 million uncached input tokens and 1 million output tokens, using each provider's published short-context rates. Equal prices share a rank. [Ofox](https://ofox.ai/models?utm_source=github&utm_medium=referral&utm_campaign=gpt_api_price_ranking&utm_content=readme) publishes the comparison and appears in it. An active Ofox sale rate is labeled where used.

Use **Suggest a price or correction** to submit a public GitHub issue with the provider's pricing URL and the relevant rates.

## Daily refresh

GitHub Actions checks public provider sources on a daily schedule set for 10:37 Singapore time and publishes the resulting snapshot to the same GitHub Pages URLs. Each quote keeps the time it was last verified. The page gives the latest successful price check for the selected model, and the latest attempt is visible in its details.

The refresh starts with the checked-in snapshot and merges in newer quotes from the site's previously published [price snapshot](https://happymia00.github.io/gpt-api-price-ranking/prices.json). A failed check keeps the last successful rate and date. Price readers in `scripts/prices/` use public catalogs and model pages. The build creates the HTML, the snapshot and the social cards together.

Run `npm ci` with Node.js 22 or newer. Use `node scripts/build.mjs` to preview the checked-in data, or `node scripts/build.mjs --refresh` to run a public-source check and build to `dist/`.
