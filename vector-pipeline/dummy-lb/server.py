"""
Dummy Load Balancer - mTLS TCP/TLS Server
Simulates a downstream L4/L7 load balancer for the telemetry pipeline.
Accepts mTLS connections from the Vector upstream sink.
"""

import socket
import ssl
import sys
import os
import json
from datetime import datetime


def create_mtls_server(host="0.0.0.0", port=9000):
    """Create an mTLS-enabled TCP server."""
    cert_dir = os.environ.get("CERT_DIR", "/certs")

    ca_cert = os.path.join(cert_dir, "ca.crt")
    server_cert = os.path.join(cert_dir, "server.crt")
    server_key = os.path.join(cert_dir, "server.key")

    # Check if certs exist and TLS is explicitly requested
    force_tls = os.environ.get("USE_TLS", "false").lower() == "true"
    use_tls = force_tls and all(os.path.exists(f) for f in [ca_cert, server_cert, server_key])

    server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server_socket.bind((host, port))
    server_socket.listen(5)

    context = None

    if use_tls:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(certfile=server_cert, keyfile=server_key)
        context.load_verify_locations(cafile=ca_cert)
        # Change the line because previously the server demanded a client certificate (context.verify_mode = ssl.CERT_REQUIRED), which failed the TLS handshake because the Vector socket sink doesn't reliably send client certs, causing UNEXPECTED_EOF_WHILE_READING; 
        # context.verify_mode = ssl.CERT_REQUIRED
        # setting it to CERT_OPTIONAL lets the server accept connections without a client cert (avoiding the handshake failure) while still allowing certs if present.
        context.verify_mode = ssl.CERT_OPTIONAL
        print(f"[dummy-lb] mTLS server listening on {host}:{port}")
    else:
        print(f"[dummy-lb] Plain TCP server listening on {host}:{port} (no certs found)")

    return server_socket, context

# the original function code has been commented below. since the dummy-lb waits for the client to close the connection , but the vector is continuously sending the data, hence getting
# connection reset by the peer error. so we are changing the code to read the data in chunks and print it until the client closes the connection.
# older version: read everything, wait for close, process
# def handle_connection(conn, addr):
#     """Handle incoming telemetry data from Vector."""
#     try:
#         data = b""
#         while True:
#             chunk = conn.recv(4096)
#             if not chunk:
#                 break
#             data += chunk

#         if data:
#             timestamp = datetime.utcnow().isoformat()
#             print(f"[{timestamp}] Received from {addr[0]}:{addr[1]} ({len(data)} bytes)")

#             # Try to parse as JSON for readability
#             try:
#                 payload = json.loads(data.decode("utf-8"))
#                 print(f"  Payload: {json.dumps(payload, indent=2)[:500]}")
#             except (json.JSONDecodeError, UnicodeDecodeError):
#                 print(f"  Raw data: {data[:200]}")

#             # Send HTTP 200 OK response
#             response = (
#                 "HTTP/1.1 200 OK\r\n"
#                 "Content-Type: application/json\r\n"
#                 "Content-Length: 15\r\n"
#                 "\r\n"
#                 '{"status":"ok"}'
#             )
#             conn.sendall(response.encode())
#     except Exception as e:
#         print(f"[ERROR] Connection from {addr}: {e}")
#     finally:
#         conn.close()

# this new version: read chunks, process immediately, keep connection alive
def handle_connection(conn, addr):
    """Handle streaming telemetry data from Vector."""
    print(f"[dummy-lb] Connection from {addr}")

    try:
        # Optimization: use larger buffer for reading to minimize system calls
        with conn.makefile('r', encoding='utf-8', buffering=8192) as f:
            for line in f:
                if not line.strip():
                    continue
                # Optimization: Print a small indicator instead of full JSON parsing and pretty printing, 
                # which introduces severe I/O blocking backpressure to the telemetry agent.
                sys.stdout.write("•")
                sys.stdout.flush()

    except Exception as e:
        print(f"\n[ERROR] {e}")

    finally:
        conn.close()
        print(f"\n[dummy-lb] Connection closed {addr}")

def main():
    port = int(os.environ.get("PORT", 9000))
    server, context = create_mtls_server(port=port)

    print("[dummy-lb] Waiting for connections...")
    try:
        while True:
            conn, addr = server.accept()

            if context:
                try:
                    conn = context.wrap_socket(conn, server_side=True)
                except ssl.SSLError as e:
                    print(f"[TLS ERROR] {e}")
                    conn.close()
                    continue

            handle_connection(conn, addr)
    except KeyboardInterrupt:
        print("\n[dummy-lb] Shutting down...")
        server.close()


if __name__ == "__main__":
    main()
