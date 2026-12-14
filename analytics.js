(() => {
  const {measurementId, model} = document.currentScript.dataset;
  if (location.origin !== "https://happymia00.github.io" ||
      !location.pathname.startsWith("/gpt-api-price-ranking/")) return;

  window.dataLayer ??= [];
  function gtag() {
    window.dataLayer.push(arguments);
  }

  const pageLocation = document.querySelector('link[rel="canonical"]').href;
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  gtag("js", new Date());
  gtag("config", measurementId, {
    page_location: pageLocation,
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_prefix: "gpt_ranking",
    cookie_path: "/gpt-api-price-ranking/",
  });

  window.trackRankingEvent = (name, parameters = {}) => {
    gtag("event", name, { send_to: measurementId, item_id: model, ...parameters });
  };
  window.trackRankingEvent("ranking_visit");

  function recordOfoxClick(event) {
    if (event.type === "auxclick" && event.button !== 1) return;
    const link = event.target.closest("a[data-ofox-entry]");
    if (link) window.trackRankingEvent("ranking_ofox_click", {entry_point:link.dataset.ofoxEntry});
  }
  document.addEventListener("click", recordOfoxClick);
  document.addEventListener("auxclick", recordOfoxClick);

  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
  document.head.append(tag);
})();
