from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from . import config
from .config import PUBLIC_API_URL
from .database import CandidateSet, Job, ModelVersion, Project, SessionLocal, init_db
from .schemas import (
    ApprovalResponse,
    CandidateGenerateRequest,
    CandidateImage,
    CandidateSetResponse,
    JobResponse,
    ModelResponse,
    ProjectCreate,
    ProjectResponse,
    TextTo3DRequest,
    TextToImagesRequest,
)
from .services import (
    approve_model,
    candidate_image_path,
    create_candidate_images,
    create_project,
    path_for_asset,
    queue_candidate_generation,
    queue_model_generation,
    save_upload,
    share_url,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="AI 3D 预览 API", version="0.4.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(
        dict.fromkeys(
            [
                "http://localhost:3000",
                "http://127.0.0.1:3000",
                config.WEB_PUBLIC_URL,
            ]
        )
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _iso(value) -> str:
    return value.isoformat()


def _project_response(project: Project) -> ProjectResponse:
    return ProjectResponse(
        id=project.id,
        name=project.name,
        source_text=project.source_text,
        spec=project.spec,
        created_at=_iso(project.created_at),
    )


def _model_response(model: ModelVersion) -> ModelResponse:
    return ModelResponse(
        id=model.id,
        project_id=model.project_id,
        version=model.version,
        status=model.status,
        generation_mode=model.generation_mode,
        spec=model.spec,
        issues=model.issues,
        glb_url=f"{PUBLIC_API_URL}/models/{model.id}/assets/glb",
        render_url=f"{PUBLIC_API_URL}/models/{model.id}/assets/render",
        share_token=model.share_token,
        created_at=_iso(model.created_at),
    )


def _candidate_response(candidate_set: CandidateSet) -> CandidateSetResponse:
    return CandidateSetResponse(
        id=candidate_set.id,
        prompt=candidate_set.prompt,
        status="completed",
        model=(candidate_set.provider_payload or {}).get("model"),
        diversity_mode=(candidate_set.provider_payload or {}).get("diversity_mode"),
        images=[
            CandidateImage(
                index=item["index"],
                url=f"{PUBLIC_API_URL}/ai/image-candidates/{candidate_set.id}/images/{item['index']}",
                variant_label=item.get("variant_label"),
                variant_prompt=item.get("variant_prompt"),
            )
            for item in candidate_set.images
        ],
        created_at=_iso(candidate_set.created_at),
    )


def _require_provider_key() -> None:
    if config.GENERATION_PROVIDER == "hunyuan" and not config.HUNYUAN_API_KEY:
        raise HTTPException(503, "未配置 HUNYUAN_API_KEY，无法使用混元 3D 生成。")
    if config.GENERATION_PROVIDER == "tripo" and not config.TRIPO_API_KEY:
        raise HTTPException(503, "未配置 TRIPO_API_KEY，无法使用 Tripo AI 生成。")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/ai/text-to-3d", response_model=JobResponse)
def text_to_3d(request: TextTo3DRequest):
    _require_provider_key()
    generation = {
        "provider": config.GENERATION_PROVIDER,
        "generation_type": "text_to_3d",
        "prompt": request.prompt,
        "negative_prompt": request.negative_prompt,
        "options": {"model": request.model} if request.model else {},
    }
    project = create_project(request.project_name or "AI 文生 3D", request.prompt, generation)
    job = queue_model_generation(project.id, generation)
    return JobResponse.model_validate(job, from_attributes=True)


@app.post("/ai/image-to-3d", response_model=JobResponse)
def image_to_3d(
    file: UploadFile = File(...),
    prompt: str = Form(default=""),
    model: str = Form(default="HY-3D-3.1"),
    face_count: int = Form(default=500000),
    output_style: str = Form(default="geometry_texture"),
    view_mode: str = Form(default="single"),
    left_file: UploadFile | None = File(default=None),
    right_file: UploadFile | None = File(default=None),
    back_file: UploadFile | None = File(default=None),
    top_file: UploadFile | None = File(default=None),
    bottom_file: UploadFile | None = File(default=None),
    left_front_file: UploadFile | None = File(default=None),
    right_front_file: UploadFile | None = File(default=None),
    project_name: str = Form(default="AI 图生 3D"),
):
    _require_provider_key()
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(400, "请上传图片文件。")

    image_path = save_upload(file)
    view_uploads = {
        "left": left_file,
        "right": right_file,
        "back": back_file,
        "top": top_file,
        "bottom": bottom_file,
        "left_front": left_front_file,
        "right_front": right_front_file,
    }
    multi_view_images = []
    if view_mode == "multi":
        for view_type, upload in view_uploads.items():
            if upload is None:
                continue
            if not upload.content_type or not upload.content_type.startswith("image/"):
                raise HTTPException(400, f"{view_type} 视角文件不是图片。")
            multi_view_images.append({"view_type": view_type, "path": str(save_upload(upload)), "filename": upload.filename})

    options = {
        "model": model,
        "face_count": face_count,
        "output_style": output_style,
        "generate_type": "Geometry" if output_style == "white_model" else "Normal",
        "enable_pbr": output_style != "white_model",
        "view_mode": view_mode,
    }
    generation = {
        "provider": config.GENERATION_PROVIDER,
        "generation_type": "image_to_3d",
        "prompt": prompt,
        "source_image_path": str(image_path),
        "source_image_name": file.filename,
        "options": options,
        "multi_view_images": multi_view_images,
    }
    project = create_project(project_name or "AI 图生 3D", prompt, generation)
    job = queue_model_generation(project.id, generation)
    return JobResponse.model_validate(job, from_attributes=True)


@app.post("/ai/text-to-images", response_model=CandidateSetResponse)
def text_to_images(request: TextToImagesRequest):
    _require_provider_key()
    try:
        candidate_set = create_candidate_images(
            request.prompt,
            count=request.count,
            aspect_ratio=request.aspect_ratio,
            auto_prompt=request.auto_prompt,
            model=request.model,
            negative_prompt=request.negative_prompt,
        )
    except Exception as exc:
        raise HTTPException(502, str(exc)) from exc
    return _candidate_response(candidate_set)


@app.get("/ai/image-candidates", response_model=list[CandidateSetResponse])
def candidate_sets_list(limit: int = 50):
    safe_limit = min(max(limit, 1), 100)
    with SessionLocal() as db:
        candidate_sets = db.query(CandidateSet).order_by(CandidateSet.created_at.desc()).limit(safe_limit).all()
        return [_candidate_response(candidate_set) for candidate_set in candidate_sets]


@app.delete("/ai/image-candidates/{candidate_set_id}")
def candidate_sets_delete(candidate_set_id: str):
    with SessionLocal() as db:
        candidate_set = db.get(CandidateSet, candidate_set_id)
        if not candidate_set:
            raise HTTPException(404, "候选图记录不存在。")
        image_paths = [Path(item["path"]) for item in candidate_set.images if item.get("path")]
        db.delete(candidate_set)
        db.commit()

    for path in image_paths:
        if path.exists():
            path.unlink(missing_ok=True)
    parent_dirs = {path.parent for path in image_paths}
    for directory in parent_dirs:
        if directory.exists() and not any(directory.iterdir()):
            directory.rmdir()
    return {"deleted": True}


@app.post("/ai/image-candidates/{candidate_set_id}/generate", response_model=JobResponse)
def generate_from_candidate(candidate_set_id: str, request: CandidateGenerateRequest):
    _require_provider_key()
    try:
        job = queue_candidate_generation(candidate_set_id, request.selected_index, request.project_name)
    except KeyError:
        raise HTTPException(404, "候选图不存在。") from None
    except IndexError:
        raise HTTPException(400, "候选图序号无效。") from None
    return JobResponse.model_validate(job, from_attributes=True)


@app.get("/ai/image-candidates/{candidate_set_id}/images/{index}")
def candidate_image(candidate_set_id: str, index: int):
    try:
        path = candidate_image_path(candidate_set_id, index)
    except (KeyError, IndexError):
        raise HTTPException(404, "候选图不存在。") from None
    if not Path(path).exists():
        raise HTTPException(404, "候选图文件不存在。")
    return FileResponse(path)


@app.post("/projects", response_model=ProjectResponse)
def projects_create(request: ProjectCreate):
    return _project_response(create_project(request.name, request.source_text, request.spec))


@app.get("/projects/{project_id}", response_model=ProjectResponse)
def projects_get(project_id: str):
    with SessionLocal() as db:
        project = db.get(Project, project_id)
        if not project:
            raise HTTPException(404, "项目不存在。")
        return _project_response(project)


@app.get("/jobs/{job_id}", response_model=JobResponse)
def jobs_get(job_id: str):
    with SessionLocal() as db:
        job = db.get(Job, job_id)
        if not job:
            raise HTTPException(404, "任务不存在。")
        return JobResponse.model_validate(job, from_attributes=True)


@app.get("/models/{model_id}", response_model=ModelResponse)
def models_get(model_id: str):
    with SessionLocal() as db:
        model = db.get(ModelVersion, model_id)
        if not model:
            raise HTTPException(404, "模型不存在。")
        return _model_response(model)


@app.get("/models", response_model=list[ModelResponse])
def models_list(limit: int = 30):
    safe_limit = min(max(limit, 1), 100)
    with SessionLocal() as db:
        models = db.query(ModelVersion).order_by(ModelVersion.created_at.desc()).limit(safe_limit).all()
        return [_model_response(model) for model in models]


@app.delete("/models/{model_id}")
def models_delete(model_id: str):
    with SessionLocal() as db:
        model = db.get(ModelVersion, model_id)
        if not model:
            raise HTTPException(404, "模型不存在。")
        paths = [Path(model.glb_path), Path(model.render_path)]
        db.query(Job).filter(Job.model_id == model_id).update({"model_id": None})
        db.delete(model)
        db.commit()
    for path in paths:
        if path.exists():
            path.unlink(missing_ok=True)
    return {"deleted": True}


@app.get("/models/{model_id}/assets/{kind}")
def model_asset(model_id: str, kind: str):
    if kind not in {"glb", "render"}:
        raise HTTPException(404, "资源不存在。")
    with SessionLocal() as db:
        model = db.get(ModelVersion, model_id)
        if not model:
            raise HTTPException(404, "模型不存在。")
        path = path_for_asset(model, kind)
        version = model.version
    if not Path(path).exists():
        raise HTTPException(404, "文件不存在。")
    media_type = "model/gltf-binary" if kind == "glb" else "image/png"
    filename = f"model-v{version}.{'glb' if kind == 'glb' else Path(path).suffix.lstrip('.') or 'png'}"
    return FileResponse(path, media_type=media_type, filename=filename)


@app.post("/models/{model_id}/approve", response_model=ApprovalResponse)
def models_approve(model_id: str):
    try:
        model, token = approve_model(model_id)
    except KeyError:
        raise HTTPException(404, "模型不存在。") from None
    return ApprovalResponse(model_id=model.id, share_token=token, share_url=share_url(token))


@app.get("/share/{token}", response_model=ModelResponse)
def shared_model(token: str):
    with SessionLocal() as db:
        model = db.query(ModelVersion).filter(ModelVersion.share_token == token, ModelVersion.status == "approved").first()
        if not model:
            raise HTTPException(404, "分享链接不存在或已撤销。")
        return _model_response(model)
