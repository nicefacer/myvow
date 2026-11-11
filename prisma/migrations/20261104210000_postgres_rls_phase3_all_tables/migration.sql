-- Postgres Row-Level Security, Phase 3 -- EVERY table.
--
-- Phases 1 and 2 covered 14 tables of 211. Owner decision (2026-11-04): row
-- security is on for every table in the public schema, and record ownership is
-- enforced at the DATABASE layer and not only in the application.
--
-- ============================================================================
-- Why this is safe to apply to a running deployment
-- ============================================================================
-- The app has two connections (src/lib/rls.ts and src/lib/db-elevated.ts):
--
--   * the ELEVATED one, DATABASE_URL, the owning role. It is superuser or
--     holds BYPASSRLS, so NO policy below applies to it. The ~211 route files
--     that use it keep working byte-for-byte.
--
--   * the RESTRICTED one, the myvow_app role (NOSUPERUSER NOBYPASSRLS), used
--     only by withRls(). Every withRls call site in the tree was enumerated
--     before this migration was written, and between them they touch exactly
--     twelve models: aiConversation, aiChatMessage, journalEntry,
--     chatRestoreProject, chatRestoreCollection, chatRestoreCollectionItem,
--     chatRestoreConnector, covenantSubscription, covenantCaseProfile,
--     streak, weeklyCheckIn, ledgerTransaction. All twelve are Phase 1/2
--     tables that ALREADY have working policies and are untouched here.
--
-- So no current query changes behaviour. What changes is that a FUTURE
-- restricted-role query against any of these 197 tables is governed by a
-- policy instead of by nothing at all.
--
-- ============================================================================
-- The four policy shapes, and the deliberate absence of a fifth
-- ============================================================================
--   OWNER       table has "userId"       -> the owner, and nobody else.
--   OWNER_ALT   table has "ownerUserId"  -> same rule, that column.
--   PARTY       sender/receiver columns  -> either party to the row.
--   SELF        the User table           -> a member reads their own row,
--                                          keyed on its own primary key.
--   PARENT      ownership via a parent   -> hand-written EXISTS, taken from
--                                          the handler that already enforces
--                                          the same walk in the app.
--   (no policy) everything else          -> ENABLEd and FORCEd with NO
--                                          permissive policy, which denies
--                                          the restricted role outright.
--
-- One note on the auth tables, because they are the highest-consequence case.
-- accounts and sessions carry a "userId" and so get OWNER policies, which is
-- the truthful statement of who owns those rows. They are also read during
-- sign-in, BEFORE the caller is identified, which is exactly when app.user_id
-- is unset -- so those lookups work today only because NextAuth's adapter
-- runs on the elevated connection and bypasses policy. Do not move the auth
-- adapter, auth_codes or trusted_devices onto the restricted role: the lookup
-- that establishes who you are cannot be gated on already knowing it.
--
-- That last group is the important one, and it is a CHOICE rather than an
-- omission. Those tables are reference data, public content, join tables,
-- financial ledgers, moderation records and service tables. Writing a
-- speculative "anyone may read this" policy for each would be ~144
-- unreviewed security decisions made by guesswork. Denying the restricted
-- role instead is fail-closed, matches the principle Phase 1 set, and costs
-- nothing today because no restricted-role query touches them.
--
-- The consequence, stated plainly so nobody debugs it twice: wire a withRls()
-- path to one of those tables and it returns NOTHING until a later migration
-- gives it a policy. That is the designed direction to fail in.
--
-- ============================================================================
-- _prisma_migrations is deliberately excluded
-- ============================================================================
-- It is Prisma's own bookkeeping, read and written by the migration engine
-- before any app GUC exists. Row security on it can wedge `prisma migrate`.

-- ============================================================================
-- 0. Refuse to run if it would lock the deployment out
-- ============================================================================
-- FORCE ROW LEVEL SECURITY applies policies to the table OWNER too. With no
-- permissive policy and no BYPASSRLS, the elevated connection would read
-- NOTHING from the ~144 tables in the last group -- a total outage, caused by
-- a migration.
--
-- Phase 1 only warned (RAISE NOTICE), because it covered nine owner-scoped
-- tables that all had owner policies and the blast radius was small. At 197
-- tables the blast radius is the whole application, so this refuses instead.
-- On a managed Postgres (Azure) where the app role is not superuser, grant it
-- BYPASSRLS before migrating:
--
--   ALTER ROLE <app_owner> BYPASSRLS;
DO $guard$
DECLARE ok boolean;
BEGIN
  SELECT rolsuper OR rolbypassrls INTO ok FROM pg_roles WHERE rolname = current_user;
  IF NOT COALESCE(ok, false) THEN
    RAISE EXCEPTION
      'Refusing to enable row security: role % is neither SUPERUSER nor BYPASSRLS. FORCE ROW LEVEL SECURITY would apply to it and the elevated connection would see nothing. Run ALTER ROLE %I BYPASSRLS; then migrate again.',
      current_user, current_user;
  END IF;
END
$guard$;

-- ============================================================================
-- 1. Grants for the restricted role
-- ============================================================================
-- Phase 1 set ALTER DEFAULT PRIVILEGES, so tables created after it are already
-- granted; this re-asserts it for the ones that predate it. Grants are not
-- policies -- a granted table whose policies exclude you still returns
-- nothing, which is exactly the last group above.
GRANT USAGE ON SCHEMA public TO myvow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO myvow_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO myvow_app;


-- ==========================================================================
-- 2. SELF -- the User table: a member own row, by primary key
-- ==========================================================================
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE  ROW LEVEL SECURITY;
CREATE POLICY user_self ON "User"
  FOR ALL
  USING ("id" = current_setting('app.user_id', true))
  WITH CHECK ("id" = current_setting('app.user_id', true));

-- ==========================================================================
-- 3. OWNER -- 50 tables carrying a "userId"
-- ==========================================================================
ALTER TABLE "accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accounts" FORCE  ROW LEVEL SECURITY;
CREATE POLICY accounts_owner ON "accounts"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "admin_page_grant_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_page_grant_events" FORCE  ROW LEVEL SECURITY;
CREATE POLICY admin_page_grant_events_owner ON "admin_page_grant_events"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "admin_page_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_page_grants" FORCE  ROW LEVEL SECURITY;
CREATE POLICY admin_page_grants_owner ON "admin_page_grants"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE  ROW LEVEL SECURITY;
CREATE POLICY audit_logs_owner ON "audit_logs"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "auth_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_codes" FORCE  ROW LEVEL SECURITY;
CREATE POLICY auth_codes_owner ON "auth_codes"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "chat_feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chat_feedback" FORCE  ROW LEVEL SECURITY;
CREATE POLICY chat_feedback_owner ON "chat_feedback"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "chat_usage_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chat_usage_events" FORCE  ROW LEVEL SECURITY;
CREATE POLICY chat_usage_events_owner ON "chat_usage_events"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "church_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "church_memberships" FORCE  ROW LEVEL SECURITY;
CREATE POLICY church_memberships_owner ON "church_memberships"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_applications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_applications" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_applications_owner ON "coach_applications"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_course_enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_enrollments" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_course_enrollments_owner ON "coach_course_enrollments"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_forum_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_members" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_forum_members_owner ON "coach_forum_members"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_forum_post_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_post_likes" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_forum_post_likes_owner ON "coach_forum_post_likes"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_product_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_reviews" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_product_reviews_owner ON "coach_product_reviews"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_profiles" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_profiles_owner ON "coach_profiles"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "coach_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_subscriptions" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_subscriptions_owner ON "coach_subscriptions"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "comments" FORCE  ROW LEVEL SECURITY;
CREATE POLICY comments_owner ON "comments"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "community_post_follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "community_post_follows" FORCE  ROW LEVEL SECURITY;
CREATE POLICY community_post_follows_owner ON "community_post_follows"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "community_post_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "community_post_likes" FORCE  ROW LEVEL SECURITY;
CREATE POLICY community_post_likes_owner ON "community_post_likes"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "conduct_actions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conduct_actions" FORCE  ROW LEVEL SECURITY;
CREATE POLICY conduct_actions_owner ON "conduct_actions"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "conversation_participants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversation_participants" FORCE  ROW LEVEL SECURITY;
CREATE POLICY conversation_participants_owner ON "conversation_participants"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "counselors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "counselors" FORCE  ROW LEVEL SECURITY;
CREATE POLICY counselors_owner ON "counselors"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "covenant_community_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_comments" FORCE  ROW LEVEL SECURITY;
CREATE POLICY covenant_community_comments_owner ON "covenant_community_comments"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "covenant_community_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_posts" FORCE  ROW LEVEL SECURITY;
CREATE POLICY covenant_community_posts_owner ON "covenant_community_posts"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "covenant_community_room_bans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_room_bans" FORCE  ROW LEVEL SECURITY;
CREATE POLICY covenant_community_room_bans_owner ON "covenant_community_room_bans"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "covenant_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_payments" FORCE  ROW LEVEL SECURITY;
CREATE POLICY covenant_payments_owner ON "covenant_payments"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "crisis_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crisis_events" FORCE  ROW LEVEL SECURITY;
CREATE POLICY crisis_events_owner ON "crisis_events"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "friend_post_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_post_likes" FORCE  ROW LEVEL SECURITY;
CREATE POLICY friend_post_likes_owner ON "friend_post_likes"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "group_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_memberships" FORCE  ROW LEVEL SECURITY;
CREATE POLICY group_memberships_owner ON "group_memberships"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "marriage_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "marriage_events" FORCE  ROW LEVEL SECURITY;
CREATE POLICY marriage_events_owner ON "marriage_events"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "mood_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mood_logs" FORCE  ROW LEVEL SECURITY;
CREATE POLICY mood_logs_owner ON "mood_logs"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_preferences" FORCE  ROW LEVEL SECURITY;
CREATE POLICY notification_preferences_owner ON "notification_preferences"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE  ROW LEVEL SECURITY;
CREATE POLICY notifications_owner ON "notifications"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders" FORCE  ROW LEVEL SECURITY;
CREATE POLICY orders_owner ON "orders"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "prayer_circle_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_memberships" FORCE  ROW LEVEL SECURITY;
CREATE POLICY prayer_circle_memberships_owner ON "prayer_circle_memberships"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "prayer_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_logs" FORCE  ROW LEVEL SECURITY;
CREATE POLICY prayer_logs_owner ON "prayer_logs"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "promotion_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "promotion_requests" FORCE  ROW LEVEL SECURITY;
CREATE POLICY promotion_requests_owner ON "promotion_requests"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "push_subscriptions" FORCE  ROW LEVEL SECURITY;
CREATE POLICY push_subscriptions_owner ON "push_subscriptions"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "referral_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "referral_links" FORCE  ROW LEVEL SECURITY;
CREATE POLICY referral_links_owner ON "referral_links"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "safety_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "safety_events" FORCE  ROW LEVEL SECURITY;
CREATE POLICY safety_events_owner ON "safety_events"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" FORCE  ROW LEVEL SECURITY;
CREATE POLICY sessions_owner ON "sessions"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "shop_payout_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shop_payout_accounts" FORCE  ROW LEVEL SECURITY;
CREATE POLICY shop_payout_accounts_owner ON "shop_payout_accounts"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "staff" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff" FORCE  ROW LEVEL SECURITY;
CREATE POLICY staff_owner ON "staff"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "support_tickets" FORCE  ROW LEVEL SECURITY;
CREATE POLICY support_tickets_owner ON "support_tickets"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "testimonial_session_invites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "testimonial_session_invites" FORCE  ROW LEVEL SECURITY;
CREATE POLICY testimonial_session_invites_owner ON "testimonial_session_invites"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "testimonials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "testimonials" FORCE  ROW LEVEL SECURITY;
CREATE POLICY testimonials_owner ON "testimonials"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "trusted_devices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trusted_devices" FORCE  ROW LEVEL SECURITY;
CREATE POLICY trusted_devices_owner ON "trusted_devices"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "user_badges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_badges" FORCE  ROW LEVEL SECURITY;
CREATE POLICY user_badges_owner ON "user_badges"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "user_presence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_presence" FORCE  ROW LEVEL SECURITY;
CREATE POLICY user_presence_owner ON "user_presence"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "volunteers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "volunteers" FORCE  ROW LEVEL SECURITY;
CREATE POLICY volunteers_owner ON "volunteers"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

ALTER TABLE "xp_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "xp_events" FORCE  ROW LEVEL SECURITY;
CREATE POLICY xp_events_owner ON "xp_events"
  FOR ALL
  USING ("userId" = current_setting('app.user_id', true))
  WITH CHECK ("userId" = current_setting('app.user_id', true));

-- ==========================================================================
-- 4. OWNER_ALT -- 2 tables carrying an "ownerUserId"
-- ==========================================================================
ALTER TABLE "coach_courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_courses" FORCE  ROW LEVEL SECURITY;
CREATE POLICY coach_courses_owner ON "coach_courses"
  FOR ALL
  USING ("ownerUserId" = current_setting('app.user_id', true))
  WITH CHECK ("ownerUserId" = current_setting('app.user_id', true));

ALTER TABLE "media_objects" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media_objects" FORCE  ROW LEVEL SECURITY;
CREATE POLICY media_objects_owner ON "media_objects"
  FOR ALL
  USING ("ownerUserId" = current_setting('app.user_id', true))
  WITH CHECK ("ownerUserId" = current_setting('app.user_id', true));

-- ==========================================================================
-- 5. PARTY -- 0 table(s) owned by either side of the row
-- ==========================================================================
-- ==========================================================================
-- 6. PARENT -- 4 tables owned through a parent row
-- ==========================================================================
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversations" FORCE  ROW LEVEL SECURITY;
CREATE POLICY conversations_participant ON "conversations"
  FOR ALL
  USING (EXISTS (SELECT 1 FROM "conversation_participants" p WHERE p."conversationId" = "conversations"."id" AND p."userId" = current_setting('app.user_id', true)))
  WITH CHECK (EXISTS (SELECT 1 FROM "conversation_participants" p WHERE p."conversationId" = "conversations"."id" AND p."userId" = current_setting('app.user_id', true)));

ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "messages" FORCE  ROW LEVEL SECURITY;
CREATE POLICY messages_participant ON "messages"
  FOR ALL
  USING (EXISTS (SELECT 1 FROM "conversation_participants" p WHERE p."conversationId" = "messages"."conversationId" AND p."userId" = current_setting('app.user_id', true)))
  WITH CHECK (EXISTS (SELECT 1 FROM "conversation_participants" p WHERE p."conversationId" = "messages"."conversationId" AND p."userId" = current_setting('app.user_id', true)));

ALTER TABLE "plan_days" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plan_days" FORCE  ROW LEVEL SECURITY;
CREATE POLICY plan_days_owner ON "plan_days"
  FOR ALL
  USING (EXISTS (SELECT 1 FROM "restoration_plans" rp JOIN "covenant_case_profiles" cp ON cp."id" = rp."caseProfileId" WHERE rp."id" = "plan_days"."planId" AND cp."userId" = current_setting('app.user_id', true)))
  WITH CHECK (EXISTS (SELECT 1 FROM "restoration_plans" rp JOIN "covenant_case_profiles" cp ON cp."id" = rp."caseProfileId" WHERE rp."id" = "plan_days"."planId" AND cp."userId" = current_setting('app.user_id', true)));

ALTER TABLE "restoration_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restoration_plans" FORCE  ROW LEVEL SECURITY;
CREATE POLICY restoration_plans_owner ON "restoration_plans"
  FOR ALL
  USING (EXISTS (SELECT 1 FROM "covenant_case_profiles" cp WHERE cp."id" = "restoration_plans"."caseProfileId" AND cp."userId" = current_setting('app.user_id', true)))
  WITH CHECK (EXISTS (SELECT 1 FROM "covenant_case_profiles" cp WHERE cp."id" = "restoration_plans"."caseProfileId" AND cp."userId" = current_setting('app.user_id', true)));

-- ==========================================================================
-- 7. ELEVATED-ONLY -- 140 tables: row security on, no permissive policy
-- ==========================================================================
-- The restricted role is denied outright on these. See the header for why
-- this is a choice rather than an omission, and what it costs.
ALTER TABLE "_BeneficiaryToProgram" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_BeneficiaryToProgram" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "_ProgramToStaff" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_ProgramToStaff" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "add_on_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "add_on_requests" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "affiliate_rewards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "affiliate_rewards" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "ai_milestones" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ai_milestones" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "analytics_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "analytics_runs" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "badges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "badges" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "beneficiaries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "beneficiaries" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "beneficiary_services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "beneficiary_services" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "blocks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "blocks" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "blog_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "blog_posts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "booking_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "booking_requests" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "boost_pricing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "boost_pricing" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "business_associate_agreements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_associate_agreements" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "cap_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cap_keys" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "case_access_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "case_access_events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "case_handoffs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "case_handoffs" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "case_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "case_notes" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "cash_position_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cash_position_snapshots" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "certificate_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "certificate_deliveries" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "certificate_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "certificate_reviews" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "certificates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "certificates" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "church_briefing_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "church_briefing_requests" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "church_crisis_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "church_crisis_contacts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "church_dashboard_metrics" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "church_dashboard_metrics" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "church_doctrinal_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "church_doctrinal_profiles" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "church_member_proxies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "church_member_proxies" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "churches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "churches" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "clinical_extensions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "clinical_extensions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_appointments" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_availability" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_availability" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_activities" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_ai_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_ai_jobs" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_lessons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_lessons" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_progress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_progress" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_releases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_releases" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_responses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_responses" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_sales" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_sales" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_course_sections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_course_sections" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_credentials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_credentials" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_categories" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_comments" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_forum_posts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_forums" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_forums" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_product_benefits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_benefits" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_product_extras" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_extras" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_product_faqs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_faqs" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_product_media" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_media" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_product_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_orders" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_product_packages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_product_packages" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_products" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_services" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_storefront_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_storefront_events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_storefront_sections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_storefront_sections" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_testimonials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_testimonials" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_time_off" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_time_off" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "coach_users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coach_users" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "community_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "community_groups" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "community_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "community_posts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "conduct_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conduct_reports" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "contact_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact_messages" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "content_access_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_access_grants" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "counseling_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "counseling_messages" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "counseling_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "counseling_sessions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "counselor_training_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "counselor_training_records" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "course_answers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_answers" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "course_enrollments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_enrollments" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "course_modules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_modules" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "course_progress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_progress" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "course_questions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_questions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "courses" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_post_media" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_post_media" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_rooms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_rooms" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "disclosure_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "disclosure_documents" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "discount_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discount_codes" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "discount_redemptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "discount_redemptions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "dispute_claims" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dispute_claims" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "dispute_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dispute_messages" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "dispute_triage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dispute_triage" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "engagement_consents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "engagement_consents" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "escrow_audit_trail" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "escrow_audit_trail" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "escrow_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "escrow_transactions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "event_registrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "event_registrations" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "event_volunteers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "event_volunteers" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "finance_input_sets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "finance_input_sets" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "firewall_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "firewall_events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "follows" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "friend_post_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_post_comments" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "friend_post_tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_post_tags" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "friend_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_posts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "group_applications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_applications" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "group_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_comments" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "group_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_posts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "groups" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "human_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "human_reviews" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "identity_access_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "identity_access_events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "knowledge_base_articles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "knowledge_base_articles" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "listing_fees" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "listing_fees" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "marriage_milestone_ledger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "marriage_milestone_ledger" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "media" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_items" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "package_purchases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "package_purchases" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "pastoral_extensions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pastoral_extensions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "payroll" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "performance_reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "performance_reviews" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "platform_fee_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "platform_fee_settings" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "platform_goodwill_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "platform_goodwill_payments" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_posts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_sessions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "prayer_circles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circles" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "program_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "program_activities" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "program_listings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "program_listings" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "program_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "program_reports" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "programs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "programs" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "referral_attributions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "referral_attributions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "refund_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refund_requests" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "retainer_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "retainer_subscriptions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "review_claim_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "review_claim_events" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reviews" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "saved_prompts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saved_prompts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "scim_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "scim_tokens" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "scripture_verses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "scripture_verses" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "sermon_attestations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sermon_attestations" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "sermon_chunks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sermon_chunks" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "sermon_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sermon_jobs" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "sermons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sermons" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "service_quotes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_quotes" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "service_scope_agreements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_scope_agreements" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "session_feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "session_feedback" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "shop_fee_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shop_fee_settings" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "shop_payouts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shop_payouts" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "shop_seller_ledger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shop_seller_ledger" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "support_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "support_messages" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "testimonial_live_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "testimonial_live_sessions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "training_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "training_subscriptions" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "verification_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verification_tokens" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "webhook_nonces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "webhook_nonces" FORCE  ROW LEVEL SECURITY;
