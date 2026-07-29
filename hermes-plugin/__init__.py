"""MiGPT platform, tools, command, and skill registration for Hermes Agent."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional

try:
    from .adapter import MiGPTAdapter, get_active_adapters
    from .protocol import WorkerClient
except ImportError:
    from adapter import MiGPTAdapter, get_active_adapters
    from protocol import WorkerClient


def register(ctx) -> None:
    ctx.register_platform(
        name="migpt",
        label="小米音箱",
        adapter_factory=lambda config: MiGPTAdapter(config),
        check_fn=lambda: WorkerClient.resolve_worker_path() is not None,
        emoji="🔊",
        platform_hint="小米音箱语音对话，回复应简短且适合直接朗读。",
    )
    ctx.register_tool(
        name="migpt_set_volume",
        toolset="migpt",
        schema={
            "name": "migpt_set_volume",
            "description": "设置活动小米音箱的音量。",
            "parameters": {
                "type": "object",
                "properties": {
                    "volume": {"type": "integer", "minimum": 6, "maximum": 100},
                    "accountId": {"type": "string"},
                    "device": {"type": "string"},
                },
                "required": ["volume"],
            },
        },
        handler=_set_volume_tool,
        check_fn=lambda: True,
        is_async=True,
        description="控制小爱音箱音量",
        emoji="🔊",
    )
    ctx.register_tool(
        name="migpt_get_volume",
        toolset="migpt",
        schema={
            "name": "migpt_get_volume",
            "description": "读取活动小米音箱的音量。",
            "parameters": {
                "type": "object",
                "properties": {
                    "accountId": {"type": "string"},
                    "device": {"type": "string"},
                },
            },
        },
        handler=_get_volume_tool,
        check_fn=lambda: True,
        is_async=True,
        description="读取小爱音箱音量",
        emoji="🔊",
    )
    ctx.register_skill(
        name="speaker-guidelines",
        path=Path(__file__).resolve().parent / "skills" / "speaker-guidelines" / "SKILL.md",
        description="小米音箱播报与设备工具使用规范",
    )
    ctx.register_command(
        name="migpt-status",
        handler=_status_command,
        description="查看 MiGPT 音箱连接状态",
    )


async def _set_volume_tool(args: dict[str, Any], **_kwargs) -> str:
    try:
        volume = int(args.get("volume"))
        if volume < 6 or volume > 100:
            raise ValueError("INVALID_VOLUME: volume must be between 6 and 100")
        adapter, target = _resolve_target(args.get("accountId"), args.get("device"))
        await adapter.set_volume(
            volume,
            str(target["accountId"]),
            str(target["deviceId"]),
        )
        return _json({"success": True, "volume": volume, "device": target["deviceName"]})
    except Exception as error:
        return _json({"success": False, "error": _public_error(error)})


async def _get_volume_tool(args: dict[str, Any], **_kwargs) -> str:
    try:
        adapter, target = _resolve_target(args.get("accountId"), args.get("device"))
        volume = await adapter.get_volume(
            str(target["accountId"]),
            str(target["deviceId"]),
        )
        return _json({
            "success": volume is not None,
            "volume": volume,
            "device": target["deviceName"],
        })
    except Exception as error:
        return _json({"success": False, "error": _public_error(error)})


async def _status_command(_raw_args: str = "") -> str:
    adapters = get_active_adapters()
    if not adapters:
        return _json({"success": False, "error": "NO_ACTIVE_GATEWAY"})
    devices = []
    for adapter in adapters:
        try:
            devices.extend(await adapter.get_status())
        except Exception as error:
            devices.append({"state": "error", "error": _public_error(error)})
    return _json({"success": True, "devices": devices})


def _resolve_target(
    account_id: Optional[str],
    device: Optional[str],
):
    adapters = get_active_adapters()
    if not adapters:
        raise ValueError("NO_ACTIVE_GATEWAY: MiGPT Gateway is not connected")
    matches = []
    for adapter in adapters:
        try:
            matches.append((adapter, adapter.resolve_target(account_id, device)))
        except ValueError as error:
            if not str(error).startswith("UNKNOWN_DEVICE"):
                raise
    if not matches:
        raise ValueError("UNKNOWN_DEVICE: no active MiGPT device matches")
    if len(matches) > 1:
        raise ValueError("TARGET_REQUIRED: specify accountId and device")
    return matches[0]


def _json(value: dict[str, Any]) -> str:
    return json.dumps(value, ensure_ascii=False)


def _public_error(error: Exception) -> str:
    message = str(error)
    if isinstance(error, ValueError) and message.startswith((
        "INVALID_VOLUME", "NO_ACTIVE_GATEWAY", "TARGET_REQUIRED", "UNKNOWN_DEVICE"
    )):
        return message
    code = getattr(error, "code", None)
    if isinstance(code, str) and code.isupper() and len(code) <= 64:
        return code
    return "MIGPT_REQUEST_FAILED"
