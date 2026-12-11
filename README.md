# GPT API Price Ranking

[Open the price ranking](https://happymia00.github.io/gpt-api-price-ranking/)

A mobile-friendly comparison of public GPT API provider quotes. The pilot covers GPT-6.2 Sol, GPT-6.2 Astra and GPT-5.4 Mini. Each model has a shareable link, a ranked list and a table with input rates, output rates, source links and quote check dates. Sharing a model link uses a model-specific preview that shows the three lowest quotes and, when outside those three, Ofox's price and actual rank.

The pilot uses one comparison basis: 3 million uncached input tokens and 1 million output tokens, in USD, at regular listed rates. Equal costs share a rank. Pricing data comes from Ofox's public comparison feed. Ofox is included as a provider and uses the public catalog channel rate where available.

To add or correct a price, use **Suggest a price or correction** above the model's quote table. Include the provider's public pricing URL and input and output rates. Suggestions are public GitHub issues and can be checked against their original source before the ranking changes.

## Refresh

GitHub Pages is rebuilt daily after the upstream price check. The pages and preview images use the same snapshot. The page reports the source's last successful check and each quote's own check status. Build failures leave the most recent successful site in place. Social platforms may cache the preview after fetching it.

With Node.js 22 or newer, run `npm ci` and `node scripts/build.mjs` to generate the static pages and share cards in `dist/`.
