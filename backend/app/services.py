from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import asyncio
import secrets
import shutil
import uuid

from sqlalchemy import func, select

from .config import PUBLIC_API_URL, STORAGE_DIR, TASK_MODE, WEB_PUBLIC_URL
from .database import CandidateSet, Job, ModelVersion, Project, SessionLocal
from .schemas import CandidateImage
from .generation_provider import current_provider_name, get_generation_provider


executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="model-generator")


def create_project(name: str, source_text: str, spec: dict) -> Project:
    with SessionLocal() as db:
        project = Project(id=str(uuid.uuid4()), name=name, source_text=source_text, spec=spec)
        db.add(project)
        db.commit()
        return project


def queue_model_generation(project_id: str, generation: dict) -> Job:
    with SessionLocal() as db:
        project = db.get(Project, project_id)
        if not project:
            raise KeyError(project_id)
        project.spec = generation
        job = Job(id=str(uuid.uuid4()), project_id=project_id, status="queued", progress=0)
        db.add(job)
        db.commit()
        job_id = job.id

    if TASK_MODE == "celery":
        from .tasks import generate_tripo_model

        generate_tripo_model.delay(job_id, project_id, generation)
    else:
        executor.submit(run_model_generation, job_id, project_id, generation)
    return job


def run_model_generation(job_id: str, project_id: str, generation: dict) -> None:
    try:
        _update_job(job_id, status="processing", progress=10)
        model_id = str(uuid.uuid4())
        output_dir = STORAGE_DIR / "models" / model_id
        provider = get_generation_provider()
        provider_name = current_provider_name()
        generation_type = generation["generation_type"]

        _update_job(job_id, progress=25)
        if generation_type == "text_to_3d":
            result = asyncio.run(
                provider.text_to_model(
                    generation["prompt"],
                    output_dir,
                    generation.get("negative_prompt"),
                    generation.get("options"),
                )
            )
        elif generation_type in {"image_to_3d", "text_to_image_to_3d"}:
            image_path = Path(generation["source_image_path"])
            result = asyncio.run(
                provider.image_to_model(
                    image_path,
                    output_dir,
                    generation.get("options"),
                    generation.get("multi_view_images"),
                )
            )
        else:
            raise ValueError(f"未知生成类型：{generation_type}")

        _update_job(job_id, progress=80)
        spec = {
            **generation,
            "provider": provider_name,
            "provider_task_id": result.provider_task_id,
            "provider_payload": result.metadata,
        }
        issues = [
            {
                "field": "generation",
                "level": "warning",
                "message": "AI 生成结果用于客户沟通预览，不保证生产级尺寸或 CAD 精度。",
            }
        ]

        with SessionLocal() as db:
            version = db.scalar(
                select(func.coalesce(func.max(ModelVersion.version), 0)).where(ModelVersion.project_id == project_id)
            ) + 1
            model = ModelVersion(
                id=model_id,
                project_id=project_id,
                version=version,
                status="draft",
                generation_mode=provider_name,
                spec=spec,
                issues=issues,
                glb_path=str(result.glb_path),
                render_path=str(result.render_path),
            )
            job = db.get(Job, job_id)
            job.status = "completed"
            job.progress = 100
            job.model_id = model_id
            db.add(model)
            db.commit()
    except Exception as exc:
        _update_job(job_id, status="failed", error=str(exc))


def create_candidate_images(
    prompt: str,
    count: int = 4,
    aspect_ratio: str = "1:1",
    auto_prompt: bool = False,
    model: str | None = None,
    negative_prompt: str | None = None,
) -> CandidateSet:
    candidate_id = str(uuid.uuid4())
    output_dir = STORAGE_DIR / "candidates" / candidate_id
    provider = get_generation_provider()
    result = asyncio.run(
        provider.text_to_images(
            prompt,
            output_dir,
            count=count,
            aspect_ratio=aspect_ratio,
            auto_prompt=auto_prompt,
            model=model,
            negative_prompt=negative_prompt,
        )
    )
    variants = result.metadata.get("variants", []) if isinstance(result.metadata, dict) else []
    images = [
        {
            "index": index,
            "path": str(path),
            "url": f"{PUBLIC_API_URL}/ai/image-candidates/{candidate_id}/images/{index}",
            "variant_label": (variants[index] or {}).get("label") if index < len(variants) else f"结果 {index + 1}",
            "variant_prompt": (variants[index] or {}).get("prompt") if index < len(variants) else prompt,
        }
        for index, path in enumerate(result.images)
    ]
    with SessionLocal() as db:
        candidate_set = CandidateSet(
            id=candidate_id,
            prompt=prompt,
            status="completed",
            images=images,
            provider_payload={
                **result.metadata,
                "aspect_ratio": aspect_ratio,
                "auto_prompt": auto_prompt,
                "count": count,
            },
        )
        db.add(candidate_set)
        db.commit()
        return candidate_set


def queue_candidate_generation(candidate_set_id: str, selected_index: int, project_name: str | None = None) -> Job:
    with SessionLocal() as db:
        candidate_set = db.get(CandidateSet, candidate_set_id)
        if not candidate_set:
            raise KeyError(candidate_set_id)
        image = next((item for item in candidate_set.images if item["index"] == selected_index), None)
        if not image:
            raise IndexError(selected_index)
        project = Project(
            id=str(uuid.uuid4()),
            name=project_name or f"AI 参考图生成 {selected_index + 1}",
            source_text=candidate_set.prompt,
            spec={},
        )
        db.add(project)
        db.commit()
        project_id = project.id

    generation = {
        "provider": current_provider_name(),
        "generation_type": "text_to_image_to_3d",
        "prompt": candidate_set.prompt,
        "candidate_set_id": candidate_set_id,
        "selected_candidate_index": selected_index,
        "source_image_path": image["path"],
    }
    return queue_model_generation(project_id, generation)


queue_tripo_generation = queue_model_generation
run_tripo_generation = run_model_generation


def save_upload(file, suffix: str | None = None) -> Path:
    upload_dir = STORAGE_DIR / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    safe_suffix = suffix or Path(file.filename or "upload.png").suffix or ".png"
    path = upload_dir / f"{uuid.uuid4()}{safe_suffix}"
    with path.open("wb") as out:
        shutil.copyfileobj(file.file, out)
    return path


def approve_model(model_id: str) -> tuple[ModelVersion, str]:
    with SessionLocal() as db:
        model = db.get(ModelVersion, model_id)
        if not model:
            raise KeyError(model_id)
        if not model.share_token:
            model.share_token = secrets.token_urlsafe(24)
        model.status = "approved"
        db.commit()
        return model, model.share_token


def path_for_asset(model: ModelVersion, kind: str) -> Path:
    return Path(model.glb_path if kind == "glb" else model.render_path)


def candidate_image_path(candidate_set_id: str, index: int) -> Path:
    with SessionLocal() as db:
        candidate_set = db.get(CandidateSet, candidate_set_id)
        if not candidate_set:
            raise KeyError(candidate_set_id)
        image = next((item for item in candidate_set.images if item["index"] == index), None)
        if not image:
            raise IndexError(index)
        return Path(image["path"])


def _update_job(job_id: str, status: str | None = None, progress: int | None = None, error: str | None = None) -> None:
    with SessionLocal() as db:
        job = db.get(Job, job_id)
        if not job:
            return
        if status is not None:
            job.status = status
        if progress is not None:
            job.progress = progress
        if error is not None:
            job.error = error
        db.commit()


def share_url(token: str) -> str:
    return f"{WEB_PUBLIC_URL}/share/{token}"
