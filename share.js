const button = document.getElementById("share-ranking");
const status = document.getElementById("share-status");
const field = document.getElementById("share-url");
button.hidden = false;
button.addEventListener("click", async () => {
  const {url, title, text} = button.dataset;
  status.textContent = "";
  field.hidden = true;
  try {
    if (navigator.share) {
      await navigator.share({title, text, url});
      window.trackRankingEvent?.("ranking_share", {method:"native"});
      return;
    }
  } catch (error) {
    if (error.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = "Link copied.";
    window.trackRankingEvent?.("ranking_share", {method:"copy_link"});
  } catch {
    field.value = url;
    field.hidden = false;
    field.focus();
    field.select();
  }
});
field.addEventListener("copy", () => window.trackRankingEvent?.("ranking_share", {method:"copy_link"}));

function revealQuote(hash) {
  if (!/^#quote-\d+$/.test(hash)) return;
  const details = document.getElementById(hash.slice(1))?.querySelector("details");
  if (details) details.open = true;
}

document.querySelectorAll(".quote-link, .ofox-quote").forEach(link => {
  link.addEventListener("click", () => revealQuote(link.hash));
});
window.addEventListener("hashchange", () => revealQuote(location.hash));
revealQuote(location.hash);
