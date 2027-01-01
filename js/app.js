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
    onlyAffordable: false,
    cart: [],
    lastReservation: null,
    queriedReservation: null
  };

  var els = {};
  ["site-title", "site-subtitle", "site-announcement", "search-input", "sort-select",
   "category-chips", "my-points-input", "affordable-toggle", "result-count",
   "item-grid", "empty-state", "rules-section", "rules-text", "data-status",
   "updated-at", "detail-modal", "detail-content", "back-to-top",
   "cart-list", "cart-summary", "cart-bar", "reservation-form", "res-class",
   "res-name", "res-submit", "res-error", "res-result", "res-result-text",
   "res-slip-preview", "res-print", "query-form", "query-code", "query-class",
   "query-name", "query-error", "query-result", "query-result-body",
   "query-print", "query-cancel", "print-area", "reservation-section"]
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

  /* ===== 預約購物車（v1.1） ===== */
  function apiPost(payload) {
    var url = window.HONOR_CONFIG && window.HONOR_CONFIG.GAS_API_URL;
    if (!L.isConfiguredUrl(url)) {
      return Promise.reject(new Error("後端尚未連接，目前無法預約，請稍後再試或找老師確認。"));
    }
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (res) { return res.json(); }).then(function (json) {
      if (!json || !json.ok) {
        throw new Error((json && json.error && json.error.message) || "操作失敗，請稍後再試。");
      }
      return json.data;
    });
  }

  function showFormError(el, message) {
    el.textContent = message || "";
    el.hidden = !message;
  }

  function renderCart() {
    var totals = L.cartTotals(state.cart);
    if (state.cart.length === 0) {
      els["cart-list"].innerHTML = '<p class="cart-empty">尚未選擇物品，按物品卡片的「＋ 加入預約」開始。</p>';
    } else {
      els["cart-list"].innerHTML = state.cart.map(function (line) {
        return '<div class="cart-row">' +
          '<span class="cart-row-name">' + L.escapeHtml(line.name) + "</span>" +
          '<span class="cart-row-points">⭐ ' + L.escapeHtml(line.points) + " 點</span>" +
          '<span class="cart-qty">' +
          '<button type="button" data-cart-dec="' + L.escapeHtml(line.item_id) + '" aria-label="減少數量">−</button>' +
          "<strong>" + L.escapeHtml(line.qty) + "</strong>" +
          '<button type="button" data-cart-inc="' + L.escapeHtml(line.item_id) + '" aria-label="增加數量">＋</button>' +
          "</span>" +
          '<span class="cart-row-subtotal">小計 ' + (line.points * line.qty) + " 點</span>" +
          '<button type="button" class="cart-remove" data-cart-remove="' + L.escapeHtml(line.item_id) + '">移除</button>' +
          "</div>";
      }).join("");
    }
    var summary = "已選 " + totals.qty + " 件（上限 " + L.MAX_CART_QTY + " 件）・總點數 " + totals.points + " 點";
    if (state.myPoints !== "" && isFinite(Number(state.myPoints))) {
      var left = Number(state.myPoints) - totals.points;
      summary += left >= 0
        ? "・兌換後剩 " + left + " 點"
        : "・還差 " + (-left) + " 點，請減少物品";
    } else if (totals.qty > 0) {
      summary += "・請先在上方輸入你目前的點數";
    }
    els["cart-summary"].textContent = summary;
    if (totals.qty > 0) {
      els["cart-bar"].textContent = "🧾 預約清單 " + totals.qty + " 件・" + totals.points + " 點，點我去送出預約";
      els["cart-bar"].hidden = false;
    } else {
      els["cart-bar"].hidden = true;
    }
  }

  function addItemToCart(id) {
    var item = state.items.filter(function (i) { return i.id === id; })[0];
    if (!item) return;
    var result = L.addToCart(state.cart, item);
    if (result.error) {
      showFormError(els["res-error"], result.error);
      els["reservation-section"].scrollIntoView({ behavior: "smooth" });
      return;
    }
    state.cart = result.cart;
    showFormError(els["res-error"], "");
    renderCart();
  }

  function printSlip(reservation) {
    els["print-area"].innerHTML = L.reservationSlipHtml(reservation, state.settings.title);
    window.print();
  }

  function describeReservation(r) {
    var html = '<p class="query-status">預約編號 <strong>' + L.escapeHtml(r.code) + "</strong>・" +
      L.escapeHtml(r.class_name) + " " + L.escapeHtml(r.student_name) +
      "・狀態：<strong>" + L.escapeHtml(L.reservationStatusLabel(r.status)) + "</strong></p>";
    html += "<p>物品：" + L.escapeHtml(L.reservationItemsText(r)) +
      "・總點數 " + L.escapeHtml(r.total_points) + " 點</p>";
    html += "<p>預約日期：" + L.escapeHtml(L.formatDateTime(r.created_at)) +
      "・到期日：" + L.escapeHtml(L.formatDateTime(r.expires_at));
    if (r.status === "active") {
      html += "（剩 " + L.remainingDays(r) + " 天，請在到期前找老師兌換）";
    }
    html += "</p>";
    return html;
  }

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
    renderCart();
  });
  els["affordable-toggle"].addEventListener("click", function () {
    state.onlyAffordable = !state.onlyAffordable;
    els["affordable-toggle"].setAttribute("aria-pressed", String(state.onlyAffordable));
    render();
  });
  els["item-grid"].addEventListener("click", function (e) {
    var addBtn = e.target.closest("[data-add-cart]");
    if (addBtn) {
      e.stopPropagation();
      if (!addBtn.disabled) addItemToCart(addBtn.getAttribute("data-add-cart"));
      return;
    }
    var card = e.target.closest("[data-item-id]");
    if (card) openDetail(card.getAttribute("data-item-id"));
  });
  els["item-grid"].addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var card = e.target.closest("[data-item-id]");
    if (card) { e.preventDefault(); openDetail(card.getAttribute("data-item-id")); }
  });
  els["detail-modal"].addEventListener("click", function (e) {
    var addBtn = e.target.closest("[data-add-cart]");
    if (addBtn) {
      if (!addBtn.disabled) {
        addItemToCart(addBtn.getAttribute("data-add-cart"));
        closeDetail();
        els["reservation-section"].scrollIntoView({ behavior: "smooth" });
      }
      return;
    }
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

  els["cart-bar"].addEventListener("click", function () {
    els["reservation-section"].scrollIntoView({ behavior: "smooth" });
  });
  els["cart-list"].addEventListener("click", function (e) {
    var inc = e.target.closest("[data-cart-inc]");
    var dec = e.target.closest("[data-cart-dec]");
    var remove = e.target.closest("[data-cart-remove]");
    var result = null;
    if (inc) {
      var line = state.cart.filter(function (l) { return l.item_id === inc.getAttribute("data-cart-inc"); })[0];
      if (line) result = L.setCartQty(state.cart, line.item_id, line.qty + 1);
    } else if (dec) {
      var line2 = state.cart.filter(function (l) { return l.item_id === dec.getAttribute("data-cart-dec"); })[0];
      if (line2) result = L.setCartQty(state.cart, line2.item_id, line2.qty - 1);
    } else if (remove) {
      result = L.setCartQty(state.cart, remove.getAttribute("data-cart-remove"), 0);
    }
    if (result) {
      if (result.cart) state.cart = result.cart;
      showFormError(els["res-error"], result.error || "");
      renderCart();
    }
  });

  els["reservation-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    var className = els["res-class"].value.trim();
    var studentName = els["res-name"].value.trim();
    var cartError = L.validateCart(state.cart, state.myPoints);
    if (cartError) { showFormError(els["res-error"], cartError); return; }
    if (!/^\d{3}$/.test(className)) {
      showFormError(els["res-error"], "班級請填三位數字班級代碼，例如 501、502、601。");
      els["res-class"].focus();
      return;
    }
    if (!studentName) {
      showFormError(els["res-error"], "請填姓名。");
      els["res-name"].focus();
      return;
    }
    showFormError(els["res-error"], "");
    els["res-submit"].disabled = true;
    els["res-submit"].textContent = "送出中…";
    apiPost({
      action: "create_reservation",
      class_name: className,
      student_name: studentName,
      input_points: Number(state.myPoints),
      items: state.cart.map(function (line) {
        return { item_id: line.item_id, qty: line.qty };
      })
    }).then(function (data) {
      state.lastReservation = data.reservation;
      state.cart = [];
      renderCart();
      els["res-result-text"].textContent =
        "✅ 預約成功！編號 " + data.reservation.code +
        "，請在 " + L.formatDateTime(data.reservation.expires_at) +
        " 前攜帶點數紀錄找老師兌換，逾時自動取消。";
      els["res-slip-preview"].innerHTML =
        L.reservationSlipHtml(data.reservation, state.settings.title);
      els["res-result"].hidden = false;
      els["res-result"].scrollIntoView({ behavior: "smooth" });
      refreshLiveData();
    }).catch(function (err) {
      showFormError(els["res-error"], err.message);
    }).finally(function () {
      els["res-submit"].disabled = false;
      els["res-submit"].textContent = "送出預約";
    });
  });

  els["res-print"].addEventListener("click", function () {
    if (state.lastReservation) printSlip(state.lastReservation);
  });

  els["query-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    showFormError(els["query-error"], "");
    apiPost({
      action: "query_reservation",
      code: els["query-code"].value.trim(),
      class_name: els["query-class"].value.trim(),
      student_name: els["query-name"].value.trim()
    }).then(function (data) {
      state.queriedReservation = data.reservation;
      els["query-result-body"].innerHTML = describeReservation(data.reservation);
      els["query-print"].hidden = data.reservation.status !== "active";
      els["query-cancel"].hidden = data.reservation.status !== "active";
      els["query-result"].hidden = false;
    }).catch(function (err) {
      state.queriedReservation = null;
      els["query-result"].hidden = true;
      showFormError(els["query-error"], err.message);
    });
  });

  els["query-print"].addEventListener("click", function () {
    if (state.queriedReservation) printSlip(state.queriedReservation);
  });

  els["query-cancel"].addEventListener("click", function () {
    if (!state.queriedReservation) return;
    if (!window.confirm("確定要取消預約 " + state.queriedReservation.code + " 嗎？取消後保留數量會釋放。")) return;
    apiPost({
      action: "cancel_reservation",
      code: els["query-code"].value.trim(),
      class_name: els["query-class"].value.trim(),
      student_name: els["query-name"].value.trim()
    }).then(function (data) {
      state.queriedReservation = data.reservation;
      els["query-result-body"].innerHTML = describeReservation(data.reservation) +
        "<p>已取消，保留數量已釋放。</p>";
      els["query-print"].hidden = true;
      els["query-cancel"].hidden = true;
      refreshLiveData();
    }).catch(function (err) {
      showFormError(els["query-error"], err.message);
    });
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
  renderCart();

  function refreshLiveData() {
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
  }
  refreshLiveData();
})();
