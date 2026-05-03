#!/usr/bin/env python3
"""
Replay real-world sample logs from ./data through the full IDOP pipeline.

Flow:
  data/*.log* -> Vector Edge TCP source (:9001) -> edge transforms ->
  Vector Aggregator -> Redpanda cold topic -> ClickHouse telemetry.logs

The script sends lines as raw newline-delimited text and verifies ingestion by:
  1) counting recent legacy rows inserted after this run starts
  2) checking a few exact sample lines from the replay are present in ClickHouse
"""

from __future__ import annotations

import argparse
import socket
import sys
import time
from pathlib import Path
from typing import List, Tuple

try:
    import requests
except ImportError:
    print("CRITICAL: 'requests' is required. Install with: pip install requests")
    sys.exit(1)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Replay sample logs through full pipeline")
    parser.add_argument(
        "--data-dir",
        default="data",
        help="Directory containing sample log files (default: data)",
    )
    parser.add_argument(
        "--edge-host",
        default="localhost",
        help="Vector edge host for legacy TCP source (default: localhost)",
    )
    parser.add_argument(
        "--edge-port",
        type=int,
        default=9001,
        help="Vector edge TCP port for legacy logs (default: 9001)",
    )
    parser.add_argument(
        "--clickhouse-url",
        default="http://localhost:15011",
        help="ClickHouse HTTP URL (default: http://localhost:15011)",
    )
    parser.add_argument(
        "--clickhouse-user",
        default="default",
        help="ClickHouse user (default: default)",
    )
    parser.add_argument(
        "--clickhouse-password",
        default="changeme",
        help="ClickHouse password (default: changeme)",
    )
    parser.add_argument(
        "--max-total-lines",
        type=int,
        default=0,
        help="Optional cap on total lines to replay (0 means all)",
    )
    parser.add_argument(
        "--poll-timeout-secs",
        type=int,
        default=120,
        help="Max wait for ClickHouse ingestion verification (default: 120)",
    )
    parser.add_argument(
        "--poll-interval-secs",
        type=int,
        default=5,
        help="Polling interval for ClickHouse verification (default: 5)",
    )
    parser.add_argument(
        "--probe-lines",
        type=int,
        default=3,
        help="Number of exact sample lines to probe in ClickHouse (default: 3)",
    )
    return parser.parse_args()


def clickhouse_query(url: str, user: str, password: str, query: str) -> str:
    resp = requests.post(
        url,
        data=query,
        headers={"Content-Type": "text/plain"},
        params={"user": user, "password": password},
        timeout=20,
    )
    resp.raise_for_status()
    return resp.text.strip()


def sql_escape(value: str) -> str:
    # ClickHouse single-quoted string escaping
    return value.replace("\\", "\\\\").replace("'", "\\'")


def is_probe_candidate(line: str) -> bool:
    # Prefer stable plain-text lines unlikely to be altered by masking rules.
    bad_tokens = ["@", "password", "otp", "pin", "token", "authorization", "bearer"]
    lower = line.lower()
    if any(tok in lower for tok in bad_tokens):
        return False
    # Avoid obvious IPv4-containing lines because masking can alter them.
    if any(ch.isdigit() for ch in line) and "." in line and "client:" in lower:
        return False
    return True


def load_lines(data_dir: Path, max_total_lines: int, probe_limit: int) -> Tuple[List[str], List[str], List[Tuple[str, int]]]:
    if not data_dir.exists() or not data_dir.is_dir():
        raise FileNotFoundError(f"Data directory not found: {data_dir}")

    files = sorted([p for p in data_dir.iterdir() if p.is_file()])
    if not files:
        raise RuntimeError(f"No files found in {data_dir}")

    all_lines: List[str] = []
    probe_lines: List[str] = []
    per_file_counts: List[Tuple[str, int]] = []

    for file_path in files:
        count = 0
        with file_path.open("r", encoding="utf-8", errors="replace") as f:
            for raw in f:
                line = raw.rstrip("\n")
                if not line.strip():
                    continue
                all_lines.append(line)
                count += 1

                if len(probe_lines) < probe_limit and is_probe_candidate(line):
                    probe_lines.append(line)

                if max_total_lines > 0 and len(all_lines) >= max_total_lines:
                    break

        per_file_counts.append((file_path.name, count))

        if max_total_lines > 0 and len(all_lines) >= max_total_lines:
            break

    if not all_lines:
        raise RuntimeError(f"No non-empty lines found in {data_dir}")

    return all_lines, probe_lines, per_file_counts


def send_lines_tcp(host: str, port: int, lines: List[str]) -> None:
    sent = 0
    sock = None

    try:
        sock = socket.create_connection((host, port), timeout=10)
        sock.settimeout(10)

        for line in lines:
            payload = (line + "\n").encode("utf-8", errors="replace")
            try:
                sock.sendall(payload)
                sent += 1
            except (BrokenPipeError, ConnectionResetError, OSError):
                if sock is not None:
                    try:
                        sock.close()
                    except OSError:
                        pass
                sock = socket.create_connection((host, port), timeout=10)
                sock.settimeout(10)
                sock.sendall(payload)
                sent += 1

    finally:
        if sock is not None:
            try:
                sock.close()
            except OSError:
                pass

    print(f"Sent {sent} log lines to {host}:{port}")


def verify_ingestion(
    clickhouse_url: str,
    clickhouse_user: str,
    clickhouse_password: str,
    start_epoch: int,
    probe_lines: List[str],
    timeout_secs: int,
    interval_secs: int,
) -> Tuple[int, List[Tuple[str, int]]]:
    deadline = time.time() + timeout_secs
    inserted_count = 0

    count_query = (
        "SELECT count() "
        "FROM telemetry.logs "
        "WHERE source_type = 'legacy' "
        f"AND inserted_at >= toDateTime({start_epoch})"
    )

    while time.time() < deadline:
        out = clickhouse_query(clickhouse_url, clickhouse_user, clickhouse_password, count_query)
        inserted_count = int(out or "0")
        print(f"ClickHouse legacy rows since replay start: {inserted_count}")
        if inserted_count > 0:
            break
        time.sleep(max(1, interval_secs))

    probe_results: List[Tuple[str, int]] = []
    for line in probe_lines:
        escaped = sql_escape(line)
        q = (
            "SELECT count() "
            "FROM telemetry.logs "
            f"WHERE body = '{escaped}' "
            f"AND inserted_at >= toDateTime({start_epoch})"
        )
        out = clickhouse_query(clickhouse_url, clickhouse_user, clickhouse_password, q)
        probe_results.append((line, int(out or "0")))

    return inserted_count, probe_results


def main() -> int:
    args = parse_args()

    data_dir = Path(args.data_dir)

    print("=" * 70)
    print("Replay Real-World Logs Through Full Pipeline")
    print("=" * 70)
    print(f"Data dir:            {data_dir.resolve()}")
    print(f"Edge TCP target:     {args.edge_host}:{args.edge_port}")
    print(f"ClickHouse URL:      {args.clickhouse_url}")
    print(f"Max total lines:     {args.max_total_lines if args.max_total_lines > 0 else 'ALL'}")
    print()

    try:
        lines, probe_lines, per_file = load_lines(
            data_dir=data_dir,
            max_total_lines=args.max_total_lines,
            probe_limit=max(0, args.probe_lines),
        )
    except Exception as exc:
        print(f"FAILED loading data: {exc}")
        return 1

    print("Files loaded:")
    for name, count in per_file:
        print(f"  - {name}: {count} lines")
    print(f"Total lines to replay: {len(lines)}")
    print(f"Probe lines selected:  {len(probe_lines)}")
    print()

    # Basic readiness checks before replay.
    try:
        _ = requests.get(args.clickhouse_url.rstrip("/") + "/ping", timeout=10)
    except Exception as exc:
        print(f"FAILED reaching ClickHouse ping endpoint: {exc}")
        return 1

    start_epoch = int(time.time())

    try:
        send_lines_tcp(args.edge_host, args.edge_port, lines)
    except Exception as exc:
        print(f"FAILED sending lines to edge TCP source: {exc}")
        return 1

    print("Waiting for end-to-end ingestion into ClickHouse...")
    try:
        inserted_count, probe_results = verify_ingestion(
            clickhouse_url=args.clickhouse_url,
            clickhouse_user=args.clickhouse_user,
            clickhouse_password=args.clickhouse_password,
            start_epoch=start_epoch,
            probe_lines=probe_lines,
            timeout_secs=args.poll_timeout_secs,
            interval_secs=args.poll_interval_secs,
        )
    except Exception as exc:
        print(f"FAILED during ClickHouse verification: {exc}")
        return 1

    print()
    print("Verification results:")
    print(f"  Legacy rows inserted since replay start: {inserted_count}")

    matched_probes = 0
    for idx, (line, count) in enumerate(probe_results, start=1):
        ok = count > 0
        if ok:
            matched_probes += 1
        preview = (line[:110] + "...") if len(line) > 110 else line
        print(f"  Probe {idx}: {'OK' if ok else 'MISS'} (count={count})")
        print(f"    {preview}")

    print()
    if inserted_count <= 0:
        print("RESULT: FAIL — no new legacy rows found in ClickHouse for this replay window.")
        return 2

    if probe_results and matched_probes == 0:
        print("RESULT: PARTIAL — rows arrived, but no exact probe lines matched in ClickHouse.")
        print("This can happen if masking/normalization altered those specific lines.")
        return 3

    print("RESULT: PASS — sample logs from data/ moved through the full pipeline and landed in ClickHouse.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
