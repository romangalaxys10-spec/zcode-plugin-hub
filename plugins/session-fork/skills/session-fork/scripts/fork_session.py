#!/usr/bin/env python3
"""Fork a ZCode session: copy it and its message chain into a new session row.

Reads/writes the ZCode session store (~/.zcode/cli/db/db.sqlite).
Safety: automatic full backup (sqlite backup API) before every write, one
transaction, foreign_key_check after, --dry-run supported.
"""
import argparse, datetime, json, os, sqlite3, sys, uuid

DEFAULT_DB = os.path.expanduser("~/.zcode/cli/db/db.sqlite")
BACKUP_DIR = os.path.expanduser("~/.zcode/cli/db/backups")

def new_session_id():
    return "sess_" + str(uuid.uuid4())

def new_message_id():
    return "msg_fork_" + str(uuid.uuid4())

def new_part_id():
    return "prt_fork_" + str(uuid.uuid4())

def backup(db_path):
    os.makedirs(BACKUP_DIR, exist_ok=True)
    ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    dest = os.path.join(BACKUP_DIR, "pre-fork-%s.sqlite" % ts)
    src = sqlite3.connect(db_path)
    dst = sqlite3.connect(dest)
    src.backup(dst)
    dst.close(); src.close()
    return dest

def remap_ids(obj, id_map):
    """Walk a JSON structure, replacing any string that is a known old id."""
    if isinstance(obj, str):
        return id_map.get(obj, obj)
    if isinstance(obj, list):
        return [remap_ids(x, id_map) for x in obj]
    if isinstance(obj, dict):
        return {k: remap_ids(v, id_map) for k, v in obj.items()}
    return obj

def cmd_turns(a):
    con = sqlite3.connect(a.db)
    rows = con.execute(
        "select id, sequence, time_created, data from message "
        "where session_id=? order by coalesce(sequence, time_created)", (a.session,)).fetchall()
    if not rows:
        print("no messages for session %s" % a.session)
        return 2
    for mid, seq, ts, data in rows:
        try:
            d = json.loads(data)
        except json.JSONDecodeError:
            d = {}
        role = d.get("role", "?")
        text = ""
        parts = d.get("parts") or []
        for p in parts:
            if isinstance(p, dict) and p.get("type") == "text":
                text = (p.get("text") or "")[:90].replace("\n", " ")
                break
        print("%-4s %s  %-9s %s" % (seq if seq is not None else "-", mid[:28], role, text))
    con.close()
    return 0

def cmd_fork(a):
    if not os.path.exists(a.db):
        print("no session store at %s" % a.db, file=sys.stderr)
        return 2
    con = sqlite3.connect(a.db, timeout=15)
    con.row_factory = sqlite3.Row
    q = con.execute("pragma quick_check").fetchone()[0]
    if q != "ok":
        print("store integrity check failed: %s" % q, file=sys.stderr)
        return 2
    src = con.execute("select * from session where id=?", (a.session,)).fetchone()
    if not src:
        print("session %s not found" % a.session, file=sys.stderr)
        con.close()
        return 2
    msgs = con.execute(
        "select id, time_created, time_updated, data, sequence from message "
        "where session_id=? order by coalesce(sequence, time_created), id",
        (a.session,)).fetchall()
    if not msgs:
        print("session has no messages; nothing to fork", file=sys.stderr)
        con.close()
        return 2
    seqs = [m["sequence"] for m in msgs]
    max_seq = max((s for s in seqs if s is not None), default=None)
    upto = a.upto_seq if a.upto_seq is not None else max_seq
    if a.upto_seq is not None and a.upto_seq not in seqs:
        print("no message with sequence %s; use `turns` to list" % a.upto_seq, file=sys.stderr)
        con.close()
        return 2
    if a.upto_mid:
        chosen = [m for m in msgs if m["id"] == a.upto_mid]
        if not chosen:
            print("message %s not in this session" % a.upto_mid, file=sys.stderr)
            con.close()
            return 2
        upto = chosen[0]["sequence"]
    keep = []
    seen_upto = upto is None
    for m in msgs:
        keep.append(m)
        if upto is not None and m["sequence"] == upto:
            break
    if a.dry_run:
        print("DRY RUN: would copy %d messages into a new session forked from %s"
              % (len(keep), a.session))
        con.close()
        return 0
    dest = backup(a.db)
    new_sid = new_session_id()
    title = a.title or ((src["title"] or "session") + " (fork)")
    now = int(datetime.datetime.now().timestamp() * 1000)
    try:
        con.execute("begin immediate")
        con.execute(
            "insert into session (id, project_id, workspace_id, parent_id, slug, "
            "directory, path, title, version, task_type, title_source, "
            "time_created, time_updated) values (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (new_sid, src["project_id"], src["workspace_id"], a.session,
             new_sid, src["directory"], src["path"], title, src["version"],
             src["task_type"], "default", now, now))
        id_map = {}
        for m in keep:
            nid = new_message_id()
            id_map[m["id"]] = nid
            try:
                d = json.loads(m["data"])
                if isinstance(d, dict):
                    d["id"] = nid
                    if isinstance(d.get("parentID"), str):
                        d["parentID"] = id_map.get(d["parentID"], d["parentID"])
                    d["sessionID"] = new_sid
                data = json.dumps(d)
            except json.JSONDecodeError:
                data = m["data"]
            con.execute(
                "insert into message (id, session_id, time_created, time_updated, data, sequence) "
                "values (?,?,?,?,?,?)",
                (nid, new_sid, m["time_created"], m["time_updated"], data, m["sequence"]))
        parts_copied = 0
        for m in keep:
            for prow in con.execute(
                    "select id, time_created, time_updated, data, sequence from part "
                    "where message_id=?", (m["id"],)).fetchall():
                npid = new_part_id()
                pdata = prow["data"]
                try:
                    pd = json.loads(pdata)
                    pd = remap_ids(pd, id_map)
                    if isinstance(pd, dict):
                        pd["sessionID"] = new_sid
                    pdata = json.dumps(pd)
                except json.JSONDecodeError:
                    pass
                con.execute(
                    "insert into part (id, message_id, session_id, time_created, "
                    "time_updated, data, sequence) values (?,?,?,?,?,?,?)",
                    (npid, id_map[m["id"]], new_sid, prow["time_created"],
                     prow["time_updated"], pdata, prow["sequence"]))
                parts_copied += 1
        con.commit()
    except Exception as e:
        con.rollback()
        print("fork failed, rolled back: %s" % e, file=sys.stderr)
        print("backup preserved at %s" % dest, file=sys.stderr)
        con.close()
        return 3
    fk = con.execute("pragma foreign_key_check").fetchall()
    con.close()
    if fk:
        print("FK violations after fork (restored from backup recommended): %s" % fk[:5], file=sys.stderr)
        return 4
    print("forked %d messages (+%d parts) -> %s" % (len(keep), parts_copied, new_sid))
    print("parent: %s" % a.session)
    print("backup: %s" % dest)
    print("title:  %s" % title)
    return 0

def main():
    ap = argparse.ArgumentParser(description="fork a ZCode session in the local store")
    ap.add_argument("--db", default=DEFAULT_DB)
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("turns", help="list messages of a session with sequence numbers")
    t.add_argument("session")
    t.set_defaults(f=cmd_turns)
    f = sub.add_parser("fork", help="fork a session (up to a boundary message)")
    f.add_argument("session")
    f.add_argument("--upto-seq", type=int, default=None, help="last message sequence to copy")
    f.add_argument("--upto-mid", default=None, help="last message id to copy")
    f.add_argument("--title", default=None)
    f.add_argument("--dry-run", action="store_true")
    f.set_defaults(f=cmd_fork)
    a = ap.parse_args()
    sys.exit(a.f(a))

if __name__ == "__main__":
    main()
