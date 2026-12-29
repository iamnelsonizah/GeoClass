"""
One small database layer for saved projects and monitored areas.

SQLite by default. Set DATABASE_URL (postgresql://…) to use PostgreSQL instead, which is
what a hosted server needs: its local disk is usually wiped on every deploy.
"""

import os
import sqlite3
from contextlib import contextmanager
from typing import Any, Dict, Iterable, List, Optional

DB_PATH = os.getenv("GEOCLASS_DB_PATH", os.path.join(os.path.dirname(__file__), "geoclass_projects.db"))


def using_postgres() -> bool:
    return os.getenv("DATABASE_URL", "").startswith(("postgres://", "postgresql://"))


class Database:
    """The few calls the services need, with SQLite's `?` placeholders on both engines."""

    def __init__(self, conn: Any, postgres: bool):
        self._conn = conn
        self._postgres = postgres

    def run(self, sql: str, params: Iterable[Any] = ()) -> int:
        """Executes a statement and returns how many rows it touched."""
        return self._execute(sql, params).rowcount

    def rows(self, sql: str, params: Iterable[Any] = ()) -> List[Dict[str, Any]]:
        return [dict(r) for r in self._execute(sql, params).fetchall()]

    def row(self, sql: str, params: Iterable[Any] = ()) -> Optional[Dict[str, Any]]:
        found = self._execute(sql, params).fetchone()
        return dict(found) if found else None

    def _execute(self, sql: str, params: Iterable[Any]):
        return self._conn.execute(sql.replace("?", "%s") if self._postgres else sql, tuple(params))


@contextmanager
def database():
    """Opens a connection, commits if the block succeeds and rolls back if it doesn't."""
    if using_postgres():
        import psycopg
        from psycopg.rows import dict_row
        conn = psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, connect_timeout=10)
    else:
        conn = sqlite3.connect(DB_PATH, timeout=15)
        conn.row_factory = sqlite3.Row
    try:
        yield Database(conn, using_postgres())
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
