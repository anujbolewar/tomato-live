"""Run against an isolated evaluation deployment."""

import asyncio
import hmac
import json
import os
import random
import time
import uuid
from collections import Counter

import httpx

URL = os.getenv("BASE_URL", "http://localhost:8123") + "/api"


def key():
    return uuid.uuid4().hex


def auth(a):
    return {"Authorization": "Bearer " + a["token"]}


def signed(o, t=None):
    t = t or int(time.time())
    raw = json.dumps(
        dict(
            id=key(),
            type="payment.succeeded",
            data=dict(order_id=o["id"], amount=o["total"]),
        )
    ).encode()
    sig = hmac.new(
        os.environ["WEBHOOK_SECRET"].encode(), str(t).encode() + b"." + raw, "sha256"
    ).hexdigest()
    return dict(
        content=raw,
        headers={"X-Signature": f"t={t},v1={sig}", "Content-Type": "application/json"},
    )


def result(r):
    if not r.is_success:
        raise RuntimeError(r.status_code, r.text[:200])
    return r.json()


async def simulate(n):
    start = time.monotonic()
    near = {"lat": random.uniform(15, 22), "lng": 73.85}
    async with httpx.AsyncClient(
        base_url=URL,
        timeout=30,
        limits=httpx.Limits(max_connections=35, max_keepalive_connections=35),
    ) as c:
        actors = result(
            await c.post(
                "/eval/actors",
                json=dict(
                    riders=100, customers=10, restaurants=5, near=near, rider_capacity=2
                ),
            )
        )
        riders = actors["riders"]

        async def move(a):
            result(
                await c.post(
                    "/riders/" + a["id"] + "/location",
                    headers=auth(a),
                    json=dict(
                        lat=near["lat"] + random.uniform(-0.01, 0.01),
                        lng=near["lng"] + random.uniform(-0.01, 0.01),
                    ),
                )
            )

        async def heartbeat():
            while True:
                await asyncio.sleep(5)
                await asyncio.gather(*map(move, riders))

        await asyncio.gather(*map(move, riders))
        task = asyncio.create_task(heartbeat())

        async def transition(a, i, s):
            return result(
                await c.post(f"/orders/{i}/status", json={"status": s}, headers=auth(a))
            )

        async def create(j):
            user, shop = actors["customers"][j % 10], actors["restaurants"][j % 5]
            o = result(
                await c.post(
                    "/orders",
                    headers={**auth(user), "Idempotency-Key": key()},
                    json=dict(
                        total=2500,
                        restaurant_id=shop["id"],
                        delivery_location=dict(
                            lat=near["lat"] + 0.012, lng=near["lng"] + 0.0001 * (j % 10)
                        ),
                    ),
                )
            )
            result(await c.post("/payments/webhook", **signed(o)))
            for s in ["ACCEPTED", "READY"]:
                await transition(shop, o["id"], s)
            return o["id"], user

        orders = dict(await asyncio.gather(*map(create, range(n))))
        seen = {}
        active = Counter()
        peak = 0

        async def poll(a):
            nonlocal peak
            path = "/riders/" + a["id"] + "/offers"
            for f in result(await c.get(path, headers=auth(a)))["offers"]:
                i = f["order_id"]
                if i not in orders:
                    continue
                responses = await asyncio.gather(
                    *(
                        c.post(path + "/" + f["offer_id"] + "/accept", headers=auth(a))
                        for _ in range(2)
                    )
                )
                assert sorted(r.status_code for r in responses) == [200, 409], responses
                assert i not in seen
                seen[i] = a
                active[a["id"]] += 1
                peak = max(peak, active[a["id"]])
                assert peak <= 2

        async def finish(i):
            a = seen[i]
            await transition(a, i, "PICKED_UP")
            await transition(a, i, "DELIVERED")
            active[a["id"]] -= 1
            o = result(await c.get("/orders/" + i, headers=auth(orders[i])))
            assert o["status"] == "DELIVERED" and o["rider_id"] == a["id"]

        while len(seen) < n:
            if time.monotonic() - start > 120:
                raise TimeoutError(len(seen))
            before = set(seen)
            await asyncio.gather(*map(poll, riders))
            await asyncio.gather(*map(finish, set(seen) - before))
            await asyncio.sleep(0.25)
        if task.done():
            task.result()
        task.cancel()
        print(
            f"{len(seen)} delivered, peak load {peak}, zero duplicate wins, {time.monotonic() - start:.2f}s"
        )


if __name__ == "__main__":
    asyncio.run(simulate(int(os.getenv("ORDERS", "200"))))
