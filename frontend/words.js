// "單字" (list / edit / delete) and "新增" (add) views.
import { api } from "./api.js";

export const STATUS_LABELS = { new: "新的", learning: "學習中", mastered: "已精熟" };

const ERROR_TEXT = {
  WORD_EXISTS: "這個單字已經在單字本裡了",
  NOT_FOUND: "找不到這個單字，可能已被刪除",
  VALIDATION: "輸入的內容有問題",
};
export const errorText = (err) =>
  ERROR_TEXT[err.code] ? `${ERROR_TEXT[err.code]}（${err.message}）` : `發生錯誤：${err.message}`;

const $ = (id) => document.getElementById(id);
const parseTags = (s) => s.split(/[,，]/).map((t) => t.trim()).filter(Boolean);

// Small DOM helper: el("td", { className: "x" }, "text", childNode)
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const changed = () => window.dispatchEvent(new Event("data-changed"));

// ---------- Words list ----------

let allWords = [];
let editing = null;

async function fetchAllWords() {
  const words = [];
  let cursor;
  do {
    const page = await api(`/words${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    words.push(...page.words);
    cursor = page.nextCursor;
  } while (cursor);
  return words.sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
}

export async function loadWords() {
  try {
    allWords = await fetchAllWords();
    renderWords();
  } catch (err) {
    $("word-rows").replaceChildren();
    $("word-empty").hidden = false;
    $("word-empty").textContent = errorText(err);
  }
}

function renderWords() {
  const q = $("word-search").value.trim().toLowerCase();
  const status = $("word-status").value;
  const shown = allWords.filter(
    (w) =>
      (!status || w.status === status) &&
      (!q ||
        w.word.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        w.tags.some((t) => t.toLowerCase().includes(q)))
  );

  $("word-count").textContent = shown.length === allWords.length
    ? `（${allWords.length}）`
    : `（${shown.length} / ${allWords.length}）`;

  $("word-rows").replaceChildren(
    ...shown.map((w) =>
      el("tr", {},
        el("td", { className: "word" }, w.word,
          w.example ? el("div", { className: "example" }, w.example) : null),
        el("td", {}, w.meaning),
        el("td", {}, ...w.tags.map((t) => el("span", { className: "tag" }, t))),
        el("td", {}, el("span", { className: `badge ${w.status}` }, STATUS_LABELS[w.status] ?? w.status)),
        el("td", { className: "muted" }, new Date(w.createdAt).toLocaleDateString("zh-TW")),
        el("td", { className: "row-actions" },
          el("button", { className: "link", textContent: "編輯", onclick: () => openEdit(w) }),
          el("button", { className: "link danger", textContent: "刪除", onclick: () => removeWord(w) }))
      )
    )
  );

  const empty = $("word-empty");
  empty.hidden = shown.length > 0;
  empty.textContent = allWords.length ? "沒有符合條件的單字。" : "還沒有單字，到「新增」加入第一個吧。";
}

function openEdit(w) {
  editing = w;
  const f = $("edit-form");
  $("edit-word").textContent = w.word;
  f.meaning.value = w.meaning;
  f.example.value = w.example ?? "";
  f.tags.value = w.tags.join(", ");
  $("edit-msg").textContent = "";
  $("edit-dialog").showModal();
  f.meaning.focus();
}

async function saveEdit(e) {
  e.preventDefault();
  const f = e.target;
  try {
    await api(`/words/${encodeURIComponent(editing.word)}`, {
      method: "PUT",
      body: { meaning: f.meaning.value, example: f.example.value, tags: parseTags(f.tags.value) },
    });
    $("edit-dialog").close();
    await loadWords();
  } catch (err) {
    $("edit-msg").textContent = errorText(err);
  }
}

async function removeWord(w) {
  if (!confirm(`確定要刪除「${w.word}」嗎？`)) return;
  try {
    await api(`/words/${encodeURIComponent(w.word)}`, { method: "DELETE" });
  } catch (err) {
    if (err.code !== "NOT_FOUND") alert(errorText(err));
  }
  await loadWords();
  changed();
}

// ---------- Add ----------

async function addWord(e) {
  e.preventDefault();
  const f = e.target;
  const msg = $("add-msg");
  const button = f.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const w = await api("/words", {
      method: "POST",
      body: {
        word: f.word.value,
        meaning: f.meaning.value,
        example: f.example.value || undefined,
        tags: parseTags(f.tags.value),
      },
    });
    msg.className = "msg ok";
    msg.textContent = `已新增「${w.word}」`;
    $("recent-added").prepend(el("li", {}, el("strong", {}, w.word), ` — ${w.meaning}`));
    // Keep tags: they are often the same for a batch of words.
    f.word.value = "";
    f.meaning.value = "";
    f.example.value = "";
    f.word.focus();
    changed();
  } catch (err) {
    msg.className = "msg bad";
    msg.textContent = errorText(err);
  } finally {
    button.disabled = false;
  }
}

export function initWords() {
  $("word-search").addEventListener("input", renderWords);
  $("word-status").addEventListener("change", renderWords);
  $("edit-form").addEventListener("submit", saveEdit);
  $("edit-cancel").addEventListener("click", () => $("edit-dialog").close());
  $("add-form").addEventListener("submit", addWord);
}
