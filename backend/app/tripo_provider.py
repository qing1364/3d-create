from dataclasses import dataclass
from pathlib import Path
import asyncio

import httpx
from PIL import Image, ImageDraw

from . import config


class TripoConfigurationError(RuntimeError):
    pass


class TripoGenerationError(RuntimeError):
    pass


@dataclass
class TripoModelResult:
    provider_task_id: str
    glb_path: Path
    render_path: Path
    metadata: dict


@dataclass
class TripoCandidateResult:
    images: list[Path]
    metadata: dict


class TripoProvider:
    def __init__(self) -> None:
        if not config.TRIPO_API_KEY:
            raise TripoConfigurationError("未配置 TRIPO_API_KEY，无法使用 Tripo AI 生成。")
        self.base_url = config.TRIPO_API_BASE_URL.rstrip("/")
        self.headers = {"Authorization": f"Bearer {config.TRIPO_API_KEY}"}
        self.is_v2 = "/v2/openapi" in self.base_url

    async def text_to_model(
        self,
        prompt: str,
        output_dir: Path,
        negative_prompt: str | None = None,
        options: dict | None = None,
    ) -> TripoModelResult:
        model_version = str((options or {}).get("model") or config.TRIPO_MODEL_VERSION)
        if self.is_v2:
            payload = {
                "type": "text_to_model",
                "prompt": prompt,
                "model_version": model_version,
                "texture": config.TRIPO_TEXTURE,
                "pbr": config.TRIPO_PBR,
                "texture_quality": config.TRIPO_TEXTURE_QUALITY,
            }
            if negative_prompt:
                payload["negative_prompt"] = negative_prompt
            async with httpx.AsyncClient(timeout=60) as client:
                await self._ensure_balance(client)
                task_id = await self._create_v2_task(client, payload)
                return await self._wait_download_model(client, task_id, output_dir)

        payload = {
            "prompt": prompt,
            "model": model_version,
            "texture": config.TRIPO_TEXTURE,
            "pbr": config.TRIPO_PBR,
            "texture_quality": config.TRIPO_TEXTURE_QUALITY,
        }
        if negative_prompt:
            payload["negative_prompt"] = negative_prompt
        async with httpx.AsyncClient(timeout=60) as client:
            task_id = await self._create_task(client, "/generation/text-to-model", payload)
            return await self._wait_download_model(client, task_id, output_dir)

    async def image_to_model(
        self,
        image_path: Path,
        output_dir: Path,
        options: dict | None = None,
        multi_view_images: list[dict] | None = None,
    ) -> TripoModelResult:
        if self.is_v2:
            async with httpx.AsyncClient(timeout=60) as client:
                await self._ensure_balance(client)
                file_token = await self._upload_v2_file(client, image_path)
                payload = {
                    "type": "image_to_model",
                    "file": file_token,
                    "model_version": config.TRIPO_MODEL_VERSION,
                    "texture": config.TRIPO_TEXTURE,
                    "pbr": config.TRIPO_PBR,
                    "texture_quality": config.TRIPO_TEXTURE_QUALITY,
                }
                task_id = await self._create_v2_task(client, payload)
                return await self._wait_download_model(client, task_id, output_dir)

        async with httpx.AsyncClient(timeout=60) as client:
            file_token = await self._upload_file(client, image_path)
            payload = {
                "file_token": file_token,
                "model": config.TRIPO_MODEL_VERSION,
                "texture": config.TRIPO_TEXTURE,
                "pbr": config.TRIPO_PBR,
                "texture_quality": config.TRIPO_TEXTURE_QUALITY,
            }
            task_id = await self._create_task(client, "/generation/image-to-model", payload)
            return await self._wait_download_model(client, task_id, output_dir)

    async def text_to_images(
        self,
        prompt: str,
        output_dir: Path,
        count: int = 4,
        aspect_ratio: str = "1:1",
        auto_prompt: bool = False,
        model: str | None = None,
        negative_prompt: str | None = None,
    ) -> TripoCandidateResult:
        output_dir.mkdir(parents=True, exist_ok=True)
        prompt = _compose_image_prompt(prompt, aspect_ratio, auto_prompt, negative_prompt)
        if self.is_v2:
            async with httpx.AsyncClient(timeout=60) as client:
                await self._ensure_balance(client)
                task_ids = [
                    await self._create_v2_task(client, {"type": "text_to_image", "prompt": prompt})
                    for _ in range(count)
                ]
                tasks = await asyncio.gather(*[self._wait_for_task(client, task_id) for task_id in task_ids])
                images: list[Path] = []
                for index, task in enumerate(tasks):
                    image_url = _first_existing(task.get("output", {}), ["generated_image", "image_url", "image", "rendered_image"])
                    if not image_url:
                        raise TripoGenerationError("Tripo 未返回可下载的候选图。")
                    image_path = output_dir / f"candidate-{index + 1}{_extension_from_url(image_url, '.jpg')}"
                    await self._download(client, image_url, image_path)
                    images.append(image_path)
                return TripoCandidateResult(images=images, metadata={"provider": "tripo-v2", "task_ids": task_ids, "tasks": tasks})

        async with httpx.AsyncClient(timeout=60) as client:
            task_ids = [
                await self._create_task(client, "/generation/text-to-image", {"prompt": prompt})
                for _ in range(count)
            ]
            tasks = await asyncio.gather(*[self._wait_for_task(client, task_id) for task_id in task_ids])
            images: list[Path] = []
            for index, task in enumerate(tasks):
                image_url = _first_existing(task.get("output", {}), ["image_url", "image", "rendered_image_url", "rendered_image"])
                if not image_url:
                    raise TripoGenerationError("Tripo 未返回可下载的候选图。")
                image_path = output_dir / f"candidate-{index + 1}{_extension_from_url(image_url, '.jpg')}"
                await self._download(client, image_url, image_path)
                images.append(image_path)
            return TripoCandidateResult(images=images, metadata={"provider": "tripo-v3", "task_ids": task_ids, "tasks": tasks})

    async def _ensure_balance(self, client: httpx.AsyncClient) -> None:
        if not self.is_v2:
            return
        response = await client.get(f"{self.base_url}/user/balance", headers=self.headers)
        data = _json_or_error(response)
        balance = float(data.get("data", {}).get("balance", 0) or 0)
        if balance <= 0:
            raise TripoGenerationError("Tripo 账户余额为 0，请先充值后再生成。")

    async def _create_v2_task(self, client: httpx.AsyncClient, payload: dict) -> str:
        response = await client.post(
            f"{self.base_url}/task",
            headers={**self.headers, "Content-Type": "application/json"},
            json=payload,
        )
        data = _json_or_error(response)
        if data.get("code") not in (0, "0", None):
            raise TripoGenerationError(data.get("message") or data.get("msg") or str(data))
        task_id = data.get("data", {}).get("task_id")
        if not task_id:
            raise TripoGenerationError(f"Tripo 未返回 task_id：{data}")
        return task_id

    async def _upload_v2_file(self, client: httpx.AsyncClient, image_path: Path) -> dict:
        with image_path.open("rb") as file:
            response = await client.post(
                f"{self.base_url}/upload",
                headers=self.headers,
                files={"file": (image_path.name, file, _content_type(image_path))},
            )
        data = _json_or_error(response)
        if data.get("code") not in (0, "0", None):
            raise TripoGenerationError(data.get("message") or data.get("msg") or str(data))
        image_token = data.get("data", {}).get("image_token")
        if not image_token:
            raise TripoGenerationError(f"Tripo 上传成功但未返回 image_token：{data}")
        return {"type": image_path.suffix.lower().lstrip(".") or "png", "file_token": image_token}

    async def _create_task(self, client: httpx.AsyncClient, path: str, payload: dict) -> str:
        response = await client.post(f"{self.base_url}{path}", headers={**self.headers, "Content-Type": "application/json"}, json=payload)
        data = _json_or_error(response)
        if data.get("code") not in (0, "0", None):
            raise TripoGenerationError(data.get("message") or data.get("msg") or str(data))
        task_id = data.get("data", {}).get("task_id")
        if not task_id:
            raise TripoGenerationError(f"Tripo 未返回 task_id：{data}")
        return task_id

    async def _upload_file(self, client: httpx.AsyncClient, image_path: Path) -> str:
        with image_path.open("rb") as file:
            response = await client.post(
                f"{self.base_url}/files/upload",
                headers=self.headers,
                files={"file": (image_path.name, file, _content_type(image_path))},
            )
        data = _json_or_error(response)
        if data.get("code") not in (0, "0", None):
            raise TripoGenerationError(data.get("message") or data.get("msg") or str(data))
        file_token = data.get("data", {}).get("file_token") or data.get("data", {}).get("token")
        if not file_token:
            raise TripoGenerationError(f"Tripo 上传成功但未返回 file_token：{data}")
        return file_token

    async def _wait_for_task(self, client: httpx.AsyncClient, task_id: str) -> dict:
        deadline = asyncio.get_running_loop().time() + config.TRIPO_TASK_TIMEOUT_SECONDS
        while True:
            task_path = f"/task/{task_id}" if self.is_v2 else f"/tasks/{task_id}"
            response = await client.get(f"{self.base_url}{task_path}", headers=self.headers)
            data = _json_or_error(response)
            task = data.get("data", data)
            status = task.get("status")
            if status == "success":
                return task
            if status in {"failed", "cancelled", "canceled", "banned", "expired"}:
                raise TripoGenerationError(task.get("error_msg") or task.get("message") or f"Tripo 任务失败：{status}")
            if asyncio.get_running_loop().time() > deadline:
                raise TimeoutError(f"Tripo 任务超时：{task_id}")
            await asyncio.sleep(2)

    async def _wait_download_model(self, client: httpx.AsyncClient, task_id: str, output_dir: Path) -> TripoModelResult:
        output_dir.mkdir(parents=True, exist_ok=True)
        task = await self._wait_for_task(client, task_id)
        output = task.get("output", {})
        model_url = _first_existing(output, ["model_url", "model", "pbr_model_url", "pbr_model", "base_model_url", "base_model"])
        render_url = _first_existing(output, ["rendered_image_url", "rendered_image", "image_url", "image"])
        if not model_url:
            raise TripoGenerationError("Tripo 未返回可下载的 GLB 模型。")
        if not render_url:
            raise TripoGenerationError("Tripo 未返回可下载的效果图。")
        glb_path = output_dir / "model.glb"
        render_path = output_dir / f"preview{_extension_from_url(render_url, '.png')}"
        await self._download(client, model_url, glb_path)
        await self._download(client, render_url, render_path)
        return TripoModelResult(
            provider_task_id=task_id,
            glb_path=glb_path,
            render_path=render_path,
            metadata={"provider": "tripo-v2" if self.is_v2 else "tripo-v3", "task": task, "base_url": self.base_url},
        )

    async def _download(self, client: httpx.AsyncClient, url: str, path: Path) -> None:
        response = await client.get(url)
        response.raise_for_status()
        path.write_bytes(response.content)


class MockTripoProvider:
    async def text_to_model(
        self,
        prompt: str,
        output_dir: Path,
        negative_prompt: str | None = None,
        options: dict | None = None,
    ) -> TripoModelResult:
        return self._make_model(output_dir, "mock-text-to-3d", prompt)

    async def image_to_model(
        self,
        image_path: Path,
        output_dir: Path,
        options: dict | None = None,
        multi_view_images: list[dict] | None = None,
    ) -> TripoModelResult:
        return self._make_model(output_dir, "mock-image-to-3d", str(image_path))

    async def text_to_images(
        self,
        prompt: str,
        output_dir: Path,
        count: int = 4,
        aspect_ratio: str = "1:1",
        auto_prompt: bool = False,
        model: str | None = None,
        negative_prompt: str | None = None,
    ) -> TripoCandidateResult:
        output_dir.mkdir(parents=True, exist_ok=True)
        prompt = _compose_image_prompt(prompt, aspect_ratio, auto_prompt, negative_prompt)
        paths = []
        for index in range(count):
            path = output_dir / f"candidate-{index + 1}.png"
            image = Image.new("RGB", (768, 768), ["#d7e7ff", "#ffe0c2", "#d9f0dc"][index % 3])
            draw = ImageDraw.Draw(image)
            draw.text((40, 40), f"Candidate {index + 1}", fill="#202020")
            draw.text((40, 90), prompt[:60], fill="#202020")
            image.save(path)
            paths.append(path)
        return TripoCandidateResult(images=paths, metadata={"provider": "mock-tripo", "prompt": prompt})

    def _make_model(self, output_dir: Path, task_id: str, prompt: str) -> TripoModelResult:
        output_dir.mkdir(parents=True, exist_ok=True)
        glb_path = output_dir / "model.glb"
        render_path = output_dir / "preview.png"
        glb_path.write_bytes(_minimal_glb_bytes())
        image = Image.new("RGB", (1024, 768), "#ece8df")
        draw = ImageDraw.Draw(image)
        draw.text((50, 50), "Mock Tripo Preview", fill="#202020")
        draw.text((50, 100), prompt[:80], fill="#202020")
        image.save(render_path)
        return TripoModelResult(
            provider_task_id=task_id,
            glb_path=glb_path,
            render_path=render_path,
            metadata={"provider": "mock-tripo", "prompt": prompt},
        )


def get_tripo_provider():
    if getattr(config, "TRIPO_API_KEY", "") == "mock":
        return MockTripoProvider()
    return TripoProvider()


def _compose_image_prompt(prompt: str, aspect_ratio: str = "1:1", auto_prompt: bool = False, negative_prompt: str | None = None) -> str:
    parts = [
        prompt,
        f"Aspect ratio: {aspect_ratio}.",
        "Create a clean single-subject reference image suitable for image-to-3D.",
        "Avoid text, watermark, labels, signatures, heavy occlusion.",
    ]
    if auto_prompt:
        parts.append("Automatically enhance the prompt with professional product lighting, realistic materials, and refined details.")
    if negative_prompt:
        parts.append(f"Negative prompt: {negative_prompt}.")
    return "\n".join(parts)


def _json_or_error(response: httpx.Response) -> dict:
    try:
        data = response.json()
    except ValueError:
        if response.status_code >= 400:
            raise TripoGenerationError(f"Tripo 请求失败：HTTP {response.status_code}，响应为空。")
        response.raise_for_status()
        raise TripoGenerationError("Tripo 返回了非 JSON 响应。")
    if response.status_code >= 400:
        raise TripoGenerationError(data.get("message") or data.get("msg") or str(data))
    return data


def _first_existing(data: dict, keys: list[str]) -> str | None:
    for key in keys:
        value = data.get(key)
        if value:
            if isinstance(value, list):
                return value[0] if value else None
            return value
    return None


def _extension_from_url(url: str, fallback: str) -> str:
    suffix = Path(url.split("?")[0]).suffix
    return suffix or fallback


def _content_type(path: Path) -> str:
    return {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }.get(path.suffix.lower(), "application/octet-stream")


def _minimal_glb_bytes() -> bytes:
    import json
    import struct

    payload = json.dumps({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": []}]}).encode("utf-8")
    payload += b" " * ((4 - len(payload) % 4) % 4)
    total = 12 + 8 + len(payload)
    return b"glTF" + struct.pack("<II", 2, total) + struct.pack("<I4s", len(payload), b"JSON") + payload
