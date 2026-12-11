// GAS の要約処理が Anthropic API に渡すモデル ID の回帰試験。
//
// 2つの GAS プロジェクト (リポジトリ直下と ai-knowledge-pipeline/gas) は、
// 2026-06-15 に提供が終わった Sonnet 4 の日付付き ID を送っていた。
// GAS には試験の枠組みがないので、Node の vm で 01_config.gs と
// 06_summarizer.gs を読み込み、UrlFetchApp などの GAS の部品を差し替えて動かす。
// 本物の API は呼ばない。
//
// 実行: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// 提供中で、この GAS が使ってよい ID。
const KNOWN_MODEL_IDS = ["claude-sonnet-4-6"];

const PROJECTS = [
  { name: "リポジトリ直下", dir: "." },
  { name: "ai-knowledge-pipeline/gas", dir: "ai-knowledge-pipeline/gas" },
];

function loadProject(dir) {
  const fetches = [];
  const context = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => "sk-ant-test-mock" }),
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        fetches.push({ url, payload: JSON.parse(options.payload) });
        return {
          getResponseCode: () => 200,
          getContentText: () =>
            JSON.stringify({ content: [{ type: "text", text: "要約の本文" }] }),
        };
      },
    },
    Logger: { log: () => {} },
    Utilities: { sleep: () => {} },
  });
  for (const file of ["01_config.gs", "06_summarizer.gs"]) {
    vm.runInContext(readFileSync(join(ROOT, dir, file), "utf8"), context, {
      filename: join(dir, file),
    });
  }
  return { context, fetches };
}

// 要約の関数は名前が "summarizeWith" で始まる 1 つだけ。
function summarizer(context) {
  const name = vm
    .runInContext("Object.getOwnPropertyNames(globalThis)", context)
    .find((key) => key.startsWith("summarizeWith"));
  assert.ok(name, "要約の関数が見つからない");
  return context[name];
}

for (const { name, dir } of PROJECTS) {
  test(`${name}: 要約の処理は設定のモデル ID を API に送る`, () => {
    const { context, fetches } = loadProject(dir);
    const configured = vm.runInContext("CONFIG.CLAUDE_MODEL", context);

    const text = summarizer(context)({
      title: "題",
      content: "本文",
      url: "https://example.com/a",
      source: "RSS",
      date: "2026-12-11",
      genre: "tools",
    });

    assert.equal(text, "要約の本文");
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].url, "https://api.anthropic.com/v1/messages");
    assert.equal(fetches[0].payload.model, configured);
    assert.ok(
      KNOWN_MODEL_IDS.includes(configured),
      `${configured} は提供中の ID の一覧にない`,
    );
  });
}

// "claude-" に続くモデル名。"claude-api" のような無関係の語は拾わない。
const MODEL_ID_PATTERN = /claude-(?:opus|sonnet|haiku|fable|mythos|instant|\d)[a-z0-9.-]*/g;

function listGsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listGsFiles(full));
    else if (entry.endsWith(".gs")) out.push(full);
  }
  return out;
}

test("モデル ID を書いてよい .gs は各プロジェクトの 01_config.gs だけ", () => {
  const allowed = new Set(PROJECTS.map(({ dir }) => join(dir, "01_config.gs")));
  const found = [];
  for (const file of listGsFiles(ROOT)) {
    const rel = relative(ROOT, file);
    for (const m of readFileSync(file, "utf8").matchAll(MODEL_ID_PATTERN)) {
      if (allowed.has(rel)) {
        if (!KNOWN_MODEL_IDS.includes(m[0])) found.push(`${rel}: 一覧にない ${m[0]}`);
      } else {
        found.push(`${rel}: 直書き ${m[0]}`);
      }
    }
  }
  assert.deepEqual(found, []);
});
