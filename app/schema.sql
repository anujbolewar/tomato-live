CREATE EXTENSION IF NOT EXISTS cube;
CREATE EXTENSION IF NOT EXISTS earthdistance;
CREATE TABLE IF NOT EXISTS actors(
 id text PRIMARY KEY, role text NOT NULL, capacity int NOT NULL DEFAULT 0,
 lat float8, lng float8, seen timestamptz
);
CREATE INDEX IF NOT EXISTS nearby ON actors USING gist(ll_to_earth(lat,lng)) WHERE role='rider';
CREATE TABLE IF NOT EXISTS orders(
 id text PRIMARY KEY, customer_id text REFERENCES actors, restaurant_id text REFERENCES actors,
 rider_id text REFERENCES actors, status text NOT NULL DEFAULT 'PLACED', paid boolean NOT NULL DEFAULT false,
 total bigint NOT NULL, lat float8 NOT NULL, lng float8 NOT NULL, items jsonb NOT NULL,
 idem text NOT NULL, fingerprint text NOT NULL, created_at timestamptz DEFAULT now(),
 changed timestamptz DEFAULT now(), UNIQUE(customer_id,idem)
);
CREATE INDEX IF NOT EXISTS active_load ON orders(rider_id) WHERE status IN ('READY','PICKED_UP');
CREATE TABLE IF NOT EXISTS payments(id text PRIMARY KEY, order_id text UNIQUE REFERENCES orders);
CREATE TABLE IF NOT EXISTS jobs(order_id text PRIMARY KEY REFERENCES orders, due timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS due_jobs ON jobs(due);
CREATE TABLE IF NOT EXISTS offers(
 offer_id text PRIMARY KEY, order_id text REFERENCES orders, rider_id text REFERENCES actors,
 expires_at timestamptz NOT NULL, state text DEFAULT 'OPEN'
);
CREATE UNIQUE INDEX IF NOT EXISTS one_offer ON offers(order_id) WHERE state='OPEN';
CREATE INDEX IF NOT EXISTS inbox ON offers(rider_id) WHERE state='OPEN';
CREATE INDEX IF NOT EXISTS attempted ON offers(order_id,expires_at);

CREATE OR REPLACE FUNCTION dispatch_one(radius integer) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE job record; candidate record; slots integer; deadline timestamptz;
BEGIN
 SELECT o.id,r.lat,r.lng INTO job FROM jobs j JOIN orders o ON o.id=j.order_id
 JOIN actors r ON r.id=o.restaurant_id WHERE j.due<=now()
 ORDER BY j.due LIMIT 1 FOR UPDATE OF o SKIP LOCKED;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT FROM jobs WHERE order_id=job.id AND due<=now()) THEN RETURN true; END IF;
 UPDATE offers SET state='EXPIRED' WHERE order_id=job.id AND state='OPEN' AND expires_at<=clock_timestamp();
 FOR candidate IN WITH origin AS (SELECT ll_to_earth(job.lat,job.lng) AS pt)
  SELECT a.id FROM actors a,origin WHERE role='rider' AND seen>now()-interval '60 seconds'
  AND earth_box(pt,radius) @> ll_to_earth(lat,lng)
  AND earth_distance(pt,ll_to_earth(lat,lng))<=radius
  AND NOT EXISTS (SELECT FROM offers f WHERE f.order_id=job.id AND f.rider_id=a.id AND f.expires_at>now()-interval '30 seconds')
  AND capacity > (SELECT count(*) FROM orders WHERE rider_id=a.id AND status IN ('READY','PICKED_UP'))
    + (SELECT count(*) FROM offers WHERE rider_id=a.id AND state='OPEN' AND expires_at>now())
  ORDER BY earth_distance(pt,ll_to_earth(lat,lng)),a.id LIMIT 16
 LOOP
   SELECT capacity INTO slots FROM actors WHERE id=candidate.id AND seen>clock_timestamp()-interval '60 seconds' FOR UPDATE SKIP LOCKED;
   IF NOT FOUND THEN CONTINUE; END IF;
   IF slots <= (SELECT count(*) FROM orders WHERE rider_id=candidate.id AND status IN ('READY','PICKED_UP'))
     + (SELECT count(*) FROM offers WHERE rider_id=candidate.id AND state='OPEN' AND expires_at>clock_timestamp())
   THEN CONTINUE; END IF;
   deadline:=clock_timestamp()+interval '30 seconds';
   INSERT INTO offers VALUES(gen_random_uuid()::text,job.id,candidate.id,deadline,'OPEN');
   UPDATE jobs SET due=deadline WHERE order_id=job.id;
   RETURN true;
 END LOOP;
 UPDATE jobs SET due=clock_timestamp()+interval '1 second' WHERE order_id=job.id;
 RETURN true;
END $$;

CREATE TABLE IF NOT EXISTS request_limits(
 scope text PRIMARY KEY, started timestamptz NOT NULL, hits int NOT NULL
);
CREATE TABLE IF NOT EXISTS worker_signal(
 id integer PRIMARY KEY, sent timestamptz NOT NULL
);
