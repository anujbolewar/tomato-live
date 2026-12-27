import os
import uuid

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

url = os.environ["DATABASE_URL"]
pool = AsyncConnectionPool(
    url,
    open=False,
    min_size=2,
    max_size=24,
    kwargs={"row_factory": dict_row, "prepare_threshold": None},
)


def uid():
    return uuid.uuid4().hex


async def one(c, sql, *params):
    return await (await c.execute(sql, params)).fetchone()


async def notify(c, key):
    await c.execute("SELECT pg_notify('tracking',%s)", (key,))
