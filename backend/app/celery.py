from app.core.config import settings
from celery import Celery

celery_app = Celery(
    "bilara", broker=settings.CELERY_BROKER_URL, backend=settings.CELERY_BACKEND_URL, include=["app.tasks"]
)

celery_app.conf.task_queues = {
    "pr_queue": {"exchange": "pr_queue", "routing_key": "pr_queue"},
    "commit_queue": {"exchange": "commit_queue", "routing_key": "commit_queue"},
    "sync_queue": {"exchange": "sync_queue", "routing_key": "sync_queue"},
}

# Recycle prefork workers periodically so pygit2/libgit2 heap and packfile mmaps
# do not accumulate indefinitely in long-lived worker processes.
celery_app.conf.worker_max_tasks_per_child = 200
celery_app.conf.worker_max_memory_per_child = 800_000  # KiB (~781 MiB)
