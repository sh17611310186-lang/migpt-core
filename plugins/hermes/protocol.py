"""Async NDJSON client for the MiGPT Node Worker."""

from __future__ import annotations

import asyncio
import inspect
import json
import logging
import os
import re
import uuid
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional

logger = logging.getLogger(__name__)
PROTOCOL_VERSION = 1


class WorkerError(RuntimeError):
    """Base class for Worker client failures."""


class WorkerExitedError(WorkerError):
    """Raised when the Worker exits with requests still pending."""


class WorkerTimeoutError(WorkerError):
    """Raised when a request exceeds its deadline."""


class WorkerProtocolError(WorkerError):
    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


EventHandler = Callable[[dict[str, Any]], Optional[Awaitable[None]]]


class WorkerClient:
    def __init__(
        self,
        *,
        worker_path: Optional[str] = None,
        node_binary: Optional[str] = None,
        request_timeout: float = 30.0,
        process_factory: Optional[Callable[[], Any]] = None,
        event_handler: Optional[EventHandler] = None,
    ):
        self.worker_path = worker_path
        self.node_binary = node_binary or os.getenv("MIGPT_NODE_BINARY", "node")
        self.request_timeout = request_timeout
        self._process_factory = process_factory
        self._event_handler = event_handler
        self._process = None
        self._reader_task: Optional[asyncio.Task] = None
        self._stderr_task: Optional[asyncio.Task] = None
        self._event_task: Optional[asyncio.Task] = None
        self._event_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._pending: dict[str, asyncio.Future] = {}
        self._write_lock = asyncio.Lock()
        self._closing = False

    @classmethod
    def resolve_worker_path(cls, configured: Optional[str] = None) -> Optional[Path]:
        candidates = [
            configured,
            os.getenv("MIGPT_WORKER_PATH"),
            str(
                Path(__file__).resolve().parents[2]
                / "dist"
                / "entries"
                / "hermes-worker.js"
            ),
        ]
        for candidate in candidates:
            if candidate:
                path = Path(candidate).expanduser().resolve()
                if path.is_file():
                    return path
        return None

    def set_event_handler(self, handler: EventHandler) -> None:
        self._event_handler = handler

    @property
    def is_running(self) -> bool:
        return self._process is not None and self._process.returncode is None

    async def start(self) -> None:
        if self.is_running:
            return
        self._closing = False
        if self._process_factory:
            process = self._process_factory()
            self._process = await process if inspect.isawaitable(process) else process
        else:
            path = self.resolve_worker_path(self.worker_path)
            if path is None:
                raise FileNotFoundError("MiGPT Hermes Worker was not found")
            self._process = await asyncio.create_subprocess_exec(
                self.node_binary,
                str(path),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
        if not self._process.stdin or not self._process.stdout:
            raise WorkerError("Worker process is missing stdio pipes")
        self._event_queue = asyncio.Queue()
        self._reader_task = asyncio.create_task(self._read_stdout())
        self._event_task = asyncio.create_task(self._dispatch_events())
        if self._process.stderr:
            self._stderr_task = asyncio.create_task(self._read_stderr())

    async def request(
        self,
        command: str,
        payload: Optional[dict[str, Any]] = None,
        *,
        timeout: Optional[float] = None,
    ) -> Any:
        if not self.is_running or not self._process.stdin:
            raise WorkerExitedError("MiGPT Worker is not running")
        request_id = str(uuid.uuid4())
        message = {
            "version": PROTOCOL_VERSION,
            "type": command,
            "requestId": request_id,
            **(payload or {}),
        }
        future = asyncio.get_running_loop().create_future()
        self._pending[request_id] = future
        try:
            async with self._write_lock:
                self._process.stdin.write(
                    (json.dumps(message, ensure_ascii=False) + "\n").encode("utf-8")
                )
                await self._process.stdin.drain()
            return await asyncio.wait_for(
                asyncio.shield(future),
                timeout=timeout or self.request_timeout,
            )
        except asyncio.TimeoutError as error:
            raise WorkerTimeoutError(f"Worker request timed out: {command}") from error
        finally:
            self._pending.pop(request_id, None)

    async def close(self) -> None:
        if self._closing:
            return
        self._closing = True
        process = self._process
        if process is None:
            return
        if process.returncode is None:
            try:
                await self.request("shutdown", {}, timeout=5.0)
            except WorkerError:
                pass
            except OSError:
                try:
                    process.terminate()
                except ProcessLookupError:
                    pass
            if process.stdin:
                process.stdin.close()
            try:
                await asyncio.wait_for(process.wait(), timeout=5.0)
            except asyncio.TimeoutError:
                process.terminate()
                try:
                    await asyncio.wait_for(process.wait(), timeout=2.0)
                except asyncio.TimeoutError:
                    process.kill()
                    await process.wait()
        for task in (self._reader_task, self._stderr_task, self._event_task):
            if task and not task.done():
                task.cancel()
        await asyncio.gather(
            *(
                task for task in (
                    self._reader_task,
                    self._stderr_task,
                    self._event_task,
                ) if task
            ),
            return_exceptions=True,
        )
        self._fail_pending(WorkerExitedError("MiGPT Worker closed"))
        self._process = None

    async def _read_stdout(self) -> None:
        try:
            while self._process and self._process.stdout:
                line = await self._process.stdout.readline()
                if not line:
                    break
                try:
                    message = json.loads(line.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    logger.warning("MiGPT Worker emitted malformed protocol output")
                    continue
                await self._route_message(message)
        except asyncio.CancelledError:
            raise
        finally:
            if not self._closing:
                code = await self._process.wait() if self._process else None
                self._fail_pending(
                    WorkerExitedError(f"MiGPT Worker exited with code {code}")
                )

    async def _route_message(self, message: dict[str, Any]) -> None:
        message_type = message.get("type")
        if message_type in {"response", "ready", "error"}:
            future = self._pending.get(str(message.get("requestId", "")))
            if not future or future.done():
                return
            if message_type == "error":
                error = message.get("error") or {}
                future.set_exception(WorkerProtocolError(
                    str(error.get("code", "WORKER_ERROR")),
                    str(error.get("message", "Worker request failed")),
                    bool(error.get("retryable", False)),
                ))
            elif message_type == "ready":
                future.set_result({"capabilities": message.get("capabilities", [])})
            else:
                future.set_result(message.get("result"))
            return
        if message_type in {"inbound_message", "status_changed"} and self._event_handler:
            self._event_queue.put_nowait(message)

    async def _dispatch_events(self) -> None:
        while True:
            message = await self._event_queue.get()
            try:
                if self._event_handler:
                    result = self._event_handler(message)
                    if inspect.isawaitable(result):
                        await result
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.error("MiGPT Worker event handler failed")
            finally:
                self._event_queue.task_done()

    async def _read_stderr(self) -> None:
        while self._process and self._process.stderr:
            line = await self._process.stderr.readline()
            if not line:
                break
            text = _redact_log(line.decode("utf-8", errors="replace").strip())[:1000]
            if text:
                logger.info("MiGPT Worker: %s", text)

    def _fail_pending(self, error: Exception) -> None:
        for future in list(self._pending.values()):
            if not future.done():
                future.set_exception(error)


def _redact_log(value: str) -> str:
    keys = r"password|passToken|serviceToken|ssecurity|userId|authorization|cookie|api[_-]?key|token"
    value = re.sub(
        rf"(?i)([\"']?(?:{keys})[\"']?\s*[:=]\s*)([\"'])(.*?)\2",
        r"\1\2[REDACTED]\2",
        value,
    )
    return re.sub(
        rf"(?i)((?:{keys})\s*[:=]\s*)([^\s,&}}]+)",
        r"\1[REDACTED]",
        value,
    )
