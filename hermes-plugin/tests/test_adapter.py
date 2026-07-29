import sys
import types
import unittest
import importlib.util
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace


def install_hermes_stubs():
    gateway = types.ModuleType("gateway")
    platforms = types.ModuleType("gateway.platforms")
    base = types.ModuleType("gateway.platforms.base")
    config = types.ModuleType("gateway.config")

    class Platform(str):
        pass

    @dataclass
    class SessionSource:
        platform: object
        chat_id: str
        chat_name: str = None
        chat_type: str = "dm"
        user_id: str = None
        user_name: str = None

    @dataclass
    class MessageEvent:
        text: str
        message_type: object = None
        source: object = None
        raw_message: object = None
        message_id: str = None
        channel_prompt: str = None
        metadata: dict = None
        timestamp: object = None

    class MessageType:
        TEXT = "text"

    @dataclass
    class SendResult:
        success: bool
        message_id: str = None
        error: str = None

    class BasePlatformAdapter:
        def __init__(self, config, platform):
            self.config = config
            self.platform = platform
            self.events = []
            self.is_connected = False

        def _mark_connected(self):
            self.is_connected = True

        def _mark_disconnected(self):
            self.is_connected = False

        def build_source(self, **kwargs):
            return SessionSource(platform=self.platform, **kwargs)

        async def handle_message(self, event):
            self.events.append(event)

    base.BasePlatformAdapter = BasePlatformAdapter
    base.MessageEvent = MessageEvent
    base.MessageType = MessageType
    base.SendResult = SendResult
    config.Platform = Platform
    sys.modules.update({
        "gateway": gateway,
        "gateway.platforms": platforms,
        "gateway.platforms.base": base,
        "gateway.config": config,
    })


install_hermes_stubs()
PLUGIN_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN_DIR))

from adapter import MiGPTAdapter, normalize_accounts  # noqa: E402


class FakeClient:
    def __init__(self):
        self.handler = None
        self.requests = []
        self.closed = False

    def set_event_handler(self, handler):
        self.handler = handler

    async def start(self):
        return None

    async def request(self, command, payload):
        self.requests.append((command, payload))
        if command == "start":
            return {"devices": [
                {"accountId": "main", "deviceId": "kitchen", "deviceName": "厨房音箱"}
            ]}
        return None

    async def close(self):
        self.closed = True


class FailingClient(FakeClient):
    async def request(self, command, payload):
        if command == "play_text":
            raise RuntimeError("password-sentinel")
        return await super().request(command, payload)


def config(devices=None):
    return SimpleNamespace(extra={
        "userId": "user",
        "password": "secret",
        "devices": devices or ["kitchen"],
    })


class AdapterTest(unittest.IsolatedAsyncioTestCase):
    async def test_maps_inbound_event_with_ephemeral_prompt_and_stable_chat(self):
        client = FakeClient()
        adapter = MiGPTAdapter(config(), client_factory=lambda **_kwargs: client)
        self.assertTrue(await adapter.connect())

        await client.handler({
            "version": 1,
            "type": "inbound_message",
            "eventId": "event-1",
            "message": {
                "id": "message-1",
                "accountId": "main",
                "deviceId": "kitchen",
                "deviceName": "厨房音箱",
                "text": "在吗",
                "timestamp": 20,
            },
        })

        event = adapter.events[0]
        self.assertEqual(event.source.chat_id, "main:kitchen")
        self.assertEqual(event.message_id, "message-1")
        self.assertIn("适合直接朗读", event.channel_prompt)
        self.assertNotRegex(event.channel_prompt, r"已发送到|邮箱|微信")
        await adapter.disconnect()

    async def test_send_targets_the_device_from_stable_chat_id(self):
        client = FakeClient()
        adapter = MiGPTAdapter(config(), client_factory=lambda **_kwargs: client)
        await adapter.connect()
        result = await adapter.send("main:kitchen", "你好")
        self.assertTrue(result.success)
        self.assertEqual(client.requests[-1], (
            "play_text",
            {"accountId": "main", "deviceId": "kitchen", "text": "你好"},
        ))
        await adapter.disconnect()

    async def test_send_does_not_expose_internal_worker_errors(self):
        client = FailingClient()
        adapter = MiGPTAdapter(config(), client_factory=lambda **_kwargs: client)
        await adapter.connect()

        result = await adapter.send("main:kitchen", "你好")

        self.assertFalse(result.success)
        self.assertNotIn("password-sentinel", result.error)
        await adapter.disconnect()

    async def test_requires_a_target_when_multiple_devices_are_active(self):
        client = FakeClient()
        adapter = MiGPTAdapter(config(["kitchen", "bedroom"]), client_factory=lambda **_kwargs: client)
        adapter.devices = [
            {"accountId": "main", "deviceId": "kitchen", "deviceName": "厨房"},
            {"accountId": "main", "deviceId": "bedroom", "deviceName": "卧室"},
        ]
        with self.assertRaisesRegex(ValueError, "TARGET_REQUIRED"):
            adapter.resolve_target()


class AccountNormalizationTest(unittest.TestCase):
    def test_omits_unset_optional_values_from_worker_payload(self):
        [account] = normalize_accounts({
            "userId": "user",
            "password": "secret",
            "devices": ["kitchen"],
        })

        self.assertNotIn("name", account)
        self.assertNotIn("passToken", account)
        self.assertNotIn("volume", account)
        self.assertNotIn("systemPrompt", account)


class PluginRegistrationTest(unittest.TestCase):
    def test_registers_platform_tools_skill_and_command(self):
        spec = importlib.util.spec_from_file_location(
            "migpt_hermes_plugin",
            PLUGIN_DIR / "__init__.py",
            submodule_search_locations=[str(PLUGIN_DIR)],
        )
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        calls = []

        class Context:
            def __getattr__(self, name):
                return lambda **kwargs: calls.append((name, kwargs))

        module.register(Context())
        self.assertEqual([name for name, _kwargs in calls], [
            "register_platform",
            "register_tool",
            "register_tool",
            "register_skill",
            "register_command",
        ])
        self.assertEqual(calls[0][1]["name"], "migpt")
        self.assertEqual(
            [calls[1][1]["name"], calls[2][1]["name"]],
            ["migpt_set_volume", "migpt_get_volume"],
        )


if __name__ == "__main__":
    unittest.main()
