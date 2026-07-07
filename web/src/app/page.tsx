"use client";

import { ChangeEvent, RefObject, useEffect, useMemo, useRef, useState } from "react";

import { ModelViewer } from "@/components/ModelViewer";
import {
  approveModel,
  candidateTo3D,
  deleteImageCandidate,
  deleteModel,
  getHealth,
  getJob,
  getModel,
  imageTo3D,
  listImageCandidates,
  listModels,
  textTo3D,
  textToImages,
} from "@/lib/api";
import type { CandidateSetResponse, GenerationTab, JobResponse, ModelResponse } from "@/lib/types";

const SAMPLE_PROMPT = "";
const DEFAULT_NEGATIVE_PROMPT = "低质量，模糊，结构错误，破损，比例失真";

const MODES: Array<{
  id: GenerationTab;
  label: string;
  railLabel: string;
  desc: string;
  hint: string;
  icon: IconName;
}> = [
  {
    id: "text_to_3d",
    label: "文生 3D",
    railLabel: "文生",
    desc: "通过自然语言直接生成可预览 GLB 模型。",
    hint: "适合快速表达一个新概念。",
    icon: "spark",
  },
  {
    id: "image_to_3d",
    label: "图生 3D",
    railLabel: "图生",
    desc: "上传参考图片，保留主要造型与视觉风格。",
    hint: "适合已有草图、产品图或客户参考图。",
    icon: "image",
  },
  {
    id: "text_to_image_to_3d",
    label: "文生图再生 3D",
    railLabel: "图转",
    desc: "先生成 3 张参考图，选中后再生成 3D。",
    hint: "适合先挑选视觉方向，再生成模型。",
    icon: "layers",
  },
];

const GENERATION_LABELS: Record<string, string> = {
  text_to_3d: "文生 3D",
  image_to_3d: "图生 3D",
  text_to_image_to_3d: "文生图再生 3D",
};

const VIEW_SLOTS: Array<{ type: ViewType; label: string }> = [
  { type: "left_front", label: "左前45°" },
  { type: "right_front", label: "右前45°" },
  { type: "left", label: "左视图" },
  { type: "right", label: "右视图" },
  { type: "back", label: "背面图" },
  { type: "top", label: "顶部图" },
  { type: "bottom", label: "底部图" },
];

type HealthState = "checking" | "ok" | "error";
type ImageModelChoice = "HY-3D-3.1" | "HY-3D-3.0" | "HY-3D-2.0";
type MeshBudget = "500k" | "1m" | "2m";
type OutputStyle = "geometry_texture" | "white_model";
type ViewMode = "single" | "multi";
type ViewType = "left" | "right" | "back" | "top" | "bottom" | "left_front" | "right_front";
type CandidateDiversityMode = "structure" | "view" | "style";
type WorkspaceMode = "image" | "three_d";
type ThreeDInputMode = "image_to_3d" | "text_to_3d";
type ImageAspectRatio = "3:4" | "4:3" | "1:1" | "9:16" | "16:9";
type ImageGenerationModel = "hy-image-lite" | "hy-image-v3.0";
type ImageHistoryItem = CandidateSetResponse & {
  saved_at: string;
  aspect_ratio?: ImageAspectRatio;
  count?: number;
  image_model?: ImageGenerationModel;
};

const IMAGE_HISTORY_LIMIT = 24;

const IMAGE_GENERATION_MODELS: Array<{ id: ImageGenerationModel; name: string; desc: string }> = [
  { id: "hy-image-lite", name: "HY-Image-Lite", desc: "轻量快速，适合快速出参考图" },
  { id: "hy-image-v3.0", name: "HY-Image-V3.0", desc: "质量更高，适合正式方案图" },
];

const THREE_D_MODELS: Array<{ id: ImageModelChoice; name: string; desc: string; badge?: string }> = [
  { id: "HY-3D-3.1", name: "HY-3D-3.1", desc: "高质量图生/文生 3D，适合正式预览", badge: "推荐" },
  { id: "HY-3D-3.0", name: "HY-3D-3.0", desc: "稳定生成，适合常规产品图" },
  { id: "HY-3D-2.0", name: "HY-3D-2.0", desc: "轻量旧版，适合快速概念尝试" },
];

type IconName =
  | "asset"
  | "check"
  | "close"
  | "download"
  | "expand"
  | "help"
  | "image"
  | "layers"
  | "play"
  | "refresh"
  | "reset"
  | "share"
  | "spark"
  | "trash"
  | "upload";

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, string> = {
    asset: "M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Zm8 4.5 8-4.5M12 12v9M12 12 4 7.5",
    check: "M20 6 9 17l-5-5",
    close: "M6 6l12 12M18 6 6 18",
    download: "M12 3v11m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
    expand: "M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5",
    help: "M9.09 9a3 3 0 1 1 5.82 1c0 2-3 2-3 4M12 18h.01",
    image: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12H4V6Zm3 9 3.2-3.2 2.3 2.3L15.8 10 20 15M8 8.5h.01",
    layers: "M12 3 3 8l9 5 9-5-9-5Zm-7 9 7 4 7-4M5 16l7 4 7-4",
    play: "M8 5v14l11-7L8 5Z",
    refresh: "M20 12a8 8 0 0 1-14.9 4M4 12A8 8 0 0 1 18.9 8M18 4v4h-4M6 20v-4h4",
    reset: "M4 4v6h6M20 20v-6h-6M5 14a7 7 0 0 0 12.1 3.9M19 10A7 7 0 0 0 6.9 6.1",
    share: "M8 12h8M14 6l6 6-6 6M4 5v14",
    spark: "M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Zm6 12 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8L18 15Z",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3",
    upload: "M12 16V4m0 0 4 4m-4-4-4 4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  };

  return (
    <svg aria-hidden="true" className="icon" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
      <path d={paths[name]} />
    </svg>
  );
}

function modeLabel(mode: string) {
  return GENERATION_LABELS[mode] ?? mode;
}

export default function Home() {
  const [tab, setTab] = useState<GenerationTab>("text_to_3d");
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("image");
  const [threeDInputMode, setThreeDInputMode] = useState<ThreeDInputMode>("image_to_3d");
  const [prompt, setPrompt] = useState(SAMPLE_PROMPT);
  const [negativePrompt, setNegativePrompt] = useState(DEFAULT_NEGATIVE_PROMPT);
  const [imageFile, setImageFile] = useState<File>();
  const [imagePreview, setImagePreview] = useState<string>();
  const [candidates, setCandidates] = useState<CandidateSetResponse>();
  const [candidatePreview, setCandidatePreview] = useState<CandidateSetResponse["images"][number]>();
  const [candidateDiversityMode, setCandidateDiversityMode] = useState<CandidateDiversityMode>("structure");
  const [imageAutoPrompt, setImageAutoPrompt] = useState(false);
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectRatio>("1:1");
  const [imageCount, setImageCount] = useState(4);
  const [imageGenerationModel, setImageGenerationModel] = useState<ImageGenerationModel>("hy-image-lite");
  const [imageModelOpen, setImageModelOpen] = useState(false);
  const [threeDModelOpen, setThreeDModelOpen] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [model, setModel] = useState<ModelResponse>();
  const [assets, setAssets] = useState<ModelResponse[]>([]);
  const [assetOpen, setAssetOpen] = useState(false);
  const [imageHistory, setImageHistory] = useState<ImageHistoryItem[]>([]);
  const [imageHistoryOpen, setImageHistoryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [apiHealth, setApiHealth] = useState<HealthState>("checking");
  const [previewAutoRotate, setPreviewAutoRotate] = useState(false);
  const [previewGrid, setPreviewGrid] = useState(false);
  const [previewShadows, setPreviewShadows] = useState(true);
  const [previewResetKey, setPreviewResetKey] = useState(0);
  const [imageModelChoice, setImageModelChoice] = useState<ImageModelChoice>("HY-3D-3.1");
  const [meshBudget, setMeshBudget] = useState<MeshBudget>("500k");
  const [outputStyle, setOutputStyle] = useState<OutputStyle>("geometry_texture");
  const [viewMode, setViewMode] = useState<ViewMode>("single");
  const [multiViewFiles, setMultiViewFiles] = useState<Partial<Record<ViewType, File>>>({});
  const [multiViewPreviews, setMultiViewPreviews] = useState<Partial<Record<ViewType, string>>>({});
  const [error, setError] = useState<string>();
  const [shareUrl, setShareUrl] = useState<string>();
  const previewRef = useRef<string | undefined>(undefined);
  const viewerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    refreshWorkspace();
  }, []);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  async function refreshAssets() {
    try {
      setAssets(await listModels());
    } catch {
      // 资产历史不影响当前生成流程。
    }
  }

  async function checkHealth() {
    setApiHealth("checking");
    try {
      await getHealth();
      setApiHealth("ok");
    } catch {
      setApiHealth("error");
    }
  }

  async function refreshWorkspace() {
    await Promise.allSettled([refreshAssets(), refreshImageHistory(), checkHealth()]);
  }

  async function refreshImageHistory() {
    try {
      const records = await listImageCandidates();
      setImageHistory(records.map(toImageHistoryItem).slice(0, IMAGE_HISTORY_LIMIT));
    } catch {
      setImageHistory([]);
    }
  }

  function toImageHistoryItem(result: CandidateSetResponse): ImageHistoryItem {
    return {
      ...result,
      saved_at: result.created_at,
    };
  }

  function restoreImageHistory(item: ImageHistoryItem) {
    setCandidates(item);
    setSelectedCandidate(0);
    setPrompt(item.prompt || prompt);
    if (item.aspect_ratio) setImageAspectRatio(item.aspect_ratio);
    if (item.image_model) setImageGenerationModel(item.image_model);
    setWorkspaceMode("image");
    setTab("text_to_image_to_3d");
    setError(undefined);
    setImageHistoryOpen(false);
  }

  async function deleteImageHistory(id: string) {
    try {
      await deleteImageCandidate(id);
      setImageHistory((current) => current.filter((item) => item.id !== id));
      if (candidates?.id === id) {
        setCandidates(undefined);
        setSelectedCandidate(0);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除图像记录失败");
    }
  }

  async function clearImageHistory() {
    const confirmed = window.confirm("确认清空所有图像生成记录吗？这不会删除已经生成的 3D 模型资产。");
    if (!confirmed) return;
    try {
      await Promise.all(imageHistory.map((item) => deleteImageCandidate(item.id)));
      setImageHistory([]);
      setCandidates(undefined);
      setSelectedCandidate(0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "清空图像记录失败");
    }
  }

  function resetInputs() {
    setPrompt(SAMPLE_PROMPT);
    setNegativePrompt(DEFAULT_NEGATIVE_PROMPT);
    setImageFile(undefined);
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = undefined;
    }
    setImagePreview(undefined);
    setCandidates(undefined);
    setCandidatePreview(undefined);
    setCandidateDiversityMode("structure");
    setImageAutoPrompt(false);
    setImageAspectRatio("1:1");
    setImageCount(4);
    setImageGenerationModel("hy-image-lite");
    setImageModelOpen(false);
    setThreeDModelOpen(false);
    setSelectedCandidate(0);
    setImageModelChoice("HY-3D-3.1");
    setMeshBudget("500k");
    setOutputStyle("geometry_texture");
    setViewMode("single");
    Object.values(multiViewPreviews).forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
    setMultiViewFiles({});
    setMultiViewPreviews({});
    setError(undefined);
  }

  function faceCountValue() {
    if (meshBudget === "1m") return 1000000;
    if (meshBudget === "2m") return 1500000;
    return 500000;
  }

  function handleMultiViewImage(viewType: ViewType, file: File) {
    setMultiViewFiles((current) => ({ ...current, [viewType]: file }));
    setMultiViewPreviews((current) => {
      if (current[viewType]) URL.revokeObjectURL(current[viewType]!);
      return { ...current, [viewType]: URL.createObjectURL(file) };
    });
  }

  async function waitForModel(job: JobResponse) {
    let state = job;
    setProgress(state.progress);
    while (!["completed", "failed"].includes(state.status)) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      state = await getJob(job.id);
      setProgress(state.progress);
    }
    if (state.status === "failed" || !state.model_id) {
      throw new Error(state.error ?? "AI 生成失败，请检查模型服务配置或稍后重试。");
    }
    const generated = await getModel(state.model_id);
    setModel(generated);
    setShareUrl(undefined);
    await refreshAssets();
  }

  async function runTextTo3D() {
    setBusy(true);
    setError(undefined);
    setModel(undefined);
    try {
      await waitForModel(await textTo3D(prompt, negativePrompt, imageModelChoice));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function runImageTo3D() {
    if (!imageFile) {
      setError("请先上传一张参考图片。");
      return;
    }
    setBusy(true);
    setError(undefined);
    setModel(undefined);
    try {
      await waitForModel(
        await imageTo3D(imageFile, {
          faceCount: faceCountValue(),
          model: imageModelChoice,
          multiViewFiles,
          outputStyle,
          viewMode,
        })
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function runTextToImages() {
    setBusy(true);
    setError(undefined);
    setCandidates(undefined);
    setModel(undefined);
    try {
      const result = await textToImages(prompt, {
        aspectRatio: imageAspectRatio,
        autoPrompt: imageAutoPrompt,
        count: imageCount,
        model: imageGenerationModel,
      });
      setCandidates(result);
      setSelectedCandidate(0);
      await refreshImageHistory();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "参考图生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function runCandidateTo3D() {
    if (!candidates) return;
    setBusy(true);
    setError(undefined);
    setModel(undefined);
    setWorkspaceMode("three_d");
    setThreeDInputMode("image_to_3d");
    setTab("image_to_3d");
    try {
      await waitForModel(await candidateTo3D(candidates.id, selectedCandidate));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function runCandidateIndexTo3D(index: number) {
    if (!candidates) return;
    setSelectedCandidate(index);
    setBusy(true);
    setError(undefined);
    setModel(undefined);
    setWorkspaceMode("three_d");
    setThreeDInputMode("image_to_3d");
    setTab("image_to_3d");
    try {
      await waitForModel(await candidateTo3D(candidates.id, index));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function runHistoryCandidateTo3D(item: ImageHistoryItem, index: number) {
    setCandidates(item);
    setSelectedCandidate(index);
    setImageHistoryOpen(false);
    setBusy(true);
    setError(undefined);
    setModel(undefined);
    setWorkspaceMode("three_d");
    setThreeDInputMode("image_to_3d");
    setTab("image_to_3d");
    try {
      await waitForModel(await candidateTo3D(item.id, index));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    if (!model) return;
    setBusy(true);
    setError(undefined);
    try {
      const approval = await approveModel(model.id);
      setShareUrl(approval.share_url);
      setModel({ ...model, status: "approved", share_token: approval.share_token });
      await refreshAssets();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "确认失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAsset(asset: ModelResponse) {
    const confirmed = window.confirm(`确认删除 V${asset.version} 这个模型吗？删除后无法恢复。`);
    if (!confirmed) return;
    try {
      await deleteModel(asset.id);
      if (model?.id === asset.id) {
        setModel(undefined);
        setShareUrl(undefined);
      }
      await refreshAssets();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除失败");
    }
  }

  function handleImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const url = URL.createObjectURL(file);
    previewRef.current = url;
    setImageFile(file);
    setImagePreview(url);
  }

  function runPrimaryAction() {
    if (tab === "text_to_3d") return runTextTo3D();
    if (tab === "image_to_3d") return runImageTo3D();
    return runCandidateTo3D();
  }

  function switchWorkspaceMode(mode: WorkspaceMode) {
    setWorkspaceMode(mode);
    setError(undefined);
    if (mode === "image") {
      setTab("text_to_image_to_3d");
      return;
    }
    setTab(threeDInputMode);
  }

  function switchThreeDInputMode(mode: ThreeDInputMode) {
    setWorkspaceMode("three_d");
    setThreeDInputMode(mode);
    setTab(mode);
    setError(undefined);
  }

  function openFullscreen() {
    viewerRef.current?.requestFullscreen?.();
  }

  const currentMode = MODES.find((mode) => mode.id === tab)!;
  const approvedAssets = assets.filter((asset) => asset.status === "approved").length;
  const modelDate = model ? new Date(model.created_at).toLocaleString("zh-CN", { hour12: false }) : "";
  const primaryDisabled =
    busy || (tab !== "image_to_3d" && !prompt.trim()) || (tab === "image_to_3d" && !imageFile) || (tab === "text_to_image_to_3d" && !candidates);
  const primaryLabel = useMemo(() => {
    if (busy) return "生成中...";
    if (tab === "image_to_3d") return "用图片生成 3D";
    if (tab === "text_to_image_to_3d") return "用选中参考图生成 3D";
    return "生成 3D 模型";
  }, [busy, tab]);

  return (
    <main className="vision-shell">
      <VisionHeader
        activeMode={workspaceMode}
        assetsCount={assets.length}
        health={apiHealth}
        imageHistoryCount={imageHistory.length}
        onModeChange={switchWorkspaceMode}
        onOpenAssets={() => setAssetOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenImageHistory={() => setImageHistoryOpen(true)}
        onRefresh={refreshWorkspace}
        onReset={resetInputs}
      />

      <div className="vision-layout">
        <VisionControlPanel
          busy={busy}
          candidates={candidates}
          error={error}
          imageAspectRatio={imageAspectRatio}
          imageAutoPrompt={imageAutoPrompt}
          imageCount={imageCount}
          imageGenerationModel={imageGenerationModel}
          imageModelOpen={imageModelOpen}
          imageFile={imageFile}
          imageModelChoice={imageModelChoice}
          imagePreview={imagePreview}
          meshBudget={meshBudget}
          multiViewFiles={multiViewFiles}
          multiViewPreviews={multiViewPreviews}
          negativePrompt={negativePrompt}
          outputStyle={outputStyle}
          progress={progress}
          prompt={prompt}
          selectedCandidate={selectedCandidate}
          threeDModelOpen={threeDModelOpen}
          threeDInputMode={threeDInputMode}
          viewMode={viewMode}
          workspaceMode={workspaceMode}
          onGenerateImages={runTextToImages}
          onImageAspectRatioChange={setImageAspectRatio}
          onImageAutoPromptChange={setImageAutoPrompt}
          onImageCountChange={setImageCount}
          onImageGenerationModelChange={setImageGenerationModel}
          onImageModelOpenChange={setImageModelOpen}
          onImageChange={handleImage}
          onImageModelChoiceChange={setImageModelChoice}
          onMeshBudgetChange={setMeshBudget}
          onMultiViewImageChange={handleMultiViewImage}
          onNegativePromptChange={setNegativePrompt}
          onOutputStyleChange={setOutputStyle}
          onPromptChange={setPrompt}
          onRunImageTo3D={runImageTo3D}
          onRunTextTo3D={runTextTo3D}
          onSelectCandidate={setSelectedCandidate}
          onThreeDModelOpenChange={setThreeDModelOpen}
          onThreeDInputModeChange={switchThreeDInputMode}
          onViewModeChange={setViewMode}
        />

        <VisionStage
          autoRotate={previewAutoRotate}
          busy={busy}
          candidates={candidates}
          model={model}
          modelDate={modelDate}
          progress={progress}
          refEl={viewerRef}
          resetKey={previewResetKey}
          selectedCandidate={selectedCandidate}
          shareUrl={shareUrl}
          showGrid={previewGrid}
          showShadows={previewShadows}
          workspaceMode={workspaceMode}
          imageHistoryCount={imageHistory.length}
          onApprove={handleApprove}
          onGenerate3DFromCandidate={runCandidateIndexTo3D}
          onOpenAssets={() => setAssetOpen(true)}
          onOpenFullscreen={openFullscreen}
          onOpenImageHistory={() => setImageHistoryOpen(true)}
          onPreviewCandidate={setCandidatePreview}
          onResetView={() => setPreviewResetKey((value) => value + 1)}
          onSelectCandidate={setSelectedCandidate}
          onToggleAutoRotate={() => setPreviewAutoRotate((value) => !value)}
          onToggleGrid={() => setPreviewGrid((value) => !value)}
          onToggleShadows={() => setPreviewShadows((value) => !value)}
        />
      </div>

      {assetOpen && (
        <AssetDrawer
          assets={assets}
          currentModelId={model?.id}
          onClose={() => setAssetOpen(false)}
          onDelete={handleDeleteAsset}
          onRefresh={refreshAssets}
          onSelect={(asset) => {
            setModel(asset);
            setShareUrl(undefined);
            setAssetOpen(false);
          }}
        />
      )}

      {imageHistoryOpen && (
        <ImageHistoryDrawer
          currentCandidateSetId={candidates?.id}
          history={imageHistory}
          onClear={clearImageHistory}
          onClose={() => setImageHistoryOpen(false)}
          onDelete={deleteImageHistory}
          onGenerate3D={runHistoryCandidateTo3D}
          onPreview={(item, image) => {
            setCandidates(item);
            setCandidatePreview(image);
          }}
          onRestore={restoreImageHistory}
          onSelectImage={(item, index) => {
            restoreImageHistory(item);
            setSelectedCandidate(index);
          }}
        />
      )}

      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}

      {candidatePreview && (
        <CandidateLightbox
          image={candidatePreview}
          modelName={candidates?.model ?? "当前文生图模型"}
          onClose={() => setCandidatePreview(undefined)}
          onSelect={() => {
            setSelectedCandidate(candidatePreview.index);
            setCandidatePreview(undefined);
          }}
        />
      )}
    </main>
  );
}

function VisionHeader({
  activeMode,
  assetsCount,
  health,
  imageHistoryCount,
  onModeChange,
  onOpenAssets,
  onOpenHelp,
  onOpenImageHistory,
  onRefresh,
  onReset,
}: {
  activeMode: WorkspaceMode;
  assetsCount: number;
  health: HealthState;
  imageHistoryCount: number;
  onModeChange: (mode: WorkspaceMode) => void;
  onOpenAssets: () => void;
  onOpenHelp: () => void;
  onOpenImageHistory: () => void;
  onRefresh: () => void;
  onReset: () => void;
}) {
  const healthText = health === "ok" ? "服务正常" : health === "error" ? "服务异常" : "检查服务";

  return (
    <header className="vision-header">
      <div className="vision-title">
        <div className="vision-brand-mark" aria-hidden="true">Z</div>
        <div>
          <strong>造境</strong>
          <span>AI 3D 生成预览</span>
        </div>
      </div>

      <nav className="vision-main-tabs" aria-label="生成类型">
        <button className={activeMode === "image" ? "active" : ""} type="button" onClick={() => onModeChange("image")}>
          <Icon name="image" />
          图像生成
        </button>
        <button className={activeMode === "three_d" ? "active" : ""} type="button" onClick={() => onModeChange("three_d")}>
          <Icon name="asset" />
          3D生成
        </button>
      </nav>

      <div className="vision-actions">
        <span className={`vision-health ${health}`}>
          <i />
          {healthText}
        </span>
        <button type="button" onClick={onOpenAssets}>
          资产
          <b>{assetsCount}</b>
        </button>
        <button type="button" onClick={onOpenImageHistory}>
          <Icon name="image" />
          图像记录
          <b>{imageHistoryCount}</b>
        </button>
        <button type="button" onClick={onRefresh}>
          <Icon name="refresh" />
          刷新
        </button>
        <button type="button" onClick={onReset}>
          <Icon name="reset" />
          重置
        </button>
        <button className="icon-only-light" type="button" aria-label="帮助" onClick={onOpenHelp}>
          <Icon name="help" />
        </button>
      </div>
    </header>
  );
}

function VisionControlPanel({
  busy,
  candidates,
  error,
  imageAspectRatio,
  imageAutoPrompt,
  imageCount,
  imageGenerationModel,
  imageFile,
  imageModelOpen,
  imageModelChoice,
  imagePreview,
  meshBudget,
  multiViewFiles,
  multiViewPreviews,
  negativePrompt,
  outputStyle,
  progress,
  prompt,
  selectedCandidate,
  threeDModelOpen,
  threeDInputMode,
  viewMode,
  workspaceMode,
  onGenerateImages,
  onImageAspectRatioChange,
  onImageAutoPromptChange,
  onImageCountChange,
  onImageGenerationModelChange,
  onImageChange,
  onImageModelOpenChange,
  onImageModelChoiceChange,
  onMeshBudgetChange,
  onMultiViewImageChange,
  onNegativePromptChange,
  onOutputStyleChange,
  onPromptChange,
  onRunImageTo3D,
  onRunTextTo3D,
  onSelectCandidate,
  onThreeDModelOpenChange,
  onThreeDInputModeChange,
  onViewModeChange,
}: {
  busy: boolean;
  candidates?: CandidateSetResponse;
  error?: string;
  imageAspectRatio: ImageAspectRatio;
  imageAutoPrompt: boolean;
  imageCount: number;
  imageGenerationModel: ImageGenerationModel;
  imageFile?: File;
  imageModelOpen: boolean;
  imageModelChoice: ImageModelChoice;
  imagePreview?: string;
  meshBudget: MeshBudget;
  multiViewFiles: Partial<Record<ViewType, File>>;
  multiViewPreviews: Partial<Record<ViewType, string>>;
  negativePrompt: string;
  outputStyle: OutputStyle;
  progress: number;
  prompt: string;
  selectedCandidate: number;
  threeDModelOpen: boolean;
  threeDInputMode: ThreeDInputMode;
  viewMode: ViewMode;
  workspaceMode: WorkspaceMode;
  onGenerateImages: () => void;
  onImageAspectRatioChange: (value: ImageAspectRatio) => void;
  onImageAutoPromptChange: (value: boolean) => void;
  onImageCountChange: (value: number) => void;
  onImageGenerationModelChange: (value: ImageGenerationModel) => void;
  onImageChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onImageModelOpenChange: (value: boolean) => void;
  onImageModelChoiceChange: (value: ImageModelChoice) => void;
  onMeshBudgetChange: (value: MeshBudget) => void;
  onMultiViewImageChange: (viewType: ViewType, file: File) => void;
  onNegativePromptChange: (value: string) => void;
  onOutputStyleChange: (value: OutputStyle) => void;
  onPromptChange: (value: string) => void;
  onRunImageTo3D: () => void;
  onRunTextTo3D: () => void;
  onSelectCandidate: (index: number) => void;
  onThreeDModelOpenChange: (value: boolean) => void;
  onThreeDInputModeChange: (mode: ThreeDInputMode) => void;
  onViewModeChange: (value: ViewMode) => void;
}) {
  if (workspaceMode === "image") {
    const selectedImageModel = IMAGE_GENERATION_MODELS.find((model) => model.id === imageGenerationModel) ?? IMAGE_GENERATION_MODELS[0];

    return (
      <aside className="vision-sidebar">
        <div className="panel-intro">
          <span>图像生成</span>
          <h2>生成 3D 参考图</h2>
          <p>输入产品描述，生成可用于后续图生 3D 的参考图。参数会随任务一起提交。</p>
        </div>

        <div className="vision-option-group">
          <strong>选择模型</strong>
          <div className={imageModelOpen ? "image-model-select open" : "image-model-select"}>
            <button
              className="image-model-current"
              disabled={busy}
              type="button"
              aria-expanded={imageModelOpen}
              onClick={() => onImageModelOpenChange(!imageModelOpen)}
            >
              <span className="model-logo" aria-hidden="true">HY</span>
              <span>
                <strong>{selectedImageModel.name}</strong>
                <em>{selectedImageModel.desc}</em>
              </span>
              <i>{imageModelOpen ? "⌃" : "⌄"}</i>
            </button>

            {imageModelOpen && (
              <div className="image-model-menu">
                {IMAGE_GENERATION_MODELS.map((model) => (
                  <button
                    key={model.id}
                    className={imageGenerationModel === model.id ? "active" : ""}
                    disabled={busy}
                    type="button"
                    onClick={() => {
                      onImageGenerationModelChange(model.id);
                      onImageModelOpenChange(false);
                    }}
                  >
                    <span className="model-logo" aria-hidden="true">HY</span>
                    <span>
                      <strong>{model.name}</strong>
                      <em>{model.desc}</em>
                    </span>
                    {model.id === "hy-image-v3.0" && <b>热门</b>}
                  </button>
                ))}
              </div>
            )}
          </div>
          {candidates?.model && <p>当前结果模型：{candidates.model}</p>}
        </div>

        <label className="vision-field">
          <span>提示词 <b>*</b></span>
          <textarea
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
            placeholder="例如：一款银色金属抽屉，产品级写实风格，干净暗色展台背景。"
            rows={9}
          />
          <em>{prompt.length}/2000</em>
        </label>

        <label className="vision-checkbox">
          <input checked={imageAutoPrompt} type="checkbox" onChange={(event) => onImageAutoPromptChange(event.target.checked)} />
          <span>自动 Prompt 改写</span>
        </label>

        <div className="vision-option-group">
          <strong>尺寸</strong>
          <div className="ratio-options">
            {(["3:4", "4:3", "1:1", "9:16", "16:9"] as ImageAspectRatio[]).map((value) => (
              <button
                key={value}
                className={imageAspectRatio === value ? "active" : ""}
                disabled={busy}
                type="button"
                onClick={() => onImageAspectRatioChange(value)}
              >
                <span className={`ratio-icon ratio-${value.replace(":", "-")}`} />
                {value}
              </button>
            ))}
          </div>
        </div>

        <div className="vision-option-group">
          <strong>生成数量</strong>
          <div className="count-options">
            {[1, 2, 3, 4].map((value) => (
              <button
                key={value}
                className={imageCount === value ? "active" : ""}
                disabled={busy}
                type="button"
                onClick={() => onImageCountChange(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <button className="vision-primary" disabled={busy || !prompt.trim()} type="button" onClick={onGenerateImages}>
          {busy ? "生成中..." : "立即生成"}
        </button>

        {busy && <ProgressBar progress={progress} />}
        {error && <p className="vision-error">{error}</p>}
      </aside>
    );
  }

  return (
    <aside className="vision-sidebar">
      <div className="panel-intro">
        <span>3D 生成</span>
        <h2>配置模型生成任务</h2>
        <p>选择图生或文生方式，生成 GLB 预览模型并保存到资产库。</p>
      </div>

      <div className="sub-tabs">
        <button className={threeDInputMode === "image_to_3d" ? "active" : ""} type="button" onClick={() => onThreeDInputModeChange("image_to_3d")}>
          图生3D
        </button>
        <button className={threeDInputMode === "text_to_3d" ? "active" : ""} type="button" onClick={() => onThreeDInputModeChange("text_to_3d")}>
          文生3D
        </button>
      </div>

      {threeDInputMode === "image_to_3d" ? (
        <>
          <ImageTo3DOptions
            busy={busy}
            imageFile={imageFile}
            imageModelChoice={imageModelChoice}
            modelOpen={threeDModelOpen}
            imagePreview={imagePreview}
            meshBudget={meshBudget}
            multiViewFiles={multiViewFiles}
            multiViewPreviews={multiViewPreviews}
            outputStyle={outputStyle}
            viewMode={viewMode}
            onImageChange={onImageChange}
            onImageModelChoiceChange={onImageModelChoiceChange}
            onModelOpenChange={onThreeDModelOpenChange}
            onMeshBudgetChange={onMeshBudgetChange}
            onMultiViewImageChange={onMultiViewImageChange}
            onOutputStyleChange={onOutputStyleChange}
            onViewModeChange={onViewModeChange}
          />
          <button className="vision-primary" disabled={busy || !imageFile} type="button" onClick={onRunImageTo3D}>
            {busy ? "生成中..." : "立即生成"}
          </button>
        </>
      ) : (
        <>
          <ThreeDModelSelect
            busy={busy}
            modelOpen={threeDModelOpen}
            value={imageModelChoice}
            onModelOpenChange={onThreeDModelOpenChange}
            onValueChange={onImageModelChoiceChange}
          />
          <label className="vision-field">
            <span>提示词 <b>*</b></span>
            <textarea value={prompt} onChange={(event) => onPromptChange(event.target.value)} rows={8} placeholder="描述模型主体、材质、颜色、风格和用途" />
            <em>{prompt.length}/2000</em>
          </label>
          <label className="vision-field">
            <span>负面提示词</span>
            <input value={negativePrompt} onChange={(event) => onNegativePromptChange(event.target.value)} placeholder="低质量，比例错误，结构错误" />
          </label>
          <button className="vision-primary" disabled={busy || !prompt.trim()} type="button" onClick={onRunTextTo3D}>
            {busy ? "生成中..." : "立即生成"}
          </button>
        </>
      )}

      {busy && <ProgressBar progress={progress} />}
      {error && <p className="vision-error">{error}</p>}
      <p className="vision-disclaimer">AI 结果用于沟通预览，不保证生产级尺寸或 CAD 精度。</p>
    </aside>
  );
}

function VisionStage({
  autoRotate,
  busy,
  candidates,
  model,
  modelDate,
  progress,
  refEl,
  resetKey,
  selectedCandidate,
  shareUrl,
  showGrid,
  showShadows,
  workspaceMode,
  imageHistoryCount,
  onApprove,
  onGenerate3DFromCandidate,
  onOpenAssets,
  onOpenFullscreen,
  onOpenImageHistory,
  onPreviewCandidate,
  onResetView,
  onSelectCandidate,
  onToggleAutoRotate,
  onToggleGrid,
  onToggleShadows,
}: {
  autoRotate: boolean;
  busy: boolean;
  candidates?: CandidateSetResponse;
  model?: ModelResponse;
  modelDate: string;
  progress: number;
  refEl: RefObject<HTMLDivElement | null>;
  resetKey: number;
  selectedCandidate: number;
  shareUrl?: string;
  showGrid: boolean;
  showShadows: boolean;
  workspaceMode: WorkspaceMode;
  imageHistoryCount: number;
  onApprove: () => void;
  onGenerate3DFromCandidate: (index: number) => void;
  onOpenAssets: () => void;
  onOpenFullscreen: () => void;
  onOpenImageHistory: () => void;
  onPreviewCandidate: (image: CandidateSetResponse["images"][number]) => void;
  onResetView: () => void;
  onSelectCandidate: (index: number) => void;
  onToggleAutoRotate: () => void;
  onToggleGrid: () => void;
  onToggleShadows: () => void;
}) {
  if (workspaceMode === "image") {
    return (
      <section className="vision-stage image-stage">
        {busy && (
          <div className="stage-status loading-card">
            <span>图像生成中</span>
            <p>混元模型正在处理提示词，请稍候。</p>
            <ProgressBar progress={progress} />
          </div>
        )}
        {candidates ? (
          <div className="result-board">
            <div className="result-board-head">
              <div>
                <span>生成结果</span>
                <h2>参考图候选</h2>
                <p>点击图片可放大预览，选择合适图片继续生成 3D 模型。</p>
              </div>
              <div className="result-board-actions">
                <button type="button" onClick={onOpenImageHistory}>
                  <Icon name="image" />
                  图像记录
                  <b>{imageHistoryCount}</b>
                </button>
                <strong>{candidates.model ?? "HY-Image"}</strong>
              </div>
            </div>
            <div className="image-gallery">
              {candidates.images.map((image) => (
                <article key={image.index} className={selectedCandidate === image.index ? "vision-image-card active" : "vision-image-card"}>
                  <button type="button" onClick={() => onPreviewCandidate(image)}>
                    <img src={image.url} alt={`候选图 ${image.index + 1}`} />
                  </button>
                  <div>
                    <strong>{image.variant_label ?? `候选 ${image.index + 1}`}</strong>
                    <span>{selectedCandidate === image.index ? "当前参考图" : "可选候选"}</span>
                  </div>
                  <footer>
                    <button type="button" onClick={() => onSelectCandidate(image.index)}>选为参考</button>
                    <a href={image.url} download={`candidate-${image.index + 1}.png`}>下载</a>
                    <button type="button" disabled={busy} onClick={() => onGenerate3DFromCandidate(image.index)}>生成3D</button>
                  </footer>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <div className="vision-empty">
            <Icon name="image" />
            <h2>输入提示词后生成参考图</h2>
            <p>这里会展示候选图，你可以放大查看、下载，或选择其中一张继续生成 3D 模型。</p>
            <button type="button" onClick={onOpenImageHistory}>
              <Icon name="image" />
              查看图像记录
              <b>{imageHistoryCount}</b>
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="vision-stage three-stage">
      <div className="viewer-toolbar-light">
        <span>{model ? `V${model.version} · GLB 实时预览` : "V1 · 待生成"}</span>
        <button className={autoRotate ? "active" : ""} type="button" onClick={onToggleAutoRotate}>自动旋转</button>
        <button className={showGrid ? "active" : ""} type="button" onClick={onToggleGrid}>网格</button>
        <button className={showShadows ? "active" : ""} type="button" onClick={onToggleShadows}>阴影</button>
        <button type="button" onClick={onResetView}>重置视角</button>
      </div>

      <div className="viewer-area-light" ref={refEl}>
        {model && <ModelViewer autoRotate={autoRotate} modelUrl={model.glb_url} resetKey={resetKey} showGrid={showGrid} showShadows={showShadows} />}
        {!model && busy && <ThreeDProgressCard progress={progress} />}
        <button className="fullscreen-light" type="button" onClick={onOpenFullscreen}>
          <Icon name="expand" />
          全屏
        </button>
      </div>

      <aside className="vision-result-card">
        <div className="result-card-head">
          <span>结果与操作</span>
          <h3>{model ? `版本 V${model.version}` : "等待生成"}</h3>
          <p>{model ? "模型已生成，可下载、确认或创建分享链接。" : "生成成功后这里会显示下载、确认和分享入口。"}</p>
        </div>
        {model ? (
          <>
            {model.render_url && <img src={model.render_url} alt={`V${model.version} 效果图`} />}
            <dl>
              <dt>版本</dt>
              <dd>V{model.version}</dd>
              <dt>状态</dt>
              <dd>{model.status === "approved" ? "已确认" : "可预览"}</dd>
              <dt>来源</dt>
              <dd>{modeLabel(model.generation_mode)}</dd>
              <dt>时间</dt>
              <dd>{modelDate}</dd>
            </dl>
            <a className="dark-download" href={model.glb_url} download>下载 GLB 模型</a>
            {model.render_url && <a className="light-download" href={model.render_url} download>下载效果图</a>}
            <button className="orange-action" disabled={busy || model.status === "approved"} type="button" onClick={onApprove}>
              {model.status === "approved" ? "版本已确认" : "确认版本并创建分享链接"}
            </button>
            {shareUrl && <a className="share-link-light" href={shareUrl} target="_blank" rel="noreferrer">打开分享链接</a>}
          </>
        ) : busy ? (
          <div className="result-progress-mini">
            <span>任务处理中</span>
            <strong>{Math.max(progress, 10)}%</strong>
            <ProgressBar progress={progress} />
            <p>正在生成 GLB 模型与预览资产，请保持页面打开。</p>
          </div>
        ) : (
          <p>生成成功后这里会显示下载、确认和分享入口。</p>
        )}
      </aside>
    </section>
  );
}

function ModelSelectCard({ desc, name }: { desc: string; name: string }) {
  return (
    <div className="vision-model-card">
      <span className="model-logo" aria-hidden="true">HY</span>
      <div>
        <strong>{name}</strong>
        <p>{desc}</p>
      </div>
      <span>⌄</span>
    </div>
  );
}

function ProgressBar({ progress }: { progress: number }) {
  return (
    <div className="vision-progress" aria-label={`生成进度 ${progress}%`}>
      <i style={{ width: `${Math.max(progress, 10)}%` }} />
    </div>
  );
}

function ThreeDProgressCard({ progress }: { progress: number }) {
  const safeProgress = Math.max(progress, 10);
  const step =
    safeProgress >= 92
      ? "正在整理模型文件与预览图"
      : safeProgress >= 68
        ? "正在生成贴图与材质"
        : safeProgress >= 36
          ? "正在构建 3D 几何结构"
          : "正在提交任务并解析参考图";

  return (
    <div className="three-progress-card" role="status" aria-live="polite">
      <div className="three-progress-orbit" aria-hidden="true">
        <span />
        <i />
      </div>
      <span>3D 生成任务进行中</span>
      <h2>{safeProgress}%</h2>
      <p>{step}</p>
      <ProgressBar progress={progress} />
      <ul>
        <li className={safeProgress >= 12 ? "done" : ""}>提交生成任务</li>
        <li className={safeProgress >= 36 ? "done" : ""}>构建模型结构</li>
        <li className={safeProgress >= 68 ? "done" : ""}>生成材质贴图</li>
        <li className={safeProgress >= 92 ? "done" : ""}>打包 GLB 预览</li>
      </ul>
    </div>
  );
}

function TopNav({
  assetsCount,
  health,
  onOpenAssets,
  onOpenHelp,
  onRefresh,
  onReset,
}: {
  assetsCount: number;
  health: HealthState;
  onOpenAssets: () => void;
  onOpenHelp: () => void;
  onRefresh: () => void;
  onReset: () => void;
}) {
  const healthLabel = health === "ok" ? "服务正常" : health === "error" ? "服务异常" : "检查服务";

  return (
    <header className="studio-topbar">
      <div className="studio-brand">
        <div className="studio-logo" aria-hidden="true">Z</div>
        <div>
          <strong>造境</strong>
          <span>AI 3D Studio</span>
        </div>
      </div>

      <div className="utility-bar" aria-label="工作台操作">
        <span className="workspace-pill">工作台</span>
        <span className={`health-pill ${health}`}>
          <i />
          {healthLabel}
        </span>
        <button className="topbar-button" type="button" onClick={onOpenAssets}>
          资产 <b>{assetsCount}</b>
        </button>
        <button className="topbar-button" type="button" onClick={onRefresh}>
          <Icon name="refresh" />
          刷新
        </button>
      </div>

      <div className="studio-top-actions">
        <button className="topbar-button" type="button" onClick={onReset}>
          <Icon name="reset" />
          重置输入
        </button>
        <button className="round-icon" type="button" aria-label="帮助说明" onClick={onOpenHelp}>
          <Icon name="help" />
        </button>
      </div>
    </header>
  );
}

function ModeRail({
  activeTab,
  assetsCount,
  busy,
  onOpenAssets,
  onSelect,
}: {
  activeTab: GenerationTab;
  assetsCount: number;
  busy: boolean;
  onOpenAssets: () => void;
  onSelect: (mode: GenerationTab) => void;
}) {
  return (
    <aside className="mode-rail" aria-label="生成方式">
      <div className="rail-items">
        {MODES.map((mode) => (
          <button
            key={mode.id}
            className={activeTab === mode.id ? "rail-item active" : "rail-item"}
            disabled={busy}
            type="button"
            onClick={() => onSelect(mode.id)}
          >
            <Icon name={mode.icon} />
            <span>{mode.railLabel}</span>
          </button>
        ))}
      </div>

      <button className="rail-item asset-entry" type="button" onClick={onOpenAssets}>
        <Icon name="asset" />
        <span>资产</span>
        <b>{assetsCount}</b>
      </button>
    </aside>
  );
}

function GenerationPanel({
  busy,
  candidates,
  candidateDiversityMode,
  currentMode,
  error,
  imageFile,
  imagePreview,
  imageModelChoice,
  multiViewFiles,
  multiViewPreviews,
  meshBudget,
  negativePrompt,
  outputStyle,
  primaryDisabled,
  primaryLabel,
  progress,
  prompt,
  selectedCandidate,
  tab,
  viewMode,
  onGenerateImages,
  onCandidateDiversityModeChange,
  onImageChange,
  onImageModelChoiceChange,
  onMeshBudgetChange,
  onMultiViewImageChange,
  onPreviewCandidate,
  onNegativePromptChange,
  onOutputStyleChange,
  onViewModeChange,
  onPrimaryAction,
  onPromptChange,
  onSelectCandidate,
}: {
  busy: boolean;
  candidates?: CandidateSetResponse;
  candidateDiversityMode: CandidateDiversityMode;
  currentMode: (typeof MODES)[number];
  error?: string;
  imageFile?: File;
  imagePreview?: string;
  imageModelChoice: ImageModelChoice;
  multiViewFiles: Partial<Record<ViewType, File>>;
  multiViewPreviews: Partial<Record<ViewType, string>>;
  meshBudget: MeshBudget;
  negativePrompt: string;
  outputStyle: OutputStyle;
  primaryDisabled: boolean;
  primaryLabel: string;
  progress: number;
  prompt: string;
  selectedCandidate: number;
  tab: GenerationTab;
  viewMode: ViewMode;
  onGenerateImages: () => void;
  onCandidateDiversityModeChange: (value: CandidateDiversityMode) => void;
  onImageChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onImageModelChoiceChange: (value: ImageModelChoice) => void;
  onMeshBudgetChange: (value: MeshBudget) => void;
  onMultiViewImageChange: (viewType: ViewType, file: File) => void;
  onPreviewCandidate: (image: CandidateSetResponse["images"][number]) => void;
  onNegativePromptChange: (value: string) => void;
  onOutputStyleChange: (value: OutputStyle) => void;
  onViewModeChange: (value: ViewMode) => void;
  onPrimaryAction: () => void;
  onPromptChange: (value: string) => void;
  onSelectCandidate: (index: number) => void;
}) {
  return (
    <aside className="generation-panel">
      <div className="panel-tabs" aria-label="当前生成方式">
        {MODES.map((mode) => (
          <span key={mode.id} className={tab === mode.id ? "active" : ""}>{mode.label}</span>
        ))}
      </div>

      <section className="panel-card mode-summary">
        <div className="mode-heading">
          <div className="mode-icon"><Icon name={currentMode.icon} /></div>
          <div>
            <h1>{currentMode.label}</h1>
            <p>{currentMode.desc}</p>
          </div>
        </div>
        <small>{currentMode.hint}</small>
      </section>

      {tab === "image_to_3d" ? (
        <ImageTo3DOptions
          imageFile={imageFile}
          imageModelChoice={imageModelChoice}
          imagePreview={imagePreview}
          multiViewFiles={multiViewFiles}
          multiViewPreviews={multiViewPreviews}
          meshBudget={meshBudget}
          outputStyle={outputStyle}
          viewMode={viewMode}
          onImageChange={onImageChange}
          onImageModelChoiceChange={onImageModelChoiceChange}
          onMeshBudgetChange={onMeshBudgetChange}
          onMultiViewImageChange={onMultiViewImageChange}
          onOutputStyleChange={onOutputStyleChange}
          onViewModeChange={onViewModeChange}
        />
      ) : (
        <>
          <label className="studio-field">
            <span>描述提示词</span>
            <textarea value={prompt} onChange={(event) => onPromptChange(event.target.value)} rows={7} placeholder="描述模型主体、颜色、材质、风格、视角和用途。" />
            <small>{prompt.length}/2000</small>
          </label>

          <label className="studio-field compact">
            <span>负面提示词</span>
            <input value={negativePrompt} onChange={(event) => onNegativePromptChange(event.target.value)} placeholder="低质量，比例错误，模糊" />
          </label>
        </>
      )}

      {tab === "text_to_image_to_3d" && (
        <section className="candidate-section">
          <div className="candidate-meta">
            <span>参考图模型</span>
            <strong>{candidates?.model ?? "等待生成"}</strong>
          </div>
          <div className="candidate-diversity">
            {([
              ["structure", "不同结构", "款式/结构差异最大"],
              ["view", "不同视角", "同一主体多角度"],
              ["style", "不同风格", "材质光影更不同"],
            ] as Array<[CandidateDiversityMode, string, string]>).map(([value, label, description]) => (
              <button
                key={value}
                className={candidateDiversityMode === value ? "active" : ""}
                disabled={busy}
                type="button"
                onClick={() => {
                  onCandidateDiversityModeChange(value);
                  onSelectCandidate(0);
                }}
              >
                <strong>{label}</strong>
                <span>{description}</span>
              </button>
            ))}
          </div>
          <p className="candidate-hint">
            {candidateDiversityMode === "structure"
              ? "当前会优先生成不同款式/结构方案，适合你想要明显不同的候选。"
              : candidateDiversityMode === "view"
                ? "当前会尽量保持同一主体，只改变镜头视角，适合多视图参考。"
                : "当前会保持主体不变，改变产品摄影风格、光影和质感。"}
          </p>
          <button className="ghost-action" onClick={onGenerateImages} disabled={busy || !prompt.trim()} type="button">
            {busy
              ? "正在生成差异候选图..."
              : candidateDiversityMode === "structure"
                ? "生成 3 张不同结构图"
                : candidateDiversityMode === "view"
                  ? "生成 3 张不同视角图"
                  : "生成 3 张不同风格图"}
          </button>
          {candidates && (
            <div className="candidate-strip">
              {candidates.images.map((image) => (
                <article
                  key={image.index}
                  className={selectedCandidate === image.index ? "candidate-card active" : "candidate-card"}
                >
                  <button
                    className="candidate-image-button"
                    disabled={busy}
                    type="button"
                    onClick={() => onPreviewCandidate(image)}
                  >
                    <img src={image.url} alt={`候选图 ${image.index + 1}`} />
                    <em>点击放大</em>
                  </button>
                  <button
                    className="candidate-select-button"
                    disabled={busy}
                    type="button"
                    onClick={() => onSelectCandidate(image.index)}
                  >
                    {image.variant_label ?? `候选 ${image.index + 1}`}
                    {selectedCandidate === image.index && <b>已选</b>}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="config-summary" aria-label="当前生成配置">
        <div>
          <span>输出格式</span>
          <strong>{tab === "image_to_3d" ? (outputStyle === "geometry_texture" ? "几何+贴图" : "白模") : "GLB"}</strong>
        </div>
        <div>
          <span>{tab === "image_to_3d" ? "模型面数" : "资产记录"}</span>
          <strong>{tab === "image_to_3d" ? meshBudget : "自动保存"}</strong>
        </div>
        <div>
          <span>{tab === "image_to_3d" ? "视觉模型" : tab === "text_to_image_to_3d" ? "文生图模型" : "预览用途"}</span>
          <strong>{tab === "image_to_3d" ? imageModelChoice : tab === "text_to_image_to_3d" ? candidates?.model ?? "待生成" : "沟通确认"}</strong>
        </div>
      </div>

      <button className="studio-primary" onClick={onPrimaryAction} disabled={primaryDisabled} type="button">
        <Icon name="play" />
        {primaryLabel}
      </button>

      {busy && (
        <div className="studio-progress" aria-label={`生成进度 ${progress}%`}>
          <i style={{ width: `${Math.max(progress, 12)}%` }} />
        </div>
      )}

      {error && <p className="studio-error">{error}</p>}
      <p className="studio-note">AI 结果用于沟通预览，不保证生产级尺寸或 CAD 精度。</p>
    </aside>
  );
}

function ThreeDModelSelect({
  busy,
  modelOpen,
  value,
  onModelOpenChange,
  onValueChange,
}: {
  busy: boolean;
  modelOpen: boolean;
  value: ImageModelChoice;
  onModelOpenChange: (value: boolean) => void;
  onValueChange: (value: ImageModelChoice) => void;
}) {
  const selectedModel = THREE_D_MODELS.find((model) => model.id === value) ?? THREE_D_MODELS[0];

  return (
    <div className={modelOpen ? "three-model-select open" : "three-model-select"}>
      <button
        className="three-model-current"
        disabled={busy}
        type="button"
        aria-expanded={modelOpen}
        onClick={() => onModelOpenChange(!modelOpen)}
      >
        <span className="model-logo" aria-hidden="true">HY</span>
        <span>
          <strong>{selectedModel.name}</strong>
          <em>{selectedModel.desc}</em>
        </span>
        <i>{modelOpen ? "收起" : "展开"}</i>
      </button>

      {modelOpen && (
        <div className="three-model-menu" role="radiogroup" aria-label="选择 3D 模型">
          {THREE_D_MODELS.map((model) => (
            <button
              key={model.id}
              className={value === model.id ? "active" : ""}
              disabled={busy}
              type="button"
              role="radio"
              aria-checked={value === model.id}
              onClick={() => {
                onValueChange(model.id);
                onModelOpenChange(false);
              }}
            >
              <span className="model-logo" aria-hidden="true">HY</span>
              <span>
                <strong>{model.name}</strong>
                <em>{model.desc}</em>
              </span>
              {model.badge && <b>{model.badge}</b>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ImageTo3DOptions({
  busy = false,
  imageFile,
  imageModelChoice,
  imagePreview,
  modelOpen = false,
  multiViewFiles,
  multiViewPreviews,
  meshBudget,
  outputStyle,
  viewMode,
  onImageChange,
  onImageModelChoiceChange,
  onModelOpenChange = () => undefined,
  onMeshBudgetChange,
  onMultiViewImageChange,
  onOutputStyleChange,
  onViewModeChange,
}: {
  busy?: boolean;
  imageFile?: File;
  imageModelChoice: ImageModelChoice;
  imagePreview?: string;
  modelOpen?: boolean;
  multiViewFiles: Partial<Record<ViewType, File>>;
  multiViewPreviews: Partial<Record<ViewType, string>>;
  meshBudget: MeshBudget;
  outputStyle: OutputStyle;
  viewMode: ViewMode;
  onImageChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onImageModelChoiceChange: (value: ImageModelChoice) => void;
  onModelOpenChange?: (value: boolean) => void;
  onMeshBudgetChange: (value: MeshBudget) => void;
  onMultiViewImageChange: (viewType: ViewType, file: File) => void;
  onOutputStyleChange: (value: OutputStyle) => void;
  onViewModeChange: (value: ViewMode) => void;
}) {
  return (
    <section className="image3d-panel" aria-label="图生 3D 参数">
      <div className="image-mode-tabs" aria-label="图片模式">
        <button className={viewMode === "single" ? "active" : ""} type="button" onClick={() => onViewModeChange("single")}>单张图片</button>
        <button className={viewMode === "multi" ? "active" : ""} type="button" onClick={() => onViewModeChange("multi")}>多视图</button>
      </div>

      <label className="studio-upload compact-upload">
        <input type="file" accept="image/*" onChange={onImageChange} />
        {imagePreview ? (
          <img src={imagePreview} alt="上传参考图预览" />
        ) : (
          <span className="upload-empty">
            <Icon name="upload" />
            <strong>上传参考图片</strong>
            <em>图生 3D 不需要提示词，建议图片分辨率大于 256 x 256 像素。</em>
          </span>
        )}
        {imageFile && <b>{imageFile.name}</b>}
      </label>

      {viewMode === "multi" && (
        <div className="multiview-grid" aria-label="多视图上传">
          {VIEW_SLOTS.map((slot) => (
            <label key={slot.type} className={multiViewFiles[slot.type] ? "view-upload filled" : "view-upload"}>
              <input
                type="file"
                accept="image/*"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onMultiViewImageChange(slot.type, file);
                }}
              />
              {multiViewPreviews[slot.type] ? (
                <img src={multiViewPreviews[slot.type]} alt={`${slot.label}预览`} />
              ) : (
                <span>{slot.label}</span>
              )}
            </label>
          ))}
        </div>
      )}

      <div className="option-block">
        <span className="option-label">选择视觉模型</span>
        <ThreeDModelSelect
          busy={busy}
          modelOpen={modelOpen}
          value={imageModelChoice}
          onModelOpenChange={onModelOpenChange}
          onValueChange={onImageModelChoiceChange}
        />
      </div>

      <div className="option-block">
        <span className="option-label">模型面数</span>
        <div className="segmented-options">
          {(["500k", "1m", "2m"] as MeshBudget[]).map((value) => (
            <button key={value} className={meshBudget === value ? "active" : ""} type="button" onClick={() => onMeshBudgetChange(value)}>
              {value}
            </button>
          ))}
        </div>
      </div>

      <div className="option-block">
        <span className="option-label">输出格式</span>
        <div className="output-options">
          <button className={outputStyle === "geometry_texture" ? "active" : ""} type="button" onClick={() => onOutputStyleChange("geometry_texture")}>
            <Icon name="asset" />
            <span>几何+贴图</span>
          </button>
          <button className={outputStyle === "white_model" ? "active" : ""} type="button" onClick={() => onOutputStyleChange("white_model")}>
            <Icon name="spark" />
            <span>白模</span>
          </button>
        </div>
      </div>
    </section>
  );
}

function StudioCanvas({
  autoRotate,
  busy,
  model,
  progress,
  refEl,
  resetKey,
  showGrid,
  showShadows,
  tab,
  primaryDisabled,
  onResetView,
  onToggleAutoRotate,
  onToggleGrid,
  onToggleShadows,
  onOpenAssets,
  onOpenFullscreen,
  onPrimaryAction,
}: {
  autoRotate: boolean;
  busy: boolean;
  model?: ModelResponse;
  progress: number;
  refEl: RefObject<HTMLElement | null>;
  resetKey: number;
  showGrid: boolean;
  showShadows: boolean;
  tab: GenerationTab;
  primaryDisabled: boolean;
  onResetView: () => void;
  onToggleAutoRotate: () => void;
  onToggleGrid: () => void;
  onToggleShadows: () => void;
  onOpenAssets: () => void;
  onOpenFullscreen: () => void;
  onPrimaryAction: () => void;
}) {
  const emptyTitle = tab === "image_to_3d" ? "上传图片后，几分钟内生成 3D 预览" : "输入提示词后，开始生成 3D 模型";

  return (
    <section className="studio-canvas" ref={refEl}>
      <div className="canvas-topbar">
        <span className="version-chip">{model ? `V${model.version} · 当前版本` : "V1 · 待生成"}</span>
        <div className="canvas-actions">
          <span className={model ? "live-chip ready" : "live-chip"}>
            <i />
            {model ? "GLB 实时预览" : busy ? "模型生成中" : "等待输入"}
          </span>
          <span className="hint-chip">拖拽旋转</span>
        </div>
      </div>

      <div className="canvas-stage">
        <div className="stage-glow" />
        {model && (
          <ModelViewer
            autoRotate={autoRotate}
            modelUrl={model.glb_url}
            resetKey={resetKey}
            showGrid={showGrid}
            showShadows={showShadows}
          />
        )}

        {!model && !busy && (
          <div className="stage-empty">
            <div className="empty-panel-visual" aria-hidden="true">
              <span><Icon name={tab === "image_to_3d" ? "image" : tab === "text_to_image_to_3d" ? "layers" : "spark"} /></span>
            </div>
            <h2>{emptyTitle}</h2>
            <p>左侧保留原始生成方式。生成完成后，这里会加载可旋转、缩放的 GLB 模型。</p>
            <div className="empty-actions">
              <button className="studio-primary compact-button" type="button" disabled={primaryDisabled} onClick={onPrimaryAction}>
                <Icon name="play" />
                开始生成
              </button>
              <button className="ghost-action compact-button" type="button" onClick={onOpenAssets}>
                查看资产
              </button>
            </div>
          </div>
        )}

        {model && (
          <div className="preview-toolbar" aria-label="预览工具">
            <button className={autoRotate ? "active" : ""} type="button" onClick={onToggleAutoRotate}>
              自动旋转
            </button>
            <button className={showGrid ? "active" : ""} type="button" onClick={onToggleGrid}>
              网格
            </button>
            <button className={showShadows ? "active" : ""} type="button" onClick={onToggleShadows}>
              阴影
            </button>
            <button type="button" onClick={onResetView}>
              重置视角
            </button>
          </div>
        )}

        {busy && (
          <div className="generation-mask">
            <div className="spinner" />
            <strong>正在生成模型</strong>
            <span>{progress || 12}%</span>
          </div>
        )}

        <button className="fullscreen-control" type="button" onClick={onOpenFullscreen}>
          <Icon name="expand" />
          全屏
        </button>
      </div>
    </section>
  );
}

function ResultPanel({
  approvedAssets,
  assetsCount,
  busy,
  model,
  modelDate,
  shareUrl,
  onApprove,
  onOpenAssets,
}: {
  approvedAssets: number;
  assetsCount: number;
  busy: boolean;
  model?: ModelResponse;
  modelDate: string;
  shareUrl?: string;
  onApprove: () => void;
  onOpenAssets: () => void;
}) {
  return (
    <aside className="result-dock">
      <div className="dock-header">
        <span>OUTPUT</span>
        <h2>结果与操作</h2>
        <p>生成完成后可下载、确认或分享。</p>
      </div>

      <div className="dock-metrics">
        <div><span>资产</span><strong>{assetsCount}</strong></div>
        <div><span>确认</span><strong>{approvedAssets}</strong></div>
      </div>

      {!model && !busy && (
        <div className="dock-empty">
          <h3>暂无当前模型</h3>
          <p>生成完成后，效果图和下载入口会出现在这里。</p>
          <button className="ghost-action" type="button" onClick={onOpenAssets}>打开资产库</button>
        </div>
      )}

      {busy && (
        <div className="dock-empty">
          <h3>任务处理中</h3>
          <p>请保持页面打开，完成后自动加载预览结果。</p>
        </div>
      )}

      {model && (
        <article className="dock-result">
          <div className="result-line">
            <div>
              <span>版本</span>
              <strong>V{model.version}</strong>
            </div>
            <b>{model.status === "approved" ? "可用" : "预览"}</b>
          </div>
          <img src={model.render_url} alt="AI 生成效果图" />
          <p>基于模型服务生成 · {modeLabel(model.generation_mode)} · {modelDate}</p>
          <div className="dock-notice">仅用于沟通预览，不保证生产级 CAD 精度。</div>
          {model.issues.map((issue, index) => (
            <p className={`issue ${issue.level}`} key={`${issue.field}-${index}`}>{issue.message}</p>
          ))}
          <div className="dock-actions">
            <a className="solid-action" href={model.glb_url}><Icon name="download" /> 下载 GLB</a>
            <a className="ghost-action" href={model.render_url}><Icon name="download" /> 下载效果图</a>
            {model.status !== "approved" && (
              <button className="studio-primary compact-button" onClick={onApprove} type="button"><Icon name="share" /> 确认并分享</button>
            )}
            {shareUrl && <a className="share-action" href={shareUrl} target="_blank" rel="noreferrer">打开只读分享页</a>}
          </div>
        </article>
      )}
    </aside>
  );
}

function ImageHistoryDrawer({
  currentCandidateSetId,
  history,
  onClear,
  onClose,
  onDelete,
  onGenerate3D,
  onPreview,
  onRestore,
  onSelectImage,
}: {
  currentCandidateSetId?: string;
  history: ImageHistoryItem[];
  onClear: () => void;
  onClose: () => void;
  onDelete: (id: string) => void;
  onGenerate3D: (item: ImageHistoryItem, index: number) => void;
  onPreview: (item: ImageHistoryItem, image: CandidateSetResponse["images"][number]) => void;
  onRestore: (item: ImageHistoryItem) => void;
  onSelectImage: (item: ImageHistoryItem, index: number) => void;
}) {
  return (
    <div className="asset-overlay" role="dialog" aria-modal="true" aria-label="图像生成记录">
      <button className="asset-backdrop" type="button" onClick={onClose} aria-label="关闭图像记录" />
      <aside className="asset-drawer image-history-drawer">
        <div className="asset-drawer-header">
          <div>
            <span>IMAGE HISTORY</span>
            <h2>图像生成记录</h2>
            <p>回看之前生成的参考图，恢复候选图，或直接选择其中一张继续生成 3D。</p>
          </div>
          <button type="button" onClick={onClose}><Icon name="close" /> 关闭</button>
        </div>

        <div className="asset-drawer-toolbar">
          <strong>共 {history.length} 组记录</strong>
          <button type="button" disabled={history.length === 0} onClick={onClear}>
            <Icon name="trash" />
            清空
          </button>
        </div>

        {history.length === 0 ? (
          <p className="asset-empty">暂无图像记录。点击左侧“立即生成”后，每组候选图会自动保存到这里。</p>
        ) : (
          <div className="image-history-list">
            {history.map((item) => (
              <article key={item.id} className={currentCandidateSetId === item.id ? "image-history-card active" : "image-history-card"}>
                <div className="image-history-head">
                  <div>
                    <span>{item.model ?? item.image_model ?? "HY-Image"}</span>
                    <h3>{item.prompt || "未命名提示词"}</h3>
                    <p>
                      {new Date(item.saved_at || item.created_at).toLocaleString("zh-CN", { hour12: false })}
                      {item.aspect_ratio ? ` · ${item.aspect_ratio}` : ""}
                      {item.images?.length ? ` · ${item.images.length} 张` : ""}
                    </p>
                  </div>
                  <div className="image-history-actions">
                    <button type="button" onClick={() => onRestore(item)}>加载此组</button>
                    <button type="button" onClick={() => onDelete(item.id)}>删除</button>
                  </div>
                </div>

                <div className="image-history-grid">
                  {item.images.map((image) => (
                    <div className="image-history-thumb" key={`${item.id}-${image.index}`}>
                      <button type="button" onClick={() => onPreview(item, image)}>
                        <img src={image.url} alt={`历史候选图 ${image.index + 1}`} />
                      </button>
                      <div>
                        <span>{image.variant_label ?? `候选 ${image.index + 1}`}</span>
                        <button type="button" onClick={() => onSelectImage(item, image.index)}>设为参考</button>
                      </div>
                      <footer>
                        <a href={image.url} download={`image-history-${item.id}-${image.index + 1}.png`}>下载</a>
                        <button type="button" onClick={() => onGenerate3D(item, image.index)}>生成3D</button>
                      </footer>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function AssetDrawer({
  assets,
  currentModelId,
  onClose,
  onDelete,
  onRefresh,
  onSelect,
}: {
  assets: ModelResponse[];
  currentModelId?: string;
  onClose: () => void;
  onDelete: (asset: ModelResponse) => void;
  onRefresh: () => void;
  onSelect: (asset: ModelResponse) => void;
}) {
  return (
    <div className="asset-overlay" role="dialog" aria-modal="true" aria-label="模型资产库">
      <button className="asset-backdrop" type="button" onClick={onClose} aria-label="关闭资产库" />
      <aside className="asset-drawer">
        <div className="asset-drawer-header">
          <div>
            <span>ASSETS</span>
            <h2>模型资产</h2>
            <p>查看、加载、下载或删除历史生成结果。</p>
          </div>
          <button type="button" onClick={onClose}><Icon name="close" /> 关闭</button>
        </div>
        <div className="asset-drawer-toolbar">
          <strong>共 {assets.length} 个模型</strong>
          <button type="button" onClick={onRefresh}><Icon name="refresh" /> 刷新</button>
        </div>
        {assets.length === 0 ? (
          <p className="asset-empty">暂无历史模型。生成完成后会自动保存到这里。</p>
        ) : (
          <div className="asset-grid">
            {assets.map((asset) => (
              <article key={asset.id} className={currentModelId === asset.id ? "asset-card active" : "asset-card"}>
                <img src={asset.render_url} alt={`模型 V${asset.version}`} />
                <div className="asset-card-body">
                  <div>
                    <strong>V{asset.version} · {modeLabel(asset.generation_mode)}</strong>
                    <span>{new Date(asset.created_at).toLocaleString("zh-CN", { hour12: false })}</span>
                  </div>
                  <b>{asset.status === "approved" ? "已确认" : "草稿"}</b>
                </div>
                <div className="asset-card-actions">
                  <button className="asset-view" type="button" onClick={() => onSelect(asset)}>查看</button>
                  <a className="asset-download" href={asset.glb_url}>下载</a>
                  <button className="asset-delete" type="button" onClick={() => onDelete(asset)}>
                    <Icon name="trash" />
                    删除
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="help-overlay" role="dialog" aria-modal="true" aria-label="帮助说明">
      <button className="asset-backdrop" type="button" onClick={onClose} aria-label="关闭帮助" />
      <section className="help-card">
        <div className="help-card-header">
          <div>
            <span>HELP</span>
            <h2>造境使用说明</h2>
          </div>
          <button type="button" onClick={onClose}><Icon name="close" /> 关闭</button>
        </div>
        <div className="help-list">
          <article>
            <strong>三种生成方式</strong>
            <p>文生 3D 适合快速概念；图生 3D 适合客户参考图；文生图再生 3D 适合先选视觉方向再生成模型。</p>
          </article>
          <article>
            <strong>资产管理</strong>
            <p>每次成功生成都会进入资产库，可重新查看、下载 GLB 或删除不需要的版本。</p>
          </article>
          <article>
            <strong>结果定位</strong>
            <p>当前结果用于沟通预览，不等同于生产级 CAD、STEP 或工程尺寸文件。</p>
          </article>
          <article>
            <strong>服务状态</strong>
            <p>顶部“服务正常/服务异常”来自后端健康检查；异常时请先确认 Docker 服务和模型 API 配置。</p>
          </article>
        </div>
      </section>
    </div>
  );
}

function CandidateLightbox({
  image,
  modelName,
  onClose,
  onSelect,
}: {
  image: CandidateSetResponse["images"][number];
  modelName: string;
  onClose: () => void;
  onSelect: () => void;
}) {
  return (
    <div className="candidate-lightbox" role="dialog" aria-modal="true" aria-label={`候选图 ${image.index + 1} 放大预览`}>
      <button className="asset-backdrop" type="button" onClick={onClose} aria-label="关闭候选图预览" />
      <section className="candidate-lightbox-card">
        <div className="candidate-lightbox-header">
          <div>
            <span>REFERENCE IMAGE</span>
            <h2>{image.variant_label ?? `候选图 ${image.index + 1}`}</h2>
            <p>当前文生图模型：{modelName}</p>
          </div>
          <button type="button" onClick={onClose}><Icon name="close" /> 关闭</button>
        </div>
        <img src={image.url} alt={`候选图 ${image.index + 1} 放大预览`} />
        {image.variant_prompt && <p className="candidate-lightbox-prompt">{image.variant_prompt}</p>}
        <div className="candidate-lightbox-actions">
          <a className="ghost-action" href={image.url} target="_blank" rel="noreferrer">新窗口查看原图</a>
          <button className="studio-primary compact-button" type="button" onClick={onSelect}>
            <Icon name="check" />
            设为参考图
          </button>
        </div>
      </section>
    </div>
  );
}
