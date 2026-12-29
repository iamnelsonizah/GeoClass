"""
Monitored areas: re-check an area on a schedule and raise an alert when forest, water or
urban cover has changed by more than the owner's limit.

Each check compares Dynamic World over the last 90 days with the same 90 days a year
earlier. The same season is used on purpose: otherwise every dry season would look like
forest loss. Only pixels seen clearly in both periods are counted.

There are no accounts. An area belongs to a random key kept in the visitor's browser;
only its hash is stored here.
"""

import hashlib
import html
import json
import logging
import os
import secrets
import threading
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import ee
import requests

from classifier import CLASS_NAME_TO_ID, choose_scale
from gee_service import get_dynamic_world_composite, initialize_gee
from storage import database

logger = logging.getLogger(__name__)

WATCHABLE = ("Forest", "Water", "Urban")
INTERVAL_DAYS = {"weekly": 7, "monthly": 30}
WINDOW_DAYS = 90
MIN_CHANGE_HA = 1.0        # smaller changes are a few stray pixels
MIN_SEEN_PCT = 60.0        # below this, too much of the area was cloudy to judge
MAX_PER_OWNER = 10
MAX_TOTAL = int(os.getenv("MAX_MONITORS", "500"))
RUNS_KEPT = 24
DORMANT_DAYS = 120         # nobody has looked for this long and there is no email: stop checking
RETRY_HOURS = 12


class MonitorError(ValueError):
    """Something the visitor can fix; the message is shown to them."""


# ── Storage ─────────────────────────────────────────────────────────────────

_ready = False


def _ensure_tables() -> None:
    global _ready
    if _ready:
        return
    with database() as db:
        db.run("""
            CREATE TABLE IF NOT EXISTS monitors (
                id TEXT PRIMARY KEY,
                owner TEXT NOT NULL,
                name TEXT NOT NULL,
                coords TEXT NOT NULL,
                area_ha REAL NOT NULL,
                cadence TEXT NOT NULL,
                limits TEXT NOT NULL,
                email TEXT,
                email_token TEXT,
                email_confirmed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                next_run_at TEXT NOT NULL,
                last_seen_at TEXT NOT NULL
            )
        """)
        db.run("""
            CREATE TABLE IF NOT EXISTS monitor_runs (
                id TEXT PRIMARY KEY,
                monitor_id TEXT NOT NULL,
                ran_at TEXT NOT NULL,
                status TEXT NOT NULL,
                result TEXT NOT NULL,
                alert INTEGER NOT NULL DEFAULT 0,
                seen INTEGER NOT NULL DEFAULT 0
            )
        """)
        db.run("CREATE INDEX IF NOT EXISTS monitor_runs_by_monitor ON monitor_runs (monitor_id, ran_at)")
        db.run("CREATE INDEX IF NOT EXISTS monitors_by_owner ON monitors (owner)")
    _ready = True


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: datetime) -> str:
    # Fixed width, so comparing the text compares the times
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def owner_from_key(key: Optional[str]) -> str:
    if not key or not 32 <= len(key) <= 200:
        raise MonitorError("This browser has no monitoring key. Reload the page and try again.")
    return _hash(key)


# ── Create, list, delete ────────────────────────────────────────────────────

def clean_limits(limits: Dict[str, Any]) -> Dict[str, float]:
    cleaned = {}
    for name, value in (limits or {}).items():
        if name not in WATCHABLE:
            raise MonitorError(f"{name} can't be monitored. Choose from {', '.join(WATCHABLE)}.")
        pct = float(value)
        if not 1 <= pct <= 100:
            raise MonitorError("Limits must be between 1% and 100%.")
        cleaned[name] = round(pct, 1)
    if not cleaned:
        raise MonitorError("Choose at least one land cover to watch.")
    return cleaned


def create_monitor(owner: str, name: str, coords: List[List[float]], area_ha: float, cadence: str,
                   limits: Dict[str, Any], email: Optional[str] = None) -> Dict[str, Any]:
    _ensure_tables()
    if cadence not in INTERVAL_DAYS:
        raise MonitorError("Choose weekly or monthly checks.")
    if len(coords) < 4 or area_ha < 1:
        raise MonitorError("Draw an area of at least 1 hectare first.")
    cleaned = clean_limits(limits)
    if email and not email_available():
        raise MonitorError("Email alerts are not switched on for this site yet.")

    now = _now()
    monitor_id = f"mon_{uuid.uuid4().hex[:16]}"
    token = secrets.token_urlsafe(32) if email else None
    with database() as db:
        if db.row("SELECT COUNT(*) AS n FROM monitors WHERE owner = ?", (owner,))["n"] >= MAX_PER_OWNER:
            raise MonitorError(f"You can monitor up to {MAX_PER_OWNER} areas. Remove one to add another.")
        if db.row("SELECT COUNT(*) AS n FROM monitors")["n"] >= MAX_TOTAL:
            raise MonitorError("Monitoring is full at the moment. Please try again later.")
        if email:
            # One unconfirmed request per address at a time, so this can't be used to flood an inbox
            recent = _iso(now - timedelta(days=1))
            asked = db.row("SELECT COUNT(*) AS n FROM monitors WHERE email = ? AND email_confirmed = 0 AND created_at > ?", (email, recent))
            if asked["n"]:
                raise MonitorError("A confirmation email was already sent to that address. Open it first, then add more areas.")
        db.run(
            """INSERT INTO monitors (id, owner, name, coords, area_ha, cadence, limits, email, email_token,
                                     email_confirmed, created_at, next_run_at, last_seen_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)""",
            (monitor_id, owner, name.strip()[:80] or "Untitled area", json.dumps(coords), round(area_ha, 2),
             cadence, json.dumps(cleaned), email, token, _iso(now), _iso(now), _iso(now)),
        )
    if email:
        _send_confirmation(email, token)
    return get_monitor(owner, monitor_id)


def _public(row: Dict[str, Any], runs: List[Dict[str, Any]]) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "coords": json.loads(row["coords"]),
        "area_ha": row["area_ha"],
        "cadence": row["cadence"],
        "limits": json.loads(row["limits"]),
        "email": row["email"],
        "email_confirmed": bool(row["email_confirmed"]),
        "created_at": row["created_at"],
        "next_run_at": row["next_run_at"],
        "runs": [
            {"id": r["id"], "ran_at": r["ran_at"], "status": r["status"], "alert": bool(r["alert"]),
             "seen": bool(r["seen"]), **json.loads(r["result"])}
            for r in runs
        ],
    }


def _runs(db, monitor_id: str, limit: int = RUNS_KEPT) -> List[Dict[str, Any]]:
    return db.rows("SELECT * FROM monitor_runs WHERE monitor_id = ? ORDER BY ran_at DESC, id LIMIT ?", (monitor_id, limit))


def list_monitors(owner: str) -> List[Dict[str, Any]]:
    _ensure_tables()
    with database() as db:
        db.run("UPDATE monitors SET last_seen_at = ? WHERE owner = ?", (_iso(_now()), owner))
        found = db.rows("SELECT * FROM monitors WHERE owner = ? ORDER BY created_at DESC", (owner,))
        return [_public(m, _runs(db, m["id"])) for m in found]


def get_monitor(owner: str, monitor_id: str) -> Dict[str, Any]:
    _ensure_tables()
    with database() as db:
        row = db.row("SELECT * FROM monitors WHERE id = ? AND owner = ?", (monitor_id, owner))
        if not row:
            raise LookupError("That monitored area no longer exists.")
        return _public(row, _runs(db, monitor_id))


def delete_monitor(owner: str, monitor_id: str) -> None:
    _ensure_tables()
    with database() as db:
        if not db.run("DELETE FROM monitors WHERE id = ? AND owner = ?", (monitor_id, owner)):
            raise LookupError("That monitored area no longer exists.")
        db.run("DELETE FROM monitor_runs WHERE monitor_id = ?", (monitor_id,))


def mark_seen(owner: str, monitor_id: str) -> None:
    get_monitor(owner, monitor_id)
    with database() as db:
        db.run("UPDATE monitor_runs SET seen = 1 WHERE monitor_id = ?", (monitor_id,))


# ── The check itself ────────────────────────────────────────────────────────

def comparison_windows(today: Optional[date] = None) -> Dict[str, List[str]]:
    end = today or _now().date()
    start = end - timedelta(days=WINDOW_DAYS)
    year = timedelta(days=365)
    return {
        "now": [start.isoformat(), end.isoformat()],
        "before": [(start - year).isoformat(), (end - year).isoformat()],
    }


def measure_change(coords: List[List[float]], area_ha: float, classes: List[str], today: Optional[date] = None) -> Dict[str, Any]:
    """Hectares of each class in both windows, over pixels seen clearly in both."""
    if not initialize_gee():
        raise RuntimeError("Google Earth Engine is not available.")
    windows = comparison_windows(today)
    aoi = ee.Geometry.Polygon([coords])

    def cover(window: List[str]) -> ee.Image:
        # The masked blank keeps a window with no images from failing the request
        blank = ee.ImageCollection([ee.Image.constant(0).rename("label").toByte().updateMask(0)])
        images = ee.ImageCollection("GOOGLE/DYNAMICWORLD/V1").filterBounds(aoi).filterDate(*window).select("label")
        return images.merge(blank).mode().rename("label")

    before, now = cover(windows["before"]), cover(windows["now"])
    both = before.mask().And(now.mask())
    hectares = ee.Image.pixelArea().divide(10000)
    bands = [hectares.updateMask(both).rename("seen"), hectares.rename("total")]
    for name in classes:
        class_id = CLASS_NAME_TO_ID[name.lower()]
        for label, image in (("before", before), ("now", now)):
            bands.append(hectares.updateMask(both.And(image.eq(class_id))).rename(f"{name}_{label}"))
    sums = ee.Image.cat(bands).reduceRegion(
        reducer=ee.Reducer.sum(), geometry=aoi, scale=choose_scale(area_ha), maxPixels=1e10, bestEffort=True, tileScale=2
    ).getInfo()

    total = float(sums.get("total") or 0)
    seen_pct = float(sums.get("seen") or 0) / total * 100.0 if total else 0.0
    return {
        "windows": windows,
        "seen_pct": round(seen_pct, 1),
        "classes": {
            name: {"before_ha": round(float(sums.get(f"{name}_before") or 0), 2),
                   "now_ha": round(float(sums.get(f"{name}_now") or 0), 2)}
            for name in classes
        },
    }


def judge(measured: Dict[str, Any], limits: Dict[str, float]) -> Dict[str, Any]:
    """Applies the owner's limits. Pure arithmetic, so it can be tested without Earth Engine."""
    result = {"windows": measured["windows"], "seen_pct": measured["seen_pct"], "changes": []}
    if measured["seen_pct"] < MIN_SEEN_PCT:
        return {**result, "status": "cloudy", "alert": False}

    for name, limit in limits.items():
        before, now = measured["classes"][name]["before_ha"], measured["classes"][name]["now_ha"]
        change = round(now - before, 2)
        # Growth from nothing has no meaningful percentage
        pct = round(change / before * 100.0, 1) if before >= 0.1 else None
        crossed = abs(change) >= MIN_CHANGE_HA and (pct is None or abs(pct) >= limit)
        result["changes"].append({
            "class": name, "before_ha": before, "now_ha": now,
            "change_ha": change, "change_pct": pct, "limit_pct": limit, "crossed": crossed,
        })
    return {**result, "status": "ok", "alert": any(c["crossed"] for c in result["changes"])}


def _check(row: Dict[str, Any]) -> None:
    """Runs one check, stores it, and emails the owner about classes that newly crossed a limit."""
    limits = json.loads(row["limits"])
    try:
        result = judge(measure_change(json.loads(row["coords"]), row["area_ha"], list(limits)), limits)
        next_run = _now() + timedelta(days=INTERVAL_DAYS[row["cadence"]])
    except Exception as e:
        logger.error(f"Monitor {row['id']} check failed: {e}")
        result = {"status": "failed", "alert": False, "changes": []}
        next_run = _now() + timedelta(hours=RETRY_HOURS)

    status, alert = result.pop("status"), result.pop("alert")
    with database() as db:
        last_ok = db.row("SELECT result FROM monitor_runs WHERE monitor_id = ? AND status = 'ok' ORDER BY ran_at DESC, id LIMIT 1", (row["id"],))
        # A repeated failure replaces the previous one instead of pushing real results out of the history
        if status == "failed":
            db.run("DELETE FROM monitor_runs WHERE monitor_id = ? AND status = 'failed'", (row["id"],))
        db.run(
            "INSERT INTO monitor_runs (id, monitor_id, ran_at, status, result, alert, seen) VALUES (?, ?, ?, ?, ?, ?, 0)",
            (uuid.uuid4().hex, row["id"], _iso(_now()), status, json.dumps(result), int(alert)),
        )
        db.run("UPDATE monitors SET next_run_at = ? WHERE id = ?", (_iso(next_run), row["id"]))
        for old in _runs(db, row["id"], 1000)[RUNS_KEPT:]:
            db.run("DELETE FROM monitor_runs WHERE id = ?", (old["id"],))

    already = {c["class"] for c in json.loads(last_ok["result"])["changes"] if c["crossed"]} if last_ok else set()
    fresh = [c for c in result["changes"] if c["crossed"] and c["class"] not in already]
    if fresh and row["email"] and row["email_confirmed"]:
        _send_alert(row, fresh)


def _claim(row: Dict[str, Any]) -> bool:
    """
    Takes the check for this process. Two servers, or a click during the scheduled run,
    can both see it as due; only the one whose update lands gets to run it.
    """
    with database() as db:
        return db.run(
            "UPDATE monitors SET next_run_at = ? WHERE id = ? AND next_run_at = ?",
            (_iso(_now() + timedelta(minutes=15)), row["id"], row["next_run_at"]),
        ) == 1


def run_now(owner: str, monitor_id: str) -> Dict[str, Any]:
    get_monitor(owner, monitor_id)
    with database() as db:
        row = db.row("SELECT * FROM monitors WHERE id = ?", (monitor_id,))
        latest = db.row("SELECT ran_at FROM monitor_runs WHERE monitor_id = ? AND status != 'failed' ORDER BY ran_at DESC LIMIT 1", (monitor_id,))
    if latest and latest["ran_at"] > _iso(_now() - timedelta(minutes=5)):
        raise MonitorError("This area was checked less than five minutes ago.")
    if not _claim(row):
        raise MonitorError("This area is being checked right now.")
    _check(row)
    return get_monitor(owner, monitor_id)


def run_due(limit: int = 10) -> Dict[str, int]:
    """Checks the areas whose time has come. Called by the hourly job and the in-process timer."""
    _ensure_tables()
    now = _now()
    with database() as db:
        due = db.rows(
            """SELECT * FROM monitors WHERE next_run_at <= ? AND (last_seen_at > ? OR email_confirmed = 1)
               ORDER BY next_run_at LIMIT ?""",
            (_iso(now), _iso(now - timedelta(days=DORMANT_DAYS)), limit),
        )
    checked = 0
    for row in due:
        if _claim(row):
            _check(row)
            checked += 1
    return {"due": len(due), "checked": checked}


def start_background_checks(every_seconds: int = 3600) -> None:
    """
    Hourly checks while this server is awake. Hosts that sleep when idle also need the
    scheduled GitHub job (.github/workflows/monitor.yml), which wakes it up.
    """
    if os.getenv("MONITOR_BACKGROUND", "on") == "off":
        return

    def loop() -> None:
        wait = threading.Event()
        while not wait.wait(every_seconds):
            try:
                run_due()
            except Exception as e:
                logger.error(f"Scheduled monitoring failed: {e}")

    threading.Thread(target=loop, name="monitor-checks", daemon=True).start()


# ── Email (off unless MONITOR_EMAILS=on) ────────────────────────────────────

def email_available() -> bool:
    return (
        os.getenv("MONITOR_EMAILS") == "on"
        and all(os.getenv(k) for k in ("RESEND_API_KEY", "MAIL_FROM_ADDRESS", "PUBLIC_API_URL"))
    )


def _send(to: str, subject: str, body: str) -> None:
    sender = f"{os.getenv('MAIL_FROM_NAME', 'GeoClass')} <{os.environ['MAIL_FROM_ADDRESS']}>"
    response = requests.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"},
        json={"from": sender, "to": [to], "subject": subject, "html": body},
        timeout=15,
    )
    if response.status_code >= 300:
        logger.error(f"Email provider answered {response.status_code}")
        raise RuntimeError("The email could not be sent.")


def _email_link(token: str) -> str:
    return f"{os.environ['PUBLIC_API_URL'].rstrip('/')}/api/monitors/email/{token}"


def _send_confirmation(email: str, token: str) -> None:
    try:
        _send(email, "Confirm your GeoClass alerts", (
            "<p>Someone asked GeoClass to email this address when land cover changes in an area they are monitoring.</p>"
            f'<p><a href="{_email_link(token)}">Confirm or decline</a></p>'
            "<p>If this wasn't you, ignore this message and nothing more will be sent.</p>"
        ))
    except Exception as e:
        logger.error(f"Confirmation email failed: {e}")


def _send_alert(row: Dict[str, Any], changes: List[Dict[str, Any]]) -> None:
    def line(c: Dict[str, Any]) -> str:
        verb = "gained" if c["change_ha"] > 0 else "lost"
        pct = f" ({abs(c['change_pct'])}%)" if c["change_pct"] is not None else ""
        return f"<li>{c['class']}: {verb} {abs(c['change_ha']):,.1f} ha{pct}, now {c['now_ha']:,.1f} ha</li>"

    try:
        _send(row["email"], "Land cover changed in an area you monitor", (
            f"<p>{html.escape(row['name'])}, compared with the same season last year:</p>"
            f"<ul>{''.join(line(c) for c in changes)}</ul>"
            f'<p><a href="{os.getenv("PUBLIC_SITE_URL", "https://geoclass.nelsonizah.com").rstrip("/")}/app?panel=monitor">Open GeoClass</a> · '
            f'<a href="{_email_link(row["email_token"])}">Stop these emails</a></p>'
        ))
    except Exception as e:
        logger.error(f"Alert email failed for {row['id']}: {e}")


def email_choice(token: str, accept: Optional[bool] = None) -> Optional[bool]:
    """Returns whether emails are on for this link, after applying `accept`. None if the link is unknown."""
    _ensure_tables()
    with database() as db:
        row = db.row("SELECT id, email_confirmed FROM monitors WHERE email_token = ?", (token,))
        if not row:
            return None
        if accept is None:
            return bool(row["email_confirmed"])
        if accept:
            db.run("UPDATE monitors SET email_confirmed = 1 WHERE id = ?", (row["id"],))
        else:
            db.run("UPDATE monitors SET email = NULL, email_token = NULL, email_confirmed = 0 WHERE id = ?", (row["id"],))
        return accept
