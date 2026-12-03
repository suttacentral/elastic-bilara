from app.celery import celery_app


def test_celery_worker_recycling_limits():
    assert set(celery_app.conf.task_queues) == {"pr_queue", "commit_queue", "sync_queue"}
    assert celery_app.conf.worker_max_tasks_per_child == 200
    assert celery_app.conf.worker_max_memory_per_child == 800_000


def test_celery_worker_controller_applies_recycling_limits():
    worker = celery_app.WorkController()
    assert worker.max_tasks_per_child == 200
    assert worker.max_memory_per_child == 800_000
