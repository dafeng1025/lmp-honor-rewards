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
      '" tabindex="0" role="button" data-item-id="' + escapeHtml(item.id) +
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
    html += "</div></div></article>";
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
    isConfiguredUrl: isConfiguredUrl
  };

  root.HonorLogic = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
