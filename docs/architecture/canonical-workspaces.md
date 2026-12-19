# Bower canonical workspace foundation

## Objective
Make workspace identity and membership the authoritative ownership and access boundary before document, storage, portfolio, and other customer-owned modules are migrated.

## Domain model
- A user receives exactly one personal workspace.
- Every company receives exactly one company workspace.
- A user can belong to multiple company workspaces.
- Company ownership is represented by an active administrator membership.
- A team invitation does not become an access grant until it has both an authenticated user identity and an accepted timestamp.
- Properties belong to exactly one operating workspace. Existing `user_id` and `company_id` columns remain compatibility references during the staged migration.
- A user's active company workspace is selected through a validated HTTP-only cookie; company authorization rechecks membership on every request.
- Portfolio membership groups properties but never grants property access.
- Legal ownership, management authority, workspace membership, and portfolio grouping remain distinct relationships.
- Existing legal-owner identities and shares cannot be changed through ordinary property edits; later changes require an append-only ownership-transfer record.
- Multiple management companies retain independent landlord/property CRM links when one company's property relationships are refreshed.

## Authorization contract
- Only `workspace_memberships.status = 'active'` with a non-null `accepted_at` grants access.
- Pending, suspended, and removed memberships do not grant access.
- Both legacy company-membership function signatures delegate to the same canonical membership predicate.
- Workspace membership changes are visible only to the member or workspace administrators.
- Company workspace administrators are the only users who can manage workspace memberships.
- New Auth users and new companies are provisioned through database triggers.
- No authorization decision is based on user-editable JWT metadata.

## Property and management authority
- A company-owned property's legacy `user_id` is not an access grant. Access is resolved from the property's company workspace, an explicit legal-owner relationship, an accepted managing-agent membership, or an active management arrangement.
- A personal-workspace property remains directly accessible to its personal workspace owner.
- Property metadata and unit records are distinct from tenant, rent, maintenance, expense, and other service data. Service data remains governed by active management-agreement service and unit scopes.
- A management company without existing property access can submit a pending request using a property ID supplied by the property's workspace.
- A pending request grants no property or unit access. The property workspace administrator/manager or a linked legal owner must approve or decline it.
- Approval activates the scoped agreement; the active agreement then grants only its configured property/unit/service access. The property workspace can revoke an active arrangement, and the requesting company can withdraw its own pending request.
- Property workspace administrators retain control of structural unit records. An active full-property management agreement can manage all units; a full-service unit-scoped agreement can manage only its assigned unit. Service-scoped agreements do not automatically grant unit-structure editing.
- Unit IDs, property association, and creator identity are immutable. External managers may retire scoped units, but physical unit deletion remains a property-workspace operation.
- Management-agreement overlap checks are serialized per property so concurrent requests cannot bypass unit/service/date scope rules.

## Migration sequence
1. Create canonical workspace and membership tables with RLS.
2. Backfill personal workspaces from Auth users and company workspaces from companies.
3. Backfill owners and existing team members without promoting unaccepted invitations.
4. Normalize company membership helper functions.
5. Add `properties.workspace_id`, backfill it from company ownership first and personal ownership otherwise, then enforce NOT NULL.
6. Keep legacy identity columns and existing business-record IDs intact while application routes are migrated.
7. Reconcile portfolios, ownership history, and management agreements to use `workspace_id` and canonical memberships.
8. Add validated active-company selection for users who belong to multiple company workspaces.
9. Enforce legal-owner share integrity, append-only ownership transfers, and scoped management-request approval.
10. Split property metadata/unit permissions from operational service permissions and remove legacy company-property creator bypasses.
11. Migrate remaining customer-owned tables and storage policies in separately reviewed slices.
12. Add cross-workspace isolation tests before the document schema is introduced.

## Explicitly deferred
- No live database migration is applied by this change.
- No customer data is deleted.
- No property ownership is inferred from portfolio membership.
- No property legal-owner shares are fabricated where source records are absent.
- No document tables, templates, document categories, or storage object paths are changed here.
- No Vercel deployment is initiated.
