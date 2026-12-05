// TravelMind · 酒店、跨城路线、预算拆解与质量体检卡片渲染
function renderNamedItems(items, limit = 6, options = {}) {
  if (!items || !items.length) return `<div class="empty-state">暂无候选</div>`;
  const selectedHotelId = options.kind === "hotel" ? currentPlanData?.hotels?.selected_id : "";
  return items
    .slice(0, limit)
    .map((item, index) => {
      const compactHotel = options.kind === "hotel" && options.compact;
      const note =
        options.kind === "hotel" && !compactHotel
          ? [hotelMatchReason(item, options), item.cost_note].filter(Boolean).join(" ")
          : item.cost_note;
      const isSelectedHotel =
        options.kind === "hotel" &&
        ((selectedHotelId && item.id === selectedHotelId) || (!selectedHotelId && index === 0));
      let actionHtml = "";
      if (options.kind === "hotel") {
        actionHtml = isSelectedHotel
          ? `<span class="mini-badge selected"><span class="badge-check" aria-hidden="true">✓</span>当前入住</span>`
          : `<button type="button" class="mini-action-btn" data-select-hotel-index="${index}">设为入住</button>`;
      } else if (options.group) {
        actionHtml = `<button type="button" class="mini-action-btn" data-add-candidate-group="${escapeHtml(options.group)}" data-add-candidate-index="${index}">+ 加入行程</button>`;
      }
      const metaText = compactHotel ? renderHotelMeta(item, options) : renderPoiMeta(item, options);
      return `
        <div class="mini-item${compactHotel ? " mini-item--hotel" : ""}${isSelectedHotel ? " selected-card" : ""}">
          <div class="mini-item-head">
            <strong>${escapeHtml(item.name || "未命名")}</strong>
            ${actionHtml}
          </div>
          <span>${escapeHtml(item.address || (compactHotel ? "地址待核实" : item.description || "暂无补充信息"))}</span>
          ${metaText ? `<small>${metaText}</small>` : ""}
          ${!compactHotel && note ? `<em>${escapeHtml(note)}</em>` : ""}
        </div>
      `;
    })
    .join("");
}

function cleanHotelNearbyLabel(value) {
  return String(value || "")
    .trim()
    .replace(/^[近靠近毗邻位于距离]+/, "")
    .replace(/(酒店|宾馆|公寓)?店$/, "")
    .replace(/^[，,；;。()（）\s]+|[，,；;。()（）\s]+$/g, "");
}

function looksLikeHotelNearbyLabel(value) {
  if (!value || ["高端酒店", "舒适酒店", "经济酒店", "酒店", "宾馆", "公寓"].includes(value)) return false;
  return /地铁|站|会展|机场|口岸|码头|公园|广场|景区|美术馆|博物馆|购物中心|商业中心|花园|旁|附近|对面|步行/.test(value);
}

function hotelNearbyLandmarks(item = {}) {
  const labels = [];
  const add = (value) => {
    const label = cleanHotelNearbyLabel(value);
    if (label && looksLikeHotelNearbyLabel(label) && !labels.includes(label)) labels.push(label);
  };
  const address = String(item.address || "");
  const parenPattern = /[（(]([^（）()]+)[）)]/g;
  let parenMatch;
  while ((parenMatch = parenPattern.exec(address))) add(parenMatch[1]);

  const landmarkPattern =
    /([\u4e00-\u9fffA-Za-z0-9]+?(?:国际会展中心|会展中心|地铁站|火车站|高铁站|北站|东站|西站|南站|机场|口岸|码头|公园|广场|景区|美术馆|博物馆|购物中心|商业中心))/g;
  [item.type, item.name].forEach((source) => {
    const text = cleanHotelNearbyLabel(source);
    let match;
    while ((match = landmarkPattern.exec(text))) add(match[1]);
  });

  if (/旁|附近|对面/.test(address)) {
    let piece = address.split(/[，,；;]/).pop() || "";
    const markerIndex = piece.lastIndexOf("号");
    if (markerIndex >= 0) piece = piece.slice(markerIndex + 1);
    add(piece);
  }
  return labels.slice(0, 3);
}

function hotelNearbyLabel(item = {}) {
  const labels = hotelNearbyLandmarks(item);
  if (labels.length) return `近${labels.slice(0, 2).join("/")}`;
  if (item.address) return `位于${item.address}`;
  return "位于候选酒店所在片区";
}

function isGenericHotelArea(value) {
  return /核心商圈|地铁枢纽|第一天重点景点|交通枢纽/.test(String(value || ""));
}

function hotelAreaRecommendation(hotels = {}, prefs = {}) {
  const existing = String(hotels.area_recommendation || "");
  if (existing && !isGenericHotelArea(existing)) return existing;
  const labels = [];
  (hotels.candidates || []).slice(0, 4).forEach((item) => {
    hotelNearbyLandmarks(item).forEach((label) => {
      if (!labels.includes(label) && labels.length < 3) labels.push(label);
    });
  });
  if (labels.length) return `建议优先住在${labels.join("、")}周边，减少换乘和搬运行李。`;
  return existing || `建议选择${prefs.destinationCity || "目的地"}交通便利区域。`;
}

function hotelMatchReason(item = {}, options = {}) {
  const existing = String(item.match_reason || "");
  if (existing && !isGenericHotelArea(existing)) return existing;
  const level = options.hotelLevel ? `${options.hotelLevel}档住宿` : "住宿";
  return `${hotelNearbyLabel(item)}，${level}，便于换乘、晚间返程和寄存行李。`;
}

function positiveAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function hotelReferencePrice(hotelLevel) {
  return { 经济: 220, 舒适: 380, 高端: 680 }[hotelLevel] || 380;
}

function renderPoiMeta(item = {}, options = {}) {
  const meta = [];
  if (item.rating) meta.push(`评分 ${item.rating}`);
  meta.push(formatPriceDisplay(item, options));
  if (item.price_confidence) meta.push(`可信度 ${priceConfidenceLabel(item.price_confidence)}`);
  if (item.type) meta.push(item.type);
  return escapeHtml(meta.join(" · ") || "高德 POI 参考");
}

function renderHotelMeta(item = {}, options = {}) {
  const meta = [];
  if (item.rating) meta.push(`评分 ${item.rating}`);
  const priceText = hotelPriceSummary(item, options);
  if (priceText) meta.push(priceText);
  return escapeHtml(meta.filter(Boolean).join(" · "));
}

function hotelPriceSummary(item = {}, options = {}) {
  const rangeText = formatPriceRange(item.price_range, { ...options, kind: "hotel" });
  if (rangeText) return rangeText;
  const cost = positiveAmount(item.cost) || positiveAmount(item.cost_estimate);
  if (cost) return `约 ${formatMoney(cost)}/晚`;
  if (["category_rule", "rule_fallback"].includes(item.cost_source)) {
    return `约 ${formatMoney(hotelReferencePrice(options.hotelLevel))}/晚`;
  }
  return "";
}

function priceConfidenceLabel(value) {
  return {
    high: "高",
    medium: "中",
    low: "低",
    unknown: "待核实",
  }[value] || "待核实";
}

function formatPriceRange(range, options = {}) {
  if (!range || range.min === undefined || range.max === undefined) return "";
  const min = Number(range.min);
  const max = Number(range.max);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return "";
  const unit = options.kind === "hotel" || range.unit === "night" ? "/晚" : "/人";
  if (min === max) return `${formatMoney(min)}${unit}`;
  return `约 ${formatMoney(min)}-${formatMoney(max)}${unit}`;
}

function formatPriceDisplay(item = {}, options = {}) {
  const source = item.cost_source || (positiveAmount(item.cost) ? "amap_cost" : "unknown_price");
  const cost = positiveAmount(item.cost) || positiveAmount(item.cost_estimate);
  const rangeText = formatPriceRange(item.price_range, options);
  const unit = options.kind === "hotel" ? "/晚" : "";

  if (source === "manual_edit") {
    return `${formatMoney(cost ?? 0)}${unit} · 手动编辑预算`;
  }
  if (source === "amap_cost" && cost) {
    return `${formatMoney(cost)}${unit} · ${options.kind === "hotel" ? "高德酒店参考消费" : "高德参考消费"}`;
  }
  if (source === "ai_price_range") {
    return `${rangeText || (cost ? `约 ${formatMoney(cost)}${unit}` : "约价待核实")} · AI 常识估算，需核实`;
  }
  if (source === "free_or_no_ticket_default") {
    return `${formatMoney(0)} · 无门票/免费默认，需核实`;
  }
  if (source === "category_rule" || source === "rule_fallback") {
    const fallbackCost = cost || (options.kind === "hotel" ? hotelReferencePrice(options.hotelLevel) : null);
    if (fallbackCost) {
      return `${formatMoney(fallbackCost)}${unit} · ${options.kind === "hotel" ? "档位规则估算" : "类型规则估算"}`;
    }
    return "价格待核实 · 暂无可靠参考";
  }
  return "价格待核实 · 暂无可靠参考";
}

function extractRailEndpointsFromSummary(summary = "") {
  const headingMatch = String(summary || "").match(/(?:高铁\/城际铁路|高铁\/城际铁路建议)：\s*(.+?)(?:，|。|$)/);
  const routeText = headingMatch ? headingMatch[1] : String(summary || "");
  const routeMatch = routeText.match(/(.+?)\s*(?:->|→|到|至)\s*(.+?)(?:，|。|$)/);
  if (!routeMatch) return null;
  return {
    origin: routeMatch[1].trim(),
    destination: routeMatch[2].trim(),
  };
}

function inferDurationFromSummary(summary = "") {
  const text = String(summary || "");
  const railMatch = text.match(/车程\s*(约?\s*[^。；，]+?分钟)/);
  if (railMatch) return railMatch[1].replace(/\s+/g, " ").trim();
  const genericMatch = text.match(/约?\s*\d+(?:\.\d+)?\s*(?:小时|分钟)(?:\s*\d+\s*分钟)?/);
  return genericMatch ? genericMatch[0].trim() : "";
}

function inferPriceFromSummary(summary = "") {
  const text = String(summary || "");
  const railMatch = text.match(/(?:二等座通常)?约\s*([0-9.]+)\s*[~\-～]\s*([0-9.]+)\s*元/);
  if (railMatch) return `二等座约 ${railMatch[1]}-${railMatch[2]} 元/人，需以 12306 为准`;
  const tollMatch = text.match(/过路费约\s*([0-9.]+)\s*元/);
  if (tollMatch) return `过路费约 ${tollMatch[1]} 元，油电费另计`;
  return "";
}

function normalizeTransportOption(option = {}, prefs = {}) {
  const normalized = option;
  const originCity = normalized.origin_city || normalized.origin || prefs.originCity || "";
  const destinationCity = normalized.destination_city || normalized.destination || prefs.destinationCity || "";
  normalized.origin_city = originCity;
  normalized.destination_city = destinationCity;
  normalized.origin = normalized.origin || originCity;
  normalized.destination = normalized.destination || destinationCity;

  const railEndpoints = extractRailEndpointsFromSummary(normalized.summary);
  if (!normalized.origin_detail) {
    normalized.origin_detail =
      railEndpoints?.origin ||
      (normalized.mode === "flight" && originCity ? `${originCity}机场待确认` : "") ||
      (originCity ? `${originCity}市中心` : "出发地待确认");
  }
  if (!normalized.destination_detail) {
    normalized.destination_detail =
      railEndpoints?.destination ||
      (normalized.mode === "flight" && destinationCity ? `${destinationCity}机场待确认` : "") ||
      (destinationCity ? `${destinationCity}市中心` : "目的地待确认");
  }
  normalized.duration = normalized.duration || inferDurationFromSummary(normalized.summary) || "待校准";
  normalized.price = normalized.price || inferPriceFromSummary(normalized.summary) || "待校准";
  return normalized;
}

function normalizePlanData(data) {
  if (!data || typeof data !== "object") return data;
  const prefs = data.preferences || {};
  const intercity = data.intercity_transport || {};
  if (Array.isArray(intercity.options)) {
    intercity.options.forEach((option) => normalizeTransportOption(option, prefs));
  }
  if (Array.isArray(data.hotels?.candidates)) {
    data.hotels.candidates.forEach((hotel, idx) => {
      if (hotel && !hotel.id) {
        hotel.id = hotel.candidate_id || `hotel-${idx}`;
      }
    });
  }
  if (!data.local_transport || typeof data.local_transport !== "object") {
    data.local_transport = { recommended_modes: [], notes: [], segments: [] };
  }
  if (!Array.isArray(data.local_transport.segments)) data.local_transport.segments = [];
  return data;
}

function renderTransportCards(intercity, prefs = {}, renderOptions = {}) {
  const routeOptions = intercity?.options || [];
  if (!routeOptions.length) return `<div class="empty-state">暂无跨城交通候选</div>`;
  const compact = Boolean(renderOptions.compact);
  return routeOptions
    .map((option) => {
      const normalized = normalizeTransportOption({ ...option }, prefs);
      const isSelected = option.mode === intercity.recommended;
      const selected = isSelected ? " selected" : "";
      return `
        <article class="route-card${selected}${compact ? " route-card--compact" : ""}">
          <div class="route-card-head">
            <div class="card-kicker">${isSelected ? "推荐主交通" : "备选方案"}</div>
            ${
              isSelected
                ? `<span class="mini-badge selected"><span class="badge-check" aria-hidden="true">✓</span>已选用</span>`
                : `<button type="button" class="mini-action-btn" data-select-intercity-mode="${escapeHtml(option.mode)}">选为主交通</button>`
            }
          </div>
          <h4>${escapeHtml(option.title || modeLabel(option.mode))}</h4>
          <div class="route-endpoints">
            <strong>${escapeHtml(normalized.origin_detail)}</strong>
            <span>→</span>
            <strong>${escapeHtml(normalized.destination_detail)}</strong>
          </div>
          <div class="route-city-hint">
            ${escapeHtml(normalized.origin_city || normalized.origin || "出发城市待确认")} → ${escapeHtml(normalized.destination_city || normalized.destination || "目的城市待确认")}
          </div>
          <div class="route-facts">
            <span>耗时：${escapeHtml(normalized.duration || "待校准")}</span>
            <span>费用：${escapeHtml(normalized.price || "待校准")}</span>
            ${normalized.distance_km ? `<span>距离：约 ${escapeHtml(normalized.distance_km)} km</span>` : ""}
          </div>
          ${compact ? "" : `
            <p>${escapeHtml(normalized.summary || "暂无路线摘要")}</p>
            <span>${escapeHtml(normalized.warning || normalized.provider_status || "")}</span>
          `}
        </article>
      `;
    })
    .join("");
}

function getBudgetRows(budget) {
  const breakdown = budget?.breakdown || {};
  return [
    ["跨城交通", "intercity_transport", breakdown.intercity_transport],
    ["住宿", "hotel", breakdown.hotel],
    ["餐饮", "food", breakdown.food],
    ["门票/体验", "tickets", breakdown.tickets],
    ["市内交通", "local_transport", breakdown.local_transport],
  ];
}

function budgetRowPercent(value, total) {
  const amount = Number(value);
  const totalAmount = Number(total);
  if (!Number.isFinite(amount) || !Number.isFinite(totalAmount) || totalAmount <= 0 || amount <= 0) return 0;
  return Math.round(Math.min(100, (amount / totalAmount) * 100));
}

function expectedSpendLabel(budget = {}) {
  return budget?.total !== null && budget?.total !== undefined
    ? `预计花费 ${formatMoney(budget.total)}`
    : "预计花费待校准";
}

function budgetStatusLabel(budget = {}) {
  if (budget.verdict === "within_budget") return `预算内 · ${formatMoney(budget.total)}`;
  if (budget.verdict === "over_budget") return `超预算 · ${formatMoney(budget.total)}`;
  if (budget.total) return `预算待校准 · ${formatMoney(budget.total)}`;
  return "预算待校准";
}

function planningModeLabel(data = {}) {
  if (data.planning_mode === "deepseek_hybrid" && data.llm_status === "used") {
    return "DeepSeek 智能规划 + 高德事实校验";
  }
  if (data.llm_status && data.llm_status !== "used") {
    return "规则降级规划 + 高德事实校验";
  }
  return "结构化规划 + 高德事实校验";
}

function qualitySourceLabel(source) {
  return {
    deepseek: "DeepSeek 自检",
    rule_fallback: "规则兜底体检",
  }[source] || "体检结果";
}

function issueSeverityLabel(severity) {
  return {
    high: "高风险",
    medium: "需留意",
    low: "提示",
  }[severity] || "需留意";
}

function renderQualityReview(review = null) {
  if (!review || typeof review !== "object") {
    return `
      <div class="quality-review pending">
        <div class="quality-head">
          <strong>智能体检</strong>
          <span>旧会话缺少体检结果</span>
        </div>
        <p>路线、片区和返程逻辑需要重新规划后才能展示体检分数。</p>
      </div>
    `;
  }
  const scores = [
    ["总分", review.overall_score],
    ["路线", review.route_score],
    ["节奏", review.pace_score],
    ["片区", review.cluster_score],
    ["逻辑", review.logic_score],
  ];
  const issues = Array.isArray(review.issues) ? review.issues.filter((item) => item?.message).slice(0, 3) : [];
  const fixes = Array.isArray(review.fixes) ? review.fixes.filter(Boolean).slice(0, 3) : [];
  const constraints = Array.isArray(review.constraints) ? review.constraints.filter((item) => item?.text).slice(0, 8) : [];
  const gateViolations = Array.isArray(review.gate_violations) ? review.gate_violations.filter((item) => item?.message) : [];
  return `
    <div class="quality-review">
      <div class="quality-head">
        <strong>智能体检</strong>
        <span>${escapeHtml(qualitySourceLabel(review.source))}${review.repaired ? " · 已返工" : ""}</span>
      </div>
      <div class="quality-scores">
        ${scores
          .map(([label, value]) => `<span><em>${escapeHtml(label)}</em>${escapeHtml(value ?? "-")}</span>`)
          .join("")}
      </div>
      ${
        gateViolations.length
          ? `<div class="quality-gate-violations">
              <h4>硬门槛提醒</h4>
              ${gateViolations
                .map(
                  (violation) =>
                    `<p class="quality-issue ${escapeHtml(violation.severity || "high")}">${escapeHtml(violation.day ? `第 ${violation.day} 天 · ` : "")}${escapeHtml(issueSeverityLabel(violation.severity))}：${escapeHtml(violation.message)}</p>`,
                )
                .join("")}
            </div>`
          : ""
      }
      <div class="quality-columns">
        <div>
          <h4>关键问题</h4>
          ${
            issues.length
              ? issues
                  .map(
                    (issue) =>
                      `<p class="quality-issue ${escapeHtml(issue.severity || "medium")}">${escapeHtml(issue.day ? `第 ${issue.day} 天 · ` : "")}${escapeHtml(issueSeverityLabel(issue.severity))}：${escapeHtml(issue.message)}</p>`,
                  )
                  .join("")
              : `<p>未发现高风险问题。</p>`
          }
        </div>
        <div>
          <h4>已修复/处理</h4>
          ${
            fixes.length
              ? fixes.map((fix) => `<p>${escapeHtml(fix)}</p>`).join("")
              : `<p>${review.repaired ? "已按体检结果完成一次受控返工。" : "未触发返工，继续使用当前行程。"}</p>`
          }
        </div>
      </div>
      <div class="quality-constraints">
        <h4>约束检查</h4>
        ${
          constraints.length
            ? constraints
                .map(
                  (constraint) =>
                    `<p class="quality-issue ${escapeHtml(constraint.status || "unknown")}">${escapeHtml(constraintStatusLabel(constraint.status))}：${escapeHtml(constraint.text)}${constraint.evidence ? ` · ${escapeHtml(constraint.evidence)}` : ""}</p>`,
                )
                .join("")
            : `<p>暂无逐条约束记录。</p>`
        }
      </div>
    </div>
  `;
}

function constraintStatusLabel(status) {
  return {
    satisfied: "满足",
    violated: "未满足",
    unknown: "待核实",
  }[status] || "待核实";
}

const BUDGET_LEVER_LABELS = {
  replace: "同片区替换",
  hotel_strategy: "住宿策略",
  trim: "删减活动",
};

function renderBudgetAdjustments(adjustments) {
  if (!adjustments || typeof adjustments !== "object" || adjustments.enabled === false) {
    return "";
  }
  const applied = Array.isArray(adjustments.applied) ? adjustments.applied : [];
  const skipped = Array.isArray(adjustments.skipped) ? adjustments.skipped : [];
  if (!applied.length && !skipped.length) {
    return "";
  }
  const gapLine =
    adjustments.gap_before == null
      ? ""
      : `<p class="budget-adjust-gap">缺口（调整期估算）：¥${formatMoney(adjustments.gap_before)} → ¥${formatMoney(adjustments.gap_after ?? 0)}${adjustments.rounds_used ? ` · 共 ${adjustments.rounds_used} 轮` : ""}</p>`;
  const actionLines = applied
    .map(
      (action) =>
        `<p class="budget-adjust-action"><strong>${escapeHtml(BUDGET_LEVER_LABELS[action.lever] || action.lever || "调整")}</strong>${action.day ? ` · 第 ${escapeHtml(action.day)} 天` : ""}：${escapeHtml(action.before?.title || "")}${action.before?.cost != null ? `（¥${formatMoney(action.before.cost)}）` : ""} → ${action.after?.title ? `${escapeHtml(action.after.title)}` : "移除"}${action.after?.cost != null ? `（¥${formatMoney(action.after.cost)}）` : ""}，节省 ¥${formatMoney(action.saved)}。${escapeHtml(action.reason || "")}</p>`,
    )
    .join("");
  const skipLines = skipped
    .slice(0, 4)
    .map(
      (skip) =>
        `<p class="budget-adjust-skip">${escapeHtml(BUDGET_LEVER_LABELS[skip.lever] || skip.lever || "调整")}${skip.day ? ` · 第 ${escapeHtml(skip.day)} 天` : ""}：${escapeHtml(skip.title || "") ? `${escapeHtml(skip.title)} — ` : ""}${escapeHtml(skip.reason || "")}</p>`,
    )
    .join("");
  return `
    <details class="inline-details budget-adjust-details">
      <summary>预算自动调整（${applied.length} 项动作${adjustments.total_saved ? ` · 共省 ¥${formatMoney(adjustments.total_saved)}` : ""}）</summary>
      <div class="budget-adjust-body">
        ${gapLine}
        ${actionLines || "<p>本轮未执行调整动作。</p>"}
        ${skipLines ? `<h5>已跳过</h5>${skipLines}` : ""}
        ${adjustments.note ? `<p class="budget-adjust-note">${escapeHtml(adjustments.note)}</p>` : ""}
      </div>
    </details>
  `;
}

function renderBudget(budget, options = {}) {
  const sources = budget?.sources || {};
  const rows = getBudgetRows(budget);
  return `
    ${options.showTotal === false ? "" : `
      <div class="budget-total">
        <span>${options.compact ? "预算小结" : "预计总计"}</span>
        <strong>${formatMoney(budget?.total)}</strong>
      </div>
    `}
    <div class="budget-rows ${options.compact ? "compact" : ""}">
      ${rows
        .map(
          ([label, key, value]) => `
            <div class="budget-breakdown-row">
              <div class="budget-row-head">
                <span>${escapeHtml(label)}</span>
                <strong>${formatMoney(value)}</strong>
              </div>
              <div class="budget-row-track" aria-hidden="true"><span style="width: ${budgetRowPercent(value, budget?.total)}%"></span></div>
              ${options.showSources === false ? "" : `<em>${escapeHtml(sourceLabel(sources[key]))}</em>`}
            </div>
          `,
        )
        .join("")}
    </div>
    ${options.showAdvice === false ? "" : `<p class="budget-advice">${escapeHtml(budget?.advice || "预算待校准")}</p>`}
    ${budgetAdjusted ? `<div class="status-line">已按手动调整重新估算活动项。</div>` : ""}
    ${options.compact || options.showBasis === false ? "" : `
      <div class="basis-list">
        ${(budget?.basis || [])
          .map((item) => `<span>${escapeHtml(item)}</span>`)
          .join("")}
      </div>
    `}
  `;
}

function sourceLabel(source) {
  return {
    amap_cost: "高德参考消费",
    amap_route: "高德路线费用",
    ai_price_range: "AI 常识区间",
    free_or_no_ticket_default: "无门票/免费默认",
    category_rule: "类型规则估算",
    unknown_price: "价格待核实",
    rule_fallback: "规则估算",
    manual_edit: "手动编辑预算",
    knowledge_base: "攻略知识库",
  }[source] || "待校准";
}
