"""
Mock Legacy API Server
Simulates a legacy system that exposes raw JSON logs via HTTP.
Vector polls this endpoint periodically via the HTTP client source.
"""

from flask import Flask, jsonify
import random
import time
import uuid
from werkzeug.serving import WSGIRequestHandler

app = Flask(__name__)


class QuietWSGIRequestHandler(WSGIRequestHandler):
    server_version = "Web Server"
    sys_version = ""

    def version_string(self):
        return self.server_version


@app.after_request
def add_hsts_header(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.errorhandler(404)
def not_found(_error):
    return jsonify(error="Not Found"), 404


@app.errorhandler(405)
def method_not_allowed(_error):
    return jsonify(error="Method Not Allowed"), 405


@app.errorhandler(500)
def internal_server_error(_error):
    return jsonify(error="Internal Server Error"), 500

# Simulated service names for variety
SERVICES = ["payment-service", "auth-service", "order-service", "inventory-service"]
TENANTS = ["acme-corp", "globex-inc", "initech", "umbrella-co"]
LEVELS = ["INFO", "WARN", "ERROR", "DEBUG"]
MESSAGES = [
    "Transaction processed successfully",
    "User login attempt from unknown IP",
    "Payment failed for user test@example.com",
    "Database connection pool exhausted",
    "Order #12345 shipped to customer",
    "Cache miss for session abc-123",
    "API rate limit exceeded",
    "Health check passed",
    "Aadhaar 234567890123 verified",
    "PAN ABCDE1234F submitted",
    "UPI payment to user@okicici successful",
    "OTP=482910 sent to phone 9876543210",
    "Login failed password=mysecret123",
    "User login from IP 192.168.1.45",
    "Device connected device_id=abc123xyz789",
    "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.token",
    "Session active session_id=sess_987654321",
    "Payment via UPI user@okaxis",
    "Aadhaar used: 234567890123",
    "PAN provided: ABCDE1234F",
    "Card ending in 4111111111111111 charged"
]

@app.route("/legacy-logs")
def logs():
    """Return a simulated legacy log entry as JSON."""
    msg = random.choice(MESSAGES)

    data = {
            "timestamp": time.time(),
            "service": random.choice(SERVICES),
            "tenant_id": random.choice(TENANTS),
            "level": random.choice(LEVELS),
            "message": msg,
            "request_id": str(uuid.uuid4()),
            "user_email": "test@example.com",
    }

    if "Aadhaar" in msg:
        data["aadhaar"] = "234567890123"
    if "PAN" in msg:
        data["pan"] = "ABCDE1234F"
    if "UPI" in msg:
        data["upi_id"] = "user@okicici"
    if "OTP" in msg:
        data["phone"] = "9876543210"
        data["otp"] = "482910"
    if "password" in msg:
        data["password"] = "mysecret123"
    return jsonify(data)


@app.route("/legacy-logs/batch")
def batch_logs():
    """Return a batch of simulated legacy log entries."""
    batch_size = random.randint(3, 10)
    entries = []
    for _ in range(batch_size):
        entries.append({
            "timestamp": time.time(),
            "service": random.choice(SERVICES),
            "tenant_id": random.choice(TENANTS),
            "level": random.choice(LEVELS),
            "message": random.choice(MESSAGES),
            "request_id": str(uuid.uuid4()),
            "session_id": f"sess_{random.randint(100000,999999)}",
            "device_id": f"dev_{uuid.uuid4().hex[:8]}",
            "ip_address": f"192.168.{random.randint(0,255)}.{random.randint(0,255)}",
        })
    return jsonify(entries)


@app.route("/health")
def health():
    """Health check endpoint."""
    return jsonify({"status": "healthy", "uptime": time.time()})


if __name__ == "__main__":
    print("[legacy-server] Starting mock legacy API on port 8084...")
    app.run(host="0.0.0.0", port=8084, request_handler=QuietWSGIRequestHandler)
