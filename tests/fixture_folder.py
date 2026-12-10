"""A temporary folder for fixture servers, deleted when a test runner stops them."""
from contextlib import contextmanager
import os
import shutil
import signal
import tempfile


@contextmanager
def fixture_folder(prefix):
    with tempfile.TemporaryDirectory(prefix=prefix) as folder:
        def stop(*_):
            # Exit at once: closing the workspace while requests still run can crash Python.
            # A running request can also add a file during the first pass, so repeat it.
            for _ in range(5):
                shutil.rmtree(folder, ignore_errors=True)
            os._exit(0)

        signal.signal(signal.SIGTERM, stop)
        yield folder
