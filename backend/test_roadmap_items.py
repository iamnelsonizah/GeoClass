import os
import tempfile
import time
import unittest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient

os.environ.setdefault("GEOCLASS_DB_PATH", os.path.join(tempfile.mkdtemp(), "test.db"))

# Mock initialize_gee before importing main to avoid oauth2 network retries in offline test environment
with patch("gee_service.initialize_gee", return_value=True):
    from main import app
    from project_service import init_projects_db, save_project, get_project, list_projects, delete_project
    from jobs_service import job_manager
    from pdf_service import class_key, generate_insights
    from storage import database
    from gee_service import embedding_year
    from classifier import parse_custom_training_fc, CLASS_NAME_TO_ID

class TestRoadmapItems(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_jobs_are_only_reachable_by_id(self):
        job_id = job_manager.submit_task("test", {}, lambda: {"ok": True})
        self.assertEqual(self.client.get("/api/jobs").status_code, 404)
        self.assertEqual(self.client.get("/api/jobs/").status_code, 404)
        for _ in range(50):
            job = self.client.get(f"/api/jobs/{job_id}").json()
            if job["status"] == "completed":
                break
            time.sleep(0.02)
        self.assertEqual(job["result"], {"ok": True})
        self.assertEqual(self.client.get("/api/jobs/not-a-job").status_code, 404)

    def test_pdf_briefing(self):
        # Class names and fields exactly as the app sends them
        body = {
            "coords": [[-6.735, -7.79], [-6.755, -7.79], [-6.755, -7.81], [-6.735, -7.81], [-6.735, -7.79]],
            "statistics": {
                "Urban": {"area_ha": 312.0, "percentage": 64.0},
                "Water": {"area_ha": 155.0, "percentage": 32.0},
                "Agriculture": {"area_ha": 20.0, "percentage": 4.0},
            },
            "total_area_ha": 487.0,
            "location_name": "Farms & <river>",
            "sensor_label": "Landsat 8/9",
            "scale_m": 30,
            "confidence_mean": 90.2,
        }
        res = self.client.post("/api/export/pdf-briefing", json=body)
        self.assertEqual(res.status_code, 200, res.text[:200])
        self.assertTrue(res.content.startswith(b"%PDF"))

        job_id = self.client.post("/api/jobs/submit/pdf-briefing", json=body).json()["job_id"]
        for _ in range(100):
            job = self.client.get(f"/api/jobs/{job_id}").json()
            if job["status"] in ("completed", "failed"):
                break
            time.sleep(0.02)
        self.assertEqual(job["status"], "completed", job["error"])

    def test_pdf_insights_use_the_app_class_names(self):
        found = {i["category"]: i["text"] for i in generate_insights({
            "Urban": {"area_ha": 312.0, "percentage": 64.0}, "Water": {"area_ha": 155.0, "percentage": 32.0},
        })}
        self.assertIn("64.0%", found["Mostly built-up"])
        self.assertIn("155.0 ha", found["Water and wetland"])
        self.assertEqual(class_key("Bare Land"), "bare")
        self.assertEqual(class_key("Snow/Ice"), "snow_and_ice")
        self.assertIsNone(class_key("Mangrove farm"))

    def test_embeddings_only_for_about_a_year(self):
        self.assertEqual(embedding_year("2024-01-01", "2024-12-31"), 2024)
        self.assertEqual(embedding_year("2023-10-01", "2024-09-30"), 2024)
        self.assertIsNone(embedding_year("2024-11-01", "2025-02-28"))  # one season
        self.assertIsNone(embedding_year("2020-01-01", "2024-12-31"))  # several years
        self.assertIsNone(embedding_year("2015-01-01", "2015-12-31"))  # before they start

    @patch("classifier.ee.FeatureCollection")
    @patch("classifier.ee.Feature")
    @patch("classifier.ee.Geometry")
    def test_custom_training_parsing(self, mock_geom, mock_feat, mock_fc):
        mock_geom.Point.side_effect = lambda coords: MagicMock()
        mock_geom.Polygon.side_effect = lambda coords: MagicMock()
        mock_feat.side_effect = lambda geom, props: MagicMock()
        mock_fc.side_effect = lambda feats: MagicMock()

        geojson_data = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Point",
                        "coordinates": [34.5, -2.5]
                    },
                    "properties": {
                        "class_name": "water"
                    }
                },
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [[[34.5, -2.5], [34.6, -2.5], [34.6, -2.4], [34.5, -2.4], [34.5, -2.5]]]
                    },
                    "properties": {
                        "label": 1  # forest/trees
                    }
                },
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Point",
                        "coordinates": [34.55, -2.45]
                    },
                    "properties": {
                        "target": "built"  # built -> 6
                    }
                }
            ]
        }
        fc, count = parse_custom_training_fc(geojson_data)
        self.assertEqual(count, 3)
        self.assertIsNotNone(fc)

    def test_project_crud(self):
        test_aoi = {
            "type": "Polygon",
            "coordinates": [[[30.0, -1.0], [30.1, -1.0], [30.1, -0.9], [30.0, -0.9], [30.0, -1.0]]]
        }
        test_layers = {
            "sensor": "sentinel_2",
            "start_date": "2024-01-01",
            "end_date": "2024-12-31",
            "model_type": "random_forest"
        }

        # 1. Create
        saved = save_project(
            owner="me",
            title="Serengeti Conservation Sector",
            aoi_geojson=test_aoi,
            layer_state=test_layers,
            description="Monitoring savanna tree canopy and seasonal waterbodies."
        )
        self.assertTrue(saved["id"].startswith("prj_"))
        self.assertEqual(saved["title"], "Serengeti Conservation Sector")
        pid = saved["id"]

        # 2. Read
        fetched = get_project(pid)
        self.assertIsNotNone(fetched)
        self.assertEqual(fetched["title"], "Serengeti Conservation Sector")
        self.assertEqual(fetched["layer_state"]["sensor"], "sentinel_2")

        # 3. List
        all_prjs = list_projects("me", 10)
        self.assertTrue(any(p["id"] == pid for p in all_prjs))

        # 4. Delete
        self.assertFalse(delete_project("someone else", pid))
        deleted = delete_project("me", pid)
        self.assertTrue(deleted)
        self.assertIsNone(get_project(pid))

    def test_projects_from_before_owners(self):
        """An older table gains the owner column; its rows open by link but are never listed."""
        # Always a throwaway file: this test makes an old-style table
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for change in (patch("storage.DB_PATH", os.path.join(folder.name, "old.db")),
                       patch.dict(os.environ, {"DATABASE_URL": ""})):
            change.start()
            self.addCleanup(change.stop)
        with database() as db:
            db.run("""CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT,
                      aoi_geojson TEXT NOT NULL, layer_state TEXT NOT NULL, created_at TEXT NOT NULL,
                      updated_at TEXT NOT NULL)""")
            db.run("INSERT INTO projects VALUES ('prj_old', 'Old', '', '{}', '{}', 'x', 'x')")
        init_projects_db()
        init_projects_db()
        self.assertEqual(get_project("prj_old")["title"], "Old")
        self.assertEqual(list_projects("me"), [])
        self.assertFalse(delete_project("me", "prj_old"))

    def test_projects_api_endpoints(self):
        me, other = {"X-GeoClass-Key": "a" * 48}, {"X-GeoClass-Key": "b" * 48}
        # Test POST /api/projects
        create_payload = {
            "title": "Amazon Basin Sector A",
            "description": "Deforestation monitoring permalink project",
            "aoi_geojson": {
                "type": "Polygon",
                "coordinates": [[[-60.0, -3.0], [-59.9, -3.0], [-59.9, -2.9], [-60.0, -2.9], [-60.0, -3.0]]]
            },
            "layer_state": {
                "sensor": "sentinel_2",
                "start_date": "2024-01-01",
                "end_date": "2024-12-31"
            }
        }
        res = self.client.post("/api/projects", json=create_payload, headers=me)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["id"].startswith("prj_"))
        self.assertEqual(data["title"], "Amazon Basin Sector A")
        self.assertIn("share_url", data)
        project_id = data["id"]

        # Test GET /api/projects/{id}
        res_get = self.client.get(f"/api/projects/{project_id}")
        self.assertEqual(res_get.status_code, 200)
        get_data = res_get.json()
        self.assertEqual(get_data["title"], "Amazon Basin Sector A")
        self.assertIn("/app?project=", get_data["share_url"])

        # Test GET /api/projects
        res_list = self.client.get("/api/projects", headers=me)
        self.assertEqual(res_list.status_code, 200)
        self.assertTrue(any(p["id"] == project_id for p in res_list.json()))

        # Nobody else can list, change or delete it, with or without a key
        self.assertEqual(self.client.get("/api/projects").status_code, 401)
        self.assertEqual(self.client.get("/api/projects", headers=other).json(), [])
        self.assertNotIn("owner", get_data)
        change = {**create_payload, "title": "Changed", "project_id": project_id}
        self.assertEqual(self.client.post("/api/projects", json=change).status_code, 401)
        self.assertEqual(self.client.post("/api/projects", json=change, headers=other).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/projects/{project_id}").status_code, 401)
        self.assertEqual(self.client.delete(f"/api/projects/{project_id}", headers=other).status_code, 404)
        self.assertEqual(self.client.get(f"/api/projects/{project_id}").json()["title"], "Amazon Basin Sector A")
        self.assertEqual(self.client.post("/api/projects", json=change, headers=me).json()["title"], "Changed")

        # Test DELETE /api/projects/{id}
        res_del = self.client.delete(f"/api/projects/{project_id}", headers=me)
        self.assertEqual(res_del.status_code, 200)

        # Confirm 404 after deletion
        res_not_found = self.client.get(f"/api/projects/{project_id}")
        self.assertEqual(res_not_found.status_code, 404)

    @patch("main.coords_to_ee_geometry", return_value=MagicMock())
    @patch("main.get_era5_climate_context")
    @patch("main.initialize_gee", return_value=True)
    def test_climate_endpoint(self, mock_init, mock_climate, mock_coords):
        mock_climate.return_value = {
            "mean_temperature_c": 24.5,
            "total_precipitation_mm": 1200.0,
            "mean_soil_moisture": 0.32,
            "climate_classification": "Humid",
            "aridity_index": 34.8,
            "temperature_tile_url": "https://earthengine.googleapis.com/temp-tile/{z}/{x}/{y}",
            "precipitation_tile_url": "https://earthengine.googleapis.com/precip-tile/{z}/{x}/{y}",
            "soil_moisture_tile_url": "https://earthengine.googleapis.com/soil-tile/{z}/{x}/{y}",
            "monthly_time_series": [
                {"month": "2024-01", "temp_c": 23.1, "precip_mm": 110.0, "soil_moisture": 0.31}
            ]
        }

        payload = {
            "coords": [[-60.0, -3.0], [-59.9, -3.0], [-59.9, -2.9], [-60.0, -2.9], [-60.0, -3.0]],
            "start_date": "2024-01-01",
            "end_date": "2024-12-31"
        }
        res = self.client.post("/api/climate/analyze", json=payload)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["mean_temperature_c"], 24.5)
        self.assertEqual(data["climate_classification"], "Humid")
        self.assertIn("temperature_tile_url", data)

if __name__ == "__main__":
    unittest.main()
