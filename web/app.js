// TravelMind · 入口事件绑定、三步向导控制与初始化启动
followupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = followupInput.value.trim();
  if (!message) return;
  followupInput.value = "";
  sendMessage(message);
});

tripForm.addEventListener("submit", (event) => {
  event.preventDefault();
  sendPlan(buildPlanPayload());
});

followupInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    followupForm.requestSubmit();
  }
});

document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => {
    followupInput.value = button.dataset.prompt;
    const followupPanel = document.querySelector(".followup-panel");
    if (followupPanel) followupPanel.open = true;
    followupInput.focus();
  });
});

tripForm.addEventListener("input", updateSelectionSummary);
tripForm.addEventListener("change", updateSelectionSummary);

resetButton.addEventListener("click", async () => {
  await fetch("/api/reset", { method: "POST" });
  stopProgressTimers();
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
  clearActiveTask();
  planningProgress.hidden = true;
  planningProgress.classList.remove("is-running", "is-failed");
  currentPlanData = null;
  currentMarkdown = "";
  followupMessages = [];
  currentTrace = [];
  activeTabName = "result";
  editMode = false;
  budgetAdjusted = false;
  clearEditHistory();
  clearSessionSnapshot();
  renderEmptyResult();
  setActiveTab("result", { skipSave: true });
  setProgress(0, "准备开始", { force: true });
  renderEmptyFollowupState();
  setTrace([], { skipSave: true });
});

if (backHomeButton) {
  backHomeButton.addEventListener("click", () => {
    stopProgressTimers();
    planningProgress.hidden = true;
    planningProgress.classList.remove("is-running", "is-failed");
    renderSavedHomeState();
  });
}

/* ===========================
 * RAG 知识库弹窗 & 地点选择器弹窗
 * =========================== */


if (editPlanButton) {
  editPlanButton.addEventListener("click", () => {
    if (!currentPlanData) return;
    editMode = !editMode;
    if (!editMode) editingCardKey = null;
    editPlanButton.textContent = editMode ? "完成编辑" : "编辑行程";
    renderPlanResult(currentPlanData, { preserveScroll: true });
    saveSessionSnapshot();
  });
}

if (openRagModalButton) {
  openRagModalButton.addEventListener("click", () => openRagModal("docs"));
}

if (exportButton) {
  exportButton.addEventListener("click", () => {
    exportMenu.hidden = !exportMenu.hidden;
  });
}

if (exportMenu) {
  exportMenu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-export]");
    if (!button) return;
    exportMenu.hidden = true;
    if (button.dataset.export === "markdown") exportMarkdown();
    if (button.dataset.export === "pdf") printPlanAsPdf();
  });
}

planResult.addEventListener("click", (event) => {
  if (event.target.closest(".day-theme-input")) {
    event.stopPropagation();
    return;
  }

  const quickEdit = event.target.closest("[data-quick-enter-edit]");
  if (quickEdit && currentPlanData) {
    editMode = true;
    if (editPlanButton) editPlanButton.textContent = "完成编辑";
    renderPlanResult(currentPlanData, { preserveScroll: true });
    saveSessionSnapshot();
    return;
  }

  const openRagBtn = event.target.closest("[data-open-rag-modal]");
  if (openRagBtn) {
    openRagModal("upload");
    return;
  }

  const sessionButton = event.target.closest("[data-session-action]");
  if (sessionButton?.dataset.sessionAction === "restore-plan") {
    renderCurrentPlanFromState();
    return;
  }

  const mapFilterBtn = event.target.closest("[data-map-filter-day]");
  if (mapFilterBtn) {
    renderInteractiveMapLayer(mapFilterBtn.dataset.mapFilterDay, { animate: true });
    return;
  }

  const mapActionBtn = event.target.closest("[data-map-action]");
  if (mapActionBtn) {
    if (mapActionBtn.dataset.mapAction === "fit-all" && activeInteractiveMap) {
      renderInteractiveMapLayer(activeInteractiveMap.activeDay || "all", { animate: true });
    }
    return;
  }

  const mapFocusBtn = event.target.closest("[data-map-focus-index]");
  if (mapFocusBtn) {
    focusInteractiveMapMarker(Number(mapFocusBtn.dataset.mapFocusIndex));
    return;
  }

  const wxChipBtn = event.target.closest("[data-wx-chip]");
  if (wxChipBtn) {
    const key = wxChipBtn.dataset.wxChip;
    const weatherCard = wxChipBtn.closest("#weatherSection");
    const details = weatherCard?.querySelector(".weather-details");
    if (details) {
      details.open = true;
      const targetRow = details.querySelector(`[data-wx-advice="${key}"]`);
      if (targetRow) {
        targetRow.classList.remove("is-wx-highlighted");
        void targetRow.offsetWidth;
        targetRow.classList.add("is-wx-highlighted");
        setTimeout(() => targetRow.classList.remove("is-wx-highlighted"), 1300);
      }
    }
    return;
  }

  const selectHotelBtn = event.target.closest("[data-select-hotel-index]");
  if (selectHotelBtn) {
    selectHotelCandidate(Number(selectHotelBtn.dataset.selectHotelIndex));
    return;
  }

  const selectIntercityBtn = event.target.closest("[data-select-intercity-mode]");
  if (selectIntercityBtn) {
    selectIntercityMode(selectIntercityBtn.dataset.selectIntercityMode);
    return;
  }

  const addCandBtn = event.target.closest("[data-add-candidate-group]");
  if (addCandBtn) {
    addCandidateFromRightPanel(
      addCandBtn.dataset.addCandidateGroup,
      Number(addCandBtn.dataset.addCandidateIndex),
    );
    return;
  }

  const toolbarBtn = event.target.closest("[data-toolbar-action]");
  if (toolbarBtn && editMode) {
    const action = toolbarBtn.dataset.toolbarAction;
    if (action === "add-day") addNewItineraryDay();
    else if (action === "add-item") openPlacePickerModal({ mode: "add", dayIndex: 0 });
    else if (action === "undo") undoPlanEdit();
    else if (action === "redo") redoPlanEdit();
    else if (action === "reset-times") {
      pushUndoSnapshot();
      finalizeManualPlanMutation({ forceTimes: true });
    }
    return;
  }

  const dayActionBtn = event.target.closest("[data-day-action]");
  if (dayActionBtn) {
    event.preventDefault();
    event.stopPropagation();
    const dayIndex = Number(dayActionBtn.dataset.dayIndex);
    if (dayActionBtn.dataset.dayAction === "add-item") {
      openPlacePickerModal({ mode: "add", dayIndex });
    } else if (dayActionBtn.dataset.dayAction === "delete-day") {
      deleteItineraryDay(dayIndex);
    }
    return;
  }

  const actionButton = event.target.closest("[data-action]");
  if (!actionButton || !editMode) return;
  const card = actionButton.closest(".activity-card");
  if (!card) return;
  applyActivityEdit(card, actionButton.dataset.action);
});

planResult.addEventListener("change", (event) => {
  const moveSelect = event.target.closest("[data-move-day-select]");
  if (moveSelect && editMode) {
    const targetDayIndex = Number(moveSelect.value);
    const card = moveSelect.closest(".activity-card");
    if (card && Number.isInteger(targetDayIndex)) {
      moveItemBetweenDays(Number(card.dataset.dayIndex), Number(card.dataset.itemIndex), targetDayIndex, null);
    }
    return;
  }

  const themeInput = event.target.closest("[data-day-theme-index]");
  if (themeInput && currentPlanData) {
    const dayIndex = Number(themeInput.dataset.dayThemeIndex);
    const day = currentPlanData.itinerary_days?.[dayIndex];
    if (day && day.theme !== themeInput.value.trim()) {
      pushUndoSnapshot();
      day.theme = themeInput.value.trim() || `第 ${day.day} 天行程`;
      currentMarkdown = buildMarkdownFromPlan(currentPlanData);
      renderMarkdownResult(currentMarkdown);
      saveSessionSnapshot();
    }
  }
});

planResult.addEventListener("submit", (event) => {
  const inlineForm = event.target.closest("[data-inline-edit-form]");
  if (!inlineForm) return;
  event.preventDefault();
  saveInlineItemEdit(inlineForm);
});

planResult.addEventListener("dragstart", (event) => {
  if (!editMode) return;
  const card = event.target.closest(".activity-card[draggable='true']");
  if (!card) return;
  dragSource = {
    dayIndex: Number(card.dataset.dayIndex),
    itemIndex: Number(card.dataset.itemIndex),
  };
  card.classList.add("dragging");
  planResult.classList.add("is-dragging-active");
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", JSON.stringify(dragSource));
  }
});

planResult.addEventListener("dragend", () => {
  dragSource = null;
  planResult.classList.remove("is-dragging-active");
  planResult.querySelectorAll(".dragging, .drag-over").forEach((el) => {
    el.classList.remove("dragging", "drag-over");
  });
});

planResult.addEventListener("dragover", (event) => {
  if (!editMode || !dragSource) return;
  const targetCard = event.target.closest(".activity-card");
  const targetDropzone = event.target.closest("[data-day-dropzone]");
  if (!targetCard && !targetDropzone) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  planResult.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
  if (targetCard) targetCard.classList.add("drag-over");
  else if (targetDropzone) targetDropzone.classList.add("drag-over");
});

planResult.addEventListener("drop", (event) => {
  if (!editMode || !dragSource) return;
  const targetCard = event.target.closest(".activity-card");
  const targetDropzone = event.target.closest("[data-day-dropzone]");
  if (!targetCard && !targetDropzone) return;
  event.preventDefault();
  const source = dragSource;
  dragSource = null;
  planResult.classList.remove("is-dragging-active");
  planResult.querySelectorAll(".dragging, .drag-over").forEach((el) => {
    el.classList.remove("dragging", "drag-over");
  });

  if (targetCard) {
    moveItemBetweenDays(
      source.dayIndex,
      source.itemIndex,
      Number(targetCard.dataset.dayIndex),
      Number(targetCard.dataset.itemIndex),
    );
  } else if (targetDropzone) {
    moveItemBetweenDays(
      source.dayIndex,
      source.itemIndex,
      Number(targetDropzone.dataset.dayDropzone),
      null,
    );
  }
});

document.addEventListener("click", (event) => {
  const closeBtn = event.target.closest("[data-close-modal]");
  if (closeBtn) {
    closeModalById(closeBtn.dataset.closeModal);
    return;
  }
  if (event.target.classList?.contains("modal-backdrop")) {
    event.target.hidden = true;
    return;
  }
  const ragTabBtn = event.target.closest("[data-rag-tab]");
  if (ragTabBtn) {
    setRagModalTab(ragTabBtn.dataset.ragTab);
    return;
  }
  const pickerTabBtn = event.target.closest("[data-picker-tab]");
  if (pickerTabBtn) {
    setPickerTab(pickerTabBtn.dataset.pickerTab);
    return;
  }
  const presetBtn = event.target.closest("[data-preset-id]");
  if (presetBtn) {
    loadPresetPlan(presetBtn.dataset.presetId);
    return;
  }
  const delRagBtn = event.target.closest("[data-delete-rag-doc]");
  if (delRagBtn) {
    const docId = delRagBtn.dataset.deleteRagDoc;
    fetch(`/api/rag/docs/${encodeURIComponent(docId)}`, {
      method: "DELETE",
      headers: getAdminTokenHeaders(),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await extractApiErrorMessage(res, "删除失败"));
        return refreshRagDocs();
      })
      .catch((err) => {
        if (ragStatusLine) ragStatusLine.textContent = `删除失败：${err.message}`;
      });
    return;
  }
  const pickSearchBtn = event.target.closest("[data-pick-search-index]");
  if (pickSearchBtn) {
    const poi = latestPoiSearchItems[Number(pickSearchBtn.dataset.pickSearchIndex)];
    if (poi) {
      const targetDayIndex = Number(pickerTargetDay?.value ?? pickerContext.dayIndex ?? 0);
      const dayNum = currentPlanData?.itinerary_days?.[targetDayIndex]?.day || targetDayIndex + 1;
      const item = buildItemFromPoiCandidate(
        poi,
        dayNum,
        String(pickerTargetTime?.value || "").trim(),
        pickerTargetCategory?.value || "",
      );
      commitPickedItem(item);
    }
    return;
  }
  const pickPoolBtn = event.target.closest("[data-pick-pool-group]");
  if (pickPoolBtn && currentPlanData) {
    const group = pickPoolBtn.dataset.pickPoolGroup;
    const idx = Number(pickPoolBtn.dataset.pickPoolIndex);
    const poi = currentPlanData.pois?.[group]?.[idx];
    if (poi) {
      const targetDayIndex = Number(pickerTargetDay?.value ?? pickerContext.dayIndex ?? 0);
      const dayNum = currentPlanData.itinerary_days?.[targetDayIndex]?.day || targetDayIndex + 1;
      const item = buildItemFromPoiCandidate(
        poi,
        dayNum,
        String(pickerTargetTime?.value || "").trim(),
        group === "foods" ? "food" : pickerTargetCategory?.value || "activity",
      );
      commitPickedItem(item);
    }
  }
});

if (ragDocFile) {
  ragDocFile.addEventListener("change", async () => {
    const file = ragDocFile.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (ragDocContent) ragDocContent.value = text;
      if (ragDocTitle && !ragDocTitle.value.trim()) {
        ragDocTitle.value = file.name.replace(/\.(md|markdown|txt)$/i, "");
      }
      if (ragUploadMessage) ragUploadMessage.textContent = `已读入文件：${file.name}（${text.length} 字）`;
    } catch (error) {
      if (ragUploadMessage) ragUploadMessage.textContent = `读取文件失败：${error.message}`;
    }
  });
}

if (ragAdminTokenInput) {
  try {
    ragAdminTokenInput.value = sessionStorage.getItem(adminTokenStorageKey) || "";
  } catch (err) {
    /* ignore */
  }
  ragAdminTokenInput.addEventListener("input", () => {
    try {
      sessionStorage.setItem(adminTokenStorageKey, ragAdminTokenInput.value.trim());
    } catch (err) {
      /* ignore */
    }
  });
}

if (ragUploadForm) {
  ragUploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (ragUploadSubmit) ragUploadSubmit.disabled = true;
    if (ragUploadMessage) ragUploadMessage.textContent = "正在入库并更新索引...";
    try {
      const response = await fetch("/api/rag/docs", {
        method: "POST",
        headers: getAdminTokenHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          title: ragDocTitle.value.trim(),
          city: ragDocCity.value.trim() || "通用",
          tags: ragDocTags.value.trim(),
          content: ragDocContent.value.trim(),
        }),
      });
      if (!response.ok) throw new Error(await extractApiErrorMessage(response, "保存失败"));
      ragUploadForm.reset();
      if (ragDocCity) ragDocCity.value = currentPlanData?.preferences?.destinationCity || "通用";
      if (ragUploadMessage) ragUploadMessage.textContent = "攻略已成功入库！后续规划与检索将自动生效。";
      await refreshRagDocs();
      setRagModalTab("docs");
    } catch (error) {
      if (ragUploadMessage) ragUploadMessage.textContent = `保存失败：${error.message}`;
    } finally {
      if (ragUploadSubmit) ragUploadSubmit.disabled = false;
    }
  });
}

if (ragSearchForm) {
  ragSearchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const query = ragSearchQuery.value.trim();
    if (!query) return;
    ragSearchResults.innerHTML = `<div class="empty-state">检索中...</div>`;
    try {
      const response = await fetch("/api/rag/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          city: ragSearchCity.value.trim(),
          top_k: 5,
        }),
      });
      if (!response.ok) throw new Error(await response.text());
      const data = await response.json();
      const hits = Array.isArray(data.hits) ? data.hits : [];
      if (!hits.length) {
        ragSearchResults.innerHTML = `<div class="empty-state">未召回相关片段，可尝试放宽城市过滤或上传自定义攻略。</div>`;
        return;
      }
      ragSearchResults.innerHTML = hits
        .map(
          (hit) => `
            <article class="rag-ref-card">
              <div class="rag-ref-head">
                <strong>${escapeHtml(hit.title)}${hit.section ? ` · ${escapeHtml(hit.section)}` : ""}</strong>
                <span class="rag-origin-tag ${hit.origin_type === "custom" ? "custom" : "builtin"}">${hit.origin_type === "custom" ? "自定义" : "内置"}</span>
              </div>
              <p>${escapeHtml(hit.content)}</p>
              <div class="rag-ref-foot">
                <span>城市：${escapeHtml(hit.city || "通用")}</span>
                <span>匹配：${escapeHtml((hit.match_reasons || []).join(" · "))}</span>
                <span>模式：${escapeHtml(ragModeLabel(hit.retrieval_mode))} · 分值 ${escapeHtml(hit.score)}</span>
              </div>
            </article>
          `,
        )
        .join("");
    } catch (error) {
      ragSearchResults.innerHTML = `<div class="empty-state">检索失败：${escapeHtml(error.message)}</div>`;
    }
  });
}

if (poiSearchForm) {
  poiSearchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const keyword = poiSearchKeyword.value.trim();
    const city = poiSearchCity.value.trim() || currentPlanData?.preferences?.destinationCity || "深圳";
    if (!keyword) return;
    if (poiSearchSubmit) poiSearchSubmit.disabled = true;
    if (poiSearchStatus) poiSearchStatus.textContent = `正在高德地图中搜索「${city} · ${keyword}」...`;
    try {
      const response = await fetch("/api/poi/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city, keyword, limit: 8 }),
      });
      if (!response.ok) throw new Error(await response.text());
      const data = await response.json();
      const items = Array.isArray(data.items) ? data.items : [];
      if (poiSearchStatus) {
        poiSearchStatus.textContent = items.length
          ? `找到 ${items.length} 个真实高德 POI（来源：${data.source || "amap"}），点击即可加入行程。`
          : "未找到高德 POI，可更换关键词或切到“自由自定义节点”。";
      }
      renderPoiSearchResults(items);
    } catch (error) {
      if (poiSearchStatus) poiSearchStatus.textContent = `搜索失败：${error.message}`;
      renderPoiSearchResults([]);
    } finally {
      if (poiSearchSubmit) poiSearchSubmit.disabled = false;
    }
  });
}

if (customItemForm) {
  customItemForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = customItemTitle.value.trim();
    if (!title) return;
    const category = pickerTargetCategory?.value || "activity";
    const costVal = Math.max(0, Math.round(Number(customItemCost.value) || 0));
    const slotText = String(pickerTargetTime?.value || "").trim();
    const customItem = {
      id: `custom-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      poi_id: "",
      time: slotText || "下午",
      custom_time: Boolean(slotText && !isDefaultTimeSlot(slotText)),
      title,
      location: customItemLocation.value.trim() || title,
      address: customItemAddress.value.trim(),
      transport: customItemTransport.value.trim() || "打车/步行",
      duration: customItemDuration.value.trim() || "1.5 小时",
      detail: customItemDetail.value.trim() || "用户自由添加的自定义日程节点。",
      category,
      rating: null,
      cost: costVal > 0 ? costVal : null,
      cost_estimate: costVal,
      cost_source: costVal > 0 ? "manual_edit" : "free_or_no_ticket_default",
      price_range: { min: costVal, max: costVal, currency: "CNY", unit: "person" },
      price_confidence: "medium",
      cost_note: costVal > 0 ? "用户自定义单人预算。" : "自定义安排，默认 0 元。",
      type: "自定义日程",
      location_point: null,
      location_source: "missing",
      map_label: "",
      map_included: false,
      photo_url: "",
      is_real_place: false,
      place_source: "user_custom",
      validation_note: "用户手动添加的自由安排。",
    };
    commitPickedItem(customItem);
  });
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeModalById("ragModal");
    closeModalById("placePickerModal");
    return;
  }
  const tag = String(event.target?.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag)) return;
  if (!editMode) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    if (event.shiftKey) redoPlanEdit();
    else undoPlanEdit();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
    event.preventDefault();
    redoPlanEdit();
  }
});

tabButtons.forEach((button) => {
  button.addEventListener("click", () => setActiveTab(button.dataset.tab));
});

navLinks.forEach((button) => {
  button.addEventListener("click", () => {
    const target = document.querySelector(`#${button.dataset.scrollTarget}`);
    if (!target) return;
    navLinks.forEach((item) => item.classList.toggle("active", item === button));
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

if (navCollapseButton) {
  navCollapseButton.addEventListener("click", () => {
    setNavCollapsed(!appShell.classList.contains("nav-collapsed"));
  });
}

if (modifyPanel) {
  modifyPanel.addEventListener("toggle", () => {
    appShell.classList.toggle("show-inputs", modifyPanel.open);
  });
}

/* ===========================
 * 分步向导、效率控件、明暗主题与微交互模块
 * =========================== */

const WIZARD_NEXT_LABELS = ["下一步：细调偏好 →", "下一步：交通与住宿 →", ""];

function setWizardStep(stepIndex) {
  const total = wizardPanes.length || 3;
  currentWizardStep = Math.max(0, Math.min(Number(stepIndex) || 0, total - 1));
  wizardPanes.forEach((pane, idx) => {
    pane.classList.toggle("is-active", idx === currentWizardStep);
  });
  wizardStepTabs.forEach((tab, idx) => {
    const active = idx === currentWizardStep;
    tab.classList.toggle("is-active", active);
    tab.classList.toggle("is-completed", idx < currentWizardStep);
    tab.setAttribute("aria-selected", String(active));
  });
  if (wizardStepNum) wizardStepNum.textContent = String(currentWizardStep + 1);
  if (wizardProgressFill) {
    wizardProgressFill.style.width = `${((currentWizardStep + 1) / total) * 100}%`;
  }
  if (wizardPrevBtn) wizardPrevBtn.hidden = currentWizardStep === 0;
  if (wizardNextBtn) {
    wizardNextBtn.hidden = currentWizardStep >= total - 1;
    if (WIZARD_NEXT_LABELS[currentWizardStep]) {
      wizardNextBtn.textContent = WIZARD_NEXT_LABELS[currentWizardStep];
    }
  }
}

function updateWizardHints() {
  const dateVal = document.querySelector("#travelDate")?.value;
  if (dateHintBadge && dateVal) {
    const parts = dateVal.split("-").map(Number);
    if (parts.length === 3) {
      const target = new Date(parts[0], parts[1] - 1, parts[2]);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diffDays = Math.round((target - today) / 86400000);
      const weekNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
      const week = weekNames[target.getDay()] || "";
      let rel = dateVal;
      if (diffDays === 0) rel = "今天出发";
      else if (diffDays === 1) rel = "明天出发";
      else if (diffDays === 2) rel = "后天出发";
      else if (diffDays > 2 && diffDays <= 60) rel = `${diffDays} 天后`;
      dateHintBadge.textContent = `${rel} · ${week}`;
    }
  }

  const budgetVal = Number(document.querySelector("#budget")?.value || 0);
  const daysVal = Math.max(1, Number(document.querySelector("#days")?.value || 1));
  const travelersVal = Math.max(1, Number(document.querySelector("#travelers")?.value || 1));
  if (budgetPerDayHint) {
    if (budgetVal > 0) {
      const perPersonDay = Math.round(budgetVal / daysVal / travelersVal);
      budgetPerDayHint.textContent = `日均约 ¥${perPersonDay.toLocaleString("zh-CN")} / 人`;
    } else {
      budgetPerDayHint.textContent = "按需灵活估算";
    }
  }
  document.querySelectorAll("[data-budget-preset]").forEach((btn) => {
    btn.classList.toggle("is-selected", Number(btn.dataset.budgetPreset) === budgetVal);
  });
}

wizardStepTabs.forEach((tab) => {
  tab.addEventListener("click", () => setWizardStep(Number(tab.dataset.wizardStep)));
});

if (wizardPrevBtn) {
  wizardPrevBtn.addEventListener("click", () => setWizardStep(currentWizardStep - 1));
}
if (wizardNextBtn) {
  wizardNextBtn.addEventListener("click", () => setWizardStep(currentWizardStep + 1));
}

if (swapCitiesButton) {
  swapCitiesButton.addEventListener("click", () => {
    const originInput = document.querySelector("#originCity");
    const destInput = document.querySelector("#destinationCity");
    if (!originInput || !destInput) return;
    const tmp = originInput.value;
    originInput.value = destInput.value;
    destInput.value = tmp;
    swapCitiesButton.classList.add("is-swapping");
    setTimeout(() => swapCitiesButton.classList.remove("is-swapping"), 360);
    updateSelectionSummary();
  });
}

if (tripForm) {
  tripForm.addEventListener("input", updateWizardHints);
  tripForm.addEventListener("change", updateWizardHints);
  tripForm.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      tripForm.requestSubmit();
    }
  });
}

// 全局点击委托：效率胶囊、恢复上次行程、水波纹点击动效
document.addEventListener("click", (event) => {
  const restoreBtn = event.target.closest('[data-session-action="restore-plan"]');
  if (restoreBtn && currentPlanData) {
    renderCurrentPlanFromState();
    return;
  }

  const quickCityBtn = event.target.closest("[data-quick-city]");
  if (quickCityBtn) {
    const destInput = document.querySelector("#destinationCity");
    if (destInput) {
      destInput.value = quickCityBtn.dataset.quickCity;
      updateSelectionSummary();
      updateWizardHints();
    }
    return;
  }

  const stepperBtn = event.target.closest("[data-step-target]");
  if (stepperBtn) {
    const input = document.getElementById(stepperBtn.dataset.stepTarget);
    if (input) {
      const delta = Number(stepperBtn.dataset.stepDelta || 0);
      const min = Number(input.min || 1);
      const max = Number(input.max || 99);
      const next = Math.max(min, Math.min(max, (Number(input.value) || min) + delta));
      input.value = String(next);
      updateSelectionSummary();
      updateWizardHints();
    }
    return;
  }

  const budgetBtn = event.target.closest("[data-budget-preset]");
  if (budgetBtn) {
    const budgetInput = document.querySelector("#budget");
    if (budgetInput) {
      budgetInput.value = budgetBtn.dataset.budgetPreset;
      updateSelectionSummary();
      updateWizardHints();
    }
    return;
  }

  const chipBtn = event.target.closest("[data-freetext-chip]");
  if (chipBtn) {
    const area = document.querySelector("#freeText");
    const phrase = chipBtn.dataset.freetextChip || "";
    if (area && phrase) {
      const cur = area.value.trim();
      if (!cur.includes(phrase)) {
        area.value = cur ? `${cur}；${phrase}` : phrase;
        chipBtn.classList.add("is-selected");
      }
      updateSelectionSummary();
    }
    return;
  }

  // 点击水波纹特效
  const rippleHost = event.target.closest(
    ".primary-button, .ghost-button, .wizard-step-tab, .preset-card, .tab-button, .nav-link, .prompt-chip",
  );
  if (
    rippleHost &&
    !rippleHost.disabled &&
    !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  ) {
    const rect = rippleHost.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const size = Math.max(rect.width, rect.height);
      const span = document.createElement("span");
      span.className = "tm-ripple";
      span.style.width = `${size}px`;
      span.style.height = `${size}px`;
      span.style.left = `${(event.clientX || rect.left + rect.width / 2) - rect.left - size / 2}px`;
      span.style.top = `${(event.clientY || rect.top + rect.height / 2) - rect.top - size / 2}px`;
      rippleHost.appendChild(span);
      setTimeout(() => span.remove(), 620);
    }
  }
});

// 明暗主题切换
if (themeToggleButton) {
  themeToggleButton.addEventListener("click", () => {
    const applyTheme = () => {
      const root = document.documentElement;
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem(themeStorageKey, next);
      } catch (err) {
        /* ignore */
      }
    };
    if (window.LucianMotion && typeof window.LucianMotion.toggleThemeWithReveal === "function") {
      window.LucianMotion.toggleThemeWithReveal(themeToggleButton, applyTheme);
    } else {
      applyTheme();
    }
  });
}

// 品牌点击与修改条件返回首页向导
if (brandHomeTrigger) {
  brandHomeTrigger.addEventListener("click", () => {
    if (currentPlanData) renderSavedHomeState();
  });
}
if (reopenWizardButton) {
  reopenWizardButton.addEventListener("click", () => {
    renderSavedHomeState();
  });
}

// 右侧常驻追问侧栏与移动端抽屉联动
try {
  followupCollapsed = localStorage.getItem(followupCollapsedKey) === "1";
} catch (err) {
  followupCollapsed = false;
}

if (collapseFollowupButton) {
  collapseFollowupButton.addEventListener("click", () => {
    if (window.innerWidth <= 1180) {
      appShell?.classList.remove("mobile-followup-open");
    } else {
      followupCollapsed = true;
      try {
        localStorage.setItem(followupCollapsedKey, "1");
      } catch (err) {
        /* ignore */
      }
    }
    syncFollowupVisibility();
  });
}

if (floatingFollowupBtn) {
  floatingFollowupBtn.addEventListener("click", () => {
    if (window.innerWidth <= 1180) {
      appShell?.classList.add("mobile-followup-open");
    } else {
      followupCollapsed = false;
      try {
        localStorage.setItem(followupCollapsedKey, "0");
      } catch (err) {
        /* ignore */
      }
    }
    syncFollowupVisibility();
    setTimeout(() => followupInput?.focus(), 120);
  });
}

if (followupBackdrop) {
  followupBackdrop.addEventListener("click", () => {
    appShell?.classList.remove("mobile-followup-open");
    syncFollowupVisibility();
  });
}

window.addEventListener("resize", syncFollowupVisibility);

setupDefaultDate();
setWizardStep(0);
updateSelectionSummary();
updateWizardHints();
if (!restoreSessionSnapshot()) {
  renderEmptyResult();
}
if (toolList && !toolList.closest("[hidden]")) loadTools();
refreshQuotaStatus();
restoreActiveTask();
