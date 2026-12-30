import { z } from "zod";
import { countryCodeSchema, currencyCodeSchema, timezoneSchema } from "./region";
import { TAX_REGIMES } from "./tax";

export const loginSchema = z.object({
  // Login ID: an email address or a phone number (delivery riders sign in with their phone).
  email: z.string().trim().min(3).max(200),
  password: z.string().min(4).max(200),
  // Authenticator code or recovery code, once two-factor auth is on.
  totp: z.string().trim().min(6).max(20).optional(),
  // The phone app sends its own id so the session belongs to that phone and ends when the owner removes it.
  deviceId: z.string().trim().min(8).max(120).optional(),
});
export type LoginDto = z.infer<typeof loginSchema>;

export const regionalSettingsSchema = z.object({
  country: countryCodeSchema,
  currency: currencyCodeSchema,
  timezone: timezoneSchema,
  taxRegime: z.enum(TAX_REGIMES),
});
export type RegionalSettingsDto = z.infer<typeof regionalSettingsSchema>;

export const registerSchema = z.object({
  restaurantName: z.string().min(1),
  branchName: z.string().min(1).default("Main Branch"),
  ownerName: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8),
  regionalSettings: regionalSettingsSchema.optional(),
  // First-run only: the token the server operator can read on the server.
  setupToken: z.string().trim().max(200).optional(),
});
export type RegisterDto = z.infer<typeof registerSchema>;

export const pinLoginSchema = z.object({
  userId: z.string(),
  pin: z.string().min(4).max(8),
});
export type PinLoginDto = z.infer<typeof pinLoginSchema>;

export const sessionUserSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  roleId: z.string(),
  roleName: z.string(),
  permissions: z.array(z.string()),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

// Re-authentication for enrolment, not just a session cookie: a stolen session
// could otherwise enrol the attacker's own authenticator (persistence past
// cookie expiry, then the victim is locked out) without knowing the password.
// `disable` already asked for password + code; setup and enable now match it.
export const twoFactorSetupSchema = z.object({
  password: z.string().min(1),
});
export const twoFactorCodeSchema = z.object({
  password: z.string().min(1),
  code: z.string().trim().min(6).max(20),
});
export const twoFactorDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().trim().min(6).max(20),
});
