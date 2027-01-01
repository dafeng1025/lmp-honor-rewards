// 把 seed/seed.json（單一來源）同步產生 js/seed.js（前端範例）與 gas/Seed.gs（後端範例）。
// 改範例內容時：先改 seed/seed.json，再執行 node tools/sync-seed.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const seed = JSON.parse(readFileSync(join(root, "seed/seed.json"), "utf8"));
const body = JSON.stringify(seed, null, 2);

writeFileSync(
  join(root, "js/seed.js"),
  "/* 由 tools/sync-seed.mjs 從 seed/seed.json 產生，請勿直接改這個檔案。 */\n" +
    "window.HONOR_SEED = " + body + ";\n"
);
writeFileSync(
  join(root, "gas/Seed.gs"),
  "/* 由 tools/sync-seed.mjs 從 seed/seed.json 產生，請勿直接改這個檔案。 */\n" +
    "var SEED_DATA = " + body + ";\n"
);
console.log("seed synced:", seed.items.length, "items");
