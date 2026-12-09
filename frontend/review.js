// "測驗" view: quiz on a day range, record every answer, show answer history.
import { api } from "./api.js";
import { $, el, changed, errorText, fetchAllWords, EXAM_LABELS, MODE_LABELS } from "./ui.js";

let session = null;
// session = { mode, items, pool, i, right, wrong: [], shownAt, answered, revealed }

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

// ---------- Setup ----------

async function start() {
  const msg = $("q-msg");
  msg.textContent = "";
  const from = Number($("q-from").value);
  const to = Number($("q-to").value);
  if (!from || !to || from > to) {
    msg.textContent = "請輸入正確的 Day 範圍（從 ≤ 到）";
    return;
  }
  $("q-start").disabled = true;
  try {
    const pool = await fetchAllWords({ dayFrom: from, dayTo: to, exam: $("q-exam").value });
    let items = $("q-unmastered").checked ? pool.filter((w) => w.status !== "mastered") : [...pool];
    if (!items.length) {
      msg.textContent = pool.length
        ? "這個範圍的單字都已精熟了！取消勾選「只考還沒精熟的」可以全部再考一次。"
        : "這個範圍沒有單字。";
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

function ask() {
  const s = session;
  const w = s.items[s.i];
  s.answered = false;
  s.revealed = false;
  s.shownAt = performance.now();
  $("q-progress").textContent = `第 ${s.i + 1} / ${s.items.length} 題`;
  $("q-score").textContent = `答對 ${s.right}・答錯 ${s.wrong.length}`;
  $("q-feedback").replaceChildren();
  const tag = [w.day ? `Day ${w.day}` : null, EXAM_LABELS[w.exam]].filter(Boolean).join("・");

  if (s.mode === "spell") {
    $("q-prompt").replaceChildren(
      el("div", { className: "big" }, w.meaning),
      el("div", { className: "muted" }, [w.pos, tag].filter(Boolean).join("　"))
    );
    const input = el("input", { id: "q-input", autocomplete: "off", spellcheck: false, placeholder: "輸入英文單字，按 Enter" });
    const form = el("form", { className: "spell" }, input, el("button", { type: "submit" }, "送出"));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (s.answered) next();
      else if (input.value.trim()) submit({ answer: input.value });
    });
    $("q-body").replaceChildren(form);
    input.focus();
    $("q-hint").textContent = "Enter 送出／下一題";
  } else {
    $("q-prompt").replaceChildren(
      el("div", { className: "big" }, w.word),
      el("div", { className: "muted" }, [w.pos, tag].filter(Boolean).join("　"))
    );
    if (s.mode === "choice") renderChoices(w);
    else renderFlashcard(w);
  }
}

function renderChoices(w) {
  // 3 wrong meanings from the same range (or fewer if the range is tiny).
  const others = shuffle(
    [...new Set(session.pool.filter((x) => x.meaning !== w.meaning).map((x) => x.meaning))]
  ).slice(0, 3);
  const options = shuffle([w.meaning, ...others]);
  $("q-body").replaceChildren(
    el("div", { className: "choices" },
      ...options.map((m, i) =>
        el("button", {
          type: "button",
          className: "choice",
          dataset: { meaning: m },
          onclick: () => submit({ answer: m }),
        }, el("span", { className: "key" }, String(i + 1)), m)
      ))
  );
  $("q-hint").textContent = "按 1–4 選擇，Enter 下一題";
}

function renderFlashcard(w) {
  const reveal = () => {
    session.revealed = true;
    $("q-body").replaceChildren(
      el("div", { className: "answer-reveal" }, w.meaning),
      el("div", { className: "choices two" },
        el("button", { type: "button", className: "choice bad", onclick: () => submit({ correct: false }) },
          el("span", { className: "key" }, "1"), "忘了"),
        el("button", { type: "button", className: "choice ok", onclick: () => submit({ correct: true }) },
          el("span", { className: "key" }, "2"), "記得"))
    );
  };
  $("q-body").replaceChildren(el("button", { type: "button", className: "secondary", onclick: reveal }, "顯示意思（空白鍵）"));
  session.reveal = reveal;
  $("q-hint").textContent = "空白鍵顯示意思，1 忘了、2 記得";
}

async function submit(payload) {
  const s = session;
  if (!s || s.answered) return;
  s.answered = true;
  const w = s.items[s.i];
  const durationMs = Math.round(performance.now() - s.shownAt);
  let result;
  try {
    result = await api("/answers", { method: "POST", body: { word: w.word, mode: s.mode, durationMs, ...payload } });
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

  if (s.mode === "self") {
    next(); // the user already judged it
    return;
  }
  if (s.mode === "choice") {
    for (const b of document.querySelectorAll("#q-body .choice")) {
      b.disabled = true;
      if (b.dataset.meaning === expected) b.classList.add("ok");
      else if (b.dataset.meaning === payload.answer) b.classList.add("bad");
    }
  } else {
    $("q-input").readOnly = true;
  }
  $("q-feedback").replaceChildren(
    correct
      ? el("span", { className: "ok" }, "✓ 答對了")
      : el("span", { className: "bad" }, "✗ 正確答案：", el("strong", {}, expected)),
    el("button", { type: "button", className: "next", onclick: next }, "下一題 →")
  );
}

function next() {
  const s = session;
  s.i++;
  if (s.i >= s.items.length) finish();
  else ask();
}

// ---------- Result ----------

function finish() {
  const s = session;
  const answered = s.right + s.wrong.length;
  const pct = answered ? Math.round((s.right / answered) * 100) : 0;
  const children = [
    el("h2", {}, "測驗結束"),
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
          el("td", {}, a.mode === "self" ? (a.correct ? "記得" : "忘了") : a.answer),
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
  if (e.target.tagName === "INPUT") return; // the spell form handles its own Enter
  if (e.key === "Enter" && e.target.tagName === "BUTTON") return; // a focused button handles Enter itself
  const s = session;
  if (e.key === "Enter" && s.answered) {
    e.preventDefault();
    next();
  } else if (s.mode === "choice" && !s.answered && /^[1-4]$/.test(e.key)) {
    document.querySelectorAll("#q-body .choice")[Number(e.key) - 1]?.click();
  } else if (s.mode === "self") {
    if (e.key === " " && !s.revealed) {
      e.preventDefault();
      s.reveal();
    } else if (s.revealed && (e.key === "1" || e.key === "2")) {
      submit({ correct: e.key === "2" });
    }
  }
}

export function initReview() {
  $("q-start").addEventListener("click", start);
  $("q-quit").addEventListener("click", quit);
  $("q-from").addEventListener("change", () => {
    if (Number($("q-to").value) < Number($("q-from").value)) $("q-to").value = $("q-from").value;
  });
  document.addEventListener("keydown", onKey);
}
