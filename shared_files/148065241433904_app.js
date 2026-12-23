const DB_NAME = "roblox_clicker_v2_db";
const STORE = "images";
const CFG_KEY = "roblox_clicker_v2_cfg";

const bridge = window.AndroidBridge || null;

let db;
let images = [];
let selectedIds = new Set(JSON.parse(localStorage.getItem("roblox_clicker_selected") || "[]"));

let activeTab = "images";
let imageMode = "tap"; // "tap" | "swipe"
let swipeDir = "up";

// state: "idle" | "running" | "paused"
let runState = "idle";
let runSource = "images"; // "images" | "autoclicker"
let loopTimer = null;
let actionsCount = 0;

function log(msg) {
  const el = document.getElementById("log");
  el.textContent += `[${new Date().toLocaleTimeString()}] ${msg}\n`;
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

function collectConfig() {
  return {
    activeTab,
    imageMode,
    swipeDir,
    imgConf: Math.min(0.99, Math.max(0.5, parseFloat(document.getElementById("imgConf").value) || 0.7)),
    imgIntervalMs: Math.max(20, (parseFloat(document.getElementById("imgInterval").value) || 0.1) * 1000),
    imgGrayscale: document.getElementById("imgGrayscale").checked,
    imgDelayMs: Math.max(0, (parseFloat(document.getElementById("imgDelay").value) || 0) * 1000),
    imgClicks: Math.max(1, Math.min(500, parseInt(document.getElementById("imgClicks").value, 10) || 1)),
    imgHoldOn: document.getElementById("imgHoldOn").checked,
    imgHoldMs: Math.max(50, (parseFloat(document.getElementById("imgHoldSec").value) || 0.8) * 1000),
    swipeDelayMs: Math.max(0, (parseFloat(document.getElementById("swipeDelay").value) || 0) * 1000),
    swipeDurationMs: Math.max(150, (parseFloat(document.getElementById("swipeDuration").value) || 0.42) * 1000),
    autoDelayMs: Math.max(0, (parseFloat(document.getElementById("autoDelay").value) || 0) * 1000),
    autoClicks: Math.max(1, Math.min(500, parseInt(document.getElementById("autoClicks").value, 10) || 1)),
    autoIntervalMs: Math.max(20, (parseFloat(document.getElementById("autoInterval").value) || 0.2) * 1000),
  };
}

function saveConfig() {
  const cfg = collectConfig();
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  if (bridge && typeof bridge.syncOverlayState === "function") {
    bridge.syncOverlayState(activeTab, runState);
  }
}

function loadConfig() {
  const raw = localStorage.getItem(CFG_KEY);
  if (!raw) return;
  try {
    const cfg = JSON.parse(raw);
    activeTab = cfg.activeTab === "autoclicker" ? "autoclicker" : "images";
    imageMode = cfg.imageMode === "swipe" ? "swipe" : "tap";
    swipeDir = ["up", "down", "left", "right"].includes(cfg.swipeDir) ? cfg.swipeDir : "up";
    document.getElementById("imgConf").value = cfg.imgConf ?? 0.7;
    document.getElementById("imgInterval").value = (cfg.imgIntervalMs ?? 100) / 1000;
    document.getElementById("imgGrayscale").checked = Boolean(cfg.imgGrayscale);
    document.getElementById("imgDelay").value = (cfg.imgDelayMs ?? 0) / 1000;
    document.getElementById("imgClicks").value = cfg.imgClicks ?? 1;
    document.getElementById("imgHoldOn").checked = Boolean(cfg.imgHoldOn);
    document.getElementById("imgHoldBox").classList.toggle("hidden", !cfg.imgHoldOn);
    document.getElementById("imgHoldSec").value = (cfg.imgHoldMs ?? 800) / 1000;
    document.getElementById("swipeDelay").value = (cfg.swipeDelayMs ?? 0) / 1000;
    document.getElementById("swipeDuration").value = (cfg.swipeDurationMs ?? 420) / 1000;
    document.getElementById("autoDelay").value = (cfg.autoDelayMs ?? 0) / 1000;
    document.getElementById("autoClicks").value = cfg.autoClicks ?? 1;
    document.getElementById("autoInterval").value = (cfg.autoIntervalMs ?? 200) / 1000;
  } catch (_) {}
}

function applyTabsAndModes() {
  document.querySelectorAll(".tab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === activeTab);
  });
  document.getElementById("tab-images").classList.toggle("active", activeTab === "images");
  document.getElementById("tab-autoclicker").classList.toggle("active", activeTab === "autoclicker");

  document.getElementById("modeTapBtn").classList.toggle("active", imageMode === "tap");
  document.getElementById("modeSwipeBtn").classList.toggle("active", imageMode === "swipe");
  document.getElementById("sub-tap").classList.toggle("active", imageMode === "tap");
  document.getElementById("sub-swipe").classList.toggle("active", imageMode === "swipe");

  document.querySelectorAll(".dir-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.dir === swipeDir);
  });
  saveConfig();
}

function updateActionButtons() {
  const isImgRunning = runSource === "images" && runState !== "idle";
  const isAutoRunning = runSource === "autoclicker" && runState !== "idle";

  document.getElementById("imgToggleBtn").classList.toggle("hidden", isImgRunning);
  document.getElementById("imgPauseBtn").classList.toggle("hidden", !isImgRunning);
  document.getElementById("imgStopBtn").classList.toggle("hidden", !isImgRunning);
  document.getElementById("imgPauseBtn").textContent = runState === "paused" ? "Продолжить" : "Пауза";

  document.getElementById("autoToggleBtn").classList.toggle("hidden", isAutoRunning);
  document.getElementById("autoPauseBtn").classList.toggle("hidden", !isAutoRunning);
  document.getElementById("autoStopBtn").classList.toggle("hidden", !isAutoRunning);
  document.getElementById("autoPauseBtn").textContent = runState === "paused" ? "Продолжить" : "Пауза";

  if (bridge && typeof bridge.syncOverlayState === "function") {
    bridge.syncOverlayState(activeTab, runState);
  }
}

function renderLibrary() {
  const grid = document.getElementById("libGrid");
  grid.innerHTML = "";
  for (const item of images) {
    const card = document.createElement("div");
    card.className = "card-item" + (selectedIds.has(item.id) ? " selected" : "");
    card.innerHTML = `<img src="${item.dataUrl}" alt="" /><div class="name">${item.name}</div>`;
    card.onclick = () => {
      if (selectedIds.has(item.id)) selectedIds.delete(item.id);
      else selectedIds.add(item.id);
      localStorage.setItem("roblox_clicker_selected", JSON.stringify([...selectedIds]));
      renderLibrary();
    };
    grid.appendChild(card);
  }
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function findOnScreen(item, cfg) {
  if (!bridge || typeof bridge.findTemplate !== "function") {
    return { found: false, reason: "no_bridge" };
  }
  const base64 = (item.dataUrl || "").split(",")[1] || "";
  const raw = bridge.findTemplate(base64, cfg.imgConf, cfg.imgGrayscale);
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

async function runImagesLoop() {
  if (runState !== "running" || runSource !== "images") return;
  const cfg = collectConfig();
  const targets = images.filter(im => selectedIds.has(im.id));
  if (!targets.length) {
    stopExecution("Выбери хотя бы одну картинку.");
    return;
  }

  let found = null;
  for (const im of targets) {
    const res = findOnScreen(im, cfg);
    if (res && res.found) {
      found = { item: im, x: res.x, y: res.y };
      break;
    }
    if (res && res.reason === "no_bridge") {
      stopExecution("Нет AndroidBridge для поиска по экрану.");
      return;
    }
  }

  if (found) {
    if (cfg.imageMode === "swipe") {
      if (cfg.swipeDelayMs > 0) {
        setStatus(`Вижу «${found.item.name}», жду ${(cfg.swipeDelayMs / 1000).toFixed(1)}с...`, "warn");
        await sleep(cfg.swipeDelayMs);
        if (runState !== "running") return;
      }
      if (bridge && typeof bridge.swipe === "function") {
        bridge.swipe(cfg.swipeDir, cfg.swipeDurationMs);
      }
      actionsCount += 1;
      setStatus(`Взмах (${cfg.swipeDir}). Действий: ${actionsCount}`, "");
      log(`SWIPE ${cfg.swipeDir} after ${found.item.name}`);
    } else {
      if (cfg.imgDelayMs > 0) {
        setStatus(`Вижу «${found.item.name}», жду ${(cfg.imgDelayMs / 1000).toFixed(1)}с...`, "warn");
        await sleep(cfg.imgDelayMs);
        if (runState !== "running") return;
      }
      for (let i = 0; i < cfg.imgClicks; i++) {
        if (runState !== "running") return;
        if (cfg.imgHoldOn && typeof bridge?.holdTap === "function") {
          bridge.holdTap(found.x, found.y, cfg.imgHoldMs, "left", false);
        } else if (typeof bridge?.tap === "function") {
          bridge.tap(found.x, found.y, 0.06, "left");
        }
        actionsCount += 1;
      }
      setStatus(`Нажатий: ${actionsCount} (${found.item.name})`, "");
      log(`TAP x${cfg.imgClicks} hold=${cfg.imgHoldOn} @ (${found.x}, ${found.y})`);
    }
    loopTimer = setTimeout(runImagesLoop, 200);
    return;
  }

  loopTimer = setTimeout(runImagesLoop, cfg.imgIntervalMs);
}

async function runCenterLoop() {
  if (runState !== "running" || runSource !== "autoclicker") return;
  const cfg = collectConfig();

  if (cfg.autoDelayMs > 0) {
    setStatus(`Жду ${(cfg.autoDelayMs / 1000).toFixed(1)}с перед кликом...`, "warn");
    await sleep(cfg.autoDelayMs);
    if (runState !== "running") return;
  }

  if (bridge && typeof bridge.tapCenter === "function") {
    bridge.tapCenter(cfg.autoClicks);
  } else if (bridge && typeof bridge.tap === "function") {
    for (let i = 0; i < cfg.autoClicks; i++) {
      bridge.tap(window.screen.width / 2, window.screen.height / 2, 0.04, "left");
    }
  }
  actionsCount += cfg.autoClicks;
  setStatus(`Автокликер: ${actionsCount} нажатий`, "");
  log(`CENTER TAP x${cfg.autoClicks}`);
  loopTimer = setTimeout(runCenterLoop, cfg.autoIntervalMs);
}

function startExecution(source) {
  saveConfig();
  runSource = source;
  runState = "running";
  actionsCount = 0;
  updateActionButtons();
  setStatus("Запущено...", "warn");
  if (source === "images") runImagesLoop();
  else runCenterLoop();
}

function togglePauseExecution() {
  if (runState === "running") {
    runState = "paused";
    clearTimeout(loopTimer);
    updateActionButtons();
    setStatus("Пауза", "warn");
  } else if (runState === "paused") {
    runState = "running";
    updateActionButtons();
    setStatus("Продолжено...", "warn");
    if (runSource === "images") runImagesLoop();
    else runCenterLoop();
  }
}

function stopExecution(msg = "Остановлено") {
  runState = "idle";
  clearTimeout(loopTimer);
  updateActionButtons();
  setStatus(`${msg} (действий: ${actionsCount})`, "");
}

// Вызов из нативного плавающего прямоугольника
window.ClickerHostControl = {
  setTab: tab => {
    activeTab = tab === "autoclicker" ? "autoclicker" : "images";
    applyTabsAndModes();
  },
  start: () => startExecution(activeTab),
  pause: () => togglePauseExecution(),
  stop: () => stopExecution("Остановлено с оверлея"),
};

// Wiring
document.querySelectorAll(".tab").forEach(btn => {
  btn.onclick = () => {
    activeTab = btn.dataset.tab;
    applyTabsAndModes();
  };
});

document.getElementById("modeTapBtn").onclick = () => {
  imageMode = "tap";
  applyTabsAndModes();
};
document.getElementById("modeSwipeBtn").onclick = () => {
  imageMode = "swipe";
  applyTabsAndModes();
};

document.querySelectorAll(".dir-btn").forEach(btn => {
  btn.onclick = () => {
    swipeDir = btn.dataset.dir;
    applyTabsAndModes();
  };
});

document.getElementById("imgHoldOn").onchange = e => {
  document.getElementById("imgHoldBox").classList.toggle("hidden", !e.target.checked);
  saveConfig();
};

document.querySelectorAll("input").forEach(inp => {
  inp.addEventListener("change", saveConfig);
});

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
    selectedIds.add(item.id);
  }
  fileInput.value = "";
  localStorage.setItem("roblox_clicker_selected", JSON.stringify([...selectedIds]));
  renderLibrary();
};

document.getElementById("selectAllBtn").onclick = () => {
  selectedIds = new Set(images.map(x => x.id));
  localStorage.setItem("roblox_clicker_selected", JSON.stringify([...selectedIds]));
  renderLibrary();
};

document.getElementById("delBtn").onclick = async () => {
  if (runState !== "idle") return setStatus("Сначала останови работу.", "warn");
  for (const id of selectedIds) {
    await dbDelete(id);
    images = images.filter(x => x.id !== id);
  }
  selectedIds.clear();
  localStorage.setItem("roblox_clicker_selected", "[]");
  renderLibrary();
};

document.getElementById("overlayBtn").onclick = () => {
  saveConfig();
  if (bridge && typeof bridge.showOverlay === "function") {
    bridge.showOverlay(activeTab);
  } else {
    setStatus("Overlay доступен только в AndroidBridge.", "warn");
  }
};

document.getElementById("imgToggleBtn").onclick = () => startExecution("images");
document.getElementById("imgPauseBtn").onclick = togglePauseExecution;
document.getElementById("imgStopBtn").onclick = () => stopExecution();

document.getElementById("autoToggleBtn").onclick = () => startExecution("autoclicker");
document.getElementById("autoPauseBtn").onclick = togglePauseExecution;
document.getElementById("autoStopBtn").onclick = () => stopExecution();

(async () => {
  db = await openDB();
  images = await dbAll();
  selectedIds = new Set([...selectedIds].filter(id => images.some(im => im.id === id)));
  loadConfig();
  applyTabsAndModes();
  updateActionButtons();
  renderLibrary();

  const el = document.getElementById("bridgeBanner");
  el.textContent = bridge
    ? "AndroidBridge подключён: клики, зажатие, свайп и оверлей готовы."
    : "Автономный режим WebView (без AndroidBridge).";
})();