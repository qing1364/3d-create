from dataclasses import dataclass
from pathlib import Path
import asyncio
import base64

import httpx

from . import config


class HunyuanConfigurationError(RuntimeError):
    pass


class HunyuanGenerationError(RuntimeError):
    pass


@dataclass
class ProviderModelResult:
    provider_task_id: str
    glb_path: Path
    render_path: Path
    metadata: dict


@dataclass
class ProviderCandidateResult:
    images: list[Path]
    metadata: dict


class HunyuanProvider:
    def __init__(self) -> None:
        if not config.HUNYUAN_API_KEY:
            raise HunyuanConfigurationError("未配置 HUNYUAN_API_KEY，无法使用混元 3D 生成。")
        self.base_url = config.HUNYUAN_API_BASE_URL.rstrip("/")
        self.headers = {
            "Authorization": f"Bearer {config.HUNYUAN_API_KEY}",
            "Content-Type": "application/json",
        }

    async def text_to_model(
        self,
        prompt: str,
        output_dir: Path,
        negative_prompt: str | None = None,
        options: dict | None = None,
    ) -> ProviderModelResult:
        payload = self._base_3d_payload(options)
        payload["Prompt"] = prompt if not negative_prompt else f"{prompt}\n负向要求：{negative_prompt}"
        async with httpx.AsyncClient(timeout=60) as client:
            task_id = await self._submit_3d(client, payload)
            return await self._wait_download_model(client, task_id, output_dir, str(payload["Model"]))

    async def image_to_model(
        self,
        image_path: Path,
        output_dir: Path,
        options: dict | None = None,
        multi_view_images: list[dict] | None = None,
    ) -> ProviderModelResult:
        payload = self._base_3d_payload(options)
        payload["ImageBase64"] = _encode_image(image_path)

        if multi_view_images:
            payload["MultiViewImages"] = [
                {
                    "ViewType": item["view_type"],
                    "ViewImageBase64": _encode_image(Path(item["path"])),
                }
                for item in multi_view_images
            ]

        async with httpx.AsyncClient(timeout=60) as client:
            task_id = await self._submit_3d(client, payload)
            return await self._wait_download_model(client, task_id, output_dir, str(payload["Model"]))

    async def text_to_images(
        self,
        prompt: str,
        output_dir: Path,
        count: int = 4,
        aspect_ratio: str = "1:1",
        auto_prompt: bool = False,
        model: str | None = None,
        negative_prompt: str | None = None,
    ) -> ProviderCandidateResult:
        output_dir.mkdir(parents=True, exist_ok=True)
        image_model = model or config.HUNYUAN_IMAGE_MODEL
        variants = _image_candidate_prompts(prompt, count, aspect_ratio, auto_prompt, negative_prompt, image_model)
        images = []
        async with httpx.AsyncClient(timeout=60) as client:
            for index, variant in enumerate(variants):
                images.append(await self._generate_image(client, variant["prompt"], output_dir, index, image_model, aspect_ratio, auto_prompt))
        return ProviderCandidateResult(
            images=list(images),
            metadata={
                "provider": "hunyuan-tokenhub",
                "model": image_model,
                "variants": variants,
                "aspect_ratio": aspect_ratio,
                "auto_prompt": auto_prompt,
            },
        )

    def _base_3d_payload(self, options: dict | None = None) -> dict:
        options = options or {}
        model = _normalize_model(str(options.get("model") or config.HUNYUAN_3D_MODEL), self.base_url)
        generate_type = str(options.get("generate_type") or config.HUNYUAN_GENERATE_TYPE or "Normal")
        face_count = int(options.get("face_count") or config.HUNYUAN_FACE_COUNT or 0)
        enable_pbr = bool(options.get("enable_pbr", config.HUNYUAN_ENABLE_PBR))

        payload = {
            "Model": model,
            "EnablePBR": enable_pbr,
            "GenerateType": generate_type,
        }
        if face_count:
            payload["FaceCount"] = face_count
        return payload

    async def _submit_3d(self, client: httpx.AsyncClient, payload: dict) -> str:
        response = await client.post(f"{self.base_url}/v1/api/3d/submit", headers=self.headers, json=payload)
        data = _json_or_error(response)
        response_data = data.get("Response") if isinstance(data.get("Response"), dict) else data
        task_id = response_data.get("Id") or response_data.get("JobId") or response_data.get("id") or response_data.get("job_id")
        if not task_id:
            raise HunyuanGenerationError(f"混元未返回任务 ID：{data}")
        return str(task_id)

    async def _query_3d(self, client: httpx.AsyncClient, task_id: str, model: str) -> dict:
        if "tokenhub.tencentmaas.com" not in self.base_url.lower():
            response = await client.post(
                f"{self.base_url}/v1/api/3d/query",
                headers=self.headers,
                json={"Model": model, "JobId": task_id},
            )
            return _json_or_error(response)

        payloads: list[dict] = []
        for model_value in _query_model_candidates(model):
            payloads.extend(
                [
                    {"Model": model_value, "Id": task_id},
                    {"model": model_value, "Id": task_id},
                    {"model": model_value, "id": task_id},
                ]
            )
        payloads.extend([{"Id": task_id}, {"id": task_id}])

        errors: list[str] = []
        for payload in payloads:
            response = await client.post(
                f"{self.base_url}/v1/api/3d/query",
                headers=self.headers,
                json=payload,
            )
            if response.status_code < 400:
                return _json_or_error(response)
            errors.append(f"{payload}: {_response_detail(response)}")

        raise HunyuanGenerationError("混元查询任务失败，已自动尝试多种 TokenHub 字段组合：" + "；".join(errors[-4:]))

    async def _wait_download_model(self, client: httpx.AsyncClient, task_id: str, output_dir: Path, model: str) -> ProviderModelResult:
        output_dir.mkdir(parents=True, exist_ok=True)
        deadline = asyncio.get_running_loop().time() + config.HUNYUAN_TASK_TIMEOUT_SECONDS
        while True:
            task = await self._query_3d(client, task_id, model)
            task = task.get("Response") if isinstance(task.get("Response"), dict) else task
            status = (task.get("status") or task.get("Status") or "").lower()
            model_url, render_url = _extract_asset_urls(task)
            if status in {"completed", "done", "succeeded", "success", "finished"} or model_url:
                if not model_url:
                    raise HunyuanGenerationError(f"混元任务完成但未返回 GLB 文件：{task}")
                if not render_url:
                    raise HunyuanGenerationError(f"混元任务完成但未返回预览图：{task}")
                glb_path = output_dir / "model.glb"
                render_path = output_dir / f"preview{_extension_from_url(render_url, '.png')}"
                await _download(client, model_url, glb_path)
                await _download(client, render_url, render_path)
                return ProviderModelResult(
                    provider_task_id=task_id,
                    glb_path=glb_path,
                    render_path=render_path,
                    metadata={"provider": "hunyuan-tokenhub", "task": task, "base_url": self.base_url, "payload": _safe_payload(payload=None)},
                )
            if status in {"failed", "fail", "error", "cancelled", "canceled"}:
                message = task.get("error_message") or task.get("ErrorMessage") or task.get("message") or task.get("Error") or str(task)
                raise HunyuanGenerationError(f"混元任务失败：{message}")
            if asyncio.get_running_loop().time() > deadline:
                raise TimeoutError(f"混元任务超时：{task_id}")
            await asyncio.sleep(3)

    async def _generate_image(
        self,
        client: httpx.AsyncClient,
        prompt: str,
        output_dir: Path,
        index: int,
        model: str,
        aspect_ratio: str,
        auto_prompt: bool,
    ) -> Path:
        if model.lower() == "hy-image-v3.0":
            return await self._generate_image_v3(client, prompt, output_dir, index, model, aspect_ratio, auto_prompt)

        payload = {"model": model, "prompt": prompt, "rsp_img_type": "url"}
        data = None
        last_error = ""
        for attempt in range(5):
            response = await client.post(f"{self.base_url}/v1/api/image/lite", headers=self.headers, json=payload)
            if response.status_code < 400:
                data = _json_or_error(response)
                break
            last_error = _response_detail(response)
            if not _is_retryable_job_limit(response, last_error) or attempt >= 4:
                _json_or_error(response)
            await asyncio.sleep(8 + attempt * 4)
        if data is None:
            raise HunyuanGenerationError(f"混元文生图失败：{last_error}")
        image_url = None
        if data.get("data"):
            image_url = data["data"][0].get("url")
        if not image_url:
            raise HunyuanGenerationError(f"混元文生图未返回图片地址：{data}")
        image_path = output_dir / f"candidate-{index + 1}{_extension_from_url(image_url, '.jpg')}"
        await _download(client, image_url, image_path)
        return image_path

    async def _generate_image_v3(
        self,
        client: httpx.AsyncClient,
        prompt: str,
        output_dir: Path,
        index: int,
        model: str,
        aspect_ratio: str,
        auto_prompt: bool,
    ) -> Path:
        payload = {
            "model": model,
            "prompt": prompt,
            "resolution": _resolution_from_aspect_ratio(aspect_ratio),
            "revise": 1 if auto_prompt else 0,
        }
        data = None
        last_error = ""
        for attempt in range(5):
            response = await client.post(f"{self.base_url}/v1/api/image/submit", headers=self.headers, json=payload)
            if response.status_code < 400:
                data = _json_or_error(response)
                break
            last_error = _response_detail(response)
            if not _is_retryable_job_limit(response, last_error) or attempt >= 4:
                _json_or_error(response)
            await asyncio.sleep(8 + attempt * 4)
        if data is None:
            raise HunyuanGenerationError(f"Hunyuan image v3 submit failed: {last_error}")

        task_id = data.get("id")
        if not task_id and isinstance(data.get("Response"), dict):
            task_id = data["Response"].get("JobId") or data["Response"].get("Id")
        if not task_id:
            raise HunyuanGenerationError(f"Hunyuan image v3 submit did not return job id: {data}")

        deadline = asyncio.get_running_loop().time() + config.HUNYUAN_TASK_TIMEOUT_SECONDS
        while True:
            task = await self._query_image_v3(client, str(task_id), model)
            image_url = _extract_image_url(task)
            status = str(task.get("status") or task.get("Status") or task.get("JobStatusCode") or "").lower()
            if image_url or status in {"completed", "done", "succeeded", "success", "finished", "5"}:
                if not image_url:
                    raise HunyuanGenerationError(f"Hunyuan image v3 completed without image url: {task}")
                image_path = output_dir / f"candidate-{index + 1}{_extension_from_url(image_url, '.jpg')}"
                await _download(client, image_url, image_path)
                return image_path
            if status in {"failed", "fail", "error", "cancelled", "canceled", "4"}:
                message = task.get("error_message") or task.get("ErrorMessage") or task.get("message") or task.get("JobErrorMsg") or str(task)
                raise HunyuanGenerationError(f"Hunyuan image v3 task failed: {message}")
            if asyncio.get_running_loop().time() > deadline:
                raise TimeoutError(f"Hunyuan image v3 task timed out: {task_id}")
            await asyncio.sleep(3)

    async def _query_image_v3(self, client: httpx.AsyncClient, task_id: str, model: str) -> dict:
        payloads = [
            {"model": model, "id": task_id},
            {"model": model, "Id": task_id},
            {"id": task_id},
            {"Id": task_id},
        ]
        errors: list[str] = []
        for payload in payloads:
            response = await client.post(f"{self.base_url}/v1/api/image/query", headers=self.headers, json=payload)
            if response.status_code < 400:
                data = _json_or_error(response)
                return data.get("Response") if isinstance(data.get("Response"), dict) else data
            errors.append(f"{payload}: {_response_detail(response)}")
        raise HunyuanGenerationError("Hunyuan image v3 query failed: " + "; ".join(errors[-4:]))


def _encode_image(path: Path) -> str:
    return base64.b64encode(path.read_bytes()).decode("ascii")


def _image_candidate_prompts(
    prompt: str,
    count: int,
    aspect_ratio: str = "1:1",
    auto_prompt: bool = False,
    negative_prompt: str | None = None,
    model: str | None = None,
) -> list[dict]:
    if (model or "").lower() == "hy-image-v3.0":
        clean_prompt = prompt.strip()
        if negative_prompt:
            clean_prompt = f"{clean_prompt}\nAvoid: {negative_prompt}."
        return [
            {
                "label": f"结果 {index + 1}",
                "prompt": clean_prompt,
            }
            for index in range(max(1, min(count, 4)))
        ]

    base_rules = [
        f"画幅比例：{aspect_ratio}。",
        "生成清晰、完整、可用于后续图生 3D 的单主体参考图。",
        "不要生成文字、水印、尺寸标注、签名或复杂遮挡。",
    ]
    if auto_prompt:
        base_rules.append("自动优化 Prompt：补充产品摄影构图、真实材质、干净光影和高质量细节。")
    if negative_prompt:
        base_rules.append(f"避免：{negative_prompt}。")

    shared = "\n".join(base_rules)
    return [
        {
            "label": f"结果 {index + 1}",
            "prompt": (
                f"{prompt}\n{shared}\n"
                f"这是第 {index + 1} 张候选图，请在保持原始主体和关键描述一致的前提下，"
                "让构图、光影、细节处理或背景氛围与其他候选图自然区分，避免四张图完全重复。"
            ),
        }
        for index in range(max(1, min(count, 4)))
    ]


def _normalize_model(value: str, base_url: str = "") -> str:
    raw = value.strip()
    normalized = raw.lower().replace("hy-3d-", "")
    if normalized not in {"3.1", "3.0", "2.0"}:
        return raw

    # TokenHub uses model IDs such as "hy-3d-3.1"; the signed Tencent Cloud
    # API uses the short version "3.1". Pick the shape from the configured
    # gateway so the UI can keep showing friendly HY-3D names.
    if "tokenhub.tencentmaas.com" in base_url.lower():
        return f"hy-3d-{normalized}"
    return normalized


def _query_model_candidates(model: str) -> list[str]:
    values = [model]
    if model.lower().startswith("hy-3d-"):
        values.append(model[6:])
    elif model in {"3.1", "3.0", "2.0"}:
        values.append(f"hy-3d-{model}")
    return list(dict.fromkeys(values))


def _safe_payload(payload: dict | None) -> dict:
    if not payload:
        return {}
    safe = dict(payload)
    if "ImageBase64" in safe:
        safe["ImageBase64"] = "<base64 omitted>"
    if "MultiViewImages" in safe:
        safe["MultiViewImages"] = [
            {**item, "ViewImageBase64": "<base64 omitted>"}
            for item in safe["MultiViewImages"]
        ]
    return safe


def _response_detail(response: httpx.Response) -> str:
    try:
        data = response.json()
    except ValueError:
        return f"HTTP {response.status_code}: {response.text[:300]}"
    return _format_hunyuan_error(data, response.status_code)


def _format_hunyuan_error(data: dict, status_code: int | None = None) -> str:
    detail = data.get("error") or data.get("message") or data.get("msg") or data
    text = str(detail)
    code = str(data.get("code") or data.get("Code") or "")
    upper_text = text.upper()
    if code == "REQUESTLIMITEXCEEDED.JOBNUMEXCEED" or "JOBNUMEXCEED" in upper_text:
        return "混元当前任务数达到上限：文生图/生成任务正在排队或账号并发额度较低。系统已改为顺序生成候选图；如果仍出现，请稍等 1-3 分钟后重试。"
    if status_code == 402 or code == "401008" or "FREE_QUOTA_EXHAUSTED" in upper_text:
        return "混元模型额度不足或服务未开通：TokenHub 返回 FREE_QUOTA_EXHAUSTED / 402 Payment Required。请在腾讯云控制台为 hy-3d-3.1 开通服务、充值或购买额度后再生成。"
    if "INVALID ENDPOINT OR MODEL" in upper_text:
        return f"混元模型 endpoint 或模型 ID 不可用：{text}"
    if "ID' IS REQUIRED" in upper_text or '"ID" IS REQUIRED' in upper_text:
        return f"混元查询任务缺少 Id 字段：{text}"
    return text[:600]


def _is_retryable_job_limit(response: httpx.Response, detail: str) -> bool:
    if response.status_code not in {400, 429, 503}:
        return False
    upper_detail = detail.upper()
    return "JOBNUMEXCEED" in upper_detail or "任务数达到上限" in detail or "任务上限" in detail


def _json_or_error(response: httpx.Response) -> dict:
    try:
        data = response.json()
    except ValueError:
        if response.status_code >= 400:
            raise HunyuanGenerationError(f"混元请求失败：HTTP {response.status_code}，响应为空。")
        response.raise_for_status()
        raise HunyuanGenerationError("混元返回了非 JSON 响应。")
    if response.status_code >= 400:
        detail = _format_hunyuan_error(data, response.status_code)
        raise HunyuanGenerationError(f"混元请求失败：{detail}")
    return data


def _find_file_item(items: list[dict], file_type: str) -> dict | None:
    for item in items:
        if str(item.get("type") or item.get("Type") or "").lower() == file_type:
            return item
    return None


def _extract_asset_urls(task: dict) -> tuple[str | None, str | None]:
    data = (
        task.get("data")
        or task.get("Data")
        or task.get("result")
        or task.get("Result")
        or task.get("ResultFile3Ds")
        or task.get("files")
        or task.get("Files")
        or task
    )
    glb_item = _find_file_item(data, "glb") if isinstance(data, list) else None
    model_url = None
    render_url = None
    if glb_item:
        model_url = glb_item.get("url") or glb_item.get("Url")
        render_url = glb_item.get("preview_image_url") or glb_item.get("PreviewImageUrl")

    model_url = model_url or _find_url_by_keys(
        task,
        {"model_url", "modelurl", "glb_url", "glburl", "model", "url"},
        suffixes=(".glb",),
    )
    render_url = render_url or _find_url_by_keys(
        task,
        {"preview_image_url", "previewimageurl", "render_url", "renderurl", "image_url", "imageurl", "cover_url", "coverurl", "thumbnail_url", "thumbnailurl"},
        suffixes=(".png", ".jpg", ".jpeg", ".webp"),
    )
    return model_url, render_url


def _find_url_by_keys(value, key_names: set[str], suffixes: tuple[str, ...]) -> str | None:
    if isinstance(value, dict):
        for key, item in value.items():
            normalized_key = str(key).replace("_", "").lower()
            if normalized_key in key_names and isinstance(item, str) and item.startswith(("http://", "https://")):
                lower_item = item.split("?")[0].lower()
                if not suffixes or lower_item.endswith(suffixes):
                    return item
        for item in value.values():
            found = _find_url_by_keys(item, key_names, suffixes)
            if found:
                return found
    elif isinstance(value, list):
        for item in value:
            found = _find_url_by_keys(item, key_names, suffixes)
            if found:
                return found
    elif isinstance(value, str) and value.startswith(("http://", "https://")):
        lower_value = value.split("?")[0].lower()
        if lower_value.endswith(suffixes):
            return value
    return None


def _extract_image_url(task: dict) -> str | None:
    data = task.get("data") or task.get("Data") or task.get("result") or task.get("Result") or task
    if isinstance(data, list):
        for item in data:
            if isinstance(item, dict):
                url = item.get("url") or item.get("Url") or item.get("image_url") or item.get("ImageUrl")
                if isinstance(url, str) and url.startswith(("http://", "https://")):
                    return url
            elif isinstance(item, str) and item.startswith(("http://", "https://")):
                return item
    if isinstance(data, dict):
        images = data.get("images") or data.get("Images") or data.get("image_urls") or data.get("ImageUrls")
        if isinstance(images, list):
            for item in images:
                if isinstance(item, str) and item.startswith(("http://", "https://")):
                    return item
                if isinstance(item, dict):
                    url = item.get("url") or item.get("Url") or item.get("image_url") or item.get("ImageUrl")
                    if isinstance(url, str) and url.startswith(("http://", "https://")):
                        return url
    return _find_url_by_keys(
        task,
        {"url", "imageurl", "image_url", "resulturl", "result_url"},
        suffixes=(".png", ".jpg", ".jpeg", ".webp"),
    )


def _resolution_from_aspect_ratio(aspect_ratio: str) -> str:
    return {
        "3:4": "768:1024",
        "4:3": "1024:768",
        "1:1": "1024:1024",
        "9:16": "576:1024",
        "16:9": "1024:576",
    }.get(aspect_ratio, "1024:1024")


def _extension_from_url(url: str, fallback: str) -> str:
    suffix = Path(url.split("?")[0]).suffix
    return suffix or fallback


async def _download(client: httpx.AsyncClient, url: str, path: Path) -> None:
    response = await client.get(url)
    response.raise_for_status()
    path.write_bytes(response.content)
