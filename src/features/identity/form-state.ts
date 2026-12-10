export interface FormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  /**
   * The text a rejected submission carried, so the form can put it back. A page that clears an
   * applicant's answers because one field failed asks them to retype everything, and a re-render of
   * an uncontrolled form does exactly that. Never put a secret here: the state is serialised to the
   * browser as part of the action response.
   */
  values?: Record<string, string>;
}

export const initialFormState: FormState = { status: "idle" };

export function formValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export function submittedValues(formData: FormData, keys: readonly string[]) {
  return Object.fromEntries(keys.map((key) => [key, formValue(formData, key)]));
}

export function firstFieldErrors(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): Record<string, string> {
  const errors: Record<string, string> = {};

  for (const issue of error.issues) {
    const path = issue.path[0];

    if (typeof path === "string" && !(path in errors)) {
      errors[path] = issue.message;
    }
  }

  return errors;
}
