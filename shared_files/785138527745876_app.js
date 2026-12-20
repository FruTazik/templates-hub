const DB_NAME = "roblox_clicker_db";
const STORE = "images";
const COOLDOWN_MS = 200;

let db;
let images = [];
let selectedIds = new Set();
let activeIds = JSON.parse(localStorage.getItem("roblox_clicker_active") || "[]");
let running = false;
let actionsCount = 0;
let loopTimer = null;

const bridge = window.AndroidBridge || null;

function log(msg) {
  const el = document.getElementById("log");
  const stamp = new Date().toLocaleTimeString();
  el.textContent += `[${stamp}] ${msg}\n`;
  el.scrollTop = el.scrollHeight;
}

function setStatus(text, type = "") {
  const el = document.getElementById("status");
  el.className = "status" + (type ? " " + type : "");
  el.textContent = text;
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbAll() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function dbDelete(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function checkPermissions() {
  if (!bridge || typeof bridge.checkPermissions !== "function") {
    return { ok: true, missing: [] };
  }
  try {
    const raw = bridge.checkPermissions();
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch (_) {
    return { ok: false, missing: ["bridge_error"] };
  }
}

function renderBanner() {
  const el = document.getElementById("bridgeBanner");
  const hasNative = bridge && typeof bridge.findTemplate === "function" && typeof bridge.tap === "function";
  if (!hasNative) {
    el.textContent = "Автономный режим WebView: права проверены гейтом, нативный мост не подключён.";
    return;
  }
  const perm = checkPermissions();
  el.textContent = perm.ok
    ? "AndroidBridge активен: поиск шаблонов и клики/зажатие готовы."
    : `Не хватает прав: ${perm.missing.join(", ")}`;
}

function renderLibrary() {
  const grid = document.getElementById("libGrid");
  grid.innerHTML = "";
  for (const item of images) {
    const el = document.createElement("div");
    el.className = "card-item" + (selectedIds.has(item.id) ? " selected" : "");
    el.innerHTML = `<img src="${item.dataUrl}" alt="" /><div class="name">${item.name}</div>`;
    el.onclick = () => {
      if (selectedIds.has(item.id)) selectedIds.delete(item.id);
      else selectedIds.add(item.id);
      renderLibrary();
    };
    grid.appendChild(el);
  }
}

function renderActive() {
  activeIds = activeIds.filter(id => images.some(im => im.id === id));
  localStorage.setItem("roblox_clicker_active", JSON.stringify(activeIds));
  const box = document.getElementById("activeChips");
  box.innerHTML = "";
  if (!activeIds.length) {
    box.innerHTML = `<span class="empty">Список пуст — отправь картинки со вкладки «Картинки».</span>`;
    return;
  }
  for (const id of activeIds) {
    const im = images.find(x => x.id === id);
    if (!im) continue;
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.innerHTML = `${im.name} <button type="button" title="Убрать">×</button>`;
    chip.querySelector("button").onclick = () => {
      activeIds = activeIds.filter(x => x !== id);
      renderActive();
    };
    box.appendChild(chip);
  }
}

function getDelayMs() {
  if (!document.getElementById("delayOn").checked) return 0;
  const h = Math.max(0, parseInt(document.getElementById("delayH").value, 10) || 0);
  const m = Math.max(0, parseInt(document.getElementById("delayM").value, 10) || 0);
  const s = Math.max(0, parseInt(document.getElementById("delayS").value, 10) || 0);
  const ms = Math.max(0, parseInt(document.getElementById("delayMs").value, 10) || 0);
  return ((h * 3600) + (m * 60) + s) * 1000 + ms;
}

function getCfg() {
  const holdOn = document.getElementById("holdOn").checked;
  const holdSec = Math.max(0.05, parseFloat(document.getElementById("holdSec").value) || 1.0);
  const checkedBtn = document.querySelector('input[name="mouseBtn"]:checked');
  return {
    conf: Math.min(0.99, Math.max(0.5, parseFloat(document.getElementById("conf").value) || 0.7)),
    intervalMs: Math.max(20, (parseFloat(document.getElementById("interval").value) || 0.1) * 1000),
    grayscale: document.getElementById("grayscale").checked,
    delayMs: getDelayMs(),
    button: checkedBtn ? checkedBtn.value : "left",
    holdOn,
    holdMs: holdOn ? Math.round(holdSec * 1000) : 0,
    returnCursor: document.getElementById("returnCursor").checked,
  };
}

function findOnScreen(item, cfg) {
  if (!bridge || typeof bridge.findTemplate !== "function") {
    return { found: false, reason: "no_bridge" };
  }
  const base64 = (item.dataUrl || "").split(",")[1] || "";
  const raw = bridge.findTemplate(base64, cfg.conf, cfg.grayscale);
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

function performMouseAction(pt, cfg) {
  if (!bridge) return;
  if (cfg.holdOn && typeof bridge.holdTap === "function") {
    bridge.holdTap(pt.x, pt.y, cfg.holdMs, cfg.button, cfg.returnCursor);
  } else if (typeof bridge.tap === "function") {
    bridge.tap(pt.x, pt.y, cfg.holdMs / 1000, cfg.button);
  }
}

async function testSearch() {
  const cfg = getCfg();
  const targets = images.filter(im => activeIds.includes(im.id));
  if (!targets.length) return setStatus("Добавь картинки в «Работу».", "warn");
  for (const im of targets) {
    const res = findOnScreen(im, cfg);
    if (res && res.found) {
      setStatus(`Найдено «${im.name}» в (${res.x}, ${res.y})`);
      log(`TEST FOUND ${im.name} @ (${res.x}, ${res.y})`);
      return;
    }
    if (res && res.reason === "no_bridge") {
      setStatus("Нет AndroidBridge: тест экрана недоступен.", "warn");
      return;
    }
  }
  setStatus("Ничего не найдено.", "warn");
}

async function tick() {
  if (!running) return;
  const cfg = getCfg();
  const targets = images.filter(im => activeIds.includes(im.id));
  if (!targets.length) {
    stopRun("Список картинок пуст.");
    return;
  }

  let foundItem = null;
  let foundPt = null;
  for (const im of targets) {
    const res = findOnScreen(im, cfg);
    if (res && res.found) {
      foundItem = im;
      foundPt = { x: res.x, y: res.y };
      break;
    }
    if (res && res.reason === "no_bridge") {
      stopRun("Нужен AndroidBridge для поиска по экрану.");
      return;
    }
  }

  if (foundItem && foundPt) {
    if (cfg.delayMs > 0) {
      setStatus(`Вижу «${foundItem.name}», жду ${(cfg.delayMs / 1000).toFixed(2)} сек...`, "warn");
      await new Promise(r => setTimeout(r, cfg.delayMs));
      if (!running) return;
    }

    performMouseAction(foundPt, cfg);
    actionsCount += 1;
    const modeLabel = cfg.holdOn ? `зажатие ${(cfg.holdMs / 1000).toFixed(2)}с` : "клик";
    setStatus(`Работает (${modeLabel}). Действий: ${actionsCount}`);
    log(`ACT #${actionsCount}: ${foundItem.name} @ (${foundPt.x}, ${foundPt.y}) [${modeLabel}]`);
    loopTimer = setTimeout(tick, COOLDOWN_MS);
    return;
  }

  loopTimer = setTimeout(tick, cfg.intervalMs);
}

function startRun() {
  if (!activeIds.length) {
    setStatus("Сначала отправь картинки в «Работу».", "warn");
    return;
  }
  const perm = checkPermissions();
  if (!perm.ok) {
    setStatus(`Не хватает разрешений: ${perm.missing.join(", ")}`, "err");
    return;
  }
  running = true;
  actionsCount = 0;
  document.getElementById("toggleBtn").textContent = "Стоп";
  document.getElementById("runBadge").textContent = "ON";
  document.getElementById("runBadge").classList.add("on");
  setStatus("Ищу картинку...", "warn");
  tick();
}

function stopRun(msg = "Остановлено") {
  running = false;
  clearTimeout(loopTimer);
  document.getElementById("toggleBtn").textContent = "Старт";
  document.getElementById("runBadge").textContent = "OFF";
  document.getElementById("runBadge").classList.remove("on");
  setStatus(`${msg} (действий: ${actionsCount})`);
}

document.querySelectorAll(".tab").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
  };
});

document.getElementById("delayOn").onchange = e => {
  document.getElementById("delayBox").classList.toggle("hidden", !e.target.checked);
};

document.getElementById("holdOn").onchange = e => {
  document.getElementById("holdBox").classList.toggle("hidden", !e.target.checked);
};

const fileInput = document.getElementById("fileInput");
document.getElementById("addBtn").onclick = () => fileInput.click();
fileInput.onchange = async () => {
  for (const file of fileInput.files) {
    const dataUrl = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
    const item = { id: crypto.randomUUID(), name: file.name, dataUrl };
    await dbPut(item);
    images.push(item);
  }
  fileInput.value = "";
  renderLibrary();
};

document.getElementById("selectAllBtn").onclick = () => {
  selectedIds = new Set(images.map(x => x.id));
  renderLibrary();
};

document.getElementById("delBtn").onclick = async () => {
  if (running) return setStatus("Сначала останови программу.", "warn");
  for (const id of selectedIds) {
    await dbDelete(id);
    images = images.filter(x => x.id !== id);
  }
  selectedIds.clear();
  renderLibrary();
  renderActive();
};

document.getElementById("toWorkBtn").onclick = () => {
  for (const id of selectedIds) {
    if (!activeIds.includes(id)) activeIds.push(id);
  }
  renderActive();
  setStatus(`Добавлено в работу: ${selectedIds.size}`);
};

document.getElementById("permBtn").onclick = () => {
  if (bridge && typeof bridge.requestPermissions === "function") {
    bridge.requestPermissions();
    setTimeout(renderBanner, 500);
  } else {
    setStatus("Все разрешения из списка уже выданы при входе.", "warn");
  }
};

document.getElementById("testBtn").onclick = testSearch;
document.getElementById("toggleBtn").onclick = () => (running ? stopRun() : startRun());

(async () => {
  db = await openDB();
  images = await dbAll();
  renderBanner();
  renderLibrary();
  renderActive();
})();