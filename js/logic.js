/* 共用純邏輯：展示頁與管理頁共用，也供 tests/frontend-smoke.mjs 在 Node 直接測試。 */
(function (root) {
  "use strict";

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  var CATEGORY_EMOJI = {
    "文具": "✏️",
    "零食": "🍪",
    "玩具": "🧸",
    "特權": "⭐",
    "書籍": "📚",
    "運動": "⚽",
    "美勞": "🎨",
    "生活用品": "🎒"
  };

  function categoryEmoji(category) {
    return CATEGORY_EMOJI[String(category || "").trim()] || "🎁";
  }

  function stockBadge(stock) {
    var n = Number(stock);
    if (!isFinite(n) || n <= 0) return { text: "已兌換完", className: "badge-soldout", soldOut: true };
    if (n === 1) return { text: "最後 1 個", className: "badge-last", soldOut: false };
    return { text: "剩 " + n + " 個", className: "badge-stock", soldOut: false };
  }

  function categoriesOf(items) {
    var seen = {};
    var list = [];
    (items || []).forEach(function (item) {
      var c = String(item.category || "").trim();
      if (c && !seen[c]) { seen[c] = true; list.push(c); }
    });
    return list.sort();
  }

  function filterItems(items, options) {
    var opts = options || {};
    var query = String(opts.query || "").trim().toLowerCase();
    var category = String(opts.category || "").trim();
    var myPoints = opts.myPoints;
    var onlyAffordable = !!opts.onlyAffordable;
    return (items || []).filter(function (item) {
      if (category && String(item.category || "").trim() !== category) return false;
      if (query) {
        var haystack = [item.name, item.description, item.category, item.note]
          .join(" ").toLowerCase();
        if (haystack.indexOf(query) === -1) return false;
      }
      if (onlyAffordable && myPoints != null && myPoints !== "") {
        if (Number(item.points) > Number(myPoints)) return false;
        if (Number(item.stock) <= 0) return false;
      }
      return true;
    });
  }

  function sortItems(items, mode) {
    var list = (items || []).slice();
    function byDefault(a, b) {
      var d = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
      if (d !== 0) return d;
      d = (Number(a.points) || 0) - (Number(b.points) || 0);
      if (d !== 0) return d;
      return String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant");
    }
    if (mode === "points-asc") {
      list.sort(function (a, b) { return (Number(a.points) || 0) - (Number(b.points) || 0) || byDefault(a, b); });
    } else if (mode === "points-desc") {
      list.sort(function (a, b) { return (Number(b.points) || 0) - (Number(a.points) || 0) || byDefault(a, b); });
    } else {
      list.sort(byDefault);
    }
    return list;
  }

  function pointsGap(item, myPoints) {
    if (myPoints == null || myPoints === "") return null;
    var gap = Number(item.points) - Number(myPoints);
    return gap > 0 ? gap : 0;
  }

  function imageHtml(item, className) {
    var emoji = categoryEmoji(item.category);
    var url = String(item.image_url || "").trim();
    if (url && /^https:\/\//i.test(url)) {
      return '<img class="' + className + '" src="' + escapeHtml(url) + '" alt="' +
        escapeHtml(item.name) + '" loading="lazy" data-emoji="' + escapeHtml(emoji) + '">';
    }
    return '<div class="' + className + ' item-emoji" aria-hidden="true">' + emoji + "</div>";
  }

  function cardHtml(item, myPoints) {
    var badge = stockBadge(item.stock);
    var gap = pointsGap(item, myPoints);
    var html = "";
    html += '<article class="card' + (badge.soldOut ? " card-soldout" : "") +
      '" tabindex="0" data-item-id="' + escapeHtml(item.id) +
      '" aria-label="' + escapeHtml(item.name) + '，' + escapeHtml(item.points) + ' 點，' + escapeHtml(badge.text) + '">';
    html += '<div class="card-media">' + imageHtml(item, "card-img");
    html += '<span class="badge ' + badge.className + '">' + escapeHtml(badge.text) + "</span></div>";
    html += '<div class="card-body">';
    if (item.category) html += '<span class="card-category">' + escapeHtml(item.category) + "</span>";
    html += '<h3 class="card-name">' + escapeHtml(item.name) + "</h3>";
    if (item.description) html += '<p class="card-desc">' + escapeHtml(item.description) + "</p>";
    html += '<div class="card-foot"><span class="points-pill">⭐ ' + escapeHtml(item.points) + " 點</span>";
    if (gap != null && gap > 0 && !badge.soldOut) {
      html += '<span class="gap-text">還差 ' + gap + " 點</span>";
    } else if (gap === 0 && !badge.soldOut) {
      html += '<span class="gap-text gap-ok">點數足夠 ✓</span>';
    }
    html += "</div>";
    html += '<button type="button" class="add-cart-btn" data-add-cart="' + escapeHtml(item.id) + '"' +
      (badge.soldOut ? " disabled" : "") + ">" +
      (badge.soldOut ? "已兌換完" : "＋ 加入預約") + "</button>";
    html += "</div></article>";
    return html;
  }

  function detailHtml(item, myPoints) {
    var badge = stockBadge(item.stock);
    var gap = pointsGap(item, myPoints);
    var html = '<div class="detail-media">' + imageHtml(item, "detail-img") + "</div>";
    html += '<div class="detail-body">';
    if (item.category) html += '<span class="card-category">' + escapeHtml(item.category) + "</span>";
    html += "<h3>" + escapeHtml(item.name) + "</h3>";
    html += '<p class="detail-points">⭐ ' + escapeHtml(item.points) + ' 點 <span class="badge ' +
      badge.className + '">' + escapeHtml(badge.text) + "</span></p>";
    if (item.description) html += '<p class="detail-desc">' + escapeHtml(item.description) + "</p>";
    if (item.note) html += '<p class="detail-note">📌 ' + escapeHtml(item.note) + "</p>";
    if (gap != null && gap > 0 && !badge.soldOut) html += '<p class="gap-text">你還差 ' + gap + " 點，加油！</p>";
    if (gap === 0 && !badge.soldOut) html += '<p class="gap-text gap-ok">你的點數足夠兌換 ✓</p>';
    html += '<button type="button" class="add-cart-btn add-cart-btn-detail" data-add-cart="' +
      escapeHtml(item.id) + '"' + (badge.soldOut ? " disabled" : "") + ">" +
      (badge.soldOut ? "已兌換完" : "＋ 加入預約") + "</button>";
    html += "</div>";
    return html;
  }

  function formatDateTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "/" + pad(d.getMonth() + 1) + "/" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function isConfiguredUrl(url) {
    return !!url && /^https:\/\//i.test(String(url)) && String(url).indexOf("PASTE_") === -1;
  }

  /* ===== 預約購物車（v1.1） ===== */
  var MAX_CART_QTY = 5;

  // cart: [{item_id, name, points, stock, qty}]，stock 為加入當下的可預約數量
  function cartTotals(cart) {
    var qty = 0, points = 0;
    (cart || []).forEach(function (line) {
      qty += Number(line.qty) || 0;
      points += (Number(line.points) || 0) * (Number(line.qty) || 0);
    });
    return { qty: qty, points: points };
  }

  // 回傳 {cart: 新購物車} 或 {error: 訊息}，不修改傳入的 cart
  function addToCart(cart, item) {
    var next = (cart || []).map(function (line) {
      return { item_id: line.item_id, name: line.name, points: line.points, stock: line.stock, qty: line.qty };
    });
    if (!item || Number(item.stock) <= 0) return { error: "這件物品目前沒有可預約數量。" };
    var existing = null;
    next.forEach(function (line) { if (line.item_id === item.id) existing = line; });
    var totals = cartTotals(next);
    if (totals.qty + 1 > MAX_CART_QTY) {
      return { error: "單筆預約最多 " + MAX_CART_QTY + " 件，請先減少其他物品。" };
    }
    if (existing) {
      if (existing.qty + 1 > Number(item.stock)) {
        return { error: "「" + item.name + "」可預約數量只剩 " + item.stock + " 個。" };
      }
      existing.qty += 1;
      existing.points = Number(item.points);
      existing.stock = Number(item.stock);
    } else {
      next.push({
        item_id: item.id, name: item.name,
        points: Number(item.points), stock: Number(item.stock), qty: 1
      });
    }
    return { cart: next };
  }

  function setCartQty(cart, itemId, qty) {
    qty = Number(qty);
    var next = [];
    var error = "";
    (cart || []).forEach(function (line) {
      if (line.item_id !== itemId) { next.push(line); return; }
      if (!isFinite(qty) || qty <= 0) return; // 數量 0 = 移除
      var capped = Math.min(Math.floor(qty), Number(line.stock) || 0);
      if (capped < Math.floor(qty)) error = "「" + line.name + "」可預約數量只剩 " + line.stock + " 個。";
      if (capped > 0) {
        next.push({ item_id: line.item_id, name: line.name, points: line.points, stock: line.stock, qty: capped });
      }
    });
    if (cartTotals(next).qty > MAX_CART_QTY) {
      return { error: "單筆預約最多 " + MAX_CART_QTY + " 件。" };
    }
    return error ? { cart: next, error: error } : { cart: next };
  }

  function validateCart(cart, myPoints) {
    if (!cart || cart.length === 0) return "請先選擇要預約的物品。";
    var totals = cartTotals(cart);
    if (totals.qty > MAX_CART_QTY) return "單筆預約最多 " + MAX_CART_QTY + " 件，你選了 " + totals.qty + " 件。";
    if (myPoints == null || myPoints === "" || !isFinite(Number(myPoints)) || Number(myPoints) < 0) {
      return "請先輸入你目前的點數。";
    }
    if (totals.points > Number(myPoints)) {
      return "預約總點數 " + totals.points + " 點，超過你的 " + Number(myPoints) +
        " 點，還差 " + (totals.points - Number(myPoints)) + " 點，請減少物品。";
    }
    return "";
  }

  /* ===== 預約狀態/篩選/統計（v1.1） ===== */
  var RESERVATION_STATUS_LABEL = {
    active: "進行中", redeemed: "已核銷", cancelled: "已取消", expired: "已到期取消"
  };

  function reservationStatusLabel(status) {
    return RESERVATION_STATUS_LABEL[status] || String(status || "");
  }

  function isExpiringSoon(reservation, nowMs) {
    if (!reservation || reservation.status !== "active") return false;
    var expiresMs = new Date(reservation.expires_at).getTime();
    if (isNaN(expiresMs)) return false;
    var now = nowMs == null ? Date.now() : nowMs;
    return expiresMs > now && expiresMs - now <= 2 * 24 * 60 * 60 * 1000;
  }

  function remainingDays(reservation, nowMs) {
    if (!reservation || reservation.status !== "active") return 0;
    var remainingMs = new Date(reservation.expires_at).getTime() -
      (nowMs == null ? Date.now() : nowMs);
    return remainingMs > 0 ? Math.ceil(remainingMs / (24 * 60 * 60 * 1000)) : 0;
  }

  function reservationItemsText(reservation) {
    return (reservation.items || []).map(function (line) {
      return line.name + "×" + line.qty;
    }).join("、");
  }

  // options: {status: ""|active|expiring|redeemed|cancelled|expired, className, query}
  function filterReservations(reservations, options, nowMs) {
    var opts = options || {};
    var status = String(opts.status || "");
    var className = String(opts.className || "").trim();
    var query = String(opts.query || "").trim().toLowerCase();
    return (reservations || []).filter(function (r) {
      if (status === "expiring") {
        if (!isExpiringSoon(r, nowMs)) return false;
      } else if (status && r.status !== status) return false;
      if (className && String(r.class_name) !== className) return false;
      if (query) {
        var haystack = [r.code, r.class_name, r.student_name, reservationItemsText(r)]
          .join(" ").toLowerCase();
        if (haystack.indexOf(query) === -1) return false;
      }
      return true;
    });
  }

  function sortReservationsForPrint(reservations) {
    return (reservations || []).slice().sort(function (a, b) {
      var d = String(a.class_name).localeCompare(String(b.class_name), "zh-Hant");
      if (d !== 0) return d;
      d = String(a.student_name).localeCompare(String(b.student_name), "zh-Hant");
      if (d !== 0) return d;
      return String(a.created_at).localeCompare(String(b.created_at));
    });
  }

  // from/to 為 yyyy-mm-dd 字串或空（全部）；以預約建立日期篩選
  function classStats(reservations, from, to) {
    var byClass = {};
    (reservations || []).forEach(function (r) {
      var created = String(r.created_at || "").slice(0, 10);
      if (from && created < from) return;
      if (to && created > to) return;
      var key = String(r.class_name || "");
      if (!byClass[key]) {
        byClass[key] = {
          class_name: key, active_count: 0, active_points: 0, active_qty: 0,
          redeemed_count: 0, expired_count: 0, cancelled_count: 0
        };
      }
      var s = byClass[key];
      if (r.status === "active") {
        s.active_count++;
        s.active_points += Number(r.total_points) || 0;
        (r.items || []).forEach(function (line) { s.active_qty += Number(line.qty) || 0; });
      } else if (r.status === "redeemed") s.redeemed_count++;
      else if (r.status === "expired") s.expired_count++;
      else if (r.status === "cancelled") s.cancelled_count++;
    });
    return Object.keys(byClass).sort().map(function (key) { return byClass[key]; });
  }

  /* ===== CSV 匯出（v1.1） ===== */
  function csvEscape(value) {
    var text = String(value == null ? "" : value);
    // 防試算表公式注入：開頭是 = + - @ 或 tab/CR 時加單引號前綴
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    if (/[",\n\r]/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function reservationsCsv(reservations) {
    var header = ["編號", "班級", "姓名", "物品明細", "總點數", "學生自填點數",
      "狀態", "預約時間", "到期時間", "核銷時間"];
    var lines = [header.map(csvEscape).join(",")];
    sortReservationsForPrint(reservations).forEach(function (r) {
      lines.push([
        r.code, r.class_name, r.student_name, reservationItemsText(r),
        r.total_points, r.input_points, reservationStatusLabel(r.status),
        formatDateTime(r.created_at), formatDateTime(r.expires_at),
        r.redeemed_at ? formatDateTime(r.redeemed_at) : ""
      ].map(csvEscape).join(","));
    });
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  /* ===== 列印 HTML（v1.1，A4） ===== */
  function reservationSlipHtml(reservation, siteTitle) {
    var r = reservation || {};
    var rows = (r.items || []).map(function (line) {
      return "<tr><td>" + escapeHtml(line.name) + "</td><td class=\"num\">" +
        escapeHtml(line.qty) + "</td><td class=\"num\">" + escapeHtml(line.points) +
        "</td><td class=\"num\">" + escapeHtml(Number(line.points) * Number(line.qty)) + "</td></tr>";
    }).join("");
    var remaining = r.remaining_points != null
      ? r.remaining_points
      : Math.max(0, (Number(r.input_points) || 0) - (Number(r.total_points) || 0));
    return '<div class="print-slip">' +
      "<h1>" + escapeHtml(siteTitle || "榮譽制度兌換專區") + "・預約兌換單</h1>" +
      '<p class="print-code">預約編號：<strong>' + escapeHtml(r.code) + "</strong></p>" +
      '<table class="print-meta"><tbody>' +
      "<tr><th>班級</th><td>" + escapeHtml(r.class_name) + "</td>" +
      "<th>姓名</th><td>" + escapeHtml(r.student_name) + "</td></tr>" +
      "<tr><th>預約日期</th><td>" + escapeHtml(formatDateTime(r.created_at)) + "</td>" +
      "<th>到期日</th><td>" + escapeHtml(formatDateTime(r.expires_at)) + "（逾時自動取消）</td></tr>" +
      "</tbody></table>" +
      '<table class="print-items"><thead><tr><th>物品</th><th class="num">數量</th>' +
      '<th class="num">單件點數</th><th class="num">小計</th></tr></thead><tbody>' + rows +
      "</tbody></table>" +
      '<p class="print-total">總點數：<strong>' + escapeHtml(r.total_points) + " 點</strong>" +
      "・目前點數：" + escapeHtml(r.input_points) + " 點" +
      "・兌換後預估剩餘：" + escapeHtml(remaining) + " 點</p>" +
      '<p class="print-note">請攜帶點數紀錄找老師兌換；到期未兌換，預約自動取消。</p>' +
      '<div class="print-sign"><span>☐ 點數確認</span><span>老師簽名：＿＿＿＿＿＿＿＿</span></div>' +
      "</div>";
  }

  function reservationListPrintHtml(reservations, meta) {
    var m = meta || {};
    var sorted = sortReservationsForPrint(reservations);
    var totalPoints = sorted.reduce(function (sum, r) {
      return sum + (Number(r.total_points) || 0);
    }, 0);
    var rows = sorted.map(function (r) {
      return "<tr><td class=\"check\">☐</td><td>" + escapeHtml(r.code) + "</td><td>" +
        escapeHtml(r.class_name) + "</td><td>" + escapeHtml(r.student_name) + "</td><td>" +
        escapeHtml(reservationItemsText(r)) + '</td><td class="num">' +
        escapeHtml(r.total_points) + "</td><td>" + escapeHtml(formatDateTime(r.created_at)) +
        "</td><td>" + escapeHtml(formatDateTime(r.expires_at)) + "</td><td></td></tr>";
    }).join("");
    return '<div class="print-list">' +
      "<h1>" + escapeHtml(m.title || "預約清單") + "</h1>" +
      '<p class="print-list-meta">列印日期：' + escapeHtml(m.printedAt || "") +
      "・篩選：" + escapeHtml(m.filterText || "全部") +
      "・共 " + sorted.length + " 筆・總點數 " + totalPoints + " 點</p>" +
      '<table class="print-items"><thead><tr><th>核銷</th><th>編號</th><th>班級</th><th>姓名</th>' +
      '<th>物品明細</th><th class="num">總點數</th><th>預約日</th><th>到期日</th><th>備註</th></tr></thead>' +
      "<tbody>" + rows + "</tbody></table></div>";
  }

  var api = {
    escapeHtml: escapeHtml,
    categoryEmoji: categoryEmoji,
    stockBadge: stockBadge,
    categoriesOf: categoriesOf,
    filterItems: filterItems,
    sortItems: sortItems,
    pointsGap: pointsGap,
    imageHtml: imageHtml,
    cardHtml: cardHtml,
    detailHtml: detailHtml,
    formatDateTime: formatDateTime,
    isConfiguredUrl: isConfiguredUrl,
    MAX_CART_QTY: MAX_CART_QTY,
    cartTotals: cartTotals,
    addToCart: addToCart,
    setCartQty: setCartQty,
    validateCart: validateCart,
    reservationStatusLabel: reservationStatusLabel,
    isExpiringSoon: isExpiringSoon,
    remainingDays: remainingDays,
    reservationItemsText: reservationItemsText,
    filterReservations: filterReservations,
    sortReservationsForPrint: sortReservationsForPrint,
    classStats: classStats,
    csvEscape: csvEscape,
    reservationsCsv: reservationsCsv,
    reservationSlipHtml: reservationSlipHtml,
    reservationListPrintHtml: reservationListPrintHtml
  };

  root.HonorLogic = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
