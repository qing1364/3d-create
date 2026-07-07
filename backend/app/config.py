from pathlib import Path
import os


BASE_DIR = Path(__file__).resolve().parents[1]
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", BASE_DIR / "storage"))
STORAGE_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{(BASE_DIR / 'preview.db').as_posix()}",
)
PUBLIC_API_URL = os.getenv("PUBLIC_API_URL", "http://localhost:8000")
WEB_PUBLIC_URL = os.getenv("WEB_PUBLIC_URL", "http://localhost:3000")
TASK_MODE = os.getenv("TASK_MODE", "local")
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

GENERATION_PROVIDER = os.getenv("GENERATION_PROVIDER", "hunyuan").lower()

HUNYUAN_API_KEY = os.getenv("HUNYUAN_API_KEY", "")
HUNYUAN_API_BASE_URL = os.getenv("HUNYUAN_API_BASE_URL", "https://tokenhub.tencentmaas.com")
HUNYUAN_3D_MODEL = os.getenv("HUNYUAN_3D_MODEL", "hy-3d-3.1")
HUNYUAN_IMAGE_MODEL = os.getenv("HUNYUAN_IMAGE_MODEL", "hy-image-lite")
HUNYUAN_ENABLE_PBR = os.getenv("HUNYUAN_ENABLE_PBR", "true").lower() == "true"
HUNYUAN_GENERATE_TYPE = os.getenv("HUNYUAN_GENERATE_TYPE", "Normal")
HUNYUAN_FACE_COUNT = int(os.getenv("HUNYUAN_FACE_COUNT", "500000"))
HUNYUAN_TASK_TIMEOUT_SECONDS = int(os.getenv("HUNYUAN_TASK_TIMEOUT_SECONDS", "900"))

TRIPO_API_KEY = os.getenv("TRIPO_API_KEY", "")
TRIPO_REGION = os.getenv("TRIPO_REGION", "china").lower()
TRIPO_API_BASE_URL = os.getenv("TRIPO_API_BASE_URL", "https://api.tripo3d.com/v2/openapi")
TRIPO_MODEL_VERSION = os.getenv("TRIPO_MODEL_VERSION", "v2.5-20250123")
TRIPO_TEXTURE = os.getenv("TRIPO_TEXTURE", "true").lower() == "true"
TRIPO_PBR = os.getenv("TRIPO_PBR", "true").lower() == "true"
TRIPO_TEXTURE_QUALITY = os.getenv("TRIPO_TEXTURE_QUALITY", "standard")
TRIPO_GEOMETRY_QUALITY = os.getenv("TRIPO_GEOMETRY_QUALITY", "standard")
TRIPO_TASK_TIMEOUT_SECONDS = int(os.getenv("TRIPO_TASK_TIMEOUT_SECONDS", "600"))
