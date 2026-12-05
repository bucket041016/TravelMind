"""景点、美食、地方特色与酒店的高德 V5 / 本地语料库混合检索实现。"""

from __future__ import annotations

import re

try:
    from knowledge.local_poi_store import (
        search_local_hotels,
        search_local_pois,
    )
    from mcp_tools.amap_client import (
        _amap_get,
        _get_amap_key,
        _normalize_city_name,
        _sanitize_error,
        _to_float,
    )
    from mcp_tools.knowledge_data import (
        POI_KNOWLEDGE,
        GENERIC_SPECIALTY_FOOD_PATTERNS,
        LOCAL_SPECIALTY_FOOD_KNOWLEDGE,
        POI_CANDIDATE_LIMIT,
        POI_DISPLAY_LIMIT,
        POI_FOOD_TYPES,
        POI_HOTEL_CANDIDATE_LIMIT,
        POI_HOTEL_DISPLAY_LIMIT,
        POI_HOTEL_TYPES,
        POI_SCENIC_DIVERSE_LIMIT,
        POI_SCENIC_QUERY_LIMIT,
        POI_SCENIC_TYPES,
        POI_SPECIALTY_CANDIDATE_LIMIT,
        POI_SPECIALTY_DISPLAY_LIMIT,
        POI_SPECIALTY_KEYWORD_LIMIT,
    )
except ModuleNotFoundError:  # pragma: no cover - 包方式导入时回退
    from sync.knowledge.local_poi_store import (
        search_local_hotels,
        search_local_pois,
    )
    from sync.mcp_tools.amap_client import (
        _amap_get,
        _get_amap_key,
        _normalize_city_name,
        _sanitize_error,
        _to_float,
    )
    from sync.mcp_tools.knowledge_data import (
        POI_KNOWLEDGE,
        GENERIC_SPECIALTY_FOOD_PATTERNS,
        LOCAL_SPECIALTY_FOOD_KNOWLEDGE,
        POI_CANDIDATE_LIMIT,
        POI_DISPLAY_LIMIT,
        POI_FOOD_TYPES,
        POI_HOTEL_CANDIDATE_LIMIT,
        POI_HOTEL_DISPLAY_LIMIT,
        POI_HOTEL_TYPES,
        POI_SCENIC_DIVERSE_LIMIT,
        POI_SCENIC_QUERY_LIMIT,
        POI_SCENIC_TYPES,
        POI_SPECIALTY_CANDIDATE_LIMIT,
        POI_SPECIALTY_DISPLAY_LIMIT,
        POI_SPECIALTY_KEYWORD_LIMIT,
    )


def _clean_amap_value(value) -> str:
    if value is None or value == [] or value == {}:
        return ""
    if isinstance(value, list):
        return "、".join(str(item) for item in value if item)
    return str(value).strip()


def _lookup_city_data(city: str, data_by_city: dict):
    city_text = re.sub(r"\s+", "", city or "")
    normalized = city_text.removesuffix("市").removesuffix("市区")
    candidates = [city_text, normalized]

    for candidate in candidates:
        if candidate in data_by_city:
            return data_by_city[candidate]

    for known_city, data in data_by_city.items():
        if known_city and (known_city in city_text or city_text in known_city):
            return data
    return None


def _get_city_poi_knowledge(city: str) -> dict | None:
    return _lookup_city_data(city, POI_KNOWLEDGE)


def _get_local_specialty_foods(city: str) -> list[dict]:
    return _lookup_city_data(city, LOCAL_SPECIALTY_FOOD_KNOWLEDGE) or []


def _resolve_poi_city(city: str) -> str:
    try:
        geocode = _geocode_address(city, city)
        return _clean_amap_value(geocode.get("adcode")) or city
    except Exception:
        return city


def _poi_interest_keyword(preference: str) -> tuple[str, str]:
    if re.search(r"博物馆|展览|室内", preference):
        return "博物馆", ""
    if re.search(r"亲子|孩子|小朋友", preference):
        return "亲子乐园", ""
    if re.search(r"海边|海景|沙滩", preference):
        return "海边", ""
    if re.search(r"夜景|夜游", preference):
        return "夜景", ""
    if re.search(r"拍照|出片|摄影", preference):
        return "景点", POI_SCENIC_TYPES
    return "景点", POI_SCENIC_TYPES


def _scenic_search_queries(preference: str) -> list[tuple[str, str]]:
    preference = str(preference or "")
    preferred: list[tuple[str, str]] = []
    if re.search(r"博物馆|展览|室内", preference):
        preferred.extend([("博物馆", ""), ("美术馆", ""), ("展览馆", "")])
    if re.search(r"亲子|孩子|小朋友", preference):
        preferred.extend([("主题乐园", ""), ("科技馆", ""), ("动物园", "")])
    if re.search(r"海边|海景|沙滩", preference):
        preferred.extend([("海滨", ""), ("海边", ""), ("码头", "")])
    if re.search(r"夜景|夜游", preference):
        preferred.extend([("夜景", ""), ("步行街", ""), ("商圈", "")])
    if re.search(r"拍照|出片|摄影", preference):
        preferred.extend([("创意园", ""), ("美术馆", ""), ("城市观光", "")])

    baseline = [
        _poi_interest_keyword(preference),
        ("博物馆", ""),
        ("历史文化", ""),
        ("创意园", ""),
        ("步行街", ""),
        ("海滨", ""),
        ("主题乐园", ""),
        ("夜景", ""),
    ]
    queries: list[tuple[str, str]] = []
    seen = set()
    for keyword, types in [*preferred, *baseline]:
        key = (keyword, types)
        if not keyword or key in seen:
            continue
        queries.append(key)
        seen.add(key)
        if len(queries) >= POI_SCENIC_QUERY_LIMIT:
            break
    return queries


def _is_park_like_poi(poi: dict) -> bool:
    text = f"{poi.get('name') or ''}{poi.get('type') or ''}"
    return any(keyword in text for keyword in ["公园", "园林", "湿地", "森林"])


def _is_unsuitable_scenic_poi(poi: dict) -> bool:
    name = _clean_amap_value(poi.get("name"))
    poi_type = _clean_amap_value(poi.get("type"))
    text = f"{name}{poi_type}"
    playable_shopping_keywords = ["步行街", "古镇", "创意园", "文化园", "欢乐港湾", "海上世界", "中英街", "老街", "街区", "商圈"]
    if any(keyword in poi_type for keyword in ["公司企业", "餐饮服务", "住宿服务"]):
        return True
    if "购物服务" in poi_type and not any(keyword in name for keyword in playable_shopping_keywords):
        return True
    if any(keyword in text for keyword in ["有限公司", "集团有限公司", "工程", "停车场", "售票处", "入口", "出口", "卫生间"]):
        return True
    return False


def _dedupe_poi_dicts(pois: list[dict]) -> list[dict]:
    deduped = []
    seen = set()
    for poi in pois:
        if _is_unsuitable_scenic_poi(poi):
            continue
        name = _clean_amap_value(poi.get("name"))
        address = _clean_amap_value(poi.get("address"))
        location = _clean_amap_value(poi.get("location"))
        key = (_normalize_poi_name(name), address, location)
        if not key[0] or key in seen:
            continue
        seen.add(key)
        deduped.append(poi)
    return deduped


def _search_diverse_scenic_pois(city: str, preference: str) -> tuple[list[dict], str]:
    buckets: list[list[dict]] = []
    query_labels = []
    for keyword, types in _scenic_search_queries(preference):
        try:
            pois = _amap_search_pois(city, keyword, types, limit=6)
        except Exception:
            continue
        pois = _dedupe_poi_dicts(pois)
        if not pois:
            continue
        buckets.append(pois)
        query_labels.append(keyword)

    non_park_candidates: list[dict] = []
    park_candidates: list[dict] = []
    seen = set()
    max_bucket = max((len(bucket) for bucket in buckets), default=0)
    for index in range(max_bucket):
        for bucket in buckets:
            if index >= len(bucket):
                continue
            poi = bucket[index]
            name = _clean_amap_value(poi.get("name"))
            address = _clean_amap_value(poi.get("address"))
            location = _clean_amap_value(poi.get("location"))
            key = (_normalize_poi_name(name), address, location)
            if not key[0] or key in seen:
                continue
            seen.add(key)
            if _is_park_like_poi(poi):
                park_candidates.append(poi)
            else:
                non_park_candidates.append(poi)

    mixed: list[dict] = []

    # 多元候选优先，公园作为真实 POI 补位；目标是避免前 5 个全是公园，而不是排斥公园。
    for poi in non_park_candidates[:5]:
        mixed.append(poi)
        if len(mixed) >= POI_SCENIC_DIVERSE_LIMIT:
            return mixed, "、".join(query_labels)

    remaining_non_parks = non_park_candidates[5:]
    while len(mixed) < POI_SCENIC_DIVERSE_LIMIT and (remaining_non_parks or park_candidates):
        if remaining_non_parks:
            mixed.append(remaining_non_parks.pop(0))
            if len(mixed) >= POI_SCENIC_DIVERSE_LIMIT:
                break
        if park_candidates:
            mixed.append(park_candidates.pop(0))

    return mixed, "、".join(query_labels)


def _amap_search_pois(
    city: str,
    keywords: str,
    types: str = "",
    limit: int = POI_CANDIDATE_LIMIT,
) -> list[dict]:
    data = _amap_get(
        "/v5/place/text",
        {
            "keywords": keywords,
            "region": _resolve_poi_city(city),
            "city_limit": "true",
            "page_size": str(max(1, min(limit, 25))),
            "page_num": "1",
            "show_fields": "business,photos",
            **({"types": types} if types else {}),
        },
    )
    raw_pois = data.get("pois") or []
    normalized: list[dict] = []
    for poi in raw_pois[:limit]:
        if isinstance(poi, dict) and not poi.get("biz_ext") and isinstance(poi.get("business"), dict):
            poi = {**poi, "biz_ext": poi["business"]}
        normalized.append(poi)
    return normalized


def _normalize_poi_name(name: str) -> str:
    normalized = re.sub(r"[（(].*?[）)]", "", name)
    normalized = re.sub(r"[-—_·].*$", "", normalized)
    normalized = re.sub(r"\s+", "", normalized)
    return normalized.strip()


def _is_nested_poi_name(name: str, existing_names: list[str]) -> bool:
    normalized = _normalize_poi_name(name)
    if not normalized:
        return False

    for existing in existing_names:
        existing_normalized = _normalize_poi_name(existing)
        if not existing_normalized:
            continue
        if normalized == existing_normalized:
            return True
        if normalized.startswith(existing_normalized) or existing_normalized.startswith(normalized):
            return True
    return False


def _format_poi_items(
    pois: list[dict],
    limit: int = POI_DISPLAY_LIMIT,
    dedupe_nested: bool = False,
    dedupe_brand: bool = False,
) -> list[str]:
    lines = []
    seen = set()
    seen_names = []
    seen_brands = set()

    for poi in pois:
        name = _clean_amap_value(poi.get("name"))
        address = _clean_amap_value(poi.get("address"))
        district = _clean_amap_value(poi.get("adname") or poi.get("pname"))
        poi_type = _clean_amap_value(poi.get("type"))
        location = _clean_amap_value(poi.get("location"))
        biz_ext = (
            poi.get("biz_ext")
            if isinstance(poi.get("biz_ext"), dict)
            else (poi.get("business") if isinstance(poi.get("business"), dict) else {})
        )
        rating = _clean_amap_value(biz_ext.get("rating"))
        cost = _clean_amap_value(biz_ext.get("cost"))
        photos = poi.get("photos") if isinstance(poi.get("photos"), list) else []
        photo_url = ""
        if photos:
            first_photo = photos[0] if isinstance(photos[0], dict) else {}
            photo_url = _clean_amap_value(first_photo.get("url"))

        if not name:
            continue

        key = (name, address)
        if key in seen:
            continue
        if dedupe_nested and _is_nested_poi_name(name, seen_names):
            continue
        brand_key = _normalize_poi_name(name)
        if dedupe_brand and brand_key and brand_key in seen_brands:
            continue

        seen.add(key)
        seen_names.append(name)
        if brand_key:
            seen_brands.add(brand_key)

        meta = []
        if district:
            meta.append(district)
        if rating and rating not in {"0", "0.0"}:
            meta.append(f"评分 {rating}")
        if cost and cost not in {"0", "0.0"}:
            meta.append(f"人均约 {cost} 元")
        if poi_type:
            meta.append(poi_type.split(";")[0])

        address_text = f"；地址：{address}" if address else ""
        location_text = f"；坐标：{location}" if location else ""
        photo_text = f"；图片：{photo_url}" if photo_url else ""
        meta_text = f"（{'，'.join(meta)}）" if meta else ""
        lines.append(f"{len(lines) + 1}. {name}{meta_text}{address_text}{location_text}{photo_text}")

        if len(lines) >= limit:
            break

    return lines


def _format_specialty_food_items(
    specialty_foods: list[dict],
    limit: int = POI_SPECIALTY_DISPLAY_LIMIT,
) -> list[str]:
    lines = []

    for item in specialty_foods:
        name = str(item.get("name") or "").strip()
        note = str(item.get("note") or "").strip()
        if not name:
            continue
        note_text = f"：{note}" if note else ""
        lines.append(f"{len(lines) + 1}. {name}{note_text}")
        if len(lines) >= limit:
            break

    return lines


def _city_keyword_prefix(city: str) -> str:
    city_text = re.sub(r"\s+", "", city or "")
    return city_text.removesuffix("市区").removesuffix("市")


def _generic_specialty_food_keywords(city: str) -> list[str]:
    city_prefix = _city_keyword_prefix(city)
    if not city_prefix:
        return list(GENERIC_SPECIALTY_FOOD_PATTERNS)
    return [f"{city_prefix}{pattern}" for pattern in GENERIC_SPECIALTY_FOOD_PATTERNS]


def _specialty_food_search_keywords(specialty_foods: list[dict], city: str = "") -> list[str]:
    keywords = []
    seen = set()

    for item in specialty_foods:
        item_keywords = item.get("keywords") or [item.get("name")]
        for keyword in item_keywords:
            keyword_text = str(keyword or "").strip()
            if not keyword_text or keyword_text in seen:
                continue
            keywords.append(keyword_text)
            seen.add(keyword_text)
            break
        if len(keywords) >= POI_SPECIALTY_KEYWORD_LIMIT:
            break

    return keywords or _generic_specialty_food_keywords(city)[:POI_SPECIALTY_KEYWORD_LIMIT]


def _amap_search_specialty_food_pois(city: str, specialty_foods: list[dict]) -> list[dict]:
    pois = []
    keywords = _specialty_food_search_keywords(specialty_foods, city)

    for keyword in keywords:
        try:
            pois.extend(
                _amap_search_pois(
                    city,
                    keyword,
                    POI_FOOD_TYPES,
                    limit=POI_SPECIALTY_CANDIDATE_LIMIT,
                )
            )
        except Exception:
            continue

    return pois


def _search_poi_with_amap(city: str, preference: str) -> str:
    scenic_keyword, scenic_types = _poi_interest_keyword(preference)
    scenic_pois, scenic_strategy = _search_diverse_scenic_pois(city, preference)
    if not scenic_pois:
        scenic_pois = _amap_search_pois(city, scenic_keyword, scenic_types)
        scenic_strategy = scenic_keyword
    food_pois = _amap_search_pois(city, "餐厅", POI_FOOD_TYPES)
    specialty_foods = _get_local_specialty_foods(city)
    specialty_pois = _amap_search_specialty_food_pois(city, specialty_foods)

    scenic_lines = _format_poi_items(scenic_pois, dedupe_nested=True)
    specialty_food_lines = _format_specialty_food_items(specialty_foods)
    specialty_place_lines = _format_poi_items(specialty_pois, dedupe_brand=True)
    food_lines = _format_poi_items(food_pois, dedupe_brand=True)

    if not scenic_lines and not specialty_food_lines and not specialty_place_lines and not food_lines:
        raise RuntimeError("高德未返回可用 POI。")

    specialty_keywords = "、".join(_specialty_food_search_keywords(specialty_foods, city))
    sections = [
        f"{city} 高德 POI 搜索结果（偏好：{preference}）",
        f"搜索策略：景点/活动使用多类型关键词「{scenic_strategy or scenic_keyword}」，地方特色关键词「{specialty_keywords}」，普通餐厅关键词「餐厅」，限定城市范围。",
    ]
    if scenic_lines:
        sections.append("\n【景点/活动】")
        sections.extend(scenic_lines)
    if specialty_food_lines:
        sections.append("\n【地方特色美食】")
        sections.extend(specialty_food_lines)
    elif specialty_place_lines:
        sections.append("\n【地方特色美食线索】")
        sections.append(f"1. 暂无「{city}」内置菜品知识，已改用高德关键词「{specialty_keywords}」检索特色店铺、老字号和小吃。")
        sections.append("2. 建议优先选择评分、人均、距离都合适的本地店，并把小吃/老字号安排在午餐、夜宵或景点之间。")
    if specialty_place_lines:
        sections.append("\n【特色店铺参考】")
        sections.extend(specialty_place_lines)
    if food_lines:
        sections.append("\n【美食/餐厅】")
        sections.extend(food_lines)
    sections.append("\n出行提示：特色美食来自城市知识库并结合高德 POI 搜索落地到店铺；评分、人均和营业状态可能随时间变化，热门餐厅建议提前取号或预约。")
    return "\n".join(sections)


def _search_poi_from_local(city: str, preference: str, reason: str = "") -> str:
    # 优先使用本地离线采集的高德真实 POI 语料库（含真实坐标、地址、评分、人均）
    pref_text = str(preference or "")
    prefer_indoor = bool(re.search(r"室内|雨天|博物馆|美术馆|展览|避暑|文化", pref_text))
    scenic_pois = search_local_pois(
        city,
        categories=("indoor_culture", "scenic") if prefer_indoor else ("scenic", "indoor_culture"),
        limit=POI_DISPLAY_LIMIT + 4,
    )
    food_pois = search_local_pois(city, categories=("food_local",), limit=POI_DISPLAY_LIMIT)
    if scenic_pois or food_pois:
        scenic_lines = _format_poi_items(scenic_pois, limit=POI_DISPLAY_LIMIT, dedupe_nested=True)
        food_lines = _format_poi_items(food_pois, limit=POI_DISPLAY_LIMIT, dedupe_brand=True)
        fallback_prefix = f"高德实时 POI 搜索暂不可用（{reason}），已自动切换至本地高德离线 POI 语料库。\n" if reason else ""
        sections = [f"{fallback_prefix}{city} 本地高德离线 POI 推荐（偏好：{preference}，provider_status=local_amap_corpus）："]
        if scenic_lines:
            sections.append("\n【景点/活动】")
            sections.extend(scenic_lines)
        if food_lines:
            sections.append("\n【美食/餐厅】")
            sections.extend(food_lines)
        sections.append("\n出行提示：上述地点来自本地高德离线采集语料库（含真实坐标与评分参考），实际营业状态与票价请以出行前实时核实为准。")
        return "\n".join(sections)

    poi = _get_city_poi_knowledge(city)
    specialty_lines = _format_specialty_food_items(_get_local_specialty_foods(city))
    fallback_prefix = f"高德 POI 搜索暂不可用（{reason}），已降级到本地示例库。\n" if reason else ""
    if not poi:
        if specialty_lines:
            return "\n".join(
                [
                    f"{fallback_prefix}{city} 暂无内置景点数据，但已匹配到地方特色美食库。",
                    "\n【地方特色美食】",
                    *specialty_lines,
                    "\n出行提示：高德服务恢复后，Agent 会继续补充景点、特色店铺地址、评分和人均信息。",
                ]
            )

        generic_keywords = "、".join(_generic_specialty_food_keywords(city))
        return (
            f"{fallback_prefix}{city} 暂无内置 POI 数据。\n"
            "\n【地方特色美食线索】\n"
            f"1. 建议优先用「{generic_keywords}」作为高德检索关键词。\n"
            "2. 选择店铺时优先看评分、人均、距离和营业状态，少选跨城连锁店，多选本地小吃、老字号或美食街。\n"
            "3. 稍后恢复高德服务后，Agent 会自动给出对应店铺参考。"
        )

    tips = "；".join(poi["tips"])
    sections = [
        f"{fallback_prefix}{city} POI 推荐（偏好：{preference}）：",
        "\n【经典景点】",
        *[f"{index}. {name}" for index, name in enumerate(poi["classic"], start=1)],
    ]
    if specialty_lines:
        sections.extend(["\n【地方特色美食】", *specialty_lines])
    else:
        sections.extend(
            [
                "\n【美食推荐】",
                *[f"{index}. {name}" for index, name in enumerate(poi["food"], start=1)],
            ]
        )
    sections.append(f"\n出行提示：{tips}。")
    return "\n".join(sections)


def search_poi(city: str, preference: str = "经典景点") -> str:
    """优先调用高德 POI 搜索查询目的地景点、美食和出行提示，失败时降级到本地示例库。

    Args:
        city (str): 目的地城市，例如 "厦门"。
        preference (str): 偏好类型，例如 "经典景点"、"美食"、"亲子"、"拍照"。

    Returns:
        str: 推荐景点、美食和提示。
    """
    if not _get_amap_key():
        return _search_poi_from_local(city, preference, "未配置高德 Key")

    try:
        return _search_poi_with_amap(city, preference)
    except Exception as exc:
        return _search_poi_from_local(city, preference, _sanitize_error(exc))


def _hotel_keyword_for_level(hotel_level: str) -> str:
    level = str(hotel_level or "").strip()
    if re.search(r"高端|豪华|五星", level):
        return "高端酒店"
    if re.search(r"经济|省钱|便宜|学生", level):
        return "经济型酒店"
    return "商务酒店"


def _is_unsuitable_hotel_poi(poi: dict, hotel_level: str) -> bool:
    level = str(hotel_level or "").strip()
    name = _clean_amap_value(poi.get("name"))
    poi_type = _clean_amap_value(poi.get("type"))
    text = f"{name}{poi_type}"
    if re.search(r"舒适|高端|豪华|五星", level):
        if re.search(r"青年旅舍|青旅|旅舍|招待所|旅馆|民宿|客栈|公寓", text):
            return True
    if re.search(r"高端|豪华|五星", level) and re.search(r"经济|快捷|精选|优选", text):
        return True
    return False


def _hotel_area_advice(city: str, hotel_level: str, near: str = "") -> str:
    level = str(hotel_level or "舒适").strip() or "舒适"
    if near:
        return f"优先选择{near}周边或地铁/打车 20 分钟内的{level}档酒店，减少第一天行李接驳。"
    return f"优先选择{city}核心商圈、地铁枢纽或第一天重点景点附近的{level}档酒店，兼顾交通和餐饮。"


def _search_hotels_from_local(city: str, hotel_level: str, reason: str = "", near: str = "", limit: int = 6) -> str:
    area = _hotel_area_advice(city, hotel_level, near)
    local_hotels = search_local_hotels(city, hotel_level=hotel_level, near=near, limit=limit + 4)
    if local_hotels:
        filtered = [poi for poi in local_hotels if not _is_unsuitable_hotel_poi(poi, hotel_level)]
        hotel_lines = _format_poi_items(filtered or local_hotels, limit=limit, dedupe_brand=True)
        if hotel_lines:
            prefix = f"高德实时酒店搜索暂不可用（{reason}），已自动切换至本地高德离线 POI 语料库。\n" if reason else ""
            return "\n".join(
                [
                    f"{prefix}{city} 酒店匹配结果（{hotel_level}档，provider_status=amap_fallback）",
                    f"住宿区域建议：{area}",
                    "搜索策略：本地高德离线语料库按住宿档位与片区匹配；候选含真实坐标与评分参考。",
                    "\n【酒店候选】",
                    *hotel_lines,
                    "\n出行提示：酒店候选来自本地高德离线语料库，不代表实时房态、可订价格或平台库存；正式版本需接入酒店供应商接口。",
                ]
            )

    prefix = f"酒店 POI 搜索暂不可用（{reason}），已降级到规则建议。\n" if reason else ""
    level = str(hotel_level or "舒适").strip() or "舒适"
    candidates = [
        f"{city}核心商圈{level}档酒店区域（示例）：适合第一次到达、晚间觅食和公共交通接驳。",
        f"{city}地铁枢纽周边{level}档酒店区域（示例）：适合多日行程和跨区移动。",
        f"{city}重点景点附近{level}档酒店区域（示例）：适合慢节奏或亲子行程。",
    ]
    return "\n".join(
        [
            f"{prefix}{city} 酒店匹配结果（provider_status=not_configured）",
            f"住宿区域建议：{area}",
            "\n【酒店候选】",
            *[f"{index}. {item}" for index, item in enumerate(candidates, start=1)],
            "\n出行提示：当前不是实时酒店库存，不代表可预订价格或剩余房量；正式版本需接入酒店供应商接口。",
        ]
    )


def search_hotels(city: str, hotel_level: str = "舒适", near: str = "", limit: int = 6) -> str:
    """搜索目的地城市酒店 POI，并按住宿档位给出候选区域和示例酒店。

    Args:
        city (str): 目的地城市，例如 "深圳"。
        hotel_level (str): 酒店档位，例如 "经济"、"舒适"、"高端"。
        near (str): 可选优先靠近的位置，例如 "深圳北站" 或 "鼓浪屿码头"。
        limit (int): 最多返回几个酒店候选。

    Returns:
        str: 酒店候选、住宿区域建议和实时库存说明。
    """
    limit = max(1, min(int(limit or POI_HOTEL_DISPLAY_LIMIT), POI_HOTEL_DISPLAY_LIMIT))
    area = _hotel_area_advice(city, hotel_level, near)

    if not _get_amap_key():
        return _search_hotels_from_local(city, hotel_level, "未配置高德 Key", near, limit=limit)

    keyword = _hotel_keyword_for_level(hotel_level)
    try:
        pois = _amap_search_pois(
            city,
            keyword,
            POI_HOTEL_TYPES,
            limit=POI_HOTEL_CANDIDATE_LIMIT,
        )
        filtered_pois = [poi for poi in pois if not _is_unsuitable_hotel_poi(poi, hotel_level)]
        hotel_lines = _format_poi_items(filtered_pois or pois, limit=limit, dedupe_brand=True)
        if not hotel_lines:
            raise RuntimeError("高德未返回酒店 POI。")
        return "\n".join(
            [
                f"{city} 酒店 POI 搜索结果（{hotel_level}档，provider_status=amap_fallback）",
                f"住宿区域建议：{area}",
                f"搜索策略：关键词「{keyword}」，限定城市范围；候选仅作位置和档位参考。",
                "\n【酒店候选】",
                *hotel_lines,
                "\n出行提示：酒店候选来自高德 POI，不代表实时房态、可订价格或平台库存；正式版本需接入酒店供应商接口。",
            ]
        )
    except Exception as exc:
        return _search_hotels_from_local(city, hotel_level, _sanitize_error(exc), near, limit=limit)
