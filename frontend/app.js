import { api } from "./api.js";
import { initWords, loadWords } from "./words.js";
import { initReview, loadAnswers, loadDays } from "./review.js";

const VIEWS = ["dashboard", "words", "add", "review"];

function showView() {
  const name = location.hash.slice(1);
  const current = VIEWS.includes(name) ? name : "dashboard";
  for (const v of VIEWS) {
    document.getElementById(`view-${v}`).hidden = v !== current;
  }
  for (const a of document.querySelectorAll("nav a")) {
    a.classList.toggle("active", a.getAttribute("href") === `#${current}`);
  }
  if (current === "words") loadWords();
  if (current === "add") document.querySelector("#add-form [name=word]").focus();
  if (current === "review") {
    loadDays();
    loadAnswers();
  }
}

async function checkStatus() {
  const el = document.getElementById("status");
  try {
    await api("/health");
    el.textContent = "● 已連線";
    el.title = "後端與資料庫正常";
    el.className = "status ok";
  } catch (err) {
    el.textContent = "● 資料庫未連線";
    el.title = `${err.message}\n請在另一個視窗執行 npm run db`;
    el.className = "status bad";
  }
}

initWords();
initReview();
window.addEventListener("hashchange", showView);
window.addEventListener("data-changed", checkStatus);
showView();
checkStatus();
