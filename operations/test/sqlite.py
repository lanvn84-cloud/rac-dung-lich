import json
import sqlite3
import sys

db = sqlite3.connect(sys.argv[1], isolation_level=None)
db.row_factory = sqlite3.Row
db.execute("PRAGMA foreign_keys=ON")
db.execute("PRAGMA busy_timeout=5000")
if sys.argv[1] != ":memory:":
    db.execute("PRAGMA journal_mode=WAL")
if not db.execute("SELECT 1 FROM sqlite_master WHERE name='companies'").fetchone():
    with open(sys.argv[2], encoding="utf8") as migration:
        db.executescript("BEGIN IMMEDIATE;\n" + migration.read() + "\nCOMMIT;")

for line in sys.stdin:
    request = json.loads(line)
    response = {"id":request["id"]}
    try:
        db.execute("BEGIN IMMEDIATE")
        results = []
        for sql, params in request["sql"]:
            cursor = db.execute(sql, params)
            rows = [dict(row) for row in cursor.fetchall()] if cursor.description else []
            changes = 0 if sql.lstrip().upper().startswith("SELECT") else db.execute("SELECT changes()").fetchone()[0]
            results.append({"results":rows, "meta":{"changes":changes}})
        db.execute("COMMIT")
        response["value"] = results
    except Exception as error:
        db.rollback()
        response["error"] = str(error)
    print(json.dumps(response), flush=True)
db.close()

