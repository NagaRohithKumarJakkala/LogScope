use axum::{
    routing::get,
    Router,
    extract::ws::{WebSocketUpgrade, WebSocket, Message},
    response::Html,
};
use std::net::SocketAddr;
use anyhow::Result;
use tokio::net::TcpListener;
use tokio::process::Command;
use tokio::io::{AsyncBufReadExt, BufReader};
use std::process::Stdio;

pub fn run() -> Result<()> {
    println!("Starting dashboard at http://localhost:10001");

    let rt = tokio::runtime::Runtime::new()?;

  rt.block_on(start_server())?;

    Ok(())
}

async fn start_server() -> Result<()> {
    let app = Router::new()
        .route("/", get(index))
        .route("/ws", get(ws_handler));

    let addr = SocketAddr::from(([0, 0, 0, 0], 10001));

  let listener = TcpListener::bind(addr).await?;

  axum::serve(listener, app).await?;
  Ok(())
}

async fn index() -> Html<&'static str> {
    Html(HTML)
}

const HTML: &str = r#"
<!DOCTYPE html>
<html>
<head>
<title>g17 Dashboard</title>
<style>
body { font-family: monospace; background: #111; color: #0f0; }
#logs { white-space: pre-wrap; }
input, select {
  background: #222;
  color: #0f0;
  border: 1px solid #444;
}

button {
  background: #333;
  color: #0f0;
  border: 1px solid #444;
}
</style>
</head>
<body>
<h2>g17 Live Logs</h2>

<div style="margin-bottom:10px;">
  Search: <input id="search" placeholder="filter text" />

  Severity:
  <select id="level">
    <option value="ALL">ALL</option>
    <option value="ERROR">ERROR</option>
    <option value="INFO">INFO</option>
  </select>

  <button onclick="togglePause()">Pause</button>
</div>
<div style="margin-bottom:10px;">
  <b>Logs/sec:</b> <span id="lps">0</span> |
  <b>Errors/sec:</b> <span id="eps">0</span> |
  <b>Total:</b> <span id="total">0</span>
</div>
<div id="status" style="margin-bottom:10px; color:#ffd166;">Connecting...</div>

<div id="logs" style="height:400px; overflow:auto; white-space:pre;"></div>

<script>
let total = 0;
let logsPerSecond = 0;
let errorsPerSecond = 0;
let ws = null;
let allLogs = [];

setInterval(() => {
  document.getElementById("lps").innerText = logsPerSecond;
  document.getElementById("eps").innerText = errorsPerSecond;

  logsPerSecond = 0;
  errorsPerSecond = 0;
}, 1000);

const logsDiv = document.getElementById("logs");
let paused = false;

function togglePause() {
  paused = !paused;
}

function shouldShowLog(line) {
  const search = document.getElementById("search").value.toLowerCase();
  const level = document.getElementById("level").value;

  if (search && !line.toLowerCase().includes(search)) return false;
  if (level !== "ALL" && !line.includes(level)) return false;

  return true;
}

function reFilterLogs() {
  logsDiv.innerHTML = "";
  
  for (const line of allLogs) {
    if (!shouldShowLog(line)) continue;

    const div = document.createElement("div");
    
    if (line.includes("ERROR")) {
      div.style.color = "red";
    } else if (line.includes("INFO")) {
      div.style.color = "lightgreen";
    }
    
    div.textContent = line;
    logsDiv.appendChild(div);
  }
  
  logsDiv.scrollTop = logsDiv.scrollHeight;
}

document.getElementById("search").addEventListener("input", reFilterLogs);
document.getElementById("level").addEventListener("change", reFilterLogs);

function connectWs() {
  const wsScheme = window.location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${wsScheme}://${window.location.host}/ws`);

  ws.onopen = () => {
    document.getElementById("status").innerText = "Live stream connected";
  };

  ws.onerror = () => {
    document.getElementById("status").innerText = "WebSocket error: check g17 dashboard terminal";
  };

  ws.onclose = () => {
    document.getElementById("status").innerText = "Disconnected: reconnecting...";
    setTimeout(connectWs, 1500);
  };

  ws.onmessage = (event) => {
    if (paused) return;

    const line = event.data;

    // Store all logs for re-filtering
    allLogs.push(line);

    // update metrics
    total++;
    logsPerSecond++;

    if (line.includes("ERROR")) {
      errorsPerSecond++;
    }

    document.getElementById("total").innerText = total;

    // Check if this log should be displayed based on current filters
    if (!shouldShowLog(line)) return;

    const div = document.createElement("div");

    if (line.includes("ERROR")) {
      div.style.color = "red";
    } else if (line.includes("INFO")) {
      div.style.color = "lightgreen";
    }

    div.textContent = line;
    logsDiv.appendChild(div);
    logsDiv.scrollTop = logsDiv.scrollHeight;
  };
}

connectWs();

</script>

</body>
</html>
"#;


async fn ws_handler(ws: WebSocketUpgrade) -> impl axum::response::IntoResponse {
    ws.on_upgrade(handle_socket)
}

async fn handle_socket(mut socket: WebSocket) {
  let base_dir = env!("CARGO_MANIFEST_DIR");
  let src_dir = format!("{}/src", base_dir);
  let debug_dir = format!("{}/target/debug", base_dir);

  let command = format!(
    "container=$(docker ps --filter label=com.docker.compose.service=vector --format '{{{{.Names}}}}' | head -n1); \
     if [ -n \"$container\" ]; then \
       docker logs -f \"$container\" 2>&1; \
     elif (cd \"{}\" && docker compose ps --services --status running | grep -qx vector); then \
       cd \"{}\" && docker compose logs -f vector 2>&1; \
     elif (cd \"{}\" && docker compose ps --services --status running | grep -qx vector); then \
       cd \"{}\" && docker compose logs -f vector 2>&1; \
     elif (cd \"{}\" && docker compose ps --services --status running | grep -qx vector); then \
       cd \"{}\" && docker compose logs -f vector 2>&1; \
     else \
       echo 'dashboard stream error: no running vector compose service found (checked docker ps label and compose dirs: g17, g17/src, g17/target/debug)'; \
       exit 1; \
     fi",
    base_dir, base_dir, src_dir, src_dir, debug_dir, debug_dir
  );

  let spawn_result = Command::new("sh")
    .args(["-c", &command])
    .stdout(Stdio::piped())
    .spawn();

  let mut child = match spawn_result {
    Ok(child) => child,
    Err(e) => {
      let _ = socket
        .send(Message::Text(
          format!("dashboard stream error: {}", e).into(),
        ))
        .await;
      return;
    }
  };

    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        let mut lines = reader.lines();

        while let Ok(Some(line)) = lines.next_line().await {
            if socket.send(Message::Text(line)).await.is_err() {
                break;
            }
        }
    }
}


