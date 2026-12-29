"""HTTP adapter for FD's isolated Python review. Run only via the sandbox."""
import importlib
import inspect
import os
import socket
import sys
import threading
import traceback
from wsgiref.simple_server import WSGIRequestHandler, WSGIServer

endpoint = os.environ["FD_LISTENER"]
sys.path[:0] = [os.getcwd(), os.environ["FD_PACKAGES"]]
if os.environ.get("FD_CONTAINER"):
    def watch_parent():
        sys.stdin.buffer.read()
        os._exit(0)
    threading.Thread(target=watch_parent, daemon=True).start()


class QuietHandler(WSGIRequestHandler):
    def log_message(self, *args):
        pass

    def get_environ(self):
        env = super().get_environ()
        env["HTTPS"] = "on"
        return env


class PrivateServer(WSGIServer):
    address_family = socket.AF_UNIX

    def server_bind(self):
        self.socket.bind(endpoint)
        self.server_name = "fd-preview.invalid"
        self.server_port = 443
        self.setup_environ()

    def get_request(self):
        client, _ = self.socket.accept()
        return client, ("127.0.0.1", 0)


def serve():
    module = importlib.import_module(sys.argv[1][:-3].replace("/", "."))
    app = getattr(module, "app", None) or getattr(module, "application", None)
    if app is None and hasattr(module, "create_app"):
        app = module.create_app()
    if app is None:
        # A standard-library handler needs neither a package nor a test hook.
        from http.server import BaseHTTPRequestHandler
        handlers = [v for v in vars(module).values()
                    if inspect.isclass(v) and issubclass(v, BaseHTTPRequestHandler)
                    and v.__module__ == module.__name__]
        if len(handlers) == 1:
            PrivateServer(endpoint, handlers[0]).serve_forever()
            return
        raise RuntimeError("Export app, application, create_app() or a request handler")
    if inspect.iscoroutinefunction(app) or inspect.iscoroutinefunction(app.__call__):
        import uvicorn
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.bind(endpoint)
        sock.listen(128)
        config = uvicorn.Config(app, loop="asyncio", http="h11", ws="none",
                                log_level="warning", access_log=False,
                                forwarded_allow_ips="*")
        uvicorn.Server(config).run(sockets=[sock])
    else:
        with PrivateServer(endpoint, QuietHandler) as server:
            server.set_app(app)
            server.serve_forever()


try:
    serve()
except Exception as exc:
    frames = [f for f in traceback.extract_tb(exc.__traceback__)
              if f.filename.startswith(os.getcwd() + os.sep)]
    if frames:
        frame = frames[-1]
        print(f"{os.path.relpath(frame.filename)} line {frame.lineno}", file=sys.stderr)
    print("".join(traceback.format_exception_only(type(exc), exc)), file=sys.stderr)
    sys.exit(1)
