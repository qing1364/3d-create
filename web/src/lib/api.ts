import type { CandidateSetResponse, JobResponse, ModelResponse } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: options?.body instanceof FormData ? options.headers : { "Content-Type": "application/json", ...options?.headers },
  });

  if (!response.ok) {
    const detail = await response.json().catch(() => ({ detail: "服务请求失败" }));
    throw new Error(detail.detail ?? "服务请求失败");
  }

  return response.json() as Promise<T>;
}

export const getHealth = () => request<{ status: string }>("/health");

export const textTo3D = (prompt: string, negativePrompt?: string, model?: string) =>
  request<JobResponse>("/ai/text-to-3d", {
    method: "POST",
    body: JSON.stringify({ prompt, negative_prompt: negativePrompt || null, model: model || null }),
  });

export type ImageTo3DOptions = {
  faceCount?: number;
  model?: string;
  multiViewFiles?: Partial<Record<"left" | "right" | "back" | "top" | "bottom" | "left_front" | "right_front", File>>;
  outputStyle?: "geometry_texture" | "white_model";
  prompt?: string;
  viewMode?: "single" | "multi";
};

export const imageTo3D = (file: File, options: ImageTo3DOptions = {}) => {
  const form = new FormData();
  form.append("file", file);
  form.append("prompt", options.prompt ?? "");
  form.append("model", options.model ?? "HY-3D-3.1");
  form.append("face_count", String(options.faceCount ?? 500000));
  form.append("output_style", options.outputStyle ?? "geometry_texture");
  form.append("view_mode", options.viewMode ?? "single");
  Object.entries(options.multiViewFiles ?? {}).forEach(([viewType, viewFile]) => {
    if (viewFile) {
      form.append(`${viewType}_file`, viewFile);
    }
  });
  return request<JobResponse>("/ai/image-to-3d", { method: "POST", body: form });
};

export type TextToImagesOptions = {
  aspectRatio?: "3:4" | "4:3" | "1:1" | "9:16" | "16:9";
  autoPrompt?: boolean;
  count?: number;
  model?: string;
  negativePrompt?: string;
};

export const textToImages = (prompt: string, options: TextToImagesOptions = {}) =>
  request<CandidateSetResponse>("/ai/text-to-images", {
    method: "POST",
    body: JSON.stringify({
      prompt,
      negative_prompt: options.negativePrompt || null,
      model: options.model || null,
      auto_prompt: options.autoPrompt ?? false,
      aspect_ratio: options.aspectRatio ?? "1:1",
      count: options.count ?? 4,
    }),
  });

export const candidateTo3D = (candidateSetId: string, selectedIndex: number) =>
  request<JobResponse>(`/ai/image-candidates/${candidateSetId}/generate`, {
    method: "POST",
    body: JSON.stringify({ selected_index: selectedIndex }),
  });

export const listImageCandidates = () => request<CandidateSetResponse[]>("/ai/image-candidates");
export const deleteImageCandidate = (id: string) =>
  request<{ deleted: boolean }>(`/ai/image-candidates/${id}`, { method: "DELETE" });

export const getJob = (id: string) => request<JobResponse>(`/jobs/${id}`);
export const getModel = (id: string) => request<ModelResponse>(`/models/${id}`);
export const listModels = () => request<ModelResponse[]>("/models");
export const deleteModel = (id: string) => request<{ deleted: boolean }>(`/models/${id}`, { method: "DELETE" });
export const getSharedModel = (token: string) => request<ModelResponse>(`/share/${token}`);

export const approveModel = (id: string) =>
  request<{ share_url: string; share_token: string }>(`/models/${id}/approve`, {
    method: "POST",
  });
