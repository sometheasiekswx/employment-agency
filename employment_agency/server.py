"""Loopback UI with opt-in owner-only Tailscale Serve access and protected mutations."""
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from socketserver import TCPServer
from pathlib import Path
import gzip
import json
import hmac
import secrets
import mimetypes
import os
import re
import threading
import shutil
from contextlib import nullcontext
from urllib.parse import urlsplit, unquote, quote
from .store import Workspace, encode, digest
from .service import Service
from .workspaces import inside, remember, configure, can_create_workspace
from .folders import choose_folder
from .web_assets import asset, script_policy
from . import company_handoff, company_logos, packages, history
from .companies import CompanyBlocked
from .company_best_matches import ResearchIncomplete
from .browser_view import BrowserView, compact


def validate_tailscale_access(origin, user):
    """Return the exact Serve host; configuration never enables a public listener."""
    if origin is None and user is None:
        return None
    if not origin or not user:
        raise ValueError('Tailscale access requires both --tailscale-origin and --tailscale-user')
    label = r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
    match = re.fullmatch(r'https://((?:' + label + r'\.){2,}ts\.net)', origin)
    if not match or len(match[1]) > 253:
        raise ValueError('Tailscale origin must be an exact https://MACHINE.TAILNET.ts.net origin')
    if len(user) > 254 or not user.isascii() or any(ord(c) <= 32 or ord(c) >= 127 for c in user):
        raise ValueError('Tailscale user must be an exact non-empty printable ASCII login')
    return match[1]


def server(service, port=8766, frontend_origin=None, tailscale_origin=None, tailscale_user=None):
    if frontend_origin:
        parsed = urlsplit(frontend_origin)
        if parsed.scheme != 'http' or parsed.hostname != '127.0.0.1' or not parsed.port or frontend_origin != 'http://127.0.0.1:' + str(parsed.port):
            raise ValueError('Development frontend origin must be an exact http://127.0.0.1:PORT origin')
    tailscale_host = validate_tailscale_access(tailscale_origin, tailscale_user)
    token = secrets.token_urlsafe(32)
    browser = BrowserView(service)
    gate = threading.RLock()
    picker = threading.Lock()

    def application_site_proof(attempt_id):
        return hmac.digest(token.encode(), f'application-site:{attempt_id}'.encode(), 'sha256').hex()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def send(self, status, body, kind='application/json', headers=None, *, immutable=False):
            # Finish authorization and select immutable bytes (or an open export)
            # under the workspace gate. A slow download must not hold the gate.
            return status, body, kind, headers or {}, immutable

        def reply(self, response):
            status, body, kind, headers, immutable = response
            stream = not isinstance(body, bytes)
            with body if stream else nullcontext():
                try:
                    self.write_response(status, body, kind, headers, immutable, stream)
                except (BrokenPipeError, ConnectionResetError):
                    pass  # The browser closed the tab or cancelled the download.

        def write_response(self, status, body, kind, headers, immutable, stream):
            self.send_response(status)
            self.send_header('Content-Type', kind)
            if status != 204:
                length = os.fstat(body.fileno()).st_size if stream else len(body)
                self.send_header('Content-Length', str(length))
            self.send_header('Cache-Control', 'private, max-age=31536000, immutable' if immutable else 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Referrer-Policy', 'no-referrer')
            if 'Content-Security-Policy' not in (headers or {}):
                scripts = script_policy(body.decode()) if kind.startswith('text/html') else "script-src 'self'"
                self.send_header('Content-Security-Policy', "default-src 'self'; " + scripts + "; style-src 'self'; img-src 'self'; object-src 'none'; frame-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'")
            for key, value in (headers or {}).items():
                self.send_header(key, value)
            self.end_headers()
            if self.command != 'HEAD':
                if stream:
                    shutil.copyfileobj(body, self.wfile, length=128 * 1024)
                else:
                    self.wfile.write(body)

        def compressed(self, body, headers=None):
            headers = {**(headers or {}), 'Vary': 'Accept-Encoding, X-Workspace-View'}
            if 'gzip' in [v.strip().lower() for v in self.headers.get('Accept-Encoding', '').split(',')]:
                headers['Content-Encoding'] = 'gzip'
            else:
                body = gzip.decompress(body)
            return self.send(200, body, headers=headers)

        def overview_requested(self):
            return service.w.database and self.headers.get('X-Workspace-View') == 'overview'

        def access_origin(self):
            # Reject ambiguous security headers instead of selecting one of several values.
            seen = set()
            protected = {'host', 'origin', 'x-workspace-token', 'content-length', 'content-type',
                         'transfer-encoding', 'forwarded'}
            for name, value in self.headers.items():
                normalized = name.lower().replace('_', '-')
                if normalized in protected or normalized.startswith(('tailscale-', 'x-forwarded-')):
                    if name.lower() != normalized or normalized in seen or '\r' in value or '\n' in value:
                        return None
                    seen.add(normalized)
            if 'transfer-encoding' in seen:
                return None
            local_host = '127.0.0.1:' + str(self.server.server_port)
            host = self.headers.get('Host')
            if host == local_host:
                # Serve must never become a local request by spoofing its upstream Host.
                if any(name.startswith('tailscale-') for name in seen):
                    return None
                if any(name.startswith('x-forwarded-') or name == 'forwarded' for name in seen):
                    if (not frontend_origin
                            or self.headers.get('X-Forwarded-Host') != urlsplit(frontend_origin).netloc
                            or self.headers.get('X-Forwarded-Host') == local_host
                            or self.headers.get('X-Forwarded-Proto') not in {None, 'http'}):
                        return None
                return 'http://' + local_host
            # Only the loopback Serve proxy is trusted to supply the authenticated owner.
            if (tailscale_host and self.client_address[0] == '127.0.0.1'
                    and host == tailscale_host
                    and self.headers.get('X-Forwarded-Host') == tailscale_host
                    and self.headers.get('X-Forwarded-Proto') == 'https'
                    and self.headers.get('Tailscale-User-Login') == tailscale_user
                    and self.headers.get('Tailscale-Funnel-Request') is None):
                return tailscale_origin
            return None

        def allowed(self):
            return self.access_origin() is not None

        def do_GET(self):
            try:
                path = urlsplit(self.path).path
                private = path.startswith(('/api/', '/files/', '/history/files/', '/exports/'))
                with gate if private else nullcontext():
                    response = self.get()
            except (ValueError, KeyError, OSError) as exc:
                response = self.send(409, encode({'error': str(exc)}))
            self.reply(response)

        def do_HEAD(self):
            self.do_GET()

        def get(self):
            if not self.allowed():
                return self.send(403, b'{}')
            url = urlsplit(self.path)
            path = url.path
            if path == '/api/state':
                if self.overview_requested():
                    body = browser.overview(self.headers.get('X-Workspace-Version'))
                    if body is None:
                        return self.send(204, b'')
                    return self.compressed(body, {'X-Workspace-Version': browser.version, 'X-Workspace-Token': token})
                return self.send(200, compact({'state': service.state(), 'token': token}))
            if path == '/api/company-avoid':
                return self.send(200, encode({'result': service.action('company-avoid', {})}))
            if path == '/api/research-workflow':
                return self.send(200, encode({'result': service.action('research-workflow', {})}))
            if path == '/api/company-logo-inventory':
                return self.send(200, encode({'result': service.action('company-logo-inventory', {})}))
            if path.startswith('/api/company-logo/'):
                route = re.fullmatch(r'/api/company-logo/([a-f0-9]{64})\.png', path)
                body = company_logos.logo_bytes(service.w, route[1]) if route and not url.query else None
                if body is None:
                    return self.send(404, b'{}')
                return self.send(200, body, 'image/png', headers={'Cross-Origin-Resource-Policy': 'same-origin'})
            if path == '/api/runtime':
                return self.send(200, encode({'mode': 'local'}))
            if path == '/api/development' and frontend_origin:
                current = self.server.active_service
                busy = (picker.locked() or bool(current.worker and current.worker.is_alive())
                        or bool(current.delivery and current.delivery.busy)
                        or bool(current.agent_execution and current.agent_execution.busy)
                        or bool(current.discovery and current.discovery.busy))
                return self.send(200, encode({'reload_safe': not busy,
                                              'workspace': str(current.w.path), 'pid': os.getpid()}))
            if path.startswith('/api/application-site/'):
                route = re.fullmatch(r'/api/application-site/([a-f0-9]{32})/([a-f0-9]{64})/?', path)
                if not route or not secrets.compare_digest(route[2], application_site_proof(route[1])):
                    return self.send(404, b'{}')
                try:
                    attempt = company_handoff.continuation(service, route[1])
                except (ValueError, OSError, KeyError) as exc:
                    return self.send(409, str(exc).encode(), 'text/plain; charset=utf-8')
                location = quote(attempt['binding']['destination'], safe=":/?#[]@!$&'()*+,;=%")
                return self.send(302, b'', headers={'Location': location})
            if path.startswith('/files/'):
                parts = path.split('/')
                if len(parts) != 4 or not re.fullmatch('[a-f0-9]{32}', parts[2]):
                    return self.send(404, b'{}')
                if service.w.database:
                    with service.w.lock:
                        try:
                            app = service.w.database.record('applications', parts[2])
                        except ValueError:
                            return self.send(404, b'{}')
                else:
                    app = next((a for a in service.w.read()['applications'] if a['id'] == parts[2]), None)
                if not app:
                    return self.send(404, b'{}')
                f = packages.path_for(service.w.path, app, unquote(parts[3]))
                key = digest(app['folder'].encode())[:24]
                return self.send(302, b'', headers={'Location': '/history/files/' + key + '/' + quote(f.name, safe='')})
            if path.startswith('/history/files/'):
                parts = path.split('/')
                if len(parts) != 5:
                    return self.send(404, b'{}')
                f = history.verified_file(service.w.path, parts[3], unquote(parts[4]))
            elif path.startswith('/exports/'):
                name = path.removeprefix('/exports/')
                if not re.fullmatch('[a-f0-9]{32}\\.zip', name):
                    return self.send(404, b'{}')
                f = inside(service.w.path, '.runtime/exports/' + name)
            elif path == '/robots.txt':
                return self.send(200, b'User-agent: *\nDisallow: /\n', 'text/plain')
            else:
                f = asset(unquote(path))
                if f is None:
                    if not path.startswith('/api/') and not Path(path).suffix:
                        missing = asset('/404/')
                        if missing:
                            return self.send(404, missing.read_bytes(), 'text/html; charset=utf-8')
                    return self.send(404, b'{"error":"Page not found"}')
            if not f.is_file() or f.is_symlink():
                return self.send(404, b'{}')
            if path.startswith('/exports/'):
                return self.send(200, f.open('rb'), 'application/zip')
            headers = {'Content-Disposition': "inline; filename*=UTF-8''" + quote(f.name, safe='')} if f.suffix == '.pdf' else None
            immutable = bool(re.fullmatch(r'/_next/static/chunks/[a-zA-Z0-9_-]{12,}\.(js|css)', path))
            return self.send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or 'application/octet-stream',
                             headers, immutable=immutable)

        def do_POST(self):
            self.reply(self.post())

        def post(self):
            nonlocal service, token
            try:
                with gate:
                    origin = self.access_origin()
                    local_origin = 'http://127.0.0.1:' + str(self.server.server_port)
                    allowed_origins = {local_origin, frontend_origin} if origin == local_origin else {tailscale_origin}
                    supplied_token = self.headers.get('X-Workspace-Token', '')
                    if (origin is None or not self.headers.get('Origin')
                            or self.headers.get('Origin') not in allowed_origins
                            or not supplied_token.isascii()
                            or not secrets.compare_digest(supplied_token, token)):
                        return self.send(403, encode({'error': 'Workspace changed, or request origin/token rejected. Reload before continuing.'}))
                    if self.headers.get('Content-Type') != 'application/json':
                        return self.send(415, b'{}')
                    length = int(self.headers.get('Content-Length', '0'))
                    if not 0 < length <= 15 * 1024 * 1024:
                        raise ValueError('Request size exceeds limit')
                    data = json.loads(self.rfile.read(length))
                    if not self.path.startswith('/api/') or not isinstance(data, dict):
                        return self.send(404, b'{}')
                    action = self.path[5:]
                    if action != 'workspace-browse':
                        return self.mutate(action, data)
                    self.check_run()
                    if not picker.acquire(blocking=False):
                        raise ValueError('A folder chooser is already open. Choose a folder or cancel it first.')
                    previous_token = token
                # A native dialog can wait for the user without blocking state reads.
                try:
                    target = choose_folder()
                    with gate:
                        if previous_token != token:
                            raise ValueError('Workspace changed while choosing a folder. Reload and try again.')
                        if target is None:
                            return self.send(200, encode({'result': {'cancelled': True}}))
                        action = 'workspace-open' if any((target / name).is_file() for name in ('state.json', 'workspace.sqlite3')) else 'workspace-create'
                        return self.mutate(action, {'path': str(target)})
                finally:
                    picker.release()
            except CompanyBlocked as exc:
                return self.send(409, encode({'error': str(exc), 'code': exc.code,
                                       **({'job_id': exc.job_id} if exc.job_id else {})}))
            except ResearchIncomplete as exc:
                return self.send(409, encode({'error': str(exc), 'code': 'company_research_incomplete', 'result': exc.result}))
            except (ValueError, KeyError, TypeError, OverflowError, OSError) as exc:
                return self.send(400, encode({'error': str(exc)}))
            except Exception:
                return self.send(500, encode({'error': 'Operation failed; no remote response or credentials logged'}))

        def check_run(self):
            if service.delivery and service.delivery.busy:
                raise ValueError('Finish or cancel Apply For Me before switching workspaces')
            if service.agent_execution and service.agent_execution.busy:
                raise ValueError('Finish or stop the connected application before switching workspaces')
            if service.worker and service.worker.is_alive():
                raise ValueError('Wait for or cancel the active run before switching workspaces')

        def mutate(self, action, data):
            nonlocal service, token, browser
            if action == 'rank' and self.overview_requested():
                return self.compressed(browser.rank(data))
            if service.w.database and action in ('job-description', 'application-file-check'):
                return self.send(200, compact({'result': browser.detail(action, data)}))
            if action == 'file':
                with service.w.lock:
                    app = (service.w.database.record('applications', data.get('id')) if service.w.database else
                           next((item for item in service.w.read()['applications'] if item['id'] == data.get('id')), None))
                if not app:
                    raise ValueError('Application version not found')
                f = packages.path_for(service.w.path, app, data.get('name', ''))
                return self.send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or 'application/octet-stream',
                                 headers={'Content-Disposition': "inline; filename*=UTF-8''" + quote(f.name, safe='')})
            if action in ('workspace-open', 'workspace-create'):
                self.check_run()
                target = Path(data['path']).expanduser().resolve()
                next_token = secrets.token_urlsafe(32)
                if target == service.w.path:
                    configure(target, {'setup_complete': True})
                    remember(target)
                    token = next_token
                else:
                    creating = action == 'workspace-create'
                    if creating and not can_create_workspace(target):
                        raise ValueError('This folder has files but no career workspace. Choose an existing workspace, an empty folder, or a new Git repository.')
                    replacement = Workspace(target, create=creating, sqlite=True)
                    try:
                        if replacement.read()['schema'] != 2:
                            raise ValueError('Migrate this older workspace using the CLI before opening it')
                        configure(target, {'setup_complete': True})
                        next_service = Service(replacement)
                        if service.delivery:
                            service.delivery.close()
                            service.delivery = None
                        remember(target)
                    except Exception:
                        replacement.close()
                        raise
                    previous = service.w
                    if service.agent_execution:
                        service.agent_execution.close()
                    if service.discovery:
                        service.discovery.close()
                    service = next_service
                    self.server.active_service = service
                    token = next_token
                    previous.close()
                browser = BrowserView(service)
                result = {'path': str(target), 'reload': True}
            else:
                if action == 'research-handoff':
                    from .application_context import research_handoff

                    if not service.w.database:
                        raise ValueError('This operation requires a local SQLite workspace')
                    result = research_handoff(service, data, api_origin=self.access_origin())
                else:
                    result = service.action(action, data)
                if action in ('self-application-start', 'company-submission-continue') and result['status'] == 'handed_off':
                    attempt_id = result['id']
                    result = {**result, 'continue_url': f'/api/application-site/{attempt_id}/{application_site_proof(attempt_id)}'}
            return self.send(200, compact({'result': result}))

    class Server(ThreadingHTTPServer):
        # Older Python releases default to five pending connections. A modern
        # exported page can request more chunks at once, resetting connections
        # before a handler accepts them. Keep room for a browser's asset burst.
        request_queue_size = 64
        # Development reload must drain accepted mutations before closing data.
        daemon_threads = not bool(frontend_origin)
        active_service = service

        def server_bind(self):
            # HTTPServer resolves a display name through reverse DNS. This
            # loopback-only app already knows its host; offline or slow DNS
            # must not hold up startup before signal handlers are installed.
            TCPServer.server_bind(self)
            self.server_name, self.server_port = self.server_address[:2]

        def server_close(self):
            if frontend_origin:
                super().server_close()
                if service.worker:
                    service.worker.join()
                if service.delivery and service.delivery.thread:
                    service.delivery.commands.join()
            if service.delivery:
                service.delivery.close()
            if service.agent_execution:
                service.agent_execution.close()
            if service.discovery:
                service.discovery.close()
            if not frontend_origin:
                super().server_close()
            if self.active_service.w is not service.w:
                self.active_service.w.close()
            service.w.close()
    return Server(('127.0.0.1', port), Handler)
