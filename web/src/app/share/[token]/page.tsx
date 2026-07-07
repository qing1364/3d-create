"use client";

import { use, useEffect, useState } from "react";

import { ModelViewer } from "@/components/ModelViewer";
import { getSharedModel } from "@/lib/api";
import type { ModelResponse } from "@/lib/types";

const GENERATION_LABELS: Record<string, string> = {
  text_to_3d: "文生 3D",
  image_to_3d: "图生 3D",
  text_to_image_to_3d: "文生图再生 3D",
};

function modeLabel(mode: string) {
  return GENERATION_LABELS[mode] ?? mode;
}

export default function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [model, setModel] = useState<ModelResponse>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    getSharedModel(token).then(setModel).catch((reason) => setError(reason.message));
  }, [token]);

  if (error) {
    return (
      <main className="share-state">
        <h1>分享链接不可用</h1>
        <p>{error}</p>
      </main>
    );
  }

  if (!model) {
    return (
      <main className="share-state">
        <p>正在加载已确认模型...</p>
      </main>
    );
  }

  return (
    <main className="share-page">
      <header className="share-topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">Z</div>
          <div>
            <span className="eyebrow">APPROVED AI PREVIEW</span>
            <h1>造境模型确认页 <small>V{model.version}</small></h1>
          </div>
        </div>
        <span className="approved-badge">已确认</span>
      </header>
      <div className="share-layout">
        <section className="studio-canvas">
          <div className="canvas-topbar">
            <span className="version-chip">V{model.version} · 只读预览</span>
            <span className="live-chip ready"><i />GLB 实时预览</span>
          </div>
          <div className="canvas-stage">
            <div className="stage-glow" />
            <ModelViewer modelUrl={model.glb_url} />
          </div>
        </section>
        <aside className="panel">
          <h2>模型信息</h2>
          <dl>
            <dt>来源</dt><dd>{modeLabel(model.generation_mode)}</dd>
            <dt>版本</dt><dd>V{model.version}</dd>
            <dt>类型</dt><dd>{String(model.spec.generation_type ?? "AI 3D")}</dd>
            <dt>时间</dt><dd>{new Date(model.created_at).toLocaleString("zh-CN", { hour12: false })}</dd>
          </dl>
          <img className="share-render" src={model.render_url} alt="AI 生成效果图" />
          <div className="dock-actions">
            <a className="solid-action" href={model.glb_url}>下载 GLB 模型</a>
            <a className="ghost-action" href={model.render_url}>下载效果图</a>
          </div>
          <p className="disclaimer">只读确认页面。模型由 AI 生成，用于方案沟通，不作为生产级 CAD 文件。</p>
        </aside>
      </div>
    </main>
  );
}
