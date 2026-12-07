-- user-scoped, order-matching btree indexes for the feature tables.
-- NOTE: public.user_keys (email) already has the UNIQUE index user_keys_email_idx,
-- so no new index is added there.
CREATE INDEX IF NOT EXISTS idx_tasks_user      ON public.tasks            (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notes_user      ON public.notes            (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_user   ON public.expenses         (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_educations_user ON public.educations       (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_documents_user  ON public.documents        (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_medical_user    ON public.medical_records  (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_media_user      ON public.media            (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_collections_user ON public.media_collections (user_id, created_at DESC, id DESC);
