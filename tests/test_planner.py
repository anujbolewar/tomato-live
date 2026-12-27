import os

import psycopg


def test_planner_under_pressure():
    # Force a pair over a slightly nearer idle rider, then verify the
    # ranking changes when the zone has spare riders.
    with psycopg.connect(os.environ["DATABASE_URL"]) as c:
        for table in ("actors", "orders", "jobs", "offers"):
            c.execute(f"CREATE TEMP TABLE {table} (LIKE public.{table} INCLUDING ALL)")
        c.execute("SET LOCAL search_path TO pg_temp,public")
        c.execute("""INSERT INTO pg_temp.actors VALUES
          ('a','rider',2,0,.005,now()),('b','rider',2,0,.001,now()),
          ('s','restaurant',0,0,0,NULL)""")
        c.execute("""INSERT INTO pg_temp.orders(id,restaurant_id,status,paid,total,lat,lng,items,idem,fingerprint)
          SELECT i::text,'s','READY',true,5,0,.02+i*.001,'[]',i::text,'x' FROM generate_series(1,4) i""")
        c.execute("UPDATE pg_temp.orders SET rider_id='a' WHERE id='1'")

        def match():
            c.execute("INSERT INTO pg_temp.jobs(order_id) VALUES('2')")
            assert c.execute("SELECT dispatch_one(5000)").fetchone()[0]
            return c.execute("SELECT rider_id,decision FROM pg_temp.offers").fetchone()

        rider, d = match()
        assert rider == "a" and d["surge"] and d["radius_m"] == 7500
        assert d["plan"]["drops"] == ["1", "2"] and d["plan"]["saved_m"] > 0
        c.execute("TRUNCATE pg_temp.jobs,pg_temp.offers")
        c.execute("DELETE FROM pg_temp.orders WHERE id IN ('3','4')")
        rider, d = match()
        assert rider == "b" and not d["surge"] and d["radius_m"] == 5000
        c.execute("TRUNCATE pg_temp.jobs,pg_temp.offers")
        c.execute("UPDATE pg_temp.orders SET lng=-.04 WHERE id='2'")
        assert match()[1]["plan"] is None
        c.execute("UPDATE pg_temp.orders SET status='PICKED_UP' WHERE id='1'")
        p = c.execute("SELECT pair_plan('a','1','2')").fetchone()[0]
        assert p["pickups"] == ["2"]
