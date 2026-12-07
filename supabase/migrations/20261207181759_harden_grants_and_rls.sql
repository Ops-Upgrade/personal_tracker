-- Harden table grants, RLS policy targets, and function search_path.
-- Defense-in-depth: anon has no privileges on user-owned tables,
-- authenticated retains DML only, and policies explicitly target authenticated.

-- 1. Revoke all privileges from anon and non-DML privileges from authenticated
REVOKE ALL ON TABLE "public"."documents" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."documents" FROM "authenticated";

REVOKE ALL ON TABLE "public"."educations" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."educations" FROM "authenticated";

REVOKE ALL ON TABLE "public"."expenses" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."expenses" FROM "authenticated";

REVOKE ALL ON TABLE "public"."media" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."media" FROM "authenticated";

REVOKE ALL ON TABLE "public"."media_collections" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."media_collections" FROM "authenticated";

REVOKE ALL ON TABLE "public"."medical_records" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."medical_records" FROM "authenticated";

REVOKE ALL ON TABLE "public"."notes" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."notes" FROM "authenticated";

REVOKE ALL ON TABLE "public"."notes_notebooks" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."notes_notebooks" FROM "authenticated";

REVOKE ALL ON TABLE "public"."notes_page_content" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."notes_page_content" FROM "authenticated";

REVOKE ALL ON TABLE "public"."notes_pages" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."notes_pages" FROM "authenticated";

REVOKE ALL ON TABLE "public"."notes_sections" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."notes_sections" FROM "authenticated";

REVOKE ALL ON TABLE "public"."tasks" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."tasks" FROM "authenticated";

REVOKE ALL ON TABLE "public"."user_keys" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."user_keys" FROM "authenticated";

REVOKE ALL ON TABLE "public"."vault_entries" FROM "anon";
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE "public"."vault_entries" FROM "authenticated";

-- keepalive only requires read access
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE "public"."keepalive" FROM "anon", "authenticated";

-- 2. Harden functions (fixed search_path + revoke trigger execute from client roles)
ALTER FUNCTION "public"."sync_user_keys_email"() SET search_path = '';
REVOKE ALL ON FUNCTION "public"."sync_user_keys_email"() FROM PUBLIC, "anon", "authenticated";

ALTER FUNCTION "public"."get_server_date_ist"() SET search_path = '';

-- 3. Scope user-table RLS policies TO authenticated with explicit WITH CHECK
--    and initplan-friendly (SELECT auth.uid()).
DROP POLICY IF EXISTS "Users can manage their own certificates" ON "public"."documents";
CREATE POLICY "Users can manage their own certificates" ON "public"."documents"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users can manage their own educations" ON "public"."educations";
CREATE POLICY "Users can manage their own educations" ON "public"."educations"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own expenses" ON "public"."expenses";
CREATE POLICY "Users manage their own expenses" ON "public"."expenses"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users can manage their own media" ON "public"."media";
CREATE POLICY "Users can manage their own media" ON "public"."media"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users can manage their own media_collections" ON "public"."media_collections";
CREATE POLICY "Users can manage their own media_collections" ON "public"."media_collections"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users can only access their own medical records" ON "public"."medical_records";
CREATE POLICY "Users can only access their own medical records" ON "public"."medical_records"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own notes" ON "public"."notes";
CREATE POLICY "Users manage their own notes" ON "public"."notes"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own notes_notebooks" ON "public"."notes_notebooks";
CREATE POLICY "Users manage their own notes_notebooks" ON "public"."notes_notebooks"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own notes_page_content" ON "public"."notes_page_content";
CREATE POLICY "Users manage their own notes_page_content" ON "public"."notes_page_content"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own notes_pages" ON "public"."notes_pages";
CREATE POLICY "Users manage their own notes_pages" ON "public"."notes_pages"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own notes_sections" ON "public"."notes_sections";
CREATE POLICY "Users manage their own notes_sections" ON "public"."notes_sections"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own tasks" ON "public"."tasks";
CREATE POLICY "Users manage their own tasks" ON "public"."tasks"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users read/update their own key row" ON "public"."user_keys";
CREATE POLICY "Users read/update their own key row" ON "public"."user_keys"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "Users manage their own vault entries" ON "public"."vault_entries";
CREATE POLICY "Users manage their own vault entries" ON "public"."vault_entries"
  FOR ALL
  TO "authenticated"
  USING (((SELECT auth.uid()) = user_id))
  WITH CHECK (((SELECT auth.uid()) = user_id));
