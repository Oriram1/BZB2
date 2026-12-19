-- One public source of merchant details for checkout, cancellation and future documents.
CREATE TABLE private.merchant (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  legal_name text, registration text, address text, phone text,
  email text NOT NULL DEFAULT 'privacy@bzb.co.il'
);
INSERT INTO private.merchant DEFAULT VALUES;
ALTER TABLE private.merchant ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.merchant FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.purchase_terms() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
  'version','2026-12-19.1',
  'complete',coalesce(btrim(legal_name)<>'' AND btrim(registration)<>'' AND btrim(address)<>'' AND btrim(phone)<>'' AND btrim(email)<>'',false),
  'phone',phone,'address',address,'email',email,
  'merchant',concat_ws(' · ',coalesce(legal_name,'BZB'), 'מספר עוסק '||registration,address,phone,email),
  'cancel','לביטול יש למסור שם מלא ומספר זהות בטופס https://www.bzb-web.com/cancel-transaction או בדוא״ל '||email||
    coalesce(', בטלפון '||phone,'')||coalesce(' או בדואר רשום לכתובת '||address,'')||'. מומלץ לציין את מספר העסקה.',
  'rights','בשירות שנרכש במכר מרחוק, במסלול הרגיל אפשר לבטל בתוך 14 יום מהעסקה או מקבלת מסמך פרטי העסקה, לפי המאוחר. בשירות שאינו מתמשך יש לבטל גם לפחות שני ימים שאינם ימי מנוחה לפני מתן השירות. בשירות מתמשך אפשר לבטל גם אחרי שהחל, בכפוף לתשלום יחסי עבור מה שניתן. ייתכנו תקופות ארוכות יותר לפי דין.',
  'task','שירות פרסום מטלה ב-BZB בתשלום חד-פעמי. הפרסום לאחר אישור ותשלום. אם המטלה תידחה או תבוטל או תימחק לפני שמבצע לקח אותה, עמלת הפרסום תוחזר. לאחר שמבצע לקח אותה, אין החזר לפי מדיניות הפרסום, בכפוף לדין.',
  'plan','מנוי לשירותי פרסום מטלות ב-BZB. הגישה מתחילה בהפעלה או בתחילת תקופת החידוש. המנוי מתחדש אוטומטית בכרטיס שמור בכפוף להסכמה ולהודעות הנדרשות. במסך המנוי אפשר להפסיק את החידוש לסוף התקופה או לבקש סיום מיידי והחזר יחסי. אין בכך הגבלה על זכויות לפי דין.',
  'responsibility','BZB אחראית לשירות הפלטפורמה בהתאם לדין. ביצוע המטלה והתשלום למבצע הם בין המשתמשים. במקרה של תקלה, אי התאמה או אי אספקה אפשר לפנות לעסק. זכויות לפי דין נשמרות.'
 ) FROM private.merchant
$$;
REVOKE ALL ON FUNCTION public.purchase_terms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purchase_terms() TO anon,authenticated,service_role;

CREATE TABLE private.purchase_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
 source text NOT NULL, ref uuid NOT NULL, terms jsonb NOT NULL, title text NOT NULL,
 price numeric NOT NULL, details text NOT NULL, issued timestamptz, recipient text,
 last_result text, message_id text, submitted timestamptz, delivered_observed timestamptz, acknowledged timestamptz,
 attempts int NOT NULL DEFAULT 0, next_attempt timestamptz DEFAULT now(), lease uuid,
 UNIQUE(source,ref)
);
ALTER TABLE private.purchase_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.purchase_documents FROM PUBLIC,anon,authenticated;
CREATE INDEX purchase_history ON private.purchase_documents(owner_id,issued DESC);
CREATE INDEX purchase_outbox ON private.purchase_documents(next_attempt) WHERE issued IS NOT NULL AND next_attempt IS NOT NULL;

-- Freeze the commercial terms when the payment is created. Do not issue on a failed payment.
CREATE FUNCTION private.capture_purchase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 t jsonb:=public.purchase_terms(); p public.billing_plans; k text; label text; extra text;
 amount_due numeric; issued_at timestamptz; ref_id uuid:=NEW.id; target text;
BEGIN
 IF TG_TABLE_NAME='subscriptions' THEN
   IF NOT NEW.is_trial OR NEW.status<>'active' THEN RETURN NEW; END IF;
   IF TG_OP='UPDATE' AND OLD.is_trial AND OLD.status='active' THEN RETURN NEW; END IF;
   k:='trial'; label:='תקופת ניסיון ללא חיוב'; amount_due:=0; issued_at:=now();
   extra:='סיום הניסיון ותחילת החיוב אם המנוי לא יבוטל - '||to_char(NEW.current_period_end AT TIME ZONE 'Asia/Jerusalem','DD/MM/YYYY HH24:MI');
 ELSE
   IF TG_TABLE_NAME='payment_orders' THEN
     k:='order'; label:=CASE NEW.kind WHEN 'initial' THEN 'רכישת מנוי' ELSE 'חידוש מנוי' END;
   ELSE
     k:=NEW.purpose::text;
     IF k='card_setup' THEN RETURN NEW; END IF;
     label:=CASE k WHEN 'task' THEN 'פרסום מטלה' WHEN 'plan_change' THEN 'מעבר מסלול וקיזוז יתרה' ELSE 'הפרש עבור מטלות שנשמרו בביטול מנוי' END;
     IF k='task' THEN
       extra:=concat_ws('. ','מזהה מטלה '||NEW.task_id,CASE WHEN NEW.meta->>'payment_mode'='one_time' THEN 'תשלום חד-פעמי ללא שמירת כרטיס' ELSE 'חיוב באמצעי התשלום השמור' END);
     ELSIF k='plan_change' THEN
       extra:='זיכוי בגין יתרת התקופה הקודמת '||(NEW.meta->>'credit')||' ₪';
     ELSIF k='cancel_difference' THEN
       extra:='מספר המטלות שנותרו בתשלום לאחר ההחזר '||(NEW.meta->>'kept');
     END IF;
   END IF;
   amount_due:=NEW.amount;
   IF NEW.status='paid' THEN issued_at:=coalesce(NEW.paid_at,now());
   ELSIF NEW.status<>'pending' THEN
     DELETE FROM private.purchase_documents WHERE source=k AND ref=ref_id AND issued IS NULL;
     RETURN NEW;
   END IF;
 END IF;
 IF issued_at IS NOT NULL THEN
   SELECT email INTO target FROM auth.users WHERE id=NEW.user_id;
 END IF;
 IF k IN ('order','trial','plan_change') THEN
   SELECT * INTO p FROM public.billing_plans WHERE id=NEW.plan_id;
   label:=label||' - '||p.name;
   extra:=concat_ws('. ',extra,'מחיר המסלול במועד העסקה '||p.amount||' ₪ לכל '||p.period_months||' חודשים',t->>'plan');
 ELSE
   extra:=concat_ws('. ',extra,t->>'task');
 END IF;
 INSERT INTO private.purchase_documents AS d(owner_id,source,ref,terms,title,price,details,issued,recipient)
 VALUES(NEW.user_id,k,ref_id,t,label,amount_due,extra,issued_at,target)
 ON CONFLICT(source,ref) DO UPDATE SET issued=excluded.issued, recipient=excluded.recipient,
   price=excluded.price, next_attempt=now()
 WHERE d.issued IS NULL AND excluded.issued IS NOT NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.capture_purchase() FROM PUBLIC;
CREATE TRIGGER capture_purchase AFTER INSERT OR UPDATE OF status ON public.payment_orders FOR EACH ROW EXECUTE FUNCTION private.capture_purchase();
CREATE TRIGGER capture_purchase AFTER INSERT OR UPDATE OF status ON public.billing_charges FOR EACH ROW EXECUTE FUNCTION private.capture_purchase();
CREATE TRIGGER capture_trial AFTER INSERT OR UPDATE OF is_trial,status ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION private.capture_purchase();

CREATE FUNCTION private.purchase_copy(d private.purchase_documents) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',d.id,'title',d.title,'complete',d.terms->'complete','lines',jsonb_build_array(
  d.terms->>'merchant', 'מספר עסקה '||d.ref, 'מועד העסקה בישראל '||to_char(d.issued AT TIME ZONE 'Asia/Jerusalem','DD/MM/YYYY HH24:MI'),
  'סכום החיוב בעסקה זו '||d.price||' ₪',d.details,d.terms->>'cancel',d.terms->>'rights',d.terms->>'responsibility',
  'גרסת תנאי העסקה '||(d.terms->>'version')))
$$;
REVOKE ALL ON FUNCTION private.purchase_copy(private.purchase_documents) FROM PUBLIC;
CREATE FUNCTION public.my_purchase_documents() RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT private.purchase_copy(d)||jsonb_build_object('acknowledged',d.acknowledged,'failed',d.next_attempt IS NULL AND d.delivered_observed IS NULL AND (d.submitted IS NULL OR d.last_result IN ('bounced','failed','suppressed')),'sent',d.submitted,'delivered',d.delivered_observed)
 FROM private.purchase_documents d WHERE owner_id=auth.uid() AND issued IS NOT NULL ORDER BY issued DESC
$$;
CREATE FUNCTION public.confirm_purchase_document(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d private.purchase_documents;
BEGIN
 UPDATE private.purchase_documents SET acknowledged=coalesce(acknowledged,now())
 WHERE id=_id AND owner_id=auth.uid() AND issued IS NOT NULL AND terms->>'complete'='true' RETURNING * INTO d;
 IF NOT FOUND THEN RAISE EXCEPTION 'document_unavailable'; END IF;
 IF d.source='order' THEN
   INSERT INTO private.order_disclosure_receipts VALUES(d.ref,d.acknowledged,d.terms->>'version','account-confirmation/'||d.id)
   ON CONFLICT(order_id) DO NOTHING;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.my_purchase_documents(),public.confirm_purchase_document(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_purchase_documents(),public.confirm_purchase_document(uuid) TO authenticated;

-- Separate provider acceptance, observed delivery and the customer's explicit receipt.
CREATE FUNCTION public.claim_purchase_mail() RETURNS SETOF jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 WITH due AS (
   SELECT id FROM private.purchase_documents WHERE issued IS NOT NULL AND next_attempt<=now()
   ORDER BY next_attempt LIMIT 4 FOR UPDATE SKIP LOCKED
 )
 UPDATE private.purchase_documents d SET next_attempt=now()+interval '3 minutes',lease=gen_random_uuid(),attempts=attempts+1
 FROM due WHERE d.id=due.id RETURNING private.purchase_copy(d)||jsonb_build_object('lease',d.lease,'recipient',d.recipient,'message',d.message_id)
$$;
CREATE FUNCTION public.finish_purchase_mail(_lease uuid,_message text,_result text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE private.purchase_documents SET lease=NULL, last_result=_result,
   message_id=CASE WHEN _result='sent' THEN _message ELSE message_id END,
   submitted=CASE WHEN _result='sent' THEN now() ELSE submitted END,
   delivered_observed=CASE WHEN _result='delivered' THEN now() ELSE delivered_observed END,
   attempts=CASE WHEN _result='sent' THEN 0 ELSE attempts END,
   next_attempt=CASE WHEN _result IN ('delivered','bounced','failed','suppressed') THEN NULL
     WHEN _result='sent' THEN now()+interval '2 minutes'
     WHEN attempts>=10 THEN NULL
     ELSE now()+interval '1 minute' * least(60,2^attempts) END
 WHERE lease=_lease;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale_lease'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.claim_purchase_mail(),public.finish_purchase_mail(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_purchase_mail(),public.finish_purchase_mail(uuid,text,text) TO service_role;

CREATE FUNCTION private.dispatch_purchase_mail() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target text; secret text;
BEGIN
 IF NOT EXISTS (SELECT FROM private.purchase_documents WHERE issued IS NOT NULL AND next_attempt<=now()) THEN RETURN; END IF;
 SELECT regexp_replace(decrypted_secret,'/task-screen/?$','/purchase-mail') INTO target FROM vault.decrypted_secrets WHERE name='task_screen_url';
 SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name='notify_dispatch_secret';
 IF target IS NULL OR target !~ '/purchase-mail$' OR secret IS NULL THEN RAISE EXCEPTION 'missing_purchase_mail_config'; END IF;
 PERFORM net.http_post(url:=target,body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-notify-secret',secret),timeout_milliseconds:=60000);
END $$;
REVOKE ALL ON FUNCTION private.dispatch_purchase_mail() FROM PUBLIC;
SELECT cron.schedule('purchase-mail','* * * * *','SELECT private.dispatch_purchase_mail()');
