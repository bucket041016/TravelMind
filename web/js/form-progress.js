// TravelMind · 表单数据构建、规划进度条与基础格式化
function sanitizeFilename(value) {
  return String(value || "travelmind-plan")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "")
    .slice(0, 60);
}

function getPlanTitle(data = currentPlanData) {
  const prefs = data?.preferences || {};
  return `${prefs.originCity || "出发地"}-${prefs.destinationCity || "目的地"}-${prefs.days || ""}days`;
}

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function setupDefaultDate() {
  const input = document.querySelector("#travelDate");
  if (!input || input.value) return;
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  input.value = toDateInputValue(tomorrow);
}

function formatDateLabel(dateValue) {
  if (!dateValue) return "明天";
  const today = toDateInputValue(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = toDateInputValue(tomorrowDate);
  const afterTomorrowDate = new Date();
  afterTomorrowDate.setDate(afterTomorrowDate.getDate() + 2);
  const afterTomorrow = toDateInputValue(afterTomorrowDate);

  if (dateValue === today) return `今天（${dateValue}）`;
  if (dateValue === tomorrow) return `明天（${dateValue}）`;
  if (dateValue === afterTomorrow) return `后天（${dateValue}）`;
  return dateValue;
}

function getCheckedValues(name) {
  return Array.from(document.querySelectorAll(`input[name="${name}"]:checked`)).map(
    (input) => input.value,
  );
}

function buildPlanPayload() {
  const formData = new FormData(tripForm);
  const origin = formData.get("originCity");
  const destination = formData.get("destinationCity");
  const startDate = formData.get("travelDate");
  const days = formData.get("days");
  const travelers = formData.get("travelers");
  const budget = formData.get("budget");
  const hotelLevel = formData.get("hotelLevel") || "舒适";
  const pace = formData.get("pace") || "标准";
  const maxTransferMinutes = Number.parseInt(formData.get("maxTransferMinutes"), 10) || 45;
  const hotelStrategy = formData.get("hotelStrategy") || "近地铁枢纽";
  const freeText = String(formData.get("freeText") || "").trim();
  const interests = getCheckedValues("interests");
  const intercityModes = getCheckedValues("intercityModes");
  const localModes = getCheckedValues("localModes");

  return {
    originCity: String(origin || "").trim(),
    destinationCity: String(destination || "").trim(),
    startDate,
    days: Number.parseInt(days, 10) || 2,
    travelers: Number.parseInt(travelers, 10) || 1,
    budget: budget ? Number.parseInt(budget, 10) : null,
    intercityModes: intercityModes.length ? intercityModes : ["火车", "自驾"],
    localModes: localModes.length ? localModes : ["公共交通", "打车", "步行"],
    hotelLevel,
    interests: interests.length ? interests : ["经典景点"],
    freeText,
    hardConstraints: [],
    softPreferences: [
      pace ? `旅行节奏：${pace}` : "",
      hotelStrategy ? `住宿策略：${hotelStrategy}` : "",
    ].filter(Boolean),
    preferenceProfile: {
      pace,
      maxTransferMinutes,
      hotelStrategy,
      learnedHints: readLearnedHints(),
    },
  };
}

function updateSelectionSummary() {
  if (!selectionSummary) return;
  const origin = document.querySelector("#originCity")?.value?.trim() || "出发地";
  const destination = document.querySelector("#destinationCity")?.value?.trim() || "目的地";
  const days = document.querySelector("#days")?.value || "2";
  const travelers = document.querySelector("#travelers")?.value || "1";
  const budget = document.querySelector("#budget")?.value;
  const pace = document.querySelector('input[name="pace"]:checked')?.value || "标准节奏";
  const hotelLevel = document.querySelector('input[name="hotelLevel"]:checked')?.value || "舒适住宿";
  const interests = getCheckedValues("interests").slice(0, 2);
  const chips = [
    `${origin} → ${destination}`,
    `${days} 天 · ${travelers} 人`,
    budget ? `预算 ¥${Number(budget).toLocaleString("zh-CN")}` : "预算待定",
    `${hotelLevel} · ${pace}`,
    ...(interests.length ? [interests.join(" / ")] : []),
  ];
  const chipRoot = selectionSummary.querySelector(".selection-chips");
  if (chipRoot) {
    chipRoot.innerHTML = chips.map((chip) => `<span>${escapeHtml(chip)}</span>`).join("");
  }
}

function renderProgressSteps(activeIndex = 0, failed = false) {
  progressSteps.innerHTML = planningStages
    .map((stage, index) => {
      let className = "progress-step";
      let dotText = String(index + 1);
      if (failed && index === activeIndex) {
        className += " error";
        dotText = "!";
      } else if (index < activeIndex) {
        className += " done";
        dotText = "✓";
      } else if (index === activeIndex) {
        className += " running";
        dotText = "●";
      }
      return `<div class="${className}"><span class="step-dot" aria-hidden="true">${dotText}</span><span>${escapeHtml(stage)}</span></div>`;
    })
    .join("");
}

function stopProgressTimers() {
  clearInterval(progressTimer);
  progressTimer = null;
  clearInterval(progressCreepTimer);
  progressCreepTimer = null;
}

function startSimulatedProgressTimer() {
  stopProgressTimers();
  progressTimer = setInterval(() => {
    progressIndex = Math.min(progressIndex + 1, planningStages.length - 1);
    const cappedPercent = Math.min(88, 10 + progressIndex * 11);
    renderProgressSteps(progressIndex);
    setProgress(cappedPercent, planningStages[progressIndex]);
    if (progressIndex >= planningStages.length - 1) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  }, 1100);
}

function startStageCreepTimer(stage) {
  clearInterval(progressCreepTimer);
  progressCreepTimer = null;
  const stageCeiling = Math.min(95, 10 + (stage + 1) * 11 - 2);
  progressCreepTimer = setInterval(() => {
    if (!isPlanningActive || progressPercentValue >= stageCeiling) {
      clearInterval(progressCreepTimer);
      progressCreepTimer = null;
      return;
    }
    setProgress(progressPercentValue + 1, planningStages[progressIndex]);
  }, 1800);
}

function setProgress(percent, label, options = {}) {
  const numeric = Number.isFinite(Number(percent)) ? Math.round(Number(percent)) : 0;
  const clamped = Math.max(0, Math.min(100, numeric));
  const nextPercent = options.force ? clamped : Math.max(progressPercentValue, clamped);
  const changed = nextPercent !== progressPercentValue;
  progressPercentValue = nextPercent;
  progressFill.style.width = `${nextPercent}%`;
  progressPercent.textContent = `${nextPercent}%`;
  if (changed) {
    progressPercent.classList.remove("is-bumping");
    void progressPercent.offsetWidth;
    progressPercent.classList.add("is-bumping");
  }
  if (label !== undefined && label !== null) {
    progressLabel.textContent = label;
  }
}

function startPlanningProgress(options = {}) {
  const { preserveCurrentPlan = false, useSimulatedTimer = true } = options;
  stopProgressTimers();
  isPlanningActive = true;
  progressPercentValue = 0;
  if (homeStage) homeStage.hidden = true;
  if (workbenchGrid) workbenchGrid.hidden = false;
  planningProgress.hidden = false;
  planningProgress.classList.remove("is-failed");
  planningProgress.classList.add("is-running");

  const showOldPlan = Boolean(preserveCurrentPlan && currentPlanData);
  if (planSkeleton) planSkeleton.hidden = showOldPlan;
  if (planResult) planResult.hidden = !showOldPlan;
  if (!showOldPlan && resultNavPanel) resultNavPanel.hidden = true;
  if (!currentPlanData && planResult) planResult.innerHTML = "";

  syncFollowupVisibility();
  progressIndex = 0;
  renderProgressSteps(progressIndex);
  setProgress(8, planningStages[0], { force: true });

  if (useSimulatedTimer) {
    startSimulatedProgressTimer();
  } else {
    startStageCreepTimer(0);
  }
}

function completePlanningProgress() {
  stopProgressTimers();
  isPlanningActive = false;
  planningProgress.classList.remove("is-running", "is-failed");
  if (planSkeleton) planSkeleton.hidden = true;
  if (planResult) planResult.hidden = false;
  progressIndex = planningStages.length;
  renderProgressSteps(planningStages.length);
  setProgress(100, "规划完成", { force: true });
}

function failPlanningProgress() {
  stopProgressTimers();
  isPlanningActive = false;
  planningProgress.classList.remove("is-running");
  planningProgress.classList.add("is-failed");
  if (planSkeleton) planSkeleton.hidden = true;
  if (currentPlanData && planResult) planResult.hidden = false;
  renderProgressSteps(Math.min(progressIndex, planningStages.length - 1), true);
  setProgress(Math.max(12, progressPercentValue || 12), "规划失败", { force: true });
  if (backHomeButton) backHomeButton.hidden = false;
}

function clearEmptyFollowupState() {
  const empty = followupLog.querySelector(".empty-state");
  if (empty) empty.remove();
}

function appendMessage(role, content, options = {}) {
  clearEmptyFollowupState();
  const article = document.createElement("article");
  article.className = `message ${role}`;
  if (options.id) article.id = options.id;
  const avatarText = role === "user" ? "我" : "AI";
  const avatarClass = role === "user" ? "user" : "bot";
  const typingDots = options.typing
    ? `<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>`
    : "";
  article.innerHTML = `
    <div class="avatar ${avatarClass}">${avatarText}</div>
    <div class="bubble ${options.typing ? "typing" : ""}">${typingDots}${options.html ? content : renderMarkdown(content)}</div>
  `;
  followupLog.appendChild(article);
  scrollFollowupToBottom();
  if (options.persist !== false && !options.typing) {
    recordFollowupMessage(role, content, { skipSave: options.skipSave });
  }
  return article;
}

function renderEmptyResult() {
  destroyInteractiveMap();
  currentPlanData = null;
  currentMarkdown = "";
  isPlanningActive = false;
  if (planSkeleton) planSkeleton.hidden = true;
  setPlannedMode(false);
  planResult.hidden = false;
  if (markdownResult) markdownResult.hidden = true;
  planResult.innerHTML = "";
  if (markdownResult) markdownResult.innerHTML = "";
}

function setActiveTab(tabName, options = {}) {
  activeTabName = "result";
  planResult.hidden = false;
  if (markdownResult) markdownResult.hidden = true;
  scrollWorkspaceToTop();
  if (!options.skipSave) saveSessionSnapshot();
}

function renderMarkdownResult(markdown) {
  if (!markdownResult) return;
  markdownResult.hidden = true;
  markdownResult.innerHTML = "";
}

function formatMoney(value) {
  if (value === null || value === undefined || value === "") return "待校准";
  return `¥${Number(value).toLocaleString("zh-CN")}`;
}

function modeLabel(mode) {
  return {
    rail: "火车",
    flight: "飞机航班",
    driving: "自驾",
    transit: "公共交通",
    walking: "步行",
    bicycling: "骑行",
    taxi: "打车",
  }[mode] || mode;
}
