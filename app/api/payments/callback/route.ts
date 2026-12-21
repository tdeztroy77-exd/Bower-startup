// Alias for /api/mpesa/callback — exposed at a path that does not contain
// "mpesa", which the Daraja sandbox rejects in CallBackURL values.
export { POST } from "@/app/api/mpesa/callback/route"