"""WeatherNow backend server with SMS weather/rain alert scheduler."""

from __future__ import annotations

import base64
import json
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from datetime import datetime
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "alerts.db"
OUTBOX_LOG = BASE_DIR / "sms_outbox.log"
ENV_PATH = BASE_DIR / ".env"

DEFAULT_WEATHER_API_KEY = "f3292b850923444daaa205759262511"
STORM_CODES = {1087, 1273, 1276, 1279, 1282}
RAIN_CHECK_INTERVAL_SEC = 15 * 60
RAIN_COOLDOWN_SEC = 6 * 60 * 60
SCHEDULER_POLL_SEC = 60


def load_env_file(path: Path) -> None:
    """Load key=value pairs from a local .env file without overriding existing env vars."""
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


@contextmanager
def get_db():
    """Open a SQLite connection, commit/rollback on exit, and always close it."""
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_db() -> None:
    """Create database tables if they do not yet exist."""
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS subscriptions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                phone TEXT NOT NULL,
                city TEXT NOT NULL,
                alert_type TEXT NOT NULL DEFAULT 'both',
                rain_threshold INTEGER NOT NULL DEFAULT 50,
                daily_time TEXT NOT NULL DEFAULT '07:30',
                unit TEXT NOT NULL DEFAULT 'C',
                last_rain_check_at INTEGER DEFAULT 0,
                last_rain_sent_at INTEGER DEFAULT 0,
                last_daily_sent_date TEXT DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sms_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                subscription_id INTEGER,
                phone TEXT NOT NULL,
                city TEXT NOT NULL,
                trigger_type TEXT NOT NULL,
                provider TEXT NOT NULL,
                status TEXT NOT NULL,
                message TEXT NOT NULL,
                detail TEXT DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )


def normalize_phone(raw_phone: str) -> str:
    """Normalize a phone number to E.164-like format and validate digit count."""
    cleaned = re.sub(r"[\s\-().]", "", raw_phone.strip())
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    if not re.fullmatch(r"\+?\d{10,15}", cleaned):
        raise ValueError("Enter a valid phone number with 10 to 15 digits (e.g. +919876543210).")
    if not cleaned.startswith("+"):
        if len(cleaned) == 10:
            default_cc = os.environ.get("DEFAULT_COUNTRY_CODE", "+91")
            cleaned = f"{default_cc}{cleaned}"
        else:
            cleaned = f"+{cleaned}"
    return cleaned


def mask_phone(phone: str) -> str:
    """Mask middle digits of a phone number for safe display."""
    if len(phone) <= 6:
        return phone
    return f"{phone[:4]}••••{phone[-3:]}"


def get_sms_provider() -> str:
    """Determine active SMS provider based on configured environment variables."""
    if (
        os.environ.get("TWILIO_ACCOUNT_SID")
        and os.environ.get("TWILIO_AUTH_TOKEN")
        and os.environ.get("TWILIO_FROM_NUMBER")
    ):
        return "twilio"
    if os.environ.get("FAST2SMS_API_KEY"):
        return "fast2sms"
    return "dry-run"


def fetch_forecast(city: str) -> dict:
    """Fetch 2-day hourly and daily forecast from WeatherAPI."""
    api_key = os.environ.get("WEATHER_API_KEY") or DEFAULT_WEATHER_API_KEY
    query = urllib.parse.urlencode(
        {"key": api_key, "q": city, "days": 2, "aqi": "no", "alerts": "yes"}
    )
    url = f"https://api.weatherapi.com/v1/forecast.json?{query}"
    req = urllib.request.Request(url, headers={"User-Agent": "WeatherNow-SMS/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        try:
            err_msg = json.loads(body).get("error", {}).get("message", body)
        except json.JSONDecodeError:
            err_msg = body or f"WeatherAPI HTTP {exc.code}"
        raise RuntimeError(err_msg) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"WeatherAPI request failed: {exc.reason}") from exc


def format_temp(temp_c: float, temp_f: float, unit: str) -> str:
    """Format a temperature in C or F."""
    value = round(temp_f if unit == "F" else temp_c)
    return f"{value}°{unit}"


def analyze_weather(data: dict, unit: str, rain_threshold: int) -> dict:
    """Analyze upcoming 12-hour rain/storm risk and tomorrow's forecast."""
    location_name = data["location"]["name"]
    now_epoch = int(data["location"].get("localtime_epoch") or time.time())
    horizon_epoch = now_epoch + 12 * 3600

    hours: list[dict] = []
    for day in data.get("forecast", {}).get("forecastday", []):
        hours.extend(day.get("hour", []))

    upcoming_hours = [
        h for h in hours if now_epoch <= int(h.get("time_epoch", 0)) <= horizon_epoch
    ]

    peak_rain_hour = None
    peak_rain_chance = 0
    storm_hour = None

    for hour in upcoming_hours:
        chance = int(hour.get("chance_of_rain", 0))
        code = int(hour.get("condition", {}).get("code", 0))
        if chance > peak_rain_chance:
            peak_rain_chance = chance
            peak_rain_hour = hour
        if code in STORM_CODES and storm_hour is None:
            storm_hour = hour

    days = data.get("forecast", {}).get("forecastday", [])
    today = days[0]["day"] if days else {}
    tomorrow = days[1]["day"] if len(days) > 1 else {}
    tomorrow_rain = int(tomorrow.get("daily_chance_of_rain", 0)) if tomorrow else 0

    rain_triggered = (
        peak_rain_chance >= rain_threshold
        or storm_hour is not None
        or tomorrow_rain >= rain_threshold
    )

    current = data["current"]
    current_temp = format_temp(current["temp_c"], current["temp_f"], unit)
    current_cond = current["condition"]["text"]

    today_range = (
        f"{format_temp(today['mintemp_c'], today['mintemp_f'], unit)}-"
        f"{format_temp(today['maxtemp_c'], today['maxtemp_f'], unit)}"
        if today
        else ""
    )
    tomorrow_summary = ""
    if tomorrow:
        tmrw_range = (
            f"{format_temp(tomorrow['mintemp_c'], tomorrow['mintemp_f'], unit)}-"
            f"{format_temp(tomorrow['maxtemp_c'], tomorrow['maxtemp_f'], unit)}"
        )
        tomorrow_summary = (
            f"Tomorrow: {tomorrow['condition']['text']}, {tmrw_range}, "
            f"{tomorrow_rain}% rain."
        )

    peak_time_label = ""
    if peak_rain_hour:
        peak_time_label = peak_rain_hour["time"].split(" ")[-1]

    if storm_hour:
        storm_time = storm_hour["time"].split(" ")[-1]
        rain_msg = (
            f"WeatherNow Storm Alert ({location_name}): "
            f"{storm_hour['condition']['text']} expected around {storm_time} "
            f"(up to {peak_rain_chance}% rain). {tomorrow_summary}"
        ).strip()
    elif peak_rain_chance >= rain_threshold and peak_rain_hour:
        rain_msg = (
            f"WeatherNow Rain Alert ({location_name}): "
            f"{peak_rain_chance}% chance of rain around {peak_time_label} "
            f"({peak_rain_hour['condition']['text']}). {tomorrow_summary}"
        ).strip()
    elif tomorrow_rain >= rain_threshold:
        rain_msg = (
            f"WeatherNow Rain Alert ({location_name}): "
            f"Currently {current_temp}, {current_cond}. {tomorrow_summary}"
        ).strip()
    else:
        rain_msg = (
            f"WeatherNow Update ({location_name}): "
            f"No significant rain expected soon (max {peak_rain_chance}% in next 12h). "
            f"Now {current_temp}, {current_cond}. {tomorrow_summary}"
        ).strip()

    daily_msg = (
        f"WeatherNow Daily ({location_name}): Now {current_temp}, {current_cond}. "
        f"Today: {today_range}, {today.get('daily_chance_of_rain', 0)}% rain. "
        f"{tomorrow_summary}"
    ).strip()

    return {
        "location_name": location_name,
        "rain_triggered": rain_triggered,
        "peak_rain_chance": peak_rain_chance,
        "tomorrow_rain": tomorrow_rain,
        "rain_message": rain_msg,
        "daily_message": daily_msg,
    }


def dispatch_sms(phone: str, message: str) -> tuple[str, str, str]:
    """Send SMS via configured provider or log locally in dry-run mode."""
    provider = get_sms_provider()

    if provider == "twilio":
        sid = os.environ["TWILIO_ACCOUNT_SID"]
        token = os.environ["TWILIO_AUTH_TOKEN"]
        from_number = os.environ["TWILIO_FROM_NUMBER"]
        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        payload = urllib.parse.urlencode(
            {"To": phone, "From": from_number, "Body": message}
        ).encode("utf-8")
        creds = base64.b64encode(f"{sid}:{token}".encode("utf-8")).decode("ascii")
        req = urllib.request.Request(
            url,
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Basic {creds}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                result = json.loads(resp.read().decode("utf-8"))
                return "twilio", "sent", f"SID: {result.get('sid', 'ok')}"
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            return "twilio", "failed", err_body
        except urllib.error.URLError as exc:
            return "twilio", "failed", str(exc.reason)

    if provider == "fast2sms":
        api_key = os.environ["FAST2SMS_API_KEY"]
        digits = re.sub(r"\D", "", phone)
        if digits.startswith("91") and len(digits) == 12:
            digits = digits[2:]
        payload = json.dumps(
            {
                "route": "q",
                "message": message,
                "language": "english",
                "flash": 0,
                "numbers": digits,
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            "https://www.fast2sms.com/dev/bulkV2",
            data=payload,
            method="POST",
            headers={
                "authorization": api_key,
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                result = json.loads(resp.read().decode("utf-8"))
                status = "sent" if result.get("return") else "failed"
                return "fast2sms", status, json.dumps(result)
        except urllib.error.HTTPError as exc:
            return "fast2sms", "failed", exc.read().decode("utf-8", errors="replace")
        except urllib.error.URLError as exc:
            return "fast2sms", "failed", str(exc.reason)

    # Dry-run fallback when no SMS carrier credentials are configured
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    log_line = f"[{timestamp}] TO={phone} | {message}\n"
    with OUTBOX_LOG.open("a", encoding="utf-8") as fh:
        fh.write(log_line)
    return "dry-run", "dry-run", "Logged to sms_outbox.log (configure .env for live SMS)"


def record_sms_log(
    subscription_id: int | None,
    phone: str,
    city: str,
    trigger_type: str,
    provider: str,
    status: str,
    message: str,
    detail: str,
) -> None:
    """Persist an SMS delivery attempt to the database."""
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO sms_logs (
                subscription_id, phone, city, trigger_type, provider, status, message, detail, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                subscription_id,
                phone,
                city,
                trigger_type,
                provider,
                status,
                message,
                detail,
                datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            ),
        )


def send_alert_now(sub_id: int, trigger_type: str = "manual") -> dict:
    """Fetch forecast for a subscription and immediately dispatch an SMS notification."""
    with get_db() as conn:
        row = conn.execute("SELECT * FROM subscriptions WHERE id = ?", (sub_id,)).fetchone()
    if not row:
        raise KeyError("Subscription not found.")

    forecast = fetch_forecast(row["city"])
    analysis = analyze_weather(forecast, row["unit"], int(row["rain_threshold"]))

    if row["alert_type"] == "daily" and not analysis["rain_triggered"]:
        sms_text = analysis["daily_message"]
    else:
        sms_text = analysis["rain_message"]

    provider, status, detail = dispatch_sms(row["phone"], sms_text)
    record_sms_log(
        sub_id,
        row["phone"],
        analysis["location_name"],
        trigger_type,
        provider,
        status,
        sms_text,
        detail,
    )

    if status in {"sent", "dry-run"} and analysis["rain_triggered"]:
        with get_db() as conn:
            conn.execute(
                "UPDATE subscriptions SET last_rain_sent_at = ? WHERE id = ?",
                (int(time.time()), sub_id),
            )

    return {
        "provider": provider,
        "status": status,
        "detail": detail,
        "message": sms_text,
        "rain_triggered": analysis["rain_triggered"],
    }


def run_scheduler_cycle() -> None:
    """Evaluate all active subscriptions for rain alerts and scheduled daily forecasts."""
    now_epoch = int(time.time())
    now_dt = datetime.now()
    today_str = now_dt.strftime("%Y-%m-%d")
    current_hhmm = now_dt.strftime("%H:%M")

    with get_db() as conn:
        subs = conn.execute("SELECT * FROM subscriptions").fetchall()

    for sub in subs:
        sub_id = sub["id"]
        alert_type = sub["alert_type"]
        due_rain = (
            alert_type in {"rain", "both"}
            and (now_epoch - int(sub["last_rain_check_at"] or 0)) >= RAIN_CHECK_INTERVAL_SEC
        )
        due_daily = (
            alert_type in {"daily", "both"}
            and sub["last_daily_sent_date"] != today_str
            and current_hhmm >= sub["daily_time"]
        )

        if not due_rain and not due_daily:
            continue

        try:
            forecast = fetch_forecast(sub["city"])
            analysis = analyze_weather(forecast, sub["unit"], int(sub["rain_threshold"]))
        except Exception:
            continue

        if due_rain:
            with get_db() as conn:
                conn.execute(
                    "UPDATE subscriptions SET last_rain_check_at = ? WHERE id = ?",
                    (now_epoch, sub_id),
                )
            cooldown_ok = (now_epoch - int(sub["last_rain_sent_at"] or 0)) >= RAIN_COOLDOWN_SEC
            if analysis["rain_triggered"] and cooldown_ok:
                provider, status, detail = dispatch_sms(sub["phone"], analysis["rain_message"])
                record_sms_log(
                    sub_id,
                    sub["phone"],
                    analysis["location_name"],
                    "rain-alert",
                    provider,
                    status,
                    analysis["rain_message"],
                    detail,
                )
                if status in {"sent", "dry-run"}:
                    with get_db() as conn:
                        conn.execute(
                            "UPDATE subscriptions SET last_rain_sent_at = ? WHERE id = ?",
                            (now_epoch, sub_id),
                        )

        if due_daily:
            provider, status, detail = dispatch_sms(sub["phone"], analysis["daily_message"])
            record_sms_log(
                sub_id,
                sub["phone"],
                analysis["location_name"],
                "daily-summary",
                provider,
                status,
                analysis["daily_message"],
                detail,
            )
            if status in {"sent", "dry-run"}:
                with get_db() as conn:
                    conn.execute(
                        "UPDATE subscriptions SET last_daily_sent_date = ? WHERE id = ?",
                        (today_str, sub_id),
                    )


def scheduler_loop(stop_event: threading.Event) -> None:
    """Background daemon loop that periodically evaluates SMS weather alerts."""
    while not stop_event.is_set():
        try:
            run_scheduler_cycle()
        except Exception:
            pass
        stop_event.wait(SCHEDULER_POLL_SEC)


class WeatherAppHandler(SimpleHTTPRequestHandler):
    """Serves static WeatherNow assets and JSON API endpoints for SMS alerts."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def _send_json(self, status_code: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 64 * 1024:
            raise ValueError("Invalid request body size.")
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "provider": get_sms_provider(),
                    "server_time": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                },
            )
            return

        if parsed.path == "/api/alerts":
            with get_db() as conn:
                subs = conn.execute(
                    "SELECT id, phone, city, alert_type, rain_threshold, daily_time, unit, created_at "
                    "FROM subscriptions ORDER BY id DESC"
                ).fetchall()
                logs = conn.execute(
                    "SELECT id, phone, city, trigger_type, provider, status, message, detail, created_at "
                    "FROM sms_logs ORDER BY id DESC LIMIT 10"
                ).fetchall()

            self._send_json(
                HTTPStatus.OK,
                {
                    "provider": get_sms_provider(),
                    "subscriptions": [
                        {
                            **dict(row),
                            "masked_phone": mask_phone(row["phone"]),
                        }
                        for row in subs
                    ],
                    "logs": [
                        {
                            **dict(row),
                            "masked_phone": mask_phone(row["phone"]),
                        }
                        for row in logs
                    ],
                },
            )
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == "/api/alerts":
            try:
                body = self._read_json_body()
                phone = normalize_phone(str(body.get("phone", "")))
                city = str(body.get("city", "")).strip()
                if not city:
                    raise ValueError("Please enter a city for weather alerts.")

                alert_type = str(body.get("alert_type", "both"))
                if alert_type not in {"rain", "daily", "both"}:
                    raise ValueError("Invalid alert type.")

                rain_threshold = int(body.get("rain_threshold", 50))
                if not 10 <= rain_threshold <= 100:
                    raise ValueError("Rain threshold must be between 10 and 100.")

                daily_time = str(body.get("daily_time", "07:30")).strip()
                if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", daily_time):
                    raise ValueError("Daily summary time must be in HH:MM format.")

                unit = str(body.get("unit", "C")).upper()
                if unit not in {"C", "F"}:
                    unit = "C"

                # Validate city exists via WeatherAPI before saving
                forecast = fetch_forecast(city)
                resolved_city = forecast["location"]["name"]
                analysis = analyze_weather(forecast, unit, rain_threshold)

                with get_db() as conn:
                    cur = conn.execute(
                        """
                        INSERT INTO subscriptions (
                            phone, city, alert_type, rain_threshold, daily_time, unit, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            phone,
                            resolved_city,
                            alert_type,
                            rain_threshold,
                            daily_time,
                            unit,
                            datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                        ),
                    )
                    sub_id = cur.lastrowid

                welcome_result = None
                if body.get("send_now", True):
                    welcome_result = send_alert_now(sub_id, trigger_type="welcome-check")

                self._send_json(
                    HTTPStatus.CREATED,
                    {
                        "id": sub_id,
                        "city": resolved_city,
                        "masked_phone": mask_phone(phone),
                        "rain_triggered": analysis["rain_triggered"],
                        "notification": welcome_result,
                    },
                )
            except (ValueError, json.JSONDecodeError) as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except RuntimeError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return

        match = re.fullmatch(r"/api/alerts/(\d+)/test", parsed.path)
        if match:
            sub_id = int(match.group(1))
            try:
                result = send_alert_now(sub_id, trigger_type="manual-test")
                self._send_json(HTTPStatus.OK, result)
            except KeyError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
            except RuntimeError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        match = re.fullmatch(r"/api/alerts/(\d+)", parsed.path)
        if not match:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return

        sub_id = int(match.group(1))
        with get_db() as conn:
            cur = conn.execute("DELETE FROM subscriptions WHERE id = ?", (sub_id,))
        if cur.rowcount == 0:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Subscription not found."})
            return
        self._send_json(HTTPStatus.OK, {"deleted": sub_id})

    def log_message(self, format: str, *args) -> None:
        # Keep console output concise
        return


def main() -> None:
    """Initialize configuration, database, background scheduler, and HTTP server."""
    load_env_file(ENV_PATH)
    init_db()

    stop_event = threading.Event()
    scheduler = threading.Thread(target=scheduler_loop, args=(stop_event,), daemon=True)
    scheduler.start()

    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), WeatherAppHandler)
    provider = get_sms_provider()
    print(f"WeatherNow running at http://localhost:{port} (SMS provider: {provider})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop_event.set()
        server.server_close()


if __name__ == "__main__":
    main()
