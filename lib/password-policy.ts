/** Shared password policy for account creation and password changes. */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;

export type PasswordRequirement = {
  id: "length" | "uppercase" | "lowercase" | "number" | "special" | "maximum";
  label: string;
  met: boolean;
};

export function getPasswordRequirements(password: string): PasswordRequirement[] {
  const length = [...password].length;
  return [
    { id: "length", label: `At least ${MIN_PASSWORD_LENGTH} characters`, met: length >= MIN_PASSWORD_LENGTH },
    { id: "uppercase", label: "At least one uppercase letter", met: /[A-Z]/.test(password) },
    { id: "lowercase", label: "At least one lowercase letter", met: /[a-z]/.test(password) },
    { id: "number", label: "At least one number", met: /[0-9]/.test(password) },
    { id: "special", label: "At least one special character", met: /[^A-Za-z0-9\s]/.test(password) },
    { id: "maximum", label: `No more than ${MAX_PASSWORD_LENGTH} characters`, met: length <= MAX_PASSWORD_LENGTH },
  ];
}

export function getPasswordPolicyError(password: string): string | null {
  if (!password) return "Password is required.";
  const unmet = getPasswordRequirements(password).filter((requirement) => !requirement.met);
  if (unmet.length === 0) return null;
  if (unmet.some((requirement) => requirement.id === "maximum")) {
    return `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return `Password must include: ${unmet.map((requirement) => requirement.label.toLowerCase()).join(", ")}.`;
}
