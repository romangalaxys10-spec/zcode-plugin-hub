#!/usr/bin/env python3
"""Live desk: a read-only local web view of ZCode sessions and token usage.

Binds 127.0.0.1 on a random port under a secret path (the link is the key),
like Mika's task desk. Read-only: the sqlite store is opened mode=ro and
nothing is ever written.
"""
import argparse, datetime, glob, html, json, os, random, secrets, sqlite3, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

DB = os.path.expanduser("~/.zcode/cli/db/db.sqlite")
ROLLGLOB = os.path.expanduser("~/.zcode/cli/rollout/model-io-sess_*.jsonl")

PAGE = """<!doctype html><html><head><meta charset="utf-8">
<title>ZCode live desk</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
 body{font-family:-apple-system,system-ui,sans-serif;margin:0;background:#0d1117;color:#e6edf3}
 header{padding:14px 20px;background:#161b22;border-bottom:1px solid #30363d;display:flex;gap:16px;align-items:baseline}
 h1{font-size:15px;margin:0} .sub{color:#8b949e;font-size:12px}
 main{display:grid;grid-template-columns:340px 1fr;height:calc(100vh - 50px)}
 #list{overflow-y:auto;border-right:1px solid #30363d}
 .s{padding:10px 14px;border-bottom:1px solid #21262d;cursor:pointer}
 .s:hover,.s.on{background:#1c2128}
 .t{font-size:13px;font-weight:600} .m{font-size:11px;color:#8b949e;margin-top:2px}
 #view{overflow-y:auto;padding:18px 22px}
 .msg{margin-bottom:12px;padding:10px 14px;border-radius:8px;background:#161b22;border:1px solid #21262d}
 .user{border-left:3px solid #58a6ff}.assistant{border-left:3px solid #3fb950}
 .r{font-size:11px;color:#8b949e;text-transform:uppercase;margin-bottom:4px}
 .txt{font-size:13px;white-space:pre-wrap;word-break:break-word}
 #usage{font-size:12px;color:#8b949e}
 .empty{color:#8b949e;padding:40px;text-align:center}
</style></head><body>
<header><h1>ZCode live desk</h1><span class="sub">read-only</span><span id="usage">...</span></header>
<main><div id="list"><div class="empty">loading...</div></div><div id="view"><div class="empty">pick a session</div></div></main>
<script>
let cur=null;
async function jf(u){const r=await fetch(u);return r.json()}
function esc(s){return (s||"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]))}
async function load(){
 const [ss,u]=await Promise.all([jf("api/sessions"),jf("api/usage")]);
 document.getElementById("usage").textContent=u.line;
 const el=document.getElementById("list");
 el.innerHTML=ss.sessions.map(s=>
  `<div class="s${s.id===cur?" on":""}" onclick="open1('${s.id}')">
   <div class="t">${esc(s.title)}</div>
   <div class="m">${new Date(s.updated).toLocaleString()} - ${s.msgs} msgs</div></div>`).join("");
 if(cur){const v=await jf("api/session/"+cur);render(v)}
}
function render(v){
 document.getElementById("view").innerHTML=(v.messages||[]).map(m=>
  `<div class="msg ${m.role}"><div class="r">${m.role} - ${new Date(m.ts).toLocaleTimeString()}</div>
   <div class="txt">${esc(m.text.slice(0,4000))||"<span class='empty'>(no text)</span>"}</div></div>`).join("")
  ||"<div class='empty'>no messages</div>";
}
async function open1(id){cur=id;const v=await jf("api/session/"+id);render(v)}
load();setInterval(load,5000);
</script></body></html>"""

def ro_db():
    if not os.path.exists(DB):
        return None
    return sqlite3.connect("file:%s?mode=ro" % DB, uri=True, timeout=5)

def usage_line():
    today = datetime.date.today().isoformat()
    tin = tout = turns = 0
    for p in glob.glob(ROLLGLOB):
        try:
            fh = open(p, encoding="utf-8")
        except OSError:
            continue
        with fh:
            for line in fh:
                try:
                    o = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(o, dict) or not str(o.get("timestamp", "")).startswith(today):
                    continue
                u = o.get("usage") or {}
                turns += 1
                tin += u.get("inputTokens", 0) or 0
                tout += u.get("outputTokens", 0) or 0
    return "today: %d turns, %.1fk in / %.1fk out tokens" % (turns, tin / 1000, tout / 1000)

class Handler(BaseHTTPRequestHandler):
    token = ""
    def log_message(self, *a):
        pass
    def _send(self, code, body, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        parts = self.path.lstrip("/").split("/")
        if not self.token or parts[0] != self.token:
            self._send(404, b"not found", "text/plain")
            return
        rest = parts[1:]
        try:
            if not rest:
                self._send(200, PAGE.encode(), "text/html")
                return
            if rest == ["api", "usage"]:
                self._send(200, json.dumps({"line": usage_line()}).encode())
                return
            if rest == ["api", "sessions"]:
                con = ro_db()
                if not con:
                    self._send(200, b'{"sessions":[]}')
                    return
                rows = con.execute(
                    "select s.id, s.title, s.time_updated, "
                    "(select count(*) from message m where m.session_id=s.id) "
                    "from session s where s.time_archived is null "
                    "order by s.time_updated desc limit 40").fetchall()
                con.close()
                self._send(200, json.dumps({"sessions": [
                    {"id": r[0], "title": r[1], "updated": r[2], "msgs": r[3]} for r in rows]}).encode())
                return
            if len(rest) == 3 and rest[0] == "api" and rest[1] == "session":
                con = ro_db()
                if not con:
                    self._send(200, b'{"messages":[]}')
                    return
                sid = html.unescape(rest[2])
                rows = con.execute(
                    "select data, time_created from message where session_id=? "
                    "order by coalesce(sequence, time_created) limit 200", (sid,)).fetchall()
                con.close()
                msgs = []
                for data, ts in rows:
                    try:
                        d = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    text = ""
                    for p in (d.get("parts") or []):
                        if isinstance(p, dict) and p.get("type") == "text":
                            text += p.get("text", "")
                    msgs.append({"role": d.get("role", "?"), "ts": ts, "text": text[:4000]})
                self._send(200, json.dumps({"messages": msgs}).encode())
                return
            self._send(404, b"not found", "text/plain")
        except Exception as e:
            self._send(500, json.dumps({"error": str(e)[:120]}).encode())

def main():
    ap = argparse.ArgumentParser(description="read-only live desk for ZCode sessions")
    ap.add_argument("--db", default=DB)
    ap.add_argument("--port", type=int, default=0, help="0 = random")
    a = ap.parse_args()
    globals()["DB"] = a.db
    token = secrets.token_urlsafe(12)
    port = a.port or random.randint(20000, 45000)
    Handler.token = token
    srv = HTTPServer(("127.0.0.1", port), Handler)
    print("live desk: http://127.0.0.1:%d/%s  (the link is the key; Ctrl+C stops)" % (port, token))
    print("read-only: the session store is opened mode=ro; nothing is written.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    return 0

if __name__ == "__main__":
    sys.exit(main())
