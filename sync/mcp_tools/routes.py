"""地理编码、高德天气与多模式跨城/市内路线规划工具实现。"""

from __future__ import annotations

from datetime import datetime
import requests

try:
    from mcp_tools.amap_client import (
        _amap_get,
        _format_distance,
        _format_duration,
        _get_amap_key,
        _normalize_city_name,
        _parse_location,
        _sanitize_error,
        _to_float,
    )
    from mcp_tools.knowledge_data import (
        CITY_ALIASES,
        RAIL_ROUTE_KNOWLEDGE,
        ROUTE_KNOWLEDGE,
    )
except ModuleNotFoundError:  # pragma: no cover - 包方式导入时回退
    from sync.mcp_tools.amap_client import (
        _amap_get,
        _format_distance,
        _format_duration,
        _get_amap_key,
        _normalize_city_name,
        _parse_location,
        _sanitize_error,
        _to_float,
    )
    from sync.mcp_tools.knowledge_data import (
        CITY_ALIASES,
        RAIL_ROUTE_KNOWLEDGE,
        ROUTE_KNOWLEDGE,
    )


def _geocode_address(address: str, city: str = "") -> dict:
    data = _amap_get(
        "/v3/geocode/geo",
        {
            "address": address,
            **({"city": city} if city else {}),
        },
    )
    geocodes = data.get("geocodes") or []
    if not geocodes:
        raise RuntimeError(f"未能在高德地图中解析地址：{address}")
    return geocodes[0]


def _get_weather_from_amap(city: str, date: str) -> str:
    geocode = _geocode_address(city, city)
    adcode = geocode.get("adcode")
    if not adcode:
        raise RuntimeError(f"未能解析 {city} 的行政区划编码")

    target_index = 1 if "明天" in date or "tomorrow" in date.lower() else 0
    data = _amap_get(
        "/v3/weather/weatherInfo",
        {
            "city": adcode,
            "extensions": "all",
        },
    )
    forecasts = data.get("forecasts") or []
    casts = (forecasts[0].get("casts") if forecasts else []) or []

    if target_index < len(casts):
        cast = casts[target_index]
        return (
            f"{city}{date}天气（高德）：白天{cast.get('dayweather', '未知')}，"
            f"夜间{cast.get('nightweather', '未知')}；"
            f"气温 {cast.get('nighttemp', '未知')}~{cast.get('daytemp', '未知')}°C；"
            f"白天{cast.get('daywind', '未知')}风 {cast.get('daypower', '未知')}级。"
        )

    live_data = _amap_get(
        "/v3/weather/weatherInfo",
        {
            "city": adcode,
            "extensions": "base",
        },
    )
    lives = live_data.get("lives") or []
    if not lives:
        raise RuntimeError(f"高德未返回 {city} 天气")
    live = lives[0]
    return (
        f"{city}当前天气（高德）：{live.get('weather', '未知')}，"
        f"气温 {live.get('temperature', '未知')}°C，"
        f"湿度 {live.get('humidity', '未知')}%，"
        f"{live.get('winddirection', '未知')}风 {live.get('windpower', '未知')}级，"
        f"发布时间 {live.get('reporttime', '未知')}。"
    )


def _summarize_driving(data: dict, limit: int) -> list[str]:
    route = data.get("route", {})
    paths = route.get("paths") or []
    summaries = []
    selected_paths = paths[:limit]
    durations = [
        _to_float(path.get("duration") or (path.get("cost") or {}).get("duration"))
        for path in selected_paths
    ]
    toll_values = [
        _to_float(path.get("tolls") or (path.get("cost") or {}).get("tolls"), default=-1)
        for path in selected_paths
    ]
    valid_durations = [duration for duration in durations if duration > 0]
    best_duration = min(valid_durations) if valid_durations else 0
    valid_tolls = [
        toll
        for duration, toll in zip(durations, toll_values)
        if toll >= 0 and (not best_duration or duration <= best_duration * 1.35)
    ]
    if not valid_tolls:
        valid_tolls = [toll for toll in toll_values if toll >= 0]
    cheapest_toll = min(valid_tolls) if valid_tolls else -1

    for index, path in enumerate(selected_paths, start=1):
        cost = path.get("cost") or {}
        tolls = path.get("tolls") or cost.get("tolls")
        traffic_lights = path.get("traffic_lights") or cost.get("traffic_lights")
        duration_seconds = _to_float(path.get("duration") or cost.get("duration"))
        toll_value = _to_float(tolls, default=-1)
        traffic_light_count = int(_to_float(traffic_lights))
        tags = []
        if tolls:
            tags.append(f"过路费约 {tolls} 元")
        if traffic_lights:
            tags.append(f"红绿灯约 {traffic_lights} 个")
        tag_text = f"，{'，'.join(tags)}" if tags else ""
        summaries.append(
            f"{index}. 驾车路线：{_format_distance(path.get('distance'))}，"
            f"{_format_duration(duration_seconds)}{tag_text}。\n"
            f"   方案判断：{_driving_route_advice(duration_seconds, toll_value, traffic_light_count, best_duration, cheapest_toll)}"
        )

    return summaries


def _driving_route_advice(
    duration_seconds: float,
    tolls: float,
    traffic_lights: int,
    best_duration: float,
    cheapest_toll: float,
) -> str:
    signals = []

    if best_duration and duration_seconds <= best_duration * 1.08:
        signals.append("耗时最短梯队")
    elif best_duration and duration_seconds >= best_duration * 1.35:
        signals.append("耗时明显更长")
    else:
        signals.append("耗时中等")

    if tolls >= 0:
        if tolls <= 0:
            signals.append("基本无过路费")
        elif cheapest_toll >= 0 and tolls <= cheapest_toll + 8:
            signals.append("过路费较低")
        elif cheapest_toll >= 0 and tolls >= cheapest_toll + 20:
            signals.append("过路费偏高")

    if traffic_lights:
        if traffic_lights <= 10:
            signals.append("红绿灯少")
        elif traffic_lights >= 20:
            signals.append("市区/地面路段较多")

    if best_duration and duration_seconds <= best_duration * 1.08:
        scene = "赶时间、带行李或多人同行时优先考虑"
    elif tolls == 0 and best_duration and duration_seconds >= best_duration * 1.25:
        scene = "不赶时间且想省高速费时才考虑"
    elif traffic_lights >= 20:
        scene = "更适合作为备选，可能受市区拥堵影响"
    else:
        scene = "作为费用和耗时比较均衡的备选"

    return f"{'；'.join(signals)}。适合：{scene}。"


def _summarize_walking_or_bicycling(data: dict, mode_label: str, limit: int) -> list[str]:
    route = data.get("route", {})
    paths = route.get("paths") or []
    summaries = []

    for index, path in enumerate(paths[:limit], start=1):
        distance = _to_float(path.get("distance"))
        if distance > 5000:
            advice = f"{mode_label}距离偏长，更适合作为市内接驳参考，不建议作为主路线。"
        else:
            advice = f"适合最后一公里接驳或短距离慢行，注意天气和行李负担。"
        summaries.append(
            f"{index}. {mode_label}路线：{_format_distance(path.get('distance'))}，"
            f"{_format_duration(path.get('duration'))}。\n"
            f"   接驳提示：{advice}"
        )

    return summaries


def _summarize_transit(data: dict, limit: int) -> list[str]:
    route = data.get("route", {})
    transits = route.get("transits") or []
    summaries = []

    for index, transit in enumerate(transits[:limit], start=1):
        segments = transit.get("segments") or []
        lines = []
        walking_distance = 0.0

        for segment in segments:
            walking = segment.get("walking") or {}
            walking_distance += _to_float(walking.get("distance"))
            bus = segment.get("bus") or {}
            buslines = bus.get("buslines") or []
            for busline in buslines[:1]:
                name = busline.get("name")
                departure = (busline.get("departure_stop") or {}).get("name")
                arrival = (busline.get("arrival_stop") or {}).get("name")
                if name:
                    if departure and arrival:
                        lines.append(f"{name}（{departure} -> {arrival}）")
                    else:
                        lines.append(name)
            railway = segment.get("railway") or {}
            if railway.get("name"):
                lines.append(railway["name"])

        line_text = "；".join(lines[:4]) if lines else "暂无换乘线路详情"
        cost = transit.get("cost")
        cost_text = f"，票价约 {cost} 元" if cost else ""
        summaries.append(
            f"{index}. 公交换乘：{_format_distance(transit.get('distance'))}，"
            f"{_format_duration(transit.get('duration'))}{cost_text}，"
            f"步行约 {_format_distance(walking_distance)}。\n"
            f"   换乘方案：{line_text}"
        )

    return summaries


def _summarize_rail_route(origin_city: str, destination_city: str) -> list[str]:
    origin_key = _normalize_city_name(origin_city)
    destination_key = _normalize_city_name(destination_city)
    rail = RAIL_ROUTE_KNOWLEDGE.get((origin_key, destination_key))

    if rail:
        return [
            (
                f"1. 高铁/城际铁路：{rail['stations']}，车程{rail['duration']}。\n"
                f"   费用参考：{rail['ticket']}。\n"
                f"   班次特点：{rail['frequency']}。\n"
                f"   方案判断：{rail['advice']}"
            )
        ]

    route = ROUTE_KNOWLEDGE.get((origin_key, destination_key))
    if route:
        return [
            (
                f"1. 高铁/城际铁路建议：{origin_key} -> {destination_key}，预计{route['duration']}。\n"
                f"   路线摘要：{route['summary']}\n"
                "   方案判断：适合作为跨城主交通，具体车次、票价和余票请以 12306 为准。"
            )
        ]

    return [
        (
            f"1. 高铁/城际铁路：暂未内置 {origin_key} -> {destination_key} 的车站与票价信息。\n"
            "   方案判断：如果两地有高铁/动车直达，通常适合作为跨城主交通；车次、票价和余票请以 12306 为准。"
        )
    ]


def _call_amap_route(mode: str, origin: str, destination: str, city1: str, city2: str, limit: int) -> list[str]:
    if mode == "rail":
        return _summarize_rail_route(city1, city2)

    if mode == "driving":
        data = _amap_get(
            "/v5/direction/driving",
            {
                "origin": origin,
                "destination": destination,
                "show_fields": "cost,navi",
                "alternative_route": str(max(limit, 1)),
                "strategy": "32",
            },
        )
        return _summarize_driving(data, limit)

    if mode == "transit":
        data = _amap_get(
            "/v3/direction/transit/integrated",
            {
                "origin": origin,
                "destination": destination,
                "city": city1,
                "cityd": city2,
                "strategy": "0",
            },
        )
        return _summarize_transit(data, limit)

    if mode == "walking":
        data = _amap_get(
            "/v5/direction/walking",
            {
                "origin": origin,
                "destination": destination,
                "show_fields": "navi",
            },
        )
        return _summarize_walking_or_bicycling(data, "步行", limit)

    if mode == "bicycling":
        data = _amap_get(
            "/v5/direction/bicycling",
            {
                "origin": origin,
                "destination": destination,
                "show_fields": "navi",
            },
        )
        return _summarize_walking_or_bicycling(data, "骑行", limit)

    raise RuntimeError(f"不支持的高德路线模式：{mode}")

def get_current_time() -> str:
    """获取当前时间

    Returns:
        str: 当前时间的字符串表示
    """
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def get_weather(city: str, date: str):
    """获取指定城市在特定日期的天气情况。

    Args:
        city (str): 需要查询天气的城市名称，例如 "北京" 或 "London"。
        date (str): 需要查询的日期，可以使用 "今天"、"明天" 等相对描述，或 "2023.10.27" 这样的具体日期。

    Returns:
        str: 包含该城市天气情况描述的原始文本。
    """
    try:
        if _get_amap_key():
            return _get_weather_from_amap(city, date)
    except Exception as amap_error:
        amap_error_text = _sanitize_error(amap_error)
    else:
        amap_error_text = ""

    endpoint = "https://wttr.in"
    query_city = CITY_ALIASES.get(city.strip(), city.strip())

    try:
        response = requests.get(
            f"{endpoint}/{query_city}",
            params={"format": "j1", "lang": "zh"},
            timeout=15,
        )
        response.raise_for_status()
        data = response.json()

        target_index = 1 if "明天" in date or "tomorrow" in date.lower() else 0
        forecast_days = data.get("weather", [])
        current = data.get("current_condition", [{}])[0]

        if target_index < len(forecast_days):
            day = forecast_days[target_index]
            astronomy = day.get("astronomy", [{}])[0]
            hourly = day.get("hourly", [{}])
            noon = hourly[min(4, len(hourly) - 1)] if hourly else {}
            desc = noon.get("lang_zh", [{}])[0].get("value") or noon.get("weatherDesc", [{}])[0].get("value", "未知")
            return (
                f"{city}（{query_city}）{date}天气：{desc}。"
                f"气温 {day.get('mintempC', '未知')}~{day.get('maxtempC', '未知')}°C，"
                f"降水概率 {noon.get('chanceofrain', '未知')}%，"
                f"风速 {noon.get('windspeedKmph', '未知')} km/h，"
                f"日出 {astronomy.get('sunrise', '未知')}，日落 {astronomy.get('sunset', '未知')}。"
            )

        desc = current.get("lang_zh", [{}])[0].get("value") or current.get("weatherDesc", [{}])[0].get("value", "未知")
        return (
            f"{city}（{query_city}）当前天气：{desc}，"
            f"气温 {current.get('temp_C', '未知')}°C，"
            f"体感 {current.get('FeelsLikeC', '未知')}°C，"
            f"湿度 {current.get('humidity', '未知')}%。"
        )
    except Exception as e:
        fallback_note = f"高德天气失败：{amap_error_text}；" if amap_error_text else ""
        return (
            f"{city}{date}天气暂时无法实时获取：{fallback_note}备用天气源失败：{_sanitize_error(e)}。"
            "建议出发前再次确认天气预警；短途出行可准备雨具、防晒和 1 小时机动时间。"
        )


def amap_geocode(address: str, city: str = "") -> str:
    """调用高德地图地理编码，将地址转换为经纬度坐标。

    Args:
        address (str): 待解析地址，例如 "福州南站"、"厦门北站"、"广州塔"。
        city (str): 可选城市名，用于提升地址解析准确度，例如 "福州"。

    Returns:
        str: 地址、城市、经纬度坐标和行政区划编码。
    """
    try:
        geocode = _geocode_address(address, city)
        location, formatted_address, resolved_city = _parse_location(geocode)
        return (
            f"高德地理编码结果：{formatted_address or address}；"
            f"城市：{resolved_city or city or '未知'}；"
            f"坐标：{location}；"
            f"adcode：{geocode.get('adcode', '未知')}。"
        )
    except Exception as e:
        return f"高德地理编码失败：{_sanitize_error(e)}"


def amap_plan_routes(
    origin: str,
    destination: str,
    origin_city: str = "",
    destination_city: str = "",
    modes: str = "driving,transit",
    max_routes: int = 3,
) -> str:
    """调用高德地图路线规划，返回多种/多条出行路线和建议。

    Args:
        origin (str): 出发地地址或 POI，例如 "福州南站"、"广州市区"。
        destination (str): 目的地地址或 POI，例如 "厦门北站"、"深圳市中心"。
        origin_city (str): 出发城市，例如 "福州"。用于高德地理编码和公交跨城查询。
        destination_city (str): 目的城市，例如 "厦门"。用于高德地理编码和公交跨城查询。
        modes (str): 路线模式，逗号分隔，可选 rail, driving, transit, walking, bicycling。
        max_routes (int): 每种模式最多返回几条路线，建议 1 到 5。

    Returns:
        str: 多种出行方式的路线摘要，包括距离、耗时、费用/换乘、路线取舍和建议。
    """
    try:
        max_routes = max(1, min(int(max_routes), 5))
        origin_geocode = _geocode_address(origin, origin_city)
        destination_geocode = _geocode_address(destination, destination_city)
        origin_location, origin_address, resolved_origin_city = _parse_location(origin_geocode)
        destination_location, destination_address, resolved_destination_city = _parse_location(destination_geocode)

        if not origin_city:
            origin_city = resolved_origin_city
        if not destination_city:
            destination_city = resolved_destination_city

        requested_modes = [
            mode.strip().lower()
            for mode in modes.split(",")
            if mode.strip()
        ]
        if not requested_modes:
            requested_modes = ["driving", "transit"]

        mode_labels = {
            "rail": "高铁/城际铁路",
            "driving": "驾车",
            "transit": "公交/地铁",
            "walking": "步行",
            "bicycling": "骑行",
        }
        sections = [
            "高德路线规划结果",
            f"出发地：{origin_address or origin}（{origin_location}）",
            f"目的地：{destination_address or destination}（{destination_location}）",
        ]
        advice = []

        for mode in requested_modes:
            try:
                route_summaries = _call_amap_route(
                    mode,
                    origin_location,
                    destination_location,
                    origin_city,
                    destination_city,
                    max_routes,
                )
                if route_summaries:
                    sections.append(f"\n【{mode_labels.get(mode, mode)}】")
                    sections.extend(route_summaries)
                else:
                    sections.append(f"\n【{mode_labels.get(mode, mode)}】高德未返回可用路线。")
            except Exception as route_error:
                sections.append(f"\n【{mode_labels.get(mode, mode)}】查询失败：{_sanitize_error(route_error)}")

        if "transit" in requested_modes:
            advice.append("公共交通适合不想开车、目的地靠近地铁/公交站时选择。")
        if "rail" in requested_modes:
            advice.append("高铁/城际适合作为跨城主交通，车次、票价和余票请以 12306 为准。")
        if "driving" in requested_modes:
            advice.append("驾车路线请结合实时路况、停车难度和过路费综合判断。")
        if "walking" in requested_modes or "bicycling" in requested_modes:
            advice.append("步行/骑行更适合同城短距离，跨城出行建议只作为市内接驳参考。")
        if advice:
            sections.append("\n出行建议：" + " ".join(advice))

        return "\n".join(sections)
    except Exception as e:
        return f"高德路线规划失败：{_sanitize_error(e)}"


def plan_route(origin: str, destination: str, transport_mode: str = "高铁") -> str:
    """规划两个城市之间的出行路线。

    Args:
        origin (str): 出发城市，例如 "福州"。
        destination (str): 目的地城市，例如 "厦门"。
        transport_mode (str): 交通方式，例如 "高铁"、"自驾"、"公共交通"。

    Returns:
        str: 路线摘要、距离、耗时和分步建议。
    """
    route = ROUTE_KNOWLEDGE.get((origin, destination))
    if not route:
        return (
            f"{origin} -> {destination} 路线建议：优先选择{transport_mode}或城际铁路。"
            "当前演示知识库暂无精确路线，建议补充地图 API 后获取实时距离、路况和换乘方案。"
        )

    steps = "\n".join(f"{index}. {step}" for index, step in enumerate(route["steps"], start=1))
    return (
        f"{origin} -> {destination}，推荐交通方式：{transport_mode}。\n"
        f"距离：约 {route['distance_km']} 公里；预计耗时：{route['duration']}。\n"
        f"路线摘要：{route['summary']}\n"
        f"分步路线：\n{steps}"
    )
