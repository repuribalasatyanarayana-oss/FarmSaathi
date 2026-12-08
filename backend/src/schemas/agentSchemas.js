import { z } from 'zod';

export const supportedLanguageSchema = z.enum(['en', 'hi', 'te']);
export const supportedCropSchema = z.enum(['paddy', 'cotton', 'chilli', 'groundnut', 'maize']);
export const SUPPORTED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BINARY_BYTES = 320 * 1024;
export const MAX_IMAGE_BASE64_LENGTH = 440_000;

export const agentImageSchema = z
  .object({
    mimeType: z.enum(SUPPORTED_IMAGE_MIME_TYPES, {
      message: 'Unsupported image format. Please upload a JPEG, PNG, or WebP image.',
    }),
    data: z
      .string()
      .trim()
      .min(16, 'Uploaded image data is invalid or empty.')
      .max(MAX_IMAGE_BASE64_LENGTH, 'Compressed image exceeds maximum allowed size (300 KB).')
      .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Image data must be valid base64.')
      .refine((val) => Buffer.byteLength(val, 'base64') <= MAX_IMAGE_BINARY_BYTES, {
        message: 'Compressed image exceeds maximum allowed size (300 KB).',
      }),
  })
  .strict();

export const agentQuerySchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Please enter a farming question of at least 2 characters.')
    .max(1500, 'Question cannot exceed 1500 characters.'),
  language: supportedLanguageSchema.default('en'),
  location: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z
      .string()
      .trim()
      .min(2, 'Location must be at least 2 characters when provided.')
      .max(120, 'Location cannot exceed 120 characters.')
      .optional(),
  ),
  image: agentImageSchema.optional(),
});

export const weatherToolArgsSchema = z.object({
  location: z
    .string()
    .trim()
    .min(2, 'location must be at least 2 characters.')
    .max(120, 'location cannot exceed 120 characters.'),
  days: z.coerce
    .number()
    .int('days must be a whole number.')
    .min(1, 'days must be at least 1.')
    .max(7, 'days cannot exceed 7.')
    .default(3),
});

export const knowledgeToolArgsSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'query must be at least 2 characters.')
    .max(200, 'query cannot exceed 200 characters.'),
  crop: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(50, 'crop cannot exceed 50 characters.').optional(),
  ),
  topic: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().max(60, 'topic cannot exceed 60 characters.').optional(),
  ),
});

export const caseHistoryToolArgsSchema = z
  .object({
    limit: z.coerce
      .number()
      .int('limit must be a whole number.')
      .min(1, 'limit must be at least 1.')
      .max(5, 'limit cannot exceed 5.')
      .default(3),
    crop: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      supportedCropSchema.optional(),
    ),
  })
  .strict();

export const caseCreateSchema = z
  .object({
    crop: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
      supportedCropSchema.nullable().optional().transform((val) => val ?? null),
    ),
    location: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
      z
        .string()
        .trim()
        .min(1, 'Location cannot be empty when provided.')
        .max(160, 'Location cannot exceed 160 characters.')
        .nullable()
        .optional()
        .transform((val) => val ?? null),
    ),
    question: z
      .string()
      .trim()
      .min(2, 'Question must be at least 2 characters.')
      .max(4000, 'Question cannot exceed 4000 characters.'),
    answer: z
      .string()
      .trim()
      .min(1, 'Answer must be at least 1 character.')
      .max(16000, 'Answer cannot exceed 16000 characters.'),
    language: supportedLanguageSchema,
    consent: z.literal(true, {
      message: 'Explicit affirmative consent (consent: true) is required to save a case.',
    }),
  })
  .strict();

export const caseListQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int('limit must be a whole number.')
      .min(1, 'limit must be at least 1.')
      .max(20, 'limit cannot exceed 20.')
      .default(10),
  })
  .strict();

export const caseIdParamSchema = z.object({
  id: z.string().uuid('Case ID must be a valid UUID.'),
});
