"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, type ComponentProps, type InputEvent } from "react";

import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

export function PasswordInput({
  className,
  minLength,
  onInput,
  ...props
}: Omit<ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);
  const t = useT();
  const minimum = typeof minLength === "number" ? minLength : null;

  /**
   * Browsers report a field shorter than its `minlength` as valid, so the length rule has to become
   * a custom error or no step gate ever sees it. Without this a buyer or seller clears two steps on
   * an eleven-character password and is only stopped when the server rejects the finished
   * submission — which throws them back to the details step with both boxes emptied.
   *
   * The length error is recomputed before the caller runs, so a stale one cannot survive a later
   * keystroke that fixed it, and a caller that flags the field — a confirmation mismatch — gets the
   * more specific last word.
   */
  function handleInput(event: InputEvent<HTMLInputElement>) {
    const field = event.currentTarget;

    if (minimum !== null) {
      field.setCustomValidity(
        field.value.length > 0 && field.value.length < minimum
          ? t("validation.minCharacters", { min: minimum })
          : "",
      );
    }

    onInput?.(event);
  }

  return (
    <div className="relative">
      <Input
        {...props}
        minLength={minLength}
        onInput={handleInput}
        type={visible ? "text" : "password"}
        className={cn("pr-12", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? t("auth.hidePassword") : t("auth.showPassword")}
        // A 44px square inside the field's own 48px of right padding: the control is a thumb-sized
        // target rather than a 36px one, and because it is absolutely placed, nothing shifts.
        className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {visible ? (
          <EyeOff className="size-4" aria-hidden="true" />
        ) : (
          <Eye className="size-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
