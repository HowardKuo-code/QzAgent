// Shared UI helpers.
import { api } from "./api.js";

export const STATUS_LABELS = { new: "新的", learning: "學習中", mastered: "已精熟" };
export const EXAM_LABELS = { gsat: "學測", ast: "指考" };
export const MODE_LABELS = { "en-zh": "英→中", "zh-en": "中→英", choice: "英→中", spell: "拼字", self: "字卡" };

const ERROR_TEXT = {
  WORD_EXISTS: "這個單字已經在單字本裡了",
  NOT_FOUND: "找不到這個單字，可能已被刪除",
  VALIDATION: "輸入的內容有問題",
};
export const errorText = (err) =>
  ERROR_TEXT[err.code] ? `${ERROR_TEXT[err.code]}（${err.message}）` : `發生錯誤：${err.message}`;

export const $ = (id) => document.getElementById(id);

// el("td", { className: "x" }, "text", childNode)
export function el(tag, props = {}, ...children) {
  // dataset is read-only on elements: copy its entries instead of assigning it.
  const { dataset, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export const changed = () => window.dispatchEvent(new Event("data-changed"));

// Fetches every page of /words for the given filters.
export async function fetchAllWords(filters = {}) {
  const words = [];
  let cursor;
  do {
    const params = new URLSearchParams({ limit: "500" });
    for (const [k, v] of Object.entries(filters)) if (v !== undefined && v !== "") params.set(k, v);
    if (cursor) params.set("cursor", cursor);
    const page = await api(`/words?${params}`);
    words.push(...page.words);
    cursor = page.nextCursor;
  } while (cursor);
  return words;
}

// Words in study order: by day, then the list's own order (alphabetical).
export const byDayThenWord = (a, b) =>
  (a.day ?? Infinity) - (b.day ?? Infinity) || a.word.localeCompare(b.word, "en", { sensitivity: "base" });
