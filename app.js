// 手机写日记：写完立即加密，只把密文放进待发队列，再推到 GitHub 私有仓库的收件箱。
// 本机存储里：令牌、未发出的密文、正在写的草稿（发出后清掉）。不保存任何已发出的明文。
import { encryptEntry, randomHex } from "./crypto.js?v=3";

const CFG = window.DIARY_CONFIG;
const $ = (id) => document.getElementById(id);
const store = window.localStorage;
const WD = "日一二三四五六";

const getQueue = () => JSON.parse(store.getItem("queue") || "[]");
const setQueue = (q) => store.setItem("queue", JSON.stringify(q));
const token = () => store.getItem("token") || "";

// ---------- 日期
function showDate() {
  const d = new Date();
  $("date").innerHTML = `${d.getMonth() + 1} 月 ${d.getDate()} 日<small>周${WD[d.getDay()]}</small>`;
}

// ---------- 草稿
$("text").value = store.getItem("draft") || "";
const updateSend = () => { $("send").disabled = !$("text").value.trim(); };
$("text").addEventListener("input", () => { store.setItem("draft", $("text").value); updateSend(); });
updateSend();

// ---------- 发送
async function save() {
  const text = $("text").value.trim();
  if (!text) return;
  $("send").disabled = true;
  const blob = await encryptEntry(text, CFG.pub);
  setQueue([...getQueue(), { name: `${randomHex()}.json`, blob }]);
  $("text").value = "";
  store.removeItem("draft");
  $("send").classList.remove("done"); void $("send").offsetWidth; $("send").classList.add("done");
  updateSend();
  flush();
}
$("send").addEventListener("click", save);

let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    let q = getQueue();
    while (q.length && token()) {
      const item = q[0];
      const r = await fetch(`https://api.github.com/repos/${CFG.repo}/contents/${CFG.dir}/${item.name}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token()}`, Accept: "application/vnd.github+json" },
        body: JSON.stringify({ message: "add", content: btoa(JSON.stringify(item.blob)) }),
      }).catch(() => null);
      if (!r) break;                       // 没网：留在队列里，之后再发
      if (r.status === 201 || r.status === 422) {   // 422 = 同名已存在（上次其实发成功了）
        q = getQueue().filter((x) => x.name !== item.name);
        setQueue(q);
        continue;
      }
      if (r.status === 401 || r.status === 403 || r.status === 404) { renderQueue(true); return; }
      break;
    }
  } finally {
    flushing = false;
    renderQueue();
  }
}

function renderQueue(bad = false) {
  const n = getQueue().length;
  const el = $("queue");
  el.classList.toggle("bad", bad || (n > 0 && !token()));
  el.textContent = n ? `⏳ ${n}` : "";
}

// ---------- 令牌
function openSetup() {
  $("token").value = "";
  $("token").classList.remove("bad");
  $("cancel").classList.toggle("hidden", !token());
  $("setup").classList.remove("hidden");
  $("token").focus();
}
$("gear").addEventListener("click", openSetup);
$("cancel").addEventListener("click", () => { $("setup").classList.add("hidden"); $("text").focus(); });
$("token").addEventListener("input", () => { $("token").classList.remove("bad"); $("tokenErr").textContent = ""; });
$("saveToken").addEventListener("click", async () => {
  const t = $("token").value.trim();
  if (!t) return;
  const r = await fetch(`https://api.github.com/repos/${CFG.repo}`, {
    headers: { Authorization: `Bearer ${t}`, Accept: "application/vnd.github+json" },
  }).catch(() => null);
  if (!r || !r.ok) {
    void $("token").offsetWidth; $("token").classList.add("bad");
    $("tokenErr").textContent = !r ? "连不上 GitHub"
      : r.status === 401 ? "令牌不对或已过期"
      : r.status === 404 ? `令牌看不到 ${CFG.repo}`
      : `GitHub 返回 ${r.status}`;
    return;
  }
  $("tokenErr").textContent = "";
  store.setItem("token", t);
  $("setup").classList.add("hidden");
  $("text").focus();
  flush();
});

// ---------- 启动
showDate();
setInterval(showDate, 60_000);
renderQueue();
if (!token()) openSetup(); else flush();
window.addEventListener("online", flush);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { showDate(); flush(); } });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
