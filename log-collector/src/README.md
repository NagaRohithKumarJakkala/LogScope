# 🚀 g17 — Universal Log Pipeline CLI

g17 is a **production-grade observability CLI** that generates, runs, and monitors log pipelines using Vector.

It provides:

* 🔌 Plugin-based source system
* 🔀 Dynamic routing & multi-sink fanout
* 🧠 Smart source detection
* 🛠 Interactive wizard + templates
* 🔍 Validation & diagnostics (doctor)
* 🧪 Pipeline testing
* 📊 Real-time dashboard (WebSocket + metrics)

---

## ✨ Features

### 🔌 Sources (Plugins)

* OpenTelemetry (OTLP)
* Nginx (access + error logs)
* Postgres logs
* File logs
* Syslog

### 🔀 Routing

* Route logs using VRL conditions
* Priority-based sink routing
* Per-sink filtering

### 🔄 Transform Pipeline

* T0: Filtering (drop empty/debug)
* T1: Normalization
* T2: PII masking (Aadhaar, PAN, email, phone, tokens, etc.)

### 📡 Sinks

* HTTP
* Loki
* Multi-sink fanout
* Retry + buffering

### 🧠 Smart Detection

* Suggest core ingress receivers based on available ports
* Offer OTel and Syslog setup prompts only

### 🧰 CLI Tools

* Wizard UI
* Templates
* Validation
* Doctor diagnostics
* Test log injection
* Live tail
* Dashboard (real-time logs + metrics)

---

## ⚙️ Installation

```bash
git clone <repo>
cd g17
cargo build
```

---

## 🚀 Usage

### Initialize project

```bash
g17 init
```

---

### Generate pipeline

```bash
g17 generate
```

---

### Start pipeline

```bash
g17 up
```

---

### Stop pipeline

```bash
g17 down
```

---

### View logs

```bash
g17 logs
# or
g17 tail
```

---

### Validate config

```bash
g17 validate
```

---

### Add source

```bash
g17 add nginx
g17 add postgres
```

---

### Auto detect sources

```bash
g17 detect
```

This command now focuses on the basic OTel and Syslog receiver prompts.

---

### Interactive wizard

```bash
g17 wizard
```

---

### Templates

```bash
g17 template nginx
g17 template otel
g17 template full
```

List templates:

```bash
g17 list-templates
```

---

### Doctor (diagnostics)

```bash
g17 doctor
```

Checks:

* Docker
* config files
* validation
* container status

---

### Test pipeline

```bash
g17 test
```

Sends sample log to pipeline.

---

### Dashboard (real-time UI)

```bash
g17 dashboard
```

Open:

```
http://localhost:15015
```

---

## 📊 Dashboard Features

* 🔴 Live logs via WebSocket
* 🔍 Search filtering
* 🎯 Severity filtering (ERROR/INFO)
* ⏸ Pause/resume
* 🎨 Colored logs
* 📈 Metrics:

  * Logs/sec
  * Errors/sec
  * Total logs

---

## 🧠 Config Structure

Example config:

```yaml
project: my-project

sources:
  - type: otel
    grpc_port: 4317
    http_port: 4318

  - type: nginx
    access_log: /var/log/nginx/access.log
    error_log: /var/log/nginx/error.log

transforms:
  pii_masking: true

routes:
  - name: errors
    condition: '.severity_text == "ERROR"'

sinks:
  - endpoint: http://otel-collector:4318
    protocol: http
    route: errors
    priority: 1
```

---

## 🔌 Plugin Architecture

Each source is implemented as a plugin:

* file.rs
* nginx.rs
* postgres.rs
* otel.rs
* syslog.rs

Dispatcher:

```rust
dispatch(source) -> plugin.generate(ctx)
```

---

## 🔐 PII Masking

Automatically masks:

* Aadhaar
* PAN
* Email
* Phone
* Credit cards
* Tokens / API keys
* IP / MAC

---

## 🧪 Testing

See `/tests` folder for examples.

---

## 🏗 Architecture

```
CLI
 ├── config
 ├── validator
 ├── generator
 ├── plugins
 ├── runtime
 ├── dashboard (axum + websocket)
```

---

## 🎯 Why g17?

* Minimal setup
* Production features
* Extensible plugin system
* Real-time observability

---
