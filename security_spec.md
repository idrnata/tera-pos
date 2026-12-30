# Security Specification — Tera Multi-Business POS

## 1. Data Invariants
1. Every `/users/{userId}` document can only be read, created, or updated by `request.auth.uid == userId`.
2. Every `/businesses/{businessId}` document belongs to a single verified `ownerId` (`request.auth.uid`). No cross-tenant reads or writes are allowed.
3. Every subcollection document (`items`, `customers`, `suppliers`, `quotations`, `transactions`, `inventoryMovements`, `expenses`, `shifts`, `staff`) must carry `businessId == path.businessId` and `ownerId == request.auth.uid` matching the parent business document's `ownerId`.
4. All document IDs (`businessId`, `itemId`, etc.) must pass `isValidId(id)` (`^[a-zA-Z0-9_-]+$`, max length 128).
5. All `create` writes verify `request.auth.token.email_verified == true` and strict key allowlists (`hasAll` + `hasOnly`).
6. All `update` writes verify `isValid[Entity](incoming())`, preserve immutable fields (`ownerId`, `businessId`, `createdAt`), and validate `affectedKeys().hasOnly(...)`.
7. Timestamps (`createdAt`, `updatedAt`) are strictly enforced with `request.time`.
8. Terminal states: Voided transactions cannot be un-voided or edited further; closed shifts cannot be reopened or mutated; converted quotations cannot be re-converted.

## 2. Dirty Dozen Adversarial Payloads
1. **Cross-Tenant Read**: User B tries to `get /businesses/{bizA}` -> `PERMISSION_DENIED`.
2. **Owner Spoofing on Create**: User A creates `/businesses/{bizX}` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection**: User A creates item with extra key `isAdmin: true` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: Auth token with `email_verified: false` tries to create a transaction -> `PERMISSION_DENIED`.
5. **Poisoned Doc ID**: Create item at `/businesses/{bizA}/items/bad id with spaces!` -> `PERMISSION_DENIED`.
6. **Oversized String DoW**: Create customer with 10,000-char `name` -> `PERMISSION_DENIED`.
7. **Immutable Field Tampering**: Update transaction changing `ownerId` or `businessId` or `createdAt` -> `PERMISSION_DENIED`.
8. **Client Timestamp Forgery**: Create expense with `createdAt: "2020-01-01"` -> `PERMISSION_DENIED`.
9. **Blanket List Scraping**: User B runs `list` on `/businesses` without matching `ownerId` -> `PERMISSION_DENIED`.
10. **Voided Transaction Mutation**: Update a transaction where `existing().voided == true` -> `PERMISSION_DENIED`.
11. **Closed Shift Tampering**: Update a shift where `existing().status == "closed"` -> `PERMISSION_DENIED`.
12. **Unbounded Array Flood**: Create an item with `variants.size() == 500` -> `PERMISSION_DENIED`.
