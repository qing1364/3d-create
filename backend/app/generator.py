"""Legacy parametric generator module.

All active generation now goes through the configured AI provider. The old local parametric
generator is intentionally not used by the service layer.
"""


def export_assets(*_, **__):
    raise RuntimeError("本地参数化生成已停用。")
