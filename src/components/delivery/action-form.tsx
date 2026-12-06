"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { FormMessage } from "@/components/ui/form-message";
import type { ButtonProps } from "@/components/ui/button";
import { initialFormState, type FormState } from "@/features/identity/form-state";
import { cn } from "@/lib/utils/cn";

export interface ActionFormProps {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  submitLabel: string;
  pendingLabel: string;
  children?: ReactNode;
  className?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  buttonClassName?: string;
  hideMessage?: boolean;
}

/**
 * Small client wrapper that binds a server action to `useActionState` so every
 * delivery form gets pending and error feedback without bespoke client code.
 */
export function ActionForm({
  action,
  submitLabel,
  pendingLabel,
  children,
  className,
  variant = "accent",
  size = "sm",
  buttonClassName,
  hideMessage = false,
}: ActionFormProps) {
  const [state, formAction] = useActionState(action, initialFormState);

  return (
    <form action={formAction} className={cn("grid gap-3", className)}>
      {children}
      {hideMessage ? null : <FormMessage state={state} />}
      <div>
        <SubmitButton
          pendingLabel={pendingLabel}
          variant={variant}
          size={size}
          className={cn("w-auto", buttonClassName)}
        >
          {submitLabel}
        </SubmitButton>
      </div>
    </form>
  );
}
