import { fail } from "./auth";

/** Trim and length-check free text so stored data stays small and clean. */
export function cleanText(
  value: string,
  field: string,
  { min = 0, max }: { min?: number; max: number },
): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length < min) fail("INVALID", `${field} is required.`);
  if (trimmed.length > max)
    fail("INVALID", `${field} must be at most ${max} characters.`);
  return trimmed;
}
