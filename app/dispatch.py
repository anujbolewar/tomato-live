import asyncio
import logging
import os

from .db import notify, one, pool

RADIUS = int(os.getenv("RADIUS_METERS", "5000"))
# Caller holds the order lock. Each candidate lock serializes reservations
# and acceptance for that rider. A separate statement gets a fresh snapshot.
LOAD = """SELECT
 (SELECT count(*) FROM orders WHERE rider_id=%s AND status IN ('READY','PICKED_UP')) AS carrying,
 (SELECT count(*) FROM offers WHERE rider_id=%s AND state='OPEN' AND expires_at>clock_timestamp()) AS reserved"""


async def step():
    async with pool.connection() as c:
        return (await one(c, "SELECT dispatch_one(%s) AS processed", RADIUS))[
            "processed"
        ]


async def worker():
    while True:
        try:
            if not await step():
                await asyncio.sleep(0.15)
        except Exception:
            logging.getLogger(__name__).exception("Dispatch retry")
            await asyncio.sleep(0.5)


async def accept(c, rid, fid, fail):
    o = await one(
        c,
        """SELECT o.* FROM orders o JOIN offers f ON f.order_id=o.id
 WHERE f.offer_id=%s AND f.rider_id=%s FOR UPDATE OF o""",
        fid,
        rid,
    )
    if not o:
        fail(404, "Unknown offer")
    if o["status"] != "READY" or o["rider_id"]:
        fail(409, "Order unavailable")
    rider = await one(c, "SELECT capacity FROM actors WHERE id=%s FOR UPDATE", rid)
    load = await one(c, LOAD, rid, rid)
    if load["carrying"] >= rider["capacity"]:
        fail(409, "Capacity reached")
    if not await one(
        c,
        """UPDATE offers SET state='ACCEPTED' WHERE offer_id=%s AND state='OPEN'
 AND expires_at>clock_timestamp() RETURNING offer_id""",
        fid,
    ):
        fail(409, "Offer expired or closed")
    await c.execute("DELETE FROM jobs WHERE order_id=%s", (o["id"],))
    await c.execute(
        "UPDATE orders SET rider_id=%s,changed=now() WHERE id=%s", (rid, o["id"])
    )
    await notify(c, o["id"])
    return o["id"]


async def route(c, rid):
    """Replan from current position after acceptance, pickup or cancellation."""
    rows = await (
        await c.execute(
            """SELECT id,status FROM orders WHERE rider_id=%s AND status IN ('READY','PICKED_UP')
           ORDER BY changed,id LIMIT 3""",
            (rid,),
        )
    ).fetchall()
    if len(rows) != 2:
        return None
    return (
        await one(
            c, "SELECT pair_plan(%s,%s,%s) AS plan", rid, rows[0]["id"], rows[1]["id"]
        )
    )["plan"]
