// 前端 smoke 測試：共用邏輯、種子同步、HTML 結構與檔案引用檢查。
// 執行：node tests/frontend-smoke.mjs
// 註：本機無 headless 瀏覽器，這裡驗證純邏輯與渲染字串；真瀏覽器/手機實機需部署後驗收。
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
let failed = 0;
function check(name, condition) {
  if (condition) { passed++; console.log("  ✓ " + name); }
  else { failed++; console.log("  ✗ FAIL: " + name); }
}

/* 載入 logic.js（Node 環境走 module.exports） */
const logicSandbox = { module: { exports: {} }, console };
logicSandbox.globalThis = logicSandbox;
vm.createContext(logicSandbox);
vm.runInContext(readFileSync(join(root, "js/logic.js"), "utf8"), logicSandbox);
const L = logicSandbox.module.exports;

/* 載入 seed.js */
const seedSandbox = { window: {}, console };
vm.createContext(seedSandbox);
vm.runInContext(readFileSync(join(root, "js/seed.js"), "utf8"), seedSandbox);
const seed = seedSandbox.window.HONOR_SEED;
const seedJson = JSON.parse(readFileSync(join(root, "seed/seed.json"), "utf8"));

console.log("== 種子資料同步 ==");
check("js/seed.js 與 seed/seed.json 一致", JSON.stringify(seed) === JSON.stringify(seedJson));
const gasSeedText = readFileSync(join(root, "gas/Seed.gs"), "utf8");
const gasSeedJson = gasSeedText.replace(/^[\s\S]*?var SEED_DATA = /, "").replace(/;\s*$/, "");
check("gas/Seed.gs 與 seed/seed.json 一致", JSON.stringify(JSON.parse(gasSeedJson)) === JSON.stringify(seedJson));
check("範例含上架/下架/已兌換完各至少一",
  seed.items.some((i) => i.status === "on" && i.stock > 0) &&
  seed.items.some((i) => i.status === "off") &&
  seed.items.some((i) => i.status === "on" && i.stock === 0));
check("範例圖片網址皆留空（用預設圖示）", seed.items.every((i) => i.image_url === ""));

console.log("== 展示邏輯 ==");
const onItems = seed.items.filter((i) => i.status === "on");
check("剩餘徽章：剩 N 個", L.stockBadge(5).text === "剩 5 個");
check("剩餘徽章：最後 1 個", L.stockBadge(1).text === "最後 1 個" && L.stockBadge(1).className === "badge-last");
check("剩餘徽章：已兌換完", L.stockBadge(0).text === "已兌換完" && L.stockBadge(0).soldOut === true);
check("分類自動產生（文具/零食/玩具/特權）",
  JSON.stringify(L.categoriesOf(onItems).slice().sort()) ===
  JSON.stringify(["文具", "零食", "玩具", "特權"].sort()));
check("搜尋物品名稱", L.filterItems(onItems, { query: "鉛筆" }).length === 1);
check("分類篩選", L.filterItems(onItems, { category: "文具" }).length === 3);
check("我有 15 點只看兌換得起（含庫存 > 0）",
  L.filterItems(onItems, { myPoints: 15, onlyAffordable: true })
    .every((i) => i.points <= 15 && i.stock > 0) &&
  L.filterItems(onItems, { myPoints: 15, onlyAffordable: true }).length === 3);
check("點數排序低→高", L.sortItems(onItems, "points-asc")[0].points === 5);
check("點數排序高→低", L.sortItems(onItems, "points-desc")[0].points === 50);
check("預設排序依 sort_order", L.sortItems(onItems, "default")[0].name.includes("鉛筆"));
check("還差點數計算", L.pointsGap({ points: 50 }, 30) === 20 && L.pointsGap({ points: 10 }, 30) === 0);

console.log("== 渲染與 XSS 跳脫 ==");
const soldOutCard = L.cardHtml(onItems.find((i) => i.stock === 0), "");
check("已兌換完卡片有灰階 class 與徽章",
  soldOutCard.includes("card-soldout") && soldOutCard.includes("已兌換完"));
const evil = {
  id: 'x"><script>alert(1)</script>', name: "<img src=x onerror=alert(1)>",
  description: "<b>hi</b>", category: "文具", points: 10, stock: 3,
  image_url: "", note: "<script>bad</script>", sort_order: 1
};
const evilCard = L.cardHtml(evil, "");
check("卡片跳脫 HTML（無原始 script/img 標籤注入）",
  !evilCard.includes("<script>") && !evilCard.includes("onerror=alert(1)>") && evilCard.includes("&lt;img"));
const evilDetail = L.detailHtml(evil, 5);
check("詳情跳脫 HTML 且顯示還差點數",
  !evilDetail.includes("<script>") && evilDetail.includes("還差 5 點"));
check("無圖片時顯示分類預設圖示", L.imageHtml({ category: "文具", image_url: "", name: "鉛筆" }, "card-img").includes("✏️"));
check("未知分類顯示禮物圖示", L.imageHtml({ category: "其他", image_url: "", name: "x" }, "card-img").includes("🎁"));
const imgHtml = L.imageHtml({ category: "文具", image_url: "https://example.com/a.jpg", name: "鉛筆" }, "card-img");
check("https 圖片渲染 img 且帶 fallback emoji", imgHtml.includes("<img") && imgHtml.includes("data-emoji"));
check("非 https 圖片不渲染 img（改圖示）",
  !L.imageHtml({ category: "文具", image_url: "http://example.com/a.jpg", name: "x" }, "card-img").includes("<img"));
check("config placeholder 判定", L.isConfiguredUrl("PASTE_GAS_WEB_APP_URL_HERE") === false &&
  L.isConfiguredUrl("https://script.google.com/macros/s/abc/exec") === true);

console.log("== HTML 結構與引用 ==");
const indexHtml = readFileSync(join(root, "index.html"), "utf8");
const adminHtml = readFileSync(join(root, "admin.html"), "utf8");
check("index.html 有 noindex", indexHtml.includes('name="robots" content="noindex'));
check("admin.html 有 noindex", adminHtml.includes('name="robots" content="noindex'));
check("index.html 載入 config/seed/logic/app",
  ["js/config.js", "js/seed.js", "js/logic.js", "js/app.js"].every((f) => indexHtml.includes(f)));
check("admin.html 載入 config/seed/logic/admin",
  ["js/config.js", "js/seed.js", "js/logic.js", "js/admin.js"].every((f) => adminHtml.includes(f)));
check("展示頁有搜尋/分類/我有點數/詳情 modal",
  ["search-input", "category-chips", "my-points-input", "affordable-toggle", "detail-modal"]
    .every((id) => indexHtml.includes('id="' + id + '"')));
check("管理頁有登入/物品/設定/紀錄/備份區塊",
  ["login-form", "admin-item-list", "settings-form", "stock-log-list", "export-button", "import-file", "password-form"]
    .every((id) => adminHtml.includes('id="' + id + '"')));

const referenced = ["css/styles.css", "css/admin.css", "js/config.js", "js/seed.js",
  "js/logic.js", "js/app.js", "js/admin.js", "gas/Code.gs", "gas/Seed.gs",
  "gas/appsscript.json", "seed/seed.json", "tools/sync-seed.mjs"];
check("引用的檔案都存在", referenced.every((f) => existsSync(join(root, f))));

console.log("");
console.log(`前端 smoke 測試：${passed} 通過，${failed} 失敗`);
process.exit(failed > 0 ? 1 : 0);
