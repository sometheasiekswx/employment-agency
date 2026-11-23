"""String Web Access for public discovery. Codex retains its own OAuth credentials."""

from contextlib import closing
from datetime import datetime, timedelta, timezone
from email.message import Message
import json
import re
import shutil
import subprocess
import tempfile
import threading
from time import monotonic

from . import sources
from .codex_runtime import CodexError, Protocol


FETCH_URL = 'https://request.usestring.ai/v1/fetch'
SIGN_IN_URL = 'https://mcp.usestring.ai?login'
TRIAL_USD = 5
AUTH_CHECK_SECONDS = 8


class FreeAllowanceExhausted(sources.SourceError):
    """A provider billing result, distinct from an error returned by the target site."""


def codex_string(directory, deadline):
    binary = shutil.which('codex')
    if not binary:
        return None
    try:
        result = subprocess.run([binary, 'mcp', 'list', '--json'], cwd=directory, capture_output=True,
                                check=True, timeout=min(5, sources.remaining(deadline)))
        servers = json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        return None
    if not isinstance(servers, list) or not all(isinstance(s, dict) and isinstance(s.get('name'), str)
                                                and isinstance(s.get('transport'), dict) for s in servers):
        return None
    entry = next((s for s in servers if s['name'] == 'string' and s.get('enabled')), {})
    if entry.get('auth_status') != 'o_auth' or entry.get('transport', {}).get('url') != SIGN_IN_URL:
        return None
    args = [binary, '--disable', 'apps', '--disable', 'plugins', '-c', 'project_doc_max_bytes=0']
    for server in servers:
        if server['name'] != 'string' and server.get('enabled'):
            name = server['name']
            if not re.fullmatch(r'[A-Za-z0-9_-]+', name):
                return None
            # App-server also loads these overrides before the user's transport table is available.
            kind = server.get('transport', {}).get('type')
            if kind not in ('stdio', 'streamable_http'):
                return None
            transport = 'command="false"' if kind == 'stdio' else 'url="https://disabled.invalid"'
            args.extend(['-c', f'mcp_servers.{name}={{enabled=false,{transport}}}'])
    return [*args, '-c', f'mcp_servers.string.url={json.dumps(SIGN_IN_URL)}',
            'app-server', '--listen', 'stdio://']


def trial_balance(balance):
    """Accept only an explicitly identified, unmixed free trial."""
    if not isinstance(balance, dict):
        return None
    # String can report an aggregate of purchased funds and the trial in the same USD balance.
    if balance.get('currency') != 'USD' or balance.get('fundingSource') not in ('trial', 'free_trial'):
        return None
    top_up = balance.get('autoTopUp')
    if not isinstance(top_up, dict) or top_up.get('enabled') is not False:
        return None
    funded, remaining = balance.get('balance'), balance.get('remaining')
    if type(funded) not in (int, float) or funded != TRIAL_USD:
        return None
    if type(remaining) in (int, float) and 0 <= remaining <= funded:
        return remaining
    return None


def signed_fetch(command, directory, url, render, deadline, cancelled):
    try:
        process = subprocess.Popen(command, cwd=directory, stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    except OSError:
        return None
    with closing(Protocol(process)) as rpc:
        def request(method, params, until=deadline):
            return rpc.request(method, params, timeout=sources.remaining(until), stop=cancelled.is_set)

        auth_deadline = min(deadline, monotonic() + AUTH_CHECK_SECONDS)
        try:
            rpc.initialize(timeout=sources.remaining(auth_deadline), stop=cancelled.is_set)
            thread = request('thread/start', {'cwd': directory, 'ephemeral': True, 'sandbox': 'read-only',
                                              'approvalPolicy': 'never', 'runtimeWorkspaceRoots': [directory]},
                             auth_deadline).get('thread')
            if not isinstance(thread, dict) or not thread.get('id') or thread.get('ephemeral') is not True:
                return None
            params = {'threadId': thread['id'], 'server': 'string'}
            status = request('mcpServerStatus/list', {'threadId': thread['id'], 'serverName': 'string'}, auth_deadline)
            servers = status.get('data')
            if not isinstance(servers, list):
                return None
            server = next((s for s in servers if isinstance(s, dict) and s.get('name') == 'string'), {})
            if (server.get('httpOrigin') != 'https://mcp.usestring.ai' or server.get('authStatus') != 'oAuth'
                    or 'web_access_balance' not in server.get('tools', {})):
                return None
            balance = request('mcpServer/tool/call', {**params, 'tool': 'web_access_balance', 'arguments': {}},
                              auth_deadline)
        except (CodexError, TimeoutError):
            # The funding source could not be verified. No metered tool call has been made.
            return None
        amount = trial_balance(balance.get('structuredContent')) if not balance.get('isError') else None
        if amount is None:
            return None
        if amount == 0:
            raise FreeAllowanceExhausted('The signed-in String trial balance is exhausted')
        result = request('mcpServer/tool/call', {**params, 'tool': 'web_access_fetch',
                         'arguments': {'url': url, 'format': 'json', 'executeJS': render}})
        if result.get('isError'):
            # A destination can also return HTTP 402. Only a provider balance check can confirm exhaustion.
            balance = request('mcpServer/tool/call', {**params, 'tool': 'web_access_balance', 'arguments': {}})
            if not balance.get('isError') and trial_balance(balance.get('structuredContent')) == 0:
                raise FreeAllowanceExhausted('The signed-in String trial balance is exhausted')
            raise sources.SourceError('String could not fetch the page with the signed-in account')
        page = result.get('structuredContent')
        if not isinstance(page, dict):
            raise sources.SourceError('String returned an unreadable page response')
        return page


class StringAccess:
    def __init__(self, cancelled, cache):
        self.cancelled = cancelled
        self.cache = cache
        self.lock = threading.Lock()
        self.checked_login = False
        self.command = None

    def fetch(self, url, *, render, deadline):
        with tempfile.TemporaryDirectory(prefix='ea-string-') as directory:
            with self.lock:
                if not self.checked_login:
                    self.command = codex_string(directory, deadline)
                    self.checked_login = True
                command = self.command
            if command:
                try:
                    data = signed_fetch(command, directory, url, render, deadline, self.cancelled)
                except (OSError, CodexError) as exc:
                    raise sources.SourceError('The signed-in String connection failed') from exc
                if data is not None:
                    return 'string-signed-in', self.response(data, 'body')
                # Funding could not be verified. Use keyless for the remaining pages of this run.
                with self.lock:
                    self.command = None

        if self.cancelled.is_set():
            raise sources.SourceError('Search was stopped')
        if self.cache.blocked_until('string-keyless'):
            raise FreeAllowanceExhausted('String’s keyless daily allowance is exhausted')
        response = sources.request(FETCH_URL, deadline=deadline, read_statuses=(429,),
                                   headers={'Content-Type': 'application/json'},
                                   data=json.dumps({'url': url, 'format': 'json', 'executeJS': render}).encode())
        if response.status == 429:
            try:
                error = json.loads(response.body)
            except ValueError:
                error = {}
            if isinstance(error, dict) and error.get('error') == 'Keyless limit reached':
                now = datetime.now(timezone.utc)
                reset = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
                self.cache.defer('string-keyless', (reset - now).total_seconds())
                raise FreeAllowanceExhausted('String’s keyless daily allowance is exhausted')
            raise sources.SourceError('String temporarily rate-limited the request', status=429)
        return 'string-keyless', self.response(json.loads(response.body), 'data')

    @staticmethod
    def response(data, body_field):
        if not isinstance(data, dict) or type(data.get('statusCode')) is not int:
            raise sources.SourceError('String returned an unreadable page response')
        status = data['statusCode']
        if status != 200:
            raise sources.SourceError(f'The destination returned HTTP {status} through String', status=status)
        if not isinstance(data.get('headers'), dict):
            raise sources.SourceError('String returned an unreadable page response')
        headers = Message()
        for name, values in data['headers'].items():
            if name.lower() == 'content-type' and isinstance(values, list) and values and isinstance(values[0], str):
                headers['Content-Type'] = values[0]
        if headers.get_content_type() == 'application/pdf':
            return b'', data.get('finalUrl'), headers
        body = data.get(body_field)
        if not isinstance(body, str):
            raise sources.SourceError('String returned an unreadable page response')
        # String has already decoded the original bytes to Unicode.
        if headers.get_content_type().startswith('text/') or headers.get_content_type().endswith('xml'):
            headers.set_param('charset', 'utf-8')
        return body.encode('utf-8'), data.get('finalUrl'), headers
