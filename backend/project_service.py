"""
Cloud-Saved Projects and Permalinks Service.
Supports persistent project storage using SQLite (default) or PostgreSQL (if DATABASE_URL is configured).
Allows researchers and geospatial analysts to save their active AOIs, layer states, and time windows,
and generate shareable permalinks.

Listing, changing and deleting need the owner: the hash of a random key kept in the visitor's
browser, as for monitored areas. Opening one project needs only its ID, which is its share link.
"""

import json
import uuid
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional

from storage import database, using_postgres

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
                    updated_at TEXT NOT NULL,
                    owner TEXT
                )
            """)
            # Tables made before projects had owners. Old rows keep no owner: their links still
            # open, but nobody can list, change or delete them.
            if using_postgres():
                db.run("ALTER TABLE projects ADD COLUMN IF NOT EXISTS owner TEXT")
            elif "owner" not in [c["name"] for c in db.rows("PRAGMA table_info(projects)")]:
                db.run("ALTER TABLE projects ADD COLUMN owner TEXT")
            db.run("CREATE INDEX IF NOT EXISTS projects_by_owner ON projects (owner)")
            logger.info("Projects database initialized successfully.")
    except Exception as e:
        logger.error(f"Failed to initialize projects database: {e}")

# Run initialization at import
init_projects_db()

def save_project(
    owner: str,
    title: str,
    aoi_geojson: Dict[str, Any],
    layer_state: Dict[str, Any],
    description: Optional[str] = None,
    project_id: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """
    Saves a new project, or updates the owner's existing one when project_id is given.
    Returns None if that project doesn't exist or belongs to someone else.
    """
    init_projects_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    content = (title, description or "", json.dumps(aoi_geojson), json.dumps(layer_state), now_iso)
    # The ID is what lets someone open a shared project, so it has to be unguessable
    pid = project_id or f"prj_{uuid.uuid4().hex}"

    with database() as db:
        if project_id:
            if not db.run(
                """UPDATE projects SET title = ?, description = ?, aoi_geojson = ?, layer_state = ?, updated_at = ?
                   WHERE id = ? AND owner = ?""", (*content, pid, owner)
            ):
                return None
        else:
            db.run(
                """INSERT INTO projects (title, description, aoi_geojson, layer_state, updated_at, id, owner, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""", (*content, pid, owner, now_iso)
            )

    return get_project(pid)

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

def list_projects(owner: str, limit: int = 50) -> List[Dict[str, Any]]:
    """Lists the owner's saved projects ordered by most recent."""
    with database() as db:
        rows = db.rows(
            """SELECT id, title, description, created_at, updated_at FROM projects
               WHERE owner = ? ORDER BY updated_at DESC LIMIT ?""",
            (owner, limit)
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

def delete_project(owner: str, project_id: str) -> bool:
    """Deletes one of the owner's projects."""
    with database() as db:
        return db.run("DELETE FROM projects WHERE id = ? AND owner = ?", (project_id, owner)) > 0
