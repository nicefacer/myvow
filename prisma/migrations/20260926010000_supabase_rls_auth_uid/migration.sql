-- Slice 8 -- Supabase migration, RLS subsystem: re-key Phase-1 policies onto
-- the Supabase-shaped session claim, and extend FORCE RLS + policies to the
-- rest of the user-data surface (docs/superpowers/specs/
-- 2026-09-25-slice-8-supabase-migration.md, section 3).
--
-- ============================================================================
-- 0. Claim-reading helpers
-- ============================================================================
-- Supabase's own PostgREST/Storage API sets the `request.jwt.claims` GUC (a
-- JSON object) from a real end-user JWT, and ships `auth.uid()`/`auth.role()`
-- functions that read it. src/lib/rls.ts's withRls() now sets the SAME GUC
-- shape (`sub`, `role`, `app_role`) for a Prisma-driven request, so the exact
-- same policy predicates apply to a query run either way.
--
-- These policies do NOT call Supabase's own `auth.uid()`, though, and do not
-- install a same-named function either (a real Supabase project already has
-- one; overwriting it would not be honoured and is not this migration's
-- business to attempt). The reason is a real type conflict: Supabase's
-- `auth.uid()` returns `uuid` (`nullif(...->>'sub','')::uuid`), and this
-- app's `User.id` is a Prisma `cuid()` -- a string like "ckv2j3k4l5...",
-- which is not valid `uuid` syntax. Casting a cuid `sub` claim to `uuid`
-- does not compare-and-fail, it ERRORS outright ("invalid input syntax for
-- type uuid"), on every single policy check. So instead: two small, portable
-- helpers, in `public` (never `auth`, so nothing here can collide with or
-- shadow Supabase's own schema), that extract the same claims as plain text.
-- Functionally this **is** "keyed on auth.uid()" -- same claim, same GUC --
-- without the lossy cast. This is a deliberate deviation from the spec's
-- literal wording (auth.uid()::text = "userId"); flagged in the branch's
-- final report as a decision the owner should be aware of.
--
-- STABLE (not IMMUTABLE): the GUC can change within a session (withRls sets
-- it per-transaction), so these must be re-evaluated per statement, not
-- constant-folded away.
CREATE OR REPLACE FUNCTION public.request_jwt_claims() RETURNS jsonb
  LANGUAGE sql STABLE
  AS $$
    SELECT COALESCE(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;

CREATE OR REPLACE FUNCTION public.request_user_id() RETURNS text
  LANGUAGE sql STABLE
  AS $$
    SELECT nullif(public.request_jwt_claims()->>'sub', '')
  $$;

CREATE OR REPLACE FUNCTION public.request_app_role() RETURNS text
  LANGUAGE sql STABLE
  AS $$
    SELECT nullif(public.request_jwt_claims()->>'app_role', '')
  $$;

-- Both return NULL, never '', for an unset/empty claim, so every predicate
-- below that compares them with `=` fails closed exactly like Phase-1's
-- `current_setting(..., true)` did: NULL is never `= "userId"` for a real
-- cuid, and NULL is never `IN (...)` a role list.

-- ============================================================================
-- 1. Re-key the Phase-1 policies (branch slice-7-postgres-rls) onto the new
--    claim helpers. Same predicates, same tables -- only the GUC changes.
-- ============================================================================
DROP POLICY IF EXISTS journal_entries_owner ON "journal_entries";
CREATE POLICY journal_entries_owner ON "journal_entries"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS ai_conversations_owner ON "ai_conversations";
CREATE POLICY ai_conversations_owner ON "ai_conversations"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS ai_chat_messages_owner ON "ai_chat_messages";
CREATE POLICY ai_chat_messages_owner ON "ai_chat_messages"
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "ai_conversations" c
      WHERE c.id = "ai_chat_messages"."conversationId"
        AND c."userId" = public.request_user_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "ai_conversations" c
      WHERE c.id = "ai_chat_messages"."conversationId"
        AND c."userId" = public.request_user_id()
    )
  );

DROP POLICY IF EXISTS covenant_case_profiles_owner ON "covenant_case_profiles";
CREATE POLICY covenant_case_profiles_owner ON "covenant_case_profiles"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS covenant_case_profiles_staff_escalated ON "covenant_case_profiles";
CREATE POLICY covenant_case_profiles_staff_escalated ON "covenant_case_profiles"
  FOR SELECT
  USING (
    public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN')
    AND "escalationStatus" IS NOT NULL
  );

DROP POLICY IF EXISTS covenant_case_profiles_staff_escalated_update ON "covenant_case_profiles";
CREATE POLICY covenant_case_profiles_staff_escalated_update ON "covenant_case_profiles"
  FOR UPDATE
  USING (
    public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN')
    AND "escalationStatus" IS NOT NULL
  )
  WITH CHECK (
    public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN')
    AND "escalationStatus" IS NOT NULL
  );

DROP POLICY IF EXISTS covenant_case_profiles_coach_chat_escalation ON "covenant_case_profiles";
CREATE POLICY covenant_case_profiles_coach_chat_escalation ON "covenant_case_profiles"
  FOR SELECT
  USING (
    public.request_app_role() = 'COACH'
    AND "escalationStatus" = 'PENDING'
    AND "escalationSource" = 'CHAT_ASSISTANT'
  );

DROP POLICY IF EXISTS users_phi_owner ON "users_phi";
CREATE POLICY users_phi_owner ON "users_phi"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS streaks_owner ON "streaks";
CREATE POLICY streaks_owner ON "streaks"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS covenant_subscriptions_owner ON "covenant_subscriptions";
CREATE POLICY covenant_subscriptions_owner ON "covenant_subscriptions"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS wallets_owner ON "wallets";
CREATE POLICY wallets_owner ON "wallets"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

DROP POLICY IF EXISTS ledger_transactions_party ON "ledger_transactions";
CREATE POLICY ledger_transactions_party ON "ledger_transactions"
  FOR ALL
  USING (
    "senderId" = public.request_user_id()
    OR "receiverId" = public.request_user_id()
  )
  WITH CHECK (
    "senderId" = public.request_user_id()
    OR "receiverId" = public.request_user_id()
  );

-- ============================================================================
-- 2. System-wide: FORCE RLS + policies on the rest of the user-data surface.
-- ============================================================================
-- Staff/coach/admin role checks below mirror src/middleware.ts's
-- ROLE_HIERARCHY and the admin routes that already permit these reads at the
-- app layer -- this is defense-in-depth, not a new grant of access the app
-- did not already allow.
--
-- Scope note: CommunityGroup/CommunityPost/MoodLog (@@map
-- community_groups/community_posts/mood_logs, the older coach-portal
-- community feature keyed off CoachUser, not User) are OUT OF SCOPE here --
-- CoachUser has no Supabase identity in this slice (O2 only covers User), so
-- `public.request_user_id()` (a User.id) cannot express their ownership.
-- Flagged in the branch's final report.

-- --- support_tickets / support_messages ------------------------------------
ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "support_tickets" FORCE ROW LEVEL SECURITY;
ALTER TABLE "support_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "support_messages" FORCE ROW LEVEL SECURITY;

CREATE POLICY support_tickets_owner ON "support_tickets"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

CREATE POLICY support_tickets_staff ON "support_tickets"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

CREATE POLICY support_messages_owner ON "support_messages"
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "support_tickets" t
      WHERE t.id = "support_messages"."ticketId" AND t."userId" = public.request_user_id()
    )
  )
  WITH CHECK (
    "authorUserId" = public.request_user_id()
    AND EXISTS (
      SELECT 1 FROM "support_tickets" t
      WHERE t.id = "support_messages"."ticketId" AND t."userId" = public.request_user_id()
    )
  );

CREATE POLICY support_messages_staff ON "support_messages"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- testimonials -----------------------------------------------------------
ALTER TABLE "testimonials" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "testimonials" FORCE ROW LEVEL SECURITY;

CREATE POLICY testimonials_owner ON "testimonials"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

CREATE POLICY testimonials_public_read ON "testimonials"
  FOR SELECT
  USING (status = 'APPROVED');

CREATE POLICY testimonials_staff ON "testimonials"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- promotion_requests ------------------------------------------------------
ALTER TABLE "promotion_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "promotion_requests" FORCE ROW LEVEL SECURITY;

CREATE POLICY promotion_requests_owner ON "promotion_requests"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

CREATE POLICY promotion_requests_staff ON "promotion_requests"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- program_listings --------------------------------------------------------
ALTER TABLE "program_listings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "program_listings" FORCE ROW LEVEL SECURITY;

CREATE POLICY program_listings_owner ON "program_listings"
  FOR ALL
  USING ("submittedByUserId" = public.request_user_id())
  WITH CHECK ("submittedByUserId" = public.request_user_id());

CREATE POLICY program_listings_public_read ON "program_listings"
  FOR SELECT
  USING (status = 'PUBLISHED');

CREATE POLICY program_listings_staff ON "program_listings"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- products / blog_posts / events: PUBLIC content ------------------------
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;

CREATE POLICY products_public_read ON "products"
  FOR SELECT
  USING (status = 'PUBLISHED');

CREATE POLICY products_staff ON "products"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "blog_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "blog_posts" FORCE ROW LEVEL SECURITY;

CREATE POLICY blog_posts_public_read ON "blog_posts"
  FOR SELECT
  USING (status = 'PUBLISHED' AND audience = 'PUBLIC');

CREATE POLICY blog_posts_author ON "blog_posts"
  FOR ALL
  USING ("authorId" = public.request_user_id())
  WITH CHECK ("authorId" = public.request_user_id());

CREATE POLICY blog_posts_staff ON "blog_posts"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "events" FORCE ROW LEVEL SECURITY;

CREATE POLICY events_public_read ON "events"
  FOR SELECT
  USING (status IN ('PUBLISHED', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED'));

CREATE POLICY events_submitter ON "events"
  FOR ALL
  USING ("submittedByUserId" = public.request_user_id())
  WITH CHECK ("submittedByUserId" = public.request_user_id());

CREATE POLICY events_staff ON "events"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- orders / order_items ----------------------------------------------------
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "orders" FORCE ROW LEVEL SECURITY;
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_items" FORCE ROW LEVEL SECURITY;

-- Slice 5 pay-for-a-friend: the row is visible/writable by whichever party
-- it belongs to -- the recipient (userId) or whoever paid (paidByUserId).
CREATE POLICY orders_party ON "orders"
  FOR ALL
  USING (
    "userId" = public.request_user_id()
    OR "paidByUserId" = public.request_user_id()
  )
  WITH CHECK (
    "userId" = public.request_user_id()
    OR "paidByUserId" = public.request_user_id()
  );

CREATE POLICY orders_staff_read ON "orders"
  FOR SELECT
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

CREATE POLICY order_items_party ON "order_items"
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM "orders" o
      WHERE o.id = "order_items"."orderId"
        AND (o."userId" = public.request_user_id() OR o."paidByUserId" = public.request_user_id())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "orders" o
      WHERE o.id = "order_items"."orderId"
        AND (o."userId" = public.request_user_id() OR o."paidByUserId" = public.request_user_id())
    )
  );

CREATE POLICY order_items_staff_read ON "order_items"
  FOR SELECT
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- event_registrations -----------------------------------------------------
-- No userId column (registration is by name/email, guests included -- see
-- EventRegistration in schema.prisma), so there is no row-level "owner"
-- auth.uid() can express. Staff/admin manage the roster; nothing else here
-- claims a cross-user read, so a MEMBER's own registration(s) are read via
-- the app's existing elevated-client lookups (email-matched), same as
-- before this migration. Fail-closed default: everyone else sees nothing.
ALTER TABLE "event_registrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "event_registrations" FORCE ROW LEVEL SECURITY;

CREATE POLICY event_registrations_staff ON "event_registrations"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- affiliate_rewards --------------------------------------------------------
-- System-granted (see AffiliateReward in schema.prisma); a member may read
-- their own grants, never write them directly.
ALTER TABLE "affiliate_rewards" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "affiliate_rewards" FORCE ROW LEVEL SECURITY;

CREATE POLICY affiliate_rewards_owner_read ON "affiliate_rewards"
  FOR SELECT
  USING ("referrerUserId" = public.request_user_id());

CREATE POLICY affiliate_rewards_staff ON "affiliate_rewards"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- Slice 5: friends / follows ----------------------------------------------
ALTER TABLE "follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "follows" FORCE ROW LEVEL SECURITY;

-- Visible to both parties (a member can see who follows them, not just who
-- they follow); only the follower can create/remove the edge.
CREATE POLICY follows_parties_read ON "follows"
  FOR SELECT
  USING (
    "followerId" = public.request_user_id()
    OR "followingId" = public.request_user_id()
  );

CREATE POLICY follows_follower_write ON "follows"
  FOR INSERT
  WITH CHECK ("followerId" = public.request_user_id());

CREATE POLICY follows_follower_delete ON "follows"
  FOR DELETE
  USING ("followerId" = public.request_user_id());

ALTER TABLE "friend_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_posts" FORCE ROW LEVEL SECURITY;

CREATE POLICY friend_posts_owner ON "friend_posts"
  FOR ALL
  USING ("authorId" = public.request_user_id())
  WITH CHECK ("authorId" = public.request_user_id());

-- The feed: any signed-in member reads any other member's APPROVED post
-- (this is a follow/feed graph, not owner-private content -- see the spec's
-- "published community posts" public-read category).
CREATE POLICY friend_posts_feed_read ON "friend_posts"
  FOR SELECT
  USING ("moderationStatus" = 'APPROVED' AND public.request_user_id() IS NOT NULL);

CREATE POLICY friend_posts_staff ON "friend_posts"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "friend_post_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_post_likes" FORCE ROW LEVEL SECURITY;
CREATE POLICY friend_post_likes_owner ON "friend_post_likes"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());
CREATE POLICY friend_post_likes_read ON "friend_post_likes"
  FOR SELECT
  USING (public.request_user_id() IS NOT NULL);

ALTER TABLE "friend_post_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_post_comments" FORCE ROW LEVEL SECURITY;
CREATE POLICY friend_post_comments_owner ON "friend_post_comments"
  FOR ALL
  USING ("authorId" = public.request_user_id())
  WITH CHECK ("authorId" = public.request_user_id());
CREATE POLICY friend_post_comments_read ON "friend_post_comments"
  FOR SELECT
  USING (public.request_user_id() IS NOT NULL);

ALTER TABLE "friend_post_tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "friend_post_tags" FORCE ROW LEVEL SECURITY;
CREATE POLICY friend_post_tags_read ON "friend_post_tags"
  FOR SELECT
  USING (
    "taggedUserId" = public.request_user_id()
    OR EXISTS (SELECT 1 FROM "friend_posts" fp WHERE fp.id = "friend_post_tags"."postId" AND fp."authorId" = public.request_user_id())
  );
CREATE POLICY friend_post_tags_write ON "friend_post_tags"
  FOR INSERT
  WITH CHECK (
    EXISTS (SELECT 1 FROM "friend_posts" fp WHERE fp.id = "friend_post_tags"."postId" AND fp."authorId" = public.request_user_id())
  );
CREATE POLICY friend_post_tags_delete ON "friend_post_tags"
  FOR DELETE
  USING (
    EXISTS (SELECT 1 FROM "friend_posts" fp WHERE fp.id = "friend_post_tags"."postId" AND fp."authorId" = public.request_user_id())
  );

-- --- Slice 4: Village community (covenant_community_*) ----------------------
ALTER TABLE "covenant_community_rooms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_rooms" FORCE ROW LEVEL SECURITY;
CREATE POLICY covenant_community_rooms_member_read ON "covenant_community_rooms"
  FOR SELECT
  USING (public.request_user_id() IS NOT NULL AND "activeStatus" = true);
CREATE POLICY covenant_community_rooms_staff ON "covenant_community_rooms"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "covenant_community_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_posts" FORCE ROW LEVEL SECURITY;
CREATE POLICY covenant_community_posts_owner ON "covenant_community_posts"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());
CREATE POLICY covenant_community_posts_member_read ON "covenant_community_posts"
  FOR SELECT
  USING ("moderationStatus" = 'APPROVED' AND public.request_user_id() IS NOT NULL);
CREATE POLICY covenant_community_posts_staff ON "covenant_community_posts"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "covenant_community_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "covenant_community_comments" FORCE ROW LEVEL SECURITY;
CREATE POLICY covenant_community_comments_owner ON "covenant_community_comments"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());
CREATE POLICY covenant_community_comments_member_read ON "covenant_community_comments"
  FOR SELECT
  USING ("moderationStatus" = 'APPROVED' AND public.request_user_id() IS NOT NULL);
CREATE POLICY covenant_community_comments_staff ON "covenant_community_comments"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "community_post_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "community_post_likes" FORCE ROW LEVEL SECURITY;
CREATE POLICY community_post_likes_owner ON "community_post_likes"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());
CREATE POLICY community_post_likes_read ON "community_post_likes"
  FOR SELECT
  USING (public.request_user_id() IS NOT NULL);

ALTER TABLE "community_post_follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "community_post_follows" FORCE ROW LEVEL SECURITY;
CREATE POLICY community_post_follows_owner ON "community_post_follows"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

-- --- Slice 4/5: member-run Groups (groups, distinct from Prisma model
--     CommunityGroup, which is the out-of-scope CoachUser feature) ----------
ALTER TABLE "groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "groups" FORCE ROW LEVEL SECURITY;

CREATE POLICY groups_owner ON "groups"
  FOR ALL
  USING ("createdByUserId" = public.request_user_id())
  WITH CHECK ("createdByUserId" = public.request_user_id());

CREATE POLICY groups_member_read ON "groups"
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM "group_memberships" gm
      WHERE gm."groupId" = "groups".id AND gm."userId" = public.request_user_id()
    )
  );

CREATE POLICY groups_listed_read ON "groups"
  FOR SELECT
  USING ("isListed" = true);

CREATE POLICY groups_staff ON "groups"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "group_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_memberships" FORCE ROW LEVEL SECURITY;

CREATE POLICY group_memberships_self ON "group_memberships"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

CREATE POLICY group_memberships_group_owner ON "group_memberships"
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM "groups" g
      WHERE g.id = "group_memberships"."groupId" AND g."createdByUserId" = public.request_user_id()
    )
  );

CREATE POLICY group_memberships_staff ON "group_memberships"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "group_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_posts" FORCE ROW LEVEL SECURITY;

CREATE POLICY group_posts_owner ON "group_posts"
  FOR ALL
  USING ("authorId" = public.request_user_id())
  WITH CHECK ("authorId" = public.request_user_id());

CREATE POLICY group_posts_member_read ON "group_posts"
  FOR SELECT
  USING (
    "moderationStatus" = 'APPROVED'
    AND EXISTS (
      SELECT 1 FROM "group_memberships" gm
      WHERE gm."groupId" = "group_posts"."groupId" AND gm."userId" = public.request_user_id()
    )
  );

CREATE POLICY group_posts_staff ON "group_posts"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "group_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_comments" FORCE ROW LEVEL SECURITY;

CREATE POLICY group_comments_owner ON "group_comments"
  FOR ALL
  USING ("authorId" = public.request_user_id())
  WITH CHECK ("authorId" = public.request_user_id());

CREATE POLICY group_comments_member_read ON "group_comments"
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM "group_posts" gp
      JOIN "group_memberships" gm ON gm."groupId" = gp."groupId"
      WHERE gp.id = "group_comments"."postId" AND gm."userId" = public.request_user_id()
    )
  );

CREATE POLICY group_comments_staff ON "group_comments"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

-- --- Slice 4: Prayer Circles (staff-curated; canAccess() plan-gated in app) --
ALTER TABLE "prayer_circles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circles" FORCE ROW LEVEL SECURITY;

CREATE POLICY prayer_circles_leader ON "prayer_circles"
  FOR ALL
  USING ("leaderUserId" = public.request_user_id())
  WITH CHECK ("leaderUserId" = public.request_user_id());

CREATE POLICY prayer_circles_public_read ON "prayer_circles"
  FOR SELECT
  USING ("isPublished" = true);

CREATE POLICY prayer_circles_staff ON "prayer_circles"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "prayer_circle_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_memberships" FORCE ROW LEVEL SECURITY;

CREATE POLICY prayer_circle_memberships_self ON "prayer_circle_memberships"
  FOR ALL
  USING ("userId" = public.request_user_id())
  WITH CHECK ("userId" = public.request_user_id());

CREATE POLICY prayer_circle_memberships_leader ON "prayer_circle_memberships"
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM "prayer_circles" pc
      WHERE pc.id = "prayer_circle_memberships"."circleId" AND pc."leaderUserId" = public.request_user_id()
    )
  );

CREATE POLICY prayer_circle_memberships_staff ON "prayer_circle_memberships"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));

ALTER TABLE "prayer_circle_posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prayer_circle_posts" FORCE ROW LEVEL SECURITY;

CREATE POLICY prayer_circle_posts_owner ON "prayer_circle_posts"
  FOR ALL
  USING ("authorId" = public.request_user_id())
  WITH CHECK ("authorId" = public.request_user_id());

CREATE POLICY prayer_circle_posts_member_read ON "prayer_circle_posts"
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM "prayer_circle_memberships" pcm
      WHERE pcm."circleId" = "prayer_circle_posts"."circleId" AND pcm."userId" = public.request_user_id()
    )
  );

CREATE POLICY prayer_circle_posts_staff ON "prayer_circle_posts"
  FOR ALL
  USING (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'))
  WITH CHECK (public.request_app_role() IN ('STAFF', 'ADMIN', 'SUPER_ADMIN'));
