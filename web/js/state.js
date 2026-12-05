// TravelMind · 全局 DOM 引用、应用状态、会话快照与基础工具
const tripForm = document.querySelector("#tripForm");
const followupForm = document.querySelector("#followupForm");
const followupInput = document.querySelector("#followupInput");
const followupLog = document.querySelector("#followupLog");
const followupSendButton = document.querySelector("#followupForm .send-button");
const planButton = document.querySelector("#planButton");
const toolList = document.querySelector("#toolList");
const traceList = document.querySelector("#traceList");
const resetButton = document.querySelector("#resetButton");
const planningProgress = document.querySelector("#planningProgress");
const progressFill = document.querySelector("#progressFill");
const progressLabel = document.querySelector("#progressLabel");
const progressPercent = document.querySelector("#progressPercent");
const progressSteps = document.querySelector("#progressSteps");
const workspaceScroll = document.querySelector("#workspaceScroll");
const planResult = document.querySelector("#planResult");
const markdownResult = document.querySelector("#markdownResult");
const tabButtons = document.querySelectorAll("[data-tab]");
const appShell = document.querySelector(".app-shell");
const resultNavPanel = document.querySelector("#resultNavPanel");
const navCollapseButton = document.querySelector("#navCollapseButton");
const inputPanels = document.querySelector("#inputPanels");
const selectionSummary = document.querySelector("#selectionSummary");
const backHomeButton = document.querySelector("#backHomeButton");
const editPlanButton = document.querySelector("#editPlanButton");
const exportDropdown = document.querySelector(".export-dropdown");
const exportButton = document.querySelector("#exportButton");
const exportMenu = document.querySelector("#exportMenu");
const navLinks = document.querySelectorAll("[data-scroll-target]");
const modifyPanel = document.querySelector(".modify-panel");
const openRagModalButton = document.querySelector("#openRagModalButton");
const quotaBadge = document.querySelector("#quotaBadge");
const ragModal = document.querySelector("#ragModal");
const ragAdminNotice = document.querySelector("#ragAdminNotice");
const ragAdminTokenInput = document.querySelector("#ragAdminTokenInput");
const ragStatusLine = document.querySelector("#ragStatusLine");
const ragDocList = document.querySelector("#ragDocList");
const ragUploadForm = document.querySelector("#ragUploadForm");
const ragDocTitle = document.querySelector("#ragDocTitle");
const ragDocCity = document.querySelector("#ragDocCity");
const ragDocTags = document.querySelector("#ragDocTags");
const ragDocFile = document.querySelector("#ragDocFile");
const ragDocContent = document.querySelector("#ragDocContent");
const ragUploadMessage = document.querySelector("#ragUploadMessage");
const ragUploadSubmit = document.querySelector("#ragUploadSubmit");
const ragSearchForm = document.querySelector("#ragSearchForm");
const ragSearchCity = document.querySelector("#ragSearchCity");
const ragSearchQuery = document.querySelector("#ragSearchQuery");
const ragSearchResults = document.querySelector("#ragSearchResults");
const placePickerModal = document.querySelector("#placePickerModal");
const placePickerTitle = document.querySelector("#placePickerTitle");
const placePickerSub = document.querySelector("#placePickerSub");
const pickerTargetDay = document.querySelector("#pickerTargetDay");
const pickerTargetCategory = document.querySelector("#pickerTargetCategory");
const pickerTargetTime = document.querySelector("#pickerTargetTime");
const poiSearchForm = document.querySelector("#poiSearchForm");
const poiSearchCity = document.querySelector("#poiSearchCity");
const poiSearchKeyword = document.querySelector("#poiSearchKeyword");
const poiSearchSubmit = document.querySelector("#poiSearchSubmit");
const poiSearchStatus = document.querySelector("#poiSearchStatus");
const poiSearchResults = document.querySelector("#poiSearchResults");
const pickerExistingPool = document.querySelector("#pickerExistingPool");
const customItemForm = document.querySelector("#customItemForm");
const customItemTitle = document.querySelector("#customItemTitle");
const customItemLocation = document.querySelector("#customItemLocation");
const customItemAddress = document.querySelector("#customItemAddress");
const customItemCost = document.querySelector("#customItemCost");
const customItemTransport = document.querySelector("#customItemTransport");
const customItemDuration = document.querySelector("#customItemDuration");
const customItemDetail = document.querySelector("#customItemDetail");
const homeStage = document.querySelector("#homeStage");
const workbenchGrid = document.querySelector("#workbenchGrid");
const mainTabsBar = document.querySelector("#mainTabsBar");
const savedSessionBanner = document.querySelector("#savedSessionBanner");
const planSkeleton = document.querySelector("#planSkeleton");
const themeToggleButton = document.querySelector("#themeToggleButton");
const brandHomeTrigger = document.querySelector("#brandHomeTrigger");
const wizardStepTabs = document.querySelectorAll("[data-wizard-step]");
const wizardPanes = document.querySelectorAll("[data-wizard-pane]");
const wizardPrevBtn = document.querySelector("#wizardPrevBtn");
const wizardNextBtn = document.querySelector("#wizardNextBtn");
const wizardStepNum = document.querySelector("#wizardStepNum");
const wizardProgressFill = document.querySelector("#wizardProgressFill");
const swapCitiesButton = document.querySelector("#swapCitiesButton");
const dateHintBadge = document.querySelector("#dateHintBadge");
const budgetPerDayHint = document.querySelector("#budgetPerDayHint");
const collapseFollowupButton = document.querySelector("#collapseFollowupButton");
const floatingFollowupBtn = document.querySelector("#floatingFollowupBtn");
const followupBackdrop = document.querySelector("#followupBackdrop");
const reopenWizardButton = document.querySelector("#reopenWizardButton");

let currentWizardStep = 0;
let isPlanningActive = false;
let followupCollapsed = false;
let sectionScrollObserver = null;
let activeInteractiveMap = null;
const themeStorageKey = "travelmind:theme:v1";
const followupCollapsedKey = "travelmind:followupCollapsed:v1";

const planningStages = [
  "理解旅行偏好",
  "比较跨城交通",
  "查询高德天气",
  "搜索景点美食",
  "匹配住宿酒店",
  "安排每日活动",
  "智能体检与路线评审",
  "估算旅行预算",
];

const timeSlots = ["上午", "中午", "下午", "晚上", "夜间"];
const maxUndoHistory = 40;
const sessionStorageKey = "travelmind:currentSession:v1";
const navCollapsedStorageKey = "travelmind:navCollapsed:v1";
const learnedHintsStorageKey = "travelmind:learnedHints:v1";
const sessionWindowNamePrefix = `${sessionStorageKey}:`;
const anonymousOwner = "anonymous";
const learnedHintRules = [
  { pattern: /少公交|少坐公交|不坐公交|公交太久|公交太累/, hint: "少公交" },
  { pattern: /别太赶|不要太赶|轻松|慢一点|松弛|休闲/, hint: "别太赶" },
  { pattern: /不去太远|别去太远|少跨区|不要跨区|跨区乱跳|太远景点/, hint: "不去太远景点" },
  { pattern: /少走路|别走太多|走路太多|腿累/, hint: "少走路" },
  { pattern: /少换乘|别换乘|换乘太多/, hint: "少换乘" },
];

let progressTimer = null;
let progressCreepTimer = null;
let progressIndex = 0;
let progressPercentValue = 0;
let currentPlanData = null;
let currentMarkdown = "";
let editMode = false;
let budgetAdjusted = false;
let activeTabName = "result";
let currentTrace = [];
let followupMessages = [];
let sessionId = createSessionId();
let undoStack = [];
let redoStack = [];
let editingCardKey = null;
let pickerContext = { mode: "add", dayIndex: 0, itemIndex: null };
let latestPoiSearchItems = [];
let dragSource = null;
let latestQuotaStatus = null;
const adminTokenStorageKey = "travelmind:adminToken:v1";

function getAdminToken() {
  const inputVal = String(ragAdminTokenInput?.value || "").trim();
  if (inputVal) return inputVal;
  try {
    return String(sessionStorage.getItem(adminTokenStorageKey) || "").trim();
  } catch (err) {
    return "";
  }
}

function getAdminTokenHeaders(baseHeaders = {}) {
  const token = getAdminToken();
  return token ? { ...baseHeaders, "X-Admin-Token": token } : { ...baseHeaders };
}

async function extractApiErrorMessage(response, fallbackText = "请求失败") {
  let rawText = "";
  try {
    rawText = await response.text();
  } catch (err) {
    return `${fallbackText}（HTTP ${response.status}）`;
  }
  if (!rawText) return `${fallbackText}（HTTP ${response.status}）`;
  try {
    const parsed = JSON.parse(rawText);
    const detail = parsed?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (detail && typeof detail === "object" && detail.message) return String(detail.message);
    if (Array.isArray(detail) && detail.length) {
      return detail.map((item) => item?.msg || JSON.stringify(item)).join("；");
    }
    if (parsed?.message) return String(parsed.message);
  } catch (err) {
    // 非 JSON 文本原样返回
  }
  return rawText;
}

function renderQuotaBadge(status) {
  latestQuotaStatus = status || null;
  if (ragAdminNotice) {
    ragAdminNotice.hidden = !(status && status.public_mode && status.rag_write_protected);
  }
  if (!quotaBadge) return;
  if (!status || !status.rate_limit_enabled) {
    quotaBadge.hidden = true;
    return;
  }
  quotaBadge.hidden = false;
  const remaining = Number(status.remaining ?? 0);
  const limit = Number(status.daily_limit ?? 3);
  quotaBadge.classList.toggle("is-exhausted", remaining <= 0 || !status.global_available);
  if (!status.global_available) {
    quotaBadge.textContent = "今日全站额度已满 · 可体验精选示例";
    quotaBadge.title = "全站每日免费规划额度已用完，可点击精选示例秒开体验";
    return;
  }
  quotaBadge.textContent = `今日免费规划 ${remaining}/${limit}`;
  quotaBadge.title = `每 IP 每日免费规划 ${limit} 次（已用 ${status.used ?? 0} 次），追问剩余 ${status.refine_remaining ?? 0}/${status.refine_limit ?? 10} 次`;
}

async function refreshQuotaStatus() {
  try {
    const response = await fetch("/api/quota");
    if (!response.ok) return;
    const status = await response.json();
    renderQuotaBadge(status);
  } catch (err) {
    // 静默忽略，确保离线/E2E 零控制台错误
  }
}

async function loadPresetPlan(presetId) {
  try {
    const response = await fetch(`/api/presets/${encodeURIComponent(presetId)}`);
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response, "加载精选示例失败"));
    }
    const payload = await response.json();
    const plan = payload?.plan;
    if (!plan) throw new Error("精选示例数据为空");
    isPlanningActive = false;
    if (planningProgress) planningProgress.hidden = true;
    if (planSkeleton) planSkeleton.hidden = true;
    currentPlanData = normalizePlanData(clonePlan(plan));
    currentMarkdown = plan.markdown || buildMarkdownFromPlan(currentPlanData);
    budgetAdjusted = false;
    editMode = false;
    clearEditHistory();
    followupMessages = [];
    renderEmptyFollowupState();
    if (editPlanButton) editPlanButton.textContent = "编辑行程";
    renderPlanResult(currentPlanData);
    renderMarkdownResult(currentMarkdown);
    setActiveTab("result", { skipSave: true });
    setTrace([], { skipSave: true });
    saveSessionSnapshot();
    scrollWorkspaceToTop();
  } catch (error) {
    appendMessage("assistant", `请求失败：${error.message}`, { skipSave: true });
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderInline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function timeSlotForIndex(index) {
  return timeSlots[index] || `第 ${index + 1} 段`;
}

function isDefaultTimeSlot(value) {
  const text = String(value || "").trim();
  if (!text) return true;
  return timeSlots.includes(text) || /^第\s*\d+\s*段$/.test(text);
}

function normalizeDayItemTimes(day, options = {}) {
  if (!day || !Array.isArray(day.items)) return;
  const force = Boolean(options.force);
  day.items.forEach((item, index) => {
    if (force || (!item.custom_time && isDefaultTimeSlot(item.time))) {
      item.time = timeSlotForIndex(index);
      if (force) item.custom_time = false;
    }
  });
}

function pushUndoSnapshot() {
  if (!currentPlanData) return;
  undoStack.push(clonePlan(currentPlanData));
  if (undoStack.length > maxUndoHistory) undoStack.shift();
  redoStack = [];
}

function clearEditHistory() {
  undoStack = [];
  redoStack = [];
  editingCardKey = null;
}

function undoPlanEdit() {
  if (!undoStack.length || !currentPlanData) return;
  redoStack.push(clonePlan(currentPlanData));
  currentPlanData = undoStack.pop();
  editingCardKey = null;
  finalizeManualPlanMutation({ skipRebuild: true });
}

function redoPlanEdit() {
  if (!redoStack.length || !currentPlanData) return;
  undoStack.push(clonePlan(currentPlanData));
  currentPlanData = redoStack.pop();
  editingCardKey = null;
  finalizeManualPlanMutation({ skipRebuild: true });
}

function renderTable(lines) {
  const rows = lines
    .filter((line) => {
      const cells = line
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim());
      return !cells.every((cell) => /^:?-{3,}:?$/.test(cell));
    })
    .map((line) =>
      line
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => renderInline(cell.trim())),
    );

  if (rows.length === 0) return "";
  const [head, ...body] = rows;
  const header = `<tr>${head.map((cell) => `<th>${cell}</th>`).join("")}</tr>`;
  const bodyRows = body
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
    .join("");
  return `<table>${header}${bodyRows}</table>`;
}

function renderMarkdown(markdown) {
  const lines = markdown.split(/\r?\n/);
  const html = [];
  let listOpen = false;
  let tableBuffer = [];

  function flushList() {
    if (listOpen) {
      html.push("</ul>");
      listOpen = false;
    }
  }

  function flushTable() {
    if (tableBuffer.length) {
      html.push(renderTable(tableBuffer));
      tableBuffer = [];
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();

    if (line.includes("|") && line.trim().startsWith("|")) {
      flushList();
      tableBuffer.push(line);
      continue;
    }

    flushTable();

    if (!line.trim()) {
      flushList();
      continue;
    }

    if (/^-{3,}$/.test(line.trim())) {
      flushList();
      html.push("<hr>");
    } else if (line.startsWith("### ")) {
      flushList();
      html.push(`<h3>${renderInline(line.slice(4))}</h3>`);
    } else if (line.startsWith("## ")) {
      flushList();
      html.push(`<h2>${renderInline(line.slice(3))}</h2>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!listOpen) {
        html.push("<ul>");
        listOpen = true;
      }
      html.push(`<li>${renderInline(line.replace(/^[-*]\s+/, ""))}</li>`);
    } else if (/^\d+\.\s+/.test(line)) {
      if (!listOpen) {
        html.push("<ul>");
        listOpen = true;
      }
      html.push(`<li>${renderInline(line.replace(/^\d+\.\s+/, ""))}</li>`);
    } else {
      flushList();
      html.push(`<p>${renderInline(line)}</p>`);
    }
  }

  flushTable();
  flushList();
  return html.join("");
}

function scrollWorkspaceToTop() {
  const target = workspaceScroll;
  target.scrollTop = 0;
}

function scrollFollowupToBottom() {
  followupLog.scrollTop = followupLog.scrollHeight;
}

function clonePlan(data) {
  return JSON.parse(JSON.stringify(data || {}));
}

function createSessionId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `session-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getPersistentStorage() {
  try {
    return window.localStorage || null;
  } catch (error) {
    return null;
  }
}

function readNavCollapsed() {
  const storage = getPersistentStorage();
  return storage?.getItem(navCollapsedStorageKey) === "1";
}

function writeNavCollapsed(collapsed) {
  const storage = getPersistentStorage();
  if (!storage) return;
  storage.setItem(navCollapsedStorageKey, collapsed ? "1" : "0");
}

function setNavCollapsed(collapsed, options = {}) {
  const nextState = Boolean(collapsed);
  appShell.classList.toggle("nav-collapsed", nextState);
  resultNavPanel.classList.toggle("nav-collapsed", nextState);
  if (navCollapseButton) {
    navCollapseButton.setAttribute("aria-expanded", String(!nextState));
    navCollapseButton.setAttribute("aria-label", nextState ? "展开行程目录" : "收起行程目录");
    navCollapseButton.title = nextState ? "展开行程目录" : "收起行程目录";
    const icon = navCollapseButton.querySelector("span");
    if (icon) icon.textContent = nextState ? "›" : "‹";
  }
  if (options.persist !== false) writeNavCollapsed(nextState);
}

function readLearnedHints() {
  const storage = getPersistentStorage();
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(learnedHintsStorageKey) || "[]");
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.map((item) => String(item || "").trim()).filter(Boolean))).slice(0, 12)
      : [];
  } catch (error) {
    return [];
  }
}

function writeLearnedHints(hints) {
  const storage = getPersistentStorage();
  if (!storage) return;
  const normalized = Array.from(new Set((hints || []).map((item) => String(item || "").trim()).filter(Boolean))).slice(-12);
  storage.setItem(learnedHintsStorageKey, JSON.stringify(normalized));
}

function rememberLearnedHints(hints) {
  const incoming = (hints || []).map((item) => String(item || "").trim()).filter(Boolean);
  if (!incoming.length) return;
  writeLearnedHints([...readLearnedHints(), ...incoming]);
}

function updateLearnedHintsFromText(text) {
  const content = String(text || "");
  const matched = learnedHintRules
    .filter((rule) => rule.pattern.test(content))
    .map((rule) => rule.hint);
  rememberLearnedHints(matched);
}

function readSessionSnapshotRaw() {
  const storage = getPersistentStorage();
  if (storage) return storage.getItem(sessionStorageKey);
  if (String(window.name || "").startsWith(sessionWindowNamePrefix)) {
    return String(window.name).slice(sessionWindowNamePrefix.length);
  }
  return null;
}

function writeSessionSnapshotRaw(value) {
  const storage = getPersistentStorage();
  if (storage) {
    storage.setItem(sessionStorageKey, value);
    return;
  }
  try {
    window.name = `${sessionWindowNamePrefix}${value}`;
  } catch (error) {
    // Some embedded browser sandboxes expose neither localStorage nor a writable window.name.
  }
}

function removeSessionSnapshotRaw() {
  const storage = getPersistentStorage();
  if (storage) {
    storage.removeItem(sessionStorageKey);
    return;
  }
  if (String(window.name || "").startsWith(sessionWindowNamePrefix)) {
    try {
      window.name = "";
    } catch (error) {
      // Ignore sandboxed window.name failures; clearing local memory still proceeds.
    }
  }
}

function hasSessionContent() {
  return Boolean(
    currentPlanData ||
      currentMarkdown ||
      followupMessages.length ||
      currentTrace.length,
  );
}

function buildSessionSnapshot() {
  return {
    sessionId,
    owner: anonymousOwner,
    updatedAt: new Date().toISOString(),
    activeTab: activeTabName,
    editMode,
    budgetAdjusted,
    currentPlanData: currentPlanData ? clonePlan(currentPlanData) : null,
    currentMarkdown,
    followupMessages: followupMessages.map((message) => ({ ...message })),
    trace: clonePlan(currentTrace),
  };
}

function saveSessionSnapshot() {
  try {
    if (!hasSessionContent()) {
      removeSessionSnapshotRaw();
      return;
    }
    writeSessionSnapshotRaw(JSON.stringify(buildSessionSnapshot()));
  } catch (error) {
    console.warn("TravelMind session snapshot save failed", error);
  }
}

function loadSessionSnapshot() {
  try {
    const raw = readSessionSnapshotRaw();
    if (!raw) return null;
    const snapshot = JSON.parse(raw);
    if (!snapshot || snapshot.owner !== anonymousOwner) return null;
    return snapshot;
  } catch (error) {
    console.warn("TravelMind session snapshot restore failed", error);
    removeSessionSnapshotRaw();
    return null;
  }
}

function clearSessionSnapshot() {
  try {
    removeSessionSnapshotRaw();
  } catch (error) {
    console.warn("TravelMind session snapshot clear failed", error);
  }
  sessionId = createSessionId();
}

function recordFollowupMessage(role, content, options = {}) {
  followupMessages.push({
    role,
    content: String(content || ""),
    createdAt: options.createdAt || new Date().toISOString(),
  });
  if (role === "user" && options.learn !== false) updateLearnedHintsFromText(content);
  if (!options.skipSave) saveSessionSnapshot();
}

function renderEmptyFollowupState() {
  followupLog.innerHTML = `<div class="empty-state">生成行程后，可以在这里继续追问或调整偏好。</div>`;
}

function restoreFollowupMessages(messages) {
  followupMessages = Array.isArray(messages)
    ? messages
        .filter((message) => message && ["user", "assistant"].includes(message.role))
        .map((message) => ({
          role: message.role,
          content: String(message.content || ""),
          createdAt: message.createdAt || new Date().toISOString(),
        }))
    : [];
  followupLog.innerHTML = "";
  if (!followupMessages.length) {
    renderEmptyFollowupState();
    return;
  }
  followupMessages.forEach((message) => {
    appendMessage(message.role, message.content, { persist: false });
  });
}

function setPlanButtonLoading(loading, labelText = "") {
  if (!planButton) return;
  planButton.disabled = Boolean(loading);
  planButton.classList.toggle("is-loading", Boolean(loading));
  const labelNode = planButton.querySelector(".btn-label");
  const nextText = labelText || (loading ? "规划中..." : "生成旅行计划");
  if (labelNode) {
    labelNode.textContent = nextText;
  } else {
    planButton.textContent = nextText;
  }
}

function syncFollowupVisibility() {
  const inWorkbench = Boolean(workbenchGrid && !workbenchGrid.hidden);
  if (!inWorkbench) {
    if (floatingFollowupBtn) floatingFollowupBtn.hidden = true;
    if (followupBackdrop) followupBackdrop.hidden = true;
    appShell?.classList.remove("mobile-followup-open");
    return;
  }
  const isNarrow = window.innerWidth <= 1180;
  if (isNarrow) {
    const isOpen = appShell?.classList.contains("mobile-followup-open");
    if (floatingFollowupBtn) floatingFollowupBtn.hidden = Boolean(isOpen);
    if (followupBackdrop) followupBackdrop.hidden = !isOpen;
  } else {
    appShell?.classList.remove("mobile-followup-open");
    if (followupBackdrop) followupBackdrop.hidden = true;
    appShell?.classList.toggle("followup-collapsed", followupCollapsed);
    if (floatingFollowupBtn) floatingFollowupBtn.hidden = !followupCollapsed;
  }
}

function setPlannedMode(enabled) {
  appShell.classList.toggle("has-plan", enabled);
  if (homeStage) homeStage.hidden = enabled || isPlanningActive;
  if (workbenchGrid) workbenchGrid.hidden = !(enabled || isPlanningActive);
  if (mainTabsBar) mainTabsBar.hidden = true;
  resultNavPanel.hidden = !enabled;
  setNavCollapsed(enabled ? readNavCollapsed() : false, { persist: false });
  if (inputPanels) inputPanels.hidden = false;
  if (backHomeButton) backHomeButton.hidden = !enabled;
  if (editPlanButton) editPlanButton.hidden = !enabled;
  if (exportDropdown) exportDropdown.hidden = !enabled;
  if (savedSessionBanner) {
    savedSessionBanner.hidden = enabled || !currentPlanData;
  }
  if (!enabled) {
    editMode = false;
    budgetAdjusted = false;
    appShell.classList.remove("show-inputs");
    if (modifyPanel) modifyPanel.open = false;
    if (editPlanButton) editPlanButton.textContent = "编辑行程";
    if (exportMenu) exportMenu.hidden = true;
  }
  syncFollowupVisibility();
}
