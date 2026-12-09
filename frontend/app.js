import { api } from "./api.js";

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
}

async function checkStatus() {
  const el = document.getElementById("status");
  try {
    const h = await api("/health");
    el.textContent = `● 已連線（${h.items} 筆資料）`;
    el.className = "status ok";
  } catch (err) {
    el.textContent = "● 資料庫未連線";
    el.title = `${err.message}\n請在另一個視窗執行 npm run db`;
    el.className = "status bad";
  }
}

window.addEventListener("hashchange", showView);
showView();
checkStatus();
