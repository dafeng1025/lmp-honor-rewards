/* 管理後台：登入、物品管理、預約管理（核銷/批次/列印/統計/匯出）、庫存操作、網站設定、庫存紀錄、備份、改密碼。 */
(function () {
  "use strict";
  var L = window.HonorLogic;
  var TOKEN_KEY = "honor_rewards_admin_token";
  var apiUrl = window.HONOR_CONFIG && window.HONOR_CONFIG.GAS_API_URL;
  var configured = L.isConfiguredUrl(apiUrl);

  var state = {
    items: [], settings: {}, stockLog: [], query: "", statusFilter: "",
    reservations: [], resQuery: "", resStatus: "", resClass: "",
    resSelected: {}, statsFrom: "", statsTo: ""
  };
  var els = {};
  ["login-section", "admin-section", "login-form", "login-password", "login-notice",
   "logout-button", "admin-search", "admin-status-filter", "add-item-button",
   "admin-summary", "admin-item-list", "settings-form", "setting-title",
   "setting-subtitle", "setting-announcement", "setting-rules", "stock-log-list",
   "export-button", "import-file", "password-form", "current-password",
   "new-password", "item-modal", "item-form", "item-form-title", "item-id",
   "item-name", "item-points", "item-stock", "item-category", "category-options",
   "item-sort", "item-image", "image-preview", "item-description", "item-note",
   "item-status", "stock-modal", "stock-form", "stock-form-title",
   "stock-item-id", "stock-reason", "stock-current", "stock-amount",
   "stock-amount-label", "stock-note", "toast",
   "res-tab-badge", "res-expiry-banner", "res-search", "res-status-filter",
   "res-class-filter", "res-select-all", "res-batch-redeem", "res-print-list",
   "res-export-csv", "res-export-all-csv", "res-summary", "res-list",
   "stats-from", "stats-to", "res-stats",
   "confirm-modal", "confirm-title", "confirm-body", "confirm-ok", "print-area"]
    .forEach(function (id) { els[id] = document.getElementById(id); });

  var toastTimer = null;
  function toast(message) {
    els["toast"].textContent = message;
    els["toast"].hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els["toast"].hidden = true; }, 3200);
  }

  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch (err) { return ""; }
  }
  function setToken(token) {
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (err) { /* 略過 */ }
  }

  function api(action, payload) {
    if (!configured) {
      return Promise.reject(new Error("尚未設定後端網址，請先依 README.md 完成部署，再把 GAS 網址填入 js/config.js。"));
    }
    var body = Object.assign({ action: action }, payload || {});
    if (action !== "login") body.token = getToken();
    // 用 text/plain 送 JSON，避免瀏覽器對 GAS 發出 CORS preflight。
    return fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body)
    }).then(function (res) { return res.json(); }).then(function (json) {
      if (!json || !json.ok) {
        var message = (json && json.error && json.error.message) || "操作失敗，請稍後再試。";
        var code = json && json.error && json.error.code;
        if (code === "UNAUTHORIZED" && action !== "login") {
          showLogin("登入已失效，請重新登入。");
        }
        throw new Error(message);
      }
      return json.data;
    });
  }

  function showLogin(notice) {
    setToken("");
    els["admin-section"].hidden = true;
    els["logout-button"].hidden = true;
    els["login-section"].hidden = false;
    if (notice) {
      els["login-notice"].textContent = notice;
      els["login-notice"].hidden = false;
    } else if (!configured) {
      els["login-notice"].textContent = "尚未設定後端網址：請先依 README.md 完成部署，把 GAS Web App 網址填入 js/config.js 後再登入。";
      els["login-notice"].hidden = false;
    } else {
      els["login-notice"].hidden = true;
    }
  }

  function showAdmin() {
    els["login-section"].hidden = true;
    els["admin-section"].hidden = false;
    els["logout-button"].hidden = false;
  }

  function refresh() {
    return api("admin_list").then(function (data) {
      state.items = data.items || [];
      state.settings = data.settings || {};
      state.stockLog = data.stock_log || [];
      state.reservations = data.reservations || [];
      // 清掉已不存在或非進行中的勾選
      var activeCodes = {};
      state.reservations.forEach(function (r) {
        if (r.status === "active") activeCodes[r.code] = true;
      });
      Object.keys(state.resSelected).forEach(function (code) {
        if (!activeCodes[code]) delete state.resSelected[code];
      });
      renderItems();
      renderReservations();
      renderSettings();
      renderLog();
    });
  }

  /* ===== 物品清單 ===== */
  var STATUS_LABEL = { on: "上架中", off: "已下架", archived: "已封存" };

  function renderItems() {
    var counts = { on: 0, off: 0, archived: 0 };
    state.items.forEach(function (i) { if (counts[i.status] != null) counts[i.status]++; });
    els["admin-summary"].textContent =
      "上架中 " + counts.on + " 件・已下架 " + counts.off + " 件・已封存 " + counts.archived + " 件";

    var query = state.query.trim().toLowerCase();
    var visible = state.items.filter(function (item) {
      if (state.statusFilter && item.status !== state.statusFilter) return false;
      if (query && (item.name + " " + item.category).toLowerCase().indexOf(query) === -1) return false;
      return true;
    });

    if (visible.length === 0) {
      els["admin-item-list"].innerHTML = '<p class="hint">沒有符合的物品。</p>';
      return;
    }
    els["admin-item-list"].innerHTML = visible.map(function (item) {
      var badge = L.stockBadge(item.available_stock != null ? item.available_stock : item.stock);
      var html = '<div class="admin-item' + (item.status === "archived" ? " is-archived" : "") + '">';
      html += L.imageHtml(item, "admin-thumb");
      html += '<div class="admin-item-main">';
      html += '<div class="admin-item-title">' + L.escapeHtml(item.name) +
        ' <span class="status-tag status-' + L.escapeHtml(item.status) + '">' +
        L.escapeHtml(STATUS_LABEL[item.status] || item.status) + "</span></div>";
      html += '<p class="admin-item-meta">⭐ ' + L.escapeHtml(item.points) + " 點・實際庫存 " +
        L.escapeHtml(item.stock) + "・預約保留 " + L.escapeHtml(item.reserved_stock || 0) +
        "・可預約 " + L.escapeHtml(item.available_stock != null ? item.available_stock : item.stock) +
        " 個（" + L.escapeHtml(badge.text) + "）" +
        (item.category ? "・" + L.escapeHtml(item.category) : "") +
        "・排序 " + L.escapeHtml(item.sort_order) + "</p>";
      html += '<div class="admin-item-actions">';
      if (item.status !== "archived") {
        html += '<button type="button" class="stock-action" data-action="redeem" data-id="' + L.escapeHtml(item.id) + '">兌換 −1</button>';
        html += '<button type="button" class="stock-action" data-action="restock" data-id="' + L.escapeHtml(item.id) + '">補貨</button>';
        html += '<button type="button" class="stock-action" data-action="adjust" data-id="' + L.escapeHtml(item.id) + '">調整數量</button>';
        html += '<button type="button" data-action="toggle" data-id="' + L.escapeHtml(item.id) + '">' +
          (item.status === "on" ? "下架" : "上架") + "</button>";
      }
      html += '<button type="button" data-action="edit" data-id="' + L.escapeHtml(item.id) + '">編輯</button>';
      html += '<button type="button" data-action="duplicate" data-id="' + L.escapeHtml(item.id) + '">複製</button>';
      if (item.status === "archived") {
        html += '<button type="button" data-action="restore" data-id="' + L.escapeHtml(item.id) + '">還原為下架</button>';
      } else {
        html += '<button type="button" class="danger" data-action="archive" data-id="' + L.escapeHtml(item.id) + '">封存</button>';
      }
      html += "</div></div></div>";
      return html;
    }).join("");
    bindImageFallbacks(els["admin-item-list"]);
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

  function findItem(id) {
    return state.items.filter(function (i) { return i.id === id; })[0];
  }

  function afterChange(message) {
    toast(message);
    return refresh().catch(function (err) { toast(err.message); });
  }

  /* ===== 預約管理（v1.1） ===== */
  function filteredReservations() {
    return L.filterReservations(state.reservations, {
      status: state.resStatus,
      className: state.resClass,
      query: state.resQuery
    });
  }

  function resFilterText() {
    var statusText = {
      "": "全部狀態", active: "進行中", expiring: "即將到期（2 天內）",
      redeemed: "已核銷", cancelled: "已取消", expired: "已到期取消"
    }[state.resStatus] || state.resStatus;
    var parts = [statusText, state.resClass ? state.resClass + " 班" : "全部班級"];
    if (state.resQuery.trim()) parts.push("搜尋「" + state.resQuery.trim() + "」");
    return parts.join("・");
  }

  function renderReservations() {
    var now = Date.now();
    var expiring = state.reservations.filter(function (r) {
      return L.isExpiringSoon(r, now);
    });
    if (expiring.length > 0) {
      els["res-expiry-banner"].innerHTML =
        "⏰ 有 " + expiring.length + " 筆預約將在 2 天內到期。" +
        '<button type="button" id="res-expiry-filter-btn">只看即將到期</button>';
      els["res-expiry-banner"].hidden = false;
      els["res-tab-badge"].textContent = String(expiring.length);
      els["res-tab-badge"].hidden = false;
      var btn = document.getElementById("res-expiry-filter-btn");
      if (btn) btn.addEventListener("click", function () {
        state.resStatus = "expiring";
        els["res-status-filter"].value = "expiring";
        renderReservations();
      });
    } else {
      els["res-expiry-banner"].hidden = true;
      els["res-tab-badge"].hidden = true;
    }

    // 班級篩選選項（保留目前選擇）
    var classes = [];
    state.reservations.forEach(function (r) {
      if (classes.indexOf(r.class_name) === -1) classes.push(r.class_name);
    });
    classes.sort();
    if (state.resClass && classes.indexOf(state.resClass) === -1) state.resClass = "";
    els["res-class-filter"].innerHTML = '<option value="">全部班級</option>' +
      classes.map(function (c) {
        return '<option value="' + L.escapeHtml(c) + '"' +
          (c === state.resClass ? " selected" : "") + ">" + L.escapeHtml(c) + " 班</option>";
      }).join("");

    var visible = L.sortReservationsForPrint(filteredReservations());
    var activeVisible = visible.filter(function (r) { return r.status === "active"; });
    var selectedCount = Object.keys(state.resSelected).length;
    els["res-summary"].textContent =
      "目前篩選：" + resFilterText() + "・共 " + visible.length + " 筆（進行中 " +
      activeVisible.length + " 筆）・已勾選 " + selectedCount + " 筆待批次核銷";
    els["res-batch-redeem"].textContent = "批次核銷（" + selectedCount + "）";
    els["res-batch-redeem"].disabled = selectedCount === 0;
    els["res-select-all"].checked = activeVisible.length > 0 &&
      activeVisible.every(function (r) { return state.resSelected[r.code]; });

    if (visible.length === 0) {
      els["res-list"].innerHTML = '<p class="hint">沒有符合的預約。</p>';
    } else {
      els["res-list"].innerHTML = visible.map(function (r) {
        var soon = L.isExpiringSoon(r, now);
        var html = '<div class="res-row' + (soon ? " is-expiring" : "") +
          (r.status !== "active" ? " is-done" : "") + '">';
        if (r.status === "active") {
          html += '<label class="res-check"><input type="checkbox" data-res-check="' +
            L.escapeHtml(r.code) + '"' + (state.resSelected[r.code] ? " checked" : "") +
            ' aria-label="勾選預約 ' + L.escapeHtml(r.code) + '"></label>';
        } else {
          html += '<span class="res-check"></span>';
        }
        html += '<div class="res-main">';
        html += '<div class="res-title"><strong>' + L.escapeHtml(r.code) + "</strong> " +
          L.escapeHtml(r.class_name) + " " + L.escapeHtml(r.student_name) +
          ' <span class="status-tag res-status-' + L.escapeHtml(r.status) + '">' +
          L.escapeHtml(L.reservationStatusLabel(r.status)) + "</span>" +
          (soon ? ' <span class="expiring-tag">⏰ 2 天內到期</span>' : "") + "</div>";
        html += '<p class="res-meta">' + L.escapeHtml(L.reservationItemsText(r)) +
          "・總點數 " + L.escapeHtml(r.total_points) + " 點（學生自填 " +
          L.escapeHtml(r.input_points) + " 點）</p>";
        html += '<p class="res-meta">預約 ' + L.escapeHtml(L.formatDateTime(r.created_at)) +
          "・到期 " + L.escapeHtml(L.formatDateTime(r.expires_at)) +
          (r.status === "active" ? "（剩 " + L.remainingDays(r, now) + " 天）" : "") +
          (r.redeemed_at ? "・核銷 " + L.escapeHtml(L.formatDateTime(r.redeemed_at)) : "") + "</p>";
        if (r.status === "active") {
          html += '<div class="admin-item-actions">' +
            '<button type="button" class="stock-action" data-res-action="redeem" data-code="' +
            L.escapeHtml(r.code) + '">核銷兌換</button>' +
            '<button type="button" class="danger" data-res-action="cancel" data-code="' +
            L.escapeHtml(r.code) + '">取消預約</button></div>';
        }
        html += "</div></div>";
        return html;
      }).join("");
    }
    renderStats();
  }

  function renderStats() {
    var stats = L.classStats(state.reservations, state.statsFrom, state.statsTo);
    if (stats.length === 0) {
      els["res-stats"].innerHTML = '<p class="hint">此範圍內尚無預約紀錄。</p>';
      return;
    }
    var html = '<table class="stats-table"><thead><tr><th>班級</th><th>進行中筆數</th>' +
      "<th>預約總點數</th><th>預約物品件數</th><th>已核銷</th><th>已到期取消</th><th>已取消</th></tr></thead><tbody>";
    stats.forEach(function (s) {
      html += "<tr><td>" + L.escapeHtml(s.class_name) + "</td><td>" + s.active_count +
        "</td><td>" + s.active_points + "</td><td>" + s.active_qty + "</td><td>" +
        s.redeemed_count + "</td><td>" + s.expired_count + "</td><td>" +
        s.cancelled_count + "</td></tr>";
    });
    html += "</tbody></table>";
    els["res-stats"].innerHTML = html;
  }

  var confirmCallback = null;
  function openConfirm(title, bodyHtml, onOk) {
    els["confirm-title"].textContent = title;
    els["confirm-body"].innerHTML = bodyHtml;
    confirmCallback = onOk;
    els["confirm-modal"].hidden = false;
  }
  function closeConfirm() {
    els["confirm-modal"].hidden = true;
    confirmCallback = null;
  }

  function reservationConfirmHtml(list) {
    var totalPoints = list.reduce(function (sum, r) {
      return sum + (Number(r.total_points) || 0);
    }, 0);
    var html = "<p>共 " + list.length + " 筆・總點數 " + totalPoints +
      " 點。核銷後將扣除實際庫存並寫入庫存紀錄，請先確認學生點數足夠。</p><ul class=\"confirm-list\">";
    list.forEach(function (r) {
      html += "<li>" + L.escapeHtml(r.code) + "・" + L.escapeHtml(r.class_name) + " " +
        L.escapeHtml(r.student_name) + "・" + L.escapeHtml(L.reservationItemsText(r)) +
        "・" + L.escapeHtml(r.total_points) + " 點</li>";
    });
    return html + "</ul>";
  }

  function downloadText(filename, text, mime) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* ===== 設定與紀錄 ===== */
  function renderSettings() {
    els["setting-title"].value = state.settings.title || "";
    els["setting-subtitle"].value = state.settings.subtitle || "";
    els["setting-announcement"].value = state.settings.announcement || "";
    els["setting-rules"].value = state.settings.rules || "";
  }

  function renderLog() {
    if (state.stockLog.length === 0) {
      els["stock-log-list"].innerHTML = '<p class="hint">尚無庫存紀錄。</p>';
      return;
    }
    els["stock-log-list"].innerHTML = state.stockLog.map(function (log) {
      var delta = Number(log.delta);
      var sign = delta > 0 ? "+" : "";
      return '<div class="log-row">' +
        '<span class="log-time">' + L.escapeHtml(L.formatDateTime(log.created_at)) + "</span>" +
        "<strong>" + L.escapeHtml(log.item_name) + "</strong>" +
        '<span class="log-delta ' + (delta < 0 ? "minus" : "plus") + '">' + sign + delta + "</span>" +
        "<span>剩 " + L.escapeHtml(log.stock_after) + "</span>" +
        '<span class="log-reason">' + L.escapeHtml(log.reason) + "</span>" +
        (log.note ? '<span class="log-note">' + L.escapeHtml(log.note) + "</span>" : "") +
        "</div>";
    }).join("");
  }

  /* ===== 物品表單 ===== */
  function openItemForm(item) {
    els["item-form-title"].textContent = item ? "編輯物品" : "新增物品";
    els["item-id"].value = item ? item.id : "";
    els["item-name"].value = item ? item.name : "";
    els["item-points"].value = item ? item.points : "";
    els["item-stock"].value = item ? item.stock : "0";
    els["item-category"].value = item ? item.category : "";
    els["item-sort"].value = item ? item.sort_order : "100";
    els["item-image"].value = item ? item.image_url : "";
    els["item-description"].value = item ? item.description : "";
    els["item-note"].value = item ? item.note : "";
    els["item-status"].value = item ? item.status : "on";
    els["category-options"].innerHTML = L.categoriesOf(state.items).map(function (c) {
      return '<option value="' + L.escapeHtml(c) + '">';
    }).join("");
    updateImagePreview();
    els["item-modal"].hidden = false;
    els["item-name"].focus();
  }

  function closeItemForm() { els["item-modal"].hidden = true; }

  function updateImagePreview() {
    var url = els["item-image"].value.trim();
    if (!url) {
      els["image-preview"].innerHTML = '<p class="hint">未填圖片網址，展示頁會顯示預設圖示 ' +
        L.categoryEmoji(els["item-category"].value) + "。</p>";
      return;
    }
    if (!/^https:\/\//i.test(url)) {
      els["image-preview"].innerHTML = '<p class="preview-error">圖片網址必須以 https:// 開頭。</p>';
      return;
    }
    els["image-preview"].innerHTML = '<img src="' + L.escapeHtml(url) + '" alt="圖片預覽">';
    var img = els["image-preview"].querySelector("img");
    img.addEventListener("error", function () {
      els["image-preview"].innerHTML = '<p class="preview-error">圖片載入失敗，請確認網址是否正確、是否允許外連。展示頁會自動改顯示預設圖示。</p>';
    }, { once: true });
  }

  /* ===== 庫存操作 ===== */
  var stockMode = "redeem";
  function openStockForm(item, mode) {
    stockMode = mode;
    els["stock-item-id"].value = item.id;
    els["stock-note"].value = "";
    if (mode === "redeem") {
      els["stock-form-title"].textContent = "兌換扣庫存：" + item.name;
      els["stock-reason"].value = "兌換";
      els["stock-amount-label"].textContent = "兌換數量";
      els["stock-amount"].value = "1";
      els["stock-amount"].min = "1";
    } else if (mode === "restock") {
      els["stock-form-title"].textContent = "補貨：" + item.name;
      els["stock-reason"].value = "補貨";
      els["stock-amount-label"].textContent = "補貨數量";
      els["stock-amount"].value = "";
      els["stock-amount"].min = "1";
    } else {
      els["stock-form-title"].textContent = "調整數量：" + item.name;
      els["stock-reason"].value = "調整";
      els["stock-amount-label"].textContent = "調整後剩餘數量";
      els["stock-amount"].value = String(item.stock);
      els["stock-amount"].min = "0";
    }
    els["stock-current"].textContent = "目前剩餘：" + item.stock + " 個";
    els["stock-modal"].hidden = false;
    els["stock-amount"].focus();
  }

  function closeStockForm() { els["stock-modal"].hidden = true; }

  /* ===== 事件 ===== */
  els["login-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    var button = e.target.querySelector("button[type=submit]");
    button.disabled = true;
    api("login", { password: els["login-password"].value })
      .then(function (data) {
        setToken(data.token);
        els["login-password"].value = "";
        showAdmin();
        return refresh();
      })
      .then(function () { toast("登入成功"); })
      .catch(function (err) { toast(err.message); })
      .finally(function () { button.disabled = false; });
  });

  els["logout-button"].addEventListener("click", function () {
    api("logout").catch(function () { /* 登出以本機清除為準 */ }).finally(function () {
      setToken("");
      toast("登出成功，正在回到展示頁…");
      setTimeout(function () { window.location.href = "index.html"; }, 900);
    });
  });

  document.querySelectorAll(".tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (t) { t.classList.remove("is-active"); });
      tab.classList.add("is-active");
      ["items", "reservations", "settings", "log", "backup"].forEach(function (name) {
        document.getElementById("tab-" + name).hidden = name !== tab.getAttribute("data-tab");
      });
    });
  });

  els["admin-search"].addEventListener("input", function (e) {
    state.query = e.target.value;
    renderItems();
  });
  els["admin-status-filter"].addEventListener("change", function (e) {
    state.statusFilter = e.target.value;
    renderItems();
  });
  els["add-item-button"].addEventListener("click", function () { openItemForm(null); });

  /* ===== 預約管理事件（v1.1） ===== */
  els["res-search"].addEventListener("input", function (e) {
    state.resQuery = e.target.value;
    renderReservations();
  });
  els["res-status-filter"].addEventListener("change", function (e) {
    state.resStatus = e.target.value;
    renderReservations();
  });
  els["res-class-filter"].addEventListener("change", function (e) {
    state.resClass = e.target.value;
    renderReservations();
  });
  els["stats-from"].addEventListener("change", function (e) {
    state.statsFrom = e.target.value;
    renderStats();
  });
  els["stats-to"].addEventListener("change", function (e) {
    state.statsTo = e.target.value;
    renderStats();
  });
  els["res-select-all"].addEventListener("change", function (e) {
    filteredReservations().forEach(function (r) {
      if (r.status !== "active") return;
      if (e.target.checked) state.resSelected[r.code] = true;
      else delete state.resSelected[r.code];
    });
    renderReservations();
  });
  els["res-list"].addEventListener("change", function (e) {
    var box = e.target.closest("[data-res-check]");
    if (!box) return;
    var code = box.getAttribute("data-res-check");
    if (box.checked) state.resSelected[code] = true;
    else delete state.resSelected[code];
    renderReservations();
  });
  els["res-list"].addEventListener("click", function (e) {
    var btn = e.target.closest("[data-res-action]");
    if (!btn) return;
    var code = btn.getAttribute("data-code");
    var r = state.reservations.filter(function (x) { return x.code === code; })[0];
    if (!r) return;
    if (btn.getAttribute("data-res-action") === "redeem") {
      openConfirm("確認核銷兌換", reservationConfirmHtml([r]), function () {
        api("redeem_reservation", { code: code })
          .then(function () { return afterChange("已核銷：" + code + "（" + r.class_name + " " + r.student_name + "）"); })
          .catch(function (err) { toast(err.message); refresh().catch(function () {}); });
      });
    } else if (btn.getAttribute("data-res-action") === "cancel") {
      if (!window.confirm("確定要取消預約 " + code + "（" + r.class_name + " " + r.student_name +
          "）嗎？保留數量將釋放。")) return;
      api("admin_cancel_reservation", { code: code })
        .then(function () { return afterChange("已取消預約：" + code); })
        .catch(function (err) { toast(err.message); });
    }
  });
  els["res-batch-redeem"].addEventListener("click", function () {
    var codes = Object.keys(state.resSelected);
    var list = state.reservations.filter(function (r) { return state.resSelected[r.code]; });
    if (list.length === 0) { toast("請先勾選要核銷的預約。"); return; }
    openConfirm("確認批次核銷", reservationConfirmHtml(
      L.sortReservationsForPrint(list)), function () {
      api("batch_redeem_reservations", { codes: codes })
        .then(function (result) {
          state.resSelected = {};
          var message = "批次核銷完成：成功 " + result.redeemed.length + " 筆";
          if (result.skipped.length > 0) {
            message += "；跳過 " + result.skipped.length + " 筆（" +
              result.skipped.map(function (s) { return s.code + "：" + s.reason; }).join("；") + "）";
          }
          return afterChange(message);
        })
        .catch(function (err) { toast(err.message); refresh().catch(function () {}); });
    });
  });
  els["res-print-list"].addEventListener("click", function () {
    var list = filteredReservations();
    if (list.length === 0) { toast("目前篩選沒有預約可列印。"); return; }
    els["print-area"].innerHTML = L.reservationListPrintHtml(list, {
      title: (state.settings.title || "榮譽制度兌換專區") + "・預約清單",
      printedAt: L.formatDateTime(new Date().toISOString()),
      filterText: resFilterText()
    });
    window.print();
  });
  els["res-export-csv"].addEventListener("click", function () {
    var list = filteredReservations();
    if (list.length === 0) { toast("目前篩選沒有預約可匯出。"); return; }
    downloadText("honor-reservations-" + new Date().toISOString().slice(0, 10) + ".csv",
      L.reservationsCsv(list), "text/csv;charset=utf-8");
    toast("已匯出 " + list.length + " 筆預約紀錄（CSV）");
  });
  els["res-export-all-csv"].addEventListener("click", function () {
    if (state.reservations.length === 0) { toast("尚無預約紀錄可匯出。"); return; }
    downloadText("honor-reservations-all-" + new Date().toISOString().slice(0, 10) + ".csv",
      L.reservationsCsv(state.reservations), "text/csv;charset=utf-8");
    toast("已匯出全部 " + state.reservations.length + " 筆預約紀錄（CSV）");
  });
  els["confirm-modal"].addEventListener("click", function (e) {
    if (e.target.closest("[data-close-confirm]")) closeConfirm();
  });
  els["confirm-ok"].addEventListener("click", function () {
    var cb = confirmCallback;
    closeConfirm();
    if (cb) cb();
  });

  els["admin-item-list"].addEventListener("click", function (e) {
    var btn = e.target.closest("[data-action]");
    if (!btn) return;
    var item = findItem(btn.getAttribute("data-id"));
    if (!item) return;
    var action = btn.getAttribute("data-action");
    if (action === "edit") { openItemForm(item); return; }
    if (action === "redeem" || action === "restock" || action === "adjust") {
      openStockForm(item, action);
      return;
    }
    if (action === "toggle") {
      api("set_status", { id: item.id, status: item.status === "on" ? "off" : "on" })
        .then(function () { return afterChange(item.status === "on" ? "已下架：" + item.name : "已上架：" + item.name); })
        .catch(function (err) { toast(err.message); });
      return;
    }
    if (action === "archive") {
      if (!window.confirm("確定要封存「" + item.name + "」嗎？封存後展示頁看不到，之後可還原。")) return;
      api("set_status", { id: item.id, status: "archived" })
        .then(function () { return afterChange("已封存：" + item.name); })
        .catch(function (err) { toast(err.message); });
      return;
    }
    if (action === "restore") {
      api("set_status", { id: item.id, status: "off" })
        .then(function () { return afterChange("已還原為下架：" + item.name); })
        .catch(function (err) { toast(err.message); });
      return;
    }
    if (action === "duplicate") {
      api("duplicate_item", { id: item.id })
        .then(function () { return afterChange("已複製（副本先下架、數量 0，請編輯確認後再上架）"); })
        .catch(function (err) { toast(err.message); });
    }
  });

  els["item-image"].addEventListener("input", updateImagePreview);
  els["item-category"].addEventListener("input", function () {
    if (!els["item-image"].value.trim()) updateImagePreview();
  });
  els["item-modal"].addEventListener("click", function (e) {
    if (e.target.closest("[data-close-item]")) closeItemForm();
  });
  els["stock-modal"].addEventListener("click", function (e) {
    if (e.target.closest("[data-close-stock]")) closeStockForm();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeItemForm(); closeStockForm(); closeConfirm(); }
  });

  els["item-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    var item = {
      id: els["item-id"].value,
      name: els["item-name"].value,
      points: Number(els["item-points"].value),
      stock: Number(els["item-stock"].value),
      category: els["item-category"].value,
      sort_order: els["item-sort"].value === "" ? 100 : Number(els["item-sort"].value),
      image_url: els["item-image"].value,
      description: els["item-description"].value,
      note: els["item-note"].value,
      status: els["item-status"].value
    };
    api("save_item", { item: item })
      .then(function () { closeItemForm(); return afterChange("已儲存：" + item.name); })
      .catch(function (err) { toast(err.message); });
  });

  els["stock-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    var item = findItem(els["stock-item-id"].value);
    if (!item) return;
    var amount = Number(els["stock-amount"].value);
    if (!Number.isInteger(amount)) { toast("請輸入整數數量。"); return; }
    var delta;
    if (stockMode === "redeem") delta = -amount;
    else if (stockMode === "restock") delta = amount;
    else delta = amount - Number(item.stock);
    if (delta === 0) { toast("數量沒有變化。"); closeStockForm(); return; }
    api("stock_change", {
      id: item.id,
      delta: delta,
      reason: els["stock-reason"].value,
      note: els["stock-note"].value
    }).then(function (data) {
      closeStockForm();
      return afterChange(item.name + " 目前剩 " + data.item.stock + " 個");
    }).catch(function (err) { toast(err.message); });
  });

  els["settings-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    api("save_settings", {
      settings: {
        title: els["setting-title"].value,
        subtitle: els["setting-subtitle"].value,
        announcement: els["setting-announcement"].value,
        rules: els["setting-rules"].value
      }
    }).then(function () { return afterChange("網站設定已儲存，展示頁重新整理即可看到。"); })
      .catch(function (err) { toast(err.message); });
  });

  els["export-button"].addEventListener("click", function () {
    api("export_data").then(function (data) {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      var stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = "honor-rewards-backup-" + stamp + ".json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("備份已匯出");
    }).catch(function (err) { toast(err.message); });
  });

  els["import-file"].addEventListener("change", function (e) {
    var file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    file.text().then(function (text) {
      var data;
      try { data = JSON.parse(text); } catch (err) { toast("備份檔不是有效的 JSON。"); return; }
      if (!data || !Array.isArray(data.items)) { toast("備份檔格式不正確。"); return; }
      if (!window.confirm("匯入將取代目前所有物品（共 " + data.items.length + " 件）與網站設定，確定要匯入嗎？")) return;
      api("import_data", { data: data })
        .then(function (result) { return afterChange("匯入完成，共 " + result.imported_items + " 件物品。"); })
        .catch(function (err) { toast(err.message); });
    }).catch(function () { toast("讀取備份檔失敗。"); });
  });

  els["password-form"].addEventListener("submit", function (e) {
    e.preventDefault();
    api("change_password", {
      current_password: els["current-password"].value,
      new_password: els["new-password"].value
    }).then(function () {
      toast("密碼已修改，請用新密碼重新登入。");
      showLogin("密碼已修改，請用新密碼重新登入。");
    }).catch(function (err) { toast(err.message); });
  });

  /* ===== 初始狀態 ===== */
  if (configured && getToken()) {
    showAdmin();
    refresh().catch(function () { /* UNAUTHORIZED 已由 api() 切回登入頁 */ });
  } else {
    showLogin("");
  }
})();
