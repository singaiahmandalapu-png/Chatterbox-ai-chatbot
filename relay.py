import http.server
import json
import urllib.request
import sys

OLLAMA_URL = "http://127.0.0.1:11434"
PORT = 5000


class ProxyHandler(http.server.BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_cors()
        self.end_headers()

    def do_GET(self):
        self.proxy("GET")

    def do_POST(self):
        self.proxy("POST")

    def do_DELETE(self):
        self.proxy("DELETE")

    def send_cors(self, status=200):
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "86400")

    def proxy(self, method):
        body = None
        if method == "POST":
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)

        url = f"{OLLAMA_URL}{self.path}"
        req = urllib.request.Request(url, data=body, method=method)
        req.add_header("Content-Type", "application/json")

        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                data = resp.read()
                self.send_cors(resp.status)
                self.send_header("Content-Type", resp.headers.get("Content-Type", "application/json"))
                self.end_headers()
                self.wfile.write(data)
        except urllib.error.HTTPError as e:
            self.send_cors(e.code)
            self.end_headers()
            self.wfile.write(e.read())
        except Exception as e:
            self.send_cors(502)
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(e)}).encode())


if __name__ == "__main__":
    server = http.server.HTTPServer(("0.0.0.0", PORT), ProxyHandler)
    print(f"CORS relay listening on http://0.0.0.0:{PORT} -> {OLLAMA_URL}")
    print(f"Set Chatterbox server URL to http://<your-ip>:{PORT}")
    server.serve_forever()
