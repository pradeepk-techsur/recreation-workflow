"use client";

import { Button } from "@carbon/react";
import { useFormStatus } from "react-dom";

type ButtonKind =
  | "primary"
  | "secondary"
  | "tertiary"
  | "danger"
  | "danger--tertiary"
  | "danger--ghost"
  | "ghost";

export function SubmitButton({
  children,
  pendingLabel = "Working…",
  kind = "primary",
  disabled = false,
  className,
}: {
  children: React.ReactNode;
  pendingLabel?: string;
  kind?: ButtonKind;
  disabled?: boolean;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      kind={kind}
      disabled={pending || disabled}
      className={className}
    >
      {pending ? pendingLabel : children}
    </Button>
  );
}
