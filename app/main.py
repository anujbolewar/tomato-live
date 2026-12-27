import asyncio
import hashlib
import hmac
import logging
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import jwt
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from fastapi.security import HTTPBearer
from psycopg.types.json import Jsonb
from starlette.exceptions import HTTPException as HttpError

from . import dispatch, support, tracking
from . import models as m
from .db import notify, one, pool, uid
from .limits import limit

KEY = os.environ["JWT_SECRET"]
SECRET = os.environ["WEBHOOK_SECRET"]
if len(KEY) < 32 or not SECRET:
    raise ValueError("Configure secrets")
REMOTE = os.getenv("WORKER_URL")
if os.getenv("VERCEL") and not REMOTE:
    raise ValueError("Set WORKER_URL")
if REMOTE:
    WORKER_KEY = os.environ["WORKER_KEY"]


@asynccontextmanager
async def lifespan(app):
    await pool.open()
    async with pool.connection() as c:
        await c.execute("SELECT pg_advisory_xact_lock(72181)")
        await c.execute(Path(__file__).with_name("schema.sql").read_text())
    tasks = (
        []
        if REMOTE
        else [
            asyncio.create_task(f())
            for f in (dispatch.worker, dispatch.worker, tracking.listen)
        ]
    )
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await pool.close()


app = FastAPI(title="Tomato Live", version="1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_URL", "http://localhost:8080")],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


def fail(code, msg):
    raise HTTPException(code, msg)


def error(code, msg):
    return JSONResponse({"error": {"code": code, "message": msg}}, status_code=code)


@app.exception_handler(HttpError)
async def http_error(req, e):
    return error(e.status_code, e.detail)


@app.exception_handler(RequestValidationError)
async def invalid(req, e):
    issue = e.errors()[0]
    return error(422, ".".join(map(str, issue["loc"])) + " " + issue["msg"])


@app.exception_handler(Exception)
async def unexpected(req, e):
    return error(500, "Internal server error")


def token(i, role):
    return jwt.encode(
        dict(sub=i, role=role, exp=int(time.time()) + 86400), KEY, algorithm="HS256"
    )


def roles(*allowed):
    async def auth(creds=Depends(HTTPBearer(auto_error=False))):
        if not creds:
            fail(401, "Bearer token required")
        try:
            u = jwt.decode(
                creds.credentials,
                KEY,
                algorithms=["HS256"],
                options={"require": ["sub", "exp", "role"]},
            )
        except jwt.InvalidTokenError:
            fail(401, "Invalid or expired token")
        if u["role"] not in allowed:
            fail(403, "Access denied")
        return u

    return auth


def owner(u, i):
    if u["sub"] != i:
        fail(403, "Access denied")


@app.get("/", include_in_schema=False)
async def index():
    return RedirectResponse("/docs")


@app.get("/health")
async def health():
    async with pool.connection() as c:
        await c.execute("SELECT 1")
    return {"ok": True}


@app.post("/api/eval/actors")
async def actors(body: m.Actors):
    if os.getenv("EVAL_ENABLED") != "true":
        fail(404, "Disabled")
    await limit("eval", 60)
    out = {}
    async with pool.connection() as c:
        rows = []
        for role in ["rider", "restaurant", "customer"]:
            group = out[role + "s"] = []
            for _ in range(getattr(body, role + "s")):
                i = uid()
                item = dict(id=i, token=token(i, role))
                if role == "rider":
                    item["capacity"] = body.rider_capacity
                group.append(item)
                rows.append(
                    (i, role, item.get("capacity", 0), body.near.lat, body.near.lng)
                )
        async with c.cursor() as cur:
            await cur.executemany(
                "INSERT INTO actors(id,role,capacity,lat,lng) VALUES(%s,%s,%s,%s,%s)",
                rows,
            )
    return out


@app.post("/api/orders", status_code=201)
async def create(
    body: m.Order,
    idempotency_key: str = Header(min_length=1, max_length=128),
    u=Depends(roles("customer")),
):
    if not idempotency_key.strip():
        fail(422, "Empty key")
    amount = sum(i.price * i.quantity for i in body.items) if body.items else body.total
    if not amount or amount > 10**9 or body.total not in (None, amount):
        fail(422, "Invalid total")
    fp = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
    async with pool.connection() as c:
        r = await one(
            c,
            "SELECT * FROM actors WHERE id=%s AND role='restaurant'",
            body.restaurant_id,
        )
        if not r:
            fail(404, "Unknown restaurant")
        p = body.delivery_location
        o = await one(
            c,
            """INSERT INTO orders(id,customer_id,restaurant_id,total,lat,lng,items,idem,fingerprint)
  VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(customer_id,idem) DO NOTHING RETURNING id""",
            uid(),
            u["sub"],
            r["id"],
            amount,
            p.lat if p else r["lat"],
            p.lng if p else r["lng"],
            Jsonb(body.model_dump()["items"]),
            idempotency_key,
            fp,
        )
        if not o:
            o = await one(
                c,
                "SELECT id,fingerprint FROM orders WHERE customer_id=%s AND idem=%s",
                u["sub"],
                idempotency_key,
            )
            if o["fingerprint"] != fp:
                fail(409, "Key reused with different request")
        return await tracking.snapshot(c, o["id"], u, fail)


@app.post(
    "/api/payments/webhook",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {
                    "schema": {
                        "type": "object",
                        "example": {
                            "id": "evt_1",
                            "type": "payment.succeeded",
                            "data": {"order_id": "replace-me", "amount": 15900},
                        },
                    }
                }
            },
        }
    },
)
async def payment(request: Request, x_signature: str = Header(default="")):
    """Sign the exact bytes with HMAC-SHA256 over timestamp, a dot and the JSON body. Send X-Signature as t=seconds,v1=hex. Five-minute tolerance. Replay returns 409."""
    raw = await request.body()
    try:
        parts = dict(s.split("=", 1) for s in x_signature.split(","))
        t = parts["t"]
        valid = abs(time.time() - int(t)) <= 300 and hmac.compare_digest(
            parts["v1"],
            hmac.new(SECRET.encode(), t.encode() + b"." + raw, "sha256").hexdigest(),
        )
    except (KeyError, ValueError, TypeError, OverflowError):
        valid = False
    if not valid:
        fail(401, "Invalid signature or timestamp")
    try:
        event = m.Payment.model_validate_json(raw)
    except ValueError:
        fail(422, "Invalid payment event")
    oid = event.data.order_id
    async with pool.connection() as c:
        o = await one(c, "SELECT * FROM orders WHERE id=%s FOR UPDATE", oid)
        if not o:
            fail(404, "Unknown order")
        if o["status"] != "PLACED" or o["total"] != event.data.amount:
            fail(409, "Payment mismatch or order closed")
        if not await one(
            c,
            "INSERT INTO payments VALUES(%s,%s) ON CONFLICT DO NOTHING RETURNING id",
            event.id,
            oid,
        ):
            fail(409, "Duplicate payment")
        await c.execute("UPDATE orders SET paid=true,changed=now() WHERE id=%s", (oid,))
        await notify(c, oid)
    return {"paid": True}


@app.post("/api/orders/{id}/status")
async def status(
    id: str,
    body: m.Status,
    u=Depends(roles("customer", "restaurant", "rider", "admin")),
):
    target = body.status
    async with pool.connection() as c:
        o = await one(c, "SELECT * FROM orders WHERE id=%s FOR UPDATE", id)
        if not o:
            fail(404, "Unknown order")
        role = u["role"]
        if role != "admin":
            owner(u, o[role + "_id"])
            if (
                target
                not in {
                    "restaurant": ["ACCEPTED", "READY", "CANCELLED"],
                    "customer": ["CANCELLED"],
                    "rider": ["PICKED_UP", "DELIVERED"],
                }[role]
            ):
                fail(403, "Role cannot perform transition")
        prev = o["status"]
        if target == "CANCELLED":
            if prev not in (
                ["PLACED"] if role == "customer" else ["PLACED", "ACCEPTED", "READY"]
            ):
                fail(409, "Cannot cancel")
            await c.execute("DELETE FROM jobs WHERE order_id=%s", (id,))
            await c.execute(
                "UPDATE offers SET state='CANCELLED' WHERE order_id=%s AND state='OPEN'",
                (id,),
            )
        elif {
            "PLACED": "ACCEPTED",
            "ACCEPTED": "READY",
            "READY": "PICKED_UP",
            "PICKED_UP": "DELIVERED",
        }.get(prev) != target:
            fail(409, "Illegal transition")
        elif not o["paid"] or (target == "PICKED_UP" and not o["rider_id"]):
            fail(409, "Payment or rider missing")
        await c.execute(
            "UPDATE orders SET status=%s,changed=clock_timestamp() WHERE id=%s",
            (target, id),
        )
        wake = False
        if target == "READY":
            await c.execute("INSERT INTO jobs(order_id) VALUES(%s)", (id,))
            if REMOTE:
                # Coalesce bursts. The worker stays active for >1s after an empty poll.
                wake = await one(
                    c,
                    """INSERT INTO worker_signal VALUES(1,clock_timestamp())
                    ON CONFLICT(id) DO UPDATE SET sent=clock_timestamp()
                    WHERE worker_signal.sent < clock_timestamp()-interval '750 milliseconds'
                    RETURNING id""",
                )
        await notify(c, id)
        result = await tracking.snapshot(c, id, u, fail)
    if wake:
        try:
            async with httpx.AsyncClient(
                timeout=4, transport=httpx.AsyncHTTPTransport(retries=2)
            ) as client:
                (
                    await client.post(
                        REMOTE, headers={"Authorization": "Bearer " + WORKER_KEY}
                    )
                ).raise_for_status()
        except httpx.HTTPError:
            logging.getLogger(__name__).exception("Scheduled worker will recover")
    return result


@app.post("/api/riders/{id}/location")
async def ping(id: str, body: m.Point, u=Depends(roles("rider"))):
    owner(u, id)
    async with pool.connection() as c:
        loc = await one(
            c,
            "UPDATE actors SET lat=%s,lng=%s,seen=clock_timestamp() WHERE id=%s RETURNING lat,lng,seen",
            body.lat,
            body.lng,
            id,
        )
        await notify(c, id)
        return loc


@app.get("/api/riders/{id}/offers")
async def offers(id: str, u=Depends(roles("rider"))):
    owner(u, id)
    async with pool.connection() as c:
        return {
            "offers": await (
                await c.execute(
                    "SELECT offer_id,order_id,expires_at,decision FROM offers WHERE rider_id=%s AND state='OPEN' AND expires_at>clock_timestamp() ORDER BY expires_at",
                    (id,),
                )
            ).fetchall()
        }


@app.post("/api/riders/{id}/offers/{offerId}/accept")
async def accept(id: str, offerId: str, u=Depends(roles("rider"))):
    owner(u, id)
    async with pool.connection() as c:
        oid = await dispatch.accept(c, id, offerId, fail)
        return await tracking.snapshot(c, oid, u, fail)


@app.get("/api/orders/{id}")
async def get_order(
    id: str, u=Depends(roles("admin", "customer", "restaurant", "rider"))
):
    async with pool.connection() as c:
        return await tracking.snapshot(c, id, u, fail)


@app.get(
    "/api/orders/{id}/track",
    responses={200: {"content": {"text/event-stream": {}}}},
    response_class=StreamingResponse,
)
async def track(id: str, u=Depends(roles("customer", "admin"))):
    async with pool.connection() as c:
        await tracking.snapshot(c, id, u, fail)
    return StreamingResponse(
        tracking.stream(id, u, fail),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/support/ask")
async def ask(body: m.Question, u=Depends(roles("customer", "admin"))):
    await limit("support:" + u["sub"], 30)
    async with pool.connection() as c:
        return await support.ask(c, body.order_id, body.question, u, fail)


@app.get("/api/riders/{id}/route")
async def route(id: str, u=Depends(roles("rider"))):
    owner(u, id)
    async with pool.connection() as c:
        plan = await dispatch.route(c, id)
        stops = await (
            await c.execute(
                """SELECT o.id,o.status,s.lat AS pickup_lat,s.lng AS pickup_lng,
        o.lat AS drop_lat,o.lng AS drop_lng FROM orders o JOIN actors s ON o.restaurant_id=s.id
        WHERE o.rider_id=%s AND o.status IN ('READY','PICKED_UP') ORDER BY o.changed,o.id""",
                (id,),
            )
        ).fetchall()
        return {"plan": plan, "orders": stops}
