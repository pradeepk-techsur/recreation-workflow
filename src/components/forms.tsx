"use client";

import {
  Checkbox,
  Form,
  Select,
  SelectItem,
  Stack,
  TextInput,
} from "@carbon/react";
import { useState } from "react";
import {
  cancelReservationAction,
  confirmReservationAction,
  decideExceptionAction,
  lookupReservationAction,
  operationalSignInAction,
  rebookSlotAction,
  submitExceptionAction,
} from "@/app/actions";
import type { AccountRow } from "@/server/database";
import { SubmitButton } from "@/components/submit-button";

export function LookupForm() {
  return (
    <Form action={lookupReservationAction} className="vrm-form">
      <Stack gap={6}>
        <TextInput
          id="reservation-number"
          name="reservationNumber"
          labelText="Reservation number"
          helperText="Use RES-1042 for the primary reservation."
          placeholder="RES-1042"
          required
        />
        <TextInput
          id="verification-value"
          name="verificationValue"
          labelText="Last name"
          helperText="This value verifies reservation access."
          placeholder="Carter"
          required
        />
        <SubmitButton pendingLabel="Opening reservation…">
          Find reservation
        </SubmitButton>
      </Stack>
    </Form>
  );
}

export function OperationalSignInForm({
  accounts,
}: {
  accounts: AccountRow[];
}) {
  return (
    <Form action={operationalSignInAction} className="vrm-form">
      <Stack gap={6}>
        <Select
          id="account-id"
          name="accountId"
          labelText="Account"
          helperText="Authorization is enforced by role and location."
          defaultValue=""
          required
        >
          <SelectItem value="" text="Choose an account" disabled />
          {accounts.map((account) => (
            <SelectItem
              key={account.id}
              value={account.id}
              text={`${account.display_name} — ${
                account.role === "demo_presenter"
                  ? "administrator"
                  : account.role.replaceAll("_", " ")
              }`}
            />
          ))}
        </Select>
        <SubmitButton pendingLabel="Signing in…">Continue</SubmitButton>
      </Stack>
    </Form>
  );
}

export function ConfirmationForm({ reservationId }: { reservationId: string }) {
  return (
    <form action={confirmReservationAction}>
      <input type="hidden" name="reservationId" value={reservationId} />
      <SubmitButton pendingLabel="Confirming…">
        Confirm reservation
      </SubmitButton>
    </form>
  );
}

export function CancellationForm({ reservationId }: { reservationId: string }) {
  const [checked, setChecked] = useState(false);
  return (
    <Form action={cancelReservationAction} className="vrm-form">
      <input type="hidden" name="reservationId" value={reservationId} />
      <input type="hidden" name="acknowledged" value={checked ? "yes" : ""} />
      <Checkbox
        id="acknowledged"
        labelText="I understand this action cancels the reservation and immediately releases the inventory."
        checked={checked}
        onChange={(_, data) => setChecked(Boolean(data.checked))}
      />
      <SubmitButton
        kind="danger"
        disabled={!checked}
        pendingLabel="Cancelling…"
      >
        Confirm cancellation
      </SubmitButton>
    </Form>
  );
}

export function ExceptionRequestForm({
  reservationId,
}: {
  reservationId: string;
}) {
  return (
    <Form action={submitExceptionAction} className="vrm-form">
      <input type="hidden" name="reservationId" value={reservationId} />
      <Select
        id="visitor-note"
        name="visitorNote"
        labelText="Reason for review"
        helperText="Choose the reason that best matches the request."
        defaultValue=""
        required
      >
        <SelectItem value="" text="Choose a reason" disabled />
        <SelectItem value="Schedule change." text="Schedule changed" />
        <SelectItem value="Transportation issue." text="Transportation issue" />
        <SelectItem value="Other circumstance." text="Other circumstance" />
      </Select>
      <SubmitButton pendingLabel="Submitting…">
        Request exception review
      </SubmitButton>
    </Form>
  );
}

export function RebookForm({
  slotId,
  itemName,
}: {
  slotId: string;
  itemName: string;
}) {
  return (
    <form action={rebookSlotAction}>
      <input type="hidden" name="slotId" value={slotId} />
      <SubmitButton pendingLabel="Reserving…">Reserve {itemName}</SubmitButton>
    </form>
  );
}

export function ExceptionDecisionForm({
  exceptionId,
}: {
  exceptionId: string;
}) {
  return (
    <Form action={decideExceptionAction} className="vrm-form">
      <input type="hidden" name="exceptionId" value={exceptionId} />
      <Select
        id="decision"
        name="decision"
        labelText="Decision"
        defaultValue=""
        required
      >
        <SelectItem value="" text="Choose a decision" disabled />
        <SelectItem value="APPROVED" text="Approve cancellation exception" />
        <SelectItem value="DENIED" text="Deny cancellation exception" />
      </Select>
      <Select
        id="decision-reason"
        name="reason"
        labelText="Decision reason"
        helperText="Required. The selected reason is recorded in the audit history."
        defaultValue=""
        required
      >
        <SelectItem value="" text="Choose a reason" disabled />
        <SelectItem
          value="Documented operational exception."
          text="Documented operational exception"
        />
        <SelectItem
          value="Policy criteria were not met."
          text="Policy criteria not met"
        />
        <SelectItem
          value="Approved under exception criteria."
          text="Approved under exception criteria"
        />
      </Select>
      <SubmitButton pendingLabel="Recording decision…">
        Record decision
      </SubmitButton>
    </Form>
  );
}
