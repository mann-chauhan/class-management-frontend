#!/usr/bin/env python3
"""Guarded original-development startup with a schema-matched backend fallback."""

import getpass
import hashlib
import json
import os
import pathlib
import re
import signal
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request


ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = pathlib.Path.home() / "Library/Application Support/CampusEdgePro/student-quick-access-original"
LAUNCHER = STATE / "launch-feature-enabled.py"
APPROVAL = "I_APPROVE_ORIGINAL_QUICK_ACCESS_ACTIVATION"
API = "http://127.0.0.1:8080/api/v1"
FRONTEND = "http://localhost:4200"
REDIS_SERVICE = "CampusEdgePro.StudentQuickAccessOriginal"
RELEASE = STATE / "releases/phase9ab-20261208T114917Z"
owned = []
frontend_pid = None


def require(condition, code):
    if not condition:
        raise RuntimeError(code)


def command(args, **kwargs):
    return subprocess.run(args, capture_output=True, text=True, **kwargs)


def verify_release_frontend():
    manifest = json.loads((RELEASE / "manifest.json").read_text())
    require(manifest.get("format") == "cms-v92-v93-coordinated-build-v1", "RELEASE_MANIFEST_INVALID")
    paths = []
    for name in ("src", "public", "angular.json", "package.json", "package-lock.json",
                 "tsconfig.json", "tsconfig.app.json", "scripts/start-cms.py",
                 "scripts/start-cms.sh", "worker.ts", "wrangler.jsonc"):
        path = ROOT / name
        paths.extend(p for p in path.rglob("*") if p.is_file()) if path.is_dir() else paths.append(path)
    digest = hashlib.sha256()
    for path in sorted(paths, key=lambda p: p.relative_to(ROOT).as_posix()):
        require(path.is_file() and not path.is_symlink(), "FRONTEND_SOURCE_UNSAFE")
        name = path.relative_to(ROOT).as_posix().encode()
        data = path.read_bytes()
        digest.update(len(name).to_bytes(8, "big") + name + len(data).to_bytes(8, "big") + data)
    require(digest.hexdigest() == manifest["frontend"]["source_sha256"], "FRONTEND_SOURCE_CHANGED_SINCE_RELEASE_BUILD")
    for item in manifest["frontend"]["files"]:
        path = RELEASE / "frontend-browser" / item["path"]
        require(path.is_file() and not path.is_symlink()
                and hashlib.sha256(path.read_bytes()).hexdigest() == item["sha256"],
                "FRONTEND_RELEASE_ARTIFACT_CHANGED")
    print("CMS_START|RELEASE_FRONTEND|PASS|source=matched|production_bundle=verified")


def listeners(port):
    result = command(["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-t"])
    require(result.returncode in (0, 1) and not result.stderr.strip(), "LISTENER_INSPECTION_FAILED")
    if result.returncode == 1:
        require(not result.stdout.strip(), "LISTENER_INSPECTION_FAILED")
        return []
    pids = [int(value) for value in result.stdout.split()]
    require(bool(pids), "LISTENER_INSPECTION_FAILED")
    return sorted(set(pids))


def process_field(pid, field):
    result = command(["ps", "-p", str(pid), "-o", f"{field}="])
    require(result.returncode == 0 and result.stdout.strip(), "PROCESS_INSPECTION_FAILED")
    return result.stdout.strip()


def verify_redis(start_if_missing=True):
    pids = listeners(6381)
    if not pids:
        require(start_if_missing, "REDIS_NOT_RUNNING")
        pid_file = STATE / "redis.pid"
        if pid_file.exists() or pid_file.is_symlink():
            info = pid_file.lstat()
            require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid(), "REDIS_PID_FILE_UNSAFE")
            recorded = pid_file.read_text().strip()
            require(re.fullmatch(r"[1-9][0-9]{0,8}", recorded) is not None, "REDIS_PID_FILE_INVALID")
            prior = command(["ps", "-p", recorded, "-o", "command="])
            require(prior.returncode == 1 or
                    (prior.returncode == 0 and "redis-server" not in prior.stdout),
                    "REDIS_PROCESS_REQUIRES_REVIEW")
            # A prior macOS boot may leave a PID file whose PID is now absent
            # or belongs to an unrelated process. Never signal that process.
            pid_file.unlink()
        require((STATE / "redis.conf").is_file(), "REDIS_CONFIG_MISSING")
        started = command(["redis-server", str(STATE / "redis.conf")])
        require(started.returncode == 0, "REDIS_START_FAILED")
        for _ in range(40):
            pids = listeners(6381)
            if pids:
                break
            time.sleep(0.25)
    require(len(pids) == 1, "REDIS_LISTENER_CONFLICT")
    pid = pids[0]
    require((STATE / "redis.pid").read_text().strip() == str(pid), "REDIS_PID_MISMATCH")
    require(process_field(pid, "user") == getpass.getuser(), "REDIS_OWNER_MISMATCH")
    title = process_field(pid, "command")
    require(title == "redis-server 127.0.0.1:6381", "REDIS_PROCESS_MISMATCH")
    cwd = command(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"])
    require(cwd.returncode == 0 and f"n{STATE.resolve()}" in cwd.stdout.splitlines(), "REDIS_DIRECTORY_MISMATCH")
    address = command(["lsof", "-nP", "-a", "-p", str(pid), "-iTCP:6381", "-sTCP:LISTEN", "-Fn"])
    require(address.returncode == 0 and "n127.0.0.1:6381" in address.stdout.splitlines(), "REDIS_ADDRESS_MISMATCH")
    key = command(["security", "find-generic-password", "-a", "STUDENT_ACCESS_REDIS_PASSWORD", "-s", REDIS_SERVICE, "-w"])
    require(key.returncode == 0 and bool(key.stdout.strip()), "REDIS_KEYCHAIN_ITEM_UNAVAILABLE")
    env = os.environ.copy()
    env["REDISCLI_AUTH"] = key.stdout.rstrip("\n")
    ping = command(["redis-cli", "--tls", "--cacert", str(STATE / "redis-ca.crt"),
                    "--user", "original_quick_access", "-h", "127.0.0.1", "-p", "6381", "-e", "PING"], env=env)
    require(ping.returncode == 0 and ping.stdout.strip() == "PONG", "REDIS_TLS_ACL_NOT_READY")
    print("CMS_START|REDIS|PASS|target=127.0.0.1:6381|tls=verified|acl=verified")


def request(url, body=None, token=None):
    headers = {"Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url, data=body, headers=headers, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=5) as response:
        return response.status, response.read(1024 * 1024)


def wait_for_backend(process):
    for _ in range(120):
        require(process.poll() is None, "BACKEND_LAUNCHER_EXITED")
        pids = listeners(8080)
        if len(pids) == 1:
            try:
                status, _ = request(API + "/health")
                if status == 200:
                    require(process_is_descendant(pids[0], process.pid), "UNRELATED_BACKEND_LISTENER")
                    print("CMS_START|BACKEND_HEALTH|PASS|http=200|target=127.0.0.1:8080")
                    return
            except (urllib.error.URLError, TimeoutError):
                pass
        require(len(pids) <= 1, "BACKEND_LISTENER_CONFLICT")
        time.sleep(0.5)
    raise RuntimeError("BACKEND_START_TIMEOUT")


def process_is_descendant(pid, parent):
    seen = set()
    while pid not in seen and pid > 1:
        if pid == parent:
            return True
        seen.add(pid)
        pid = int(process_field(pid, "ppid"))
    return False


def verify_running_backend():
    pids = listeners(8080)
    require(len(pids) == 1, "BACKEND_LISTENER_CONFLICT")
    pid = pids[0]
    current = pid
    protected_parent = False
    seen = set()
    while current > 1 and current not in seen:
        seen.add(current)
        parent = int(process_field(current, "ppid"))
        if parent <= 1:
            break
        title = process_field(parent, "command")
        if str(LAUNCHER) in title and "--activate" in title:
            protected_parent = True
            break
        current = parent
    require(protected_parent, "BACKEND_NOT_FROM_PROTECTED_LAUNCHER")
    process = command(["ps", "eww", "-p", str(pid), "-o", "command="])
    require(process.returncode == 0, "BACKEND_ENVIRONMENT_INSPECTION_FAILED")
    # Parse in memory only: ps eww can contain secrets, so never print its output.
    required = {"STUDENT_ACCESS_ENABLED": "true", "SPRING_PROFILES_ACTIVE": "dev",
                "DB_URL": "jdbc:postgresql://127.0.0.1:5432/class_management_db",
                "DB_USERNAME": "cms_original_app", "SPRING_FLYWAY_ENABLED": "false",
                "SERVER_ADDRESS": "127.0.0.1", "SERVER_PORT": "8080"}
    for name, value in required.items():
        match = re.search(r"(?:^|\s)" + name + r"=([^\s]+)", process.stdout)
        require(match is not None and match.group(1) == value, "BACKEND_RUNTIME_CONFIGURATION_MISMATCH")
    status, _ = request(API + "/health")
    require(status == 200, "BACKEND_HEALTH_FAILED")
    print("CMS_START|BACKEND_RUNTIME|PASS|protected_launcher=true|feature=true|role=cms_original_app")


def verify_availability():
    # Login is an ordinary authenticated API operation and may create an AuthSession.
    email = getpass.getpass("Existing Admin email (hidden): ").strip()
    password = getpass.getpass("Existing Admin password (hidden): ")
    require(bool(email) and bool(password), "ADMIN_CREDENTIALS_REQUIRED")
    body = json.dumps({"email": email, "password": password}).encode()
    del password
    try:
        status, raw = request(API + "/auth/login", body=body)
        require(status == 200, "ADMIN_LOGIN_FAILED")
        login = json.loads(raw)
        token = login.get("data", {}).get("accessToken")
        require(isinstance(token, str) and bool(token), "ADMIN_LOGIN_RESPONSE_INVALID")
        status, raw = request(API + "/students/creation-availability", token=token)
        require(status == 200, "AVAILABILITY_REQUEST_FAILED")
        available = json.loads(raw).get("data", {}).get("available")
        require(available is True, "STUDENT_CREATION_UNAVAILABLE")
    except (urllib.error.URLError, ValueError, KeyError, TypeError):
        raise RuntimeError("AUTHENTICATED_AVAILABILITY_CHECK_FAILED") from None
    print("CMS_START|STUDENT_CREATION_AVAILABILITY|PASS|available=true|secrets=not_printed")


def verify_frontend():
    global frontend_pid
    pids = listeners(4200)
    if not pids:
        process = subprocess.Popen(["npm", "start", "--", "--configuration", "development",
                                    "--host", "localhost", "--port", "4200"], cwd=ROOT,
                                   start_new_session=True)
        owned.append(process)
    else:
        require(len(pids) == 1, "FRONTEND_LISTENER_CONFLICT")
        require(process_field(pids[0], "user") == getpass.getuser(), "FRONTEND_OWNER_MISMATCH")
        frontend_command = process_field(pids[0], "command")
        require(frontend_command.startswith("ng serve ")
                and "--port 4200" in frontend_command
                and "(class-management-frontend)" in frontend_command,
                "FRONTEND_PROCESS_MISMATCH")
        cwd = command(["lsof", "-a", "-p", str(pids[0]), "-d", "cwd", "-Fn"])
        require(cwd.returncode == 0 and f"n{ROOT}" in cwd.stdout.splitlines(), "FRONTEND_DIRECTORY_MISMATCH")
    for _ in range(100):
        try:
            status, main = request(FRONTEND + "/main.js")
            if status == 200:
                chunks = set(re.findall(rb"chunk-[A-Z0-9]+\.js", main))
                require(bool(chunks), "FRONTEND_BUNDLE_INVALID")
                content = b"".join(request(FRONTEND + "/" + chunk.decode())[1] for chunk in chunks)
                require(b"http://127.0.0.1:8080/api/v1" in content
                        and b"http://localhost:8080/api/v1" not in content, "FRONTEND_API_TARGET_MISMATCH")
                frontend_pid = listeners(4200)[0]
                print("CMS_START|FRONTEND|PASS|target=localhost:4200|api=127.0.0.1:8080")
                return
        except (urllib.error.URLError, TimeoutError):
            pass
        require(all(p.poll() is None for p in owned), "OWNED_PROCESS_EXITED")
        time.sleep(0.5)
    raise RuntimeError("FRONTEND_START_TIMEOUT")


def stop_owned():
    for process in reversed(owned):
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                continue
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                # Leave any stalled process for explicit operator review.
                print("CMS_START|STOP|BLOCKED|reason=OWNED_PROCESS_DID_NOT_EXIT")


def interrupt_startup(_signal, _frame):
    raise KeyboardInterrupt


def main():
    activation = sys.argv[1:] == ["--activate", "--approve", APPROVAL]
    verify_only = sys.argv[1:] == ["--verify-only", "--approve", APPROVAL]
    require(activation or verify_only, "EXPLICIT_ACTIVATION_APPROVAL_REQUIRED")
    require(LAUNCHER.is_file(), "PROTECTED_LAUNCHER_MISSING")
    if activation:
        require(not listeners(8080), "PORT_8080_OCCUPIED_NO_PROCESS_STOPPED")
    verify_redis(start_if_missing=activation)
    preflight = command([sys.executable, str(LAUNCHER), "--check-only"])
    schema_match = re.search(
        r"ORIGINAL_QUICK_ACCESS\|READY\|mode=check-only\|db=class_management_db\|version=(91|93)\|",
        preflight.stdout,
    )
    require(preflight.returncode == 0 and schema_match is not None,
            "ORIGINAL_BACKEND_PREFLIGHT_FAILED")
    schema_version = schema_match.group(1)
    print(f"CMS_START|DATABASE_AND_GATE_PREFLIGHT|PASS|target=class_management_db|version={schema_version}")
    if schema_version == "93":
        verify_release_frontend()
    if verify_only:
        verify_running_backend()
        verify_availability()
        verify_frontend()
        print("CMS_START|READY|mode=verify-only|backend=8080|frontend=4200|quick_access=true")
        return
    backend = subprocess.Popen([sys.executable, str(LAUNCHER), "--activate", "--approve", APPROVAL],
                               start_new_session=True)
    owned.append(backend)
    wait_for_backend(backend)
    verify_running_backend()
    verify_availability()
    verify_frontend()
    print("CMS_START|READY|backend=8080|frontend=4200|quick_access=true|migrations=false")
    while all(process.poll() is None for process in owned):
        require(listeners(4200) == [frontend_pid], "FRONTEND_LISTENER_CHANGED")
        time.sleep(1)
    raise RuntimeError("OWNED_PROCESS_EXITED")


if __name__ == "__main__":
    for name in ("SIGINT", "SIGTERM", "SIGHUP"):
        signal.signal(getattr(signal, name), interrupt_startup)
    try:
        main()
    except KeyboardInterrupt:
        print("CMS_START|STOPPED|reason=OPERATOR_INTERRUPT")
        sys.exit(130)
    except RuntimeError as error:
        print(f"CMS_START|FAIL|reason={error}|secrets=not_printed", file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("CMS_START|FAIL|reason=UNEXPECTED_STARTUP_ERROR|secrets=not_printed", file=sys.stderr)
        sys.exit(1)
    finally:
        stop_owned()
