"""Exercise Caddy's external HTTPS redirect without binding privileged host ports."""

import http.client
from pathlib import Path
import shutil
import socket
import subprocess
import time
from uuid import uuid4

import pytest


CADDYFILE = Path(__file__).resolve().parents[2] / "Caddyfile"


@pytest.mark.parametrize("https_port", [None, "443"])
def test_http_redirect_preserves_host_path_and_query(https_port):
    if not shutil.which("docker") or subprocess.run(["docker", "info"], capture_output=True).returncode:
        pytest.skip("Docker is unavailable for the Caddy integration test")

    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        http_port = listener.getsockname()[1]

    container = f"ft_caddy_redirect_{uuid4().hex[:12]}"
    command = [
        "docker", "run", "--rm", "-d", "--name", container,
        "-p", f"127.0.0.1:{http_port}:80",
        "-v", f"{CADDYFILE}:/etc/caddy/Caddyfile:ro",
        "--tmpfs", "/data", "--tmpfs", "/config",
    ]
    if https_port is not None:
        command.extend(["-e", f"HTTPS_PORT={https_port}"])
    command.append("caddy:2-alpine")

    try:
        started = subprocess.run(command, capture_output=True, text=True)
        assert started.returncode == 0, started.stderr

        for hostname in ("myplaylist.localhost", "localhost", "127.0.0.1"):
            path = "/some/path?code=one%2Ftwo&state=three%2Bfour"
            deadline = time.monotonic() + 10
            while True:
                try:
                    connection = http.client.HTTPConnection("127.0.0.1", http_port, timeout=2)
                    connection.request("GET", path, headers={"Host": f"{hostname}:{http_port}"})
                    response = connection.getresponse()
                    location = response.getheader("Location")
                    response.read()
                    connection.close()
                    break
                except (ConnectionError, OSError):
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(0.1)

            assert response.status == 308
            assert location == f"https://{hostname}:{https_port or '8443'}{path}"
    finally:
        subprocess.run(["docker", "rm", "-f", container], capture_output=True)
