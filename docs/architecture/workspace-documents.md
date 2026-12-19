# Workspace document system

## Ownership

Documents, optional user-created categories, reusable templates, revisions, delivery records and document settings are owned by one canonical Bower workspace. A document linked to a property, unit, tenant or management arrangement must resolve to that property's workspace. An unattached document belongs to its creator's personal workspace.

The migration fails closed if existing references conflict, a document cannot be mapped, or its creator is not an accepted active member of the resolved workspace. It does not infer ownership from a portfolio and does not delete customer data.

## Documents and revisions

- \`documents\` is the stable record and carries workspace scope, context links, category and current-version pointer.
- \`document_versions\` stores immutable file revisions, storage object references, original file metadata and SHA-256 integrity hashes for both encrypted source content and uploaded files.
- Version numbering is serialized per document and sequential. A new revision automatically becomes the current version.
- Existing uploaded files are represented as version 1 without moving or deleting their Storage objects.
- Documents are soft-deleted through \`deleted_at\`; authenticated users do not receive direct DELETE permission.

## Customer-created reusable templates

- \`document_templates\` stores workspace-owned template identity and lifecycle.
- \`document_template_versions\` stores immutable content and variable-schema revisions.
- No Bower-provided templates or default document content are inserted.
- A workspace starts with no reusable templates until its members create and save them.

Template and editable document content are stored as encrypted structured JSON using Bower's application-layer AES-256-GCM field-encryption envelope. Source filenames and delivery recipient/message fields are encrypted too. The variable schema and delivery metadata must remain metadata-only and must not contain user-entered personal data. Use stable authenticated-data contexts: `document_versions.content`, `document_versions.original_file_name`, `document_template_versions.content`, and `document_deliveries.{recipient_name,recipient_email,subject,message,failure_details}`, `esign_requests.{fields,signer_name,signer_email,signer_ip,signer_agent}`, and `esign_events.{name,email,ip,user_agent}`. Application code may render supported output formats, but it must not inject hidden business text or silently fall back to a Bower preset.

## Delivery and signing

- \`document_deliveries\` binds each send attempt to the exact immutable document version and records recipient, channel, provider and lifecycle timestamps.
- Electronic-signing consent text is configured per workspace, encrypted in the database and versioned by a stored label plus SHA-256 hash; no Bower default consent is seeded. New e-signature requests require an encrypted recipient address and encrypted signing-field payload, and reference the exact immutable source document version. On completion, the signed output is saved as a later immutable version of the same document. The request records source and signed hashes, electronic-consent timestamp/version, and encrypted signer identity, IP and user-agent evidence. Legacy signed records, template identifiers and token hashes remain intact. Tenant or account removal nulls the optional identity reference rather than cascading away signature evidence; signing requests are voided, never physically deleted. New version-bound requests reject plaintext signer fields in legacy columns and encrypt signer details in both request and event records.

## Storage

New files use:

\`workspaces/{workspace_id}/members/{user_id}/documents/{document_id}/{version_id}/{file}\`

Workspace membership governs reads; the uploader's identity governs new uploads. Existing user-folder policies remain active for legacy uploads and property photos. No existing Storage object is moved or deleted by this migration.

## Workspace settings

Upload limits and allowed MIME types are initialized from the existing private Storage bucket configuration and stored per workspace. Workspaces created after this migration receive their settings through a database trigger.

## Rollout order

1. Apply and verify workspace migrations 82–88.
2. Apply migration 89 only after resolving its fail-closed preflight checks.
3. Ship API support for workspace-owned documents, versions, categories and templates.
4. Migrate e-signatures to immutable document versions.
5. Replace the Bower preset catalogue and old document-generation routes.
6. Verify upload, revision, template reuse, delivery and cross-workspace isolation end to end.

No database migration is applied by the code change itself.
