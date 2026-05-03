import json
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

class MockLogHandler(BaseHTTPRequestHandler):
    server_version = "Web Server"
    sys_version = ""

    def version_string(self):
        return self.server_version

    def add_security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

    def send_json_error(self, status_code: int, message: str):
        body = json.dumps({"error": message}).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.add_security_headers()
        self.end_headers()
        self.wfile.write(body)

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
            self.send_json_error(404, "Not Found")
            return

        logs = self.generate_logs()

        self.send_response(200)
        response_body = json.dumps(logs).encode("utf-8")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(response_body)))
        self.add_security_headers()
        self.end_headers()

        self.wfile.write(response_body)

    def log_message(self, format, *args):
        return


def run_server():
    server = HTTPServer(("0.0.0.0", 8084), MockLogHandler)
    print("Mock Legacy Log Server running")
    print("Endpoint: http://localhost:8084/legacy-logs")
    server.serve_forever()


if __name__ == "__main__":
    run_server()