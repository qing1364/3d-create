import time

from fastapi.testclient import TestClient

from app import config
from app.main import app


def wait_for_job(client: TestClient, job_id: str):
    for _ in range(60):
        state = client.get(f"/jobs/{job_id}").json()
        if state["status"] in {"completed", "failed"}:
            return state
        time.sleep(0.05)
    raise AssertionError("job timed out")


def test_missing_provider_key_fails_before_queue(monkeypatch):
    monkeypatch.setattr(config, "GENERATION_PROVIDER", "hunyuan")
    monkeypatch.setattr(config, "HUNYUAN_API_KEY", "")
    with TestClient(app) as client:
        response = client.post("/ai/text-to-3d", json={"prompt": "蓝色山地自行车"})
        assert response.status_code == 503
        assert "HUNYUAN_API_KEY" in response.json()["detail"]


def test_text_to_3d_mock_workflow(monkeypatch):
    monkeypatch.setattr(config, "GENERATION_PROVIDER", "hunyuan")
    monkeypatch.setattr(config, "HUNYUAN_API_KEY", "mock")
    with TestClient(app) as client:
        job = client.post("/ai/text-to-3d", json={"prompt": "蓝色山地自行车"}).json()
        state = wait_for_job(client, job["id"])
        assert state["status"] == "completed", state.get("error")
        model = client.get(f"/models/{state['model_id']}").json()
        assert model["generation_mode"] == "mock"
        assert model["spec"]["generation_type"] == "text_to_3d"
        assert client.get(model["glb_url"].replace("http://localhost:8000", "")).status_code == 200


def test_image_to_3d_mock_workflow(monkeypatch):
    monkeypatch.setattr(config, "GENERATION_PROVIDER", "hunyuan")
    monkeypatch.setattr(config, "HUNYUAN_API_KEY", "mock")
    with TestClient(app) as client:
        response = client.post(
            "/ai/image-to-3d",
            data={"prompt": "参考图生成模型"},
            files={"file": ("ref.png", b"fake-image", "image/png")},
        )
        assert response.status_code == 200
        state = wait_for_job(client, response.json()["id"])
        assert state["status"] == "completed", state.get("error")
        model = client.get(f"/models/{state['model_id']}").json()
        assert model["spec"]["generation_type"] == "image_to_3d"


def test_text_to_images_then_generate_mock(monkeypatch):
    monkeypatch.setattr(config, "GENERATION_PROVIDER", "hunyuan")
    monkeypatch.setattr(config, "HUNYUAN_API_KEY", "mock")
    with TestClient(app) as client:
        candidates = client.post("/ai/text-to-images", json={"prompt": "未来感展示柜"}).json()
        assert len(candidates["images"]) == 3
        assert client.get(candidates["images"][0]["url"].replace("http://localhost:8000", "")).status_code == 200
        job = client.post(
            f"/ai/image-candidates/{candidates['id']}/generate",
            json={"selected_index": 1},
        ).json()
        state = wait_for_job(client, job["id"])
        assert state["status"] == "completed", state.get("error")
        model = client.get(f"/models/{state['model_id']}").json()
        assert model["spec"]["generation_type"] == "text_to_image_to_3d"
        approval = client.post(f"/models/{state['model_id']}/approve").json()
        assert approval["share_url"].startswith("http://localhost:3000/share/")
