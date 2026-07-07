from celery import Celery

from .config import REDIS_URL


celery_app = Celery("preview_worker", broker=REDIS_URL, backend=REDIS_URL)
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_track_started=True,
)


@celery_app.task(name="generate_tripo_model")
def generate_tripo_model(job_id: str, project_id: str, generation: dict) -> None:
    from .database import init_db
    from .services import run_model_generation

    init_db()
    run_model_generation(job_id, project_id, generation)
