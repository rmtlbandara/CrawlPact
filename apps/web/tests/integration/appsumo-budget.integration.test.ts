import { createDb } from "@crawlpact/database";
import { expect, it } from "vitest";
import { activeLifetimeTier } from "../../src/lib/plan";
import { domainsForRetention } from "../../src/lib/data-retention";
import { createD1TestHarness } from "./d1-harness";

it("bounds D1 reads across growing linked cohorts with five domains per account", async () => {
  const h = await createD1TestHarness();
  try {
    const db = createDb(h.db);
    let previous = 0;
    for (const size of [25, 50, 100, 200, 1000]) {
      const numbers =
        "WITH RECURSIVE seq(i) AS (SELECT CAST(?1 AS INTEGER) UNION ALL SELECT i+1 FROM seq WHERE i<?2)";
      const statements = [
        "INSERT INTO users(id,display_name,plan_id) SELECT 'u'||i,'Budget fixture','free' FROM seq",
        "INSERT INTO appsumo_licenses(key_hash,root_hash,tier,state,changed_at,claimed,owner_id) SELECT 'live:'||i,'live:'||i,2,'active','2025-01-01',1,'u'||i FROM seq",
        "INSERT INTO appsumo_grants(root,key_hash,user_id) SELECT 'live:'||i,'live:'||i,'u'||i FROM seq",
        "INSERT INTO domains(id,owner_user_id,canonical_origin,original_input,display_name) SELECT 'd'||i||'-'||n,'u'||i,'https://site'||n||'.example','fixture','Fixture' FROM seq CROSS JOIN (SELECT 1 n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5)",
      ];
      await h.db.batch(
        statements.map((s) => h.db.prepare(numbers + " " + s).bind(previous + 1, size)),
      );
      previous = size;
      let reads = 0;
      for (const days of [30, 365, 730, 1095]) {
        const query = domainsForRetention(db, days, new Date("2030-01-01")).toSQL();
        const result = await h.db
          .prepare("SELECT count(*) n FROM (" + query.sql + ")")
          .bind(...query.params)
          .all<{ n: number }>();
        expect(result.results[0]?.n).toBe(days === 365 ? size * 5 : 0);
        reads += 2 * result.meta.rows_read; // same four windows for scans and verifications
      }
      const tierQuery = activeLifetimeTier(db, "u" + size).toSQL();
      const lookup = await h.db
        .prepare(tierQuery.sql)
        .bind(...tierQuery.params)
        .all<{ tier: number }>();
      expect(lookup.results[0]?.tier).toBe(2);
      expect(lookup.meta.rows_read).toBeLessThan(20);
      const domain = await h.db
        .prepare("SELECT included FROM appsumo_domain_policy WHERE id=?")
        .bind("d" + size + "-1")
        .all<{ included: number }>();
      expect(domain.results[0]?.included).toBe(1);
      expect(domain.meta.rows_read).toBeLessThan(60);
      process.stdout.write(
        "AppSumo D1 budget " +
          JSON.stringify({
            licenses: size,
            domains: size * 5,
            retentionRows: reads,
            lookupRows: lookup.meta.rows_read,
            domainRows: domain.meta.rows_read,
          }) +
          "\n",
      );
      expect(reads).toBeLessThan(size * 360);
    }
  } finally {
    await h.dispose();
  }
}, 45000);
