#!/usr/bin/env python3
"""Serve this folder at http://localhost:8000 (ES modules need http, not file://)."""
import http.server, socketserver, os, sys
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
os.chdir(os.path.dirname(os.path.abspath(__file__)))
handler = http.server.SimpleHTTPRequestHandler
handler.extensions_map.update({'.js': 'text/javascript', '.mjs': 'text/javascript'})
with socketserver.TCPServer(('', port), handler) as httpd:
    print(f'Heart at http://localhost:{port}')
    httpd.serve_forever()
