"""Native Hermes Gateway adapter for Xiaomi XiaoAi speakers."""

from __future__ import annotations

import logging
import time
import uuid
import weakref
from datetime import datetime
from typing import Any, Optional
from urllib.parse import quote, unquote

from gateway.config import Platform
from gateway.platforms.base import (
    BasePlatformAdapter,
    MessageEvent,
    MessageType,
    SendResult,
)

try:
    from .protocol import WorkerClient, WorkerProtocolError
except ImportError:
    from protocol import WorkerClient, WorkerProtocolError

logger = logging.getLogger(__name__)
_ACTIVE_ADAPTERS: weakref.WeakSet = weakref.WeakSet()


class MiGPTAdapter(BasePlatformAdapter):
    supports_code_blocks = False
    splits_long_messages = True

    def __init__(self, config, *, client_factory=WorkerClient, **_kwargs):
        super().__init__(config=config, platform=Platform("migpt"))
        extra = getattr(config, "extra", {}) or {}
        self.accounts = normalize_accounts(extra)
        self.devices: list[dict[str, Any]] = []
        self._client = client_factory(
            worker_path=extra.get("worker_path"),
            node_binary=extra.get("node_binary"),
            request_timeout=float(extra.get("request_timeout", 30)),
        )
        self._client.set_event_handler(self._handle_worker_event)

    @property
    def name(self) -> str:
        return "MiGPT"

    async def connect(self, *, is_reconnect: bool = False) -> bool:
        del is_reconnect
        try:
            await self._client.start()
            await self._client.request("initialize", {"accounts": self.accounts})
            result = await self._client.request("start", {}) or {}
            self.devices = list(result.get("devices", []))
            self._mark_connected()
            _ACTIVE_ADAPTERS.add(self)
            return True
        except Exception as error:
            logger.error("MiGPT: Worker connection failed: %s", _public_error(error))
            set_fatal = getattr(self, "_set_fatal_error", None)
            if set_fatal:
                set_fatal("worker_connect_failed", _public_error(error), retryable=True)
            await self._client.close()
            return False

    async def disconnect(self) -> None:
        _ACTIVE_ADAPTERS.discard(self)
        await self._client.close()
        self._mark_disconnected()

    async def send(
        self,
        chat_id: str,
        content: str,
        reply_to: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
    ) -> SendResult:
        del reply_to, metadata
        try:
            account_id, device_id = parse_chat_id(chat_id)
            await self._client.request("play_text", {
                "accountId": account_id,
                "deviceId": device_id,
                "text": content,
            })
            return SendResult(success=True, message_id=f"migpt:{uuid.uuid4()}")
        except Exception as error:
            return SendResult(success=False, error=_public_error(error))

    def resolve_target(
        self,
        account_id: Optional[str] = None,
        device: Optional[str] = None,
    ) -> dict[str, Any]:
        candidates = [entry for entry in self.devices if (
            (not account_id or entry.get("accountId") == account_id)
            and (
                not device
                or entry.get("deviceId") == device
                or entry.get("deviceName") == device
            )
        )]
        if not candidates:
            raise ValueError("UNKNOWN_DEVICE: no active MiGPT device matches")
        if len(candidates) > 1:
            raise ValueError("TARGET_REQUIRED: specify accountId and device")
        return candidates[0]

    async def get_volume(
        self,
        account_id: Optional[str] = None,
        device: Optional[str] = None,
    ) -> Optional[int]:
        target = self.resolve_target(account_id, device)
        result = await self._client.request("get_volume", worker_target(target)) or {}
        return result.get("volume")

    async def set_volume(
        self,
        volume: int,
        account_id: Optional[str] = None,
        device: Optional[str] = None,
    ) -> None:
        target = self.resolve_target(account_id, device)
        await self._client.request("set_volume", {
            **worker_target(target),
            "volume": volume,
        })

    async def get_status(self) -> list[dict[str, Any]]:
        result = await self._client.request("get_status", {}) or {}
        self.devices = list(result.get("devices", []))
        return self.devices

    async def _handle_worker_event(self, event: dict[str, Any]) -> None:
        event_type = event.get("type")
        if event_type == "status_changed":
            self._update_status(event.get("status") or {})
            return
        if event_type != "inbound_message":
            return
        message = event.get("message") or {}
        account_id = str(message.get("accountId", ""))
        device_id = str(message.get("deviceId", ""))
        device_name = str(message.get("deviceName") or device_id)
        text = str(message.get("text", "")).strip()
        if not account_id or not device_id or not text:
            return
        chat_id = build_chat_id(account_id, device_id)
        source = self.build_source(
            chat_id=chat_id,
            chat_name=device_name,
            chat_type="dm",
            user_id=device_id,
            user_name=device_name,
        )
        timestamp = message.get("timestamp")
        seconds = float(timestamp or time.time())
        if seconds > 100_000_000_000:
            seconds /= 1000
        event_message = MessageEvent(
            text=text,
            message_type=MessageType.TEXT,
            source=source,
            raw_message=message,
            message_id=str(message.get("id") or event.get("eventId") or uuid.uuid4()),
            channel_prompt=build_channel_prompt(device_name, self._system_prompt(account_id)),
            metadata={"accountId": account_id, "deviceId": device_id},
            timestamp=datetime.fromtimestamp(seconds),
        )
        await self.handle_message(event_message)

    def _update_status(self, status: dict[str, Any]) -> None:
        key = (status.get("accountId"), status.get("deviceId"))
        self.devices = [entry for entry in self.devices if (
            (entry.get("accountId"), entry.get("deviceId")) != key
        )]
        if all(key):
            self.devices.append(status)

    def _system_prompt(self, account_id: str) -> Optional[str]:
        for account in self.accounts:
            if account["accountId"] == account_id:
                return account.get("systemPrompt")
        return None


def get_active_adapters() -> list[MiGPTAdapter]:
    return [adapter for adapter in _ACTIVE_ADAPTERS if adapter.is_connected]


def build_chat_id(account_id: str, device_id: str) -> str:
    return f"{quote(account_id, safe='')}:{quote(device_id, safe='')}"


def parse_chat_id(chat_id: str) -> tuple[str, str]:
    try:
        account_id, device_id = chat_id.split(":", 1)
    except ValueError as error:
        raise ValueError("INVALID_TARGET: expected accountId:deviceId") from error
    account_id, device_id = unquote(account_id), unquote(device_id)
    if not account_id or not device_id:
        raise ValueError("INVALID_TARGET: expected accountId:deviceId")
    return account_id, device_id


def worker_target(device: dict[str, Any]) -> dict[str, str]:
    return {
        "accountId": str(device["accountId"]),
        "deviceId": str(device["deviceId"]),
    }


def normalize_accounts(extra: dict[str, Any]) -> list[dict[str, Any]]:
    configured = extra.get("accounts")
    if isinstance(configured, dict):
        entries = configured.items()
    elif isinstance(configured, list):
        entries = ((str(item.get("accountId", index)), item) for index, item in enumerate(configured))
    else:
        entries = ((str(extra.get("accountId", "default")), extra),)

    accounts = []
    for account_id, override in entries:
        merged = {**extra, **(override or {})}
        merged.pop("accounts", None)
        account = {
            "accountId": account_id,
            "enabled": bool(merged.get("enabled", True)),
            "name": merged.get("name"),
            "userId": merged.get("userId"),
            "password": merged.get("password"),
            "passToken": merged.get("passToken"),
            "devices": list(merged.get("devices") or []),
            "speakerControl": merged.get("speakerControl", "mina"),
            "heartbeat": int(merged.get("heartbeat", 1000)),
            "timeout": int(merged.get("timeout", 5000)),
            "streaming": bool(merged.get("streaming", True)),
            "textChunkLimit": int(merged.get("textChunkLimit", 200)),
            "volume": merged.get("volume"),
            "debug": bool(merged.get("debug", False)),
            "systemPrompt": merged.get("systemPrompt"),
            "announceOnStart": bool(merged.get("announceOnStart", False)),
            "startupMessage": merged.get("startupMessage", "MiGPT 已上线，随时为您服务"),
            "acknowledgeOnReceive": bool(merged.get("acknowledgeOnReceive", False)),
            "receiveMessage": merged.get("receiveMessage", "收到，处理中"),
        }
        accounts.append({key: value for key, value in account.items() if value is not None})
    return accounts


def build_channel_prompt(device_name: str, custom: Optional[str] = None) -> str:
    parts = [
        f"你正在通过小米音箱“{device_name}”与用户对话。",
        "回复应简短、自然、口语化，只包含适合直接朗读的文字。",
        "不要输出代码、Markdown、原始网址或复杂表格。",
        "如果内容不适合完整播报，请如实说明当前无法通过音箱完整呈现。",
        "除非工具确实完成了操作，否则不要声称已经发送、保存或通知到其他渠道。",
    ]
    if custom and custom.strip():
        parts.append(custom.strip())
    return "\n".join(parts)


def _public_error(error: Exception) -> str:
    if isinstance(error, WorkerProtocolError):
        return f"{error.code}: {error}"
    if isinstance(error, ValueError):
        return str(error)
    return "MIGPT_REQUEST_FAILED"
