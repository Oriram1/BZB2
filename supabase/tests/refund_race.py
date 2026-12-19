"""Run from the repository root with python3 supabase/tests/refund_race.py.
Uses a disposable socket-only PostgreSQL cluster, never the container's DB.
"""
from pathlib import Path
import subprocess

migrations = Path("supabase/migrations")
rights = next(migrations.glob("2026121819*.sql")).read_text()
period = next(migrations.glob("2026121821*.sql")).read_text()
guard = next(migrations.glob("2026121901*.sql")).read_text()
# Isolate the production functions from cron and unrelated application tables.
schema = """
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA private;
CREATE TABLE subscriptions(id uuid DEFAULT gen_random_uuid(), user_id uuid, status text, plan_id text,
  current_period_start timestamptz, current_period_end timestamptz, is_trial boolean default false,
  canceled_at timestamptz, cancel_at_period_end boolean, next_attempt_at timestamptz, pending_plan_id text);
CREATE TABLE payment_orders(id uuid primary key,user_id uuid, status text, kind text, deal_number bigint,
  amount numeric, refunded_amount numeric, refunded_at timestamptz, paid_at timestamptz, applied_at timestamptz,
  created_at timestamptz, error text);
CREATE TABLE billing_charges(id uuid,user_id uuid,purpose text,status text,paid_at timestamptz,
  refunded_at timestamptz,amount numeric,deal_number bigint);
CREATE TABLE billing_refund_attempts(id uuid primary key default gen_random_uuid(),user_id uuid,target_id uuid,
  target_kind text, amount numeric, transaction_id bigint,status text default 'started',created_at timestamptz default now(),
  response_code int,completed_at timestamptz,unique(target_kind,target_id));
CREATE TABLE private.order_disclosure_receipts(order_id uuid,received_at timestamptz);
CREATE TABLE private.subscription_end_choices(id uuid default gen_random_uuid(), user_id uuid,subscription_id uuid,
  plan_id text,choice text,ends_at timestamptz,order_id uuid,paid_amount numeric,period_days int,
  unused_days int,refund_amount numeric,refund_status text);
"""
schema += rights[rights.index("CREATE OR REPLACE FUNCTION public.cancel_refund_eligibility"):].split("$$;",1)[0] + "$$;\n"
schema += period[period.index("CREATE FUNCTION public.prorata_quote"):period.index("CREATE FUNCTION public.claim_prorata")]
schema += guard[:guard.index("-- Record uncertain")]
schema += guard[guard.index("CREATE OR REPLACE FUNCTION public.claim_prorata"):].split("$$;",1)[0] + "$$;\n"
script = r"""
set -eu
base=$(mktemp -d)
trap 'pg_ctl -D "$base/db" -m immediate stop >/dev/null || true; rm -rf -- "$base"' EXIT
initdb --no-locale -A trust -D "$base/db" >/dev/null
pg_ctl -D "$base/db" -l "$base/log" -o "-k $base -c listen_addresses='' -p 55439" -w start >/dev/null
db() { psql -X -h "$base" -p 55439 -U postgres -d postgres -qAt -v ON_ERROR_STOP=1 "$@"; }
db <<'SQL'
""" + schema + r"""
SQL
u=11111111-1111-4111-8111-111111111111
o=22222222-2222-4222-8222-222222222222
auto="select claim_order_refund('$o','$u',90,false) is not null"
staff="select claim_order_refund('$o','$u',90,true) is not null"
partial="select claim_prorata_cancellation('$u',84) is not null"
race() {
  db -c "truncate subscriptions,payment_orders,billing_refund_attempts;
    insert into subscriptions(user_id,status,plan_id,current_period_start,current_period_end)
    values('$u','active','quarterly',now()-interval '5 days 1 hour',now()+interval '84 days 23 hours');
    insert into payment_orders(id,user_id,status,kind,deal_number,amount,paid_at,applied_at,created_at)
    select '$o','$u','paid','initial',1234,90,current_period_start,current_period_start,current_period_start from subscriptions;"
  db >"$base/first" <<SQL &
begin;
$1;
\! touch $base/ready
select pg_sleep(0.6);
commit;
SQL
  pid=$!
  for i in $(seq 1 100); do test -f "$base/ready" && break; sleep 0.02; done
  test -f "$base/ready"
  rm "$base/ready"
  if db -c "$2" >"$base/second" 2>&1; then grep -qx f "$base/second"; else grep -Eq 'refund_requires_review|no_active_subscription' "$base/second"; fi
  wait "$pid"
  grep -qx t "$base/first"
  test "$(db -c 'select count(*) from billing_refund_attempts')" = 1
  echo "PASS $3"
}
race "$auto" "$partial" full-vs-partial
race "$partial" "$auto" partial-vs-full
race "$staff" "$partial" staff-vs-partial
race "$partial" "$staff" partial-vs-staff
race "$staff" "$auto" staff-vs-full
race "$auto" "$staff" full-vs-staff
race "$partial" "$partial" double-partial
race "$auto" "$auto" double-full
race "$staff" "$staff" double-staff
"""
subprocess.run(["docker","exec","-i","-u","postgres","supabase_db_bzb-charges-test","bash","-s"],
               input=script, text=True, check=True)
