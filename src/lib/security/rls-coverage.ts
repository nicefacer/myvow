/**
 * What row-level security covers, written down.
 *
 * RLS is not expressible in schema.prisma, so it lives in hand-written
 * migrations -- which meant the only way to know what was protected was to
 * read the migration files and keep a count in your head.
 *
 * As of 20261104210000_postgres_rls_phase3_all_tables, the answer is simple:
 * EVERY table in the public schema has row security ENABLEd and FORCEd. The
 * lists below record which POLICY each one carries, because "RLS is on" and
 * "the right rule is enforced" are different claims and only the second one
 * is worth anything.
 *
 * Checked by __tests__/rls-coverage.test.ts (contract, no database) and by
 * `npm run db:rls` against any environment's DATABASE_URL.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/**
 * The one table deliberately left alone.
 *
 * _prisma_migrations is Prisma's own bookkeeping, read and written by the
 * migration engine before any app GUC exists. Row security on it can wedge
 * `prisma migrate`.
 */
export const RLS_EXEMPT_TABLES = ['_prisma_migrations'] as const

/** Phase 1/2 tables, each with a policy written for it by hand. */
export const RLS_POLICY_PHASE1 = [
  'ai_chat_messages',
  'ai_conversations',
  'chatrestore_collection_items',
  'chatrestore_collections',
  'chatrestore_connectors',
  'chatrestore_projects',
  'conversation_agreements',
  'covenant_case_profiles',
  'covenant_subscriptions',
  'journal_entries',
  'ledger_transactions',
  'streaks',
  'users_phi',
  'wallets',
  'weekly_check_ins',] as const

/** The User table: a member's own row, keyed on its own primary key. */
export const RLS_POLICY_SELF = [
  'User',] as const

/** Owner-only: "userId" (or "ownerUserId") must equal app.user_id. */
export const RLS_POLICY_OWNER = [
  'accounts',
  'admin_page_grant_events',
  'admin_page_grants',
  'audit_logs',
  'auth_codes',
  'chat_feedback',
  'chat_usage_events',
  'church_memberships',
  'coach_applications',
  'coach_course_enrollments',
  'coach_courses',
  'coach_forum_members',
  'coach_forum_post_likes',
  'coach_product_reviews',
  'coach_profiles',
  'coach_subscriptions',
  'comments',
  'community_post_follows',
  'community_post_likes',
  'conduct_actions',
  'conversation_participants',
  'counselors',
  'covenant_community_comments',
  'covenant_community_posts',
  'covenant_community_room_bans',
  'covenant_payments',
  'crisis_events',
  'friend_post_likes',
  'group_memberships',
  'marriage_events',
  'media_objects',
  'mood_logs',
  'notification_preferences',
  'notifications',
  'orders',
  'prayer_circle_memberships',
  'prayer_logs',
  'promotion_requests',
  'push_subscriptions',
  'referral_links',
  'safety_events',
  'sessions',
  'shop_payout_accounts',
  'staff',
  'support_tickets',
  'testimonial_session_invites',
  'testimonials',
  'trusted_devices',
  'user_badges',
  'user_presence',
  'volunteers',
  'xp_events',] as const

/**
 * Ownership through a parent row, as an EXISTS subquery.
 *
 * Each of these mirrors the walk the application already performs, so the
 * database now states the same rule the handler does.
 */
export const RLS_POLICY_PARENT = [
  'conversations',
  'messages',
  'plan_days',
  'restoration_plans',] as const

/**
 * Row security ON, and deliberately NO permissive policy -- which denies the
 * restricted myvow_app role outright. Reference data, public content, join
 * tables, financial ledgers, moderation records and service tables.
 *
 * This is a choice, not an omission. Writing a speculative "anyone may read
 * this" policy for each would be 140 unreviewed security decisions made by
 * guesswork; denying the restricted role is fail-closed and costs nothing
 * today, because no withRls() call site touches any of them.
 *
 * The consequence, so nobody debugs it twice: point a withRls() path at one of
 * these and it returns NOTHING until a migration gives it a policy. Move the
 * table into the right list above when that happens.
 *
 * The Theological Source Comparison Engine's nine tables are here for a reason
 * worth stating, because they look like the exception. They DO have a
 * record-level access rule -- SourceVisibility -- and it is enforced in the
 * application, in one place (src/lib/theology/visibility.ts), on the elevated
 * connection. A database policy for them would have to re-express that rule in
 * SQL against a GUC nothing sets, which is two implementations of a security
 * boundary rather than one. Denying the restricted role outright is the
 * fail-closed position and keeps the boundary in the file whose tests walk
 * every band and owner across it.
 */
export const RLS_ELEVATED_ONLY = [
  '_BeneficiaryToProgram',
  '_ProgramToStaff',
  'acquisition_prospects',
  'add_on_requests',
  'affiliate_rewards',
  'ai_milestones',
  'analytics_runs',
  'attendance',
  'badges',
  'beneficiaries',
  'beneficiary_services',
  'blocks',
  'blog_posts',
  'booking_requests',
  'boost_pricing',
  'business_associate_agreements',
  'cap_keys',
  'case_access_events',
  'case_handoffs',
  'case_notes',
  'cash_position_snapshots',
  'certificate_deliveries',
  'certificate_reviews',
  'certificates',
  'church_briefing_requests',
  'church_crisis_contacts',
  'church_dashboard_metrics',
  'church_doctrinal_profiles',
  'church_member_proxies',
  'churches',
  'clinical_extensions',
  'coach_appointments',
  'coach_availability',
  'coach_course_activities',
  'coach_course_ai_jobs',
  'coach_course_lessons',
  'coach_course_progress',
  'coach_course_releases',
  'coach_course_responses',
  'coach_course_sales',
  'coach_course_sections',
  'coach_credentials',
  'coach_forum_categories',
  'coach_forum_comments',
  'coach_forum_posts',
  'coach_forums',
  'coach_product_benefits',
  'coach_product_extras',
  'coach_product_faqs',
  'coach_product_media',
  'coach_product_orders',
  'coach_product_packages',
  'coach_products',
  'coach_services',
  'coach_storefront_events',
  'coach_storefront_sections',
  'coach_testimonials',
  'coach_time_off',
  'coach_users',
  'community_groups',
  'community_posts',
  'comparison_brief_runs',
  'conduct_reports',
  'contact_messages',
  'content_access_grants',
  'contributor_memberships',
  'counseling_messages',
  'counseling_sessions',
  'counselor_training_records',
  'denominations',
  'course_answers',
  'course_enrollments',
  'course_modules',
  'course_progress',
  'course_questions',
  'courses',
  'covenant_community_post_media',
  'covenant_community_rooms',
  'disclosure_documents',
  'discount_codes',
  'discount_redemptions',
  'dispute_claims',
  'dispute_messages',
  'dispute_triage',
  'document_chunks',
  'document_rights_grants',
  'engagement_consents',
  'escrow_audit_trail',
  'escrow_transactions',
  'event_registrations',
  'event_volunteers',
  'events',
  'finance_input_sets',
  'firewall_events',
  'follows',
  'friend_post_comments',
  'friend_post_tags',
  'friend_posts',
  'group_applications',
  'group_comments',
  'group_posts',
  'groups',
  'human_reviews',
  'identity_access_events',
  'knowledge_authors',
  'knowledge_base_articles',
  'knowledge_categories',
  'knowledge_contributors',
  'knowledge_documents',
  'knowledge_resources',
  'listing_fees',
  'marriage_milestone_ledger',
  'media',
  'member_corpus_preferences',
  'order_items',
  'package_purchases',
  'pastoral_extensions',
  'payroll',
  'performance_reviews',
  'platform_fee_settings',
  'platform_goodwill_payments',
  'position_evidence',
  'position_holders',
  'prayer_circle_posts',
  'prayer_circle_sessions',
  'prayer_circles',
  'products',
  'program_activities',
  'program_listings',
  'program_reports',
  'programs',
  'referral_attributions',
  'refund_requests',
  'resource_attribution_events',
  'resource_authorships',
  'resource_category_links',
  'resource_chunks',
  'resource_jobs',
  'resource_permission_grants',
  'resource_processing_events',
  'resource_requests',
  'retainer_subscriptions',
  'review_claim_events',
  'reviews',
  'saved_prompts',
  'scim_tokens',
  'scripture_verses',
  'sermon_jobs',
  'service_quotes',
  'service_scope_agreements',
  'session_feedback',
  'shop_fee_settings',
  'shop_payouts',
  'shop_seller_ledger',
  'source_organisations',
  'source_passages',
  'support_messages',
  'testimonial_live_sessions',
  'theological_positions',
  'theological_questions',
  'theological_sources',
  'theological_traditions',
  'training_subscriptions',
  'verification_tokens',
  'webhook_nonces',] as const

/** Every table that must have row security enabled and forced. */
export const RLS_COVERED_TABLES = [
  ...RLS_POLICY_PHASE1,
  ...RLS_POLICY_SELF,
  ...RLS_POLICY_OWNER,
  ...RLS_POLICY_PARENT,
  ...RLS_ELEVATED_ONLY,
] as const

/** Tables that carry a policy, as opposed to being denied outright. */
export const RLS_TABLES_WITH_POLICY = [
  ...RLS_POLICY_PHASE1,
  ...RLS_POLICY_SELF,
  ...RLS_POLICY_OWNER,
  ...RLS_POLICY_PARENT,
] as const

export type RlsTableState = {
  table: string
  enabled: boolean
  forced: boolean
  policies: number
}

/**
 * The SQL that reports RLS state for the public schema. Kept here so the test
 * and the script cannot drift apart on what they ask the database.
 */
export const RLS_STATE_QUERY = `
  SELECT c.relname AS table,
         c.relrowsecurity      AS enabled,
         c.relforcerowsecurity AS forced,
         (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relkind = 'r'
   ORDER BY c.relname
`

/** One table's shortfall, in words. */
export type RlsGap = { table: string; problem: string }

/**
 * Compares a live database against the contract.
 *
 * FORCE matters as much as ENABLE: without it the table owner is exempt from
 * its own policies, so the elevated-client bypass stops being a deliberate
 * BYPASSRLS grant and becomes an accident of who created the table.
 */
export function rlsGaps(
  state: readonly RlsTableState[],
  covered: readonly string[] = RLS_COVERED_TABLES,
  withPolicy: readonly string[] = RLS_TABLES_WITH_POLICY
): RlsGap[] {
  const byTable = new Map(state.map((row) => [row.table, row]))
  const gaps: RlsGap[] = []
  const needsPolicy = new Set<string>(withPolicy)

  for (const table of covered) {
    const row = byTable.get(table)
    if (!row) {
      gaps.push({ table, problem: 'table not found in the public schema' })
      continue
    }
    if (!row.enabled) {
      gaps.push({ table, problem: 'row level security is not ENABLEd' })
      continue
    }
    if (!row.forced) {
      gaps.push({ table, problem: 'row level security is ENABLEd but not FORCEd' })
      continue
    }
    if (needsPolicy.has(table) && row.policies === 0) {
      gaps.push({ table, problem: 'has row security but no policy, so it denies everyone' })
    }
  }
  return gaps
}

/**
 * Tables in the database that the contract says nothing about.
 *
 * This is what catches a NEW table shipping without a decision: every table
 * must be in one of the lists above, or in RLS_EXEMPT_TABLES.
 */
export function unaccountedTables(
  state: readonly RlsTableState[],
  covered: readonly string[] = RLS_COVERED_TABLES,
  exempt: readonly string[] = RLS_EXEMPT_TABLES
): string[] {
  const known = new Set<string>([...covered, ...exempt])
  return state.map((row) => row.table).filter((table) => !known.has(table))
}
