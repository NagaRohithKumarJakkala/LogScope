from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length)

        print("\n===== RECEIVED LOG =====")
        print(self.headers)
        print(body.decode(errors="ignore"))
        print("========================\n")

        self.send_response(200)
        self.end_headers()

server = HTTPServer(("0.0.0.0", 8000), Handler)
print("Dummy LB running at http://localhost:8000")
server.serve_forever()
