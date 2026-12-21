# API Contracts

All typed contracts live in `packages/core/src/api/contracts/*.ts` (zod schemas, exported
TypeScript types). This document explains the conventions; the code is the source of truth for
exact shapes.

## Standard response envelope

Every endpoint returns one of:

```ts
{ ok: true, data: T, requestId: string }
{ ok: false, error: { code: ErrorCode, message: string, requestId: string, details?: object } }
```

`requestId` is a fresh UUID per request, always present, and safe to show to the caller for
support purposes (see `docs/api/ERROR_CATALOGUE.md` for the `code` vocabulary).

## Partner licensing

The app-host `POST /api/appsumo/webhook` uses the provider's signed, timestamped raw JSON contract. It acknowledges committed deliveries with HTTP 200 and `{"success":true,"event":"<accepted event>","requestId":"…"}`. The app-host `GET /api/appsumo/callback` accepts the provider's bare readiness probe and exchanges a buyer code for a short-lived claim before redirecting to `/app/appsumo`. A recent CrawlPact session and same-origin confirmation complete the claim. The support viewer's `POST /api/admin/appsumo-lookup` accepts a license key in the request body and returns the standard envelope with redacted state and delivery history. The bare probe includes the current licensing stage and a boolean readiness result. A recent super administrator can remap or dismiss a held receipt through `POST /api/admin/appsumo-resolve` using the receipt ID and partner case reference. The receipt retains the successful audit request ID. [AppSumo decision](../architecture/adr/ADR-0013-APPSUMO-LIFETIME-GRANTS.md)

## Pagination

Cursor-based, not offset-based, so results stay stable under concurrent writes on large,
frequently-mutated tables (scans, findings, security events):

```ts
type PageRequest = { cursor?: string; limit?: number }; // limit defaults to 25, max 100
type PageResponse<T> = { items: T[]; nextCursor: string | null };
```

## Authentication and rate-limit errors

Modelled as ordinary envelope errors with dedicated codes (`UNAUTHENTICATED`, `FORBIDDEN`,
`RATE_LIMITED`) rather than a special-cased response shape — one envelope shape for every
endpoint keeps client-side handling uniform.

## Contracts defined vs. implemented in Part 1

| Contract                                 | Schema defined | Endpoint implemented                                     |
| ---------------------------------------- | -------------- | -------------------------------------------------------- |
| Audit creation/state/report (`audit.ts`) | Yes            | `POST /api/audit` only (returns `AUDIT_ENGINE_DISABLED`) |
| Authentication (`auth.ts`)               | Yes            | No                                                       |
| Domains (`domains.ts`)                   | Yes            | No                                                       |
| Groups (`groups.ts`)                     | Yes            | No                                                       |
| Notifications (`notifications.ts`)       | Yes            | No                                                       |
| Billing (`billing.ts`)                   | Yes            | No                                                       |
| Report sharing (`sharing.ts`)            | Yes            | No                                                       |
| Admin (`admin.ts`)                       | Yes            | No                                                       |

Per Step 12's instruction not to implement full business logic ahead of schedule, only the
audit-creation endpoint is wired to a route in Part 1; the rest exist as compile-time contracts
so later parts build against an agreed shape instead of inventing one ad hoc.
