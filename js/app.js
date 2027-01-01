/* 展示頁：先顯示內建範例/快取，再向 GAS 後端抓最新上架物品。 */
(function () {
  "use strict";
  var L = window.HonorLogic;
  var CACHE_KEY = "honor_rewards_cache_v1";
  var MY_POINTS_KEY = "honor_rewards_my_points";

  var state = {
    settings: {},
    items: [],
    updatedAt: "",
    source: "seed", // seed | cache | live
    query: "",
    category: "",
    sort: "default",
    myPoints: "",
    onlyAffordable: false
  };

  var els = {};
  ["site-title", "site-subtitle", "site-announcement", "search-input", "sort-select",
   "category-chips", "my-points-input", "affordable-toggle", "result-count",
   "item-grid", "empty-state", "rules-section", "rules-text", "data-status",
   "updated-at", "detail-modal", "detail-content", "back-to-top"]
    .forEach(function (id) { els[id] = document.getElementById(id); });

  function seedData() {
    var seed = window.HONOR_SEED || { settings: {}, items: [] };
    return {
      settings: seed.settings || {},
      items: (seed.items || []).filter(function (i) { return i.status === "on"; }),
      updated_at: ""
    };
  }

  function applyData(data, source) {
    state.settings = data.settings || {};
    state.items = data.items || [];
    state.updatedAt = data.updated_at || "";
    state.source = source;
    render();
  }

  function render() {
    var s = state.settings;
    if (s.title) {
      els["site-title"].textContent = s.title;
      document.title = s.title;
    }
    els["site-subtitle"].textContent = s.subtitle || "";
    if (s.announcement) {
      els["site-announcement"].textContent = "📣 " + s.announcement;
      els["site-announcement"].hidden = false;
    } else {
      els["site-announcement"].hidden = true;
    }
    if (s.rules) {
      els["rules-text"].textContent = s.rules;
      els["rules-section"].hidden = false;
    } else {
      els["rules-section"].hidden = true;
    }

    renderChips();

    var visible = L.sortItems(L.filterItems(state.items, {
      query: state.query,
      category: state.category,
      myPoints: state.myPoints,
      onlyAffordable: state.onlyAffordable
    }), state.sort);

    els["result-count"].textContent = "共 " + visible.length + " 件物品";
    els["item-grid"].innerHTML = visible.map(function (item) {
      return L.cardHtml(item, state.myPoints);
    }).join("");
    els["empty-state"].hidden = visible.length > 0;
    bindImageFallbacks(els["item-grid"]);

    if (state.source === "seed") {
      els["data-status"].textContent = "目前顯示範例資料（後端尚未連接或尚未初始化）";
    } else if (state.source === "cache") {
      els["data-status"].textContent = "目前顯示上次載入的資料，正在更新…";
    } else {
      els["data-status"].textContent = "";
    }
    els["updated-at"].textContent = state.updatedAt
      ? "資料更新時間：" + L.formatDateTime(state.updatedAt)
      : "";
  }

  function renderChips() {
    var categories = ["全部"].concat(L.categoriesOf(state.items));
    if (state.category && categories.indexOf(state.category) === -1) state.category = "";
    els["category-chips"].innerHTML = categories.map(function (c) {
      var value = c === "全部" ? "" : c;
      var active = state.category === value;
      return '<button type="button" class="chip' + (active ? " is-active" : "") +
        '" data-category="' + L.escapeHtml(value) + '" aria-pressed="' + active + '">' +
        L.escapeHtml(c) + "</button>";
    }).join("");
  }

  function bindImageFallbacks(container) {
    container.querySelectorAll("img[data-emoji]").forEach(function (img) {
      img.addEventListener("error", function () {
        var div = document.createElement("div");
        div.className = img.className + " item-emoji";
        div.setAttribute("aria-hidden", "true");
        div.textContent = img.getAttribute("data-emoji") || "🎁";
        img.replaceWith(div);
      }, { once: true });
    });
  }

  function openDetail(id) {
    var item = state.items.filter(function (i) { return i.id === id; })[0];
    if (!item) return;
    els["detail-content"].innerHTML = L.detailHtml(item, state.myPoints);
    bindImageFallbacks(els["detail-content"]);
    els["detail-modal"].hidden = false;
  }

  function closeDetail() { els["detail-modal"].hidden = true; }

  /* ===== 事件 ===== */
  els["search-input"].addEventListener("input", function (e) {
    state.query = e.target.value;
    render();
  });
  els["sort-select"].addEventListener("change", function (e) {
    state.sort = e.target.value;
    render();
  });
  els["category-chips"].addEventListener("click", function (e) {
    var btn = e.target.closest("[data-category]");
    if (!btn) return;
    state.category = btn.getAttribute("data-category");
    render();
  });
  els["my-points-input"].addEventListener("input", function (e) {
    state.myPoints = e.target.value === "" ? "" : Number(e.target.value);
    try {
      if (state.myPoints === "") localStorage.removeItem(MY_POINTS_KEY);
      else localStorage.setItem(MY_POINTS_KEY, String(state.myPoints));
    } catch (err) { /* 本機儲存不可用時略過 */ }
    render();
  });
  els["affordable-toggle"].addEventListener("click", function () {
    state.onlyAffordable = !state.onlyAffordable;
    els["affordable-toggle"].setAttribute("aria-pressed", String(state.onlyAffordable));
    render();
  });
  els["item-grid"].addEventListener("click", function (e) {
    var card = e.target.closest("[data-item-id]");
    if (card) openDetail(card.getAttribute("data-item-id"));
  });
  els["item-grid"].addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var card = e.target.closest("[data-item-id]");
    if (card) { e.preventDefault(); openDetail(card.getAttribute("data-item-id")); }
  });
  els["detail-modal"].addEventListener("click", function (e) {
    if (e.target.closest("[data-close-detail]")) closeDetail();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeDetail();
  });
  window.addEventListener("scroll", function () {
    els["back-to-top"].hidden = window.scrollY < 600;
  }, { passive: true });
  els["back-to-top"].addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  /* ===== 資料載入 ===== */
  try {
    var savedPoints = localStorage.getItem(MY_POINTS_KEY);
    if (savedPoints != null && savedPoints !== "") {
      state.myPoints = Number(savedPoints);
      els["my-points-input"].value = savedPoints;
    }
  } catch (err) { /* 略過 */ }

  var cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch (err) { cached = null; }
  if (cached && Array.isArray(cached.items)) {
    applyData(cached, "cache");
  } else {
    applyData(seedData(), "seed");
  }

  var apiUrl = window.HONOR_CONFIG && window.HONOR_CONFIG.GAS_API_URL;
  if (L.isConfiguredUrl(apiUrl)) {
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 10000) : null;
    fetch(apiUrl, controller ? { signal: controller.signal } : undefined)
      .then(function (res) { return res.json(); })
      .then(function (json) {
        if (timer) clearTimeout(timer);
        if (!json || !json.ok || !json.data) throw new Error("bad response");
        var data = json.data;
        // 後端已部署但尚未 setup：沒有標題也沒有物品，保留範例並提示。
        if ((!data.items || data.items.length === 0) && !(data.settings && data.settings.title)) {
          applyData(seedData(), "seed");
          return;
        }
        applyData(data, "live");
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (err) { /* 略過 */ }
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        // 後端慢/掛掉：保留目前畫面（快取或範例），只更新狀態標示。
        state.source = cached ? "cache" : "seed";
        els["data-status"].textContent = cached
          ? "目前顯示上次載入的資料（後端暫時無法連線）"
          : "目前顯示範例資料（後端暫時無法連線）";
      });
  }
})();
