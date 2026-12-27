from fastapi import HTTPException

from .db import one, pool


async def limit(scope: str, maximum: int):
    """Atomic fixed window shared across API instances."""
    async with pool.connection() as c:
        row = await one(
            c,
            """INSERT INTO request_limits AS r VALUES(%s,now(),1)
    ON CONFLICT(scope) DO UPDATE SET
    hits=CASE WHEN r.started<=now()-interval '1 minute' THEN 1 ELSE r.hits+1 END,
    started=CASE WHEN r.started<=now()-interval '1 minute' THEN now() ELSE r.started END
    RETURNING hits""",
            scope,
        )
    if row["hits"] > maximum:
        raise HTTPException(429, "Too many requests. Retry in one minute.")
