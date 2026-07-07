from typing import Literal

from pydantic import BaseModel, Field


GenerationType = Literal["text_to_3d", "image_to_3d", "text_to_image_to_3d"]


class ValidationIssue(BaseModel):
    field: str
    level: Literal["warning", "error"]
    message: str


class TextTo3DRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    negative_prompt: str | None = Field(default=None, max_length=1000)
    model: str | None = Field(default=None, max_length=80)
    project_name: str | None = Field(default=None, max_length=100)


class TextToImagesRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    negative_prompt: str | None = Field(default=None, max_length=1000)
    model: str | None = Field(default=None, max_length=80)
    auto_prompt: bool = False
    aspect_ratio: Literal["3:4", "4:3", "1:1", "9:16", "16:9"] = "1:1"
    count: int = Field(default=4, ge=1, le=4)
    project_name: str | None = Field(default=None, max_length=100)


class CandidateGenerateRequest(BaseModel):
    selected_index: int = Field(ge=0, le=3)
    project_name: str | None = Field(default=None, max_length=100)


class CandidateImage(BaseModel):
    index: int
    url: str
    variant_label: str | None = None
    variant_prompt: str | None = None


class CandidateSetResponse(BaseModel):
    id: str
    prompt: str
    status: Literal["completed"]
    model: str | None = None
    diversity_mode: str | None = None
    images: list[CandidateImage]
    created_at: str


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    source_text: str = Field(default="", max_length=5000)
    spec: dict = Field(default_factory=dict)


class ProjectResponse(BaseModel):
    id: str
    name: str
    source_text: str
    spec: dict
    created_at: str


class JobResponse(BaseModel):
    id: str
    project_id: str
    status: Literal["queued", "processing", "completed", "failed"]
    progress: int
    model_id: str | None = None
    error: str | None = None


class ModelResponse(BaseModel):
    id: str
    project_id: str
    version: int
    status: Literal["draft", "approved"]
    generation_mode: str
    spec: dict
    issues: list[ValidationIssue]
    glb_url: str
    render_url: str
    share_token: str | None = None
    created_at: str


class ApprovalResponse(BaseModel):
    model_id: str
    share_token: str
    share_url: str
