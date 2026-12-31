// Shared auth rules. DevPad usernames are mapped to private synthetic emails
// inside Supabase Auth; people only ever type a username and password.

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_]{2,23}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export interface AuthUser {
  id: string;
  username: string;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  /** Unix time in seconds when the access token expires. */
  expires_at: number;
  user: AuthUser;
}

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function validateUsername(username: string): string | null {
  if (!username) return "Enter a username.";
  if (!USERNAME_PATTERN.test(username)) {
    return "Use 3 to 24 characters: letters, numbers, or underscores. Start with a letter or number.";
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return "Enter a password.";
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Keep the password under ${PASSWORD_MAX} characters.`;
  if (!password.trim()) return "Use at least one letter or number.";
  return null;
}

export function usernameToEmail(username: string): string {
  return `${username}@users.devpad.local`;
}
