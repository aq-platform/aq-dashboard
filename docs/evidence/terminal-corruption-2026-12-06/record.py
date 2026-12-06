"""Record the bytes a worker-style tmux PTY viewer emits for a harness pane.
Mirrors aq-session-host: server `-u -f /dev/null`, `new-session -d -s aq -x C -y R`,
`status off`, `remain-on-exit on`; viewer `-u -T RGB attach-session -E -f read-only,ignore-size`
on a PTY sized to the pane (TERM=xterm-256color, COLORTERM=truecolor)."""
import os, sys, pty, json, time, base64, subprocess, select, fcntl, termios, struct, shlex
out, cols, rows, harness, script = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], json.loads(sys.argv[5])
sock = f"/tmp/rec/{os.path.basename(out)}.sock"
env = dict(os.environ, TERM="xterm-256color", COLORTERM="truecolor", LANG="C.UTF-8")
def tmux(*a, **k): return subprocess.run(["tmux", "-u", "-S", sock, *a], env=env, capture_output=True, text=True, **k)
subprocess.run(["tmux", "-S", sock, "kill-server"], capture_output=True)
raw_path = out + ".raw"
r = subprocess.run(["tmux", "-u", "-S", sock, "-f", "/dev/null", "new-session", "-d", "-s", "aq", "-x", str(cols), "-y", str(rows), "sleep 0.7; exec " + harness], env=env, capture_output=True, text=True)
assert r.returncode == 0, r.stderr
tmux("set-option", "-g", "status", "off"); tmux("set-option", "-g", "remain-on-exit", "on")
tmux("pipe-pane", "-o", "-t", "aq", "cat > " + shlex.quote(raw_path))
size = tmux("display-message", "-p", "-t", "aq", "#{pane_width}|#{pane_height}").stdout.strip()
pid, fd = pty.fork()
if pid == 0:
    os.execvpe("tmux", ["tmux", "-N", "-u", "-S", sock, "-T", "RGB", "attach-session", "-E", "-f", "read-only,ignore-size", "-t", "aq"], env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
chunks, t0 = [], time.time()
def pump(seconds):
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try: data = os.read(fd, 16384)
            except OSError: return
            if not data: return
            chunks.append({"t": round(time.time() - t0, 3), "b64": base64.b64encode(data).decode()})
pump(1.0)
for step in script:
    if step[0] == "wait": pump(step[1])
    elif step[0] == "keys": tmux("send-keys", "-t", "aq", *step[1:]); pump(0.3)
    elif step[0] == "literal": tmux("send-keys", "-l", "-t", "aq", step[1]); pump(0.3)
    elif step[0] == "resize": tmux("resize-window", "-t", "aq", "-x", str(step[1]), "-y", str(step[2])); pump(0.5)
pump(1.5)
plain = tmux("capture-pane", "-p", "-t", "aq").stdout
cursor = tmux("display-message", "-p", "-t", "aq", "#{cursor_x}|#{cursor_y}").stdout.strip()
raw = open(raw_path, "rb").read() if os.path.exists(raw_path) else b""
final = tmux("display-message", "-p", "-t", "aq", "#{pane_width}|#{pane_height}").stdout.strip()
json.dump({"raw_b64": base64.b64encode(raw).decode(), "final_pane": final, "harness": harness.split()[0].rsplit("/", 1)[-1], "tmux": tmux("-V").stdout.strip() or subprocess.run(["tmux","-V"],capture_output=True,text=True).stdout.strip(),
           "pane": size, "columns": cols, "rows": rows, "cursor": cursor, "chunks": chunks,
           "reference": plain.split("\n")[:-1] if plain.endswith("\n") else plain.split("\n")}, open(out, "w"), indent=0)
subprocess.run(["tmux", "-S", sock, "kill-server"], capture_output=True)
print(out, len(chunks), sum(len(base64.b64decode(c["b64"])) for c in chunks), "bytes", size)
