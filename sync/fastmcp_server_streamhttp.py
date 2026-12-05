"""TravelMind Streamable-HTTP MCP 服务端入口。

核心实现按职责拆分至 ``sync/mcp_tools/``：
- ``knowledge_data.py``：城市别名、默认路线与地方特色美食参考表
- ``amap_client.py``：高德 HTTP 客户端、缓存、QPS 限流、重试与脱敏
- ``routes.py``：天气、地理编码与跨城/市内路线规划
- ``poi_search.py``：景点、美食与酒店的高德 V5 / 本地语料库混合检索

本模块负责注册所有 ``@mcp.tool()`` 工具并向上游与单元测试提供向后兼容导出。
"""

from __future__ import annotations

from datetime import datetime
import os
from pathlib import Path
from fastmcp import FastMCP

try:
    from knowledge import retrieve as retrieve_knowledge
    from mcp_tools.amap_client import (
        AMAP_API_BASE,
        PROJECT_ROOT,
        _amap_get,
        _format_distance,
        _format_duration,
        _get_amap_key,
        _is_public_mode,
        _normalize_city_name,
        _parse_location,
        _sanitize_error,
        _sanitize_filename,
        _to_float,
    )
    from mcp_tools.knowledge_data import (
        CITY_ALIASES,
        POI_KNOWLEDGE,
        LOCAL_SPECIALTY_FOOD_KNOWLEDGE,
        RAIL_ROUTE_KNOWLEDGE,
        ROUTE_KNOWLEDGE,
    )
    from mcp_tools.poi_search import (
        _amap_search_pois,
        _clean_amap_value,
        _format_poi_items,
        search_hotels as _search_hotels_impl,
        search_poi as _search_poi_impl,
    )
    from mcp_tools.routes import (
        amap_geocode as _amap_geocode_impl,
        amap_plan_routes as _amap_plan_routes_impl,
        get_current_time as _get_current_time_impl,
        get_weather as _get_weather_impl,
        plan_route as _plan_route_impl,
    )
except ModuleNotFoundError:  # pragma: no cover - 包方式导入时回退
    from sync.knowledge import retrieve as retrieve_knowledge
    from sync.mcp_tools.amap_client import (
        AMAP_API_BASE,
        PROJECT_ROOT,
        _amap_get,
        _format_distance,
        _format_duration,
        _get_amap_key,
        _is_public_mode,
        _normalize_city_name,
        _parse_location,
        _sanitize_error,
        _sanitize_filename,
        _to_float,
    )
    from sync.mcp_tools.knowledge_data import (
        CITY_ALIASES,
        POI_KNOWLEDGE,
        LOCAL_SPECIALTY_FOOD_KNOWLEDGE,
        RAIL_ROUTE_KNOWLEDGE,
        ROUTE_KNOWLEDGE,
    )
    from sync.mcp_tools.poi_search import (
        _amap_search_pois,
        _clean_amap_value,
        _format_poi_items,
        search_hotels as _search_hotels_impl,
        search_poi as _search_poi_impl,
    )
    from sync.mcp_tools.routes import (
        amap_geocode as _amap_geocode_impl,
        amap_plan_routes as _amap_plan_routes_impl,
        get_current_time as _get_current_time_impl,
        get_weather as _get_weather_impl,
        plan_route as _plan_route_impl,
    )

mcp = FastMCP(name="travel-agent-mcp")

get_current_time = mcp.tool()(_get_current_time_impl)
get_weather = mcp.tool()(_get_weather_impl)
amap_geocode = mcp.tool()(_amap_geocode_impl)
amap_plan_routes = mcp.tool()(_amap_plan_routes_impl)
plan_route = mcp.tool()(_plan_route_impl)
search_poi = mcp.tool()(_search_poi_impl)
search_hotels = mcp.tool()(_search_hotels_impl)



@mcp.tool()
def estimate_budget(origin: str, destination: str, days: int = 2, travelers: int = 1, hotel_level: str = "舒适") -> str:
    """估算一次城市短途出行的预算。

    Args:
        origin (str): 出发城市，例如 "福州"。
        destination (str): 目的地城市，例如 "厦门"。
        days (int): 出行天数。
        travelers (int): 出行人数。
        hotel_level (str): 酒店档位，例如 "经济"、"舒适"、"高端"。

    Returns:
        str: 按交通、住宿、餐饮、门票和市内交通拆分的预算估算。
    """
    hotel_price = {"经济": 220, "舒适": 380, "高端": 680}.get(hotel_level, 380)
    train_price = ROUTE_KNOWLEDGE.get((origin, destination), {}).get("distance_km", 180) * 0.6
    transport_total = round(train_price * 2 * travelers)
    hotel_total = hotel_price * max(days - 1, 1)
    food_total = 120 * days * travelers
    ticket_total = 160 * travelers
    local_total = 80 * days * travelers
    total = transport_total + hotel_total + food_total + ticket_total + local_total

    return (
        f"{origin} -> {destination} {days}天{travelers}人预算估算（{hotel_level}档）：\n"
        f"城际交通：约 {transport_total} 元；住宿：约 {hotel_total} 元；"
        f"餐饮：约 {food_total} 元；门票/体验：约 {ticket_total} 元；"
        f"市内交通：约 {local_total} 元；总计：约 {total} 元。"
    )


@mcp.tool()
def kb_retrieve(city: str, query: str = "", limit: int = 8) -> dict:
    """从人工策展的目的地知识库检索城市攻略与景点详情，用于补充高德不提供的背景事实。

    知识库只提供背景知识与解释（亮点、建议时长、预约规则、室内/雨天替代、本地贴士），
    不提供地点坐标、实时价格、库存或班次；真实地点与坐标仍由高德 POI 工具负责。

    Args:
        city (str): 目的地城市，例如 "深圳"。
        query (str): 可选检索词。为空时返回该城市攻略与全部景点条目；
            传入景点名时返回该景点及其相关条目的详情。
        limit (int): 返回条目上限，默认 8。

    Returns:
        dict: 城市攻略、命中条目与来源状态；城市未覆盖时 provider_status 为 not_covered。
    """
    try:
        return retrieve_knowledge(city, query=query, limit=limit)
    except Exception as exc:  # noqa: BLE001 - 工具不抛异常，降级为未覆盖
        return {
            "provider_status": "not_covered",
            "city": str(city or ""),
            "query": str(query or ""),
            "city_guide": None,
            "entries": [],
            "coverage": "none",
            "note": f"知识库检索失败：{_sanitize_error(exc)}",
        }


@mcp.tool()
def search_poi_keyword(city: str, keyword: str, limit: int = 8) -> str:
    """按具体地点或关键词精准搜索目的地高德 POI（供行程自由编辑时插入或替换地点）。

    Args:
        city (str): 目的地城市，例如 "深圳"。
        keyword (str): 具体景点、餐厅、商圈或关键词，例如 "南山博物馆"、"大梅沙"、"椰子鸡"。
        limit (int): 最多返回数量，1 到 15。

    Returns:
        str: 带评分、人均、地址、坐标的编号 POI 列表。
    """
    clean_keyword = str(keyword or "").strip()
    if not clean_keyword:
        return "请输入需要检索的地点或关键词。"
    bounded_limit = max(1, min(int(limit or 8), 15))

    def _local_keyword_fallback(reason: str) -> str:
        local_pois = search_local_pois(city, keywords=clean_keyword, limit=bounded_limit + 4)
        local_lines = _format_poi_items(local_pois, limit=bounded_limit, dedupe_nested=False, dedupe_brand=False)
        if local_lines:
            return "\n".join(
                [
                    f"{city} 关键词「{clean_keyword}」本地高德离线 POI 搜索结果（{reason}）",
                    "\n【关键词检索结果】",
                    *local_lines,
                ]
            )
        return f"{city} 关键词「{clean_keyword}」检索暂不可用（{reason}）。"

    if not _get_amap_key():
        return _local_keyword_fallback("未配置高德 Key")
    try:
        pois = _amap_search_pois(city, clean_keyword, "", limit=min(bounded_limit + 4, 20))
        lines = _format_poi_items(pois, limit=bounded_limit, dedupe_nested=False, dedupe_brand=False)
        if not lines:
            fallback_text = _local_keyword_fallback("高德实时接口未返回结果")
            if "【关键词检索结果】" in fallback_text:
                return fallback_text
            return f"{city} 未检索到与「{clean_keyword}」相关的高德 POI。"
        return "\n".join(
            [
                f"{city} 关键词「{clean_keyword}」高德 POI 搜索结果",
                "\n【关键词检索结果】",
                *lines,
            ]
        )
    except Exception as exc:
        return _local_keyword_fallback(f"高德实时检索失败：{_sanitize_error(exc)}")


@mcp.tool()
def search_travel_knowledge(query: str, city: str = "", top_k: int = 4) -> str:
    """混合检索 TravelMind 旅游攻略 RAG 知识库（策展城市库 + 内置 Markdown + 用户自定义攻略）。

    Args:
        query (str): 查询语句，例如 "深圳雨天室内路线"、"鼓浪屿船票预约避坑"。
        city (str): 可选目的地城市过滤，例如 "深圳"、"厦门"。
        top_k (int): 返回最相关的攻略片段数量，默认 4。

    Returns:
        str: 命中的攻略片段摘要与来源。
    """
    try:
        try:
            from knowledge.rag_service import get_rag_service
        except ModuleNotFoundError:
            from sync.knowledge.rag_service import get_rag_service
        rag = get_rag_service()
        hits = rag.retrieve(query, city=city, top_k=max(1, min(int(top_k or 4), 8)))
        if not hits:
            return "知识库中未检索到直接相关的攻略片段。"
        lines = [f"TravelMind 攻略知识库检索结果（模式：{hits[0].get('retrieval_mode', 'bm25_metadata')}）："]
        for idx, hit in enumerate(hits, start=1):
            lines.append(
                f"{idx}. 【{hit.get('title', '攻略')} · {hit.get('section', '')}】（城市：{hit.get('city', '通用')}，来源：{hit.get('source', '')}）\n"
                f"   {hit.get('content', '')}"
            )
        return "\n".join(lines)
    except Exception as exc:
        return f"旅游攻略知识库检索失败：{_sanitize_error(exc)}"


@mcp.tool()
def write_itinerary_file(title: str, markdown_content: str, filename: str = "") -> str:
    """将生成的出行方案写入本地 Markdown 文件。

    Args:
        title (str): 行程标题。
        markdown_content (str): 完整的 Markdown 行程内容。
        filename (str): 可选文件名，例如 "xiamen_2days.md"。

    Returns:
        str: 文件保存路径。
    """
    if _is_public_mode():
        return "公开演示模式已禁用服务端本地文件写入，请在网页端直接导出 Markdown 或打印保存 PDF。"
    content = str(markdown_content or "")
    if len(content.encode("utf-8")) > 512 * 1024:
        return "行程文件过大（超过 512KB 上限），已拒绝写入。"
    output_dir = Path(__file__).resolve().parents[1] / "outputs"
    output_dir.mkdir(exist_ok=True)
    if not filename:
        filename = f"{title}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"
    file_path = output_dir / _sanitize_filename(filename)
    file_path.write_text(content, encoding="utf-8")
    return f"行程文件已生成：{file_path}"

if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host=os.getenv("MCP_HOST", "127.0.0.1"),
        port=int(os.getenv("MCP_PORT", "8098")),
        path="/my-custom-path",
        log_level=os.getenv("MCP_LOG_LEVEL", "info"),
    )
