-- Keep chat and media linked to the task until purge_expired_archives runs.
-- Existing snapshots predate reason tracking.
ALTER TABLE public.archived_records ADD COLUMN archive_reason text
  CHECK (archive_reason IN ('owner','admin','refund','keep_charge_failed','hidden_expired'));

CREATE FUNCTION private.archive_task_once(_id uuid, _owner uuid, _actor uuid, _reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.tasks; archived timestamptz:=now();
BEGIN
  SELECT * INTO item FROM public.tasks
    WHERE id=_id AND creator_id=_owner AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF _reason IN ('refund','keep_charge_failed','hidden_expired') THEN
    IF item.status <> 'open' OR private.task_was_taken(item)
      OR EXISTS (SELECT FROM public.billing_user_state WHERE user_id=_owner AND first_task_id=_id)
      THEN RETURN false; END IF;
    IF _reason='hidden_expired' AND (item.publish_state <> 'hidden' OR item.hidden_at IS NULL
      OR item.hidden_at > now()-interval '60 days') THEN RETURN false; END IF;
  END IF;

  -- Lock and snapshot only active applications. Preserve earlier withdrawals.
  PERFORM 1 FROM public.task_applications WHERE task_id=_id AND archived_at IS NULL ORDER BY id FOR UPDATE;
  IF _reason <> 'admin' THEN
    INSERT INTO public.notifications(user_id,event_type,data,link)
      SELECT applicant_id,'task_deleted',jsonb_build_object('task_id',_id,'task_name',item.name),'/tasks'
        FROM public.task_applications WHERE task_id=_id AND archived_at IS NULL AND status IN ('pending','accepted');
  END IF;
  INSERT INTO public.archived_records(table_name,record_id,record_data,archived_by,archived_at,archive_reason)
    SELECT 'task_applications',a.id::text,to_jsonb(a),_actor,archived,_reason
      FROM public.task_applications a WHERE task_id=_id AND archived_at IS NULL;
  INSERT INTO public.archived_records(table_name,record_id,record_data,archived_by,archived_at,archive_reason)
    VALUES('tasks',_id::text,to_jsonb(item),_actor,archived,_reason);
  UPDATE public.task_applications SET archived_at=archived WHERE task_id=_id AND archived_at IS NULL;
  UPDATE public.tasks SET archived_at=archived WHERE id=_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION private.archive_task_once(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.archive_task(_task_id uuid,_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM _user_id THEN RAISE EXCEPTION 'not authorized'; END IF;
  IF NOT private.archive_task_once(_task_id,_user_id,_user_id,'owner') THEN RAISE EXCEPTION 'task not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_archive_task(_task_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.tasks;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not authorized'; END IF;
  SELECT * INTO item FROM public.tasks WHERE id=_task_id FOR UPDATE;
  IF NOT private.archive_task_once(_task_id,item.creator_id,auth.uid(),'admin') THEN RAISE EXCEPTION 'task not found'; END IF;
  INSERT INTO public.admin_audit_log(admin_user_id,action,target_user_id,target_identifier,success,details)
    VALUES(auth.uid(),'admin_deleted_task',item.creator_id,item.name,true,
      jsonb_build_object('task_id',_task_id,'task_name',item.name,'status',item.status));
END;
$$;

-- Prevent direct client writes from bypassing the archive or reopening it.
DROP POLICY "Taskers can delete own tasks" ON public.tasks;
REVOKE DELETE ON public.tasks FROM authenticated,anon;
CREATE POLICY active_tasks_only ON public.tasks AS RESTRICTIVE FOR ALL TO authenticated,anon
  USING (archived_at IS NULL) WITH CHECK (archived_at IS NULL);
CREATE POLICY active_applications_only ON public.task_applications AS RESTRICTIVE FOR ALL TO authenticated,anon
  USING (archived_at IS NULL) WITH CHECK (archived_at IS NULL);

-- Avoid a tasks -> conversations -> tasks RLS cycle.
CREATE FUNCTION private.task_is_archived(_task uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.tasks WHERE id=_task AND archived_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION private.task_is_archived(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.task_is_archived(uuid) TO authenticated,anon;
CREATE POLICY active_chats_only ON public.conversations AS RESTRICTIVE FOR ALL TO authenticated,anon
  USING (NOT private.task_is_archived(task_id)) WITH CHECK (NOT private.task_is_archived(task_id));

-- Prevent a stale acceptance from completing after an archive committed.
CREATE FUNCTION private.require_active_task_for_acceptance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM public.tasks WHERE id=NEW.task_id AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_available'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER active_task_for_acceptance BEFORE INSERT OR UPDATE OF status ON public.task_applications
  FOR EACH ROW WHEN (NEW.status='accepted') EXECUTE FUNCTION private.require_active_task_for_acceptance();

-- Hide flagged messages from the review queue as well as participant views.
CREATE FUNCTION private.archived_chat(_chat text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.conversations c JOIN public.tasks t ON t.id=c.task_id
    WHERE c.id::text=_chat AND t.archived_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION private.archived_chat(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.archived_chat(text) TO authenticated;
CREATE POLICY active_messages_only ON public.messages AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT private.archived_chat(conversation_id::text)) WITH CHECK (NOT private.archived_chat(conversation_id::text));
CREATE POLICY active_chat_media_only ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id <> 'chat-media' OR NOT private.archived_chat(split_part(name,'/',1)))
  WITH CHECK (bucket_id <> 'chat-media' OR NOT private.archived_chat(split_part(name,'/',1)));

-- A private bucket is required because public URLs bypass object policies.
UPDATE storage.buckets SET public=false WHERE id='task-images';
CREATE FUNCTION private.archived_task_image(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.tasks t WHERE t.archived_at IS NOT NULL
    AND t.creator_id::text=split_part(_name,'/',1)
    AND right(split_part(t.image_url,'?',1),length(_name)+13)='/task-images/'||_name);
$$;
REVOKE ALL ON FUNCTION private.archived_task_image(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.archived_task_image(text) TO authenticated,anon;
-- Existing owner access remains available for uploads. A shared file stays
-- visible via any still-readable active task, but cannot be overwritten.
DROP POLICY "Users can read own task images" ON storage.objects;
CREATE POLICY read_active_task_images ON storage.objects FOR SELECT TO authenticated,anon
  USING (bucket_id='task-images' AND (
    (split_part(name,'/',1)=(SELECT auth.uid())::text AND NOT private.archived_task_image(name))
    OR EXISTS (SELECT FROM public.tasks t WHERE t.archived_at IS NULL
      AND t.creator_id::text=split_part(objects.name,'/',1)
      AND right(split_part(t.image_url,'?',1),length(objects.name)+13)='/task-images/'||objects.name)));
CREATE POLICY protect_archived_images_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'task-images' OR NOT private.archived_task_image(name))
  WITH CHECK (bucket_id <> 'task-images' OR NOT private.archived_task_image(name));
CREATE POLICY protect_archived_images_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'task-images' OR NOT private.archived_task_image(name));

CREATE OR REPLACE FUNCTION public.unhide_tasks_on_resubscribe() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.status='active' THEN
    PERFORM set_config('app.task_billing_write','1',true);
    UPDATE public.tasks SET publish_state='live',hidden_at=NULL
      WHERE creator_id=NEW.user_id AND publish_state='hidden' AND archived_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.queue_task_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  paid NUMERIC;
  why TEXT;
BEGIN
  IF OLD.publish_state <> 'rejected' AND NEW.publish_state = 'rejected' THEN
    why := 'rejected';
  ELSIF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    -- Billing cleanup is not a customer cancellation of a publication.
    IF EXISTS (SELECT FROM public.archived_records WHERE table_name='tasks' AND record_id=NEW.id::text
      AND archive_reason IN ('refund','keep_charge_failed','hidden_expired')) THEN RETURN NEW; END IF;
    why := 'deleted';
  ELSIF OLD.status <> 'cancelled' AND NEW.status = 'cancelled' THEN
    why := 'cancelled';
  ELSE
    RETURN NEW;
  END IF;

  -- Deleted or cancelled after a worker took it: the service was given.
  IF why <> 'rejected' AND private.task_was_taken(OLD) THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(sum(amount), 0) INTO paid
    FROM public.billing_charges
   WHERE task_id = NEW.id AND purpose = 'task' AND status = 'paid' AND deal_number IS NOT NULL
     AND refunded_at IS NULL;

  IF paid > 0 THEN
    INSERT INTO public.task_refunds (task_id, user_id, task_name, reason, amount)
    VALUES (NEW.id, NEW.creator_id, NEW.name, why, paid)
    ON CONFLICT (task_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_refund_cancellation(_user_id UUID, _delete_task_ids UUID[], _order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  removed INTEGER;
BEGIN
  PERFORM 1 FROM public.subscriptions s JOIN public.payment_orders o
    ON o.user_id=s.user_id AND o.applied_at=s.current_period_start
    WHERE s.user_id=_user_id AND o.id=_order_id AND o.status='refunded' FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'subscription_changed'; END IF;
  PERFORM set_config('app.task_billing_write', '1', true);
  -- Only tasks nobody has taken, and never the first one.
  SELECT count(*) INTO removed FROM (
    SELECT DISTINCT id FROM unnest(_delete_task_ids) id ORDER BY id
  ) candidates WHERE private.archive_task_once(id,_user_id,_user_id,'refund');

  UPDATE public.subscriptions
     SET status = 'canceled', canceled_at = now(), current_period_end = now(),
         cancel_at_period_end = false, next_attempt_at = NULL, pending_plan_id = NULL
   WHERE user_id = _user_id;

  RETURN jsonb_build_object('removed', removed);
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_keep_tasks_charge(_order_id uuid, _status text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r private.refund_cancellations; removed integer := 0;
BEGIN
  IF _status NOT IN ('paid', 'failed', 'unknown') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT * INTO r FROM private.refund_cancellations WHERE order_id = _order_id AND charge_status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE private.refund_cancellations SET charge_status = _status WHERE order_id = _order_id;
  IF _status = 'failed' THEN
    PERFORM set_config('app.task_billing_write', '1', true);
    SELECT count(*) INTO removed FROM (
      SELECT DISTINCT id FROM unnest(r.kept_task_ids) id ORDER BY id
    ) candidates WHERE private.archive_task_once(id,r.user_id,NULL,'keep_charge_failed');
  ELSIF _status = 'unknown' THEN
    INSERT INTO private.refund_reviews(order_id) VALUES (_order_id)
      ON CONFLICT (order_id) WHERE resolved_at IS NULL DO NOTHING;
  END IF;
  RETURN removed;
END;
$$;

CREATE OR REPLACE FUNCTION public.task_billing_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  drafted INTEGER := 0;
  reminded INTEGER := 0;
  hidden INTEGER := 0;
  deleted INTEGER := 0;
  r RECORD;
BEGIN
  PERFORM set_config('app.task_billing_write', '1', true);

  -- 7 days without a payment: back to the owner as a draft.
  FOR r IN
    UPDATE public.tasks
       SET publish_state = 'draft', pending_payment_since = NULL, payment_reminded_at = NULL
     WHERE archived_at IS NULL AND publish_state = 'pending_payment'
       AND pending_payment_since <= now() - interval '7 days'
    RETURNING id, creator_id, name
  LOOP
    drafted := drafted + 1;
    INSERT INTO public.notifications (user_id, event_type, data, link)
    VALUES (r.creator_id, 'task_returned_to_draft', jsonb_build_object('task_id', r.id, 'task_name', r.name),
            '/my-tasks?tab=published');
  END LOOP;

  -- Day 3: one reminder.
  FOR r IN
    UPDATE public.tasks
       SET payment_reminded_at = now()
     WHERE archived_at IS NULL AND publish_state = 'pending_payment'
       AND payment_reminded_at IS NULL
       AND pending_payment_since <= now() - interval '3 days'
    RETURNING id, creator_id, name
  LOOP
    reminded := reminded + 1;
    INSERT INTO public.notifications (user_id, event_type, data, link)
    VALUES (r.creator_id, 'task_payment_reminder', jsonb_build_object('task_id', r.id, 'task_name', r.name),
            '/my-tasks?tab=published');
  END LOOP;

  -- Subscriptions that are over: hide the untouched open tasks.
  FOR r IN
    WITH ended AS (
      SELECT user_id FROM public.subscriptions s
       WHERE (s.status = 'expired')
          OR (s.status = 'canceled' AND s.current_period_end <= now() - interval '14 days')
    ),
    hidden_rows AS (
      UPDATE public.tasks t
         SET publish_state = 'hidden', hidden_at = now()
        FROM ended e
       WHERE t.creator_id = e.user_id AND t.archived_at IS NULL AND NOT private.task_was_taken(t)
         AND t.publish_state = 'live'
         AND t.status = 'open' AND t.accepted_count = 0
         AND t.id IS DISTINCT FROM (SELECT first_task_id FROM public.billing_user_state WHERE user_id = t.creator_id)
      RETURNING t.creator_id
    )
    SELECT creator_id, count(*) AS n FROM hidden_rows GROUP BY creator_id
  LOOP
    hidden := hidden + r.n;
    INSERT INTO public.notifications (user_id, event_type, data, link)
    VALUES (r.creator_id, 'tasks_hidden', jsonb_build_object('count', r.n), '/subscription');
  END LOOP;

  FOR r IN SELECT id, creator_id FROM public.tasks
    WHERE publish_state='hidden' AND archived_at IS NULL AND hidden_at <= now()-interval '60 days'
      AND status='open' AND accepted_count=0 ORDER BY id
  LOOP
    IF private.archive_task_once(r.id,r.creator_id,NULL,'hidden_expired') THEN deleted:=deleted+1; END IF;
  END LOOP;

  RETURN jsonb_build_object('drafted', drafted, 'reminded', reminded, 'hidden', hidden, 'deleted', deleted);
END;
$$;
