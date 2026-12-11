# GPT API Price Ranking

[Open the price ranking](https://happymia00.github.io/gpt-api-price-ranking/)

A mobile-friendly comparison of public GPT API provider quotes. The pilot covers GPT-6.2 Sol, GPT-6.2 Astra and GPT-5.4 Mini. Each model has a shareable link, a ranked list and a table with input rates, output rates, source links and quote check dates.

The pilot uses one comparison basis: 3 million uncached input tokens and 1 million output tokens, in USD, at regular listed rates. Equal costs share a rank. Pricing data comes from Ofox's public comparison feed. Ofox is included as a provider.

## Refresh

GitHub Pages is rebuilt daily after the upstream price check. The page reports the source's last successful check and each quote's own check status. Build failures leave the most recent successful site in place.

Run `node scripts/build.mjs` with Node.js 22 or newer to generate the static pages in `dist/`.
