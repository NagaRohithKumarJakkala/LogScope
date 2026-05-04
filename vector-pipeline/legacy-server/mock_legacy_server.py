import json
import os
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

class MockLogHandler(BaseHTTPRequestHandler):

    def generate_logs(self):
        now = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())

        return [
            {
                "timestamp": now,
                "service": "user-auth-service",
                "tenant_id": "acme-corp",
                "level": "INFO",
                "message": "Password reset link sent to john.doe@example.com",
                "user_email": "john.doe@example.com",
                "session_id": "sess_8f7d6c5b4a"
            },
            {
                "timestamp": now,
                "service": "billing-service",
                "tenant_id": "globex-inc",
                "level": "ERROR",
                "message": "Payment declined for credit card 4111222233334444"
            },
            {
                "timestamp": now,
                "service": "payment-service",
                "tenant_id": "acme-corp",
                "level": "INFO",
                "message": "UPI payment to user@okicici successful",
                "upi_id": "user@okicici"
            },
            {
                "timestamp": now,
                "service": "kyc-service",
                "tenant_id": "initech",
                "level": "INFO",
                "message": "Aadhaar 234567890123 verified",
                "aadhaar": "234567890123"
            },
            {   
                "timestamp": now,
                "service": "finance-service",
                "tenant_id": "umbrella-co",
                "level": "WARN",
                "message": "PAN ABCDE1234F submitted",
                "pan": "ABCDE1234F"
            },
            {
                "timestamp": now,
                "service": "notification-service",
                "tenant_id": "globex-inc",
                "level": "INFO",
                "message": "OTP=482910 sent to phone 9876543210",
                "phone": "9876543210",
                "otp": "482910"
            },
            {
                "timestamp": now,
                "service": "auth-service",
                "tenant_id": "acme-corp",
                "level": "ERROR",
                "message": "Login failed password=mysecret123",
                "password": "mysecret123"
            },
            {
                "timestamp": now,
                "service": "noise-service",
                "tenant_id": "initech",
                "level": "DEBUG",
                "message": "This DEBUG log should be dropped by t0_filter_legacy"
            }
        ]

    def do_GET(self):
        if self.path != "/legacy-logs":
            self.send_response(404)
            self.end_headers()
            return

        logs = self.generate_logs()

        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()

        self.wfile.write(json.dumps(logs).encode())

    def log_message(self, format, *args):
        return


def run_server():
    port = int(os.getenv("PORT", "8084"))
    server = HTTPServer(("0.0.0.0", port), MockLogHandler)
    print("Mock Legacy Log Server running")
    print(f"Endpoint: http://localhost:{port}/legacy-logs")
    server.serve_forever()


if __name__ == "__main__":
    run_server()