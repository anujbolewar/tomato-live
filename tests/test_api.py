import random
import time
from concurrent.futures import ThreadPoolExecutor

import httpx

from simulate import URL, auth, key, result, signed


def race(fn, n=8):
    with ThreadPoolExecutor(n) as e:
        return list(e.map(lambda _: fn(), range(n)))


def test_lifecycle():
    with httpx.Client(base_url=URL, timeout=12) as c:
        near = {"lat": random.uniform(-50, 50), "lng": -120.0}
        actors = result(
            c.post(
                "/eval/actors",
                json=dict(
                    customers=2, riders=2, restaurants=1, near=near, rider_capacity=1
                ),
            )
        )
        cust, stranger = map(auth, actors["customers"])
        shop = actors["restaurants"][0]
        a, b = actors["riders"]

        def rider(r):
            return "/riders/" + r["id"]

        def ping(r, d):
            result(
                c.post(
                    rider(r) + "/location",
                    headers=auth(r),
                    json={**near, "lng": near["lng"] + d},
                )
            )

        assert (
            c.post(rider(a) + "/location", headers=auth(b), json=near).status_code
            == 403
        )
        assert (
            c.post(
                rider(a) + "/location", headers=auth(a), json={"lat": 91, "lng": 0}
            ).status_code
            == 422
        )
        headers = {**cust, "Idempotency-Key": key()}
        data = dict(
            restaurant_id=shop["id"],
            total=1200,
            delivery_location={**near, "lng": -119.99},
        )
        orders = race(lambda: result(c.post("/orders", headers=headers, json=data)))
        assert len({o["id"] for o in orders}) == 1
        assert (
            c.post("/orders", headers=headers, json={**data, "total": 2}).status_code
            == 409
        )
        o = orders[0]
        path = "/orders/" + o["id"]
        assert c.get(path).status_code == 401
        assert c.get(path, headers=stranger).status_code == 403

        def status(s, h=auth(shop)):
            return c.post(path + "/status", headers=h, json={"status": s}).status_code

        assert status("ACCEPTED") == 409
        pay = "/payments/webhook"
        assert c.post(pay, **signed(o, int(time.time()) - 400)).status_code == 401
        payload = signed(o)
        assert (
            c.post(pay, **{**payload, "content": payload["content"] + b" "}).status_code
            == 401
        )
        assert c.post(pay, **signed({**o, "total": 500})).status_code == 409
        assert (
            sorted(race(lambda: c.post(pay, **payload).status_code))
            == [200] + [409] * 7
        )
        assert status("READY") == 409
        ping(b, 0.002)
        ping(a, 0)
        assert status("ACCEPTED") == status("READY") == 200

        def wait(r, timeout):
            end = time.monotonic() + timeout
            while time.monotonic() < end:
                for f in result(c.get(rider(r) + "/offers", headers=auth(r)))["offers"]:
                    if f["order_id"] == o["id"]:
                        return rider(r) + "/offers/" + f["offer_id"] + "/accept"
                time.sleep(0.25)
            raise AssertionError("Missing offer")

        first = wait(a, 5)
        assert c.post(first, headers=auth(b)).status_code == 403
        second = wait(b, 36)
        assert c.post(first, headers=auth(a)).status_code == 409
        assert (
            sorted(race(lambda: c.post(second, headers=auth(b)).status_code))
            == [200] + [409] * 7
        )
        assert status("PICKED_UP", auth(b)) == 200
        with c.stream("GET", path + "/track", headers=cust) as stream:
            import json

            events = (
                json.loads(line[6:])
                for line in stream.iter_lines()
                if line.startswith("data: ")
            )
            old = next(events)
            ping(b, 0.009)
            assert any(
                next(events)["eta_seconds"] < old["eta_seconds"] for _ in range(4)
            )
        for question, intent in [
            ("why is it late?", "delay"),
            ("where is my order?", "location"),
        ]:
            q = dict(order_id=o["id"], question=question)
            assert c.post("/support/ask", headers=stranger, json=q).status_code == 403
            reply = result(c.post("/support/ask", headers=cust, json=q))
            assert reply["intent"] == intent and "PICKED_UP" in reply["answer"]
        assert status("CANCELLED") == 409
        assert status("DELIVERED", auth(b)) == 200
        assert status("DELIVERED", auth(b)) == 409


def test_offline_capacity_and_cancel():
    import os

    import psycopg

    with (
        httpx.Client(base_url=URL) as c,
        psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as db,
    ):
        near = dict(lat=random.uniform(20, 60), lng=20.0)
        actors = result(
            c.post(
                "/eval/actors",
                json=dict(
                    customers=1, riders=1, restaurants=1, near=near, rider_capacity=1
                ),
            )
        )
        r = actors["riders"][0]
        s = actors["restaurants"][0]
        cust = auth(actors["customers"][0])
        path = "/riders/" + r["id"]

        def ping():
            result(c.post(path + "/location", headers=auth(r), json=near))

        ping()
        db.execute(
            "UPDATE actors SET seen=now()-interval '61 seconds' WHERE id=%s", (r["id"],)
        )

        def create():
            o = result(
                c.post(
                    "/orders",
                    headers={**cust, "Idempotency-Key": key()},
                    json=dict(total=25, restaurant_id=s["id"]),
                )
            )
            result(c.post("/payments/webhook", **signed(o)))
            for st in ["ACCEPTED", "READY"]:
                result(
                    c.post(
                        "/orders/" + o["id"] + "/status",
                        headers=auth(s),
                        json=dict(status=st),
                    )
                )
            return o["id"]

        ids = race(create, 4)

        def inbox():
            return result(c.get(path + "/offers", headers=auth(r)))["offers"]

        time.sleep(1.4)
        assert not inbox()
        ping()
        time.sleep(2)
        assert len(inbox()) == 1
        for i in ids:
            result(
                c.post(
                    "/orders/" + i + "/status",
                    headers=auth(s),
                    json=dict(status="CANCELLED"),
                )
            )
        assert not inbox()


def test_rate_limit():
    with httpx.Client(base_url=URL) as c:
        user = result(
            c.post(
                "/eval/actors",
                json=dict(
                    customers=1, riders=0, restaurants=0, near=dict(lat=0, lng=0)
                ),
            )
        )["customers"][0]
        codes = [
            c.post(
                "/support/ask",
                headers=auth(user),
                json={"order_id": "unknown", "question": "where is my order?"},
            ).status_code
            for _ in range(31)
        ]
        assert codes == [404] * 30 + [429]


def test_shared_route():
    # Two workers see both jobs as soon as the one rider comes online.
    # Distinct latitudes isolate each repetition from still-online riders.
    offset = random.uniform(-35, 30)
    for lat in range(5):
        check_shared_route(offset + lat)


def check_shared_route(lat):
    with httpx.Client(base_url=URL, timeout=18) as c:
        near = {"lat": lat, "lng": -95.0}
        group = result(
            c.post(
                "/eval/actors",
                json=dict(
                    customers=2, riders=2, restaurants=1, near=near, rider_capacity=2
                ),
            )
        )
        rider, other = group["riders"]
        shop = group["restaurants"][0]
        prefix = "/riders/" + rider["id"]
        orders = {}

        def status(oid, actor, state):
            return result(
                c.post(
                    "/orders/" + oid + "/status",
                    headers=auth(actor),
                    json={"status": state},
                )
            )

        for i, buyer in enumerate(group["customers"]):
            order = result(
                c.post(
                    "/orders",
                    headers={**auth(buyer), "Idempotency-Key": key()},
                    json=dict(
                        restaurant_id=shop["id"],
                        total=100,
                        delivery_location={**near, "lng": -94.99 + i * 0.001},
                    ),
                )
            )
            result(c.post("/payments/webhook", **signed(order)))
            oid = order["id"]
            orders[oid] = buyer
            status(oid, shop, "ACCEPTED")
            status(oid, shop, "READY")
        result(c.post(prefix + "/location", headers=auth(rider), json=near))
        for _ in range(30):
            offers = result(c.get(prefix + "/offers", headers=auth(rider)))["offers"]
            if len(offers) == 2:
                break
            time.sleep(0.25)
        assert len(offers) == 2
        assert any(f["decision"]["plan"] for f in offers)
        for f in offers:
            result(
                c.post(
                    prefix + "/offers/" + f["offer_id"] + "/accept", headers=auth(rider)
                )
            )
        assert c.get(prefix + "/route", headers=auth(other)).status_code == 403
        route = result(c.get(prefix + "/route", headers=auth(rider)))["plan"]
        assert set(route["pickups"]) == set(orders)
        assert route["drops"] == list(orders)
        for oid in route["pickups"]:
            status(oid, rider, "PICKED_UP")
        snapshots = [
            result(c.get("/orders/" + oid, headers=auth(buyer)))
            for oid, buyer in orders.items()
        ]
        assert [s["drop_sequence"] for s in snapshots] == [1, 2]
        assert snapshots[0]["eta_seconds"] < snapshots[1]["eta_seconds"]
        for oid in route["drops"]:
            status(oid, rider, "DELIVERED")
        assert result(c.get(prefix + "/route", headers=auth(rider))) == {
            "plan": None,
            "orders": [],
        }
