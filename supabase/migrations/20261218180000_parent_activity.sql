-- Only explicit publisher reports count. A posted price (especially an hourly
-- rate) or a platform billing charge is not evidence of worker payment.
CREATE TABLE private.worker_payment_reports (
  application_id uuid PRIMARY KEY REFERENCES public.task_applications(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0 AND amount < 10000000000),
  reported_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.worker_payment_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.worker_payment_reports FROM PUBLIC, anon, authenticated;

-- Keep the original single-argument completion command for clients without a report.
CREATE FUNCTION public.complete_task(_task_id uuid, _paid_each numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF _paid_each IS NULL OR _paid_each <= 0 OR _paid_each >= 10000000000 OR round(_paid_each,2) <> _paid_each
    THEN RAISE EXCEPTION 'invalid_payment'; END IF;
  PERFORM 1 FROM public.tasks WHERE id=_task_id AND creator_id=auth.uid()
    AND archived_at IS NULL AND status <> 'completed' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_available'; END IF;
  PERFORM 1 FROM public.task_applications WHERE task_id=_task_id AND status='accepted' AND archived_at IS NULL FOR UPDATE;
  PERFORM public.complete_task(_task_id);
  INSERT INTO private.worker_payment_reports(application_id,amount)
    SELECT id,_paid_each FROM public.task_applications WHERE task_id=_task_id AND status='accepted' AND archived_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'no_accepted_worker'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_task(uuid,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_task(uuid,numeric) TO authenticated;

-- One snapshot for the personal link and the daily digest. Archived records
-- contribute only to the aggregate, never to the list, counts or event text.
CREATE FUNCTION public.parent_activity(_child uuid, _since timestamptz DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH visible AS (
    SELECT a.created_at AS applied_at, a.status, t.name, t.short_desc, t.category,
      t.payment,t.payment_type,t.status AS task_status,t.location,
      a.status='accepted' AND t.status='completed' AS completed
    FROM public.task_applications a JOIN public.tasks t ON t.id=a.task_id
    LEFT JOIN private.worker_payment_reports p ON p.application_id=a.id
    WHERE a.applicant_id=_child AND a.archived_at IS NULL AND t.archived_at IS NULL
      AND (_since IS NULL OR a.updated_at >= _since OR p.reported_at >= _since)
  ), recent AS (
    SELECT * FROM visible ORDER BY applied_at DESC LIMIT CASE WHEN _since IS NULL THEN 20 END
  )
  SELECT jsonb_build_object(
    'tasks',coalesce((SELECT jsonb_agg(to_jsonb(r) - 'completed' ORDER BY applied_at DESC) FROM recent r),'[]'::jsonb),
    'total_tasks',(SELECT count(*) FROM visible),
    'completed',(SELECT count(*) FROM visible WHERE completed),
    'total_earned',coalesce((SELECT sum(p.amount) FROM private.worker_payment_reports p
      JOIN public.task_applications a ON a.id=p.application_id
      WHERE a.applicant_id=_child AND (_since IS NULL OR p.reported_at >= _since)),0)
  );
$$;
REVOKE ALL ON FUNCTION public.parent_activity(uuid,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.parent_activity(uuid,timestamptz) TO service_role;
