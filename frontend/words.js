// "單字" (list / filter / edit / delete) and "新增" (add) views.
import { api } from "./api.js";
import {
  $, el, changed, errorText, fetchAllWords, byDayThenWord, STATUS_LABELS, EXAM_LABELS,
} from "./ui.js";

const MAX_ROWS = 1000; // rendering all 5,000+ rows at once makes the page sluggish
const parseTags = (s) => s.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
const numberOrNull = (s) => (s === "" ? null : Number(s));

// ---------- Words list ----------

let allWords = [];
let editing = null;

export async function loadWords() {
  try {
    allWords = (await fetchAllWords()).sort(byDayThenWord);
    renderWords();
  } catch (err) {
    $("word-rows").replaceChildren();
    $("word-empty").hidden = false;
    $("word-empty").textContent = errorText(err);
  }
}

function currentFilters() {
  return {
    q: $("word-search").value.trim().toLowerCase(),
    status: $("word-status").value,
    exam: $("word-exam").value,
    dayFrom: $("word-day-from").value === "" ? -Infinity : Number($("word-day-from").value),
    dayTo: $("word-day-to").value === "" ? Infinity : Number($("word-day-to").value),
  };
}

function renderWords() {
  const f = currentFilters();
  const dayFiltered = f.dayFrom !== -Infinity || f.dayTo !== Infinity;
  const shown = allWords.filter(
    (w) =>
      (!f.status || w.status === f.status) &&
      (!f.exam || w.exam === f.exam) &&
      (!dayFiltered || (w.day !== undefined && w.day >= f.dayFrom && w.day <= f.dayTo)) &&
      (!f.q ||
        w.word.toLowerCase().includes(f.q) ||
        w.meaning.toLowerCase().includes(f.q) ||
        (w.tags ?? []).some((t) => t.toLowerCase().includes(f.q)))
  );

  $("word-count").textContent =
    shown.length === allWords.length ? `（${allWords.length}）` : `（${shown.length} / ${allWords.length}）`;

  $("word-rows").replaceChildren(
    ...shown.slice(0, MAX_ROWS).map((w) =>
      el("tr", {},
        el("td", { className: "muted num" }, w.day ?? "–"),
        el("td", { className: "word" },
          w.word,
          w.pos ? el("span", { className: "pos" }, ` ${w.pos}`) : null,
          w.example ? el("div", { className: "example" }, w.example) : null,
          w.tags?.length ? el("div", {}, ...w.tags.map((t) => el("span", { className: "tag" }, t))) : null),
        el("td", {}, w.meaning),
        el("td", {}, w.exam ? el("span", { className: `badge ${w.exam}` }, EXAM_LABELS[w.exam]) : ""),
        el("td", {}, el("span", { className: `badge ${w.status}` }, STATUS_LABELS[w.status] ?? w.status)),
        el("td", { className: "row-actions" },
          el("button", { className: "link", textContent: "編輯", onclick: () => openEdit(w) }),
          el("button", { className: "link danger", textContent: "刪除", onclick: () => removeWord(w) }))
      )
    )
  );

  const empty = $("word-empty");
  if (!allWords.length) {
    empty.hidden = false;
    empty.textContent = "還沒有單字。到「新增」加入，或在終端機執行 npm run seed 匯入學測／指考單字表。";
  } else if (!shown.length) {
    empty.hidden = false;
    empty.textContent = "沒有符合條件的單字。";
  } else if (shown.length > MAX_ROWS) {
    empty.hidden = false;
    empty.textContent = `只顯示前 ${MAX_ROWS} 筆，請用 Day 範圍或搜尋縮小範圍。`;
  } else {
    empty.hidden = true;
  }
}

function openEdit(w) {
  editing = w;
  const f = $("edit-form");
  $("edit-word").textContent = w.word;
  f.meaning.value = w.meaning;
  f.pos.value = w.pos ?? "";
  f.day.value = w.day ?? "";
  f.exam.value = w.exam ?? "";
  f.example.value = w.example ?? "";
  f.tags.value = (w.tags ?? []).join(", ");
  $("edit-msg").textContent = "";
  $("edit-dialog").showModal();
  f.meaning.focus();
}

async function saveEdit(e) {
  e.preventDefault();
  const f = e.target;
  try {
    const updated = await api(`/words/${encodeURIComponent(editing.word)}`, {
      method: "PUT",
      body: {
        meaning: f.meaning.value,
        pos: f.pos.value,
        day: numberOrNull(f.day.value),
        exam: f.exam.value,
        example: f.example.value,
        tags: parseTags(f.tags.value),
      },
    });
    // Update in place instead of reloading 5,000 words.
    allWords[allWords.indexOf(editing)] = updated;
    allWords.sort(byDayThenWord);
    $("edit-dialog").close();
    renderWords();
  } catch (err) {
    $("edit-msg").textContent = errorText(err);
  }
}

async function removeWord(w) {
  if (!confirm(`確定要刪除「${w.word}」嗎？`)) return;
  try {
    await api(`/words/${encodeURIComponent(w.word)}`, { method: "DELETE" });
  } catch (err) {
    if (err.code !== "NOT_FOUND") {
      alert(errorText(err));
      return;
    }
  }
  allWords = allWords.filter((x) => x !== w);
  renderWords();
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
        pos: f.pos.value || undefined,
        day: f.day.value === "" ? undefined : Number(f.day.value),
        exam: f.exam.value || undefined,
        example: f.example.value || undefined,
        tags: parseTags(f.tags.value),
      },
    });
    msg.className = "msg ok";
    msg.textContent = `已新增「${w.word}」`;
    $("recent-added").prepend(
      el("li", {}, el("strong", {}, w.word), ` — ${w.meaning}`, w.day ? `（Day ${w.day}）` : "")
    );
    // Keep day / exam / tags: they are usually the same for a batch of words.
    for (const name of ["word", "meaning", "pos", "example"]) f[name].value = "";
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
  for (const id of ["word-search", "word-day-from", "word-day-to"]) $(id).addEventListener("input", renderWords);
  for (const id of ["word-status", "word-exam"]) $(id).addEventListener("change", renderWords);
  $("word-clear").addEventListener("click", () => {
    for (const id of ["word-search", "word-day-from", "word-day-to", "word-status", "word-exam"]) $(id).value = "";
    renderWords();
  });
  $("edit-form").addEventListener("submit", saveEdit);
  $("edit-cancel").addEventListener("click", () => $("edit-dialog").close());
  $("add-form").addEventListener("submit", addWord);
}
