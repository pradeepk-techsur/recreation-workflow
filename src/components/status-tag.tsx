"use client";

import { Tag } from "@carbon/react";
import { titleCase } from "@/lib/utils";

const tagTypes: Record<
  string,
  "blue" | "green" | "red" | "gray" | "cyan" | "purple" | "warm-gray"
> = {
  CONFIRMED: "green",
  DELIVERED: "green",
  SENT: "blue",
  AVAILABLE: "cyan",
  REBOOKED: "purple",
  UNCONFIRMED: "warm-gray",
  SCHEDULED: "gray",
  PENDING: "blue",
  EXCEPTION_REVIEW: "purple",
  CANCELLED: "gray",
  COMPLETED: "green",
  NO_SHOW: "red",
  FAILED: "red",
  DENIED: "red",
  APPROVED: "green",
  SUCCESS: "green",
};

export function StatusTag({ status }: { status: string | null }) {
  const value = status ?? "NOT_AVAILABLE";
  return (
    <Tag type={tagTypes[value] ?? "gray"} title={titleCase(value)}>
      {titleCase(value)}
    </Tag>
  );
}
