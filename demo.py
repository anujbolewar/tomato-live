"""Drive one synthetic delivery for the tracking UI."""

import random
import time

import httpx

from simulate import URL, auth, key, result, signed


def demo(c):
    point = {"lat": random.uniform(12, 25), "lng": 76.0}
    group = result(
        c.post(
            "/eval/actors",
            json={
                "near": point,
                "restaurants": 1,
                "riders": 1,
                "customers": 1,
                "rider_capacity": 2,
            },
        )
    )
    buyer, shop, rider = [group[k][0] for k in ("customers", "restaurants", "riders")]
    path = "/riders/" + rider["id"]

    def move(step):
        result(
            c.post(
                path + "/location",
                json={**point, "lng": 76 + step * 0.001},
                headers=auth(rider),
            )
        )

    move(0)
    order = result(
        c.post(
            "/orders",
            json={
                "total": 15900,
                "restaurant_id": shop["id"],
                "delivery_location": {**point, "lng": 76.018},
            },
            headers={**auth(buyer), "Idempotency-Key": key()},
        )
    )
    print("Order ID", order["id"], "\nCustomer token", buyer["token"], flush=True)

    def change(actor, status):
        result(
            c.post(
                "/orders/" + order["id"] + "/status",
                headers=auth(actor),
                json={"status": status},
            )
        )
        print(status, flush=True)

    result(c.post("/payments/webhook", **signed(order)))
    change(shop, "ACCEPTED")
    time.sleep(5)
    change(shop, "READY")
    for _ in range(40):
        offers = result(c.get(path + "/offers", headers=auth(rider)))["offers"]
        if offers:
            result(
                c.post(
                    path + "/offers/" + offers[0]["offer_id"] + "/accept",
                    headers=auth(rider),
                )
            )
            break
        time.sleep(0.5)
    else:
        raise TimeoutError("No offer within 20s")
    change(rider, "PICKED_UP")
    for i in range(1, 19):
        time.sleep(5)
        move(i)
    change(rider, "DELIVERED")


if __name__ == "__main__":
    with httpx.Client(base_url=URL, timeout=20) as client:
        demo(client)
