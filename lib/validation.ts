import { z } from 'zod'

export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `+91${digits}`
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`
  return null
}

export const CustomerNameSchema = z
  .string()
  .trim()
  .min(1, 'Please enter your name')
  .max(80, 'Name must be 80 characters or fewer')

export const CustomerPhoneSchema = z
  .string()
  .trim()
  .refine((v) => normalizePhone(v) !== null, 'Enter a valid mobile number (10–15 digits)')

export const PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{7,14}$/, 'Enter phone in E.164 format, e.g. +919876543210')

export const OtpSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, 'Enter the 6-digit OTP')

export const HandoverPinSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{4}$/, 'Enter the 4-digit handover PIN')

export const VoucherCodeSchema = z
  .string()
  .trim()
  .min(4, 'Enter a valid voucher code')
  .max(32)
  .transform((v) => v.toUpperCase())
