import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { plans } from "./plans";
import { users } from "./identity";

// Mirrors packages/database/migrations/0003_billing.sql.
export const billingCustomers = sqliteTable("billing_customers", {
  id: text("id").primaryKey(),
  // Nullable since migration 0013: survives account deletion (SET NULL, not
  // CASCADE) so the billing/transaction trail is preserved independent of
  // the owning account's lifecycle (SRS §34).
  userId: text("user_id").references(() => users.id),
  paddleCustomerId: text("paddle_customer_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const subscriptions = sqliteTable("subscriptions", {
  id: text("id").primaryKey(),
  billingCustomerId: text("billing_customer_id")
    .notNull()
    .references(() => billingCustomers.id),
  paddleSubscriptionId: text("paddle_subscription_id").notNull(),
  planId: text("plan_id")
    .notNull()
    .references(() => plans.id),
  status: text("status")
    .notNull()
    .$type<"active" | "trialing" | "past_due" | "paused" | "cancelled" | "expired">(),
  currentPeriodEnd: text("current_period_end"),
  cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" }).notNull().default(false),
  lastPaddleEventId: text("last_paddle_event_id"),
  // The Paddle event `occurred_at` last actually applied to this row —
  // compared inside the same UPDATE's WHERE clause (compare-and-swap) to
  // atomically reject a stale, out-of-order concurrent delivery. See
  // migration 0019 and docs/status/BILLING_WEBHOOK_RACE_TEST_FLAKE.md.
  lastAppliedOccurredAt: text("last_applied_occurred_at"),
  syncError: text("sync_error"),
  // Additive Phase 6 columns (migration 0021) — the exact price/interval this subscription is
  // actually on, and an optional scheduled downgrade. A scheduled downgrade is never applied to
  // Paddle until `scheduledChangeEffectiveAt` arrives — see
  // docs/billing/PLAN_CHANGE_AND_PRORATION_POLICY.md — so current entitlements are preserved
  // automatically until then, with no extra gating logic needed.
  paddlePriceId: text("paddle_price_id"),
  billingInterval: text("billing_interval").$type<"month" | "year">(),
  scheduledPlanId: text("scheduled_plan_id").$type<"free" | "solo" | "pro" | "agency">(),
  scheduledPaddlePriceId: text("scheduled_paddle_price_id"),
  scheduledChangeEffectiveAt: text("scheduled_change_effective_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const transactions = sqliteTable("transactions", {
  id: text("id").primaryKey(),
  paddleTransactionId: text("paddle_transaction_id").notNull(),
  billingCustomerId: text("billing_customer_id")
    .notNull()
    .references(() => billingCustomers.id),
  subscriptionId: text("subscription_id").references(() => subscriptions.id),
  currency: text("currency").notNull(),
  grossAmountCents: integer("gross_amount_cents").notNull(),
  taxAmountCents: integer("tax_amount_cents"),
  status: text("status").notNull(),
  refundStatus: text("refund_status"),
  chargebackStatus: text("chargeback_status"),
  occurredAt: text("occurred_at").notNull(),
  createdAt: text("created_at").notNull(),
});

export const webhookEvents = sqliteTable("webhook_events", {
  id: text("id").primaryKey(),
  paddleEventId: text("paddle_event_id").notNull(),
  eventType: text("event_type").notNull(),
  status: text("status")
    .notNull()
    .$type<"pending" | "processed" | "ignored" | "failed" | "retrying" | "permanently_failed">(),
  relatedBillingCustomerId: text("related_billing_customer_id").references(
    () => billingCustomers.id,
  ),
  relatedSubscriptionId: text("related_subscription_id").references(() => subscriptions.id),
  payloadRedacted: text("payload_redacted").notNull(),
  error: text("error"),
  attempts: integer("attempts").notNull().default(0),
  receivedAt: text("received_at").notNull(),
  occurredAt: text("occurred_at").notNull(),
  processedAt: text("processed_at"),
  lastRetryAt: text("last_retry_at"),
});

export const temporaryEntitlements = sqliteTable("temporary_entitlements", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  grantedPlanId: text("granted_plan_id")
    .notNull()
    .references(() => plans.id),
  reason: text("reason").notNull(),
  // Nullable since migration 0015: survives the granting admin's account
  // being deleted (SET NULL, not left dangling) — the entitlement grant
  // itself remains a real audit record.
  grantedByUserId: text("granted_by_user_id").references(() => users.id),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  revokedAt: text("revoked_at"),
});

// RISK-060 follow-up: daily self-check of the Worker's own Paddle API key.
// Mirrors packages/database/migrations/0047_paddle_api_key_checks.sql. Never
// holds the key itself -- only Paddle's public `apikey_...` id and metadata.
export const paddleApiKeyChecks = sqliteTable("paddle_api_key_checks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  checkedAt: text("checked_at").notNull(),
  environment: text("environment").notNull(),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  httpStatus: integer("http_status"),
  errorCode: text("error_code"),
  accountId: text("account_id"),
  apiKeyId: text("api_key_id"),
  keyStatus: text("key_status"),
  expiresAt: text("expires_at"),
  exposedAt: text("exposed_at"),
  missingPermissions: text("missing_permissions").notNull().default("[]"),
});
