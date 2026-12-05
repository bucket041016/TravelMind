"""TravelMind 测试套件。"""

import os

# 离线测试默认跳过 .env，并清除继承的外部 API 密钥。
os.environ.setdefault("TRAVELMIND_DISABLE_DOTENV", "1")
if os.environ.get("TRAVELMIND_DISABLE_DOTENV") == "1":
    for key in ("DEEPSEEK_API_KEY", "AMAP_MAPS_API_KEY", "AMAP_API_KEY", "GAODE_API_KEY", "TAVILY_API_KEY"):
        os.environ.pop(key, None)
