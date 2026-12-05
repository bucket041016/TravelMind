"""前端模块化源码读取辅助（供静态契约单元测试使用）。"""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def read_frontend_js(root: Path = PROJECT_ROOT) -> str:
    """按加载顺序拼接 web/js/*.js 与 web/app.js 的完整源码。"""
    web_dir = root / "web"
    parts: list[str] = []
    js_dir = web_dir / "js"
    if js_dir.is_dir():
        for path in sorted(js_dir.glob("*.js")):
            parts.append(path.read_text(encoding="utf-8"))
    entry = web_dir / "app.js"
    if entry.is_file():
        parts.append(entry.read_text(encoding="utf-8"))
    return "\n".join(parts)


def read_frontend_css(root: Path = PROJECT_ROOT) -> str:
    """拼接 web/styles.css 与 web/css/*.css 的完整样式源码。"""
    web_dir = root / "web"
    parts: list[str] = []
    entry = web_dir / "styles.css"
    if entry.is_file():
        parts.append(entry.read_text(encoding="utf-8"))
    css_dir = web_dir / "css"
    if css_dir.is_dir():
        for path in sorted(css_dir.glob("*.css")):
            parts.append(path.read_text(encoding="utf-8"))
    return "\n".join(parts)
