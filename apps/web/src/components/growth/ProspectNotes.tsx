import { useState } from "react";
import { Button, FormField, Input, Select, Textarea } from "@crawlpact/ui";
import { ErrorNote, useRequest } from "./shared";

export const STATUS_LABEL = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  won: "Won",
  lost: "Lost",
} as const;

export function ProspectNotes({
  id,
  label: savedLabel,
  status: savedStatus,
  notes: savedNotes,
}: {
  id: string;
  label: string;
  status: keyof typeof STATUS_LABEL;
  notes: string;
}) {
  const [label, setLabel] = useState(savedLabel);
  const [status, setStatus] = useState<string>(savedStatus);
  const [notes, setNotes] = useState(savedNotes);
  const [saved, setSaved] = useState(false);
  const { busy, error, send } = useRequest();
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaved(false);
        if (await send("PATCH", `/api/growth/prospects/${id}`, { label, status, notes }))
          setSaved(true);
      }}
    >
      <FormField label="Name">
        <Input required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
      </FormField>
      <FormField label="Status">
        <Select
          value={status}
          onValueChange={setStatus}
          options={Object.entries(STATUS_LABEL).map(([value, text]) => ({ value, label: text }))}
        />
      </FormField>
      <div className="sm:col-span-2">
        <FormField label="Notes" description="Only you can see these.">
          <Textarea
            rows={3}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </FormField>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <ErrorNote error={error} />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="secondary" isLoading={busy}>
            Save
          </Button>
          <span role="status" className="text-supporting text-neutral-700">
            {saved ? "Saved" : ""}
          </span>
        </div>
      </div>
    </form>
  );
}
