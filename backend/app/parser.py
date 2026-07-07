"""Legacy parser module.

The application now uses the configured AI provider for all generation paths. This module is kept
only to make old imports fail softly during the transition.
"""


def parse_order(_: str):
    raise RuntimeError("本地规则解析已停用，请使用 /ai/text-to-3d、/ai/image-to-3d 或 /ai/text-to-images。")
