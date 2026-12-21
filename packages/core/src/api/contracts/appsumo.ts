import { z } from "zod";
export const appsumoKeySchema = z.string().regex(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i);
export const appsumoEventSchema = z
  .object({
    license_key: appsumoKeySchema,
    prev_license_key: appsumoKeySchema.optional(),
    event: z.enum(["purchase", "activate", "upgrade", "downgrade", "deactivate"]),
    created_at: z.number().int().nonnegative().safe(),
    event_timestamp: z.number().int().nonnegative().safe(),
    tier: z.number().int().positive(),
    partner_plan_name: z.string().max(200).optional(),
    test: z.literal(true).optional(),
    unit_quantity: z.number().int().optional(),
    parent_license_key: z.never().optional(),
    subscription: z.never().optional(),
  })
  .refine((e) =>
    e.event === "upgrade" || e.event === "downgrade"
      ? !!e.prev_license_key && e.prev_license_key.toLowerCase() !== e.license_key.toLowerCase()
      : !e.prev_license_key,
  );
export const appsumoLookupSchema = z.object({
  licenseKey: appsumoKeySchema,
  test: z.boolean().default(false),
});
export const appsumoCallbackSchema = z.string().min(1).max(1024);

export const appsumoResolutionSchema = z.object({
  receiptId: z.string().min(1).max(160),
  action: z.enum(["remap", "dismiss"]),
  caseReference: z.string().trim().min(3).max(120),
  verifiedTier: z.number().int().min(1).max(4).optional(),
});
