/**
 * app.js — 双模式猜单位前端
 *
 * 架构：
 *  - ui-state.mjs   纯数据层（localStorage 读写，无 DOM）
 *  - /search.js     映射到 packages/domain/search.mjs（searchModeUnits）
 *  - /game-modes.mjs 映射到 packages/domain/game-modes.mjs（GAME_MODES）
 *
 * 安全：所有来自 API / 本地存储 / 玩家输入的文本均通过 textContent / DOM 节点渲染，
 *       不使用 innerHTML 拼接动态内容。
 */

import { searchModeUnits } from "/search.js";
import { GAME_MODES } from "/game-modes.mjs";
import {
  clearModeState,
  getInitialModeState,
  isModeStateCompatible,
  isValidMode,
  loadModeState,
  loadSelectedMode,
  saveModeState,
  saveSelectedMode,
} from "/ui-state.js";

// ── 字段标签映射（完全静态，不含动态数据）────────────────────────────────────

const FIELD_LABELS = {
  factions: "阵营", unitType: "单位性质", transportCapacity: "运载量", turretType: "炮台",
  range: "射程", dps: "DPS", techTier: "科技", footprint: "占地", controlType: "可控制性", cost: "造价",
};

const VALUE_LABELS = {
  allies: "盟军", soviets: "苏军", yuri: "尤里", neutral: "中立",
  infantry: "步兵", naval: "海军", "aircraft-only": "纯空军", vehicle: "车辆",
  "defense-building": "防御建筑", "production-building": "生产建筑", "neutral-building": "中立建筑",
  none: "无炮台", free: "自由炮台", "stationary-only": "停下使用",
  t1: "T1", "t2-radar": "T2（雷达）", "t3-lab": "T3（实验室）", "t4-spy": "T4（间谍）",
  immune: "免疫", "yuri-prime": "尤里X可控制", "instant-ground": "地面瞬间可控制",
};

const ERROR_MESSAGES = {
  invalid_mode: "模式无效，请重新选择。",
  invalid_request: "请求参数无效，请刷新后重试。",
  unit_not_found: "该单位不属于当前模式，请重新搜索。",
  content_unavailable: "当前模式内容暂不可用。",
  internal_error: "服务暂时不可用，请稍后重试。",
};

// ── DOM 引用 ──────────────────────────────────────────────────────────────────

// 界面层
const modeScreen    = document.querySelector("#mode-screen");
const gameScreen    = document.querySelector("#game-screen");
const errorScreen   = document.querySelector("#error-screen");
const errorMessage  = document.querySelector("#error-message");
const errorRetryBtn = document.querySelector("#error-retry-btn");
const liveRegion    = document.querySelector("#live-region");

// 模式选择（首次）
const modeScreenError  = document.querySelector("#mode-screen-error");
const modeConfirmBtn   = document.querySelector("#mode-confirm-btn");
const initialRadios    = document.querySelectorAll("#mode-selector-initial input[type=radio]");

// 行内模式切换器
const switcherRadios   = document.querySelectorAll("#mode-switcher input[type=radio]");
const modeUnitCount    = document.querySelector("#mode-unit-count");

// 游戏区
const searchInput   = document.querySelector("#unit-search");
const searchResults = document.querySelector("#unit-results");
const selectionEl   = document.querySelector("#selection");
const guessButton   = document.querySelector("#guess-button");
const resetButton   = document.querySelector("#reset-button");
const historyEl     = document.querySelector("#history");
const statusEl      = document.querySelector("#status");
const hintEl        = document.querySelector("#hint");
const guessCountEl  = document.querySelector("#guess-count");
const versionEl     = document.querySelector("#version");
const warningEl     = document.querySelector("#warning");

// 切换确认对话框
const switchDialog     = document.querySelector("#switch-dialog");
const switchConfirmBtn = document.querySelector("#switch-confirm-btn");
const switchCancelBtn  = document.querySelector("#switch-cancel-btn");

// ── 应用状态 ──────────────────────────────────────────────────────────────────

/** @type {"ra2" | "yr" | null} */
let activeMode = null;

/** @type {"ra2" | "yr" | null} 切换确认中的目标模式 */
let pendingMode = null;

/** 当前模式的 puzzle 单位列表（从 API 返回） */
let units = [];

/** 当前模式游戏状态 */
let state = getInitialModeState();

/** 当前已在搜索下拉中选中的单位 */
let selectedUnit = null;

/** 下拉列表当前激活条目的 index */
let activeResultIndex = -1;

/** 单调递增的题库请求序号，确保只有最后一次请求能够更新界面。 */
let puzzleLoadSequence = 0;

// ── 工具函数 ──────────────────────────────────────────────────────────────────

function announce(text) {
  liveRegion.textContent = "";
  requestAnimationFrame(() => { liveRegion.textContent = text; });
}

function valueLabel(field, value) {
  if (value === null) return field === "footprint" ? "待补" : "无";
  if (Array.isArray(value)) return value.map((item) => VALUE_LABELS[item] ?? item).join(" / ");
  return VALUE_LABELS[value] ?? String(value);
}

function versionLabel(unit) {
  return unit.versions.map(({ labelZhHans, labelEn }) => `${labelZhHans} / ${labelEn}`).join(" · ");
}

/** 从 URL 解析 mode 参数，返回合法模式键或 null，非法时返回 "invalid" 标记 */
function getModeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const values = params.getAll("mode");
  if (values.length === 0) return null;
  if (values.length === 1 && isValidMode(values[0])) return values[0];
  return "invalid";
}

/** 用 replaceState 更新 URL 中的 mode 参数 */
function syncUrlMode(mode) {
  const url = new URL(window.location.href);
  url.searchParams.set("mode", mode);
  history.replaceState(null, "", url.toString());
}

// ── 界面层显示控制 ────────────────────────────────────────────────────────────

function showModeScreen(errorText = null) {
  modeScreen.classList.remove("hidden");
  gameScreen.classList.add("hidden");
  errorScreen.classList.add("hidden");
  if (errorText) {
    modeScreenError.textContent = errorText;
    modeScreenError.classList.remove("hidden");
  } else {
    modeScreenError.classList.add("hidden");
  }
}

function showGameScreen() {
  modeScreen.classList.add("hidden");
  gameScreen.classList.remove("hidden");
  errorScreen.classList.add("hidden");
}

function showErrorScreen(message) {
  modeScreen.classList.add("hidden");
  gameScreen.classList.add("hidden");
  errorScreen.classList.remove("hidden");
  errorMessage.textContent = message;
}

// ── 切换器同步 ────────────────────────────────────────────────────────────────

function syncSwitcherToMode(mode) {
  switcherRadios.forEach((radio) => {
    radio.checked = (radio.value === mode);
  });
}

// ── 安全 DOM 渲染函数 ─────────────────────────────────────────────────────────

/**
 * 渲染单条属性反馈格。
 * 完全使用 DOM 节点，不使用 innerHTML。
 */
function feedbackCell(feedback) {
  const cell = document.createElement("div");
  cell.className = `feedback ${feedback.state}`;

  const fieldSpan = document.createElement("span");
  fieldSpan.className = "field";
  fieldSpan.textContent = FIELD_LABELS[feedback.field] ?? feedback.field;

  const valueStrong = document.createElement("strong");
  valueStrong.textContent = valueLabel(feedback.field, feedback.value);

  const labelSpan = document.createElement("span");
  if (feedback.state === "exact") {
    labelSpan.textContent = "命中";
  } else if (feedback.state === "partial") {
    labelSpan.textContent = "部分命中";
  } else if (feedback.direction === "higher") {
    labelSpan.textContent = "答案更高 ↑";
  } else if (feedback.direction === "lower") {
    labelSpan.textContent = "答案更低 ↓";
  } else {
    labelSpan.textContent = "未命中";
  }

  cell.append(fieldSpan, valueStrong, labelSpan);
  return cell;
}

/**
 * 渲染武器提示区。
 * 完全使用 DOM 节点，不使用 innerHTML。
 */
function renderHint(unlockedHint) {
  hintEl.replaceChildren();

  const label = document.createElement("p");
  label.className = "eyebrow";
  label.textContent = "武器情报已解锁";

  const primaryStrong = document.createElement("strong");
  const primaryText = unlockedHint.primary ?? "无";
  primaryStrong.textContent = `主武器：${primaryText}`;

  hintEl.append(label, primaryStrong);

  if (unlockedHint.deployed) {
    const deployedSpan = document.createElement("span");
    deployedSpan.textContent = `部署后：${unlockedHint.deployed}`;
    hintEl.append(deployedSpan);
  }

  hintEl.classList.remove("hidden");
}

/**
 * 渲染单次猜测的历史卡片。
 */
function renderGuessCard(result) {
  const card = document.createElement("article");
  card.className = "guess-card";

  const heading = document.createElement("h3");
  const modeMeta = GAME_MODES[activeMode];
  const modeLabel = modeMeta ? modeMeta.labelZhHans : activeMode;
  heading.textContent = `${result.guess.nameZhHans} · ${result.guess.nameEn} · ${result.guess.versionZhHans}`;

  const grid = document.createElement("div");
  grid.className = "feedback-grid";
  result.feedback.forEach((item) => grid.append(feedbackCell(item)));

  card.append(heading, grid);
  return card;
}

// ── 猜测历史渲染 ──────────────────────────────────────────────────────────────

function renderHistory() {
  historyEl.replaceChildren();
  if (state.guessHistory.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "尚未提交情报。";
    historyEl.append(empty);
    return;
  }
  // 最新的放在前面（从 state.guessHistory 倒序渲染）
  for (let i = state.guessHistory.length - 1; i >= 0; i--) {
    historyEl.append(renderGuessCard(state.guessHistory[i]));
  }
  guessCountEl.textContent = `${state.attempts} 次猜测`;
}

// ── 搜索下拉逻辑 ──────────────────────────────────────────────────────────────

function closeResults() {
  searchResults.classList.add("hidden");
  searchInput.setAttribute("aria-expanded", "false");
  activeResultIndex = -1;
  searchInput.removeAttribute("aria-activedescendant");
}

function chooseUnit(unit) {
  selectedUnit = unit;
  searchInput.value = unit.nameZhHans;
  selectionEl.textContent = `已选择：${unit.nameZhHans} · ${unit.nameEn} · ${versionLabel(unit)} · ${unit.sourceIds.join(" / ")}`;
  guessButton.disabled = state.solved;
  closeResults();
}

function renderResults() {
  if (!activeMode || !searchInput.value.trim()) {
    closeResults();
    return;
  }
  let matches;
  try {
    matches = searchModeUnits(activeMode, units, searchInput.value, 12);
  } catch {
    matches = [];
  }

  searchResults.replaceChildren();
  activeResultIndex = -1;

  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    empty.textContent = "没有匹配的单位";
    searchResults.append(empty);
  } else {
    for (const [index, unit] of matches.entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "option");
      button.className = "search-option";
      button.dataset.index = String(index);
      button.id = `search-option-${index}`;

      const title = document.createElement("strong");
      title.textContent = unit.nameZhHans;
      const detail = document.createElement("span");
      detail.textContent = `${unit.nameEn} · ${versionLabel(unit)} · ${unit.sourceIds.join(" / ")}`;

      button.append(title, detail);
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => chooseUnit(unit));
      searchResults.append(button);
    }
  }

  searchResults.classList.remove("hidden");
  searchInput.setAttribute("aria-expanded", "true");
}

function moveActiveResult(delta) {
  const options = [...searchResults.querySelectorAll(".search-option")];
  if (!options.length) return;
  activeResultIndex = (activeResultIndex + delta + options.length) % options.length;
  options.forEach((option, index) => {
    const active = index === activeResultIndex;
    option.classList.toggle("active", active);
    option.setAttribute("aria-selected", String(active));
  });
  const current = options[activeResultIndex];
  current.scrollIntoView({ block: "nearest" });
  searchInput.setAttribute("aria-activedescendant", current.id);
}

// ── 游戏状态应用到 UI ─────────────────────────────────────────────────────────

function applyStateToUi() {
  guessCountEl.textContent = `${state.attempts} 次猜测`;
  renderHistory();

  if (state.unlockedHint) {
    renderHint(state.unlockedHint);
  } else {
    hintEl.replaceChildren();
    hintEl.classList.add("hidden");
  }

  searchInput.disabled = state.solved;
  guessButton.disabled = state.solved || !selectedUnit;

  if (state.solved) {
    statusEl.textContent = `任务完成！共猜测 ${state.attempts} 次。`;
    selectionEl.textContent = "本模式今日任务已完成。";
  }
}

// ── API 加载 ──────────────────────────────────────────────────────────────────

async function loadPuzzle(mode) {
  const requestId = ++puzzleLoadSequence;
  statusEl.textContent = "正在建立安全连接……";
  searchInput.disabled = true;
  guessButton.disabled = true;
  selectedUnit = null;
  selectionEl.textContent = "尚未选择单位。";

  try {
    const response = await fetch(`/api/preview/puzzle?mode=${encodeURIComponent(mode)}`);
    const puzzle = await response.json();
    if (activeMode !== mode || requestId !== puzzleLoadSequence) return false;

    if (!response.ok) {
      const msg = ERROR_MESSAGES[puzzle.error] ?? "载入失败，请稍后重试。";
      statusEl.textContent = msg;
      throw new Error(puzzle.error ?? "load_failed");
    }

    versionEl.textContent = puzzle.productVersion ?? "PREVIEW";
    warningEl.textContent = puzzle.warning ?? "";

    units = puzzle.units ?? [];
    modeUnitCount.textContent = `${units.length} 个候选单位`;

    // 检查内容版本是否变化，需要重置当前局状态
    const savedState = loadModeState(localStorage, mode);
    if (savedState && !isModeStateCompatible(savedState, puzzle.contentVersion)) {
      // 内容版本已变化，清除旧局，重新开始
      clearModeState(localStorage, mode);
      state = getInitialModeState();
      state.contentVersion = puzzle.contentVersion;
      announce(`${GAME_MODES[mode]?.labelZhHans ?? mode} 内容已更新，当前局已自动重置。`);
    } else if (savedState) {
      state = savedState;
      state.contentVersion = puzzle.contentVersion;
    } else {
      state = getInitialModeState();
      state.contentVersion = puzzle.contentVersion;
    }

    applyStateToUi();

    if (!state.solved) {
      statusEl.textContent = `候选情报已载入：${units.length} 个单位。`;
      searchInput.disabled = false;
    }
    return true;
  } catch (error) {
    if (activeMode !== mode || requestId !== puzzleLoadSequence) return false;
    throw error;
  }
}

// ── 模式切换流程 ──────────────────────────────────────────────────────────────

/** 打开切换确认弹框 */
function openSwitchDialog(targetMode, triggerEl) {
  pendingMode = targetMode;
  const targetLabel = GAME_MODES[targetMode]?.labelZhHans ?? targetMode;
  document.querySelector("#switch-dialog-desc").textContent =
    `当前进度会自动保存，切换后将恢复「${targetLabel}」模式的历史记录与进度。`;

  switchDialog.showModal();
  switchConfirmBtn.focus();

  // 关闭后焦点还原
  switchDialog.addEventListener("close", () => {
    triggerEl?.focus();
  }, { once: true });
}

/** 执行模式切换 */
async function executeSwitch(targetMode) {
  // 保存当前模式状态
  if (activeMode) {
    saveModeState(localStorage, activeMode, state);
  }
  activeMode = targetMode;
  saveSelectedMode(localStorage, targetMode);
  syncUrlMode(targetMode);
  syncSwitcherToMode(targetMode);

  showGameScreen();

  try {
    const loaded = await loadPuzzle(targetMode);
    if (!loaded) return;
    announce(`已切换到${GAME_MODES[targetMode]?.labelZhHans ?? targetMode}模式。`);
  } catch {
    statusEl.textContent = `切换失败：${ERROR_MESSAGES.content_unavailable}`;
  }
}

/** 从首次选择确认进入游戏 */
async function enterModeFromSelection(mode) {
  activeMode = mode;
  saveSelectedMode(localStorage, mode);
  syncUrlMode(mode);
  syncSwitcherToMode(mode);
  showGameScreen();

  try {
    const loaded = await loadPuzzle(mode);
    if (!loaded) return;
    announce(`已进入${GAME_MODES[mode]?.labelZhHans ?? mode}模式。`);
  } catch {
    showModeScreen("载入失败，请重新选择模式。");
  }
}

// ── 事件绑定：首次模式选择界面 ───────────────────────────────────────────────

initialRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    modeConfirmBtn.disabled = false;
    // 立刻聚焦确认按钮以引导用户操作
    modeConfirmBtn.focus();
  });
});

modeConfirmBtn.addEventListener("click", async () => {
  const checked = [...initialRadios].find((r) => r.checked);
  if (!checked || !isValidMode(checked.value)) return;
  modeConfirmBtn.disabled = true;
  await enterModeFromSelection(checked.value);
});

// ── 事件绑定：行内模式切换器 ─────────────────────────────────────────────────

switcherRadios.forEach((radio) => {
  radio.addEventListener("change", () => {
    const targetMode = radio.value;
    if (!isValidMode(targetMode) || targetMode === activeMode) {
      // 取消意外的 change（如初始化），还原选中状态
      syncSwitcherToMode(activeMode);
      return;
    }
    openSwitchDialog(targetMode, radio);
    // 先还原选中状态，等用户确认后再真正切换
    syncSwitcherToMode(activeMode);
  });
});

// ── 事件绑定：切换确认弹框 ───────────────────────────────────────────────────

switchConfirmBtn.addEventListener("click", async () => {
  const target = pendingMode;
  switchDialog.close();
  pendingMode = null;
  if (target) await executeSwitch(target);
});

switchCancelBtn.addEventListener("click", () => {
  switchDialog.close();
  pendingMode = null;
});

switchDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    pendingMode = null;
  }
});

// ── 事件绑定：错误界面 ───────────────────────────────────────────────────────

errorRetryBtn.addEventListener("click", () => {
  const url = new URL(window.location.href);
  url.searchParams.delete("mode");
  history.replaceState(null, "", url.toString());
  showModeScreen();
});

// ── 事件绑定：搜索框 ──────────────────────────────────────────────────────────

searchInput.addEventListener("input", () => {
  selectedUnit = null;
  selectionEl.textContent = "尚未选择单位。";
  guessButton.disabled = true;
  renderResults();
});
searchInput.addEventListener("focus", renderResults);
searchInput.addEventListener("blur", closeResults);
searchInput.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") { event.preventDefault(); moveActiveResult(1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); moveActiveResult(-1); }
  else if (event.key === "Enter") {
    const options = [...searchResults.querySelectorAll(".search-option")];
    if (activeResultIndex >= 0 && options[activeResultIndex]) {
      event.preventDefault();
      options[activeResultIndex].click();
    }
  } else if (event.key === "Escape") closeResults();
});

// ── 事件绑定：提交猜测 ───────────────────────────────────────────────────────

guessButton.addEventListener("click", async () => {
  if (!selectedUnit || state.solved || !activeMode) return;
  guessButton.disabled = true;
  statusEl.textContent = "正在分析属性……";

  try {
    const response = await fetch("/api/preview/guess", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: activeMode,
        unitId: selectedUnit.id,
        incorrectGuessCount: state.incorrectGuessCount,
      }),
    });
    const result = await response.json();

    if (!response.ok) {
      const msg = ERROR_MESSAGES[result.error] ?? "提交失败，请稍后重试。";
      statusEl.textContent = msg;
      return;
    }

    state.attempts += 1;
    state.incorrectGuessCount = result.incorrectGuessCount;
    state.solved = result.solved;
    state.guessHistory.push(result);

    if (result.unlockedHint) {
      state.unlockedHint = result.unlockedHint;
      renderHint(result.unlockedHint);
    }

    if (result.solved) {
      state.completedAt = new Date().toISOString();
    }

    // 持久化状态
    saveModeState(localStorage, activeMode, state);

    // 渲染新卡片
    historyEl.querySelector(".empty")?.remove();
    historyEl.prepend(renderGuessCard(result));
    guessCountEl.textContent = `${state.attempts} 次猜测`;

    statusEl.textContent = result.solved
      ? `任务完成！共猜测 ${state.attempts} 次。`
      : "目标不符，请继续缩小范围。";

    searchInput.disabled = result.solved;
    guessButton.disabled = result.solved;

    if (!result.solved) {
      selectedUnit = null;
      searchInput.value = "";
      selectionEl.textContent = "尚未选择单位。";
    }

    announce(statusEl.textContent);
  } catch {
    statusEl.textContent = "提交失败，请检查本地服务后重试。";
  }
});

// ── 事件绑定：重置当前局 ──────────────────────────────────────────────────────

resetButton.addEventListener("click", () => {
  if (!activeMode) return;
  clearModeState(localStorage, activeMode);
  state = getInitialModeState();
  selectedUnit = null;
  searchInput.value = "";
  selectionEl.textContent = "尚未选择单位。";
  hintEl.replaceChildren();
  hintEl.classList.add("hidden");
  loadPuzzle(activeMode).catch(() => {
    statusEl.textContent = "重置失败，请刷新页面。";
  });
});

// ── 启动逻辑 ──────────────────────────────────────────────────────────────────

async function init() {
  const urlMode = getModeFromUrl();

  if (urlMode === "invalid") {
    // URL 中出现了非法模式
    showModeScreen("URL 中的模式参数无效，请重新选择。");
    return;
  }

  if (urlMode !== null) {
    // URL 指定了合法模式，直接进入
    syncSwitcherToMode(urlMode);
    showGameScreen();
    activeMode = urlMode;
    saveSelectedMode(localStorage, urlMode);
    try {
      await loadPuzzle(urlMode);
    } catch {
      showModeScreen("载入失败，请重新选择模式。");
    }
    return;
  }

  // 无 URL 参数，尝试从 localStorage 恢复
  const savedMode = loadSelectedMode(localStorage);
  if (savedMode) {
    syncSwitcherToMode(savedMode);
    showGameScreen();
    activeMode = savedMode;
    syncUrlMode(savedMode);
    try {
      await loadPuzzle(savedMode);
    } catch {
      showModeScreen("载入失败，请重新选择模式。");
    }
    return;
  }

  // 首次进入，无历史记录
  showModeScreen();
}

init().catch((err) => {
  showErrorScreen("初始化失败，请刷新页面。");
  console.error("[guess-ra2-unit] init error:", err);
});
