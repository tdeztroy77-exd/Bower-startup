# Bower — Feature & Association Brainstorm

## Core property-management features (already built)
1. Properties — CRUD, units, photos, ownership, management agreements, portfolios.
2. Tenants — profiles, households, identity, emergency contacts, documents.
3. Landlords — managed landlords, identity, property links.
4. Contacts — directory, company contacts.
5. Portfolios — grouping properties.
6. Finances — expenses, payments, reconciliation, paybill, billing, late fees.
7. Maintenance — tickets, quotations, damages, spaces.
8. Documents — templates, versions, signatures, notes, eSign.
9. Applications — onboarding, evidence, screening, offers.
10. Teams / Company — members, roles, chat, workspaces.
11. Reports, analytics, dashboards.
12. Automations, work schedules, time entries.
13. Settings — billing credentials, preferences, 2FA, backup.
14. Tenant portal, public intake.

## Associations (integrations) already present
- Firebase Auth (identity bridge).
- Supabase (database, storage, RLS).
- M-Pesa Daraja (STK push, callbacks, paybill/till).
- SMS (reminders, delivery receipts).
- Google OAuth (sign-in).
- Vercel (hosting).

## Data-entry gaps to fill (seed/test data)
- Properties with real Nairobi addresses and units.
- Tenants linked to units with rent schedules.
- Landlords with managed properties.
- Sample documents from templates.
- Maintenance tickets, quotations, damages.
- Expenses and payments for reconciliation.
- Company/team members and workspaces.
- Settings: paybill credentials, billing.

## Roadmap (future work)
- Add more apps: Google Maps (property map), Google Docs (document sync), other third-party apps.
- API tokens: let users create tokens to use Bower data elsewhere.
- Security hardening pass (RLS review, CSP eval, rate limits, secrets).

## Suggested next step
Pick one group to work on next: seed data, integrations, API tokens, or security.