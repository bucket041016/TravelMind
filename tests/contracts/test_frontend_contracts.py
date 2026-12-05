"""前端 HTML / JS / CSS 静态契约测试集合。

统一收拢原分散在多个阶段测试中的前端源码契约校验，覆盖：
- 表单约束与偏好契约
- 免费门票、酒店理由、长通勤与返程兜底文案契约
- 追问 refine 路由与版本徽标契约
- 异步规划 SSE 事件与断线恢复契约
- RAG 知识库、自由编辑弹窗与 E2E 选择器契约
"""

from __future__ import annotations

import unittest
from pathlib import Path

from tests.frontend_source import read_frontend_css, read_frontend_js

ROOT = Path(__file__).resolve().parents[2]


class TravelMindFrontendContractsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        cls.js = read_frontend_js(ROOT)
        cls.css = read_frontend_css(ROOT)

    def test_frontend_exposes_free_text_and_constraint_contract(self):
        self.assertIn('name="freeText"', self.html)
        self.assertIn("freeText", self.js)
        self.assertIn("hardConstraints", self.js)
        self.assertIn("softPreferences", self.js)
        self.assertIn("constraintStatusLabel", self.js)

    def test_send_message_routes_to_refine_endpoint(self):
        self.assertIn("/api/refine-plan", self.js)
        self.assertIn("currentPlanData", self.js)

    def test_legacy_fallback_is_labeled(self):
        self.assertIn("旧链路文本回答，未修改当前计划", self.js)

    def test_version_badge_rendered(self):
        self.assertIn("计划已更新到 v", self.js)

    def test_send_plan_uses_async_endpoint_and_eventsource(self):
        self.assertIn("/api/plan-async", self.js)
        self.assertIn("new EventSource(", self.js)
        self.assertIn("BACKEND_STEP_TO_STAGE", self.js)

    def test_active_task_recovery_and_fallback_present(self):
        self.assertIn("travelmind:activeTask:v1", self.js)
        self.assertIn("sendPlanSync", self.js)
        self.assertIn("es.close()", self.js)
        self.assertIn("restoreActiveTask()", self.js)

    def test_frontend_labels_free_ticket_default_source(self):
        self.assertIn('source === "free_or_no_ticket_default"', self.js)
        self.assertIn('free_or_no_ticket_default: "无门票/免费默认"', self.js)
        self.assertIn("无门票/免费默认，需核实", self.js)

    def test_frontend_rewrites_generic_hotel_match_reason(self):
        self.assertIn("function hotelMatchReason", self.js)
        self.assertIn("function hotelAreaRecommendation", self.js)
        self.assertIn("核心商圈|地铁枢纽|第一天重点景点|交通枢纽", self.js)

    def test_frontend_marks_legacy_long_transit_for_replanning(self):
        self.assertIn("function normalizeArrivalSegment", self.js)
        self.assertIn("isImpracticalTransitSegment", self.js)
        self.assertIn("路线待重新规划", self.js)
        self.assertIn("function applyClientRouteJudgement", self.js)

    def test_frontend_rewrites_legacy_return_transfer_lodging_location(self):
        self.assertIn("function isReturnTransferItem", self.js)
        self.assertIn("function returnTransferLocation", self.js)
        self.assertIn("function timelineItemDetail", self.js)
        self.assertIn("不需要再安排目的地住宿", self.js)

    def test_frontend_sends_preference_profile_and_renders_quality_review(self):
        self.assertIn("preferenceProfile", self.js)
        self.assertIn("learnedHintsStorageKey", self.js)
        self.assertIn("function renderQualityReview", self.js)
        self.assertIn("旧会话缺少体检结果", self.js)
        self.assertIn("renderQualityReview(data.quality_review)", self.js)
        self.assertIn('name="pace"', self.html)
        self.assertIn('name="maxTransferMinutes"', self.html)
        self.assertIn('name="hotelStrategy"', self.html)

    def test_frontend_manual_edits_remember_lightweight_preferences(self):
        self.assertIn("function updateLearnedHintsFromText", self.js)
        self.assertIn("少公交", self.js)
        self.assertIn('rememberLearnedHints(["别太赶"])', self.js)
        self.assertIn('rememberLearnedHints(["不去太远景点"])', self.js)

    def test_frontend_html_and_js_contracts(self):
        from tests.frontend_source import read_frontend_css, read_frontend_js

        html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        js = read_frontend_js(ROOT)
        css = read_frontend_css(ROOT)

        # 缓存版本号升级 + RAG 与自由编辑模态框 + E2E 必保选择器
        for token in (
            "v=phase55-mod1",
            'id="planButton"',
            'id="editPlanButton"',
            'id="exportButton"',
            'id="exportMenu"',
            'data-scroll-target="daysSection"',
            'data-scroll-target="ragSection"',
            'id="openRagModalButton"',
            'id="ragModal"',
            'id="placePickerModal"',
        ):
            self.assertIn(token, html)

        # 自由编辑 + RAG 交互 + main 既有异步/追问/知识库能力
        for token in (
            'id="daysSection"',
            'id="ragSection"',
            "BACKEND_STEP_TO_STAGE",
            "RAGKnowledgeAgent",
            "sendPlanAsync",
            "sendPlanSync",
            "/api/refine-plan",
            "/api/rag/docs",
            "/api/rag/search",
            "/api/poi/search",
            "renderKnowledgeDetail",
            "renderRagReferences",
            "pushUndoSnapshot",
            "undoPlanEdit",
            "redoPlanEdit",
            "addNewItineraryDay",
            "deleteItineraryDay",
            "moveItemBetweenDays",
            "openPlacePickerModal",
            "openRagModal",
            "selectHotelCandidate",
            "selectIntercityMode",
            'data-action="delete"',
            'draggable="true"',
        ):
            self.assertIn(token, js)

        # 样式已适配玻璃拟态面板与编辑器
        for token in (
            ".edit-toolbar",
            ".inline-editor-grid",
            ".modal-card",
            ".rag-ref-card",
        ):
            self.assertIn(token, css)



if __name__ == "__main__":
    unittest.main()
