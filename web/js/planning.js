// TravelMind · 追问对话、SSE 流式任务消费与断线恢复
function setTrace(trace, options = {}) {
  currentTrace = Array.isArray(trace) ? clonePlan(trace) : [];
  if (!trace || trace.length === 0) {
    traceList.innerHTML = `<div class="empty-state">本次回答未调用工具</div>`;
    if (!options.skipSave) saveSessionSnapshot();
    return;
  }

  traceList.innerHTML = trace
    .map(
      (item, index) => `
        <div class="trace-item">
          <strong>${index + 1}. ${escapeHtml(item.name)}</strong>
          <span>${escapeHtml(item.status || "success")} · ${escapeHtml(item.duration_ms || "-")} ms</span>
          <code>args: ${escapeHtml(item.args)}</code>
          <code>result: ${escapeHtml(item.output)}</code>
        </div>
      `,
    )
    .join("");
  if (!options.skipSave) saveSessionSnapshot();
}

async function loadTools() {
  try {
    const response = await fetch("/api/tools");
    if (!response.ok) throw new Error(await response.text());
    const tools = await response.json();
    toolList.innerHTML = tools
      .map(
        (tool) => `
          <div class="tool-item">
            <strong>${escapeHtml(tool.name)}</strong>
            <span>${escapeHtml(tool.description || "暂无描述")}</span>
          </div>
        `,
      )
      .join("");
  } catch (error) {
    toolList.innerHTML = `<div class="empty-state">工具加载失败：${escapeHtml(error.message)}</div>`;
  }
}

async function sendMessage(message, options = {}) {
  appendMessage("user", message);
  const pending = appendMessage(
    "assistant",
    currentPlanData ? "正在解析追问并增量修改当前计划..." : "多 Agent 团队正在拆解需求、并行调用 MCP 工具...",
    {
      typing: true,
    },
  );
  followupSendButton.disabled = true;
  setPlanButtonLoading(true, "处理中...");
  if (options.showProgress) {
    startPlanningProgress({ preserveCurrentPlan: Boolean(currentPlanData), useSimulatedTimer: true });
  }
  const setBubble = (html) => {
    pending.querySelector(".bubble").classList.remove("typing");
    pending.querySelector(".bubble").innerHTML = html;
  };

  try {
    // 结构化追问（Phase 4）：有当前计划时优先尝试 /api/refine-plan；
    // status=ok+changed 更新计划，ok+无变更只回答，失败/不可用自动回退旧链路。
    let handled = false;
    if (currentPlanData) {
      try {
        const refineResponse = await fetch("/api/refine-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plan: currentPlanData, message }),
        });
        if (refineResponse.status === 429 || refineResponse.status === 403) {
          throw new Error(await extractApiErrorMessage(refineResponse, "追问请求被限制"));
        }
        if (refineResponse.ok) {
          const data = await refineResponse.json();
          if (data.status === "ok" && data.changed) {
            currentPlanData = normalizePlanData(clonePlan(data.plan));
            currentMarkdown = data.markdown || buildMarkdownFromPlan(currentPlanData);
            budgetAdjusted = false;
            editMode = false;
            renderPlanResult(currentPlanData);
            renderMarkdownResult(currentMarkdown);
            const badge = currentPlanData.version ? `计划已更新到 v${currentPlanData.version}。` : "计划已更新。";
            const text = `${badge}\n\n${data.explanation || ""}`;
            setBubble(renderMarkdown(text));
            recordFollowupMessage("assistant", text, { skipSave: true });
            setTrace([], { skipSave: true });
            if (options.showProgress) completePlanningProgress();
            handled = true;
          } else if (data.status === "ok") {
            const text = data.explanation || "本次未对计划做修改。";
            setBubble(renderMarkdown(text));
            recordFollowupMessage("assistant", text, { skipSave: true });
            setTrace([], { skipSave: true });
            handled = true;
          }
          // status === "failed"：保持未处理，回退旧链路
        }
      } catch (refineError) {
        if (/限|额度|次数|用完|频繁|禁用/.test(String(refineError?.message || ""))) {
          throw refineError;
        }
        // refine 不可用（网络/503），回退旧链路
      }
    }

    if (!handled) {
      const legacyResponse = await fetch("/api/multi-agent-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });

      if (!legacyResponse.ok) {
        throw new Error(await extractApiErrorMessage(legacyResponse, "请求失败"));
      }

      const data = await legacyResponse.json();
      const answer = data.answer || "没有生成回答。";
      const labeled = currentPlanData ? `（旧链路文本回答，未修改当前计划）\n\n${answer}` : answer;
      setBubble(renderMarkdown(labeled));
      recordFollowupMessage("assistant", labeled, { skipSave: true });
      setTrace(data.trace, { skipSave: true });
      if (options.showProgress) completePlanningProgress();
    }
  } catch (error) {
    const failureMessage = `请求失败：${error.message}`;
    setBubble(renderMarkdown(failureMessage));
    recordFollowupMessage("assistant", failureMessage, { skipSave: true });
    setTrace([], { skipSave: true });
    if (options.showProgress) failPlanningProgress();
  } finally {
    followupSendButton.disabled = false;
    setPlanButtonLoading(false);
    saveSessionSnapshot();
    scrollFollowupToBottom();
    refreshQuotaStatus();
  }
}

// 后端 _record 步骤名 → 前端 8 阶段进度（Phase 5：真实事件驱动进度）。
const BACKEND_STEP_TO_STAGE = {
  WeatherAgent: 2,
  WeatherAdviceAgent: 2,
  IntercityTransportAgent: 1,
  POIAgent: 3,
  KnowledgeAgent: 3,
  RAGKnowledgeAgent: 4,
  HotelAgent: 4,
  LocalMobilityAgent: 5,
  DeepSeekPlanningBrainAgent: 5,
  DayPlannerAgent: 5,
  ItineraryReviewAgent: 6,
  BudgetOptimizerAgent: 6,
  MapAgent: 6,
  BudgetAgent: 7,
  QualityGateAgent: 7,
  WriterAgent: 7,
};

function stageForStep(stepName) {
  const text = String(stepName || "");
  if (text.indexOf("LocalMobilityAgent 目的地内路线") === 0) return 6;
  return BACKEND_STEP_TO_STAGE[text.split(" ")[0]] ?? 5;
}

const activeTaskStorageKey = "travelmind:activeTask:v1";
let activeEventSource = null;

function saveActiveTask(value) {
  try {
    sessionStorage.setItem(activeTaskStorageKey, JSON.stringify(value));
  } catch (storageError) {
    /* sessionStorage 不可用时跳过（刷新恢复降级为无） */
  }
}

function readActiveTask() {
  try {
    const raw = sessionStorage.getItem(activeTaskStorageKey);
    return raw ? JSON.parse(raw) : null;
  } catch (storageError) {
    return null;
  }
}

function clearActiveTask() {
  try {
    sessionStorage.removeItem(activeTaskStorageKey);
  } catch (storageError) {
    /* ignore */
  }
}

function consumePlanEvents(taskId) {
  // SSE 消费真实进度；断线由浏览器自动重连（服务端按 Last-Event-ID 重放），
  // done/error 后显式 close 防止重连风暴。120s 无事件触发看门狗报错。
  return new Promise((resolve, reject) => {
    const es = new EventSource(`/api/plan-events/${encodeURIComponent(taskId)}`);
    activeEventSource = es;
    let watchdog = null;
    const armWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        es.close();
        activeEventSource = null;
        reject(new Error("事件流 120 秒无响应，请稍后重试或刷新页面恢复"));
      }, 120000);
    };
    armWatchdog();
    const finish = (settle, value) => {
      clearTimeout(watchdog);
      es.close();
      activeEventSource = null;
      settle(value);
    };
    ["step_start", "step_end"].forEach((type) => {
      es.addEventListener(type, (evt) => {
        armWatchdog();
        try {
          const data = JSON.parse(evt.data || "{}");
          if (type === "step_start") {
            const rawStage = stageForStep(data.step);
            const nextStage = Math.max(progressIndex, rawStage);
            if (nextStage > progressIndex) {
              progressIndex = nextStage;
              renderProgressSteps(progressIndex);
            }
            const targetPercent = Math.min(94, 10 + progressIndex * 11);
            setProgress(targetPercent, planningStages[progressIndex]);
            startStageCreepTimer(progressIndex);
          }
        } catch (parseError) {
          /* 忽略坏事件，等待下一个 */
        }
      });
    });
    es.addEventListener("done", () => {
      armWatchdog();
      finish(resolve, true);
    });
    es.addEventListener("error", (evt) => {
      if (evt && evt.data) {
        let data = {};
        try {
          data = JSON.parse(evt.data);
        } catch (parseError) {
          data = {};
        }
        finish(reject, new Error(data.message || "任务失败"));
        return;
      }
      if (es.readyState === EventSource.CLOSED) {
        clearTimeout(watchdog);
        activeEventSource = null;
        reject(new Error("事件流已断开"));
      }
      // readyState=CONNECTING：浏览器自动重连，继续等待。
    });
  });
}

async function fetchTaskPlan(taskId) {
  // done 事件后取计划快照；服务端已保证「快照先落库、done 最后写」，
  // 此处短重试仅为磁盘/调度抖动的纵深防御。
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await fetch(`/api/task/${encodeURIComponent(taskId)}`);
    if (response.ok) {
      const data = await response.json();
      if (data.plan) return data.plan;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("任务已完成但计划快照不可用");
}

async function sendPlanAsync(payload) {
  // 返回 "fallback" 表示任务未启动、可安全回退同步端点；否则返回计划 JSON。
  const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  let submit;
  try {
    submit = await fetch("/api/plan-async", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, clientRequestId: requestId }),
    });
  } catch (networkError) {
    return "fallback";
  }
  if (!submit.ok) {
    if ([404, 405, 501, 503].includes(submit.status)) return "fallback";
    throw new Error(await extractApiErrorMessage(submit, "提交规划失败"));
  }
  const submitData = await submit.json();
  saveActiveTask({ taskId: submitData.task_id, requestId });
  stopProgressTimers();
  progressIndex = Math.max(progressIndex, 0);
  renderProgressSteps(progressIndex);
  setProgress(Math.max(8, progressPercentValue), planningStages[progressIndex]);
  startStageCreepTimer(progressIndex);
  await consumePlanEvents(submitData.task_id);
  const plan = await fetchTaskPlan(submitData.task_id);
  clearActiveTask();
  return plan;
}

async function sendPlanSync(payload) {
  // 同步回退路径（Phase 4 之前的唯一路径）：AbortController 120s 超时（D7 最小修复）。
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(await extractApiErrorMessage(response, "规划请求失败"));
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function sendPlan(payload) {
  followupMessages = [];
  renderEmptyFollowupState();
  followupSendButton.disabled = true;
  setPlanButtonLoading(true, "规划中...");
  startPlanningProgress({
    preserveCurrentPlan: false,
    useSimulatedTimer: !window.EventSource,
  });

  try {
    let data;
    if (window.EventSource) {
      const outcome = await sendPlanAsync(payload);
      if (outcome === "fallback") {
        startSimulatedProgressTimer();
        data = await sendPlanSync(payload);
      } else {
        data = outcome;
      }
    } else {
      data = await sendPlanSync(payload);
    }
    currentPlanData = normalizePlanData(clonePlan(data));
    currentMarkdown = data.markdown || buildMarkdownFromPlan(currentPlanData);
    budgetAdjusted = false;
    editMode = false;
    clearEditHistory();
    if (editPlanButton) editPlanButton.textContent = "编辑行程";
    completePlanningProgress();
    planningProgress.hidden = true;
    renderPlanResult(currentPlanData);
    renderMarkdownResult(currentMarkdown);
    setActiveTab("result", { skipSave: true });
    setTrace(data.trace, { skipSave: true });
    saveSessionSnapshot();
    scrollWorkspaceToTop();
  } catch (error) {
    const failureMessage = `请求失败：${error.message}`;
    appendMessage("assistant", failureMessage, { skipSave: true });
    setTrace([], { skipSave: true });
    failPlanningProgress();
    if (window.innerWidth <= 1180 && appShell) {
      appShell.classList.add("mobile-followup-open");
      syncFollowupVisibility();
    }
    saveSessionSnapshot();
  } finally {
    followupSendButton.disabled = false;
    setPlanButtonLoading(false);
    refreshQuotaStatus();
  }
}

async function restoreActiveTask() {
  // 刷新恢复：页面加载时若存在未完成的任务，重连 SSE 续传真实进度。
  const active = readActiveTask();
  if (!active || !active.taskId || !window.EventSource) return;
  planningProgress.hidden = false;
  followupSendButton.disabled = true;
  setPlanButtonLoading(true, "规划中...");
  startPlanningProgress({ preserveCurrentPlan: false, useSimulatedTimer: false });
  try {
    await consumePlanEvents(active.taskId);
    const plan = await fetchTaskPlan(active.taskId);
    clearActiveTask();
    currentPlanData = normalizePlanData(clonePlan(plan));
    currentMarkdown = plan.markdown || buildMarkdownFromPlan(currentPlanData);
    budgetAdjusted = false;
    editMode = false;
    completePlanningProgress();
    planningProgress.hidden = true;
    renderPlanResult(currentPlanData);
    renderMarkdownResult(currentMarkdown);
    setActiveTab("result", { skipSave: true });
    setTrace(plan.trace || [], { skipSave: true });
    saveSessionSnapshot();
  } catch (error) {
    clearActiveTask();
    failPlanningProgress();
    appendMessage("assistant", `恢复进行中的规划失败：${error.message}`, { skipSave: true });
  } finally {
    followupSendButton.disabled = false;
    setPlanButtonLoading(false);
    refreshQuotaStatus();
  }
}
