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

ALTER TABLE offers ADD COLUMN IF NOT EXISTS decision jsonb;
CREATE INDEX IF NOT EXISTS pending_pickups ON orders(restaurant_id) WHERE status='READY' AND rider_id IS NULL;

-- Enumerate both pickup orders and both delivery orders. IDs stay inside
-- the rider's authorized route. Distances are metres along great circles.
CREATE OR REPLACE FUNCTION pair_plan(rid text, first_id text, second_id text)
RETURNS jsonb LANGUAGE sql STABLE AS $$
 WITH pts AS (
 SELECT ll_to_earth(r.lat,r.lng) start_pt,
 ll_to_earth(sa.lat,sa.lng) pa,ll_to_earth(sb.lat,sb.lng) pb,
 ll_to_earth(a.lat,a.lng) da,ll_to_earth(b.lat,b.lng) db,
 a.status='READY' need_a,b.status='READY' need_b
 FROM actors r JOIN orders a ON a.id=first_id JOIN orders b ON b.id=second_id
 JOIN actors sa ON sa.id=a.restaurant_id JOIN actors sb ON sb.id=b.restaurant_id
 WHERE r.id=rid
 ), routes AS (
 SELECT *, CASE WHEN flip THEN second_id ELSE first_id END p1,
 CASE WHEN flip THEN first_id ELSE second_id END p2,
 CASE WHEN rev THEN second_id ELSE first_id END d1,
 CASE WHEN rev THEN first_id ELSE second_id END d2,
 CASE WHEN flip THEN pb ELSE pa END pickup1,
 CASE WHEN flip THEN pa ELSE pb END pickup2,
 CASE WHEN rev THEN db ELSE da END drop1,
 CASE WHEN rev THEN da ELSE db END drop2
 FROM pts CROSS JOIN (VALUES(true),(false)) x(flip) CROSS JOIN (VALUES(true),(false)) y(rev)
 WHERE (need_a AND need_b) OR flip=need_a
 ), costs AS (
 SELECT *, CASE WHEN need_a AND need_b THEN earth_distance(start_pt,pickup1)+earth_distance(pickup1,pickup2)
 WHEN need_a OR need_b THEN earth_distance(start_pt,pickup2) ELSE 0 END
 +earth_distance(CASE WHEN need_a OR need_b THEN pickup2 ELSE start_pt END,drop1) m1,
 earth_distance(drop1,drop2) last_leg,
 earth_distance(start_pt,pa)+earth_distance(pa,da) solo_a,
 earth_distance(start_pt,pb)+earth_distance(pb,db) solo_b
 FROM routes
 )
 SELECT jsonb_build_object(
 'pickups',CASE WHEN need_a AND need_b THEN ARRAY[p1,p2] WHEN need_a OR need_b THEN ARRAY[p2] ELSE ARRAY[]::text[] END,
 'drops',ARRAY[d1,d2], 'first_m',round(m1), 'total_m',round(m1+last_leg),
 'pickup_gap_m',round(earth_distance(pa,pb)),
 'saved_m',round(solo_a+solo_b-m1-last_leg),
 'extra_m',round(greatest(0,m1+last_leg-solo_a)),
 'detour_m',round(greatest(0,m1+(CASE WHEN rev THEN last_leg ELSE 0 END)-solo_a,
 m1+(CASE WHEN rev THEN 0 ELSE last_leg END)-solo_b)))
 FROM costs ORDER BY m1+last_leg,m1,p1,d1 LIMIT 1
$$;

-- One catchment per pickup. Demand excludes orders with a live reservation.
CREATE OR REPLACE FUNCTION zone_pressure(x float8,y float8,meters integer)
RETURNS TABLE(demand int,supply int) LANGUAGE sql STABLE AS $$
 SELECT (SELECT count(*)::int FROM orders o JOIN actors s ON s.id=o.restaurant_id
 WHERE o.status='READY' AND o.rider_id IS NULL
 AND earth_distance(ll_to_earth(x,y),ll_to_earth(s.lat,s.lng))<=meters
 AND NOT EXISTS (SELECT FROM offers f WHERE f.order_id=o.id AND f.state='OPEN' AND f.expires_at>now())),
 (SELECT count(*)::int FROM actors a WHERE role='rider' AND seen>now()-interval '60 seconds'
 AND earth_box(ll_to_earth(x,y),meters) @> ll_to_earth(lat,lng)
 AND earth_distance(ll_to_earth(x,y),ll_to_earth(lat,lng))<=meters
 AND capacity > (SELECT count(*) FROM orders WHERE rider_id=a.id AND status IN ('READY','PICKED_UP'))
 + (SELECT count(*) FROM offers WHERE rider_id=a.id AND state='OPEN' AND expires_at>now()))
$$;

CREATE OR REPLACE FUNCTION dispatch_one(radius integer) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE job record; candidate record; slots integer; deadline timestamptz;
 pressure record; surge boolean; reach int; plan jsonb; chosen record; best float8;
 score float8; chosen_plan jsonb; used int; other_id text; scored_load int; scored_peer text;
BEGIN
 SELECT o.id,r.lat,r.lng,extract(epoch FROM now()-o.changed)::int age_s INTO job
 FROM jobs j JOIN orders o ON o.id=j.order_id JOIN actors r ON r.id=o.restaurant_id
 WHERE j.due<=now() ORDER BY j.due - least(now()-o.changed,interval '120 seconds')*0.01,o.id
 LIMIT 1 FOR UPDATE OF o SKIP LOCKED;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT FROM jobs WHERE order_id=job.id AND due<=now()) THEN RETURN true; END IF;
 UPDATE offers SET state='EXPIRED' WHERE order_id=job.id AND state='OPEN' AND expires_at<=clock_timestamp();
 SELECT * INTO pressure FROM zone_pressure(job.lat,job.lng,radius);
 surge:=pressure.demand>pressure.supply;
 reach:=radius + CASE WHEN surge OR job.age_s>=30 THEN radius/2 ELSE 0 END;
 FOR candidate IN WITH origin AS (SELECT ll_to_earth(job.lat,job.lng) AS pt)
 SELECT a.id,earth_distance(pt,ll_to_earth(lat,lng)) dist,a.capacity
 FROM actors a,origin WHERE role='rider' AND seen>now()-interval '60 seconds'
 AND earth_box(pt,reach) @> ll_to_earth(lat,lng)
 AND earth_distance(pt,ll_to_earth(lat,lng))<=reach
 AND NOT EXISTS (SELECT FROM offers f WHERE f.order_id=job.id AND f.rider_id=a.id AND f.expires_at>now()-interval '30 seconds')
 AND capacity > (SELECT count(*) FROM orders WHERE rider_id=a.id AND status IN ('READY','PICKED_UP'))
 + (SELECT count(*) FROM offers WHERE rider_id=a.id AND state='OPEN' AND expires_at>now())
 ORDER BY dist,a.id LIMIT 16
 LOOP
   -- A compatible pair can earn at most 900 metres of preference.
   EXIT WHEN best IS NOT NULL AND candidate.dist>best+900;
   SELECT count(*),min(id) INTO used,other_id FROM (
     SELECT id FROM orders WHERE rider_id=candidate.id AND status IN ('READY','PICKED_UP')
     UNION ALL SELECT order_id FROM offers WHERE rider_id=candidate.id AND state='OPEN' AND expires_at>clock_timestamp()
   ) loads;
   IF used>=candidate.capacity THEN CONTINUE; END IF;
   plan:=NULL;
   IF used=1 AND EXISTS(SELECT FROM orders WHERE id=other_id AND status='READY') THEN
     plan:=pair_plan(candidate.id,other_id,job.id);
     IF (plan->>'pickup_gap_m')::int>900 OR (plan->>'detour_m')::int>1200
       OR (plan->>'extra_m')::int>1800 OR (plan->>'saved_m')::int<100 THEN plan:=NULL; END IF;
   END IF;
   IF used>0 AND plan IS NULL AND job.age_s<30 THEN CONTINUE; END IF;
   score:=candidate.dist + CASE WHEN plan IS NOT NULL THEN
     (plan->>'extra_m')::float8*0.2 - least(CASE WHEN surge THEN 900 ELSE 250 END,(plan->>'saved_m')::int*0.5)
     WHEN used>0 THEN 500 ELSE 0 END;
   IF best IS NULL OR score<best THEN
     chosen:=candidate; chosen_plan:=plan; best:=score;
     scored_load:=used; scored_peer:=other_id;
   END IF;
 END LOOP;
 IF best IS NOT NULL THEN
   SELECT capacity INTO slots FROM actors WHERE id=chosen.id AND seen>clock_timestamp()-interval '60 seconds' FOR UPDATE SKIP LOCKED;
   -- Ranking is optimistic. A concurrent reservation may fit capacity but
   -- invalidate the selected itinerary. Read again after taking the rider lock.
   IF NOT FOUND THEN
     UPDATE jobs SET due=clock_timestamp()+interval '100 milliseconds' WHERE order_id=job.id;
     RETURN true;
   END IF;
   SELECT count(*),min(id) INTO used,other_id FROM (
     SELECT id FROM orders WHERE rider_id=chosen.id AND status IN ('READY','PICKED_UP')
     UNION ALL SELECT order_id FROM offers WHERE rider_id=chosen.id AND state='OPEN' AND expires_at>clock_timestamp()
   ) loads;
   IF used<>scored_load OR other_id IS DISTINCT FROM scored_peer
     OR (chosen_plan IS NOT NULL AND NOT EXISTS (SELECT FROM orders WHERE id=other_id AND status='READY')) THEN
     UPDATE jobs SET due=clock_timestamp()+interval '100 milliseconds' WHERE order_id=job.id;
     RETURN true;
   END IF;
   IF slots>used THEN
     deadline:=clock_timestamp()+interval '30 seconds';
     INSERT INTO offers(offer_id,order_id,rider_id,expires_at,state,decision)
     VALUES(gen_random_uuid()::text,job.id,chosen.id,deadline,'OPEN',
       jsonb_build_object('surge',surge,'demand',pressure.demand,'supply',pressure.supply,'radius_m',reach,
       'distance_m',round(chosen.dist),'score_m',round(best),'wait_s',job.age_s,'plan',chosen_plan));
     UPDATE jobs SET due=deadline WHERE order_id=job.id;
     RETURN true;
   END IF;
 END IF;
 UPDATE jobs SET due=clock_timestamp()+interval '1 second' WHERE order_id=job.id;
 RETURN true;
END $$;
CREATE TABLE IF NOT EXISTS request_limits(
 scope text PRIMARY KEY, started timestamptz NOT NULL, hits int NOT NULL
);
CREATE TABLE IF NOT EXISTS worker_signal(
 id integer PRIMARY KEY, sent timestamptz NOT NULL
);

-- Only generated lab data is persisted. No production order or actor IDs.
CREATE TABLE IF NOT EXISTS lab_runs(
 id uuid PRIMARY KEY, total int NOT NULL CHECK(total IN (200,300)),
 started timestamptz DEFAULT now(), updated timestamptz DEFAULT now(),
 state text NOT NULL DEFAULT 'queued', report jsonb NOT NULL DEFAULT '{}'
);
