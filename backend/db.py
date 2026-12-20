import json
import subprocess
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from .intake import PROFILES

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".local"
PG = ROOT / "node_modules/@embedded-postgres/windows-x64/native/bin"
PORT = 56743
PROFILE = PROFILES["MR"]


def connect():
    return psycopg.connect(
        host="127.0.0.1",
        port=PORT,
        dbname="postgres",
        user="rentalops",
        password=(LOCAL / "pg-password").read_text().strip(),
        connect_timeout=3,
        row_factory=dict_row,
    )


def setup():
    import secrets

    LOCAL.mkdir(exist_ok=True)
    cluster = LOCAL / "pg"
    if not (cluster / "PG_VERSION").exists():
        key = LOCAL / "pg-password"
        key.write_text(secrets.token_hex(24))
        subprocess.run(
            [
                PG / "initdb.exe",
                "-D",
                cluster,
                "-U",
                "rentalops",
                "-A",
                "scram-sha-256",
                "--pwfile",
                key,
                "--locale=C",
                "-E",
                "UTF8",
            ],
            check=True,
        )
    ctl = [PG / "pg_ctl.exe", "-D", cluster]
    if subprocess.run(
        [*ctl, "status"], check=False, stdout=subprocess.DEVNULL
    ).returncode:
        subprocess.run(
            [*ctl, "-l", LOCAL / "pg.log", "-o", f"-p {PORT} -h 127.0.0.1", "start"],
            check=True,
        )
    with connect() as db:
        for file in [
            *sorted((ROOT / "supabase/migrations").glob("*.sql")),
            ROOT / "supabase/seed.sql",
        ]:
            db.execute(file.read_text(encoding="utf8"))
        print(db.execute("select count(*) as listings from rentalops.homes").fetchone())


def search(db, filters):
    conditions = ["available"]
    for field, op in {
        "rent": "<=",
        "area": "=",
        "pets": "=",
        "parking": "=",
        "beds": "=",
    }.items():
        if field in filters:
            conditions.append(f"{field} {op} %({field})s")
    return db.execute(
        "select * from rentalops.homes where "
        + " and ".join(conditions)
        + " order by id",
        filters,
    ).fetchall()


def sheet_register(db, home_id, contact="MR"):
    db.execute("lock table rentalops.leads in share row exclusive mode")
    rows = db.execute("select reference from rentalops.leads").fetchall()
    payload = {
        "rows": [[r["reference"]] for r in rows],
        "input": dict(
            **PROFILES[contact], contact=contact, home_id=home_id, secret="local"
        ),
    }
    process = subprocess.run(
        ["node", ROOT / "integrations/local-sheet.cjs"],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        check=True,
        timeout=5,
    )
    receipt = json.loads(process.stdout)
    result = receipt["result"]
    if not result["existing"]:
        db.execute(
            "insert into rentalops.leads(reference,home_id,tenant,email) values (%s,%s,%s,%s)",
            receipt["appended"],
        )
    return result


if __name__ == "__main__":
    setup()
