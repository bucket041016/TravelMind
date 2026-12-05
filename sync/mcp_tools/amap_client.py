"""高德 Web API 客户端、内存缓存、QPS 节流、重试与通用工具函数。"""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime
import os
from pathlib import Path
import re
import threading
import time
import requests
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if os.getenv("TRAVELMIND_DISABLE_DOTENV") != "1":
    load_dotenv(PROJECT_ROOT / ".env")

AMAP_API_BASE = "https://restapi.amap.com"

_AMAP_CACHE: dict[tuple[str, tuple[tuple[str, str], ...]], tuple[float, dict]] = {}
_AMAP_REQUEST_LOCK = threading.Lock()
_AMAP_LAST_REQUEST_AT = 0.0
_AMAP_QPS_BACKOFF_SECONDS = (0.8, 1.6, 3.2)


_SECRET_ERROR_PATTERNS = (
    (re.compile(r"sk-[A-Za-z0-9]{12,}"), "sk-***"),
    (re.compile(r"(?i)((?:[?&]|\b)key=)[^&\s\"']+"), r"\1***"),
    (re.compile(r"(?i)(api[_-]?key\s*[:=]\s*)[^\s,;\"']+"), r"\1***"),
    (re.compile(r"(?i)(token\s*[:=]\s*)[^\s,;\"']+"), r"\1***"),
)


def _sanitize_error(exc: object) -> str:
    """脱敏异常信息中的 API Key 与令牌，避免随工具返回透传给前端或 LLM。"""
    text = str(exc or "")
    for pattern, replacement in _SECRET_ERROR_PATTERNS:
        text = pattern.sub(replacement, text)
    return text


def _is_public_mode() -> bool:
    return str(os.getenv("TRAVELMIND_PUBLIC_MODE", "off")).strip().lower() in {"1", "true", "yes", "on"}


def _sanitize_filename(filename: str) -> str:
    safe_name = re.sub(r"[^\w\-.]+", "_", filename.strip(), flags=re.UNICODE).lstrip(".")
    if not safe_name or safe_name in {".", ".."}:
        return f"itinerary_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"
    return safe_name


def _get_amap_key() -> str:
    return (
        os.getenv("AMAP_MAPS_API_KEY")
        or os.getenv("AMAP_API_KEY")
        or os.getenv("GAODE_API_KEY")
        or ""
    ).strip()


def _get_env_float(name: str, default: float, minimum: float = 0.0) -> float:
    try:
        value = float(os.getenv(name, str(default)))
    except ValueError:
        return default
    return max(value, minimum)


def _get_env_int(name: str, default: int, minimum: int = 0) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        return default
    return max(value, minimum)


def _amap_cache_key(path: str, params: dict) -> tuple[str, tuple[tuple[str, str], ...]]:
    normalized_params = {**params, "output": "json"}
    return (
        path,
        tuple(
            sorted((str(key), str(value)) for key, value in normalized_params.items())
        ),
    )


def _get_cached_amap_response(cache_key: tuple[str, tuple[tuple[str, str], ...]], now: float) -> dict | None:
    cached = _AMAP_CACHE.get(cache_key)
    if not cached:
        return None
    expires_at, data = cached
    if expires_at <= now:
        _AMAP_CACHE.pop(cache_key, None)
        return None
    return deepcopy(data)


def _store_amap_response(cache_key: tuple[str, tuple[tuple[str, str], ...]], data: dict) -> None:
    ttl = _get_env_float("AMAP_CACHE_TTL_SECONDS", 600.0)
    if ttl <= 0:
        return

    if len(_AMAP_CACHE) >= _get_env_int("AMAP_CACHE_MAX_ITEMS", 256, minimum=16):
        oldest_key = min(_AMAP_CACHE, key=lambda key: _AMAP_CACHE[key][0])
        _AMAP_CACHE.pop(oldest_key, None)

    _AMAP_CACHE[cache_key] = (time.monotonic() + ttl, deepcopy(data))


def _is_amap_qps_error(info: str) -> bool:
    info_upper = info.upper()
    return "QPS" in info_upper or "CUQPS" in info_upper


def _reserve_amap_wait_seconds() -> float:
    """在短锁内预约下一次允许请求的时间槽，在锁外休眠以防阻塞并发缓存命中。"""
    global _AMAP_LAST_REQUEST_AT

    min_interval = _get_env_float("AMAP_MIN_REQUEST_INTERVAL_SECONDS", 0.45)
    with _AMAP_REQUEST_LOCK:
        now = time.monotonic()
        target_at = max(now, _AMAP_LAST_REQUEST_AT + min_interval)
        _AMAP_LAST_REQUEST_AT = target_at
    return max(0.0, target_at - now)


def _amap_get(path: str, params: dict) -> dict:
    key = _get_amap_key()
    if not key:
        raise RuntimeError("未配置高德 Key，请在 .env 中设置 AMAP_MAPS_API_KEY=你的高德 Web服务 Key。")

    cache_key = _amap_cache_key(path, params)
    max_retries = _get_env_int("AMAP_MAX_RETRIES", 3)
    attempts = max(1, max_retries + 1)

    with _AMAP_REQUEST_LOCK:
        cached = _get_cached_amap_response(cache_key, time.monotonic())
    if cached is not None:
        return cached

    last_error = ""
    for attempt in range(attempts):
        wait_seconds = _reserve_amap_wait_seconds()
        if wait_seconds > 0:
            time.sleep(wait_seconds)

        # 并发等待期间可能已有前序请求写入缓存，发 HTTP 前再检查一次
        with _AMAP_REQUEST_LOCK:
            cached = _get_cached_amap_response(cache_key, time.monotonic())
        if cached is not None:
            return cached

        try:
            response = requests.get(
                f"{AMAP_API_BASE}{path}",
                params={**params, "key": key, "output": "json"},
                timeout=20,
            )
            response.raise_for_status()
            data = response.json()
        except Exception as exc:
            last_error = _sanitize_error(exc)
            if attempt < attempts - 1:
                time.sleep(_AMAP_QPS_BACKOFF_SECONDS[min(attempt, len(_AMAP_QPS_BACKOFF_SECONDS) - 1)])
                continue
            raise RuntimeError(f"高德接口请求失败：{last_error}") from None

        if str(data.get("status", "1")) == "1":
            with _AMAP_REQUEST_LOCK:
                _store_amap_response(cache_key, data)
            return deepcopy(data)

        info = _sanitize_error(data.get("info") or data.get("infocode") or "未知错误")
        last_error = info
        if _is_amap_qps_error(info) and attempt < attempts - 1:
            time.sleep(_AMAP_QPS_BACKOFF_SECONDS[min(attempt, len(_AMAP_QPS_BACKOFF_SECONDS) - 1)])
            continue

        raise RuntimeError(f"高德 API 调用失败：{info}")

    raise RuntimeError(f"高德 API 调用失败：{last_error or '未知错误'}")


def _to_float(value, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _format_distance(meters) -> str:
    meters_float = _to_float(meters)
    if meters_float <= 0:
        return "未知"
    if meters_float >= 1000:
        return f"{meters_float / 1000:.1f} km"
    return f"{meters_float:.0f} m"


def _format_duration(seconds) -> str:
    seconds_int = int(_to_float(seconds))
    if seconds_int <= 0:
        return "未知"
    minutes = round(seconds_int / 60)
    if minutes < 60:
        return f"{minutes} 分钟"
    hours, rest_minutes = divmod(minutes, 60)
    return f"{hours} 小时 {rest_minutes} 分钟" if rest_minutes else f"{hours} 小时"


def _normalize_city_name(city: str) -> str:
    return re.sub(r"(市|城区|地区)$", "", str(city or "").strip())


def _parse_location(geocode: dict) -> tuple[str, str, str]:
    location = geocode.get("location", "")
    formatted_address = geocode.get("formatted_address") or geocode.get("name") or ""
    city = geocode.get("city") or geocode.get("province") or ""
    if isinstance(city, list):
        city = city[0] if city else ""
    return location, formatted_address, city
