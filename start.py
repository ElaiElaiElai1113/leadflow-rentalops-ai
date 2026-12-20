"""Start the loopback-only RentalOps demo from the project root."""

import subprocess
import threading
import time
from urllib.request import urlopen

import uvicorn

from backend import db
from backend.flows import worker
from model_setup import model_hash, valid


def start_model():
    model = db.LOCAL / "qwen.gguf"
    if not valid(model, model_hash):
        raise RuntimeError("Run model_setup.py before starting the local demo.")
    with (db.LOCAL / "model.log").open("wb") as log:
        server = subprocess.Popen(
            [
                db.LOCAL / "llama/llama-server.exe",
                "-m",
                model,
                "--host",
                "127.0.0.1",
                "--port",
                "8194",
                "-c",
                "4096",
                "-t",
                "6",
                "-np",
                "1",
                "--no-webui",
                "--no-warmup",
            ],
            stdout=log,
            stderr=subprocess.STDOUT,
        )
    for _ in range(80):
        time.sleep(0.25)
        if server.poll() is not None:
            raise RuntimeError("Model failed to start. Check .local/model.log.")
        try:
            with urlopen("http://127.0.0.1:8194/health", timeout=1) as res:
                if res.status == 200:
                    return server
        except OSError:
            pass
    server.terminate()
    raise RuntimeError("Model startup timeout.")


if __name__ == "__main__":
    db.setup()
    process = start_model()
    stop = threading.Event()
    thread = threading.Thread(target=worker, args=(stop,), daemon=True)
    thread.start()
    try:
        uvicorn.run("backend.main:app", host="127.0.0.1", port=8193, access_log=False)
    finally:
        stop.set()
        thread.join(timeout=3)
        process.terminate()
        subprocess.run(
            [db.PG / "pg_ctl.exe", "-D", db.LOCAL / "pg", "stop"], check=True
        )
