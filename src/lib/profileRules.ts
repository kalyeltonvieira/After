export const RESERVED_USERNAMES = new Set([
  "admin", "root", "after", "support", "system",
  "api", "auth", "settings", "null", "undefined",
]);

export type UsernameValidationReason = "empty" | "length" | "characters" | "reserved";

export function validateUsername(value: unknown): {
  valid: boolean;
  username: string;
  reason?: string;
  reasonCode?: UsernameValidationReason;
} {
  const username = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!username) {
    return { valid: false, username, reason: "Username cannot be empty.", reasonCode: "empty" };
  }
  if (username.length < 3 || username.length > 30) {
    return { valid: false, username, reason: "Username must contain between 3 and 30 characters.", reasonCode: "length" };
  }
  if (!/^[a-z0-9_]+$/.test(username)) {
    return { valid: false, username, reason: "Use only lowercase letters, numbers, and underscores.", reasonCode: "characters" };
  }
  if (RESERVED_USERNAMES.has(username)) {
    return { valid: false, username, reason: "This username is reserved.", reasonCode: "reserved" };
  }
  return { valid: true, username };
}
