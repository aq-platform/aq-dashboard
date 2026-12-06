import json, base64, sys
src, dst, harness = sys.argv[1:4]
d = json.load(open(src))
cols, rows = map(int, d["pane"].split("|"))
viewer = [c["b64"] for c in d["chunks"]]
blob = b"".join(base64.b64decode(c) for c in viewer) + base64.b64decode(d["raw_b64"])
for bad in (b"sk-", b"eyJ", b"aqa_", b"placeholder", b"refresh_token"):
    assert bad not in blob, bad
json.dump({
  "recorded": "2026-12-06, aq-dashboard terminal investigation; throwaway harness config without credentials",
  "harness": harness, "tmux": d["tmux"],
  "setup": "tmux -u -f /dev/null new-session -d -s aq -x %d -y %d; status off; viewer: tmux -u -T RGB attach-session -E -f read-only,ignore-size -t aq on a %dx%d PTY (TERM=xterm-256color, COLORTERM=truecolor), as aq-session-host's PTY viewer; raw: pipe-pane -o" % (cols, rows, cols, rows),
  "grid": [cols, rows],
  "viewer": viewer,
  "raw": d["raw_b64"],
  "reference": d["reference"],
}, open(dst, "w"), ensure_ascii=False, indent=0)
print(dst, len(viewer), "viewer chunks")
