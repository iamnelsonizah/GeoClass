"""
Cloud-Saved Projects and Permalinks Service.
Supports persistent project storage using SQLite (default) or PostgreSQL (if DATABASE_URL is configured).
Allows researchers and geospatial analysts to save their active AOIs, layer states, and time windows,
and generate shareable permalinks.
"""

import json
import uuid
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional

from storage import database

logger = logging.getLogger("geoclass")

def init_projects_db():
    """Initializes the projects table if it does not already exist."""
    try:
        with database() as db:
            db.run("""
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    description TEXT,
                    aoi_geojson TEXT NOT NULL,
                    layer_state TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)
            logger.info("Projects database initialized successfully.")
    except Exception as e:
        logger.error(f"Failed to initialize projects database: {e}")

# Run initialization at import
init_projects_db()

def save_project(
    title: str,
    aoi_geojson: Dict[str, Any],
    layer_state: Dict[str, Any],
    description: Optional[str] = None,
    project_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Saves or updates a project record in the persistent database.
    Returns the project metadata and unique ID.
    """
    init_projects_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    pid = project_id or f"prj_{uuid.uuid4().hex[:12]}"

    aoi_str = json.dumps(aoi_geojson)
    layer_str = json.dumps(layer_state)

    with database() as db:
        db.run("""
            INSERT INTO projects (id, title, description, aoi_geojson, layer_state, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title=excluded.title,
                description=excluded.description,
                aoi_geojson=excluded.aoi_geojson,
                layer_state=excluded.layer_state,
                updated_at=excluded.updated_at
        """, (pid, title, description or "", aoi_str, layer_str, now_iso, now_iso))

    return {
        "id": pid,
        "title": title,
        "description": description or "",
        "aoi_geojson": aoi_geojson,
        "layer_state": layer_state,
        "created_at": now_iso,
        "updated_at": now_iso
    }

def get_project(project_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves a single project by ID."""
    with database() as db:
        row = db.row("SELECT * FROM projects WHERE id = ?", (project_id,))
        if not row:
            return None

        return {
            "id": row["id"],
            "title": row["title"],
            "description": row["description"],
            "aoi_geojson": json.loads(row["aoi_geojson"]),
            "layer_state": json.loads(row["layer_state"]),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"]
        }

def list_projects(limit: int = 50) -> List[Dict[str, Any]]:
    """Lists saved projects ordered by most recent."""
    with database() as db:
        rows = db.rows(
            "SELECT id, title, description, created_at, updated_at FROM projects ORDER BY updated_at DESC LIMIT ?",
            (limit,)
        )
        return [
            {
                "id": row["id"],
                "title": row["title"],
                "description": row["description"],
                "created_at": row["created_at"],
                "updated_at": row["updated_at"]
            }
            for row in rows
        ]

def delete_project(project_id: str) -> bool:
    """Deletes a project by ID."""
    with database() as db:
        return db.run("DELETE FROM projects WHERE id = ?", (project_id,)) > 0
