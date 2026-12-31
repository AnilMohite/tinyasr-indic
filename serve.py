#!/usr/bin/env python3
"""Serves the app at http://localhost:8000. Usage: python3 serve.py [port]"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PUBLIC_DIR = Path(__file__).resolve().parent / "public"


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # reuse connections, so pages load without stalls

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")  # always check for updated files
        super().end_headers()


class Server(ThreadingHTTPServer):
    request_queue_size = 128


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Open http://localhost:{port} (press Ctrl+C to stop)", flush=True)
    try:
        Server(("127.0.0.1", port), partial(Handler, directory=PUBLIC_DIR)).serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
