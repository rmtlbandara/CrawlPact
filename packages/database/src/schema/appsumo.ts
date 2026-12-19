import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./identity";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

export const appsumoLicenses = sqliteTable("appsumo_licenses", {
  keyHash: text("key_hash").primaryKey(),
  predecessor: text("predecessor")
    .unique()
    .references((): AnySQLiteColumn => appsumoLicenses.keyHash),
  tier: integer("tier"),
  state: text("state").notNull().default("pending"),
  eventTime: integer("event_time").notNull().default(-1),
  eventRank: integer("event_rank").notNull().default(-1),
  changedAt: text("changed_at").notNull(),
  ownerId: text("owner_id").references(() => users.id, { onDelete: "set null" }),
  claimed: integer("claimed", { mode: "boolean" }).notNull().default(false),
});
export const appsumoReceipts = sqliteTable("appsumo_receipts", {
  id: text("id").primaryKey(),
  keyHash: text("key_hash").notNull(),
  event: text("event").notNull(),
  createdAt: integer("created_at").notNull(),
  receivedAt: text("received_at").notNull(),
  tier: integer("tier"),
});
export const appsumoClaims = sqliteTable("appsumo_claims", {
  tokenHash: text("token_hash").primaryKey(),
  licenseDigest: text("license_digest").notNull(),
  expiresAt: integer("expires_at").notNull(),
});
