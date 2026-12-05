// TravelMind · 目的地优先天气解析、动态 SVG 图标与天气详情渲染
function normalizeCityKey(city = "") {
  return String(city || "").trim().replace(/(?:市|特别行政区|地区|盟|自治州)$/u, "");
}

function sortWeatherEntries(weather = {}, prefs = {}) {
  const entries = Object.entries(weather || {}).filter(([, text]) => Boolean(String(text || "").trim()));
  if (entries.length <= 1) return entries;
  const destKey = normalizeCityKey(prefs?.destinationCity || "");
  const originKey = normalizeCityKey(prefs?.originCity || "");
  return [...entries].sort(([cityA], [cityB]) => {
    const keyA = normalizeCityKey(cityA);
    const keyB = normalizeCityKey(cityB);
    const score = (k) => {
      if (destKey && (k === destKey || k.includes(destKey) || destKey.includes(k))) return 0;
      if (originKey && (k === originKey || k.includes(originKey) || originKey.includes(k))) return 2;
      return 1;
    };
    return score(keyA) - score(keyB);
  });
}

function parseWeatherEntry(city, rawText = "") {
  const text = String(rawText || "").trim();
  const dateMatch = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  const dateLabel = dateMatch ? `${Number(dateMatch[2])}月${Number(dateMatch[3])}日` : "";
  const tempMatch = text.match(/(-?\d+)\s*[~～\-—至到]\s*(-?\d+)\s*°?\s*C?/i);
  const lowTemp = tempMatch ? Number(tempMatch[1]) : null;
  const highTemp = tempMatch ? Number(tempMatch[2]) : null;
  const dayMatch = text.match(/白天([^，。；;\s]+)/);
  const nightMatch = text.match(/夜间([^，。；;\s]+)/);
  const windMatch = text.match(/(?:白天|夜间)?([东南西北偏微]+风\s*[\d\-~～<>≤]+级|[东南西北]+风\s*\d+级|微风)/);

  let condition = "";
  if (dayMatch && nightMatch) {
    condition = dayMatch[1] === nightMatch[1] ? dayMatch[1] : `${dayMatch[1]}转${nightMatch[1]}`;
  } else if (dayMatch) {
    condition = dayMatch[1];
  } else {
    const condMatch = text.match(/(雷阵雨|中到大雨|小到中雨|阵雨|暴雨|大雨|中雨|小雨|雨夹雪|大雪|中雪|小雪|晴间多云|多云|阴|晴|雾|霾)/);
    condition = condMatch ? condMatch[1] : "天气晴好";
  }

  let theme = "partly";
  if (/雪/.test(condition)) theme = "snowy";
  else if (/雨/.test(condition)) theme = "rainy";
  else if (/阴|雾|霾/.test(condition)) theme = "cloudy";
  else if (/^晴$|晴转多云|晴间多云/.test(condition)) theme = condition === "晴" ? "sunny" : "partly";
  else if (/晴/.test(condition)) theme = "sunny";

  return {
    city: String(city || "目的地"),
    rawText: text,
    dateLabel,
    condition,
    dayCondition: dayMatch ? dayMatch[1] : "",
    nightCondition: nightMatch ? nightMatch[1] : "",
    lowTemp,
    highTemp,
    wind: windMatch ? windMatch[1].replace(/\s+/g, " ") : "",
    theme,
  };
}

function renderWeatherIconSvg(theme = "partly", compact = false) {
  const cls = `wx-icon wx-icon--${theme}${compact ? " wx-icon--sm" : ""}`;
  if (theme === "sunny") {
    return `
      <span class="${cls}" aria-hidden="true">
        <svg viewBox="0 0 48 48" fill="none">
          <g class="wx-sun-rays" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
            <line x1="24" y1="5" x2="24" y2="10"/>
            <line x1="24" y1="38" x2="24" y2="43"/>
            <line x1="5" y1="24" x2="10" y2="24"/>
            <line x1="38" y1="24" x2="43" y2="24"/>
            <line x1="10.6" y1="10.6" x2="14.1" y2="14.1"/>
            <line x1="33.9" y1="33.9" x2="37.4" y2="37.4"/>
            <line x1="37.4" y1="10.6" x2="33.9" y2="14.1"/>
            <line x1="14.1" y1="33.9" x2="10.6" y2="37.4"/>
          </g>
          <circle class="wx-sun-core" cx="24" cy="24" r="9.5" fill="currentColor"/>
        </svg>
      </span>
    `;
  }
  if (theme === "rainy") {
    return `
      <span class="${cls}" aria-hidden="true">
        <svg viewBox="0 0 48 48" fill="none">
          <path class="wx-cloud" d="M14 29h20a7 7 0 0 0 1.4-13.86A10 10 0 0 0 16.2 13.5 7.5 7.5 0 0 0 14 29Z" fill="currentColor" opacity="0.9"/>
          <line class="wx-drop wx-drop--1" x1="17" y1="33" x2="15" y2="39" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
          <line class="wx-drop wx-drop--2" x1="24" y1="34" x2="22" y2="41" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
          <line class="wx-drop wx-drop--3" x1="31" y1="33" x2="29" y2="39" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
        </svg>
      </span>
    `;
  }
  if (theme === "cloudy" || theme === "snowy") {
    return `
      <span class="${cls}" aria-hidden="true">
        <svg viewBox="0 0 48 48" fill="none">
          <path class="wx-cloud-back" d="M21 25h15a6 6 0 0 0 1-11.9 8.5 8.5 0 0 0-16.3-1.2" fill="currentColor" opacity="0.45"/>
          <path class="wx-cloud" d="M13 33h22a7 7 0 0 0 1.2-13.9A9.5 9.5 0 0 0 17.5 17a7.5 7.5 0 0 0-4.5 16Z" fill="currentColor"/>
        </svg>
      </span>
    `;
  }
  // partly (晴转多云 / 晴间多云)
  return `
    <span class="${cls}" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none">
        <g class="wx-sun-partly">
          <circle cx="19" cy="18" r="7.5" fill="#f59e0b"/>
          <g class="wx-sun-rays" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round">
            <line x1="19" y1="6.5" x2="19" y2="9"/>
            <line x1="7.5" y1="18" x2="10" y2="18"/>
            <line x1="11" y1="10" x2="12.8" y2="11.8"/>
            <line x1="27" y1="10" x2="25.2" y2="11.8"/>
          </g>
        </g>
        <path class="wx-cloud" d="M16 34h18.5a6.5 6.5 0 0 0 1.1-12.9A8.5 8.5 0 0 0 19.3 19.5a6.8 6.8 0 0 0-3.3 14.5Z" fill="currentColor"/>
      </svg>
    </span>
  `;
}

function renderWeather(weather, advice = {}, prefs = {}) {
  const entries = sortWeatherEntries(weather, prefs);
  const destKey = normalizeCityKey(prefs?.destinationCity || "");
  const originKey = normalizeCityKey(prefs?.originCity || "");
  const parsedList = entries.map(([city, text]) => {
    const parsed = parseWeatherEntry(city, text);
    const key = normalizeCityKey(city);
    let role = "";
    if (destKey && (key === destKey || key.includes(destKey) || destKey.includes(key))) role = "目的地";
    else if (originKey && (key === originKey || key.includes(originKey) || originKey.includes(key))) role = "出发地";
    return { ...parsed, role };
  });

  const cityCards = parsedList.length
    ? parsedList
        .map((item, idx) => {
          const tempText =
            item.lowTemp !== null && item.highTemp !== null
              ? `${item.lowTemp}° / ${item.highTemp}°`
              : "";
          const subBits = [
            item.dayCondition && item.nightCondition
              ? `白天${item.dayCondition} · 夜间${item.nightCondition}`
              : item.condition,
            item.wind,
            item.dateLabel,
          ].filter(Boolean);
          return `
            <div class="wx-city-card wx-city-card--${item.theme}${idx === 0 ? " is-primary" : ""}" style="--wx-delay:${idx * 60}ms">
              <div class="wx-city-left">
                ${renderWeatherIconSvg(item.theme, true)}
                <div class="wx-city-copy">
                  <div class="wx-city-title">
                    <strong>${escapeHtml(item.city)}</strong>
                    ${item.role ? `<span class="wx-role-pill${item.role === "目的地" ? " is-dest" : ""}">${escapeHtml(item.role)}</span>` : ""}
                  </div>
                  <div class="wx-city-sub">${escapeHtml(subBits.join(" · ") || item.rawText)}</div>
                </div>
              </div>
              ${tempText ? `<div class="wx-city-temp">${escapeHtml(tempText)}</div>` : ""}
            </div>
          `;
        })
        .join("")
    : `<div class="empty-state">暂无天气数据</div>`;

  let diffHint = "";
  if (parsedList.length >= 2) {
    const primary = parsedList[0];
    const secondary = parsedList[1];
    if (primary.lowTemp !== null && secondary.lowTemp !== null && primary.highTemp !== null && secondary.highTemp !== null) {
      const avgDiff = Math.round(((primary.lowTemp + primary.highTemp) - (secondary.lowTemp + secondary.highTemp)) / 2);
      if (Math.abs(avgDiff) >= 2) {
        diffHint = `<div class="wx-diff-bar">温差提示：${escapeHtml(primary.city)}较${escapeHtml(secondary.city)}整体${avgDiff > 0 ? `偏暖约 ${avgDiff}°C` : `偏凉约 ${Math.abs(avgDiff)}°C`}，注意增减衣物</div>`;
      }
    }
  }

  const adviceMeta = [
    { key: "clothing", label: "穿衣指南", icon: "👕", text: advice.clothing },
    { key: "sun_protection", label: "防晒建议", icon: "☀️", text: advice.sun_protection },
    { key: "umbrella", label: "雨具提示", icon: "☂️", text: advice.umbrella },
  ].filter((item) => item.text);

  const adviceGrid = adviceMeta.length
    ? `
      <div class="wx-advice-grid">
        ${adviceMeta
          .map(
            (item, idx) => `
              <div class="wx-advice-item" data-wx-advice="${item.key}" style="--wx-delay:${(parsedList.length + idx) * 55}ms">
                <span class="wx-advice-ico" aria-hidden="true">${item.icon}</span>
                <div class="wx-advice-body">
                  <strong>${escapeHtml(item.label)}</strong>
                  <p>${escapeHtml(item.text)}</p>
                </div>
              </div>
            `,
          )
          .join("")}
      </div>
    `
    : "";

  return `<div class="wx-detail-stack">${cityCards}${diffHint}${adviceGrid}</div>`;
}


function renderWeatherSignal(weather = {}, advice = {}, prefs = {}) {
  const entries = sortWeatherEntries(weather, prefs);
  const [city, text] = entries[0] || [prefs?.destinationCity || "目的地", "天气待查询"];
  const primary = parseWeatherEntry(city, text);
  const adviceItems = [
    { key: "clothing", icon: "👕", label: "穿衣", value: advice.clothing },
    { key: "umbrella", icon: "☂️", label: "雨具", value: advice.umbrella },
    { key: "sun_protection", icon: "☀️", label: "防晒", value: advice.sun_protection },
  ].filter((item) => item.value);

  const hasTemp = primary.lowTemp !== null && primary.highTemp !== null;
  const barStart = hasTemp ? Math.max(4, Math.min(68, Math.round(((primary.lowTemp + 5) / 45) * 100))) : 24;
  const barEnd = hasTemp ? Math.max(barStart + 16, Math.min(96, Math.round(((primary.highTemp + 5) / 45) * 100))) : 76;

  return `
    <div class="wx-hero wx-hero--${primary.theme}">
      <div class="wx-hero-main">
        ${renderWeatherIconSvg(primary.theme, false)}
        <div class="wx-hero-readout">
          <div class="wx-hero-top">
            <span class="wx-city-pill">${escapeHtml(primary.city)}</span>
            ${primary.dateLabel ? `<span class="wx-date-pill">${escapeHtml(primary.dateLabel)}</span>` : ""}
          </div>
          ${
            hasTemp
              ? `<div class="wx-temp-range"><strong>${primary.lowTemp}°</strong><span>~</span><strong>${primary.highTemp}°C</strong></div>`
              : `<div class="wx-temp-fallback">${escapeHtml(primary.condition || primary.rawText)}</div>`
          }
          <div class="wx-cond-line">
            <span>${escapeHtml(primary.condition)}</span>
            ${primary.wind ? `<span class="wx-dot">·</span><span>${escapeHtml(primary.wind)}</span>` : ""}
          </div>
        </div>
      </div>
      ${
        hasTemp
          ? `
            <div class="wx-temp-track" aria-hidden="true">
              <span class="wx-temp-edge">${primary.lowTemp}°</span>
              <div class="wx-temp-bar">
                <i style="--wx-start:${barStart}%;--wx-width:${Math.max(14, barEnd - barStart)}%"></i>
              </div>
              <span class="wx-temp-edge">${primary.highTemp}°</span>
            </div>
          `
          : ""
      }
    </div>
    ${
      adviceItems.length
        ? `
          <div class="wx-quick-chips">
            ${adviceItems
              .map(
                (item) => `
                  <button type="button" class="wx-quick-chip" data-wx-chip="${item.key}" title="${escapeHtml(item.value)}">
                    <span aria-hidden="true">${item.icon}</span>
                    <span>${escapeHtml(item.label)}</span>
                  </button>
                `,
              )
              .join("")}
          </div>
        `
        : ""
    }
    <details class="inline-details weather-details">
      <summary>查看详细天气与穿衣</summary>
      <div class="weather-detail-list">${renderWeather(weather, advice, prefs)}</div>
    </details>
  `;
}
