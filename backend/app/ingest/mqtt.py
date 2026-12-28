"""MQTT subscriber: `python -m app.ingest.mqtt` with MQTT_HOST set.

Topic    factorypulse/{factory}/{line}/{machine}/{sensor kind}     e.g. factorypulse/F1/L1/M-104/vib
Payload  {"ts": "2026-12-19T07:00:00", "value": 4.31}
"""

import json
import logging
import math
from datetime import datetime

import paho.mqtt.client as mqtt

from ..config import MQTT_HOST, MQTT_PORT, MQTT_TOPIC
from ..db import SessionLocal
from .store import receive

log = logging.getLogger("factorypulse.mqtt")
KINDS = {"vib", "temp", "pres", "cur"}


def parse(topic: str, payload: bytes) -> tuple[str, datetime, float]:
    """Turn one message into (sensor id, time, value). Raises ValueError on anything malformed."""
    parts = topic.split("/")
    if len(parts) != 5 or parts[0] != "factorypulse" or parts[4] not in KINDS:
        raise ValueError(f"unexpected topic {topic!r}")
    try:
        body = json.loads(payload)
        ts, value = datetime.fromisoformat(body["ts"]), float(body["value"])
    except (KeyError, TypeError, json.JSONDecodeError) as exc:
        raise ValueError(f"unreadable payload on {topic}") from exc
    if not math.isfinite(value):
        raise ValueError(f"non-finite value on {topic}")
    return f"{parts[3]}-{parts[4]}", ts.replace(tzinfo=None), value


def on_message(_client, _userdata, message):
    try:
        reading = parse(message.topic, message.payload)
    except ValueError as exc:
        log.warning("dropped: %s", exc)
        return
    with SessionLocal() as db:
        try:
            _, rejected = receive(db, [reading])
        except ValueError as exc:
            log.warning("dropped: %s", exc)
            return
    if rejected:
        log.warning("dropped: unknown sensor %s", reading[0])


def main():
    if not MQTT_HOST:
        raise SystemExit("Set MQTT_HOST to the broker address")
    logging.basicConfig(level=logging.INFO)
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.on_message = on_message
    client.on_connect = lambda c, *_: c.subscribe(MQTT_TOPIC, qos=1)
    client.connect(MQTT_HOST, MQTT_PORT)
    client.loop_forever()


if __name__ == "__main__":
    main()
