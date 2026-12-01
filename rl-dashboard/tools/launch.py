"""Open or reuse the local companion, reset session to onboarding, and open the browser."""
import json
import subprocess
import sys
import time
import urllib.request
import webbrowser
from .collect import ROOT, STATE

URL = 'http://127.0.0.1:8770'


def ready():
    try:
        with urllib.request.urlopen(URL + '/api/status', timeout=2) as response:
            return json.load(response).get('app') == 'rl-performance-studio'
    except (OSError, ValueError):
        return False


def main():
    if not ready():
        STATE.mkdir(exist_ok=True)
        with (STATE / 'companion.log').open('a', encoding='utf-8') as log:
            process = subprocess.Popen(
                [sys.executable, str(ROOT / 'server.py')],
                cwd=ROOT,
                stdout=log,
                stderr=log,
                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
            )
        for _ in range(40):
            if ready():
                break
            if process.poll() is not None:
                raise RuntimeError('Companion failed to start. See .runtime/companion.log.')
            time.sleep(.25)
        else:
            raise RuntimeError('Companion did not start. See .runtime/companion.log.')
    else:
        req = urllib.request.Request(
            URL + '/api/session/reset',
            data=b'{}',
            headers={'Content-Type': 'application/json', 'Origin': URL},
            method='POST',
        )
        with urllib.request.urlopen(req, timeout=10):
            pass
    with urllib.request.urlopen(URL + '/api/refresh', timeout=30) as response:
        snapshot = json.load(response)
    print('Ready: opening Epic onboarding in your browser.')
    webbrowser.open(URL + '/?v=' + snapshot.get('ui_version', str(time.time_ns())))


if __name__ == '__main__':
    main()
