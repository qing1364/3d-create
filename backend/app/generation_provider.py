from . import config
from .hunyuan_provider import HunyuanProvider
from .tripo_provider import MockTripoProvider, TripoProvider


def get_generation_provider():
    if config.HUNYUAN_API_KEY == "mock" or config.TRIPO_API_KEY == "mock":
        return MockTripoProvider()
    if config.GENERATION_PROVIDER == "tripo":
        return TripoProvider()
    if config.GENERATION_PROVIDER == "hunyuan":
        return HunyuanProvider()
    raise RuntimeError(f"未知生成供应商：{config.GENERATION_PROVIDER}")


def current_provider_name() -> str:
    if config.HUNYUAN_API_KEY == "mock" or config.TRIPO_API_KEY == "mock":
        return "mock"
    return config.GENERATION_PROVIDER
