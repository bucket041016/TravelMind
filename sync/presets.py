"""内置精选旅行方案快照（0 LLM 消耗 / 免配额秒开体验）。

快照数据存放在 ``sync/preset_data/*.json``，本模块负责按固定展示顺序加载
并提供深拷贝查询接口，用于在公开演示站中提供：
- 新访客免消耗一键预览完整旅行桌面（含高德实景图、静态地图、天气、预算拆分、RAG 攻略、行程编辑）
- 访客当日免费 AI 规划次数用尽或全站触发熔断时的兜底体验
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

_PRESET_DATA_DIR = Path(__file__).resolve().parent / "preset_data"
_PRESET_ORDER = ("gz-sz-2d", "cd-3d")


def _load_presets() -> dict[str, dict[str, Any]]:
    loaded: dict[str, dict[str, Any]] = {}
    for preset_id in _PRESET_ORDER:
        path = _PRESET_DATA_DIR / f"{preset_id}.json"
        if path.is_file():
            loaded[preset_id] = json.loads(path.read_text(encoding="utf-8"))
    if _PRESET_DATA_DIR.is_dir():
        for path in sorted(_PRESET_DATA_DIR.glob("*.json")):
            if path.stem not in loaded:
                loaded[path.stem] = json.loads(path.read_text(encoding="utf-8"))
    return loaded


_PRESETS: dict[str, dict[str, Any]] = _load_presets()


def list_presets() -> list[dict[str, Any]]:
    """返回所有精选示例的摘要列表。"""
    return [
        {
            "id": preset["id"],
            "title": preset["title"],
            "subtitle": preset["subtitle"],
            "tags": list(preset["tags"]),
        }
        for preset in _PRESETS.values()
    ]


def get_preset(preset_id: str) -> dict[str, Any] | None:
    """按 ID 获取完整的精选示例深拷贝。"""
    entry = _PRESETS.get(str(preset_id or "").strip())
    if not entry:
        return None
    return {
        "id": entry["id"],
        "title": entry["title"],
        "subtitle": entry["subtitle"],
        "tags": list(entry["tags"]),
        "plan": copy.deepcopy(entry["plan"]),
    }
