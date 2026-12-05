// TravelMind · Leaflet 交互地图与客户端地图/市内交通重算
function destroyInteractiveMap() {
  if (!activeInteractiveMap) return;
  try {
    if (activeInteractiveMap.resizeObserver) {
      activeInteractiveMap.resizeObserver.disconnect();
    }
    if (activeInteractiveMap.map) {
      activeInteractiveMap.map.remove();
    }
  } catch (err) {
    // 忽略卸载过程中的 Leaflet 清理异常
  }
  activeInteractiveMap = null;
}

function mapPointTone(category = "") {
  return (
    {
      activity: "activity",
      attraction: "activity",
      food: "food",
      dining: "food",
      hotel: "hotel",
      lodging: "hotel",
      transfer: "transport",
      transport: "transport",
    }[String(category).toLowerCase()] || "activity"
  );
}

function mapSourceLabel(source = "") {
  return (
    {
      amap_poi: "高德 POI",
      hotel_poi: "酒店 POI",
      transport_hub: "交通枢纽",
      city_center: "城市中心",
      hotel_area: "住宿区域",
      derived: "邻近点位",
      missing: "未定位",
    }[source] || "位置参考"
  );
}

function validMapMarkers(mapData) {
  return (mapData?.markers || []).filter(
    (m) =>
      Number.isFinite(Number(m?.lng)) &&
      Number.isFinite(Number(m?.lat)) &&
      Number(m.lng) >= -180 &&
      Number(m.lng) <= 180 &&
      Number(m.lat) >= -90 &&
      Number(m.lat) <= 90,
  );
}

function renderMap(mapData) {
  const markers = mapData?.markers || [];
  const geoMarkers = validMapMarkers(mapData);
  const fallbackPoints = mapData?.fallback_points || [];
  const canUseInteractive = Boolean(window.L && geoMarkers.length > 0);
  const dayNumbers = Array.from(
    new Set(
      geoMarkers
        .map((m) => Number(m.day))
        .filter((d) => Number.isFinite(d) && d > 0),
    ),
  ).sort((a, b) => a - b);

  const pointRows = markers.length
    ? markers.map((marker, idx) => ({
        index: idx,
        label: marker.label || String(idx + 1),
        title: marker.title,
        day: Number(marker.day) || 0,
        hasCoords: Number.isFinite(Number(marker?.lng)) && Number.isFinite(Number(marker?.lat)),
        tone: mapPointTone(marker.category || marker.place_source),
        meta: `第 ${marker.day || "-"} 天 · ${marker.time || ""} · ${mapSourceLabel(marker.location_source)}`,
      }))
    : fallbackPoints.map((title, index) => ({
        index,
        label: String(index + 1),
        title,
        day: 0,
        hasCoords: false,
        tone: "activity",
        meta: "暂无坐标，按候选点展示",
      }));

  const markerRows = pointRows
    .map(
      (point) => `
        <button
          type="button"
          class="map-point map-point--${point.tone}${point.hasCoords ? " is-clickable" : ""}"
          ${point.hasCoords ? `data-map-focus-index="${point.index}"` : ""}
        >
          <span aria-hidden="true">${escapeHtml(point.label)}</span>
          <strong>${escapeHtml(point.title)}</strong>
          <em>${escapeHtml(point.meta)}</em>
        </button>
      `,
    )
    .join("");

  const previewRows = pointRows
    .map(
      (point) => `
        <button
          type="button"
          class="map-chip map-chip--${point.tone}${point.hasCoords ? " is-clickable" : ""}"
          title="${escapeHtml(point.meta)}${point.hasCoords ? "（点击在地图中定位）" : ""}"
          data-map-day="${point.day}"
          ${point.hasCoords ? `data-map-focus-index="${point.index}"` : ""}
        >
          <b>${escapeHtml(point.label)}</b><span>${escapeHtml(point.title)}</span>
        </button>
      `,
    )
    .join("");

  const dayFilterBar =
    canUseInteractive && dayNumbers.length > 0
      ? `
        <div class="map-toolbar" role="toolbar" aria-label="地图视图控制">
          <div class="map-day-pills">
            <button type="button" class="map-day-pill active" data-map-filter-day="all">全部 (${geoMarkers.length})</button>
            ${dayNumbers
              .map((d) => {
                const cnt = geoMarkers.filter((m) => Number(m.day) === d).length;
                return `<button type="button" class="map-day-pill" data-map-filter-day="${d}">第 ${d} 天 (${cnt})</button>`;
              })
              .join("")}
          </div>
          <button type="button" class="map-fit-btn" data-map-action="fit-all" title="重置视野，显示全部标点">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 3h6v6" />
              <path d="M9 21H3v-6" />
              <path d="m21 3-7 7" />
              <path d="m3 21 7-7" />
            </svg>
            <span>全景</span>
          </button>
        </div>
      `
      : "";

  const frameContent = canUseInteractive
    ? `<div id="interactiveMapCanvas" class="interactive-map-canvas" aria-label="可交互行程地图"></div>`
    : mapData?.image_url
      ? `<img src="${escapeHtml(mapData.image_url)}" alt="高德景点地图" loading="lazy" />`
      : `<div class="map-placeholder">地图暂不可用</div>`;

  const noteText = canUseInteractive
    ? "支持滚轮缩放与拖拽平移；点击下方任意标点可快速定位，或按天筛选查看当天动线。"
    : `${(mapData?.notes || [])[0] || "地图点位来自高德 POI 参考坐标。"}`;

  return `
    ${dayFilterBar}
    <div class="map-frame${canUseInteractive ? " map-frame--interactive" : ""}">
      ${frameContent}
    </div>
    <div class="map-chip-list">${previewRows || `<div class="empty-state">暂无地图点位</div>`}</div>
    <details class="map-points-drawer">
      <summary>查看全部点位（${pointRows.length} 个）</summary>
      <div class="map-point-list">${markerRows || `<div class="empty-state">暂无地图点位</div>`}</div>
    </details>
    <p class="map-note">${escapeHtml(noteText)}</p>
  `;
}

function renderInteractiveMapLayer(dayFilter = "all", options = {}) {
  if (!activeInteractiveMap || !window.L) return;
  const state = activeInteractiveMap;
  const L = window.L;
  const targetDay = dayFilter === "all" ? "all" : Number(dayFilter);
  state.activeDay = targetDay;

  state.markersLayer.clearLayers();
  state.routeLayer.clearLayers();
  state.markerByIndex.clear();

  const visible = state.allMarkers.filter(
    (entry) => targetDay === "all" || Number(entry.marker.day) === targetDay,
  );

  // 更新顶部按天筛选按钮与下方 chip 提示态
  planResult.querySelectorAll("[data-map-filter-day]").forEach((btn) => {
    const val = btn.dataset.mapFilterDay === "all" ? "all" : Number(btn.dataset.mapFilterDay);
    btn.classList.toggle("active", val === targetDay);
  });
  planResult.querySelectorAll(".map-chip[data-map-day]").forEach((chip) => {
    const chipDay = Number(chip.dataset.mapDay);
    chip.classList.toggle("is-dimmed", targetDay !== "all" && chipDay > 0 && chipDay !== targetDay);
  });

  if (!visible.length) return;

  // 绘制按顺序串联的平滑路线虚线
  const latLngs = visible.map((entry) => [Number(entry.marker.lat), Number(entry.marker.lng)]);
  if (latLngs.length >= 2) {
    L.polyline(latLngs, {
      color: "#0b7285",
      weight: 3.2,
      opacity: 0.72,
      dashArray: "7 7",
      lineCap: "round",
      lineJoin: "round",
    }).addTo(state.routeLayer);
  }

  // 绘制自定义编号气泡标点
  visible.forEach((entry) => {
    const m = entry.marker;
    const tone = mapPointTone(m.category || m.place_source);
    const labelText = escapeHtml(m.label || String(entry.index + 1));
    const icon = L.divIcon({
      className: "tm-map-pin-wrap",
      html: `<div class="tm-map-pin tm-map-pin--${tone}" data-pin-index="${entry.index}"><span>${labelText}</span></div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -18],
    });
    const popupHtml = `
      <div class="tm-map-popup">
        <div class="tm-map-popup-head">
          <span class="tm-map-popup-badge tm-map-popup-badge--${tone}">${labelText}</span>
          <strong>${escapeHtml(m.title || "未命名地点")}</strong>
        </div>
        <div class="tm-map-popup-meta">第 ${escapeHtml(m.day || "-")} 天 · ${escapeHtml(m.time || "行程节点")}</div>
        <div class="tm-map-popup-src">${escapeHtml(mapSourceLabel(m.location_source))}</div>
      </div>
    `;
    const leafletMarker = L.marker([Number(m.lat), Number(m.lng)], { icon })
      .bindPopup(popupHtml, { className: "tm-leaflet-popup", maxWidth: 260 })
      .addTo(state.markersLayer);

    leafletMarker.on("click", () => {
      highlightMapSelection(entry.index);
    });
    state.markerByIndex.set(entry.index, leafletMarker);
  });

  if (options.skipFit) return;
  if (latLngs.length === 1) {
    state.map.setView(latLngs[0], 15, { animate: Boolean(options.animate) });
  } else {
    const bounds = L.latLngBounds(latLngs);
    if (options.animate) {
      state.map.flyToBounds(bounds, { padding: [44, 44], maxZoom: 15, duration: 0.6 });
    } else {
      state.map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15 });
    }
  }
}

function highlightMapSelection(index) {
  if (!planResult) return;
  planResult.querySelectorAll(".map-chip.is-active, .map-point.is-active").forEach((el) => {
    el.classList.remove("is-active");
  });
  planResult.querySelectorAll(`[data-map-focus-index="${index}"]`).forEach((el) => {
    el.classList.add("is-active");
  });
  planResult.querySelectorAll(".tm-map-pin.is-active").forEach((el) => {
    el.classList.remove("is-active");
  });
  const activePin = planResult.querySelector(`.tm-map-pin[data-pin-index="${index}"]`);
  if (activePin) {
    activePin.classList.add("is-active");
  }
}

function focusInteractiveMapMarker(index) {
  if (!activeInteractiveMap) return;
  const state = activeInteractiveMap;
  const entry = state.allMarkers.find((item) => item.index === index);
  if (!entry) return;

  // 如果当前按天筛选屏蔽了该点，先切换到全部视图
  if (state.activeDay !== "all" && Number(entry.marker.day) !== state.activeDay) {
    renderInteractiveMapLayer("all", { skipFit: true });
  }

  const leafletMarker = state.markerByIndex.get(index);
  if (!leafletMarker) return;
  const latLng = [Number(entry.marker.lat), Number(entry.marker.lng)];
  state.map.flyTo(latLng, Math.max(state.map.getZoom(), 14), { duration: 0.65 });
  setTimeout(() => {
    leafletMarker.openPopup();
    highlightMapSelection(index);
  }, 220);
}

function initInteractiveMap(mapData) {
  destroyInteractiveMap();
  const container = document.querySelector("#interactiveMapCanvas");
  if (!container || !window.L) return;
  const rawMarkers = mapData?.markers || [];
  const allMarkers = rawMarkers
    .map((marker, index) => ({ marker, index }))
    .filter(
      ({ marker }) =>
        Number.isFinite(Number(marker?.lng)) &&
        Number.isFinite(Number(marker?.lat)) &&
        Number(marker.lng) >= -180 &&
        Number(marker.lng) <= 180 &&
        Number(marker.lat) >= -90 &&
        Number(marker.lat) <= 90,
    );
  if (!allMarkers.length) return;

  const L = window.L;
  const map = L.map(container, {
    zoomControl: true,
    attributionControl: false,
    scrollWheelZoom: true,
    preferCanvas: false,
  });

  // 高德标准高清中文瓦片（GCJ-02 坐标系，与高德 POI 经纬度完全对齐零偏移）
  L.tileLayer(
    "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}",
    {
      subdomains: ["1", "2", "3", "4"],
      minZoom: 3,
      maxZoom: 18,
      crossOrigin: true,
    },
  ).addTo(map);

  const routeLayer = L.layerGroup().addTo(map);
  const markersLayer = L.layerGroup().addTo(map);
  activeInteractiveMap = {
    map,
    routeLayer,
    markersLayer,
    markerByIndex: new Map(),
    allMarkers,
    activeDay: "all",
    resizeObserver: null,
  };

  renderInteractiveMapLayer("all", { animate: false });

  // 监听容器尺寸变化（如收起右侧追问栏、窗口缩放），自动重算瓦片视野
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      if (activeInteractiveMap?.map) {
        activeInteractiveMap.map.invalidateSize({ pan: false });
      }
    });
    ro.observe(container);
    activeInteractiveMap.resizeObserver = ro;
  }
}


function rebuildClientMap(data) {
  const markers = [];
  const staticMarkerLimit = data.map?.static_marker_limit || 10;
  const center = data.map?.center || findFirstClientPoint(data);
  let lastPoint = center;
  (data.itinerary_days || []).forEach((day) => {
    (day.items || []).forEach((item) => {
      const resolved = resolveClientMapPoint(item, center, lastPoint);
      if (!resolved.point) {
        item.location_source = "missing";
        item.map_label = "";
        item.map_included = false;
        return;
      }
      const point = resolved.point;
      const label = String(markers.length + 1);
      item.location_point = point;
      item.location_source = resolved.source;
      item.map_label = label;
      item.map_included = true;
      lastPoint = point;
      markers.push({
        id: item.id,
        label,
        title: item.location || item.title,
        day: day.day,
        time: item.time,
        lng: Number(point.lng.toFixed(6)),
        lat: Number(point.lat.toFixed(6)),
        category: item.category || "activity",
        location_source: resolved.source,
      });
    });
  });

  if (!markers.length) {
    data.map = {
      provider_status: "fallback",
      image_url: "",
      center: null,
      markers: [],
      path: [],
      fallback_points: (data.itinerary_days || [])
        .flatMap((day) => day.items || [])
        .map((item) => item.location || item.title)
        .filter(Boolean),
      static_marker_limit: staticMarkerLimit,
      notes: ["当前编辑后的行程暂无可用坐标，暂以点位顺序列表展示。"],
    };
    return;
  }

  const staticMarkers = markers.slice(0, staticMarkerLimit);
  const markerParam = staticMarkers.map((marker) => `${marker.lng},${marker.lat},${marker.label}`).join(";");
  const pathParam = staticMarkers.map((marker) => `${marker.lng},${marker.lat}`).join(";");
  data.map = {
    provider_status: "amap_static",
    image_url: `/api/map-static?plan_id=${encodeURIComponent(data.plan_id || "edited")}&markers=${encodeURIComponent(markerParam)}&path=${encodeURIComponent(pathParam)}&title=${encodeURIComponent(data.preferences?.destinationCity || "")}`,
    center: {
      lng: markers.reduce((sum, marker) => sum + marker.lng, 0) / markers.length,
      lat: markers.reduce((sum, marker) => sum + marker.lat, 0) / markers.length,
    },
    markers,
    path: markers.map((marker) => ({ lng: marker.lng, lat: marker.lat })),
    static_marker_limit: staticMarkerLimit,
    notes: ["地图点位已按当前手动调整后的每日行程同步更新。"],
  };
}

function findFirstClientPoint(data) {
  const items = (data.itinerary_days || []).flatMap((day) => day.items || []);
  for (const item of items) {
    const point = normalizeClientPoint(item.location_point);
    if (point) return point;
  }
  return data.map?.center || null;
}

function normalizeClientPoint(point) {
  if (!point || typeof point.lng !== "number" || typeof point.lat !== "number") return null;
  if (point.lng < -180 || point.lng > 180 || point.lat < -90 || point.lat > 90) return null;
  return { lng: point.lng, lat: point.lat };
}

function resolveClientMapPoint(item, center, lastPoint) {
  const direct = normalizeClientPoint(item.location_point);
  if (direct) {
    let source = item.location_source || item.place_source || "amap_poi";
    if (source === "missing") source = item.place_source || "amap_poi";
    return { point: direct, source };
  }
  const text = `${item.title || ""}${item.location || ""}`;
  if (["planning_note", "transport_note"].includes(item.place_source) || item.is_real_place === false) {
    return { point: null, source: "missing" };
  }
  if (item.category === "transfer" && center && item.place_source === "transport_hub") return { point: center, source: "city_center" };
  if ((text.includes("酒店") || text.includes("休整") || item.category === "hotel") && center) {
    return { point: center, source: "hotel_area" };
  }
  if (item.is_real_place && lastPoint) return { point: lastPoint, source: "derived" };
  if (item.is_real_place && center) return { point: center, source: "city_center" };
  return { point: null, source: "missing" };
}

function clientDistanceKm(start, end) {
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const lat1 = toRad(start.lat);
  const lat2 = toRad(end.lat);
  const deltaLat = lat2 - lat1;
  const deltaLng = toRad(end.lng - start.lng);
  const haversine =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return Math.max(0.05, 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)));
}

function formatClientDistance(distanceKm) {
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000)} m`;
  return `${distanceKm.toFixed(1)} km`;
}

function fallbackClientDuration(mode, distanceKm) {
  const speed = { walking: 4.5, bicycling: 12, transit: 18, driving: 25, taxi: 25 }[mode] || 18;
  const buffer = { transit: 8, driving: 8, taxi: 5 }[mode] || 0;
  const minutes = Math.max(3, Math.round((distanceKm / speed) * 60 + buffer));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

function selectClientLocalMode(modes = [], distanceKm) {
  const available = Array.from(new Set(modes));
  if (available.includes("walking") && distanceKm <= 1.2) return "walking";
  if (available.includes("bicycling") && distanceKm <= 5) return "bicycling";
  if (distanceKm > 25) {
    if (available.includes("taxi")) return "taxi";
    if (available.includes("driving")) return "driving";
  }
  return ["transit", "driving", "taxi", "walking", "bicycling"].find((mode) => available.includes(mode)) || "taxi";
}

function clientSegmentPrice(mode, distanceKm) {
  if (mode === "taxi") {
    const amount = Math.round(Math.max(12, 8 + distanceKm * 2.8));
    return { amount, text: `约 ¥${amount}/车，距离规则估算`, unit: "party" };
  }
  if (mode === "transit") {
    const amount = Math.round(Math.max(2, Math.min(12, distanceKm * 1.2 + 2)));
    return { amount, text: `约 ¥${amount}/人，规则估算`, unit: "person" };
  }
  if (mode === "driving") {
    const amount = Math.round(Math.max(3, distanceKm * 0.9));
    return { amount, text: `约 ¥${amount}/车，油电规则估算，停车另计`, unit: "party" };
  }
  return { amount: 0, text: "¥0，慢行接驳", unit: "person" };
}

function applyClientRouteJudgement(segment, modes = []) {
  const distanceKm = segmentDistanceKm(segment);
  const minutes = parseDurationMinutes(segment.duration || segment.summary);
  const available = Array.from(new Set(modes));
  const tooLongTransit = segment.mode === "transit" && (minutes > 90 || distanceKm > 35);
  const veryFar = distanceKm > 60;
  if (veryFar || tooLongTransit) {
    if (!veryFar && (available.includes("taxi") || available.includes("driving"))) {
      const mode = available.includes("taxi") ? "taxi" : "driving";
      const price = clientSegmentPrice(mode, distanceKm);
      return {
        ...segment,
        mode,
        mode_label: modeLabel(mode),
        duration: fallbackClientDuration(mode, distanceKm),
        price: price.text,
        cost_estimate: price.amount,
        cost_unit: price.unit,
        source: "rule_fallback",
        status: "mode_switched",
        judge_source: "rule_fallback",
        judge_decision: "switch_mode",
        risk_level: "medium",
        judge_reason: "手动编辑后规则兜底：公共交通距离或耗时过长，已改用更省时方式估算。",
        warning: "打车/自驾费用为距离规则估算，不代表实时价格。",
      };
    }
    return {
      ...segment,
      status: "impractical",
      price: "建议重排，不估算",
      cost_estimate: 0,
      judge_source: "rule_fallback",
      judge_decision: "mark_impractical",
      risk_level: "high",
      judge_reason: "手动编辑后规则兜底：该段距离或公交耗时过长，建议替换或重排景点。",
      warning: "路线待重新规划，不建议作为同一天相邻移动。",
    };
  }
  return {
    ...segment,
    judge_source: segment.judge_source || "rule_fallback",
    judge_decision: segment.judge_decision || "accept",
    risk_level: segment.risk_level || "low",
    judge_reason: segment.judge_reason || "手动编辑后路线距离和耗时在可接受范围内。",
  };
}

function clientSegmentPlace(item) {
  if (item.is_real_place === false) return null;
  if (["planning_note", "transport_note", "llm_suggestion"].includes(item.place_source)) return null;
  const point = normalizeClientPoint(item.location_point);
  const detail = String(item.address || item.location || item.title || "").trim();
  if (!point || !detail) return null;
  return { item, point, detail };
}

function rebuildClientLocalTransport(data) {
  if (!data.local_transport) data.local_transport = { recommended_modes: [], notes: [], segments: [] };
  const modes = data.local_transport.recommended_modes || [];
  const segments = [];
  (data.itinerary_days || []).forEach((day) => {
    (day.items || []).forEach((item) => {
      delete item.arrival_transport_segment;
    });
    const places = (day.items || []).map(clientSegmentPlace).filter(Boolean);
    places.slice(1).forEach((place, index) => {
      const previous = places[index];
      const distanceKm = clientDistanceKm(previous.point, place.point);
      const mode = selectClientLocalMode(modes, distanceKm);
      const price = clientSegmentPrice(mode, distanceKm);
      const segment = applyClientRouteJudgement({
        day: day.day,
        from_detail: previous.detail,
        to_detail: place.detail,
        from_item_id: previous.item.id || "",
        to_item_id: place.item.id || "",
        mode,
        mode_label: modeLabel(mode),
        duration: fallbackClientDuration(mode, distanceKm),
        distance: formatClientDistance(distanceKm),
        distance_km: Number(distanceKm.toFixed(2)),
        price: price.text,
        cost_estimate: price.amount,
        cost_unit: price.unit,
        summary: `${modeLabel(mode)}：${previous.detail} → ${place.detail}，约 ${formatClientDistance(distanceKm)}。`,
        source: "rule_fallback",
        status: "edited",
        warning: "手动编辑后按距离规则估算，未重新调用高德路线。",
      }, modes);
      segments.push(segment);
      place.item.arrival_transport_segment = {
        from_detail: segment.from_detail,
        to_detail: segment.to_detail,
        mode: segment.mode,
        mode_label: segment.mode_label,
        duration: segment.duration,
        distance: segment.distance,
        price: segment.price,
        summary: segment.summary,
        source: segment.source,
        status: segment.status,
        warning: segment.warning,
        judge_source: segment.judge_source,
        judge_decision: segment.judge_decision,
        risk_level: segment.risk_level,
        judge_reason: segment.judge_reason,
        replacement_candidate_id: segment.replacement_candidate_id,
      };
    });
  });
  const notes = (data.local_transport.notes || []).filter((note) => !String(note).includes("手动编辑后"));
  if (segments.length) notes.push("手动编辑后，目的地内路线已按当前行程顺序用距离规则重算。");
  data.local_transport = { ...data.local_transport, notes, segments };
}
