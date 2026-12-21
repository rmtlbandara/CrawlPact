import { createHmac } from "node:crypto";
import type { LicenseEvent } from "../../src/lib/billing/appsumo";

export function signedDeliveryRequest(
  event: LicenseEvent,
  time = Date.now(),
  secret = "local-fixture-signing-secret",
) {
  const body = JSON.stringify(event);
  const signature = createHmac("sha256", secret)
    .update(time + body)
    .digest("hex");
  return new Request("http://localhost:4321/api/appsumo/webhook", {
    method: "POST",
    body,
    headers: { "X-Appsumo-Timestamp": String(time), "X-Appsumo-Signature": signature },
  });
}
