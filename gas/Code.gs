/**
 * 榮譽制度兌換物品展示頁面 — GAS 後端 API
 *
 * 部署方式見 README.md：這支程式要貼在「綁定 Google Sheets 的 Apps Script 專案」裡
 * （從 Sheets 的「擴充功能 → Apps Script」開啟），並與 Seed.gs 放在同一個專案。
 *
 * 安全原則：
 * - 公開 API（doGet）只回傳上架中物品與公開設定（標題/副標/規則/公告/更新時間）。
 * - 下架/封存物品、Settings 原始列、密碼雜湊、StockLog 絕不經公開 API 外洩。
 * - 所有管理操作都要有效 token；密碼只存加鹽雜湊在 Settings 表。
 */

var ITEMS_SHEET = "Items";
var SETTINGS_SHEET = "Settings";
var STOCKLOG_SHEET = "StockLog";

var ITEM_HEADERS = ["id", "name", "description", "image_url", "category", "points",
  "stock", "status", "sort_order", "note", "created_at", "updated_at"];
var SETTINGS_HEADERS = ["key", "value"];
var STOCKLOG_HEADERS = ["id", "created_at", "item_id", "item_name", "delta",
  "stock_after", "reason", "note"];

var PUBLIC_SETTING_KEYS = ["title", "subtitle", "rules", "announcement"];
var VALID_STATUS = { "on": true, "off": true, "archived": true };
var VALID_REASONS = { "兌換": true, "補貨": true, "調整": true };

var TOKEN_TTL_MS = 2 * 60 * 60 * 1000;      // 登入有效 2 小時
var MAX_LOGIN_FAILURES = 5;                  // 連錯 5 次
var LOGIN_LOCK_MS = 10 * 60 * 1000;          // 鎖定 10 分鐘
var HASH_ITERATIONS = 1000;
var MAX_STOCK_LOG_RETURN = 100;

/* ================= 入口 ================= */

function doGet(e) {
  try {
    return jsonResponse_({ ok: true, data: publicData_() });
  } catch (err) {
    return jsonResponse_({ ok: false, error: { code: "SERVER_ERROR", message: "後端發生錯誤，請稍後再試。" } });
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    var action = String(body.action || "");
    var result;
    switch (action) {
      case "login": result = login_(body); break;
      case "admin_list": result = withAuth_(body, function () { return adminList_(); }); break;
      case "save_item": result = withAuth_(body, function () { return saveItem_(body.item || {}); }); break;
      case "set_status": result = withAuth_(body, function () { return setStatus_(body); }); break;
      case "duplicate_item": result = withAuth_(body, function () { return duplicateItem_(body); }); break;
      case "stock_change": result = withAuth_(body, function () { return stockChange_(body); }); break;
      case "save_settings": result = withAuth_(body, function () { return saveSettings_(body.settings || {}); }); break;
      case "export_data": result = withAuth_(body, function () { return exportData_(); }); break;
      case "import_data": result = withAuth_(body, function () { return importData_(body.data || {}); }); break;
      case "change_password": result = withAuth_(body, function () { return changePassword_(body); }); break;
      case "logout": result = withAuth_(body, function () { return { loggedOut: true }; }); break;
      default:
        return jsonResponse_({ ok: false, error: { code: "BAD_REQUEST", message: "不支援的操作。" } });
    }
    return jsonResponse_({ ok: true, data: result });
  } catch (err) {
    if (err && err.isApiError) {
      return jsonResponse_({ ok: false, error: { code: err.code, message: err.message } });
    }
    return jsonResponse_({ ok: false, error: { code: "SERVER_ERROR", message: "後端發生錯誤，請稍後再試。" } });
  }
}

function apiError_(code, message) {
  var err = new Error(message);
  err.isApiError = true;
  err.code = code;
  return err;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ================= Sheets 選單與初始化 ================= */

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("榮譽制度")
      .addItem("初始化資料表（setup）", "setup")
      .addItem("設定／重設管理密碼", "setAdminPasswordFromMenu")
      .addToUi();
  } catch (err) {
    // 非綁定試算表環境時略過選單
  }
}

/**
 * 初始化：建三張表、匯入範例物品與預設設定。
 * 重跑安全：已有物品不覆寫、已有設定不覆寫、密碼不更動。
 */
function setup() {
  return withLock_(function () {
    var ss = getSpreadsheet_();
    ensureSheet_(ss, ITEMS_SHEET, ITEM_HEADERS);
    ensureSheet_(ss, SETTINGS_SHEET, SETTINGS_HEADERS);
    ensureSheet_(ss, STOCKLOG_SHEET, STOCKLOG_HEADERS);

    var settings = readSettings_();
    PUBLIC_SETTING_KEYS.forEach(function (key) {
      if (settings[key] == null || settings[key] === "") {
        setSetting_(key, (SEED_DATA.settings && SEED_DATA.settings[key]) || "");
      }
    });

    var items = readItems_();
    if (items.length === 0 && SEED_DATA.items) {
      var now = nowIso_();
      SEED_DATA.items.forEach(function (seedItem) {
        var item = validateItem_(seedItem, true);
        item.created_at = now;
        item.updated_at = now;
        appendItemRow_(item);
      });
    }
    if (!readSettings_()["last_updated_at"]) {
      setSetting_("last_updated_at", nowIso_());
    }
    return "初始化完成：Items / Settings / StockLog 三張表已就緒。";
  });
}

/** 從 Sheets 選單設定管理密碼（明碼只出現在輸入框，不寫進程式碼）。 */
function setAdminPasswordFromMenu() {
  var ui = SpreadsheetApp.getUi();
  var response = ui.prompt(
    "設定管理密碼",
    "請輸入新的管理密碼（至少 6 個字元）。密碼只會以加鹽雜湊存進 Settings 表，不會存明碼。",
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return;
  var password = response.getResponseText();
  try {
    setAdminPassword_(password);
    ui.alert("管理密碼已設定完成。之後請用這個密碼登入管理頁 admin.html。");
  } catch (err) {
    ui.alert("設定失敗：" + err.message);
  }
}

function setAdminPassword_(password) {
  password = String(password || "");
  if (password.length < 6) {
    throw apiError_("VALIDATION", "管理密碼至少需要 6 個字元。");
  }
  return withLock_(function () {
    ensureSheet_(getSpreadsheet_(), SETTINGS_SHEET, SETTINGS_HEADERS);
    var salt = Utilities.getUuid().replace(/-/g, "");
    setSetting_("admin_salt", salt);
    setSetting_("admin_hash", hashPassword_(salt, password));
    setSetting_("login_fail_count", "0");
    setSetting_("login_locked_until", "0");
    return true;
  });
}

/* ================= 公開資料 ================= */

function publicData_() {
  var settings = readSettings_();
  var publicSettings = {};
  PUBLIC_SETTING_KEYS.forEach(function (key) {
    publicSettings[key] = settings[key] || "";
  });
  var items = readItems_()
    .filter(function (item) { return item.status === "on"; })
    .sort(compareItems_)
    .map(function (item) {
      return {
        id: item.id,
        name: item.name,
        description: item.description,
        image_url: item.image_url,
        category: item.category,
        points: item.points,
        stock: item.stock,
        sort_order: item.sort_order,
        note: item.note,
        updated_at: item.updated_at
      };
    });
  return {
    settings: publicSettings,
    items: items,
    updated_at: settings["last_updated_at"] || ""
  };
}

function compareItems_(a, b) {
  var d = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
  if (d !== 0) return d;
  d = (Number(a.points) || 0) - (Number(b.points) || 0);
  if (d !== 0) return d;
  return String(a.name || "") < String(b.name || "") ? -1 : 1;
}

/* ================= 登入與 token ================= */

function login_(body) {
  return withLock_(function () {
    var settings = readSettings_();
    if (!settings["admin_hash"] || !settings["admin_salt"]) {
      throw apiError_("NO_PASSWORD_SET", "尚未設定管理密碼，請先在 Google Sheets 的「榮譽制度」選單設定管理密碼。");
    }
    var nowMs = Date.now();
    var lockedUntil = Number(settings["login_locked_until"] || 0);
    if (lockedUntil > nowMs) {
      var minutes = Math.ceil((lockedUntil - nowMs) / 60000);
      throw apiError_("LOCKED", "登入失敗次數過多，已鎖定，請約 " + minutes + " 分鐘後再試。");
    }
    var password = String(body.password || "");
    var candidate = hashPassword_(settings["admin_salt"], password);
    if (!constantTimeEquals_(candidate, settings["admin_hash"])) {
      var fails = Number(settings["login_fail_count"] || 0) + 1;
      if (fails >= MAX_LOGIN_FAILURES) {
        setSetting_("login_fail_count", "0");
        setSetting_("login_locked_until", String(nowMs + LOGIN_LOCK_MS));
        throw apiError_("LOCKED", "登入失敗次數過多，已鎖定 10 分鐘。");
      }
      setSetting_("login_fail_count", String(fails));
      throw apiError_("UNAUTHORIZED", "密碼錯誤（還可嘗試 " + (MAX_LOGIN_FAILURES - fails) + " 次）。");
    }
    setSetting_("login_fail_count", "0");
    setSetting_("login_locked_until", "0");
    var expiresAt = nowMs + TOKEN_TTL_MS;
    return { token: issueToken_(settings, expiresAt), expires_at: new Date(expiresAt).toISOString() };
  });
}

function issueToken_(settings, expiresAtMs) {
  var payload = {
    exp: expiresAtMs,
    fp: passwordFingerprint_(settings["admin_hash"])
  };
  var payloadPart = base64UrlEncode_(JSON.stringify(payload));
  var signature = sign_(settings, payloadPart);
  return payloadPart + "." + signature;
}

function verifyToken_(token) {
  var settings = readSettings_();
  if (!settings["admin_hash"] || !settings["admin_salt"]) return false;
  var parts = String(token || "").split(".");
  if (parts.length !== 2) return false;
  var expected = sign_(settings, parts[0]);
  if (!constantTimeEquals_(expected, parts[1])) return false;
  var payload;
  try {
    payload = JSON.parse(base64UrlDecode_(parts[0]));
  } catch (err) {
    return false;
  }
  if (!payload || Number(payload.exp) <= Date.now()) return false;
  // 改密碼後 admin_hash 必變，指紋隨之改變，舊 token 立即失效（不依賴時間戳）。
  if (payload.fp !== passwordFingerprint_(settings["admin_hash"])) return false;
  return true;
}

function withAuth_(body, fn) {
  if (!verifyToken_(body.token)) {
    throw apiError_("UNAUTHORIZED", "登入已失效，請重新登入。");
  }
  return fn();
}

function sign_(settings, payloadPart) {
  var key = settings["admin_salt"] + ":" + settings["admin_hash"];
  var raw = Utilities.computeHmacSha256Signature(payloadPart, key);
  return base64UrlEncodeBytes_(raw);
}

function passwordFingerprint_(hash) {
  return sha256Hex_(String(hash)).substring(0, 16);
}

function hashPassword_(salt, password) {
  var value = salt + ":" + password;
  for (var i = 0; i < HASH_ITERATIONS; i++) {
    value = sha256Hex_(value);
  }
  return value;
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var hex = "";
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] & 0xff;
    hex += (b < 16 ? "0" : "") + b.toString(16);
  }
  return hex;
}

function base64UrlEncode_(text) {
  return Utilities.base64Encode(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlEncodeBytes_(bytes) {
  return Utilities.base64Encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode_(text) {
  var padded = String(text).replace(/-/g, "+").replace(/_/g, "/");
  while (padded.length % 4 !== 0) padded += "=";
  return Utilities.newBlob(Utilities.base64Decode(padded)).getDataAsString();
}

function constantTimeEquals_(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function changePassword_(body) {
  return withLock_(function () {
    var settings = readSettings_();
    var current = String(body.current_password || "");
    var next = String(body.new_password || "");
    if (!constantTimeEquals_(hashPassword_(settings["admin_salt"], current), settings["admin_hash"])) {
      throw apiError_("UNAUTHORIZED", "目前密碼不正確。");
    }
    if (next.length < 6) {
      throw apiError_("VALIDATION", "新密碼至少需要 6 個字元。");
    }
    if (next === current) {
      throw apiError_("VALIDATION", "新密碼不能和目前密碼相同。");
    }
    var salt = Utilities.getUuid().replace(/-/g, "");
    setSetting_("admin_salt", salt);
    setSetting_("admin_hash", hashPassword_(salt, next));
    setSetting_("login_fail_count", "0");
    setSetting_("login_locked_until", "0");
    return { changed: true };
  });
}

/* ================= 管理操作 ================= */

function adminList_() {
  var settings = readSettings_();
  var publicSettings = {};
  PUBLIC_SETTING_KEYS.forEach(function (key) { publicSettings[key] = settings[key] || ""; });
  var items = readItems_().sort(compareItems_).map(stripRow_);
  var log = readStockLog_().slice(-MAX_STOCK_LOG_RETURN).reverse();
  return {
    settings: publicSettings,
    items: items,
    stock_log: log,
    updated_at: settings["last_updated_at"] || ""
  };
}

function stripRow_(item) {
  var copy = {};
  ITEM_HEADERS.forEach(function (key) { copy[key] = item[key]; });
  return copy;
}

function saveItem_(input) {
  return withLock_(function () {
    var item = validateItem_(input, false);
    var items = readItems_();
    var now = nowIso_();
    if (item.id) {
      var existing = findItem_(items, item.id);
      if (!existing) throw apiError_("NOT_FOUND", "找不到這個物品，可能已被刪除。");
      item.created_at = existing.created_at || now;
      item.updated_at = now;
      writeItemRow_(existing._row, item);
      if (Number(existing.stock) !== Number(item.stock)) {
        appendStockLog_(item, Number(item.stock) - Number(existing.stock), "調整", "編輯物品時調整數量");
      }
    } else {
      item.id = newId_("item", items);
      item.created_at = now;
      item.updated_at = now;
      appendItemRow_(item);
      if (Number(item.stock) > 0) {
        appendStockLog_(item, Number(item.stock), "補貨", "新增物品初始數量");
      }
    }
    touchUpdated_();
    return { item: stripRow_(item) };
  });
}

function setStatus_(body) {
  return withLock_(function () {
    var status = String(body.status || "");
    if (!VALID_STATUS[status]) {
      throw apiError_("VALIDATION", "狀態不正確。");
    }
    var items = readItems_();
    var existing = findItem_(items, String(body.id || ""));
    if (!existing) throw apiError_("NOT_FOUND", "找不到這個物品。");
    existing.status = status;
    existing.updated_at = nowIso_();
    writeItemRow_(existing._row, existing);
    touchUpdated_();
    return { item: stripRow_(existing) };
  });
}

function duplicateItem_(body) {
  return withLock_(function () {
    var items = readItems_();
    var existing = findItem_(items, String(body.id || ""));
    if (!existing) throw apiError_("NOT_FOUND", "找不到這個物品。");
    var now = nowIso_();
    var copy = stripRow_(existing);
    copy.id = newId_("item", items);
    copy.name = (existing.name + "（副本）").substring(0, 60);
    copy.status = "off";   // 副本先下架，確認內容與數量後再上架
    copy.stock = 0;        // 避免複製出不存在的庫存，補貨時再加
    copy.created_at = now;
    copy.updated_at = now;
    appendItemRow_(copy);
    touchUpdated_();
    return { item: copy };
  });
}

function stockChange_(body) {
  return withLock_(function () {
    var delta = body.delta;
    if (!isInteger_(delta) || Number(delta) === 0 || Math.abs(Number(delta)) > 100000) {
      throw apiError_("VALIDATION", "異動數量必須是非零整數。");
    }
    delta = Number(delta);
    var reason = String(body.reason || "調整").trim();
    if (!VALID_REASONS[reason]) {
      throw apiError_("VALIDATION", "異動原因不正確。");
    }
    var note = String(body.note || "").trim().substring(0, 200);
    var items = readItems_();
    var existing = findItem_(items, String(body.id || ""));
    if (!existing) throw apiError_("NOT_FOUND", "找不到這個物品。");
    var newStock = Number(existing.stock) + delta;
    if (newStock < 0) {
      throw apiError_("INSUFFICIENT_STOCK", "剩餘數量不足，目前只剩 " + existing.stock + " 個。");
    }
    existing.stock = newStock;
    existing.updated_at = nowIso_();
    writeItemRow_(existing._row, existing);
    appendStockLog_(existing, delta, reason, note);
    touchUpdated_();
    return { item: stripRow_(existing) };
  });
}

function saveSettings_(input) {
  return withLock_(function () {
    var limits = { title: 60, subtitle: 120, rules: 2000, announcement: 500 };
    var saved = {};
    PUBLIC_SETTING_KEYS.forEach(function (key) {
      var value = String(input[key] == null ? "" : input[key]).trim();
      if (value.length > limits[key]) {
        throw apiError_("VALIDATION", "「" + key + "」內容太長（上限 " + limits[key] + " 字）。");
      }
      saved[key] = value;
    });
    if (!saved.title) {
      throw apiError_("VALIDATION", "網站標題不能空白。");
    }
    PUBLIC_SETTING_KEYS.forEach(function (key) { setSetting_(key, saved[key]); });
    touchUpdated_();
    return { settings: saved };
  });
}

function exportData_() {
  var settings = readSettings_();
  var publicSettings = {};
  PUBLIC_SETTING_KEYS.forEach(function (key) { publicSettings[key] = settings[key] || ""; });
  return {
    app: "honor-rewards",
    version: 1,
    exported_at: nowIso_(),
    settings: publicSettings,
    items: readItems_().sort(compareItems_).map(stripRow_),
    stock_log: readStockLog_()
  };
}

function importData_(data) {
  return withLock_(function () {
    if (!data || !Array.isArray(data.items)) {
      throw apiError_("VALIDATION", "備份檔格式不正確（缺少 items）。");
    }
    if (data.items.length > 2000) {
      throw apiError_("VALIDATION", "備份檔物品數量過多。");
    }
    // 先全部驗證，通過後才寫入，避免匯入到一半壞掉。
    var seenIds = {};
    var validated = data.items.map(function (raw) {
      var item = validateItem_(raw, true);
      if (!item.id) item.id = newId_("item", []);
      if (seenIds[item.id]) item.id = newId_("item", []);
      seenIds[item.id] = true;
      item.created_at = String(raw.created_at || nowIso_());
      item.updated_at = String(raw.updated_at || nowIso_());
      return item;
    });
    var logRows = null;
    if (Array.isArray(data.stock_log)) {
      logRows = data.stock_log.slice(-5000).map(function (raw) {
        return [
          String(raw.id || newId_("log", [])),
          String(raw.created_at || nowIso_()),
          String(raw.item_id || ""),
          String(raw.item_name || "").substring(0, 60),
          isInteger_(raw.delta) ? Number(raw.delta) : 0,
          isInteger_(raw.stock_after) ? Number(raw.stock_after) : 0,
          VALID_REASONS[String(raw.reason || "")] ? String(raw.reason) : "調整",
          String(raw.note || "").substring(0, 200)
        ];
      });
    }
    replaceAllItems_(validated);
    if (data.settings) {
      var limits = { title: 60, subtitle: 120, rules: 2000, announcement: 500 };
      PUBLIC_SETTING_KEYS.forEach(function (key) {
        if (data.settings[key] != null) {
          setSetting_(key, String(data.settings[key]).trim().substring(0, limits[key]));
        }
      });
    }
    if (logRows) replaceStockLog_(logRows);
    touchUpdated_();
    return { imported_items: validated.length };
  });
}

/* ================= 驗證 ================= */

function isInteger_(value) {
  if (typeof value === "number") return isFinite(value) && Math.floor(value) === value;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return true;
  return false;
}

function validateItem_(input, keepId) {
  input = input || {};
  var item = {};
  item.id = keepId || input.id ? String(input.id || "").trim() : "";
  item.name = String(input.name || "").trim();
  if (!item.name) throw apiError_("VALIDATION", "物品名稱不能空白。");
  if (item.name.length > 60) throw apiError_("VALIDATION", "物品名稱太長（上限 60 字）。");

  item.description = String(input.description || "").trim();
  if (item.description.length > 500) throw apiError_("VALIDATION", "物品說明太長（上限 500 字）。");

  item.image_url = String(input.image_url || "").trim();
  if (item.image_url) {
    if (!/^https:\/\/[^\s"'<>]+$/i.test(item.image_url) || item.image_url.length > 1000) {
      throw apiError_("VALIDATION", "圖片網址必須是 https:// 開頭的完整網址，或留空。");
    }
  }

  item.category = String(input.category || "").trim();
  if (item.category.length > 20) throw apiError_("VALIDATION", "分類太長（上限 20 字）。");

  if (!isInteger_(input.points) || Number(input.points) < 0 || Number(input.points) > 100000) {
    throw apiError_("VALIDATION", "兌換點數必須是 0 以上的整數。");
  }
  item.points = Number(input.points);

  if (!isInteger_(input.stock) || Number(input.stock) < 0 || Number(input.stock) > 100000) {
    throw apiError_("VALIDATION", "剩餘數量必須是 0 以上的整數。");
  }
  item.stock = Number(input.stock);

  item.status = String(input.status || "off").trim();
  if (!VALID_STATUS[item.status]) {
    throw apiError_("VALIDATION", "上架狀態不正確。");
  }

  if (input.sort_order == null || input.sort_order === "") {
    item.sort_order = 100;
  } else if (!isInteger_(input.sort_order) || Math.abs(Number(input.sort_order)) > 100000) {
    throw apiError_("VALIDATION", "排序必須是整數。");
  } else {
    item.sort_order = Number(input.sort_order);
  }

  item.note = String(input.note || "").trim();
  if (item.note.length > 200) throw apiError_("VALIDATION", "備註太長（上限 200 字）。");

  item.created_at = String(input.created_at || "");
  item.updated_at = String(input.updated_at || "");
  return item;
}

/* ================= Sheets 存取 ================= */

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (id) return SpreadsheetApp.openById(id);
  throw apiError_("SERVER_ERROR", "找不到資料庫試算表，請確認 Apps Script 是從 Sheets 的「擴充功能」開啟。");
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  var firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  var needsHeader = false;
  for (var i = 0; i < headers.length; i++) {
    if (String(firstRow[i] || "") !== headers[i]) needsHeader = true;
  }
  if (needsHeader && sheet.getLastRow() <= 1) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getSheet_(name, headers) {
  return ensureSheet_(getSpreadsheet_(), name, headers);
}

function normalizeCell_(value) {
  if (value instanceof Date) return value.toISOString();
  return value;
}

function readTable_(sheet, headers) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var rows = [];
  values.forEach(function (row, index) {
    var obj = { _row: index + 2 };
    var hasValue = false;
    headers.forEach(function (key, col) {
      obj[key] = normalizeCell_(row[col]);
      if (obj[key] !== "" && obj[key] != null) hasValue = true;
    });
    if (hasValue) rows.push(obj);
  });
  return rows;
}

function readItems_() {
  return readTable_(getSheet_(ITEMS_SHEET, ITEM_HEADERS), ITEM_HEADERS).map(function (row) {
    row.points = Number(row.points) || 0;
    row.stock = Number(row.stock) || 0;
    row.sort_order = Number(row.sort_order) || 0;
    ["id", "name", "description", "image_url", "category", "status", "note", "created_at", "updated_at"]
      .forEach(function (key) { row[key] = String(row[key] == null ? "" : row[key]); });
    return row;
  });
}

function findItem_(items, id) {
  for (var i = 0; i < items.length; i++) {
    if (items[i].id === id) return items[i];
  }
  return null;
}

function itemToRow_(item) {
  return ITEM_HEADERS.map(function (key) { return item[key]; });
}

function appendItemRow_(item) {
  getSheet_(ITEMS_SHEET, ITEM_HEADERS).appendRow(itemToRow_(item));
}

function writeItemRow_(rowNumber, item) {
  getSheet_(ITEMS_SHEET, ITEM_HEADERS)
    .getRange(rowNumber, 1, 1, ITEM_HEADERS.length)
    .setValues([itemToRow_(item)]);
}

function replaceAllItems_(items) {
  var sheet = getSheet_(ITEMS_SHEET, ITEM_HEADERS);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, ITEM_HEADERS.length).clearContent();
  }
  if (items.length > 0) {
    sheet.getRange(2, 1, items.length, ITEM_HEADERS.length)
      .setValues(items.map(itemToRow_));
  }
}

function readSettings_() {
  var rows = readTable_(getSheet_(SETTINGS_SHEET, SETTINGS_HEADERS), SETTINGS_HEADERS);
  var settings = {};
  rows.forEach(function (row) {
    settings[String(row.key)] = String(row.value == null ? "" : row.value);
  });
  return settings;
}

function setSetting_(key, value) {
  var sheet = getSheet_(SETTINGS_SHEET, SETTINGS_HEADERS);
  var rows = readTable_(sheet, SETTINGS_HEADERS);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].key) === key) {
      sheet.getRange(rows[i]._row, 2, 1, 1).setValues([[String(value)]]);
      return;
    }
  }
  sheet.appendRow([key, String(value)]);
}

function readStockLog_() {
  return readTable_(getSheet_(STOCKLOG_SHEET, STOCKLOG_HEADERS), STOCKLOG_HEADERS).map(function (row) {
    return {
      id: String(row.id || ""),
      created_at: String(row.created_at || ""),
      item_id: String(row.item_id || ""),
      item_name: String(row.item_name || ""),
      delta: Number(row.delta) || 0,
      stock_after: Number(row.stock_after) || 0,
      reason: String(row.reason || ""),
      note: String(row.note || "")
    };
  });
}

function appendStockLog_(item, delta, reason, note) {
  getSheet_(STOCKLOG_SHEET, STOCKLOG_HEADERS).appendRow([
    newId_("log", []),
    nowIso_(),
    item.id,
    item.name,
    delta,
    Number(item.stock),
    reason,
    String(note || "")
  ]);
}

function replaceStockLog_(rows) {
  var sheet = getSheet_(STOCKLOG_SHEET, STOCKLOG_HEADERS);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, STOCKLOG_HEADERS.length).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, STOCKLOG_HEADERS.length).setValues(rows);
  }
}

function touchUpdated_() {
  setSetting_("last_updated_at", nowIso_());
}

/* ================= 工具 ================= */

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function nowIso_() {
  return new Date().toISOString();
}

function newId_(prefix, existingItems) {
  var existing = {};
  (existingItems || []).forEach(function (item) { existing[item.id] = true; });
  var id;
  do {
    id = prefix + "-" + Utilities.getUuid().replace(/-/g, "").substring(0, 12);
  } while (existing[id]);
  return id;
}
