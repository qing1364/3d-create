# 混元 AI 3D 预览系统

这个项目使用“后端任务管理 + Web 3D 预览”的结构，默认接入腾讯云大模型服务平台 TokenHub 的混元 3D API。系统保留项目、任务、版本、下载、审批和分享能力，不再依赖本地参数化生成。

## 功能

- 文生 3D：输入自然语言描述，调用混元 3D 生成 GLB 和预览图。
- 图生 3D：上传参考图，后端转为 Base64 后调用混元 3D。
- 文生图再生 3D：调用混元生图生成 3 张候选图，用户选择其中 1 张再生成 3D。
- 结果可在 Web 中旋转预览、下载 GLB/效果图、确认版本并创建分享链接。

AI 生成结果用于客户沟通预览，不保证生产级 CAD、STEP、DWG 或精确尺寸。

## 混元配置

本项目默认使用 TokenHub OpenAI 兼容接口：

- API 使用说明：https://cloud.tencent.com/document/product/1823/130078
- 3D 生成说明：https://cloud.tencent.com/document/product/1823/130082
- Submit 3D：`https://tokenhub.tencentmaas.com/v1/api/3d/submit`
- Query 3D：`https://tokenhub.tencentmaas.com/v1/api/3d/query`
- 文生图 Lite：`https://tokenhub.tencentmaas.com/v1/api/image/lite`

复制 `.env.example` 为 `.env`，填写你的 TokenHub API Key：

```powershell
GENERATION_PROVIDER=hunyuan
HUNYUAN_API_KEY=your_tokenhub_api_key
HUNYUAN_API_BASE_URL=https://tokenhub.tencentmaas.com
HUNYUAN_3D_MODEL=hy-3d-3.1
HUNYUAN_IMAGE_MODEL=hy-image-lite
```

如果没有配置 `HUNYUAN_API_KEY`，AI 生成接口会直接返回错误。

## Docker 启动

```powershell
docker compose up -d --build
```

访问：

- Web：http://localhost:3000
- API：http://localhost:8000
- API 文档：http://localhost:8000/docs
- MinIO：http://localhost:9001

## 本地开发

后端：

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

前端：

```powershell
cd web
npm install
npm run dev
```

## 测试

后端测试使用 `HUNYUAN_API_KEY=mock` 的本地 mock provider，不会消耗额度：

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

前端构建：

```powershell
cd web
npm run build
```
