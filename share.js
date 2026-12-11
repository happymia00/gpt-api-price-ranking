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
      return;
    }
  } catch (error) {
    if (error.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(url);
    status.textContent = "Link copied.";
  } catch {
    field.value = url;
    field.hidden = false;
    field.focus();
    field.select();
  }
});
