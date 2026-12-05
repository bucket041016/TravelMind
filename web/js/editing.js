// TravelMind · 行程手动编辑、拖拽排序、预算重算、选中动效与导出
function combinedClientSource(items) {
  if (items.some((item) => item.cost_source === "manual_edit")) return "manual_edit";
  if (items.some((item) => item.cost_source === "amap_cost")) return "amap_cost";
  if (items.some((item) => item.cost_source === "amap_route")) return "amap_route";
  if (items.some((item) => item.cost_source === "ai_price_range")) return "ai_price_range";
  if (items.some((item) => ["category_rule", "rule_fallback"].includes(item.cost_source))) return "category_rule";
  if (items.some((item) => item.cost_source === "free_or_no_ticket_default")) return "free_or_no_ticket_default";
  return "unknown_price";
}

function combinedClientSegmentSource(segments) {
  if (segments.some((segment) => segment.source === "amap_route")) return "amap_route";
  if (segments.some((segment) => ["category_rule", "rule_fallback"].includes(segment.source))) return "category_rule";
  return "unknown_price";
}

function estimateClientIntercityCost(data, mode) {
  const travelers = Math.max(1, Number(data.preferences?.travelers || 1));
  const distance = Number(data.preferences?.estimatedDistanceKm || 180);
  const option = (data.intercity_transport?.options || []).find((item) => item.mode === mode);
  const text = `${option?.price || ""} ${option?.summary || ""}`;
  if (mode === "driving") {
    const tollMatch = text.match(/过路费约\s*([0-9.]+)\s*元/);
    if (tollMatch) return { total: Math.round(Number(tollMatch[1]) * 2), source: "amap_route" };
    return { total: Math.round(distance * 1.2), source: "rule_fallback" };
  }
  if (mode === "rail") {
    const rangeMatch = text.match(/([0-9.]+)\s*[~\-～]\s*([0-9.]+)\s*元/);
    if (rangeMatch) {
      const avg = (Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2;
      return { total: Math.round(avg * 2 * travelers), source: "rule_fallback" };
    }
    return { total: Math.round(distance * 0.6 * 2 * travelers), source: "rule_fallback" };
  }
  if (mode === "flight") {
    const oneWay = Math.max(450, Math.min(1800, distance * 0.45));
    return { total: Math.round(oneWay * 2 * travelers), source: "rule_fallback" };
  }
  return { total: Number(data.budget?.breakdown?.intercity_transport || 160 * travelers), source: "rule_fallback" };
}

function getSelectedHotelCandidate(data) {
  const candidates = data?.hotels?.candidates || [];
  if (!candidates.length) return null;
  const selectedId = data?.hotels?.selected_id;
  if (selectedId) {
    const found = candidates.find((item) => item.id === selectedId);
    if (found) return found;
  }
  return candidates[0];
}

function recalculateBudgetAfterEdit(data, options = {}) {
  const budget = data.budget || {};
  const breakdown = { ...(budget.breakdown || {}) };
  const sources = { ...(budget.sources || {}) };
  const travelers = Math.max(1, Number(data.preferences?.travelers || 1));
  const days = data.itinerary_days || [];
  const dayCount = Math.max(1, days.length);
  const nights = Math.max(dayCount - 1, 1);
  const rooms = Math.max(1, Math.floor((travelers + 1) / 2));

  if (options.recalcHotel || data.hotels?.selected_id) {
    const selectedHotel = getSelectedHotelCandidate(data);
    const hotelUnit =
      positiveAmount(selectedHotel?.cost) ||
      positiveAmount(selectedHotel?.cost_estimate) ||
      hotelReferencePrice(data.preferences?.hotelLevel);
    breakdown.hotel = Math.round(hotelUnit * nights * rooms);
    sources.hotel = selectedHotel?.cost_source || "category_rule";
  }

  if (options.recalcIntercity) {
    const intercity = estimateClientIntercityCost(data, data.intercity_transport?.recommended);
    breakdown.intercity_transport = intercity.total;
    sources.intercity_transport = intercity.source;
  }

  const allItems = days.flatMap((day) => day.items || []);
  const foodItems = allItems.filter((item) => item.category === "food");
  const activityItems = allItems.filter((item) => item.category === "activity");
  const foodTotal = foodItems.reduce((sum, item) => sum + (Number(item.cost_estimate) || 0) * travelers, 0);
  const activityTotal = activityItems.reduce((sum, item) => sum + (Number(item.cost_estimate) || 0) * travelers, 0);
  const segments = data.local_transport?.segments || [];
  let movementCount = segments.length;
  let localTotal = 0;
  if (segments.length) {
    localTotal = segments.reduce((sum, segment) => {
      const amount = Number(segment.cost_estimate) || 0;
      return sum + (segment.cost_unit === "party" ? amount : amount * travelers);
    }, 0);
  } else {
    movementCount = days.reduce((sum, day) => {
      const movableItems = (day.items || []).filter(
        (item) => ["activity", "food", "hotel"].includes(item.category) && !["planning_note", "transport_note"].includes(item.place_source),
      );
      return sum + Math.max(0, movableItems.length - 1);
    }, 0);
    const modes = new Set(data.local_transport?.recommended_modes || []);
    let unit = 0;
    if (modes.has("taxi") && modes.has("transit")) unit = 22;
    else if (modes.has("taxi")) unit = 45;
    else if (modes.has("transit")) unit = 7;
    else if (modes.has("driving")) unit = 28;
    else if (modes.has("bicycling")) unit = 5;
    const dailyBuffer = modes.has("taxi") || modes.has("transit") ? 12 : 0;
    localTotal = (movementCount * unit + days.length * dailyBuffer) * travelers;
  }
  breakdown.food = Math.round(foodTotal);
  breakdown.tickets = Math.round(activityTotal);
  breakdown.local_transport = Math.round(localTotal);
  sources.food = combinedClientSource(foodItems);
  sources.tickets = combinedClientSource(activityItems);
  sources.local_transport = segments.length ? combinedClientSegmentSource(segments) : "category_rule";
  const total = Object.values(breakdown).reduce(
    (sum, value) => sum + (Number.isFinite(Number(value)) ? Number(value) : 0),
    0,
  );
  const target = budget.target ?? data.preferences?.budget ?? null;
  data.budget = {
    ...budget,
    total,
    target,
    breakdown,
    sources,
    verdict: target ? (total <= target ? "within_budget" : "over_budget") : "unknown",
    advice: target
      ? `预计总花费约 ${total} 元，${total <= target ? "低于" : "高于"}预算 ${target} 元。`
      : "已按当前手动调整后的每日活动重新估算活动项。",
    basis: [
      ...(budget.basis || []).filter((item) => !String(item).includes("手动调整")),
      `手动调整后，按 ${dayCount} 天（${nights} 晚住宿）、${foodItems.length} 个餐饮项目、${activityItems.length} 个活动项目、约 ${movementCount} 次市内移动重新估算；活动缺少可靠门票价时按无门票/免费项目默认 0 元，仍需核实。`,
    ],
  };
  budgetAdjusted = true;
}

function renumberItineraryDays(data) {
  const days = data?.itinerary_days || [];
  const startDateRaw = String(data?.preferences?.startDate || "").trim();
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(startDateRaw) ? new Date(`${startDateRaw}T00:00:00`) : null;
  days.forEach((day, index) => {
    day.day = index + 1;
    if (baseDate && !Number.isNaN(baseDate.getTime())) {
      const nextDate = new Date(baseDate.getTime());
      nextDate.setDate(baseDate.getDate() + index);
      day.date = toDateInputValue(nextDate);
    }
  });
  if (data?.preferences) {
    data.preferences.days = days.length;
  }
}

function animatePlanMutationFeedback(feedback) {
  if (!feedback || !planResult) return;
  const flashElement = (el, className, shouldScroll = false) => {
    if (!el) return;
    el.classList.remove("is-just-added", "is-just-dropped", "is-just-updated", "is-just-selected");
    void el.offsetWidth;
    el.classList.add(className);
    if (shouldScroll) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    setTimeout(() => el.classList.remove(className), 1300);
  };

  requestAnimationFrame(() => {
    if (feedback.type === "added" || feedback.type === "dropped" || feedback.type === "updated") {
      const selector = `.activity-card[data-day-index="${feedback.dayIndex}"][data-item-index="${feedback.itemIndex}"]`;
      const cls =
        feedback.type === "added"
          ? "is-just-added"
          : feedback.type === "dropped"
            ? "is-just-dropped"
            : "is-just-updated";
      flashElement(planResult.querySelector(selector), cls, Boolean(feedback.scrollIntoView));
    } else if (feedback.type === "day-added") {
      const dayEl = planResult.querySelector(`.day-card[data-day-card="${feedback.dayIndex}"]`);
      flashElement(dayEl, "is-just-added", Boolean(feedback.scrollIntoView));
    } else if (feedback.type === "hotel") {
      const hotelDetails = planResult.querySelector("#hotelSection .hotel-candidates-details");
      if (hotelDetails && feedback.keepDetailsOpen) {
        hotelDetails.open = true;
      }
      const featuredEl = planResult.querySelector("#hotelSection .hotel-featured");
      const hotelEl = planResult.querySelector("#hotelSection .selected-card");
      const budgetEl = planResult.querySelector("#budgetSection .signal-money");
      flashElement(featuredEl, "is-just-selected", false);
      flashElement(hotelEl, "is-just-selected", false);
      if (budgetEl) flashElement(budgetEl, "is-value-pulsed", false);
    } else if (feedback.type === "route") {
      const routeEl = planResult.querySelector("#routeOptionsSection .route-card.selected");
      const budgetEl = planResult.querySelector("#budgetSection .signal-money");
      flashElement(routeEl, "is-just-selected", false);
      if (budgetEl) flashElement(budgetEl, "is-value-pulsed", false);
    }
  });
}

function finalizeManualPlanMutation(options = {}) {
  if (!currentPlanData) return;
  if (!options.skipRebuild) {
    renumberItineraryDays(currentPlanData);
    (currentPlanData.itinerary_days || []).forEach((day) => {
      normalizeDayItemTimes(day, { force: Boolean(options.forceTimes) });
    });
    rebuildClientMap(currentPlanData);
    rebuildClientLocalTransport(currentPlanData);
    recalculateBudgetAfterEdit(currentPlanData, {
      recalcHotel: Boolean(options.recalcHotel),
      recalcIntercity: Boolean(options.recalcIntercity),
    });
  }
  currentMarkdown = buildMarkdownFromPlan(currentPlanData);
  renderMarkdownResult(currentMarkdown);
  renderPlanResult(currentPlanData, { preserveScroll: true });
  saveSessionSnapshot();
  if (options.feedback) {
    animatePlanMutationFeedback(options.feedback);
  }
}

function buildItemFromPoiCandidate(poi, dayNumber, slotText, categoryOverride = "") {
  const category =
    categoryOverride ||
    (poi._candidate_category === "food" || /餐|美食|菜|火锅|早茶|面|小吃/.test(String(poi.type || ""))
      ? "food"
      : "activity");
  const isFood = category === "food";
  const cost = positiveAmount(poi.cost) || positiveAmount(poi.cost_estimate) || (isFood ? 80 : 0);
  const costSource =
    poi.cost_source ||
    (positiveAmount(poi.cost)
      ? "amap_cost"
      : isFood
        ? "category_rule"
        : "free_or_no_ticket_default");
  const isCustomSlot = Boolean(slotText && !isDefaultTimeSlot(slotText));
  return {
    id: `manual-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    poi_id: poi.id || "",
    time: slotText || "下午",
    custom_time: isCustomSlot,
    title: `${poi.name || "自选地点"}${isFood ? "用餐" : "游览"}`,
    location: poi.name || "",
    address: poi.address || "",
    transport: "打车/公共交通/步行",
    duration: isFood ? "1-1.5 小时" : "1.5-2.5 小时",
    detail: poi.description || "用户自由添加到行程的高德真实 POI。",
    category,
    rating: poi.rating || null,
    cost: positiveAmount(poi.cost),
    cost_estimate: cost,
    cost_source: costSource,
    price_range: poi.price_range || (cost ? { min: cost, max: cost, currency: "CNY", unit: "person" } : { min: 0, max: 0, currency: "CNY", unit: "person" }),
    price_confidence: poi.price_confidence || (costSource === "amap_cost" ? "high" : "low"),
    cost_note: poi.cost_note || (isFood ? "按餐厅参考估算，以现场为准。" : "未获取门票价，默认 0 元，出行前请核实。"),
    type: poi.type || "",
    location_point: normalizeClientPoint(poi.location || poi.location_point),
    location_source: normalizeClientPoint(poi.location || poi.location_point) ? "amap_poi" : "missing",
    map_label: "",
    map_included: false,
    photo_url: poi.photo_url || "",
    is_real_place: Boolean(poi.name && (poi.location || poi.location_point || poi.address)),
    place_source: poi.place_source || "amap_poi",
    validation_note: "用户手动加入的高德候选地点。",
    knowledge_detail: poi.knowledge_detail || "",
  };
}

function addNewItineraryDay() {
  if (!currentPlanData) return;
  pushUndoSnapshot();
  if (!Array.isArray(currentPlanData.itinerary_days)) currentPlanData.itinerary_days = [];
  const nextNumber = currentPlanData.itinerary_days.length + 1;
  currentPlanData.itinerary_days.push({
    day: nextNumber,
    date: "",
    theme: `${currentPlanData.preferences?.destinationCity || "目的地"}自由探索日`,
    weather_note: "",
    items: [],
  });
  editingCardKey = null;
  finalizeManualPlanMutation({
    recalcHotel: true,
    feedback: {
      type: "day-added",
      dayIndex: nextNumber - 1,
      scrollIntoView: true,
      toast: `已新增第 ${nextNumber} 天行程`,
    },
  });
}

function deleteItineraryDay(dayIndex) {
  if (!currentPlanData) return;
  const days = currentPlanData.itinerary_days || [];
  if (days.length <= 1 || dayIndex < 0 || dayIndex >= days.length) return;
  pushUndoSnapshot();
  days.splice(dayIndex, 1);
  editingCardKey = null;
  finalizeManualPlanMutation({
    recalcHotel: true,
    feedback: { toast: `已删除第 ${dayIndex + 1} 天行程`, toastType: "info" },
  });
}

function moveItemBetweenDays(fromDayIndex, fromItemIndex, toDayIndex, toItemIndex = null) {
  if (!currentPlanData) return;
  const days = currentPlanData.itinerary_days || [];
  const sourceDay = days[fromDayIndex];
  const targetDay = days[toDayIndex];
  if (!sourceDay || !targetDay || !Array.isArray(sourceDay.items) || !Array.isArray(targetDay.items)) return;
  if (fromItemIndex < 0 || fromItemIndex >= sourceDay.items.length) return;
  if (fromDayIndex === toDayIndex && (toItemIndex === fromItemIndex || toItemIndex === null)) return;

  pushUndoSnapshot();
  const [moved] = sourceDay.items.splice(fromItemIndex, 1);
  let insertAt = toItemIndex === null ? targetDay.items.length : Number(toItemIndex);
  if (fromDayIndex === toDayIndex && fromItemIndex < insertAt) {
    insertAt = Math.max(0, insertAt - 1);
  }
  insertAt = Math.max(0, Math.min(insertAt, targetDay.items.length));
  targetDay.items.splice(insertAt, 0, moved);
  rememberLearnedHints(["不去太远景点"]);
  editingCardKey = null;
  finalizeManualPlanMutation({
    feedback: {
      type: "dropped",
      dayIndex: toDayIndex,
      itemIndex: insertAt,
      toast: fromDayIndex === toDayIndex ? "已调整行程顺序" : `已移动到第 ${toDayIndex + 1} 天`,
    },
  });
}

function saveInlineItemEdit(form) {
  if (!currentPlanData) return;
  const [dayIdxStr, itemIdxStr] = String(form.dataset.inlineEditForm || "").split(":");
  const dayIndex = Number(dayIdxStr);
  const itemIndex = Number(itemIdxStr);
  const item = currentPlanData.itinerary_days?.[dayIndex]?.items?.[itemIndex];
  if (!item) return;

  const formData = new FormData(form);
  const nextTitle = String(formData.get("title") || "").trim();
  if (!nextTitle) return;

  pushUndoSnapshot();
  const nextTime = String(formData.get("time") || "").trim() || timeSlotForIndex(itemIndex);
  const nextCategory = String(formData.get("category") || item.category || "activity");
  const nextLocation = String(formData.get("location") || "").trim();
  const nextAddress = String(formData.get("address") || "").trim();
  const nextTransport = String(formData.get("transport") || "").trim();
  const nextDuration = String(formData.get("duration") || "").trim();
  const nextDetail = String(formData.get("detail") || "").trim();
  const rawCost = Number(formData.get("cost_estimate"));
  const nextCost = Number.isFinite(rawCost) && rawCost >= 0 ? Math.round(rawCost) : 0;

  item.time = nextTime;
  item.custom_time = !isDefaultTimeSlot(nextTime);
  item.category = nextCategory;
  item.title = nextTitle;
  item.location = nextLocation;
  item.address = nextAddress;
  item.transport = nextTransport;
  item.duration = nextDuration;
  item.detail = nextDetail;

  if (nextCost !== Number(item.cost_estimate || 0)) {
    item.cost_estimate = nextCost;
    item.cost = nextCost;
    item.cost_source = "manual_edit";
    item.price_range = { min: nextCost, max: nextCost, currency: "CNY", unit: "person" };
    item.cost_note = "用户手动编辑的预算单价。";
  }

  editingCardKey = null;
  finalizeManualPlanMutation({
    feedback: {
      type: "updated",
      dayIndex,
      itemIndex,
      toast: "已保存行程修改",
    },
  });
}

function selectHotelCandidate(index) {
  if (!currentPlanData) return;
  const candidates = currentPlanData.hotels?.candidates || [];
  const chosen = candidates[index];
  if (!chosen) return;
  pushUndoSnapshot();
  currentPlanData.hotels.selected_id = chosen.id || `hotel-${index}`;
  const nearby = hotelNearbyLabel(chosen);
  currentPlanData.hotels.area_recommendation = `已选入住：${chosen.name}（${nearby}），便于行程衔接与返程。`;

  const firstDayItems = currentPlanData.itinerary_days?.[0]?.items || [];
  const hotelItem = firstDayItems.find((item) => item.place_source === "hotel_poi" || item.category === "hotel");
  const hotelDetailsWasOpen = Boolean(
    planResult.querySelector("#hotelSection .hotel-candidates-details")?.open,
  );
  if (hotelItem) {
    hotelItem.title = `抵达后前往住宿：${chosen.name}`;
    hotelItem.location = chosen.name;
    hotelItem.address = chosen.address || "";
    hotelItem.poi_id = chosen.id || "";
    hotelItem.photo_url = chosen.photo_url || hotelItem.photo_url || "";
    hotelItem.location_point = normalizeClientPoint(chosen.location) || hotelItem.location_point;
    hotelItem.validation_note = "已按用户选定的入住酒店同步更新。";
  }
  finalizeManualPlanMutation({
    recalcHotel: true,
    feedback: { type: "hotel", keepDetailsOpen: hotelDetailsWasOpen },
  });
}

function selectIntercityMode(mode) {
  if (!currentPlanData || !mode) return;
  if (currentPlanData.intercity_transport?.recommended === mode) return;
  pushUndoSnapshot();
  if (!currentPlanData.intercity_transport) currentPlanData.intercity_transport = { recommended: mode, options: [] };
  currentPlanData.intercity_transport.recommended = mode;
  finalizeManualPlanMutation({
    recalcIntercity: true,
    feedback: { type: "route" },
  });
}

function addCandidateFromRightPanel(group, index) {
  if (!currentPlanData) return;
  const pool = currentPlanData.pois?.[group] || [];
  const candidate = pool[index];
  if (!candidate) return;
  const days = currentPlanData.itinerary_days || [];
  if (!days.length) return;

  const targetDayIndex = days.length - 1;
  const targetDay = days[targetDayIndex];
  pushUndoSnapshot();
  const category = group === "foods" ? "food" : "activity";
  const slot = timeSlotForIndex((targetDay.items || []).length);
  const newItem = buildItemFromPoiCandidate(candidate, targetDay.day, slot, category);
  targetDay.items = targetDay.items || [];
  targetDay.items.push(newItem);
  editMode = true;
  if (editPlanButton) editPlanButton.textContent = "完成编辑";
  finalizeManualPlanMutation({
    feedback: {
      type: "added",
      dayIndex: targetDayIndex,
      itemIndex: targetDay.items.length - 1,
      scrollIntoView: true,
      toast: `已将「${candidate.name || "地点"}」加入第 ${targetDay.day} 天`,
    },
  });
}

function applyActivityEdit(card, action) {
  if (!currentPlanData) return;
  const dayIndex = Number(card.dataset.dayIndex);
  const itemIndex = Number(card.dataset.itemIndex);
  const day = currentPlanData.itinerary_days?.[dayIndex];
  if (!day || !Array.isArray(day.items)) return;

  if (action === "edit-inline") {
    const key = `${dayIndex}:${itemIndex}`;
    const opening = editingCardKey !== key;
    editingCardKey = opening ? key : null;
    renderPlanResult(currentPlanData, { preserveScroll: true });
    if (opening) {
      requestAnimationFrame(() => {
        const editorCard = planResult.querySelector(
          `.activity-card[data-day-index="${dayIndex}"][data-item-index="${itemIndex}"]`,
        );
        editorCard?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        editorCard?.querySelector('input[name="title"]')?.focus();
      });
    }
    return;
  }
  if (action === "cancel-inline-edit") {
    editingCardKey = null;
    renderPlanResult(currentPlanData, { preserveScroll: true });
    return;
  }
  if (action === "replace") {
    openPlacePickerModal({ mode: "replace", dayIndex, itemIndex });
    return;
  }

  if (action === "delete") {
    card.classList.add("is-removing");
    setTimeout(() => {
      pushUndoSnapshot();
      day.items.splice(itemIndex, 1);
      rememberLearnedHints(["别太赶"]);
      editingCardKey = null;
      normalizeDayItemTimes(day);
      finalizeManualPlanMutation({
        feedback: { toast: "已删除该行程节点", toastType: "info" },
      });
    }, 220);
    return;
  }

  pushUndoSnapshot();
  let movedToIndex = itemIndex;
  if (action === "move-up" && itemIndex > 0) {
    [day.items[itemIndex - 1], day.items[itemIndex]] = [day.items[itemIndex], day.items[itemIndex - 1]];
    movedToIndex = itemIndex - 1;
    rememberLearnedHints(["不去太远景点"]);
    editingCardKey = null;
  } else if (action === "move-down" && itemIndex < day.items.length - 1) {
    [day.items[itemIndex + 1], day.items[itemIndex]] = [day.items[itemIndex], day.items[itemIndex + 1]];
    movedToIndex = itemIndex + 1;
    rememberLearnedHints(["不去太远景点"]);
    editingCardKey = null;
  }

  normalizeDayItemTimes(day);
  finalizeManualPlanMutation({
    feedback: {
      type: "dropped",
      dayIndex,
      itemIndex: movedToIndex,
    },
  });
}

function buildMarkdownFromPlan(data) {
  const prefs = data.preferences || {};
  const lines = [
    `## ${prefs.originCity || ""} 到 ${prefs.destinationCity || ""} ${prefs.days || ""} 天行程方案`,
    "",
    "### 每日行程",
  ];
  (data.itinerary_days || []).forEach((day) => {
    lines.push(`- 第 ${day.day} 天 ${day.date || ""}：${day.theme || ""}`);
    (day.items || []).forEach((item) => {
      lines.push(`  - ${item.time}｜${item.title}｜${item.location || ""}｜交通：${item.transport || ""}｜${item.detail || ""}`);
      if (item.knowledge_detail) {
        lines.push(`    - 知识库详情：${item.knowledge_detail}`);
      }
      if (item.arrival_transport_segment) {
        const segment = item.arrival_transport_segment;
        lines.push(
          `    - 上一站到本站：${segment.mode_label || modeLabel(segment.mode)}｜${segment.duration || "耗时待核实"}｜${segment.distance || "距离待核实"}｜${segment.price || "价格待核实"}｜${segment.summary || ""}`,
        );
      }
    });
  });
  if (Array.isArray(data.rag_references) && data.rag_references.length) {
    lines.push("", "### 攻略知识参考（RAG）");
    data.rag_references.slice(0, 5).forEach((ref) => {
      const heading = ref.section ? `${ref.title} · ${ref.section}` : ref.title || "攻略片段";
      lines.push(`- ${heading}：${String(ref.content || "").replace(/\s+/g, " ").slice(0, 140)}`);
    });
  }
  if (data.quality_review) {
    const review = data.quality_review;
    lines.push("", "### 智能体检");
    lines.push(`- 总分：${review.overall_score ?? "待评估"}；路线：${review.route_score ?? "-"}；节奏：${review.pace_score ?? "-"}；片区：${review.cluster_score ?? "-"}；逻辑：${review.logic_score ?? "-"}。`);
    (review.issues || []).slice(0, 5).forEach((issue) => lines.push(`- 问题：${issue.day ? `第 ${issue.day} 天，` : ""}${issue.message || ""}`));
    (review.fixes || []).slice(0, 5).forEach((fix) => lines.push(`- 处理：${fix}`));
    (review.constraints || []).slice(0, 8).forEach((constraint) => {
      lines.push(`- 约束${constraintStatusLabel(constraint.status)}：${constraint.text || ""}${constraint.evidence ? `；证据：${constraint.evidence}` : ""}`);
    });
    (review.gate_violations || []).slice(0, 5).forEach((violation) => {
      lines.push(`- 硬门槛提醒：${violation.day ? `第 ${violation.day} 天，` : ""}${violation.message || ""}`);
    });
  }
  lines.push("", "### 预算评估");
  lines.push(`- 预计总计：${data.budget?.total ?? "待校准"} 元；目标预算：${data.budget?.target ?? "未指定"} 元。`);
  lines.push(`- 建议：${data.budget?.advice || ""}`);
  const adjustments = data.budget_adjustments || data.budget?.adjustments;
  if (adjustments?.enabled !== false && Array.isArray(adjustments?.applied) && adjustments.applied.length) {
    lines.push("", "### 预算自动调整");
    if (adjustments.gap_before != null) {
      lines.push(`- 缺口（调整期估算）：${adjustments.gap_before} 元 → ${adjustments.gap_after ?? 0} 元，共 ${adjustments.rounds_used || 0} 轮。`);
    }
    adjustments.applied.slice(0, 8).forEach((action) => {
      lines.push(
        `- ${BUDGET_LEVER_LABELS[action.lever] || action.lever || "调整"}${action.day ? `（第 ${action.day} 天）` : ""}：${action.before?.title || ""}${action.before?.cost != null ? `（${action.before.cost} 元）` : ""} → ${action.after?.title || "移除"}${action.after?.cost != null ? `（${action.after.cost} 元）` : ""}，节省 ${action.saved || 0} 元。${action.reason || ""}`,
      );
    });
    if (adjustments.note) lines.push(`- 说明：${adjustments.note}`);
  }
  lines.push("", "### 天气与出行建议");
  Object.entries(data.weather || {}).forEach(([city, text]) => lines.push(`- ${city}：${text}`));
  ["sun_protection", "clothing", "umbrella", "schedule_note"].forEach((key) => {
    if (data.weather_advice?.[key]) lines.push(`- ${data.weather_advice[key]}`);
  });
  lines.push("", "### 说明");
  lines.push("- 高德 POI 的 cost 是参考消费，不等于实时库存价、实时门票价或可预订价；活动 0 元默认值需出行前核实。");
  return lines.join("\n");
}

function exportMarkdown() {
  const markdown = currentMarkdown || buildMarkdownFromPlan(currentPlanData || {});
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${sanitizeFilename(getPlanTitle())}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

function printPlanAsPdf() {
  window.print();
}
