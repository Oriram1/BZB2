-- Old messages already fired messages_created, including those still in review.
ALTER TABLE public.messages ADD COLUMN notify_after_screening boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ALTER COLUMN notify_after_screening SET DEFAULT true;

CREATE OR REPLACE FUNCTION public.message_force_screening() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.attachment_path IS NOT NULL OR NEW.attachment_type IS NOT NULL THEN
    IF NEW.attachment_type IS NULL OR NEW.attachment_type NOT IN ('image','audio')
       OR NEW.attachment_path IS NULL OR NEW.attachment_path !~ ('^' || NEW.conversation_id::text || '/[a-zA-Z0-9_-]+[.][a-zA-Z0-9]+$') THEN
      RAISE EXCEPTION 'invalid_attachment';
    END IF;
    PERFORM 1 FROM storage.objects WHERE bucket_id='chat-media'
      AND name=NEW.attachment_path AND coalesce(owner_id,owner::text)=NEW.sender_id::text FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'invalid_attachment_owner'; END IF;
  END IF;
  NEW.attachment_thumbhash := NULL;
  NEW.screening := 'unchecked';
  NEW.screening_reason := NULL;
  NEW.read := false;
  NEW.notify_after_screening := true;
  RETURN NEW;
END;
$$;

ALTER POLICY "Participants can view messages" ON public.messages USING (
  (screening = 'clean' OR sender_id = (SELECT auth.uid()))
  AND EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = messages.conversation_id
    AND (SELECT auth.uid()) IN (c.participant_1, c.participant_2))
);

-- An administrator who is the recipient must wait for another reviewer.
ALTER POLICY "Admins view flagged messages" ON public.messages USING (
  screening = 'flagged' AND private.has_role((SELECT auth.uid()), 'admin')
  AND NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = messages.conversation_id
    AND (SELECT auth.uid()) IN (c.participant_1, c.participant_2))
);

-- A photo with a caption must not appear in the recipient's storage listing
-- before the caption passes. An uploader can still access their own upload.
CREATE POLICY chat_media_delivery ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
USING (bucket_id <> 'chat-media' OR coalesce(owner_id,owner::text) = (SELECT auth.uid())::text OR EXISTS (
  SELECT 1 FROM public.messages m WHERE m.conversation_id::text = (storage.foldername(objects.name))[1]
    AND m.attachment_path = objects.name AND (m.screening = 'clean' OR (m.screening='flagged' AND private.has_role((SELECT auth.uid()),'admin')))
));

DROP TRIGGER messages_created ON public.messages;
CREATE TRIGGER messages_created AFTER INSERT ON public.messages
  FOR EACH ROW WHEN (NEW.screening = 'clean') EXECUTE FUNCTION public.on_message_created();
CREATE TRIGGER messages_released AFTER UPDATE OF screening ON public.messages
  FOR EACH ROW WHEN (NEW.notify_after_screening AND OLD.screening IN ('unchecked','flagged') AND NEW.screening = 'clean')
  EXECUTE FUNCTION public.on_message_created();

CREATE OR REPLACE FUNCTION public.mark_conversation_messages_read(p_conversation_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE marked integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = p_conversation_id
    AND auth.uid() IN (c.participant_1, c.participant_2)) THEN
    RAISE EXCEPTION 'not_a_participant';
  END IF;
  UPDATE public.messages SET read = true
    WHERE conversation_id = p_conversation_id AND screening = 'clean'
      AND NOT read AND sender_id <> auth.uid();
  GET DIAGNOSTICS marked = ROW_COUNT;
  RETURN marked;
END;
$$;

-- Message RLS limits reviewers to flagged messages outside their own chats.
CREATE POLICY review_chat_media ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='chat-media' AND private.has_role((SELECT auth.uid()),'admin')
  AND EXISTS (SELECT 1 FROM public.messages m WHERE m.attachment_path=objects.name AND m.screening='flagged'));

-- Prevent swapping an approved file at the same path.
CREATE POLICY immutable_chat_upload ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (bucket_id <> 'chat-media') WITH CHECK (bucket_id <> 'chat-media');
CREATE POLICY keep_chat_upload ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
USING (bucket_id <> 'chat-media');

CREATE OR REPLACE FUNCTION private.request_message_screening(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, vault AS $$
DECLARE target text; secret text;
BEGIN
  SELECT decrypted_secret INTO target FROM vault.decrypted_secrets WHERE name = 'task_screen_url';
  SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name = 'notify_dispatch_secret';
  IF target IS NULL OR secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(url := target, body := jsonb_build_object('kind', 'message', 'id', _id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret),
    timeout_milliseconds := 50000);
END;
$$;
REVOKE ALL ON FUNCTION private.request_message_screening(uuid) FROM PUBLIC, anon, authenticated;

DROP FUNCTION public.system_screen_message(uuid,text,text);
CREATE FUNCTION public.system_screen_message(_message_id uuid, _verdict text, _reason text DEFAULT NULL, _path text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _verdict NOT IN ('clean', 'flagged') THEN RAISE EXCEPTION 'invalid_verdict'; END IF;
  UPDATE public.messages
     SET screening = _verdict,
         screening_reason = CASE WHEN _verdict = 'clean' THEN NULL ELSE left(btrim(COALESCE(_reason, '')), 300) END
   WHERE id = _message_id AND attachment_path IS NOT DISTINCT FROM _path AND screening = 'unchecked';
END;
$$;
REVOKE ALL ON FUNCTION public.system_screen_message(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.system_screen_message(uuid, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_screen_message(_message_id uuid, _approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE actor uuid := auth.uid(); item public.messages;
BEGIN
  IF actor IS NULL OR NOT private.has_role(actor, 'admin'::public.app_role) THEN RAISE EXCEPTION 'not authorized'; END IF;
  SELECT * INTO item FROM public.messages WHERE id = _message_id FOR UPDATE;
  IF NOT FOUND OR item.screening <> 'flagged' THEN RAISE EXCEPTION 'message_not_flagged'; END IF;
  IF EXISTS (SELECT 1 FROM public.conversations WHERE id=item.conversation_id
    AND actor IN (participant_1,participant_2)) THEN RAISE EXCEPTION 'participant_cannot_review'; END IF;
  UPDATE public.messages SET screening = CASE WHEN _approve THEN 'clean' ELSE 'removed' END WHERE id = _message_id;
  INSERT INTO public.admin_audit_log (admin_user_id, action, target_user_id, target_identifier, success, details)
  VALUES (actor, CASE WHEN _approve THEN 'admin_released_message' ELSE 'admin_removed_message' END, item.sender_id, item.id::text, true,
    jsonb_build_object('message_id', item.id, 'conversation_id', item.conversation_id, 'ai_reason', item.screening_reason));
END;
$$;
