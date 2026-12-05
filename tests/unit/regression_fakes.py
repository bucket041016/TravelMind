"""回归测试公用假工具箱与假 DeepSeek 决策脑。"""

from __future__ import annotations

import unittest
from pathlib import Path

from sync.mcp_tools_adapter import MCPToolResult
from sync.multi_agent.structured_planner import StructuredTravelPlanner
from sync.travel_web_app import amap_static_marker_label


class FakeToolbox:
    def __init__(self, responses: dict[str, str] | None = None):
        self.responses = responses or {}
        self.calls: list[tuple[str, dict]] = []

    def call(self, tool_name: str, **kwargs):
        self.calls.append((tool_name, kwargs))
        response = self.responses.get(tool_name)
        if isinstance(response, Exception):
            raise response
        return response or ""

    def call_text(self, tool_name: str, **kwargs) -> str:
        return self.call(tool_name, **kwargs)

    def call_structured(self, tool_name: str, **kwargs):
        return MCPToolResult.from_value(tool_name, self.call(tool_name, **kwargs))


class FakeHotelBrain:
    def __init__(self, status: str = "used"):
        self.status = status

    def estimate_hotel_prices(self, payload):
        if self.status != "used":
            return {"llm_status": self.status, "reason": "offline", "prices": []}
        first = payload["candidates"][0]
        return {
            "llm_status": "used",
            "reason": "",
            "prices": [
                {
                    "candidate_id": first["candidate_id"],
                    "estimated_price_range": "320-520",
                    "price_confidence": "low",
                    "price_note": "AI 常识估算，需以酒店平台实时房价和房态为准。",
                }
            ],
        }


class FakeRouteJudgeBrain:
    def __init__(self, judgement: dict | None = None, status: str = "used"):
        self.judgement = judgement or {"decision": "accept", "risk_level": "low", "judge_reason": "可接受。"}
        self.status = status
        self.payloads: list[dict] = []

    def judge_route(self, payload):
        self.payloads.append(payload)
        if self.status != "used":
            return {"llm_status": self.status, "reason": "offline", "judgement": None}
        return {"llm_status": "used", "reason": "", "judgement": self.judgement}

    def estimate_hotel_prices(self, payload):
        return {"llm_status": "unavailable", "reason": "unused", "prices": []}


class FakeItineraryReviewBrain:
    def __init__(self, review: dict, status: str = "used"):
        self.review = review
        self.status = status
        self.payloads: list[dict] = []

    def review_itinerary(self, payload):
        self.payloads.append(payload)
        if self.status != "used":
            return {"llm_status": self.status, "reason": "offline", "review": None}
        return {"llm_status": "used", "reason": "", "review": self.review}

    def judge_route(self, payload):
        return {"llm_status": "unavailable", "reason": "unused", "judgement": None}

    def estimate_hotel_prices(self, payload):
        return {"llm_status": "unavailable", "reason": "unused", "prices": []}


def planner_with_toolbox(toolbox: FakeToolbox) -> StructuredTravelPlanner:
    planner = StructuredTravelPlanner("http://unused")
    planner.toolbox = toolbox
    return planner
