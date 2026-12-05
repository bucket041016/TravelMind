// TravelMind · 每日行程时间轴、推荐候选、RAG 参考与主结果页渲染
function renderItineraryDays(days) {
  if (!days || !days.length) return `<div class="empty-state">暂无每日行程</div>`;
  const totalDays = days.length;
  return days
    .map(
      (day, dayIndex) => `
        <details class="day-card story-day" data-day-card="${dayIndex}" open>
          <summary>
            <span>第 ${escapeHtml(day.day)} 天</span>
            ${
              editMode
                ? `<div class="day-theme-editor">
                    <input type="text" class="day-theme-input" data-day-theme-index="${dayIndex}" value="${escapeHtml(day.theme || "")}" placeholder="输入当天主题" aria-label="第 ${escapeHtml(day.day)} 天主题" />
                    <button type="button" class="mini-action-btn" data-day-action="add-item" data-day-index="${dayIndex}">+ 添加节点</button>
                    <button type="button" class="mini-action-btn danger" data-day-action="delete-day" data-day-index="${dayIndex}" ${totalDays <= 1 ? "disabled" : ""}>删除该天</button>
                  </div>`
                : `<strong>${escapeHtml(day.theme || "")}</strong>`
            }
            <em>${escapeHtml(day.date || "")}</em>
          </summary>
          <div class="timeline" data-day-dropzone="${dayIndex}">
            ${
              (day.items || []).length
                ? (day.items || [])
                    .map((item, itemIndex) => renderTimelineItem(item, dayIndex, itemIndex, day.items.length, totalDays))
                    .join("")
                : `<div class="empty-day-dropzone" data-day-dropzone="${dayIndex}">
                    <span>这一天暂时还没有安排，可将其他天的活动拖到这里，或点击“+ 添加节点”。</span>
                    ${editMode ? `<button type="button" class="mini-action-btn" data-day-action="add-item" data-day-index="${dayIndex}">+ 添加节点</button>` : ""}
                  </div>`
            }
          </div>
        </details>
      `,
    )
    .join("");
}

function renderArrivalSegment(segment) {
  if (!segment) return "";
  const normalized = normalizeArrivalSegment(segment);
  const riskClass = normalized.risk_level ? `risk-${normalized.risk_level}` : "";
  const reason = normalized.judge_reason || normalized.warning || normalized.summary || "";
  return `
    <div class="arrival-segment ${escapeHtml(riskClass)}">
      <strong>上一站到本站${normalized.status === "impractical" ? " · 路线待重新规划" : ""}</strong>
      <span>${escapeHtml(normalized.mode_label || modeLabel(normalized.mode))} · ${escapeHtml(normalized.duration || "耗时待核实")} · ${escapeHtml(normalized.distance || "距离待核实")} · ${escapeHtml(normalized.price || "价格待核实")}</span>
      <em>${escapeHtml(reason)}</em>
    </div>
  `;
}

function parseDurationMinutes(text = "") {
  const clean = String(text || "").replace(/\s+/g, "");
  const match = clean.match(/(?:(\d+)小时)?(?:(\d+)分钟)?/);
  if (!match || (!match[1] && !match[2])) return 0;
  return Number(match[1] || 0) * 60 + Number(match[2] || 0);
}

function segmentDistanceKm(segment = {}) {
  const direct = Number(segment.distance_km);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const text = String(segment.distance || segment.summary || "");
  const kmMatch = text.match(/([0-9.]+)\s*km/i);
  if (kmMatch) return Number(kmMatch[1]);
  const meterMatch = text.match(/([0-9.]+)\s*m\b/i);
  if (meterMatch) return Number(meterMatch[1]) / 1000;
  return 0;
}

function isImpracticalTransitSegment(segment = {}) {
  const distanceKm = segmentDistanceKm(segment);
  const minutes = parseDurationMinutes(segment.duration || segment.summary);
  return segment.mode === "transit" && (minutes > 90 || distanceKm > 35);
}

function normalizeArrivalSegment(segment = {}) {
  if (segment.status === "impractical" || segment.judge_decision === "mark_impractical") {
    return { risk_level: "high", ...segment };
  }
  if (isImpracticalTransitSegment(segment) || segmentDistanceKm(segment) > 60) {
    return {
      ...segment,
      status: "impractical",
      judge_source: segment.judge_source || "rule_fallback",
      judge_decision: "mark_impractical",
      risk_level: "high",
      judge_reason: "路线待重新规划：该段距离或公交耗时过长，不建议作为同一天相邻行程。",
      price: "建议重排，不估算",
    };
  }
  return { risk_level: segment.risk_level || "low", ...segment };
}

function isReturnTransferItem(item = {}) {
  const prefs = currentPlanData?.preferences || {};
  const text = `${item.title || ""} ${item.location || ""} ${item.detail || ""} ${item.transport || ""}`;
  if (item.category !== "transfer") return false;
  if (prefs.originCity && text.includes(prefs.originCity)) return true;
  return /返程|返回|回程|回到|返家|回家/.test(text);
}

function looksLikeLodgingText(value = "") {
  return /建议优先住在|住宿区域|住宿参考|酒店|周边，减少换乘|寄存行李/.test(String(value || ""));
}

function returnTransferLocation(item = {}) {
  const title = String(item.title || "");
  const location = String(item.location || "");
  const source = looksLikeLodgingText(location) ? title : location || title;
  const match = source.match(/(.+?)\s*(?:->|→|到|至)\s*(.+?)(?:（|\(|，|,|。|$)/);
  if (match) return `${match[1].trim()} → ${match[2].trim()}`;
  const prefs = currentPlanData?.preferences || {};
  return `${prefs.destinationCity || "目的地"} → ${prefs.originCity || "出发城市"}`;
}

function timelineItemLocation(item = {}) {
  if (isReturnTransferItem(item)) return returnTransferLocation(item);
  return item.location || "";
}

function timelineItemDetail(item = {}) {
  if (isReturnTransferItem(item) && looksLikeLodgingText(item.detail)) {
    const prefs = currentPlanData?.preferences || {};
    return `按推荐跨城交通返回${prefs.originCity || "出发城市"}，这是返程交通安排，不需要再安排目的地住宿。`;
  }
  return item.detail || "";
}

// 知识库详情（TRAVELMIND_KNOWLEDGE 开启时后端附带）：事实性描述优先于模型自由文字。
function renderKnowledgeDetail(item = {}) {
  const text = String(item.knowledge_detail || "").trim();
  if (!text) return "";
  return `<p class="activity-knowledge"><span class="knowledge-badge">知识库</span>${escapeHtml(text)}</p>`;
}

function timelineItemTransport(item = {}) {
  const raw = String(item.transport || "");
  if (["rail", "flight", "driving", "transit", "walking", "bicycling", "taxi"].includes(raw)) return modeLabel(raw);
  return raw;
}

function renderInlineCardEditor(item, dayIndex, itemIndex) {
  const category = item.category || "activity";
  const costValue = Number.isFinite(Number(item.cost_estimate)) ? Number(item.cost_estimate) : 0;
  return `
    <form class="inline-item-editor" data-inline-edit-form="${dayIndex}:${itemIndex}">
      <div class="inline-editor-grid">
        <label>
          <span>时间段 / 具体时间</span>
          <input type="text" name="time" value="${escapeHtml(item.time || timeSlotForIndex(itemIndex))}" placeholder="如 上午 或 09:30-11:30" />
        </label>
        <label>
          <span>类别</span>
          <select name="category">
            <option value="activity" ${category === "activity" ? "selected" : ""}>景点 / 体验</option>
            <option value="food" ${category === "food" ? "selected" : ""}>美食 / 餐厅</option>
            <option value="hotel" ${category === "hotel" ? "selected" : ""}>住宿 / 休整</option>
            <option value="transfer" ${category === "transfer" ? "selected" : ""}>交通 / 接驳</option>
            <option value="note" ${category === "note" ? "selected" : ""}>自由备注</option>
          </select>
        </label>
        <label class="span-2">
          <span>活动标题</span>
          <input type="text" name="title" value="${escapeHtml(item.title || "")}" required />
        </label>
        <label>
          <span>地点名称</span>
          <input type="text" name="location" value="${escapeHtml(item.location || "")}" />
        </label>
        <label>
          <span>地址</span>
          <input type="text" name="address" value="${escapeHtml(item.address || "")}" />
        </label>
        <label>
          <span>交通方式</span>
          <input type="text" name="transport" value="${escapeHtml(timelineItemTransport(item))}" />
        </label>
        <label>
          <span>预计耗时</span>
          <input type="text" name="duration" value="${escapeHtml(item.duration || "")}" />
        </label>
        <label>
          <span>单人预算（元）</span>
          <input type="number" name="cost_estimate" min="0" step="5" value="${escapeHtml(costValue)}" />
        </label>
        <label class="span-2">
          <span>详细说明 / 个人备注</span>
          <textarea name="detail" rows="2">${escapeHtml(item.detail || "")}</textarea>
        </label>
      </div>
      <div class="inline-editor-actions">
        <button type="button" class="ghost-button" data-action="cancel-inline-edit">取消</button>
        <button type="submit" class="primary-button">保存修改</button>
      </div>
    </form>
  `;
}

function renderTimelineItem(item, dayIndex, itemIndex, count, totalDays = 1) {
  const hasImage = item.photo_url;
  const displayTime = item.time || timeSlotForIndex(itemIndex);
  const displayLocation = timelineItemLocation(item);
  const displayTransport = timelineItemTransport(item);
  const displayDetail = timelineItemDetail(item);
  const cardKey = `${dayIndex}:${itemIndex}`;
  const isInlineEditing = editMode && editingCardKey === cardKey;
  const moveDayOptions =
    totalDays > 1
      ? `<select class="move-day-select" data-move-day-select="1" aria-label="移动到其他天">
          <option value="">移到第...天</option>
          ${Array.from({ length: totalDays }, (_, idx) =>
            idx === dayIndex
              ? ""
              : `<option value="${idx}">移到第 ${idx + 1} 天</option>`,
          ).join("")}
        </select>`
      : "";
  return `
    <article class="activity-card feed-card${editMode ? " editable" : ""}${isInlineEditing ? " inline-editing" : ""}" data-day-index="${dayIndex}" data-item-index="${itemIndex}" ${editMode && !isInlineEditing ? 'draggable="true"' : ""}>
      <div class="activity-time-col">
        ${editMode ? `<div class="drag-handle" title="按住拖拽排序或跨天移动">⋮⋮</div>` : ""}
        <div class="activity-time">${escapeHtml(displayTime)}</div>
      </div>
      <div class="activity-media ${hasImage ? "" : "empty"}">
        ${
          hasImage
            ? `<img src="${escapeHtml(item.photo_url)}" alt="${escapeHtml(item.title || item.location || "活动图片")}" loading="lazy" />`
            : `<span>${escapeHtml((item.location || item.title || "行程").slice(0, 2))}</span>`
        }
      </div>
      <div class="activity-body">
        <div class="activity-head">
          <div>
            <strong>${escapeHtml(item.title || "")}</strong>
            <span>${escapeHtml(displayLocation)}${item.address && !isReturnTransferItem(item) ? ` · ${escapeHtml(item.address)}` : ""}</span>
          </div>
          ${
            editMode
              ? `<div class="activity-actions">
                  <button type="button" data-action="edit-inline">${isInlineEditing ? "收起" : "编辑"}</button>
                  <button type="button" data-action="replace">替换</button>
                  ${moveDayOptions}
                  <button type="button" data-action="move-up" ${itemIndex === 0 ? "disabled" : ""}>上移</button>
                  <button type="button" data-action="move-down" ${itemIndex === count - 1 ? "disabled" : ""}>下移</button>
                  <button type="button" class="danger" data-action="delete">删除</button>
                </div>`
              : ""
          }
        </div>
        ${isInlineEditing ? renderInlineCardEditor(item, dayIndex, itemIndex) : ""}
        ${renderArrivalSegment(item.arrival_transport_segment)}
        ${renderKnowledgeDetail(item)}
        <p class="activity-detail ${item.knowledge_detail ? "secondary" : ""}">${escapeHtml(displayDetail)}</p>
        <div class="activity-meta">
          ${renderActivityMeta(item, displayTransport)}
        </div>
      </div>
    </article>
  `;
}

function formatCompactActivityPrice(item = {}) {
  const source = item.cost_source || "";
  const numericCost = Number(item.cost ?? item.cost_estimate);
  if (source === "free_or_no_ticket_default" || numericCost === 0) {
    return "免费";
  }
  const range = item.price_range;
  if (range && Number(range.min) > 0 && Number(range.max) > Number(range.min)) {
    return `约 ¥${Math.round(Number(range.min))}–¥${Math.round(Number(range.max))}`;
  }
  if (Number.isFinite(numericCost) && numericCost > 0) {
    const prefix = item.category === "food" ? "人均 " : "约 ";
    return `${prefix}¥${Math.round(numericCost)}`;
  }
  return "";
}

function renderActivityMeta(item = {}, displayTransport = "") {
  const tags = [];
  if (displayTransport) {
    tags.push(`<span>交通：${escapeHtml(displayTransport)}</span>`);
  }
  if (item.duration) {
    tags.push(`<span>耗时：${escapeHtml(item.duration)}</span>`);
  }
  if (item.rating) {
    tags.push(`<span>评分 ${escapeHtml(item.rating)}</span>`);
  }
  const compactPrice = formatCompactActivityPrice(item);
  if (compactPrice) {
    const priceTooltip = [formatPriceDisplay(item), item.cost_note].filter(Boolean).join(" · ");
    tags.push(`<span title="${escapeHtml(priceTooltip)}">${escapeHtml(compactPrice)}</span>`);
  }
  return tags.join("");
}

function renderSpotlightCards(items, kind = "activity", limit = 2, options = {}) {
  const list = (items || []).slice(0, limit);
  if (!list.length) return `<div class="empty-state">暂无推荐</div>`;
  const kindLabel = kind === "food" ? "美食推荐" : "精选景点";
  const group = kind === "food" ? "foods" : "attractions";
  return list
    .map((item, index) => {
      const hasImage = item.photo_url;
      const title = item.name || item.title || "未命名";
      const swatch = (title || kindLabel).slice(0, 2);
      return `
        <article class="spotlight-card ${escapeHtml(kind)}">
          <div class="spotlight-top-row">
            <div class="spotlight-kicker">${escapeHtml(kindLabel)}</div>
            <button type="button" class="mini-action-btn" data-add-candidate-group="${escapeHtml(group)}" data-add-candidate-index="${index}">+ 加入行程</button>
          </div>
          <div class="spotlight-media ${hasImage ? "" : "empty"}">
            ${
              hasImage
                ? `<img src="${escapeHtml(item.photo_url)}" alt="${escapeHtml(title)}" loading="lazy" />`
                : `<span>${escapeHtml(swatch)}</span>`
            }
          </div>
          <strong>${escapeHtml(title)}</strong>
          <p>${escapeHtml(item.address || item.description || "候选地点，需以现场和平台信息为准。")}</p>
          <small>${renderPoiMeta(item, options)}</small>
          <div class="social-proof">
            <span>${index + 1}</span>
            <em>高德参考</em>
          </div>
        </article>
      `;
    })
    .join("");
}

function ragModeLabel(mode) {
  return {
    hybrid_bm25_vector: "BM25 + 向量混合检索 (RRF)",
    bm25_metadata: "BM25 + 元数据加权检索",
    fallback: "知识库降级",
  }[mode] || "知识库检索";
}

function renderRagReferences(refs = [], meta = {}) {
  const list = Array.isArray(refs) ? refs : [];
  const header = `
    <div class="rag-meta-bar">
      <span>${escapeHtml(ragModeLabel(meta?.retrieval_mode))}${list.length ? ` · 命中 ${list.length} 条` : ""}</span>
      <button type="button" class="mini-action-btn" data-open-rag-modal="1">管理/上传攻略</button>
    </div>
  `;
  if (!list.length) {
    return `${header}<div class="empty-state">当前行程未命中特定攻略片段，可点击上方按钮上传自定义攻略笔记。</div>`;
  }
  const cards = list
    .map(
      (item) => `
        <article class="rag-ref-card">
          <div class="rag-ref-head">
            <strong>${escapeHtml(item.title || "攻略片段")}${item.section ? ` · ${escapeHtml(item.section)}` : ""}</strong>
            <span class="rag-origin-tag ${item.origin_type === "custom" ? "custom" : "builtin"}">${item.origin_type === "custom" ? "自定义" : "内置"}</span>
          </div>
          <p>${escapeHtml(item.content || "")}</p>
          <div class="rag-ref-foot">
            <span>城市：${escapeHtml(item.city || "通用")}</span>
            <span>匹配：${escapeHtml((item.match_reasons || []).join(" · ") || "关键词匹配")}</span>
            <span>相关度 ${escapeHtml(item.score ?? "-")}</span>
          </div>
        </article>
      `,
    )
    .join("");
  return `${header}<div class="rag-ref-list">${cards}</div>`;
}

function renderEditToolbar() {
  if (!editMode) return "";
  return `
    <div class="edit-toolbar">
      <div class="edit-toolbar-group">
        <button type="button" class="toolbar-btn primary" data-toolbar-action="add-item">+ 搜索/添加地点</button>
        <button type="button" class="toolbar-btn" data-toolbar-action="add-day">+ 新增一天</button>
        <button type="button" class="toolbar-btn" data-toolbar-action="reset-times">重排默认时段</button>
      </div>
      <div class="edit-toolbar-group">
        <button type="button" class="toolbar-btn" data-toolbar-action="undo" ${undoStack.length ? "" : "disabled"}>撤销 (${undoStack.length})</button>
        <button type="button" class="toolbar-btn" data-toolbar-action="redo" ${redoStack.length ? "" : "disabled"}>重做 (${redoStack.length})</button>
      </div>
      <div class="edit-toolbar-tip">支持按住左侧 ⋮⋮ 拖拽排序或跨天移动；点“编辑”可直接修改时间、标题、备注与单价预算；不会自动重跑 Agent。</div>
    </div>
  `;
}

function renderFeaturedHotel(hotels = {}, hotelArea = "") {
  const candidates = Array.isArray(hotels.candidates) ? hotels.candidates : [];
  const featured =
    (hotels.selected_id && candidates.find((item) => item.id === hotels.selected_id)) ||
    candidates[0] ||
    null;
  if (!featured) {
    return `
      <div class="hotel-featured">
        <strong>按片区筛选合适酒店</strong>
        <span>${escapeHtml(hotelArea || "暂无酒店候选")}</span>
      </div>
    `;
  }
  const title = featured.name || featured.title || "酒店候选";
  const metaHtml = renderHotelMeta(featured, { kind: "hotel", compact: true });
  return `
    <div class="hotel-featured">
      <div class="hotel-featured-head">
        <strong>${escapeHtml(title)}</strong>
        ${hotels.selected_id ? `<span class="mini-badge selected"><span class="badge-check" aria-hidden="true">✓</span>当前入住</span>` : ""}
      </div>
      <span>${escapeHtml(featured.address || hotelArea || "高德酒店 POI 参考")}</span>
      ${metaHtml ? `<small>${metaHtml}</small>` : ""}
    </div>
  `;
}

function renderPlanResult(data, options = {}) {
  const prefs = data.preferences || {};
  const hotels = data.hotels || {};
  const pois = data.pois || {};
  const recommendedMode = modeLabel(data.intercity_transport?.recommended || "");
  const planningMode = planningModeLabel(data);
  const hotelArea = hotelAreaRecommendation(hotels, prefs);
  const activitySpotlights = renderSpotlightCards(pois.attractions, "activity", 4);
  const foodSpotlights = renderSpotlightCards(pois.foods, "food", 4);
  const qualityScore = data.quality_review?.overall_score ?? "-";
  const routeSource = qualitySourceLabel(data.quality_review?.source);
  const routeSupport = `
    ${renderQualityReview(data.quality_review)}
  `;
  const poiSupport = `
    <div class="spotlight-grid">
      ${activitySpotlights}
      ${foodSpotlights}
    </div>
    <details class="candidate-drawer">
      <summary>查看全部候选（可直接一键加入行程）</summary>
      <div class="poi-columns">
        <div>
          <h4>景点/活动</h4>
          <div class="mini-list">${renderNamedItems(pois.attractions, 8, { group: "attractions" })}</div>
        </div>
        <div>
          <h4>地方美食</h4>
          <div class="mini-list">${renderNamedItems(pois.foods, 8, { group: "foods" })}</div>
        </div>
      </div>
    </details>
  `;
  const versionBadge =
    Number(data.version) > 1 ? ` · v${escapeHtml(data.version)} 已按追问更新` : "";
  const currentPace = prefs.preferenceProfile?.pace || "标准";
  const targetBudgetLabel = prefs.budget
    ? `目标预算 ¥${Number(prefs.budget).toLocaleString("zh-CN")}`
    : "";
  planResult.hidden = false;
  setPlannedMode(true);
  planResult.innerHTML = `
    <div class="workbench-page travel-board">
      <section id="overviewSection" class="overview-hero">
        <div class="hero-main">
          <div class="hero-kicker"><span class="hero-status-dot"></span>规划完成 · ${escapeHtml(planningMode)}${versionBadge}</div>
          <h3>${escapeHtml(prefs.destinationCity || "")}旅行计划</h3>
          <p class="hero-description">路线、地点、天气与预算已经整理好，接下来只需要按你的节奏出发。</p>
          <div class="hero-meta">
            <span>${escapeHtml(prefs.startDate || "日期待定")} 出发</span>
            <span>${escapeHtml(prefs.days || "-")} 天 · ${escapeHtml(prefs.travelers || "-")} 人</span>
            <span>${escapeHtml(currentPace)}节奏</span>
            ${targetBudgetLabel ? `<span>${escapeHtml(targetBudgetLabel)}</span>` : ""}
            <span>${escapeHtml(recommendedMode || "主交通待定")}</span>
          </div>
        </div>
        <div class="hero-side">
          <div class="hero-route-label">本次路线</div>
          <strong class="hero-route">${escapeHtml(prefs.originCity || "出发地")} <span>→</span> ${escapeHtml(prefs.destinationCity || "目的地")}</strong>
          <div class="hero-tags">
            <strong>${escapeHtml(prefs.hotelLevel || "舒适")}档住宿</strong>
            <strong>${escapeHtml((prefs.interests || []).join("、") || "经典景点")}</strong>
            <strong>${escapeHtml(budgetStatusLabel(data.budget || {}))}</strong>
          </div>
        </div>
      </section>

      <section id="routeOptionsSection" class="route-options-panel" aria-labelledby="routeComparisonTitle">
        <div class="route-options-head">
          <div>
            <span class="route-options-kicker">跨城方案对比</span>
            <strong id="routeComparisonTitle">路线对比</strong>
          </div>
          <small>点击卡片即可切换主交通方式</small>
        </div>
        <div class="route-grid route-grid--hero">${renderTransportCards(data.intercity_transport, prefs, { compact: true })}</div>
      </section>

      <section class="signal-grid" aria-label="旅行摘要">
        <article class="signal-card signal-card--route">
          <div class="signal-card-head"><span class="signal-eyebrow">路线体检</span><span class="signal-icon" aria-hidden="true">↗</span></div>
          <div class="route-score-line"><strong data-countup-int="${escapeHtml(qualityScore)}">${escapeHtml(qualityScore)}</strong><span>/ 100</span><small>${escapeHtml(routeSource)}</small></div>
          <div class="signal-tags"><span>推荐：${escapeHtml(recommendedMode || "主交通待定")}</span><span>低摩擦衔接</span></div>
          <details class="inline-details route-health-details">
            <summary>查看路线体检详情</summary>
            <div class="route-health-details-body">${routeSupport}</div>
          </details>
        </article>

        <article id="budgetSection" class="signal-card signal-card--budget">
          <div class="signal-card-head"><span class="signal-eyebrow">预算大盘</span><span class="signal-icon" aria-hidden="true">¥</span></div>
          <div class="signal-money" data-countup-money="${escapeHtml(data.budget?.total ?? "")}">${formatMoney(data.budget?.total)}</div>
          <div class="signal-status">${escapeHtml(expectedSpendLabel(data.budget || {}))}</div>
          <div class="budget-spark" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
          <details class="inline-details budget-details">
            <summary>查看费用构成</summary>
            <div class="budget-breakdown">${renderBudget(data.budget || {}, { compact: true, showTotal: false, showAdvice: false, showSources: false })}</div>
          </details>
          ${renderBudgetAdjustments(data.budget_adjustments)}
        </article>

        <article id="weatherSection" class="signal-card signal-card--weather">
          <div class="signal-card-head"><span class="signal-eyebrow">天气与穿衣</span><span class="signal-icon" aria-hidden="true">☼</span></div>
          ${renderWeatherSignal(data.weather, data.weather_advice, prefs)}
        </article>

        <article id="hotelSection" class="signal-card signal-card--stay">
          <div class="signal-card-head"><span class="signal-eyebrow">住宿策略</span><span class="signal-icon" aria-hidden="true">⌂</span></div>
          <strong class="signal-card-title">${escapeHtml(hotelArea || "按片区筛选酒店")}</strong>
          ${renderFeaturedHotel(hotels, hotelArea)}
          <details class="inline-details hotel-candidates-details">
            <summary>查看匹配候选</summary>
            <div class="mini-list">${renderNamedItems(hotels.candidates, 4, { kind: "hotel", hotelLevel: prefs.hotelLevel, compact: true })}</div>
          </details>
        </article>
      </section>

      <section id="mapSection" class="result-card map-card map-card--wide">
        <div class="section-heading-row compact-heading"><div><div class="section-kicker">行程点位总览</div><div class="section-title">地图视图</div></div><span class="section-caption">按行程顺序串联</span></div>
        ${renderMap(data.map || {})}
      </section>

      <div class="content-grid">
        <section id="daysSection" class="result-card day-section">
          <div class="section-heading-row">
            <div>
              <div class="section-kicker">按日动线编排</div>
              <div class="section-title">每日行程</div>
            </div>
            ${
              !editMode
                ? `<button type="button" class="mini-action-btn" data-quick-enter-edit="1">自由编辑行程</button>`
                : `<span class="section-caption">编辑中 · 拖拽或点击卡片调整</span>`
            }
          </div>
          ${renderEditToolbar()}
          ${renderItineraryDays(data.itinerary_days)}
        </section>

        <aside class="support-dock" aria-label="支持信息">
          <section id="poiSection" class="result-card recommendation-card">
            <div class="section-heading-row compact-heading"><div><div class="section-kicker">高德高分候选</div><div class="section-title">精选推荐</div></div><span class="section-caption">景点与餐饮</span></div>
            ${poiSupport}
          </section>
          <section id="ragSection" class="result-card rag-card">
            <div class="section-heading-row compact-heading"><div><div class="section-kicker">混合检索攻略</div><div class="section-title">攻略知识参考</div></div><span class="section-caption">动线与避坑</span></div>
            ${renderRagReferences(data.rag_references, data.rag_meta)}
          </section>
        </aside>
      </div>
    </div>
  `;
  initInteractiveMap(data.map || {});
  enhanceRenderedResult({ animate: !options.preserveScroll });
  if (!options.preserveScroll) scrollWorkspaceToTop();
}

function animateCountUp(node, targetNum, formatter) {
  if (!node || !Number.isFinite(targetNum) || targetNum <= 0) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const duration = 520;
  const start = performance.now();
  const tick = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = Math.round(targetNum * eased);
    node.textContent = formatter(current);
    if (progress < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function observeResultSections() {
  if (sectionScrollObserver) {
    sectionScrollObserver.disconnect();
    sectionScrollObserver = null;
  }
  if (!("IntersectionObserver" in window)) return;
  const targets = Array.from(navLinks)
    .map((btn) => document.getElementById(btn.dataset.scrollTarget))
    .filter(Boolean);
  if (!targets.length) return;
  sectionScrollObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (!visible.length) return;
      const activeId = visible[0].target.id;
      navLinks.forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.scrollTarget === activeId);
      });
    },
    { rootMargin: "-15% 0px -65% 0px", threshold: 0.05 },
  );
  targets.forEach((el) => sectionScrollObserver.observe(el));
}

function enhanceRenderedResult(options = {}) {
  observeResultSections();
  const hasLucian = Boolean(window.LucianMotion && typeof window.LucianMotion.enhancePlan === "function");
  if (hasLucian) {
    window.LucianMotion.enhancePlan(planResult, { animate: Boolean(options.animate) });
  }
  if (!options.animate) return;
  const blocks = planResult.querySelectorAll(
    ".overview-hero, .route-options-panel, .signal-card, .map-card, .day-card, .recommendation-card, .rag-card",
  );
  blocks.forEach((el, idx) => {
    el.classList.add("stagger-item");
    el.style.setProperty("--stagger-delay", `${Math.min(idx * 45, 360)}ms`);
  });
  if (hasLucian) return;
  const moneyNode = planResult.querySelector("[data-countup-money]");
  if (moneyNode) {
    const val = Number(moneyNode.dataset.countupMoney);
    if (Number.isFinite(val) && val > 0) {
      animateCountUp(moneyNode, val, (n) => `¥${n.toLocaleString("zh-CN")}`);
    }
  }
  const scoreNode = planResult.querySelector("[data-countup-int]");
  if (scoreNode) {
    const val = Number(scoreNode.dataset.countupInt);
    if (Number.isFinite(val) && val > 0) {
      animateCountUp(scoreNode, val, (n) => String(n));
    }
  }
}

function renderCurrentPlanFromState(options = {}) {
  if (!currentPlanData) {
    renderEmptyResult();
    setActiveTab("result", { skipSave: true });
    return false;
  }
  currentMarkdown = currentMarkdown || buildMarkdownFromPlan(currentPlanData);
  if (editPlanButton) editPlanButton.textContent = editMode ? "完成编辑" : "编辑行程";
  renderPlanResult(currentPlanData, { preserveScroll: options.preserveScroll });
  renderMarkdownResult(currentMarkdown);
  setTrace(currentTrace, { skipSave: true });
  setActiveTab(activeTabName || "result", { skipSave: true });
  if (!options.skipSave) saveSessionSnapshot();
  return true;
}

function renderSavedHomeState() {
  isPlanningActive = false;
  appShell.classList.remove("has-plan", "show-inputs", "mobile-followup-open");
  if (homeStage) homeStage.hidden = false;
  if (workbenchGrid) workbenchGrid.hidden = true;
  if (mainTabsBar) mainTabsBar.hidden = true;
  if (planSkeleton) planSkeleton.hidden = true;
  resultNavPanel.hidden = true;
  if (inputPanels) inputPanels.hidden = false;
  if (backHomeButton) backHomeButton.hidden = true;
  if (editPlanButton) editPlanButton.hidden = true;
  if (exportDropdown) exportDropdown.hidden = true;
  if (exportMenu) exportMenu.hidden = true;
  if (modifyPanel) modifyPanel.open = false;
  if (savedSessionBanner) savedSessionBanner.hidden = !currentPlanData;
  syncFollowupVisibility();
  activeTabName = "result";
  saveSessionSnapshot();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function restoreSessionSnapshot() {
  const snapshot = loadSessionSnapshot();
  if (!snapshot) return false;
  sessionId = snapshot.sessionId || createSessionId();
  currentPlanData = snapshot.currentPlanData ? normalizePlanData(clonePlan(snapshot.currentPlanData)) : null;
  currentMarkdown = snapshot.currentMarkdown || "";
  editMode = Boolean(snapshot.editMode);
  budgetAdjusted = Boolean(snapshot.budgetAdjusted);
  activeTabName = ["result", "markdown"].includes(snapshot.activeTab) ? snapshot.activeTab : "result";
  currentTrace = Array.isArray(snapshot.trace) ? clonePlan(snapshot.trace) : [];
  restoreFollowupMessages(snapshot.followupMessages);
  if (currentPlanData) {
    renderCurrentPlanFromState({ skipSave: true, preserveScroll: true });
  } else {
    renderEmptyResult();
    setTrace(currentTrace, { skipSave: true });
    setActiveTab("result", { skipSave: true });
  }
  return true;
}
