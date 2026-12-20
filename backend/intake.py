"""Only named fictional contacts may enter the local pipeline."""

from psycopg.types.json import Jsonb

NAMES = [
    "Mia Reyes",
    "Jon Lim",
    "Lara Flores",
    "Ana Tan",
    "Nico Cruz",
    "Kira Ong",
    "Rafi Yu",
    "Bea Torres",
    "Eli Garcia",
    "Isa Dizon",
    "Kai Lee",
    "Theo Sy",
]
PROFILES = {
    "".join(word[0] for word in name.split()): {
        "tenant": name,
        "email": name.lower().replace(" ", ".") + "@example.com",
    }
    for name in NAMES
}


def enqueue(db, ref, kind, *, dedup=None, simulate=False):
    db.execute(
        """insert into lf.jobs(reference,kind,dedup,simulate) values (%s,%s,%s,%s)
                 on conflict(dedup) do nothing""",
        (ref, kind, dedup, simulate),
    )


def record(db, ref, message):
    db.execute(
        "insert into lf.activity(reference,message) values(%s,%s)", (ref, message)
    )


def capture(db, ref, filters, request):
    db.execute(
        "insert into lf.cases(reference,preferences,request) values(%s,%s,%s)",
        (ref, Jsonb(filters), request),
    )
    enqueue(db, ref, "intake")
    record(db, ref, "Interest confirmed in RentalOps")
