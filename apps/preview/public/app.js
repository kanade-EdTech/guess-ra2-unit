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
const searchInput = document.querySelector("#unit-search");
const searchResults = document.querySelector("#unit-results");
const selection = document.querySelector("#selection");
const guessButton = document.querySelector("#guess-button");
const resetButton = document.querySelector("#reset-button");
const history = document.querySelector("#history");
const status = document.querySelector("#status");
const hint = document.querySelector("#hint");
const guessCount = document.querySelector("#guess-count");
let incorrectGuessCount = 0;
let attempts = 0;
let solved = false;
let units = [];
let selectedUnit = null;
let activeResultIndex = -1;

function versionLabel(unit) {
  return unit.versions.map(({ labelZhHans, labelEn }) => `${labelZhHans} / ${labelEn}`).join(" · ");
}

function valueLabel(field, value) {
  if (value === null) return field === "footprint" ? "待补" : "无";
  if (Array.isArray(value)) return value.map((item) => VALUE_LABELS[item] ?? item).join(" / ");
  return VALUE_LABELS[value] ?? String(value);
}

function feedbackCell(feedback) {
  const cell = document.createElement("div");
  cell.className = `feedback ${feedback.state}`;
  const direction = feedback.direction === "higher" ? "答案更高 ↑" : feedback.direction === "lower" ? "答案更低 ↓" : "";
  cell.innerHTML = `<span class="field">${FIELD_LABELS[feedback.field]}</span><strong>${valueLabel(feedback.field, feedback.value)}</strong><span>${feedback.state === "exact" ? "命中" : feedback.state === "partial" ? "部分命中" : direction || "未命中"}</span>`;
  return cell;
}

async function loadPuzzle() {
  const response = await fetch("/api/preview/puzzle");
  const puzzle = await response.json();
  document.querySelector("#version").textContent = puzzle.productVersion;
  document.querySelector("#warning").textContent = puzzle.warning;
  units = puzzle.units;
  searchInput.disabled = false;
  status.textContent = `候选情报已载入：${units.length} 个单位；${puzzle.blockedObjects.length} 个缺节对象未纳入。`;
}

function closeResults() {
  searchResults.classList.add("hidden");
  searchInput.setAttribute("aria-expanded", "false");
  activeResultIndex = -1;
}

function chooseUnit(unit) {
  selectedUnit = unit;
  searchInput.value = unit.nameZhHans;
  selection.textContent = `已选择：${unit.nameZhHans} · ${unit.nameEn} · ${versionLabel(unit)} · ${unit.sourceIds.join(" / ")}`;
  guessButton.disabled = solved;
  closeResults();
}

function renderResults() {
  const matches = searchUnits(units, searchInput.value, 12);
  searchResults.replaceChildren();
  activeResultIndex = -1;
  if (!searchInput.value.trim()) {
    closeResults();
    return;
  }
  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    empty.textContent = "没有匹配的单位";
    searchResults.append(empty);
  } else {
    for (const [index, unit] of matches.entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.role = "option";
      button.className = "search-option";
      button.dataset.index = String(index);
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
    option.classList.toggle("active", index === activeResultIndex);
    option.setAttribute("aria-selected", String(index === activeResultIndex));
  });
  options[activeResultIndex].scrollIntoView({ block: "nearest" });
}

searchInput.addEventListener("input", () => {
  selectedUnit = null;
  selection.textContent = "尚未选择单位。";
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

guessButton.addEventListener("click", async () => {
  if (!selectedUnit || solved) return;
  guessButton.disabled = true;
  status.textContent = "正在分析属性……";
  try {
    const response = await fetch("/api/preview/guess", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ unitId: selectedUnit.id, incorrectGuessCount }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    attempts += 1;
    incorrectGuessCount = result.incorrectGuessCount;
    solved = result.solved;
    history.querySelector(".empty")?.remove();
    const card = document.createElement("article");
    card.className = "guess-card";
    const heading = document.createElement("h3");
    heading.textContent = `${result.guess.nameZhHans} · ${result.guess.nameEn} · ${result.guess.versionZhHans}`;
    const grid = document.createElement("div");
    grid.className = "feedback-grid";
    result.feedback.forEach((item) => grid.append(feedbackCell(item)));
    card.append(heading, grid);
    history.prepend(card);
    guessCount.textContent = `${attempts} 次猜测`;
    if (result.unlockedHint) {
      hint.classList.remove("hidden");
      hint.innerHTML = `<p class="eyebrow">武器情报已解锁</p><strong>主武器：${result.unlockedHint.primary ?? "无"}</strong>${result.unlockedHint.deployed ? `<span>部署后：${result.unlockedHint.deployed}</span>` : ""}`;
    }
    status.textContent = solved ? `任务完成！共猜测 ${attempts} 次。` : "目标不符，请继续缩小范围。";
    searchInput.disabled = solved;
    if (!solved) {
      selectedUnit = null;
      searchInput.value = "";
      selection.textContent = "尚未选择单位。";
    }
  } catch {
    status.textContent = "提交失败，请检查本地服务后重试。";
  } finally {
    guessButton.disabled = solved;
  }
});

resetButton.addEventListener("click", () => window.location.reload());
loadPuzzle().catch(() => { status.textContent = "无法载入预览内容。"; });
import { searchUnits } from "/search.js";
