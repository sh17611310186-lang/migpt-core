import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

PLUGIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN_DIR))

import protocol as protocol_module  # noqa: E402
from protocol import WorkerClient, WorkerExitedError  # noqa: E402


class FakeStream:
    def __init__(self):
        self.queue = asyncio.Queue()

    async def readline(self):
        return await self.queue.get()

    async def emit(self, value):
        await self.queue.put((json.dumps(value) + "\n").encode())

    async def eof(self):
        await self.queue.put(b"")


class FakeStdin:
    def __init__(self):
        self.messages = []
        self.closed = False
        self.written = asyncio.Event()

    def write(self, data):
        self.messages.append(json.loads(data.decode()))
        self.written.set()

    async def drain(self):
        return None

    def close(self):
        self.closed = True


class BrokenStdin(FakeStdin):
    async def drain(self):
        raise BrokenPipeError("password-sentinel")


class FakeProcess:
    def __init__(self):
        self.stdin = FakeStdin()
        self.stdout = FakeStream()
        self.stderr = FakeStream()
        self.returncode = None
        self._exited = asyncio.Event()

    @property
    def last_request_id(self):
        return self.stdin.messages[-1]["requestId"]

    async def emit(self, value):
        await self.stdout.emit(value)

    async def exit(self, code):
        self.returncode = code
        self._exited.set()
        await self.stdout.eof()
        await self.stderr.eof()

    async def wait(self):
        await self._exited.wait()
        return self.returncode

    def terminate(self):
        self.returncode = 0
        self._exited.set()

    def kill(self):
        self.terminate()


class ProtocolClientTest(unittest.IsolatedAsyncioTestCase):
    def test_resolves_worker_from_migpt_core_layout(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            plugin_file = root / "plugins" / "hermes" / "protocol.py"
            worker = root / "dist" / "entries" / "hermes-worker.js"
            plugin_file.parent.mkdir(parents=True)
            worker.parent.mkdir(parents=True)
            plugin_file.touch()
            worker.touch()

            with patch.object(protocol_module, "__file__", str(plugin_file)):
                resolved = WorkerClient.resolve_worker_path()

            self.assertEqual(resolved, worker.resolve())

    async def test_close_handles_a_broken_worker_pipe(self):
        process = FakeProcess()
        process.stdin = BrokenStdin()
        client = WorkerClient(
            process_factory=lambda: process,
            worker_path="worker.js",
        )
        await client.start()

        await client.close()

        self.assertIsNotNone(process.returncode)

    async def test_correlates_response_and_preserves_events(self):
        process = FakeProcess()
        events = []
        client = WorkerClient(
            process_factory=lambda: process,
            worker_path="worker.js",
            event_handler=events.append,
        )
        await client.start()
        pending = asyncio.create_task(client.request("get_status", {}))
        await asyncio.sleep(0)
        await process.emit({
            "version": 1,
            "type": "inbound_message",
            "eventId": "event-1",
            "message": {"id": "message-1"},
        })
        await process.emit({
            "version": 1,
            "type": "response",
            "requestId": process.last_request_id,
            "result": [],
        })
        self.assertEqual(await pending, [])
        self.assertEqual(events[0]["eventId"], "event-1")
        await process.exit(0)
        await client.close()

    async def test_event_handler_can_issue_worker_requests(self):
        process = FakeProcess()
        handled = asyncio.Event()
        client = WorkerClient(
            process_factory=lambda: process,
            worker_path="worker.js",
            request_timeout=0.05,
        )

        async def handle_event(_event):
            result = await client.request("get_status", {})
            if result == []:
                handled.set()

        client.set_event_handler(handle_event)
        await client.start()
        try:
            await process.emit({
                "version": 1,
                "type": "inbound_message",
                "eventId": "event-reentrant",
                "message": {"id": "message-reentrant"},
            })
            await asyncio.wait_for(process.stdin.written.wait(), timeout=0.2)
            await process.emit({
                "version": 1,
                "type": "response",
                "requestId": process.last_request_id,
                "result": [],
            })

            await asyncio.wait_for(handled.wait(), timeout=0.2)
        finally:
            await process.exit(0)
            await client.close()

    async def test_fails_pending_requests_on_exit(self):
        process = FakeProcess()
        client = WorkerClient(
            process_factory=lambda: process,
            worker_path="worker.js",
        )
        await client.start()
        pending = asyncio.create_task(client.request("get_status", {}))
        await asyncio.sleep(0)
        await process.exit(1)
        with self.assertRaises(WorkerExitedError):
            await pending
        await client.close()


if __name__ == "__main__":
    unittest.main()
