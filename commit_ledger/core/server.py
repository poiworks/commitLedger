"""
server.py – the local web page, served from YOUR computer only.

    python3 commit_ledger.py   →   http://127.0.0.1:4321

Safety
  * Listens on 127.0.0.1 only: nothing else on your network can reach it.
  * Rejects requests whose Host header isn't localhost (blocks DNS-rebinding).
  * Write endpoints require Content-Type: application/json. Another website
    open in your browser can't send that cross-origin without a CORS preflight,
    which this server never approves.
  * Tokens are never sent back to the page – only whether each one is set.

Pages
  GET  /                    pages/app.html: steps 1–5 + 7, live log
  GET  /review              pages/review.html: step 6 (phrases, words, tickets…) + publish
  GET  /ui/<path>           the pages' JS/CSS, from pages/, features/<name>/ and core/web/

API
  GET  /api/state           progress summary (status.summary) + job state + settings + sources
  GET  /api/providers       form description of every provider (Bitbucket, GitHub, …)
  POST /api/settings        save step 2: {"global": {…}, "sources": [...], "tokens": {id: token}}
  POST /api/jobs/<name>     start a background job (whoami, collect, details, run, …)
  POST /api/stop            ask the running job to stop at its next safe point
  GET  /api/logs?since=N    live log as Server-Sent Events
  POST /api/analyze         (re)build review/analysis.json
  GET  /api/analysis        the analysis (local only: contains message excerpts)
  GET  /api/review          saved review choices
  GET  /api/period?key=2023-Q1[&project=<id>]  every commit of one period (of one project), for the drawer (local only)
  PUT  /api/review          save review choices
  GET  /api/export?project=<id>   is there an export/<project>/public.json already? (when, size)
  POST /api/preview         {review, project}: build that project's public.json in memory + leak check
  POST /api/publish         same, and write export/<project>/public.json + seals/*.ots
"""

import json
import os
import signal
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from commit_ledger import __version__
from commit_ledger.core import log
from commit_ledger.features.analysis.analyze import analyze
from commit_ledger.core.config import ConfigError
from commit_ledger.core.db import Database, OldDatabaseError
from commit_ledger.core.jobs import JOBS, JobRunner
from commit_ledger.features.sources.providers import schemas as provider_schemas
from commit_ledger.features.publish.publish import (build_public, export_dir_for, export_info, export_statuses, load_analysis, load_review,
                                                    publish, save_review)
from commit_ledger.features.timeline.timeline import period_commits
from commit_ledger.core.status import summary
from commit_ledger.core.util import request_stop

# The package folder (commit_ledger/). Pages live in pages/; each feature keeps
# its browser code next to its Python code in features/<name>/.
PACKAGE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES_DIR = os.path.join(PACKAGE_DIR, "pages")
# Only these folders' .js/.css files are served – never Python files or data.
UI_ROOTS = ("pages", "features", os.path.join("core", "web"))
MAX_BODY = 5 * 1024 * 1024
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data:; connect-src 'self'")


class Handler(BaseHTTPRequestHandler):
    server_version = "commit-ledger/" + __version__
    cfg = None       # set in serve()
    runner = None

    # Quiet the default per-request console logging.
    def log_message(self, fmt, *args):
        pass

    def handle(self):
        """
        The browser may drop a request before the answer is written: you
        refreshed, switched pages, or a status poll was cancelled while a slow
        step (like the analysis) held the server. Writing then fails with
        BrokenPipeError / ConnectionResetError. Nobody is waiting for that
        answer, so it's ignored instead of printing a traceback.
        """
        try:
            super().handle()
        except ConnectionError:
            pass

    # ── response helpers ────────────────────────────────────────────────

    def _send(self, code, body, content_type="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else (
            body.encode("utf-8") if isinstance(body, str) else json.dumps(body).encode("utf-8"))
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", CSP)
        self.end_headers()
        self.wfile.write(data)

    def _page(self, name):
        with open(os.path.join(PAGES_DIR, name), "rb") as f:
            self._send(200, f.read(), "text/html; charset=utf-8")

    STATIC_TYPES = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8"}

    def _static(self, path):
        """
        Serve /ui/<path inside the package>, e.g. /ui/features/terms/cloud.js.
        Only .js and .css files under pages/, features/ or core/web/ – nothing else.
        """
        rel = os.path.normpath(path[len("/ui/"):])
        full = os.path.realpath(os.path.join(PACKAGE_DIR, rel))
        ext = os.path.splitext(full)[1]
        inside = any(full.startswith(os.path.realpath(os.path.join(PACKAGE_DIR, root)) + os.sep) for root in UI_ROOTS)
        if not inside or ext not in self.STATIC_TYPES or not os.path.isfile(full):
            return self._send(404, {"error": "Not found"})
        with open(full, "rb") as f:
            self._send(200, f.read(), self.STATIC_TYPES[ext])

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ValueError("Request too large")
        raw = self.rfile.read(length) if length else b"{}"
        return json.loads(raw.decode("utf-8") or "{}")

    def _guard(self, write):
        """Host must be localhost; writes must be JSON. Returns False if refused."""
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            self._send(403, {"error": "Forbidden host"})
            return False
        if write and not (self.headers.get("Content-Type") or "").startswith("application/json"):
            self._send(415, {"error": "Content-Type must be application/json"})
            return False
        return True

    # ── routes ──────────────────────────────────────────────────────────

    def do_GET(self):
        if not self._guard(write=False):
            return
        url = urlparse(self.path)
        try:
            if url.path == "/":
                return self._page("app.html")
            if url.path == "/review":
                return self._page("review.html")
            if url.path.startswith("/ui/"):
                return self._static(url.path)
            if url.path == "/api/state":
                return self._send(200, self._state())
            if url.path == "/api/providers":
                return self._send(200, provider_schemas())
            if url.path == "/api/logs":
                since = int((parse_qs(url.query).get("since") or ["0"])[0])
                return self._stream_logs(since)
            if url.path == "/api/analysis":
                return self._send(200, load_analysis(self.cfg))
            if url.path == "/api/review":
                return self._send(200, load_review(self.cfg))
            if url.path == "/api/export":
                project = (parse_qs(url.query).get("project") or [""])[0]
                folder = export_dir_for(self.cfg, load_analysis(self.cfg), load_review(self.cfg), project)
                return self._send(200, export_info(self.cfg, folder))
            if url.path == "/api/exports":          # the project tabs' status
                return self._with_db(lambda db: self._send(200, export_statuses(db, self.cfg)))
            if url.path == "/api/period":
                query = parse_qs(url.query)
                key = (query.get("key") or [""])[0]
                repos = self._project_repos((query.get("project") or [""])[0])
                return self._with_db(lambda db: self._send(200, period_commits(db, self.cfg, key, repos)))
            self._send(404, {"error": "Not found"})
        except ConnectionError:
            pass                      # the browser went away; see handle()
        except (ValueError, OSError, ConfigError, OldDatabaseError) as e:
            self._send(400, {"error": str(e)})

    def do_POST(self):
        self._write_route()

    def do_PUT(self):
        self._write_route()

    def _write_route(self):
        if not self._guard(write=True):
            return
        path = urlparse(self.path).path
        try:
            body = self._body()
            if path == "/api/settings":
                return self._save_settings(body)
            if path.startswith("/api/jobs/"):
                ok, msg = self.runner.start(path.rsplit("/", 1)[1])
                return self._send(200 if ok else 409, {"ok": ok, "message": msg})
            if path == "/api/stop":
                request_stop()
                return self._send(200, {"ok": True})
            if path == "/api/analyze":
                return self._with_db(lambda db: self._send(200, {"ok": True, "summary": analyze(db, self.cfg)["summary"]}))
            if path == "/api/review" and self.command == "PUT":
                save_review(self.cfg, body)
                return self._send(200, {"ok": True})
            if path == "/api/preview":
                return self._with_db(lambda db: self._preview(db, body))
            if path == "/api/publish":
                save_review(self.cfg, body.get("review") or {})
                return self._with_db(lambda db: self._send(200, publish(db, self.cfg, body.get("review") or {}, body.get("project") or "")))
            self._send(404, {"error": "Not found"})
        except ConnectionError:
            pass                      # the browser went away; see handle()
        except (ValueError, ConfigError, OSError, OldDatabaseError) as e:
            self._send(400, {"error": str(e)})

    # ── handlers ────────────────────────────────────────────────────────

    def _project_repos(self, project_id):
        """The repos of a project in the current analysis, or None for "all work"."""
        if not project_id:
            return None
        for p in load_analysis(self.cfg).get("projects") or []:
            if p["id"] == project_id:
                return set(p["repos"])
        raise ValueError("Unknown project: %r" % project_id)

    def _with_db(self, fn):
        db = Database(self.cfg.db_path)
        try:
            return fn(db)
        finally:
            db.close()

    def _state(self):
        def build(db):
            s = summary(db, self.cfg)
            s["job"] = dict(self.runner.state)
            s["job"]["labels"] = {k: v[0] for k, v in JOBS.items()}
            s["settings"] = self.cfg.public_settings()
            s["sourceSettings"] = [src.public() for src in self.cfg.sources]
            s["logFile"] = log.current_file()
            s["hasAnalysis"] = os.path.exists(self.cfg.analysis_path)
            return s
        return self._with_db(build)

    def _save_settings(self, body):
        """Step 2. An empty token means "keep the saved one" – the page never sees saved tokens."""
        if self.runner.is_running():
            return self._send(409, {"error": "Stop the running job before changing settings."})
        tokens = {str(k): str(v) for k, v in (body.get("tokens") or {}).items()}
        for t in tokens.values():
            log.add_secret(t.strip())
        self.cfg.save(global_values=body.get("global") or {}, sources=body.get("sources"), tokens=tokens)
        log.info("Settings saved: %d source(s) in sources.json, tokens in .env" % len(self.cfg.sources))
        self._send(200, {"ok": True, "missing": self.cfg.missing_for_api(),
                         "sources": [src.public() for src in self.cfg.sources]})

    def _preview(self, db, body):
        """body: {"review": the page's current choices, "project": project id}."""
        review, project = body.get("review") or {}, body.get("project") or ""
        analysis = load_analysis(self.cfg)
        output, findings = build_public(db, self.cfg, analysis, review, project)
        folder = export_dir_for(self.cfg, analysis, review, project)
        self._send(200, {"output": output, "findings": findings, "existing": export_info(self.cfg, folder, output),
                         "folder": folder})

    def _stream_logs(self, since):
        """Server-Sent Events: push new log lines as they happen."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        last = since
        try:
            while True:
                lines = log.lines_since(last, wait_seconds=15)
                if lines:
                    for entry in lines:
                        self.wfile.write(("id: %d\ndata: %s\n\n" % (entry["id"], json.dumps(entry))).encode("utf-8"))
                    last = lines[-1]["id"]
                else:
                    self.wfile.write(b": keep-alive\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass  # the tab was closed – that's fine, jobs keep running


def serve(cfg, open_browser=True):
    Handler.cfg = cfg
    Handler.runner = JobRunner(cfg)
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", cfg.ui_port), Handler)
    except OSError:
        raise SystemExit("Port %d is busy. Set UI_PORT in .env to another number." % cfg.ui_port)
    httpd.daemon_threads = True

    url = "http://127.0.0.1:%d" % cfg.ui_port
    log.info("commit-ledger %s · open %s  (Ctrl+C here to quit)" % (__version__, url))
    log.info("Log file: %s" % log.current_file())
    if open_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    # Quitting the server (Ctrl+C in the terminal) is separate from the page's
    # Stop button, which only stops the current job and keeps the page running.
    quit_event = threading.Event()
    presses = {"n": 0}

    def on_ctrl_c(signum, frame):
        presses["n"] += 1
        if presses["n"] > 1:
            log.warn("Force quit. Everything up to the last saved step is kept.")
            os._exit(130)
        log.warn("Quitting… (Ctrl+C again to force quit)")
        request_stop()        # the running job stops at its next safe point
        quit_event.set()

    signal.signal(signal.SIGINT, on_ctrl_c)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, on_ctrl_c)

    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        while not quit_event.wait(0.5):
            pass
        if Handler.runner.is_running():
            log.info("Waiting for the current step to finish…")
            Handler.runner.wait(timeout=60)
    finally:
        httpd.shutdown()
        log.info("Closed. Run the same command to pick up where you left off.")
