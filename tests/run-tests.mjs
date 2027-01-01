// GAS 後端邏輯測試：用 Node vm 載入 gas/Code.gs + gas/Seed.gs，mock Sheets/Utilities 等服務。
// 執行：node tests/run-tests.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import crypto from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
let failed = 0;
function check(name, condition) {
  if (condition) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ FAIL: " + name); }
}

/* ---------- Mock Sheets ---------- */
class MockSheet {
  constructor(name) { this.name = name; this.rows = []; this.frozen = 0; }
  getLastRow() {
    let last = 0;
    this.rows.forEach((row, i) => {
      if (row.some((c) => c !== "" && c != null)) last = i + 1;
    });
    return last;
  }
  getRange(row, col, numRows = 1, numCols = 1) {
    const sheet = this;
    return {
      getValues() {
        const out = [];
        for (let r = 0; r < numRows; r++) {
          const line = [];
          for (let c = 0; c < numCols; c++) {
            const src = sheet.rows[row - 1 + r] || [];
            line.push(src[col - 1 + c] === undefined ? "" : src[col - 1 + c]);
          }
          out.push(line);
        }
        return out;
      },
      setValues(values) {
        values.forEach((line, r) => {
          if (!sheet.rows[row - 1 + r]) sheet.rows[row - 1 + r] = [];
          line.forEach((v, c) => { sheet.rows[row - 1 + r][col - 1 + c] = v; });
        });
      },
      clearContent() {
        for (let r = 0; r < numRows; r++) {
          if (!sheet.rows[row - 1 + r]) continue;
          for (let c = 0; c < numCols; c++) sheet.rows[row - 1 + r][col - 1 + c] = "";
        }
      }
    };
  }
  appendRow(row) { this.rows.push(row.slice()); }
  setFrozenRows(n) { this.frozen = n; }
}

class MockSpreadsheet {
  constructor() { this.sheets = new Map(); }
  getSheetByName(name) { return this.sheets.get(name) || null; }
  insertSheet(name) {
    const sheet = new MockSheet(name);
    this.sheets.set(name, sheet);
    return sheet;
  }
}

function signedBytes(buffer) {
  return Array.from(buffer).map((b) => (b > 127 ? b - 256 : b));
}

function makeContext(spreadsheet, promptQueue = []) {
  const context = {
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
      getUi: () => ({
        createMenu: () => ({ addItem() { return this; }, addToUi() {} }),
        prompt: () => {
          const text = promptQueue.shift() || "";
          return { getSelectedButton: () => "OK", getResponseText: () => text };
        },
        alert: () => {},
        ButtonSet: { OK_CANCEL: "OK_CANCEL" },
        Button: { OK: "OK" }
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => null })
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (text) => ({
        text,
        setMimeType() { return this; },
        getContent() { return this.text; }
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "SHA_256" },
      Charset: { UTF_8: "UTF_8" },
      computeDigest: (_algo, text) =>
        signedBytes(crypto.createHash("sha256").update(String(text), "utf8").digest()),
      computeHmacSha256Signature: (text, key) =>
        signedBytes(crypto.createHmac("sha256", String(key)).update(String(text), "utf8").digest()),
      base64Encode: (input) => {
        if (Array.isArray(input)) {
          return Buffer.from(input.map((b) => b & 0xff)).toString("base64");
        }
        return Buffer.from(String(input), "utf8").toString("base64");
      },
      base64Decode: (text) => signedBytes(Buffer.from(String(text), "base64")),
      newBlob: (bytes) => ({
        getDataAsString: () => Buffer.from(bytes.map((b) => b & 0xff)).toString("utf8")
      }),
      getUuid: () => crypto.randomUUID()
    },
    Logger: { log() {} }
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(readFileSync(join(root, "gas/Seed.gs"), "utf8"), context);
  vm.runInContext(readFileSync(join(root, "gas/Code.gs"), "utf8"), context);
  return context;
}

function post(ctx, body) {
  const res = ctx.doPost({ postData: { contents: JSON.stringify(body) } });
  return JSON.parse(res.getContent());
}
function get(ctx) {
  return JSON.parse(ctx.doGet({}).getContent());
}

// 測試密碼執行時隨機產生，程式包內不留任何密碼字面值。
const TEST_PASSWORD = "t-" + crypto.randomUUID();
const NEW_PASSWORD = "n-" + crypto.randomUUID();

console.log("== setup 與公開 API ==");
const ss = new MockSpreadsheet();
const ctx = makeContext(ss, [TEST_PASSWORD]);
ctx.setup();
check("setup 建立三張表", ss.sheets.has("Items") && ss.sheets.has("Settings") && ss.sheets.has("StockLog"));
const pub1 = get(ctx);
check("公開 API 回傳 ok", pub1.ok === true);
check("公開 API 只回上架物品（7 件）", pub1.data.items.length === 7);
check("公開 API 不含下架物品「神秘小禮物」", !JSON.stringify(pub1).includes("神秘小禮物"));
check("公開 API 含已兌換完物品（庫存 0）",
  pub1.data.items.some((i) => i.name === "優先選座位券" && i.stock === 0));
check("公開 API 含標題/規則/公告", !!pub1.data.settings.title && !!pub1.data.settings.rules && !!pub1.data.settings.announcement);
check("公開 API 不含密碼欄位", !/admin_hash|admin_salt|login_fail/.test(JSON.stringify(pub1)));

console.log("== 尚未設密碼時登入 ==");
const noPw = post(ctx, { action: "login", password: "whatever" });
check("未設密碼登入被擋（NO_PASSWORD_SET）", noPw.ok === false && noPw.error.code === "NO_PASSWORD_SET");

ctx.setAdminPasswordFromMenu(); // 從 promptQueue 取密碼
const settingsText = JSON.stringify(ss.sheets.get("Settings").rows);
check("Settings 只存雜湊、不存明碼密碼", !settingsText.includes(TEST_PASSWORD) && settingsText.includes("admin_hash"));

console.log("== setup 重跑不覆寫 ==");
ctx.setup();
check("重跑 setup 物品不重複匯入", get(ctx).data.items.length === 7);
const login1 = post(ctx, { action: "login", password: TEST_PASSWORD });
check("重跑 setup 後原密碼仍可登入", login1.ok === true && !!login1.data.token);
let token = login1.data.token;

console.log("== 登入與 token 安全 ==");
check("錯密碼被擋", post(ctx, { action: "login", password: "wrong-password" }).ok === false);
check("偽造 token 被擋",
  post(ctx, { action: "admin_list", token: "aaaa.bbbb" }).error?.code === "UNAUTHORIZED");
check("無 token 被擋",
  post(ctx, { action: "admin_list" }).error?.code === "UNAUTHORIZED");
const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
check("token 含到期時間與密碼指紋", payload.exp > Date.now() && !!payload.fp);
// 過期 token：把 exp 改成過去再用正確方式重簽名需要密鑰，改以竄改 payload 驗證簽名失效
const tamperedPayload = Buffer.from(JSON.stringify({ exp: Date.now() - 1000, fp: payload.fp })).toString("base64url");
check("竄改 payload 的 token 被擋",
  post(ctx, { action: "admin_list", token: tamperedPayload + "." + token.split(".")[1] }).error?.code === "UNAUTHORIZED");

console.log("== 管理清單 ==");
const list1 = post(ctx, { action: "admin_list", token });
check("admin_list 回全部 8 件（含下架）", list1.ok && list1.data.items.length === 8);
check("admin_list 不含密碼雜湊", !/admin_hash|admin_salt/.test(JSON.stringify(list1)));

console.log("== 新增/編輯/上下架/封存/還原/複製 ==");
const created = post(ctx, { action: "save_item", token, item: {
  name: "測試貼紙", description: "測試用", image_url: "", category: "文具",
  points: 8, stock: 10, status: "on", sort_order: 15, note: "每人限 1 張"
} });
check("新增物品成功", created.ok && created.data.item.id.startsWith("item-"));
const newId = created.data.item.id;
check("新增後公開 API 看得到", get(ctx).data.items.some((i) => i.id === newId));

const edited = post(ctx, { action: "save_item", token, item: {
  id: newId, name: "測試貼紙（改）", description: "", image_url: "https://example.com/a.jpg",
  category: "文具", points: 12, stock: 10, status: "on", sort_order: 15, note: ""
} });
check("編輯物品成功（點數 12）", edited.ok && edited.data.item.points === 12);

check("下架成功", post(ctx, { action: "set_status", token, id: newId, status: "off" }).ok);
check("下架後公開 API 看不到", !get(ctx).data.items.some((i) => i.id === newId));
check("上架成功", post(ctx, { action: "set_status", token, id: newId, status: "on" }).ok);
check("封存成功", post(ctx, { action: "set_status", token, id: newId, status: "archived" }).ok);
check("封存後公開 API 看不到", !get(ctx).data.items.some((i) => i.id === newId));
const restored = post(ctx, { action: "set_status", token, id: newId, status: "off" });
check("還原為下架成功", restored.ok && restored.data.item.status === "off");

const dup = post(ctx, { action: "duplicate_item", token, id: newId });
check("複製成功：副本下架且數量 0",
  dup.ok && dup.data.item.status === "off" && dup.data.item.stock === 0 && dup.data.item.name.includes("副本"));

console.log("== 驗證擋下非法輸入 ==");
const badCases = [
  ["名稱空白", { name: " ", points: 1, stock: 1, status: "on" }],
  ["點數負數", { name: "x", points: -1, stock: 1, status: "on" }],
  ["點數小數", { name: "x", points: 1.5, stock: 1, status: "on" }],
  ["數量負數", { name: "x", points: 1, stock: -3, status: "on" }],
  ["圖片 http 非 https", { name: "x", points: 1, stock: 1, status: "on", image_url: "http://example.com/a.jpg" }],
  ["圖片 javascript: 協定", { name: "x", points: 1, stock: 1, status: "on", image_url: "javascript:alert(1)" }],
  ["狀態非法", { name: "x", points: 1, stock: 1, status: "visible" }]
];
for (const [name, item] of badCases) {
  const res = post(ctx, { action: "save_item", token, item });
  check("驗證擋下：" + name, res.ok === false && res.error.code === "VALIDATION");
}

console.log("== 庫存異動與 StockLog ==");
post(ctx, { action: "set_status", token, id: newId, status: "on" });
const redeem = post(ctx, { action: "stock_change", token, id: newId, delta: -1, reason: "兌換", note: "座號 5" });
check("兌換 −1 成功（剩 9）", redeem.ok && redeem.data.item.stock === 9);
const restock = post(ctx, { action: "stock_change", token, id: newId, delta: 5, reason: "補貨", note: "" });
check("補貨 +5 成功（剩 14）", restock.ok && restock.data.item.stock === 14);
const overRedeem = post(ctx, { action: "stock_change", token, id: newId, delta: -99, reason: "兌換", note: "" });
check("庫存不可扣成負數", overRedeem.ok === false && overRedeem.error.code === "INSUFFICIENT_STOCK");
check("異動 0 被擋", post(ctx, { action: "stock_change", token, id: newId, delta: 0, reason: "調整" }).ok === false);
check("非法原因被擋", post(ctx, { action: "stock_change", token, id: newId, delta: 1, reason: "亂寫" }).ok === false);
const list2 = post(ctx, { action: "admin_list", token });
check("StockLog 有兌換紀錄（含備註座號）",
  list2.data.stock_log.some((l) => l.item_id === newId && l.delta === -1 && l.reason === "兌換" && l.note === "座號 5"));
check("StockLog 有補貨紀錄", list2.data.stock_log.some((l) => l.item_id === newId && l.delta === 5 && l.stock_after === 14));
check("公開 API 不含 StockLog", !JSON.stringify(get(ctx)).includes("座號 5"));

// 編輯物品改數量也要寫紀錄
post(ctx, { action: "save_item", token, item: {
  id: newId, name: "測試貼紙（改）", description: "", image_url: "", category: "文具",
  points: 12, stock: 20, status: "on", sort_order: 15, note: ""
} });
const list3 = post(ctx, { action: "admin_list", token });
check("編輯改數量寫入調整紀錄", list3.data.stock_log.some((l) => l.item_id === newId && l.delta === 6 && l.reason === "調整"));

console.log("== 網站設定 ==");
const savedSettings = post(ctx, { action: "save_settings", token, settings: {
  title: "三年二班榮譽兌換專區", subtitle: "加油", announcement: "週五午休", rules: "規則一"
} });
check("儲存設定成功", savedSettings.ok);
check("公開 API 反映新標題", get(ctx).data.settings.title === "三年二班榮譽兌換專區");
check("標題空白被擋", post(ctx, { action: "save_settings", token, settings: { title: " " } }).ok === false);

console.log("== 匯出/匯入 ==");
const exported = post(ctx, { action: "export_data", token });
check("匯出成功且含物品", exported.ok && exported.data.items.length >= 9);
check("匯出不含密碼雜湊/鹽", !/admin_hash|admin_salt/.test(JSON.stringify(exported)));
check("匯出不含明碼密碼", !JSON.stringify(exported).includes(TEST_PASSWORD));

// 匯入到全新試算表，驗證還原
const ss2 = new MockSpreadsheet();
const ctx2 = makeContext(ss2, [TEST_PASSWORD]);
ctx2.setup();
ctx2.setAdminPasswordFromMenu();
const token2 = post(ctx2, { action: "login", password: TEST_PASSWORD }).data.token;
const imported = post(ctx2, { action: "import_data", token: token2, data: exported.data });
check("匯入成功", imported.ok && imported.data.imported_items === exported.data.items.length);
check("匯入後標題還原", get(ctx2).data.settings.title === "三年二班榮譽兌換專區");
check("匯入後物品還原", get(ctx2).data.items.some((i) => i.name === "測試貼紙（改）"));
check("匯入格式錯誤被擋", post(ctx2, { action: "import_data", token: token2, data: { foo: 1 } }).ok === false);
check("匯入含非法物品被擋且不寫入",
  post(ctx2, { action: "import_data", token: token2, data: { items: [{ name: "x", points: -1, stock: 1, status: "on" }] } }).ok === false &&
  get(ctx2).data.items.some((i) => i.name === "測試貼紙（改）"));

console.log("== 改密碼後舊 token/舊密碼失效 ==");
const changed = post(ctx, { action: "change_password", token, current_password: TEST_PASSWORD, new_password: NEW_PASSWORD });
check("改密碼成功", changed.ok === true);
check("舊 token 立即失效（同秒）",
  post(ctx, { action: "admin_list", token }).error?.code === "UNAUTHORIZED");
check("舊密碼無法登入", post(ctx, { action: "login", password: TEST_PASSWORD }).ok === false);
const relogin = post(ctx, { action: "login", password: NEW_PASSWORD });
check("新密碼可登入", relogin.ok === true);
token = relogin.data.token;
check("目前密碼錯誤時改密碼被擋",
  post(ctx, { action: "change_password", token, current_password: "nope-nope", new_password: "another-pass" }).ok === false);

console.log("== 登入鎖定（連錯 5 次鎖 10 分鐘） ==");
for (let i = 0; i < 4; i++) post(ctx, { action: "login", password: "wrong-" + i });
const fifth = post(ctx, { action: "login", password: "wrong-5" });
check("第 5 次錯誤觸發鎖定", fifth.ok === false && fifth.error.code === "LOCKED");
const duringLock = post(ctx, { action: "login", password: NEW_PASSWORD });
check("鎖定期間正確密碼也被擋", duringLock.ok === false && duringLock.error.code === "LOCKED");

console.log("");
console.log(`GAS 邏輯測試：${passed} 通過，${failed} 失敗`);
process.exit(failed > 0 ? 1 : 0);
