import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

from scripts import restore_library as worker


def fixture():
    return dict(topic={"id": "topic"}, category="Java", focus="focus",
                chapters=[dict(id="s", title="标题", points=["原文"])],
                points=[dict(id="old", title="原文", topic_id="topic", fixed=0, position=0,
                             cached=dict(id="old", title="原文", content_md="cached")),
                        dict(id="new", title="新内容", topic_id="topic", fixed=0)])


def response(index=1):
    return dict(index=index, section=0, recall_prompt="问题", content_md="正文" * 30)


class RestoreTests(unittest.TestCase):
    def test_preserve_ids_and_skip_cached(self):
        task = fixture()
        self.assertEqual(list(worker.chunks(task)), [[1]])
        rows = worker.validate(task, [1], [response()])
        doc = worker.assemble(task, rows)
        self.assertEqual([p["id"] for p in doc["points"]], ["s", "old", "new"])
        self.assertEqual(doc["points"][1]["content_md"], "cached")
        self.assertEqual(doc["points"][2]["parent_id"], "s")
        self.assertEqual(json.loads(worker.sql_for(doc, []).split("$payload$")[1]), doc)

    def test_reject_mismatched_results(self):
        for rows in [[], [response(0)], [response(), response()], [dict(response(), section=1)]]:
            with self.assertRaises(ValueError):
                worker.validate(fixture(), [1], rows)
        with self.assertRaises(ValueError):
            worker.assemble(fixture(), [])

    def test_retry_then_resume_without_another_request(self):
        task = fixture()
        anchors = [dict(id=str(worker.uuid.uuid4()), status="published", missing=0) for _ in range(21)]
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "backup"
            (root / "reports").mkdir(parents=True)
            worker.save(root / "reports/coverage.json", anchors)
            args = SimpleNamespace(backup=root, plan_only=False, workers=1, limit=1,
                                   import_only=False, publish=False)
            with patch.object(worker, "plan", return_value=[task]), patch.object(worker.time, "sleep"), \
                    patch.dict(worker.os.environ, AI_BASE_URL="test", AI_MODEL="test", AI_API_KEY="test"), \
                    patch.object(worker, "generate", side_effect=[ValueError(), worker.validate(task, [1], [response()])]) as generate:
                worker.run(args)
                worker.run(args)
                self.assertEqual(generate.call_count, 2)
                self.assertEqual(worker.read(Path(temp) / "backup-Batch/status.json")["topic"]["stage"], "ready")
