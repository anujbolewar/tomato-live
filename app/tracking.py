import asyncio
import logging
import math
import os
from collections import defaultdict

import psycopg

from .dispatch import route
from .db import one, pool, url

listeners = defaultdict(set)


async def listen():
    while True:
        try:
            async with await psycopg.AsyncConnection.connect(url, autocommit=True) as c:
                await c.execute("LISTEN tracking")
                async for msg in c.notifies():
                    for event in listeners.get(msg.payload, ()):
                        event.set()
        except Exception:
            logging.getLogger(__name__).exception("Tracking reconnect")
            await asyncio.sleep(1)


def km(a, b):
    lat, lon, x, y = map(math.radians, (*a, *b))
    h = (
        math.sin((x - lat) / 2) ** 2
        + math.cos(lat) * math.cos(x) * math.sin((y - lon) / 2) ** 2
    )
    return 12742 * math.asin(min(1, math.sqrt(h)))


async def snapshot(c, oid, user, fail):
    o = await one(
        c,
        """SELECT o.id,o.status,o.total,o.paid,o.customer_id,o.restaurant_id,o.rider_id,o.items,o.created_at,o.changed,
 o.lat,o.lng,s.lat AS slat,s.lng AS slng,a.lat AS rlat,a.lng AS rlng,a.seen,
 a.seen>clock_timestamp()-interval '60 seconds' AS online,
 extract(epoch FROM clock_timestamp()-o.changed)::int AS stage_seconds
 FROM orders o JOIN actors s ON s.id=o.restaurant_id LEFT JOIN actors a ON a.id=o.rider_id WHERE o.id=%s""",
        oid,
    )
    if not o:
        fail(404, "Unknown order")
    if user["role"] != "admin" and user["sub"] != o.get(user["role"] + "_id"):
        fail(403, "Access denied")
    dest = (o.pop("lat"), o.pop("lng"))
    shop = (o.pop("slat"), o.pop("slng"))
    rider = (o.pop("rlat"), o.pop("rlng"))
    seen = o.pop("seen")
    online = o.pop("online")
    o.update(
        delivery_location=dict(zip(("lat", "lng"), dest)),
        rider_location=None,
        eta_seconds=None,
    )
    if o["rider_id"] and o["status"] in ("READY", "PICKED_UP"):
        o["rider_location"] = dict(lat=rider[0], lng=rider[1], seen=seen, online=online)
        if online:
            distance = (
                km(rider, shop) + km(shop, dest)
                if o["status"] == "READY"
                else km(rider, dest)
            )
            o["eta_seconds"] = math.ceil(distance * 180) + (
                120 if o["status"] == "READY" else 0
            )
            plan = await route(c, o["rider_id"])
            if plan and oid in plan["drops"]:
                position = plan["drops"].index(oid)
                metres = plan["total_m" if position else "first_m"]
                o["eta_seconds"] = math.ceil(metres * 0.18) + 120 * len(plan["pickups"])
                o["drop_sequence"] = position + 1
    if o["status"] == "DELIVERED":
        o["eta_seconds"] = 0
    return o


async def stream(oid, user, fail):
    import json
    import time

    event = asyncio.Event()
    keys = {oid}
    listeners[oid].add(event)
    try:
        while time.time() < user["exp"]:
            event.clear()
            async with pool.connection() as c:
                o = await snapshot(c, oid, user, fail)
            if o["rider_id"] and o["rider_id"] not in keys:
                keys.add(o["rider_id"])
                listeners[o["rider_id"]].add(event)
                event.set()
            yield "data: " + json.dumps(o, default=str) + "\n\n"
            if o["status"] in ("CANCELLED", "DELIVERED"):
                break
            try:
                await asyncio.wait_for(
                    event.wait(), 1 if os.getenv("WORKER_URL") else 5
                )
            except TimeoutError:
                pass
    finally:
        for k in keys:
            listeners[k].discard(event)
            if not listeners[k]:
                del listeners[k]
