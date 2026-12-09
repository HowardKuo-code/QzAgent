// "小考" view: multiple-choice quiz on one day's words, record every answer,
// show answer history.
//   en-zh: shown the English word, pick the Chinese meaning out of 4
//   zh-en: shown the Chinese meaning, pick the English word out of 4
// Every answer is recorded for the QUESTION word only; the options that were
// picked are never updated.
import { api } from "./api.js";
import { $, el, changed, errorText, fetchAllWords, EXAM_LABELS, MODE_LABELS } from "./ui.js";
import * as speech from "./speech.js";

let session = null;
// session = { mode, items, pool, i, right, wrong: [], shownAt, answered, options }
// Sound plays only when a 🔊 button (or R) is pressed, never by itself.

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function show(part) {
  $("quiz-setup").hidden = part !== "setup";
  $("quiz-card").hidden = part !== "card";
  $("quiz-result").hidden = part !== "result";
}

// ---------- Setup: pick one day (Day 1 by default) ----------

// Fills the day picker with every day that has words, e.g.
// "Day 3・學測・38 字・精熟 5". Keeps the current choice when refreshed.
export async function loadDays() {
  const select = $("q-day");
  const chosen = select.value;
  try {
    const words = await fetchAllWords();
    const days = new Map();
    for (const w of words) {
      if (w.day === undefined) continue;
      const d = days.get(w.day) ?? { total: 0, mastered: 0, exams: new Set() };
      d.total++;
      if (w.status === "mastered") d.mastered++;
      if (w.exam) d.exams.add(w.exam);
      days.set(w.day, d);
    }
    if (!days.size) {
      select.replaceChildren(el("option", { value: "" }, "還沒有分天的單字"));
      return;
    }
    select.replaceChildren(
      ...[...days.keys()].sort((a, b) => a - b).map((day) => {
        const d = days.get(day);
        const exams = [...d.exams].map((e) => EXAM_LABELS[e]).join("＋");
        const parts = [`Day ${day}`, exams, `${d.total} 字`, d.mastered ? `精熟 ${d.mastered}` : null];
        return el("option", { value: String(day) }, parts.filter(Boolean).join("・"));
      })
    );
    // First load: the first day (Day 1). Later refreshes keep what was chosen.
    select.value = chosen && days.has(Number(chosen)) ? chosen : select.options[0].value;
  } catch (err) {
    select.replaceChildren(el("option", { value: "" }, "載入失敗"));
    $("q-msg").textContent = errorText(err);
  }
}

function stepDay(delta) {
  const select = $("q-day");
  const i = select.selectedIndex + delta;
  if (i >= 0 && i < select.options.length) select.selectedIndex = i;
}

async function start() {
  const msg = $("q-msg");
  msg.textContent = "";
  const day = Number($("q-day").value);
  if (!day) {
    msg.textContent = "請先選一天";
    return;
  }
  $("q-start").disabled = true;
  try {
    const pool = await fetchAllWords({ dayFrom: day, dayTo: day });
    if (pool.length < 2) {
      msg.textContent = `Day ${day} 的單字太少，沒辦法出選擇題。`;
      return;
    }
    let items = $("q-unmastered").checked ? pool.filter((w) => w.status !== "mastered") : [...pool];
    if (!items.length) {
      msg.textContent = `Day ${day} 的單字都已精熟了！取消勾選「只考還沒精熟的」可以全部再考一次。`;
      return;
    }
    const count = Number($("q-count").value);
    items = shuffle(items);
    if (count) items = items.slice(0, count);
    begin($("q-mode").value, items, pool);
  } catch (err) {
    msg.textContent = errorText(err);
  } finally {
    $("q-start").disabled = false;
  }
}

function begin(mode, items, pool) {
  session = { mode, items, pool, i: 0, right: 0, wrong: [] };
  show("card");
  ask();
}

// ---------- One question ----------

// The text shown for a word as the question / as an option, per mode.
const questionText = (mode, w) => (mode === "zh-en" ? w.meaning : w.word);
const optionText = (mode, w) => (mode === "zh-en" ? w.word : w.meaning);

// The right word plus up to 3 other words from the same day, as options.
// Words with the same meaning (or spelling) as the question are left out so
// that only one option can be right.
function makeOptions(mode, w) {
  const seen = new Set([optionText(mode, w)]);
  const others = [];
  for (const x of shuffle([...session.pool])) {
    if (others.length === 3) break;
    const text = optionText(mode, x);
    if (x.word === w.word || x.meaning === w.meaning || seen.has(text)) continue;
    seen.add(text);
    others.push(x);
  }
  return shuffle([w, ...others]);
}

// The question word alone (the 🔊 next to it).
function speakPrompt() {
  const s = session;
  if (!s) return;
  const w = s.items[s.i];
  speech.play([s.mode === "zh-en" ? speech.chineseClip(w) : speech.englishClip(w)]);
}

// Question and options: "absolute，請回答中文，一，完全的，二，…" (🔊 button or R).
function speakQuestion() {
  const s = session;
  if (!s) return;
  const w = s.items[s.i];
  const zhEn = s.mode === "zh-en";
  const clips = [
    zhEn ? speech.chineseClip(w) : speech.englishClip(w),
    speech.phraseClip(zhEn ? "answer-en" : "answer-zh"),
  ];
  s.options.forEach((o, i) => {
    clips.push(speech.phraseClip(String(i + 1)), zhEn ? speech.englishClip(o) : speech.chineseClip(o));
  });
  speech.play(clips);
}

function ask() {
  const s = session;
  const w = s.items[s.i];
  s.answered = false;
  s.shownAt = performance.now();
  $("q-progress").textContent = `第 ${s.i + 1} / ${s.items.length} 題`;
  $("q-score").textContent = `答對 ${s.right}・答錯 ${s.wrong.length}`;
  $("q-feedback").replaceChildren();

  const tag = [w.pos, w.day ? `Day ${w.day}` : null, EXAM_LABELS[w.exam]].filter(Boolean).join("・");
  $("q-prompt").replaceChildren(
    el("div", { className: "big" },
      questionText(s.mode, w),
      el("button", { type: "button", className: "link speak", title: "唸這個字", onclick: speakPrompt }, "🔊")),
    el("div", { className: "muted" }, tag)
  );
  s.options = makeOptions(s.mode, w);
  $("q-body").replaceChildren(
    el("div", { className: "choices" },
      ...s.options.map((o, i) => {
        const text = optionText(s.mode, o);
        return el("button", {
          type: "button",
          className: "choice",
          dataset: { value: text },
          onclick: () => submit(text),
        }, el("span", { className: "key" }, String(i + 1)), text);
      }))
  );
  $("q-hint").textContent = "按 1–4 選擇，Enter 下一題，R 唸題目和選項";
}

async function submit(answer) {
  const s = session;
  if (!s || s.answered) return;
  s.answered = true;
  speech.stop();
  const w = s.items[s.i];
  const durationMs = Math.round(performance.now() - s.shownAt);
  let result;
  try {
    // Always the question word: that is the word whose record is updated.
    result = await api("/answers", { method: "POST", body: { word: w.word, mode: s.mode, answer, durationMs } });
  } catch (err) {
    s.answered = false;
    $("q-feedback").replaceChildren(el("span", { className: "bad" }, errorText(err)));
    return;
  }
  const { correct, expected } = result.answer;
  s.items[s.i] = result.word; // keep the updated status
  if (correct) s.right++;
  else s.wrong.push(result.word);
  $("q-score").textContent = `答對 ${s.right}・答錯 ${s.wrong.length}`;

  for (const b of document.querySelectorAll("#q-body .choice")) {
    b.disabled = true;
    if (b.dataset.value === expected) b.classList.add("ok");
    else if (b.dataset.value === answer) b.classList.add("bad");
  }
  $("q-feedback").replaceChildren(
    correct
      ? el("span", { className: "ok" }, "✓ 答對了")
      : el("span", { className: "bad" }, "✗ 正確答案：", el("strong", {}, expected)),
    el("button", { type: "button", className: "next", onclick: next }, "下一題 →")
  );}

function next() {
  speech.stop();
  const s = session;
  s.i++;
  if (s.i >= s.items.length) finish();
  else ask();
}

// ---------- Result ----------

function finish() {
  speech.stop();
  const s = session;
  const answered = s.right + s.wrong.length;
  const pct = answered ? Math.round((s.right / answered) * 100) : 0;
  const children = [
    el("h2", {}, "小考結束"),
    el("p", { className: "big" }, `答對 ${s.right} / ${answered}（${pct}%）`),
  ];
  if (s.wrong.length) {
    children.push(
      el("h3", {}, "答錯的單字"),
      el("ul", { className: "recent" },
        ...s.wrong.map((w) => el("li", {}, el("strong", {}, w.word), ` ${w.pos ?? ""} — ${w.meaning}`)))
    );
  }
  const retry = el("button", { type: "button" }, "再考一次答錯的");
  retry.onclick = () => begin(s.mode, shuffle([...s.wrong]), s.pool);
  const back = el("button", { type: "button", className: "secondary" }, "回到設定");
  back.onclick = () => {
    session = null;
    show("setup");
  };
  children.push(el("div", { className: "actions" }, s.wrong.length ? retry : null, back));
  $("quiz-result").replaceChildren(...children);
  show("result");
  loadAnswers();
  loadDays(); // mastered counts may have changed
  changed();
}

function quit() {
  if (!session) return;
  if (session.i === 0 && !session.answered) {
    session = null;
    show("setup");
  } else {
    if (session.answered) session.i++; // count the current question if it was answered
    finish();
  }
}

// ---------- History ----------

const fmtTime = (iso) =>
  new Date(iso).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function answerText(a) {
  if (a.mode === "self") return a.correct ? "記得" : "忘了";
  return a.answer;
}

export async function loadAnswers() {
  try {
    const { answers } = await api("/answers?limit=50");
    $("answer-rows").replaceChildren(
      ...answers.map((a) =>
        el("tr", {},
          el("td", { className: "muted" }, fmtTime(a.answeredAt)),
          el("td", { className: "muted num" }, a.day ?? "–"),
          el("td", { className: "word" }, a.word),
          el("td", {}, MODE_LABELS[a.mode] ?? a.mode),
          el("td", {}, answerText(a)),
          el("td", {}, a.correct ? el("span", { className: "ok" }, "✓") : el("span", { className: "bad" }, "✗")),
          el("td", { className: "muted" }, a.durationMs !== undefined ? `${(a.durationMs / 1000).toFixed(1)} 秒` : ""))
      )
    );
    $("answer-empty").hidden = answers.length > 0;
  } catch (err) {
    $("answer-empty").hidden = false;
    $("answer-empty").textContent = errorText(err);
  }
}

// ---------- Keyboard ----------

function onKey(e) {
  if (!session || $("quiz-card").hidden || location.hash !== "#review") return;
  if (e.key === "Enter" && e.target.tagName === "BUTTON") return; // a focused button handles Enter itself
  if (e.key === "Enter" && session.answered) {
    e.preventDefault();
    next();
  } else if (!session.answered && /^[1-4]$/.test(e.key)) {
    document.querySelectorAll("#q-body .choice")[Number(e.key) - 1]?.click();
  } else if (e.key === "r" || e.key === "R") {
    speakQuestion();
  }
}

export function initReview() {
  speech.loadManifest();
  $("q-replay").addEventListener("click", speakQuestion);
  $("q-start").addEventListener("click", start);
  $("q-quit").addEventListener("click", quit);
  $("q-prev").addEventListener("click", () => stepDay(-1));
  $("q-next").addEventListener("click", () => stepDay(1));
  document.addEventListener("keydown", onKey);
}
