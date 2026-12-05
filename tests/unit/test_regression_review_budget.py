"""质量体检返工、预算来源口径与静态地图标点回归测试。"""

from __future__ import annotations

import unittest

from sync.multi_agent import StructuredTravelPlanner
from sync.travel_web_app import amap_static_marker_label
from tests.unit.regression_fakes import (
    FakeItineraryReviewBrain,
    FakeToolbox,
    planner_with_toolbox,
)


class TravelMindReviewAndBudgetRegressionTests(unittest.TestCase):
    def test_deepseek_review_repair_uses_real_candidate_ids(self):
        planner = planner_with_toolbox(FakeToolbox())
        pois = {
            "attractions": [
                {"id": "near-a", "name": "近景点", "address": "近处", "location": {"lng": 114.0, "lat": 22.0}},
            ],
            "specialty_places": [],
            "foods": [
                {"id": "near-food", "name": "近餐厅", "address": "近处", "location": {"lng": 114.01, "lat": 22.0}},
            ],
        }
        hotels = {"area_recommendation": "近景点", "candidates": []}
        planner._enrich_place_clusters(pois, hotels)
        planner.deepseek_brain = FakeItineraryReviewBrain(
            {
                "overall_score": 58,
                "route_score": 45,
                "pace_score": 75,
                "cluster_score": 50,
                "logic_score": 80,
                "issues": [{"severity": "high", "day": 1, "message": "跨区过远", "kind": "cluster"}],
                "fixes": ["替换为同片区候选"],
                "needs_repair": True,
                "repaired_plan": {
                    "days": [
                        {
                            "day": 1,
                            "theme": "同片区修复",
                            "items": [
                                {"title": "近景点游览", "candidate_id": "near-a", "category": "activity", "transport": "taxi", "duration": "2 小时", "detail": "同片区活动。"},
                                {"title": "近餐厅午餐", "candidate_id": "near-food", "category": "food", "transport": "walking", "duration": "1 小时", "detail": "同片区餐饮。"},
                            ],
                        }
                    ]
                },
            }
        )

        result = planner._review_and_repair_itinerary(
            {
                "originCity": "广州",
                "destinationCity": "深圳",
                "startDate": "2026-07-14",
                "days": 1,
                "preferenceProfile": {"pace": "标准", "maxTransferMinutes": 45, "hotelStrategy": "近地铁枢纽", "learnedHints": []},
            },
            {"recommended": "rail", "options": []},
            {"recommended_modes": ["taxi"], "notes": []},
            hotels,
            pois,
            {},
            {},
            [{"day": 1, "theme": "原行程", "items": []}],
        )

        self.assertTrue(result["quality_review"]["repaired"])
        self.assertEqual(result["itinerary_days"][0]["items"][0]["poi_id"], "near-a")
        self.assertEqual(result["itinerary_days"][0]["items"][1]["poi_id"], "near-food")
        self.assertEqual(planner.deepseek_brain.payloads[0]["quality_targets"]["max_transfer_minutes"], 45)

    def test_deepseek_review_rejects_unknown_repair_candidate(self):
        planner = planner_with_toolbox(FakeToolbox())
        pois = {
            "attractions": [
                {"id": "real-a", "name": "真实景点", "address": "近处", "location": {"lng": 114.0, "lat": 22.0}},
            ],
            "specialty_places": [],
            "foods": [],
        }
        hotels = {"area_recommendation": "近景点", "candidates": []}
        planner._enrich_place_clusters(pois, hotels)
        planner.deepseek_brain = FakeItineraryReviewBrain(
            {
                "overall_score": 50,
                "route_score": 40,
                "pace_score": 70,
                "cluster_score": 40,
                "logic_score": 80,
                "issues": [{"severity": "high", "day": 1, "message": "需要替换", "kind": "cluster"}],
                "fixes": [],
                "needs_repair": True,
                "repaired_plan": {
                    "days": [
                        {
                            "day": 1,
                            "items": [
                                {"title": "不存在景点", "candidate_id": "made-up", "category": "activity", "transport": "taxi", "duration": "2 小时", "detail": "不应接受。"},
                                {"title": "真实景点", "candidate_id": "real-a", "category": "activity", "transport": "taxi", "duration": "2 小时", "detail": "真实候选。"},
                            ],
                        }
                    ]
                },
            }
        )
        original_days = [{"day": 1, "theme": "原行程", "items": [{"id": "old", "title": "原景点"}]}]

        result = planner._review_and_repair_itinerary(
            {
                "originCity": "广州",
                "destinationCity": "深圳",
                "startDate": "2026-07-14",
                "days": 1,
                "preferenceProfile": {"pace": "标准", "maxTransferMinutes": 45, "hotelStrategy": "近地铁枢纽", "learnedHints": []},
            },
            {"recommended": "rail", "options": []},
            {"recommended_modes": ["taxi"], "notes": []},
            hotels,
            pois,
            {},
            {},
            original_days,
        )

        self.assertFalse(result["quality_review"]["repaired"])
        self.assertEqual(result["itinerary_days"], original_days)
        self.assertIn("不存在", result["quality_review"]["issues"][-1]["message"])

    def test_activity_missing_ticket_defaults_to_zero_but_paid_sources_stay(self):
        amap_meta = StructuredTravelPlanner._cost_metadata(
            category="activity",
            poi_cost=120,
            fallback_cost=80,
        )
        self.assertEqual(amap_meta["cost_source"], "amap_cost")
        self.assertEqual(amap_meta["cost_estimate"], 120)

        ai_meta = StructuredTravelPlanner._cost_metadata(
            category="activity",
            fallback_cost=80,
            use_poi_cost=False,
            ai_price_range={"min": 30, "max": 90, "currency": "CNY", "unit": "person"},
            ai_price_note="AI 常识估算，需以官方/现场为准。",
        )
        self.assertEqual(ai_meta["cost_source"], "ai_price_range")
        self.assertEqual(ai_meta["cost_estimate"], 60)

        free_meta = StructuredTravelPlanner._cost_metadata(
            category="activity",
            fallback_cost=80,
            use_poi_cost=False,
        )
        self.assertEqual(free_meta["cost_source"], "free_or_no_ticket_default")
        self.assertEqual(free_meta["cost_estimate"], 0)

        zero_ai_meta = StructuredTravelPlanner._cost_metadata(
            category="activity",
            fallback_cost=80,
            use_poi_cost=False,
            ai_price_range={"min": 0, "max": 0, "currency": "CNY", "unit": "person"},
        )
        self.assertEqual(zero_ai_meta["cost_source"], "free_or_no_ticket_default")
        self.assertEqual(zero_ai_meta["cost_estimate"], 0)

        food_meta = StructuredTravelPlanner._cost_metadata(
            category="food",
            fallback_cost=80,
            use_poi_cost=False,
        )
        self.assertEqual(food_meta["cost_source"], "category_rule")
        self.assertEqual(food_meta["cost_estimate"], 80)

    def test_budget_tickets_do_not_increase_for_free_ticket_default(self):
        planner = planner_with_toolbox(FakeToolbox())
        budget = planner._build_budget(
            {"travelers": 2, "days": 2, "hotelLevel": "舒适", "budget": 2000, "estimatedDistanceKm": 100},
            {"recommended": "rail", "raw": "二等座通常约 45-70 元", "options": []},
            {"recommended_modes": [], "segments": []},
            {"candidates": [{"cost_estimate": 420, "cost_source": "ai_price_range"}]},
            {},
            [
                {
                    "day": 1,
                    "items": [
                        {"category": "activity", "cost_estimate": 0, "cost_source": "free_or_no_ticket_default"},
                        {"category": "food", "cost_estimate": 80, "cost_source": "category_rule"},
                    ],
                }
            ],
        )

        self.assertEqual(budget["breakdown"]["tickets"], 0)
        self.assertEqual(budget["sources"]["tickets"], "free_or_no_ticket_default")
        self.assertEqual(budget["breakdown"]["food"], 160)

    def test_budget_sources_follow_hotel_and_local_segment_sources(self):
        planner = planner_with_toolbox(FakeToolbox())
        prefs = {"travelers": 2, "days": 2, "hotelLevel": "舒适", "budget": 2000, "estimatedDistanceKm": 100}
        budget = planner._build_budget(
            prefs,
            {"recommended": "rail", "raw": "二等座通常约 45-70 元", "options": []},
            {
                "recommended_modes": ["transit"],
                "segments": [
                    {"source": "amap_route", "cost_estimate": 5, "cost_unit": "person"},
                    {"source": "rule_fallback", "cost_estimate": 18, "cost_unit": "party"},
                ],
            },
            {"candidates": [{"cost_estimate": 420, "cost_source": "ai_price_range"}]},
            {},
            [
                {
                    "day": 1,
                    "items": [
                        {"category": "food", "cost_estimate": 80, "cost_source": "amap_cost"},
                        {"category": "activity", "cost_estimate": 60, "cost_source": "category_rule"},
                    ],
                }
            ],
        )

        self.assertEqual(budget["sources"]["hotel"], "ai_price_range")
        self.assertEqual(budget["sources"]["local_transport"], "amap_route")
        self.assertEqual(budget["breakdown"]["local_transport"], 28)

    def test_amap_static_marker_label_stays_single_character(self):
        self.assertEqual(amap_static_marker_label("A", 0), "A")
        self.assertEqual(len(amap_static_marker_label("10", 9)), 1)
        self.assertNotEqual(amap_static_marker_label("10", 9), "10")


if __name__ == "__main__":
    unittest.main()
