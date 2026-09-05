const api = window.gamehub;
const FAV_KEY = "gamehub:favorites";
const platformLabel = {
  steam: "Steam",
  epic: "Epic",
  battlenet: "战网",
  local: "本地"
};

let data = null;
let currentGame = null;
let toastTimer = null;

let favorites = new Set();
try {
  favorites = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || "[]"));
} catch (err) {
  favorites = new Set();
}

const state = {
  platform: "all",
  query: "",
  sort: "recent",
  view: "grid"
};

const grid = document.getElementById("grid");
const summary = document.getElementById("summary");
const empty = document.getElementById("empty");
const modal = document.getElementById("modal");
const searchInput = document.getElementById("search");
const clearSearch = document.getElementById("clear-search");
const refreshBtn = document.getElementById("refresh-btn");
const toast = document.getElementById("toast");

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function icon(name) {
  return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}

function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return "未知";
  if (bytes >= 1024 ** 4) return (bytes / 1024 ** 4).toFixed(2) + " TB";
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + " GB";
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(0) + " MB";
  return bytes + " B";
}

function fmtDate(ts) {
  if (!ts) return "未记录";
  const d = new Date(ts * 1000);
  const pad = n => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
    " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function coverUrl(key) {
  return key ? "ghcover://cover/" + encodeURIComponent(key) : "";
}

function isFavorite(id) {
  return favorites.has(id);
}

function saveFavorites() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(favorites)));
  } catch (err) {
    // localStorage may be unavailable in restricted contexts
  }
}

function coverContent(game) {
  const src = coverUrl(game.cover);
  if (src) {
    const wideClass = game.coverWide ? " cover-wide" : "";
    return '<img class="cover-image' + wideClass + '" src="' + esc(src) +
      '" alt="" loading="lazy" data-cover-id="' + esc(game.id) + '">';
  }
  return fallbackContent(game);
}

function fallbackContent(game) {
  return '<span class="cover-fallback ' + esc(game.platform) + '">' +
    esc(String(game.title || "?").trim().charAt(0)) + "</span>";
}

function card(game) {
  const missing = game.installed && game.path && !game.pathExists;
  const fav = isFavorite(game.id);
  const flag = missing
    ? '<span class="missing-flag">路径缺失</span>'
    : "";
  const pathClass = missing
    ? " card-path missing"
    : " card-path";
  const folderButton = '<button class="btn btn-ghost" data-action="folder" data-path="' + esc(game.path || "") + '">' + icon("folder") + "位置</button>";

  return (
    '<article class="card platform-' + esc(game.platform) + (missing ? " missing" : "") + '" data-id="' + esc(game.id) + '">' +
      '<div class="cover">' + coverContent(game) +
        '<span class="badge">' + esc(platformLabel[game.platform] || game.platform) + "</span>" +
        flag +
      "</div>" +
      '<div class="card-body">' +
        '<div class="card-head">' +
          '<div class="card-head-main">' +
            '<h2 class="card-title" title="' + esc(game.title) + '">' + esc(game.title || "未命名") + "</h2>" +
            '<p class="card-platform">' + esc(platformLabel[game.platform] || game.platform) + "</p>" +
          "</div>" +
          '<button class="icon-btn fav-btn' + (fav ? " active" : "") + '" data-action="favorite" data-id="' + esc(game.id) + '" aria-label="收藏" aria-pressed="' + fav + '">' + icon("star") + "</button>" +
        "</div>" +
        '<p class="' + pathClass + '" title="' + esc(game.path || "未知路径") + '">' + esc(game.path || "未知路径") + "</p>" +
        '<div class="card-meta">' +
          "<span>" + esc(fmtSize(game.size)) + "</span>" +
          "<span>最近 " + esc(fmtDate(game.lastPlayed)) + "</span>" +
        "</div>" +
        '<div class="card-actions">' +
          '<button class="btn btn-primary" data-action="launch" data-uri="' + esc(game.launchUri || "") + '" data-command="' + esc(game.launchCommand || "") + '">' + icon("play") + "启动</button>" +
          folderButton +
          '<button class="icon-btn info-btn" data-action="info" data-id="' + esc(game.id) + '" aria-label="详情" title="详情">' + icon("info") + "</button>" +
        "</div>" +
      "</div>" +
    "</article>"
  );
}

function visibleGames() {
  if (!data) return [];
  let list = data.games;
  if (state.platform !== "all") {
    list = list.filter(g => g.platform === state.platform);
  }
  const q = state.query.trim().toLowerCase();
  if (q) {
    list = list.filter(g => {
      return String(g.title || "").toLowerCase().includes(q) ||
        String(g.path || "").toLowerCase().includes(q) ||
        String(g.note || "").toLowerCase().includes(q);
    });
  }
  const secondarySort = state.sort === "title"
    ? (a, b) => String(a.title).localeCompare(String(b.title), "zh-CN")
    : state.sort === "size"
    ? (a, b) => (b.size || 0) - (a.size || 0)
    : state.sort === "platform"
    ? (a, b) => String(a.platform).localeCompare(String(b.platform), "zh-CN")
    : (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0);
  list = [...list].sort((a, b) =>
    (Number(isFavorite(b.id)) - Number(isFavorite(a.id))) ||
    (Number(b.installed) - Number(a.installed)) ||
    secondarySort(a, b)
  );
  return list;
}

function renderSummary() {
  if (!data) return;
  const all = data.games;
  const installed = all.filter(g => g.installed);
  const totalSize = all.reduce((sum, g) => sum + (g.size || 0), 0);
  document.getElementById("stat-count").textContent = all.length;
  document.getElementById("stat-installed").textContent = installed.length;
  document.getElementById("stat-size").textContent = fmtSize(totalSize);
  document.getElementById("stat-scan").textContent = data.generatedAt
    ? data.generatedAt.slice(5)
    : "-";

  summary.innerHTML = "";
  for (const id of ["steam", "epic", "battlenet", "local"]) {
    const games = all.filter(g => g.platform === id);
    const size = games.reduce((sum, g) => sum + (g.size || 0), 0);
    const item = document.createElement("span");
    item.className = "summary-item";
    item.innerHTML = '<span class="dot ' + id + '"></span>' +
      esc(platformLabel[id] || id) + " <b>" + games.length + "</b> 款 · " + esc(fmtSize(size));
    summary.appendChild(item);
  }
}

function render() {
  const list = visibleGames();
  grid.innerHTML = "";
  for (const game of list) {
    grid.insertAdjacentHTML("beforeend", card(game));
  }
  empty.hidden = list.length !== 0;
  renderSummary();
}

function updateViewButtons() {
  document.querySelectorAll("[data-view]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === state.view);
  });
  grid.classList.toggle("list", state.view === "list");
}

function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

async function loadLibrary() {
  refreshBtn.classList.add("spin");
  grid.innerHTML = '<div class="loading">' + icon("refresh") + "正在扫描本地游戏库</div>";
  empty.hidden = true;
  summary.innerHTML = "";

  let result;
  try {
    result = await api.scan();
  } catch (err) {
    result = { ok: false, error: String((err && err.message) || err) };
  }
  refreshBtn.classList.remove("spin");

  if (!result || !result.ok) {
    grid.innerHTML =
      '<div class="empty">' + icon("alert") +
      "<h3>扫描失败</h3><p>" + esc((result && result.error) || "未知错误") + "</p></div>";
    empty.hidden = true;
    return;
  }

  data = result.data;
  render();
}

function fillModal(game) {
  currentGame = game;
  const missing = game.installed && game.path && !game.pathExists;
  modal.dataset.id = game.id;
  document.getElementById("modal-cover").innerHTML = coverContent(game);
  document.getElementById("modal-title").textContent = game.title || "未命名";
  document.getElementById("modal-platform").textContent = platformLabel[game.platform] || game.platform;
  document.getElementById("modal-platform").className = "badge modal-platform";
  document.getElementById("modal-desc").textContent = game.note || "";

  const facts = document.getElementById("modal-facts");
  facts.innerHTML = "";
  const rows = [
    ["平台", platformLabel[game.platform] || game.platform],
    ["状态", "已安装"],
    ["安装大小", fmtSize(game.size)],
    ["最近游玩", fmtDate(game.lastPlayed)],
    ["路径", game.path || "未知"]
  ];
  for (const [label, value] of rows) {
    const fact = document.createElement("div");
    fact.className = "fact";
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    fact.append(dt, dd);
    facts.appendChild(fact);
  }

  document.getElementById("modal-warning").hidden = !missing;
  const primary = document.getElementById("modal-launch");
  primary.innerHTML = icon("play") + "启动";
  document.getElementById("modal-folder").hidden = false;
  document.getElementById("modal-copy").hidden = false;
  const favBtn = document.getElementById("modal-fav");
  const favLabel = document.getElementById("modal-fav-label");
  const fav = isFavorite(game.id);
  favBtn.classList.toggle("fav-active", fav);
  favLabel.textContent = fav ? "已收藏" : "收藏";
  modal.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeModal() {
  modal.hidden = true;
  currentGame = null;
  document.body.style.overflow = "";
}

function setFavorite(id) {
  if (favorites.has(id)) {
    favorites.delete(id);
  } else {
    favorites.add(id);
  }
  saveFavorites();
  if (!modal.hidden && modal.dataset.id === id) {
    const game = (data && data.games.find(g => g.id === id)) || null;
    if (game) fillModal(game);
  }
  render();
}

function fallbackCopy(text, done) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    done();
  } catch (err) {
    showToast("复制失败");
  }
  ta.remove();
}

function copyText(text) {
  if (!text) return;
  const done = () => {
    const label = document.getElementById("modal-copy");
    const old = label.innerHTML;
    label.innerHTML = icon("copy") + "已复制";
    setTimeout(() => {
      label.innerHTML = old;
    }, 1200);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

grid.addEventListener("click", async e => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;

  if (btn.dataset.action === "favorite") {
    setFavorite(btn.dataset.id);
    return;
  }
  if (btn.dataset.action === "info") {
    const game = data && data.games.find(g => g.id === btn.dataset.id);
    if (game) fillModal(game);
    return;
  }
  if (btn.dataset.action === "launch") {
    const result = await api.launch({
      uri: btn.dataset.uri,
      command: btn.dataset.command || "",
      executable: (data && data.games.find(g => g.id === btn.closest(".card").dataset.id) || {}).executable || ""
    });
    showToast(result && result.ok ? "已交给平台启动" : "操作失败");
    return;
  }
  if (btn.dataset.action === "folder") {
    const result = await api.openPath(btn.dataset.path);
    if (!result || !result.ok) showToast("无法打开路径");
  }
});

document.addEventListener("error", e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.coverId) {
    return;
  }
  const game = data && data.games.find(g => g.id === img.dataset.coverId);
  if (!game) {
    return;
  }
  const fallback = document.createElement("span");
  fallback.className = "cover-fallback " + game.platform;
  fallback.textContent = String(game.title || "?").trim().charAt(0) || "?";
  img.replaceWith(fallback);
}, true);

document.querySelectorAll("[data-action='close-modal']").forEach(btn => {
  btn.addEventListener("click", closeModal);
});

modal.addEventListener("click", e => {
  if (e.target === modal) closeModal();
});

document.getElementById("modal-launch").addEventListener("click", () => {
  if (currentGame) {
    api.launch({
      uri: currentGame.launchUri,
      command: currentGame.launchCommand || "",
      executable: currentGame.executable || ""
    }).then(result => {
      showToast(result && result.ok ? "已交给平台启动" : "操作失败");
    });
  }
});

document.getElementById("modal-folder").addEventListener("click", () => {
  if (currentGame && currentGame.installed && currentGame.path) {
    api.openPath(currentGame.path).then(result => {
      if (!result || !result.ok) showToast("无法打开路径");
    });
  }
});

document.getElementById("modal-fav").addEventListener("click", () => {
  if (modal.dataset.id) setFavorite(modal.dataset.id);
});

document.getElementById("modal-copy").addEventListener("click", () => {
  copyText(currentGame ? currentGame.path || "" : "");
});

searchInput.addEventListener("input", e => {
  state.query = e.target.value;
  clearSearch.hidden = !e.target.value;
  render();
});

clearSearch.addEventListener("click", () => {
  searchInput.value = "";
  state.query = "";
  clearSearch.hidden = true;
  render();
  searchInput.focus();
});

document.getElementById("platform-filter").addEventListener("click", e => {
  const btn = e.target.closest("button[data-platform]");
  if (!btn) return;
  state.platform = btn.dataset.platform;
  document.querySelectorAll("#platform-filter button").forEach(b => {
    b.classList.toggle("active", b === btn);
  });
  render();
});

document.getElementById("sort").addEventListener("change", e => {
  state.sort = e.target.value;
  render();
});

document.querySelectorAll("[data-view]").forEach(btn => {
  btn.addEventListener("click", () => {
    state.view = btn.dataset.view;
    updateViewButtons();
  });
});

refreshBtn.addEventListener("click", () => loadLibrary());

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    if (!modal.hidden) {
      closeModal();
    } else if (document.activeElement === searchInput) {
      searchInput.blur();
    }
    return;
  }
  if (e.key === "/" && document.activeElement !== searchInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    searchInput.focus();
  }
});

updateViewButtons();
loadLibrary();
