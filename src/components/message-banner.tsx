"use client";

import { InlineNotification } from "@carbon/react";

export function MessageBanner({
  notice,
  error,
}: {
  notice?: string;
  error?: string;
}) {
  const message = error ?? notice;
  if (!message) return null;
  return (
    <InlineNotification
      className="vrm-message"
      kind={error ? "error" : "success"}
      title={error ? "Request not completed" : "Success"}
      subtitle={message}
      hideCloseButton
      lowContrast
      role={error ? "alert" : "status"}
    />
  );
}
