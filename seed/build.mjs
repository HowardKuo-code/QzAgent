// Builds seed/tw-hs-7000.json from the GBK text copy of the Taiwan
// high-school English reference list (大學學測4000字及指考7000字).
//
// usage: node seed/build.mjs <path-to-raw-gbk.txt>
// Source: see seed/README.md. The raw file is not committed.
//
// Lines look like "abandon v. 遺棄；中止"; a leading "*" marks an 指考-only
// word (exam "ast"), no star means 學測 (exam "gsat"). The copy is an OCR'd
// scan, so some lines need the manual fixes below.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GSAT_DAYS = 100; // 學測 words are spread evenly over days 1..100
const AST_PER_DAY = 40; // 指考 words: 40 per day from day 101

// Whole-line fixes (line without the leading "*"): [word, pos, meaning] or null to drop.
const LINE_FIXES = {
  "analyze、分析": ["analyze", "v.", "分析"],
  "collect、收集；收藏": ["collect", "v.", "收集；收藏"],
  "counteract、抵消": ["counteract", "v.", "抵消"],
  "detect、偵測到": ["detect", "v.", "偵測到"],
  "dislike、不喜歡": ["dislike", "v./n.", "不喜歡"],
  "dwell、居住": ["dwell", "v.", "居住"],
  "entrance入口；進入": ["entrance", "n.", "入口；進入"],
  "figuron/v.外貌；計算；描述": ["figure", "n./v.", "外貌；計算；描述"],
  "fil。n./v.檔案；把…歸檔": ["file", "n./v.", "檔案；把…歸檔"],
  "fill二/n.裝滿": ["fill", "v./n.", "裝滿"],
  "horri行v.使恐懼": ["horrify", "v.", "使恐懼"],
  "prosecute、對…起訴": ["prosecute", "v.", "對…起訴"],
  "push、推動": ["push", "v.", "推動"],
  "reorganization 改組": ["reorganization", "n.", "改組"],
  "rotate〝使旋轉": ["rotate", "v.", "使旋轉"],
  "satisfactorily ad二令人滿意地": ["satisfactorily", "adv.", "令人滿意地"],
  "sexual 5adj.男女之問的": ["sexual", "adj.", "男女之間的；性的"],
  "society 社會": ["society", "n.", "社會"],
  "tear (2)、撕破": ["tear", "v.", "撕破"],
  "tease、戲弄；取笑": ["tease", "v.", "戲弄；取笑"],
  "underline、在…之下劃線": ["underline", "v.", "在…之下劃線"],
  "browse v噹食；瀏覽": ["browse", "v.", "嚐食；瀏覽"],
  "stu勿 v.學習": ["study", "v.", "學習"],
  "sweet(s)n.糖果；甜點": ["sweet(s)", "n.", "糖果；甜點"],
  // Garbled entry in the "l" section (not "flatter"); meaning unclear, drop it.
  "flatter adj.近來的": null,
};

// Headword fixes after parsing.
const WORD_FIXES = {
  "engagement)": "engage(ment)",
  "replacement)": "replace(ment)",
  "retirement)": "retire(ment)",
  "spot.": "spot",
  "'toothpaste": "toothpaste",
};

// Entries whose meaning is missing in the source.
const MEANING_FIXES = { door: "門", ginger: "薑", side: "邊；側面", anchor: "錨", metaphor: "隱喻" };

// Final overrides for merged entries with OCR noise in the meaning.
const ENTRY_FIXES = {
  surface: { pos: "n./adj./v.", meaning: "表面；表面的；顯露" },
};

const POS_TOKEN = "interj|num|adj|adv|prep|conj|pron|prop|art|aux|int|det|n|v";
const LINE_RE = new RegExp(
  String.raw`^(?<word>[A-Za-z'][A-Za-z'.\-/() ]*?)(?:\s*\((?<sense>\d)\)\s*|\s+)` +
    String.raw`(?<pos>(?:(?:${POS_TOKEN})\s*[.．:、J]?\s*[/,J]?\s*)+)(?<meaning>.*)$`
);

function normalizePos(raw) {
  const tokens = raw.toLowerCase().match(new RegExp(`(${POS_TOKEN})`, "g")) ?? [];
  return [...new Set(tokens)].map((t) => `${t}.`).join("/");
}

function parseLine(line) {
  if (line in LINE_FIXES) {
    const fix = LINE_FIXES[line];
    return fix && { word: fix[0], pos: fix[1], meaning: fix[2] };
  }
  const m = line.match(LINE_RE);
  if (!m) return undefined;
  let word = m.groups.word.trim();
  word = WORD_FIXES[word] ?? word;
  const meaning = m.groups.meaning.replace(/^[\s、:：.．。]+/, "").trim();
  return { word, pos: normalizePos(m.groups.pos), meaning };
}

const input = process.argv[2];
if (!input) {
  console.error("usage: node seed/build.mjs <raw-gbk.txt>");
  process.exit(1);
}
const lines = new TextDecoder("gbk").decode(fs.readFileSync(input)).split(/\r?\n/);

const unparsed = [];
const byKey = new Map(); // merged entries, in first-seen order
for (const rawLine of lines.slice(1)) {
  let line = rawLine.trim();
  if (!line || /^[A-Z]$/.test(line) || /^-+$/.test(line)) continue;
  const ast = line.startsWith("*");
  if (ast) line = line.slice(1).trim();
  const e = parseLine(line);
  if (e === null) continue; // dropped on purpose
  if (!e) {
    unparsed.push(rawLine);
    continue;
  }
  if (!e.meaning) e.meaning = MEANING_FIXES[e.word] ?? "";
  if (!e.meaning) {
    unparsed.push(rawLine);
    continue;
  }
  if (/[^\x20-\x7e]/.test(e.word)) {
    unparsed.push(rawLine);
    continue;
  }
  // Same spelling (homographs like bank (1)/(2), or a word listed once per
  // part of speech) becomes one entry: decision D4 in Arch.html.
  const key = e.word.toLowerCase();
  const prev = byKey.get(key);
  if (!prev) {
    byKey.set(key, { word: e.word, pos: [e.pos], meaning: [e.meaning], exam: ast ? "ast" : "gsat" });
  } else {
    if (!prev.pos.includes(e.pos)) prev.pos.push(e.pos);
    if (!prev.meaning.includes(e.meaning)) prev.meaning.push(e.meaning);
    if (!ast) prev.exam = "gsat"; // listed as a 學測 word at least once
  }
}

const all = [...byKey.values()].map((e) => ({
  word: e.word,
  pos: e.pos.join(" "),
  meaning: e.meaning.join(" / "),
  exam: e.exam,
  ...ENTRY_FIXES[e.word],
}));
const gsat = all.filter((e) => e.exam === "gsat");
const ast = all.filter((e) => e.exam === "ast");

// 學測: spread evenly over days 1..GSAT_DAYS (first days get one extra word if uneven).
gsat.forEach((e, i) => {
  e.day = Math.floor((i * GSAT_DAYS) / gsat.length) + 1;
});
// 指考: AST_PER_DAY per day starting at GSAT_DAYS + 1.
ast.forEach((e, i) => {
  e.day = GSAT_DAYS + 1 + Math.floor(i / AST_PER_DAY);
});

const out = [...gsat, ...ast];
const here = path.dirname(fileURLToPath(import.meta.url));
fs.writeFileSync(
  path.join(here, "tw-hs-7000.json"),
  JSON.stringify(out, null, 0).replace(/},{/g, "},\n{") + "\n"
);

const perDay = new Map();
for (const e of out) perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1);
const counts = [...perDay.values()];
console.log(`entries: ${out.length} (學測 ${gsat.length}, 指考 ${ast.length})`);
console.log(`days: 1..${Math.max(...perDay.keys())}, words per day ${Math.min(...counts)}..${Math.max(...counts)}`);
console.log(`unparsed (${unparsed.length}):`, unparsed);
