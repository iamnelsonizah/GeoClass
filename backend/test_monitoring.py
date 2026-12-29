"""Monitoring and classification helpers, tested without Earth Engine or real email."""

import os
import tempfile
import unittest
from unittest.mock import patch

os.environ.setdefault("GEOCLASS_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))
os.environ["MONITOR_BACKGROUND"] = "off"

from fastapi.testclient import TestClient

import classifier
import monitor_service as ms
from main import app
from storage import database

client = TestClient(app)
SQUARE = [[6.74, 7.79], [6.76, 7.79], [6.76, 7.81], [6.74, 7.81]]
ME, OTHER = {"X-GeoClass-Key": "a" * 40}, {"X-GeoClass-Key": "b" * 40}


def measured(before=100.0, now=80.0, seen=95.0):
    return {"windows": ms.comparison_windows(), "seen_pct": seen,
            "classes": {n: {"before_ha": before, "now_ha": now} for n in ms.WATCHABLE}}


class Judging(unittest.TestCase):
    def test_alerts_only_past_the_limit(self):
        self.assertTrue(ms.judge(measured(100, 80), {"Forest": 20})["alert"])
        self.assertFalse(ms.judge(measured(100, 81), {"Forest": 20})["alert"])
        self.assertTrue(ms.judge(measured(100, 130), {"Urban": 20})["alert"])

    def test_ignores_stray_pixels(self):
        self.assertFalse(ms.judge(measured(0.5, 1.2), {"Water": 5})["alert"])

    def test_growth_from_nothing(self):
        result = ms.judge(measured(0, 4), {"Water": 50})
        self.assertTrue(result["alert"])
        self.assertIsNone(result["changes"][0]["change_pct"])

    def test_cloudy_periods_are_not_judged(self):
        result = ms.judge(measured(100, 0, seen=40), {"Forest": 5})
        self.assertEqual((result["status"], result["alert"]), ("cloudy", False))


class Api(unittest.TestCase):
    def setUp(self):
        ms._ensure_tables()
        with database() as db:
            db.run("DELETE FROM monitors")
            db.run("DELETE FROM monitor_runs")

    def create(self, headers=ME, **extra):
        body = {"name": "Delta", "coords": SQUARE, "cadence": "weekly", "limits": {"Forest": 10}, **extra}
        return client.post("/api/monitors", json=body, headers=headers)

    def test_needs_a_key(self):
        self.assertEqual(client.get("/api/monitors").status_code, 401)

    def test_owners_are_separate(self):
        made = self.create().json()
        self.assertEqual(client.get("/api/monitors", headers=OTHER).json()["monitors"], [])
        for call in (client.post(f"/api/monitors/{made['id']}/run", headers=OTHER), client.delete(f"/api/monitors/{made['id']}", headers=OTHER)):
            self.assertEqual(call.status_code, 404)
        self.assertEqual(len(client.get("/api/monitors", headers=ME).json()["monitors"]), 1)

    def test_rejects_bad_input(self):
        self.assertEqual(self.create(limits={"Snow": 10}).status_code, 400)
        self.assertEqual(self.create(limits={}).status_code, 400)
        self.assertEqual(self.create(cadence="hourly").status_code, 400)
        self.assertEqual(self.create(email="not an email").status_code, 422)

    def test_owner_cap(self):
        for _ in range(ms.MAX_PER_OWNER):
            self.assertEqual(self.create().status_code, 201)
        self.assertEqual(self.create().status_code, 400)

    def test_run_records_alert_then_waits(self):
        made = self.create().json()
        with patch.object(ms, "measure_change", return_value=measured()):
            done = client.post(f"/api/monitors/{made['id']}/run", headers=ME).json()
            again = client.post(f"/api/monitors/{made['id']}/run", headers=ME)
        self.assertTrue(done["runs"][0]["alert"])
        self.assertFalse(done["runs"][0]["seen"])
        self.assertGreater(done["next_run_at"], made["next_run_at"])
        self.assertEqual(again.status_code, 400)
        client.post(f"/api/monitors/{made['id']}/seen", headers=ME)
        self.assertTrue(client.get("/api/monitors", headers=ME).json()["monitors"][0]["runs"][0]["seen"])

    def test_scheduled_run_needs_token_and_runs_once(self):
        self.create()
        self.assertEqual(client.post("/api/monitors/run-due").status_code, 503)
        with patch.dict(os.environ, {"MONITOR_CRON_TOKEN": "s3cret"}), patch.object(ms, "measure_change", return_value=measured()) as measure:
            self.assertEqual(client.post("/api/monitors/run-due", headers={"X-Monitor-Token": "nope"}).status_code, 401)
            first = client.post("/api/monitors/run-due", headers={"X-Monitor-Token": "s3cret"}).json()
            second = client.post("/api/monitors/run-due", headers={"X-Monitor-Token": "s3cret"}).json()
        self.assertEqual((first["checked"], second["checked"], measure.call_count), (1, 0, 1))

    def test_failed_check_is_retried_and_shown(self):
        made = self.create().json()
        with patch.object(ms, "measure_change", side_effect=RuntimeError("down")):
            done = client.post(f"/api/monitors/{made['id']}/run", headers=ME).json()
        self.assertEqual([r["status"] for r in done["runs"]], ["failed"])

    def test_email_needs_consent_and_is_not_repeated(self):
        self.assertEqual(self.create(email="a@example.com").status_code, 400)  # switched off by default
        on = {"MONITOR_EMAILS": "on", "RESEND_API_KEY": "x", "MAIL_FROM_ADDRESS": "g@example.com", "PUBLIC_API_URL": "https://api.example.com"}
        with patch.dict(os.environ, on), patch.object(ms, "_send") as send, patch.object(ms, "measure_change", return_value=measured()):
            made = self.create(email="a@example.com", name="<b>x</b>").json()
            self.assertEqual(send.call_count, 1)
            self.assertEqual(self.create(email="a@example.com").status_code, 400)  # one request at a time
            with database() as db:
                token = db.row("SELECT email_token FROM monitors WHERE id = ?", (made["id"],))["email_token"]
                row = lambda: db.row("SELECT * FROM monitors WHERE id = ?", (made["id"],))
                ms._check(row())
                self.assertEqual(send.call_count, 1)  # not confirmed yet, so no alert
            client.get(f"/api/monitors/email/{token}")
            self.assertFalse(ms.email_choice(token))  # opening the link is not consent
            client.post(f"/api/monitors/email/{token}?choice=yes")
            with database() as db:
                db.run("DELETE FROM monitor_runs")
            with database() as db:
                confirmed = db.row("SELECT * FROM monitors WHERE id = ?", (made["id"],))
            ms._check(confirmed)
            self.assertEqual(send.call_count, 2)
            self.assertNotIn("<b>x</b>", send.call_args.args[2])
            ms._check(confirmed)
            self.assertEqual(send.call_count, 2)  # still over the limit, already told
            client.post(f"/api/monitors/email/{token}?choice=no")
            self.assertIsNone(ms.email_choice(token))


class Classification(unittest.TestCase):
    def test_later_correction_replaces_earlier(self):
        cleaned = classifier.clean_corrections([
            {"lng": 6.7, "lat": 7.8, "class_id": 1}, {"lng": 6.7, "lat": 7.8, "class_id": 6}, {"lng": 6.7, "lat": 7.8, "class_id": 99}, {"lat": 1},
        ])
        self.assertEqual([c["class_id"] for c in cleaned], [6])

    def test_area_report_adds_up(self):
        report = classifier._format_area_report({
            "classes": [{"label": 1, "sum": [75.0, 7500, 60.0]}, {"label": 6, "sum": [25.0, 2500, 10.0]}],
            "bins": [{"bin": 3, "sum": 25.0}, {"bin": 8, "sum": 75.0}],
        }, 10)
        self.assertEqual(report["classes"]["Forest"]["percentage"], 75.0)
        self.assertEqual(report["confidence"]["mean"], 70.0)
        self.assertEqual(report["confidence"]["by_class"], {"Forest": 80.0, "Urban": 40.0})
        self.assertEqual(report["confidence"]["below_50_pct"], 25.0)

    def test_empty_result_is_an_error_not_zeros(self):
        with self.assertRaises(ValueError):
            classifier._format_area_report({"classes": []}, 10)

    def test_dynamic_world_refuses_corrections(self):
        reply = client.post("/api/gee/classify", json={"coords": SQUARE, "model_type": "dynamic_world", "corrections": [{"lng": 6.75, "lat": 7.8, "class_id": 1}]})
        self.assertEqual(reply.status_code, 422)


if __name__ == "__main__":
    unittest.main()
