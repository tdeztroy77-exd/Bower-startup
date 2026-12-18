# Bower canonical workspace foundation

## Objective
Make workspace identity and membership the authoritative ownership and access boundary before document, storage, portfolio, and other customer-owned modules are migrated.

## Domain model
- A user receives exactly one personal workspace.
- Every company receives exactly one company workspace.
- A user can belong to multiple company workspaces.
- Company ownership is represented by an active administrator membership.
- A team invitation does not become an access grant until it has both an authenticated user identity and an accepted timestamp.
- Properties belong to exactly one workspace. Existing `user_id` and `company_id` columns remain compatibility references during the staged migration.
- Portfolio membership groups properties but never grants property access.
- Legal ownership, management authority, workspace membership, and portfolio grouping remain distinct relationships.

## Authorization contract
- Only `workspace_memberships.status = 'active'` with a non-null `accepted_at` grants access.
- Pending, suspended, and removed memberships do not grant access.
- Both legacy company-membership function signatures delegate to the same canonical membership predicate.
- Workspace membership changes are visible only to the member or workspace administrators.
- Company workspace administrators are the only users who can manage workspace memberships.
- New Auth users and new companies are provisioned through database triggers.
- No authorization decision is based on user-editable JWT metadata.

## Migration sequence
1. Create canonical workspace and membership tables with RLS.
2. Backfill personal workspaces from Auth users and company workspaces from companies.
3. Backfill owners and existing team members without promoting unaccepted invitations.
4. Normalize company membership helper functions.
5. Add `properties.workspace_id`, backfill it from company ownership first and personal ownership otherwise, then enforce NOT NULL.
6. Keep legacy identity columns and existing business-record IDs intact while application routes are migrated.
7. Reconcile the portfolio and legal-owner branch to use `workspace_id` rather than treating `company_id` as a workspace.
8. Migrate remaining customer-owned tables and storage policies in separately reviewed slices.
9. Add cross-workspace isolation tests before the document schema is introduced.

## Explicitly deferred
- No live database migration is applied by this change.
- No customer data is deleted.
- No property ownership is inferred from portfolio membership.
- No property legal-owner shares are fabricated where source records are absent.
- No document tables, templates, document categories, or storage object paths are changed here.
- No Vercel deployment is initiated.
