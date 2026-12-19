-- Use only with a local stack. HTTP work queued by triggers rolls back too.
BEGIN;
UPDATE public.billing_settings SET value = 'off' WHERE key = 'task_billing';
DO $$
DECLARE
  sender uuid := gen_random_uuid();
  recipient uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  chat uuid := gen_random_uuid();
  automatic uuid := gen_random_uuid();
  manual uuid := gen_random_uuid();
  denied uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email,aud,role)
    SELECT u,u::text || '@chat.invalid','authenticated','authenticated'
      FROM unnest(ARRAY[sender,recipient,reviewer]) u;
  INSERT INTO private.user_birth_dates(user_id,birth_date)
    SELECT u,(CURRENT_DATE - interval '20 years')::date FROM unnest(ARRAY[sender,recipient,reviewer]) u;
  INSERT INTO public.user_roles(user_id,role) VALUES(sender,'bee'),(recipient,'tasker'),(reviewer,'admin');
  INSERT INTO public.tasks(id,creator_id,category,name,short_desc,payment)
    VALUES(task,recipient,'housework','chat fixture','test',10);
  UPDATE public.tasks SET screening='clean' WHERE id=task;
  INSERT INTO public.conversations(id,participant_1,participant_2,task_id) VALUES(chat,sender,recipient,task);
  PERFORM set_config('request.jwt.claims',json_build_object('sub',sender,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  INSERT INTO storage.objects(bucket_id,name,owner) VALUES('chat-media',chat::text||'/caption.jpg',sender);
  INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES('chat-media',chat::text||'/voice.webm',sender::text);
  INSERT INTO public.messages(id,conversation_id,sender_id,content,screening,read,notify_after_screening,attachment_type,attachment_path) VALUES
    (automatic,chat,sender,'automatic','clean',true,false,'image',chat::text||'/caption.jpg'),
    (manual,chat,sender,'manual','clean',false,true,'audio',chat::text||'/voice.webm'),
    (denied,chat,sender,'denied','clean',false,true,NULL,NULL);
  IF (SELECT count(*) FROM public.messages WHERE conversation_id=chat AND screening='unchecked' AND NOT read) <> 3
    THEN RAISE EXCEPTION 'sender should see three pending messages'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',recipient,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  IF EXISTS (SELECT 1 FROM public.messages WHERE conversation_id=chat)
    OR public.mark_conversation_messages_read(chat) <> 0 THEN RAISE EXCEPTION 'pending delivery'; END IF;
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='chat-media' AND name=chat::text||'/caption.jpg')
    THEN RAISE EXCEPTION 'pending caption exposed attachment'; END IF;
  RESET ROLE;
  PERFORM public.system_screen_message(manual,'flagged','review',chat::text||'/voice.webm');
  PERFORM public.system_screen_message(denied,'flagged','review');
  SET LOCAL ROLE authenticated;
  IF EXISTS (SELECT 1 FROM public.messages WHERE conversation_id=chat)
    OR public.mark_conversation_messages_read(chat) <> 0 THEN RAISE EXCEPTION 'flagged delivery'; END IF;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.notifications WHERE data->>'conversation_id'=chat::text)
    THEN RAISE EXCEPTION 'early notification'; END IF;
  PERFORM public.system_screen_message(automatic,'clean');
  IF EXISTS (SELECT FROM public.messages WHERE id=automatic AND screening='clean') THEN RAISE EXCEPTION 'text bypass'; END IF;
  PERFORM public.system_screen_message(automatic,'clean',NULL,chat::text||'/caption.jpg');
  PERFORM public.system_screen_message(automatic,'clean',NULL,chat::text||'/caption.jpg');
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM public.messages WHERE conversation_id=chat) <> 1
    OR public.mark_conversation_messages_read(chat) <> 1 THEN RAISE EXCEPTION 'automatic delivery'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='chat-media' AND name=chat::text||'/caption.jpg')
    THEN RAISE EXCEPTION 'approved caption did not release attachment'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',reviewer,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM public.messages WHERE conversation_id=chat) <> 2 THEN RAISE EXCEPTION 'review queue'; END IF;
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id='chat-media' AND name LIKE chat::text||'/%') <> 1
    THEN RAISE EXCEPTION 'reviewer media scope'; END IF;
  PERFORM public.admin_screen_message(manual,true);
  PERFORM public.admin_screen_message(denied,false);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',recipient,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM public.messages WHERE conversation_id=chat) <> 2
    OR EXISTS (SELECT 1 FROM public.messages WHERE id=denied)
    OR public.mark_conversation_messages_read(chat) <> 1 THEN RAISE EXCEPTION 'manual delivery'; END IF;
  RESET ROLE;
  IF (SELECT array_agg(data->>'message_content' ORDER BY data->>'message_content') FROM public.notifications
      WHERE user_id=recipient AND event_type='message_received' AND data->>'conversation_id'=chat::text)
     IS DISTINCT FROM ARRAY['automatic','manual'] THEN RAISE EXCEPTION 'incorrect notifications'; END IF;
  INSERT INTO storage.objects(bucket_id,name,owner) VALUES('chat-media',chat::text||'/photo.jpg',sender);
  INSERT INTO public.messages(conversation_id,sender_id,content,attachment_path,attachment_type)
    VALUES(chat,sender,'',chat::text||'/photo.jpg','image') RETURNING id INTO automatic;
  IF (SELECT count(*) FROM public.notifications WHERE data->>'conversation_id'=chat::text) <> 2
    THEN RAISE EXCEPTION 'early photo'; END IF;
  PERFORM public.system_screen_message(automatic,'clean',NULL,chat::text||'/photo.jpg');
  IF (SELECT count(*) FROM public.notifications WHERE event_type='message_received' AND data->>'conversation_id'=chat::text) <> 3
    THEN RAISE EXCEPTION 'media without text must notify once'; END IF;
END $$;
ROLLBACK;
