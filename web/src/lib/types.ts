export type GenerationTab = "text_to_3d" | "image_to_3d" | "text_to_image_to_3d";

export interface ValidationIssue {
  field: string;
  level: "warning" | "error";
  message: string;
}

export interface JobResponse {
  id: string;
  project_id: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  model_id: string | null;
  error: string | null;
}

export interface ModelResponse {
  id: string;
  project_id: string;
  version: number;
  status: "draft" | "approved";
  generation_mode: string;
  spec: Record<string, unknown>;
  issues: ValidationIssue[];
  glb_url: string;
  render_url: string;
  share_token: string | null;
  created_at: string;
}

export interface CandidateImage {
  index: number;
  url: string;
  variant_label?: string | null;
  variant_prompt?: string | null;
}

export interface CandidateSetResponse {
  id: string;
  prompt: string;
  status: "completed";
  model: string | null;
  diversity_mode: string | null;
  images: CandidateImage[];
  created_at: string;
}
