import "server-only"

import { createHash } from "node:crypto"
import { decryptFieldStrict, encryptField } from "@/lib/crypto/field-encryption"

export type DocumentDeliveryField =
  | "recipient_name"
  | "recipient_email"
  | "subject"
  | "message"
  | "failure_details"

export type SignatureRequestField =
  | "fields"
  | "signer_name"
  | "signer_email"
  | "signer_ip"
  | "signer_agent"

export type SignatureEventField =
  | "name"
  | "email"
  | "ip"
  | "user_agent"

function requireCiphertext(value: string | null, context: string): string {
  if (!value) {
    throw new Error("Encryption did not produce a value for " + context)
  }
  return value
}

function encryptText(value: string, context: string): string {
  return requireCiphertext(encryptField(value, { context }), context)
}

function decryptText(value: string, context: string): string {
  return decryptFieldStrict(value, { context })
}

function serialiseJson(value: unknown): string {
  let serialised: string | undefined
  try {
    serialised = JSON.stringify(value)
  } catch {
    throw new TypeError("Document content must be JSON-serialisable")
  }
  if (typeof serialised !== "string") {
    throw new TypeError("Document content must be a JSON value")
  }
  return serialised
}

function encryptJson(value: unknown, context: string): {
  ciphertext: string
  sha256: string
} {
  const serialised = serialiseJson(value)
  return {
    ciphertext: encryptText(serialised, context),
    sha256: createHash("sha256").update(serialised, "utf8").digest("hex"),
  }
}

function decryptJson<T>(ciphertext: string, context: string, expectedSha256?: string): T {
  const plaintext = decryptText(ciphertext, context)
  if (expectedSha256 && createHash("sha256").update(plaintext, "utf8").digest("hex") !== expectedSha256) {
    throw new Error("Encrypted document content failed its integrity check")
  }
  try {
    return JSON.parse(plaintext) as T
  } catch {
    throw new Error("Encrypted document content is not valid JSON")
  }
}

export function encryptDocumentContent(value: unknown) {
  return encryptJson(value, "document_versions.content")
}

export function decryptDocumentContent<T = unknown>(ciphertext: string, expectedSha256?: string): T {
  return decryptJson<T>(ciphertext, "document_versions.content", expectedSha256)
}

export function encryptDocumentTemplateContent(value: unknown) {
  return encryptJson(value, "document_template_versions.content")
}

export function decryptDocumentTemplateContent<T = unknown>(ciphertext: string, expectedSha256?: string): T {
  return decryptJson<T>(ciphertext, "document_template_versions.content", expectedSha256)
}

export function encryptDocumentOriginalFileName(value: string): string {
  return encryptText(value, "document_versions.original_file_name")
}

export function decryptDocumentOriginalFileName(ciphertext: string): string {
  return decryptText(ciphertext, "document_versions.original_file_name")
}

export function encryptDocumentDeliveryField(
  field: DocumentDeliveryField,
  value: string,
): string {
  return encryptText(value, "document_deliveries." + field)
}

export function decryptDocumentDeliveryField(
  field: DocumentDeliveryField,
  ciphertext: string,
): string {
  return decryptText(ciphertext, "document_deliveries." + field)
}

export function encryptSignatureRequestField(
  field: SignatureRequestField,
  value: string,
): string {
  return encryptText(value, "esign_requests." + field)
}

export function decryptSignatureRequestField(
  field: SignatureRequestField,
  ciphertext: string,
): string {
  return decryptText(ciphertext, "esign_requests." + field)
}

export function encryptSignatureEventField(
  field: SignatureEventField,
  value: string,
): string {
  return encryptText(value, "esign_events." + field)
}

export function decryptSignatureEventField(
  field: SignatureEventField,
  ciphertext: string,
): string {
  return decryptText(ciphertext, "esign_events." + field)
}

export function encryptWorkspaceEsignConsentText(value: string): {
  ciphertext: string
  sha256: string
} {
  return {
    ciphertext: encryptText(value, "workspace_document_settings.esign_consent_text"),
    sha256: createHash("sha256").update(value, "utf8").digest("hex"),
  }
}

export function decryptWorkspaceEsignConsentText(ciphertext: string): string {
  return decryptText(ciphertext, "workspace_document_settings.esign_consent_text")
}
