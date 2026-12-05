// TravelMind · RAG 攻略知识库弹窗与地点选择/自定义节点弹窗
function setRagModalTab(tabName) {
  document.querySelectorAll("[data-rag-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ragTab === tabName);
  });
  const panels = {
    docs: document.querySelector("#ragTabDocs"),
    upload: document.querySelector("#ragTabUpload"),
    search: document.querySelector("#ragTabSearch"),
  };
  Object.entries(panels).forEach(([key, panel]) => {
    if (panel) panel.hidden = key !== tabName;
  });
}

async function refreshRagDocs() {
  if (!ragDocList) return;
  try {
    const response = await fetch("/api/rag/docs");
    if (!response.ok) throw new Error(await response.text());
    const data = await response.json();
    const modeText = ragModeLabel(data.retrieval_mode);
    if (ragStatusLine) {
      ragStatusLine.textContent = `当前模式：${modeText} · 共 ${data.total_docs || 0} 篇攻略 / ${data.total_chunks || 0} 个语义分块`;
    }
    const docs = Array.isArray(data.documents) ? data.documents : [];
    if (!docs.length) {
      ragDocList.innerHTML = `<div class="empty-state">知识库暂无攻略，切换到“上传/新建攻略”即可添加。</div>`;
      return;
    }
    ragDocList.innerHTML = docs
      .map(
        (doc) => `
          <article class="rag-doc-item">
            <div class="rag-doc-head">
              <div>
                <strong>${escapeHtml(doc.title)}</strong>
                <span class="rag-origin-tag ${doc.origin_type === "custom" ? "custom" : "builtin"}">${doc.origin_type === "custom" ? "自定义" : "内置"}</span>
                <span class="rag-city-tag">${escapeHtml(doc.city || "通用")}</span>
              </div>
              ${
                doc.origin_type === "custom"
                  ? `<button type="button" class="mini-action-btn danger" data-delete-rag-doc="${escapeHtml(doc.doc_id)}">删除</button>`
                  : `<span class="rag-meta-muted">${escapeHtml(doc.chunk_count)} 块</span>`
              }
            </div>
            <p>${escapeHtml(doc.preview || "")}</p>
            <div class="rag-ref-foot">
              <span>分类：${escapeHtml(doc.category || "攻略")}</span>
              <span>标签：${escapeHtml((doc.tags || []).join(" / ") || "无")}</span>
              <span>更新：${escapeHtml(doc.updated_at || "-")}</span>
            </div>
          </article>
        `,
      )
      .join("");
  } catch (error) {
    if (ragStatusLine) ragStatusLine.textContent = "加载知识库失败";
    ragDocList.innerHTML = `<div class="empty-state">加载失败：${escapeHtml(error.message)}</div>`;
  }
}

function openRagModal(defaultTab = "docs") {
  if (!ragModal) return;
  ragModal.hidden = false;
  setRagModalTab(defaultTab);
  const currentCity = currentPlanData?.preferences?.destinationCity || document.querySelector("#destinationCity")?.value || "";
  if (ragSearchCity && !ragSearchCity.value && currentCity) ragSearchCity.value = currentCity;
  if (ragDocCity && ragDocCity.value === "通用" && currentCity) ragDocCity.value = currentCity;
  if (ragUploadMessage) ragUploadMessage.textContent = "";
  refreshRagDocs();
}

function closeModalById(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.hidden = true;
}

function setPickerTab(tabName) {
  document.querySelectorAll("[data-picker-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pickerTab === tabName);
  });
  const amapPanel = document.querySelector("#pickerTabAmap");
  const customPanel = document.querySelector("#pickerTabCustom");
  if (amapPanel) amapPanel.hidden = tabName !== "amap";
  if (customPanel) customPanel.hidden = tabName !== "custom";
}

function renderPickerExistingPool() {
  if (!pickerExistingPool || !currentPlanData) return;
  const usedIds = new Set(
    (currentPlanData.itinerary_days || [])
      .flatMap((day) => day.items || [])
      .map((item) => item.poi_id)
      .filter(Boolean),
  );
  const attractions = (currentPlanData.pois?.attractions || []).map((item, idx) => ({
    ...item,
    _poolGroup: "attractions",
    _poolIdx: idx,
    _poolCat: "activity",
  }));
  const foods = (currentPlanData.pois?.foods || []).map((item, idx) => ({
    ...item,
    _poolGroup: "foods",
    _poolIdx: idx,
    _poolCat: "food",
  }));
  const all = [...attractions, ...foods];
  if (!all.length) {
    pickerExistingPool.innerHTML = `<div class="empty-state">当前规划暂无内置候选池，请在上方搜索高德地点或切换到“自由自定义节点”。</div>`;
    return;
  }
  const btnText = pickerContext.mode === "replace" ? "替换为此地点" : "+ 加入行程";
  pickerExistingPool.innerHTML = all
    .slice(0, 16)
    .map(
      (item) => `
        <div class="picker-poi-row">
          <div>
            <strong>${escapeHtml(item.name)}${usedIds.has(item.id) ? ` <em class="used-flag">已在行程中</em>` : ""}</strong>
            <span>${escapeHtml(item.address || item.description || "")}</span>
            <small>${escapeHtml(item._poolCat === "food" ? "美食" : "景点")} · ${renderPoiMeta(item)}</small>
          </div>
          <button type="button" class="mini-action-btn" data-pick-pool-group="${escapeHtml(item._poolGroup)}" data-pick-pool-index="${item._poolIdx}">${btnText}</button>
        </div>
      `,
    )
    .join("");
}

function renderPoiSearchResults(items) {
  latestPoiSearchItems = Array.isArray(items) ? items : [];
  if (!poiSearchResults) return;
  if (!latestPoiSearchItems.length) {
    poiSearchResults.innerHTML = `<div class="empty-state">没有检索到匹配的高德地点，可换个关键词或切换到“自由自定义节点”。</div>`;
    return;
  }
  const btnText = pickerContext.mode === "replace" ? "替换为此地点" : "+ 加入行程";
  poiSearchResults.innerHTML = latestPoiSearchItems
    .map(
      (item, index) => `
        <div class="picker-poi-row">
          <div>
            <strong>${escapeHtml(item.name || "未命名")}</strong>
            <span>${escapeHtml(item.address || item.description || "")}</span>
            <small>${renderPoiMeta(item)}</small>
          </div>
          <button type="button" class="mini-action-btn" data-pick-search-index="${index}">${btnText}</button>
        </div>
      `,
    )
    .join("");
}

function openPlacePickerModal(options = {}) {
  if (!placePickerModal || !currentPlanData) return;
  const days = currentPlanData.itinerary_days || [];
  pickerContext = {
    mode: options.mode === "replace" ? "replace" : "add",
    dayIndex: Math.max(0, Math.min(Number(options.dayIndex || 0), Math.max(days.length - 1, 0))),
    itemIndex: options.itemIndex ?? null,
  };
  if (placePickerTitle) {
    placePickerTitle.textContent =
      pickerContext.mode === "replace" ? "替换当前行程节点" : "添加新地点或自定义活动";
  }
  if (placePickerSub) {
    placePickerSub.textContent =
      pickerContext.mode === "replace"
        ? "从高德实时搜索、候选池或自定义内容中选一项，原地替换当前节点。"
        : "支持实时搜索高德 POI 景点/餐厅并附带坐标，也支持完全自由填写自定义日程。";
  }
  if (pickerTargetDay) {
    pickerTargetDay.innerHTML = days
      .map((day, idx) => `<option value="${idx}" ${idx === pickerContext.dayIndex ? "selected" : ""}>第 ${day.day} 天（${escapeHtml(day.theme || "")}）</option>`)
      .join("");
    pickerTargetDay.disabled = pickerContext.mode === "replace";
  }

  const existingItem =
    pickerContext.mode === "replace" && pickerContext.itemIndex !== null
      ? days[pickerContext.dayIndex]?.items?.[pickerContext.itemIndex]
      : null;

  if (pickerTargetCategory) pickerTargetCategory.value = existingItem?.category || "activity";
  if (pickerTargetTime) pickerTargetTime.value = existingItem?.time || "";
  if (poiSearchCity) poiSearchCity.value = currentPlanData.preferences?.destinationCity || "";
  if (poiSearchKeyword) poiSearchKeyword.value = "";
  if (poiSearchStatus) poiSearchStatus.textContent = "";
  if (poiSearchResults) poiSearchResults.innerHTML = "";
  if (customItemForm) customItemForm.reset();

  setPickerTab("amap");
  renderPickerExistingPool();
  placePickerModal.hidden = false;
}

function commitPickedItem(newItem) {
  if (!currentPlanData) return;
  const targetDayIndex = Number(pickerTargetDay?.value ?? pickerContext.dayIndex ?? 0);
  const day = currentPlanData.itinerary_days?.[targetDayIndex];
  if (!day) return;
  day.items = day.items || [];

  pushUndoSnapshot();
  const isReplace =
    pickerContext.mode === "replace" && pickerContext.itemIndex !== null && day.items[pickerContext.itemIndex];
  let affectedItemIndex = day.items.length;
  if (isReplace) {
    const oldItem = day.items[pickerContext.itemIndex];
    const customTime = String(pickerTargetTime?.value || "").trim();
    newItem.time = customTime || oldItem.time || timeSlotForIndex(pickerContext.itemIndex);
    newItem.custom_time = !isDefaultTimeSlot(newItem.time);
    day.items.splice(pickerContext.itemIndex, 1, newItem);
    affectedItemIndex = pickerContext.itemIndex;
  } else {
    const customTime = String(pickerTargetTime?.value || "").trim();
    newItem.time = customTime || timeSlotForIndex(day.items.length);
    newItem.custom_time = Boolean(customTime && !isDefaultTimeSlot(customTime));
    day.items.push(newItem);
    affectedItemIndex = day.items.length - 1;
  }

  editingCardKey = null;
  closeModalById("placePickerModal");
  finalizeManualPlanMutation({
    feedback: {
      type: isReplace ? "updated" : "added",
      dayIndex: targetDayIndex,
      itemIndex: affectedItemIndex,
      scrollIntoView: !isReplace,
      toast: isReplace ? "已替换当前行程节点" : `已添加到第 ${day.day} 天行程`,
    },
  });
}
