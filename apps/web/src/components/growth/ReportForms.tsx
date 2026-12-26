import { useMemo, useState } from "react";
import { Button, Checkbox, FormField, Input, Select, Textarea } from "@crawlpact/ui";
import { nextRun } from "../../lib/readiness/schedule";
import { ErrorNote, OneTimeValue, useRequest } from "./shared";

export type Site = { id: string; name: string };
const LINK_NOTE = "Copy it now. We store only a fingerprint and cannot show it again.";

export function ReportForm({ sites, initialSite }: { sites: Site[]; initialSite?: string }) {
  const [siteId, setSiteId] = useState(
    sites.find((s) => s.id === initialSite)?.id ?? sites[0]?.id ?? "",
  );
  const [message, setMessage] = useState("");
  const [created, setCreated] = useState<{ id: string; link: string; expiresAt: string } | null>(
    null,
  );
  const { busy, error, send } = useRequest();
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<typeof created>("POST", "/api/growth/reports", {
          domainId: siteId,
          message,
        });
        if (done) setCreated(done.data);
      }}
    >
      <FormField label="Site">
        <Select
          value={siteId}
          onValueChange={setSiteId}
          options={sites.map((s) => ({ value: s.id, label: s.name }))}
        />
      </FormField>
      <FormField label="Message to your client" description="Optional. It appears at the top.">
        <Textarea
          rows={3}
          maxLength={600}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </FormField>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" isLoading={busy}>
          Make report
        </Button>
        <p className="text-supporting text-neutral-700">
          Uses the last saved scan. It does not start a new one.
        </p>
      </div>
      {created && (
        <>
          <OneTimeValue
            title={`Private link, works until ${created.expiresAt.slice(0, 10)}`}
            value={created.link}
            note={LINK_NOTE}
          />
          <a
            href={`/app/reports/${created.id}/`}
            className="inline-block text-body font-medium text-brand-700 underline underline-offset-2"
          >
            Open the report
          </a>
        </>
      )}
    </form>
  );
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function ScheduleForm({
  sites,
  emailAvailable,
  destinationsLeft,
}: {
  sites: Site[];
  emailAvailable: boolean;
  destinationsLeft: number;
}) {
  const zones = useMemo(() => {
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return [...new Set([own, "UTC", ...Intl.supportedValuesOf("timeZone")])];
  }, []);
  const [siteId, setSiteId] = useState(sites[0]?.id ?? "");
  const [email, setEmail] = useState("");
  const [frequency, setFrequency] = useState<"weekly" | "monthly">("monthly");
  const [day, setDay] = useState(1);
  const [hour, setHour] = useState(9);
  const [timeZone, setTimeZone] = useState(zones[0]!);
  const { busy, error, send } = useRequest();
  const next = nextRun({ frequency, day, hour, timeZone }, new Date());
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send("POST", "/api/growth/schedules", {
          domainId: siteId,
          email: email || null,
          frequency,
          day,
          hour,
          timeZone,
        });
        if (done) window.location.reload();
      }}
    >
      <FormField label="Site">
        <Select
          value={siteId}
          onValueChange={setSiteId}
          options={sites.map((s) => ({ value: s.id, label: s.name }))}
        />
      </FormField>
      <FormField label="How often">
        <Select
          value={frequency}
          onValueChange={(v) => {
            setFrequency(v as typeof frequency);
            setDay(1);
          }}
          options={[
            { value: "weekly", label: "Every week" },
            { value: "monthly", label: "Every month" },
          ]}
        />
      </FormField>
      <FormField label="Day">
        <Select
          value={String(day)}
          onValueChange={(v) => setDay(Number(v))}
          options={
            frequency === "weekly"
              ? WEEKDAYS.map((label, i) => ({ value: String(i), label }))
              : Array.from({ length: 28 }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                }))
          }
        />
      </FormField>
      <FormField label="Hour">
        <Select
          value={String(hour)}
          onValueChange={(v) => setHour(Number(v))}
          options={Array.from({ length: 24 }, (_, i) => ({
            value: String(i),
            label: `${String(i).padStart(2, "0")}:00`,
          }))}
        />
      </FormField>
      <FormField label="Time zone">
        <Input
          list="time-zones"
          required
          value={timeZone}
          onChange={(e) => {
            if (zones.includes(e.target.value)) setTimeZone(e.target.value);
          }}
          onFocus={(e) => e.target.select()}
        />
      </FormField>
      <datalist id="time-zones">
        {zones.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
      <FormField
        label="Send to"
        description={
          emailAvailable
            ? "Optional. We first ask this person to confirm. They can stop at any time."
            : "Email is not on yet. We save each report here, and you can send its link yourself."
        }
      >
        <Input
          type="email"
          disabled={!emailAvailable}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </FormField>
      <div className="space-y-3 sm:col-span-2">
        <p className="text-supporting text-neutral-700">
          First report: {next.toLocaleString("en-GB", { timeZone, dateStyle: "full" })},{" "}
          {String(hour).padStart(2, "0")}:00 ({timeZone}).
        </p>
        <ErrorNote error={error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={busy} disabled={destinationsLeft <= 0}>
            Save schedule
          </Button>
          <p className="text-supporting text-neutral-700">
            {destinationsLeft > 0
              ? `${destinationsLeft} left on your plan.`
              : "Your plan has no schedules left. You can still make reports yourself."}
          </p>
        </div>
      </div>
    </form>
  );
}

export function PortalForm({ sites }: { sites: Site[] }) {
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const { busy, error, send } = useRequest();
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ link: string }>("POST", "/api/growth/portals", {
          name,
          message,
          domainIds: chosen,
        });
        if (done) setLink(done.data.link);
      }}
    >
      <FormField label="Client name" required>
        <Input
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FormField>
      <fieldset>
        <legend className="text-supporting font-medium text-neutral-800">
          Sites this client can see
        </legend>
        <div className="mt-2 flex max-h-56 flex-col gap-2 overflow-y-auto">
          {sites.map((s) => (
            <Checkbox
              key={s.id}
              id={`portal-${s.id}`}
              label={s.name}
              checked={chosen.includes(s.id)}
              onCheckedChange={(on) =>
                setChosen((old) => (on ? [...old, s.id] : old.filter((x) => x !== s.id)))
              }
            />
          ))}
        </div>
      </fieldset>
      <FormField label="Welcome message" description="Optional.">
        <Textarea
          rows={2}
          maxLength={600}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </FormField>
      <ErrorNote error={error} />
      <Button type="submit" isLoading={busy} disabled={!chosen.length}>
        Make client portal
      </Button>
      {link && <OneTimeValue title="Private portal link" value={link} note={LINK_NOTE} />}
    </form>
  );
}
