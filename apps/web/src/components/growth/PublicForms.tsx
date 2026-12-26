import { useState } from "react";
import { Button, Checkbox, FormField, Input, Select, Textarea } from "@crawlpact/ui";
import { ErrorNote, useIdempotencyKey, useRequest } from "./shared";

/** A visitor's check on a hosted page or inside a widget. */
export function CheckForm({
  slug,
  kind,
  accent,
}: {
  slug: string;
  kind: "hosted" | "widget";
  accent: string;
}) {
  const [target, setTarget] = useState("");
  const { busy, error, send } = useRequest();
  const { key, renew } = useIdempotencyKey();
  const [path, setPath] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ path: string }>("POST", "/api/public/check", {
          slug,
          kind,
          target,
          idempotencyKey: key,
        });
        if (!done) return;
        if (kind === "hosted") window.location.assign(done.data.path);
        else setPath(done.data.path);
      }}
    >
      <FormField label="Your website" description="For example: example.com" required>
        <Input
          required
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            setPath(null);
            renew();
          }}
        />
      </FormField>
      <ErrorNote error={error} />
      <button
        type="submit"
        disabled={busy}
        style={{ backgroundColor: accent }}
        className="h-12 w-full rounded-control px-5 text-body-lg font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-70"
      >
        {busy ? "Checking…" : "Check my website"}
      </button>
      <p role="status" className="text-supporting text-neutral-700">
        {busy ? "We are reading public pages. This can take up to a minute." : ""}
        {path && (
          <a
            href={path}
            target="_blank"
            rel="noopener"
            className="text-body font-medium text-brand-700 underline underline-offset-2"
          >
            Your result is ready. Open it in a new tab.
          </a>
        )}
      </p>
    </form>
  );
}

/** Optional contact details, after the result. Contact and marketing consent stay separate. */
export function LeadForm({
  token,
  consent,
  marketing,
  privacyUrl,
}: {
  token: string;
  consent: string;
  marketing: string;
  privacyUrl: string;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [news, setNews] = useState(false);
  const [withdraw, setWithdraw] = useState<string | null>(null);
  const { busy, error, send } = useRequest();
  if (withdraw)
    return (
      <p role="status" className="text-body text-neutral-800">
        Sent. To delete your details later, save{" "}
        <a href={withdraw} className="text-brand-700 underline underline-offset-2">
          this link
        </a>
        .
      </p>
    );
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ withdrawPath: string }>("POST", "/api/public/lead", {
          token,
          email,
          name: name || undefined,
          contactConsent: agree,
          marketingConsent: news,
        });
        if (done) setWithdraw(done.data.withdrawPath);
      }}
    >
      <FormField label="Email" required>
        <Input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </FormField>
      <FormField label="Name" description="Optional.">
        <Input
          maxLength={100}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FormField>
      <div className="flex flex-col gap-3 sm:col-span-2">
        <Checkbox
          id="lead-agree"
          label={consent}
          checked={agree}
          onCheckedChange={(on) => setAgree(on === true)}
        />
        <Checkbox
          id="lead-news"
          label={marketing}
          checked={news}
          onCheckedChange={(on) => setNews(on === true)}
        />
        <p className="text-supporting text-neutral-700">
          <a
            href={privacyUrl}
            rel="noopener noreferrer"
            className="text-brand-700 underline underline-offset-2"
          >
            Privacy notice
          </a>
        </p>
        <ErrorNote error={error} />
        <div>
          <Button type="submit" isLoading={busy}>
            Send my details
          </Button>
        </div>
      </div>
    </form>
  );
}

/** One button for one answer: confirm email, stop email, or delete contact details. */
export function AnswerButton({
  label,
  done: doneText,
  method = "POST",
  url,
  body,
  variant,
}: {
  label: string;
  done: string;
  method?: "POST" | "DELETE";
  url: string;
  body: Record<string, unknown>;
  variant?: "primary" | "secondary";
}) {
  const [done, setDone] = useState(false);
  const { busy, error, send } = useRequest();
  if (done)
    return (
      <p role="status" className="text-body font-medium text-neutral-950">
        {doneText}
      </p>
    );
  return (
    <div className="space-y-3">
      <Button
        variant={variant}
        isLoading={busy}
        onClick={async () => {
          if (await send(method, url, body)) setDone(true);
        }}
      >
        {label}
      </Button>
      <ErrorNote error={error} />
    </div>
  );
}

export function AcknowledgeForm({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const { busy, error, send } = useRequest();
  if (at)
    return (
      <p role="status" className="text-body font-medium text-neutral-950">
        Thank you. Recorded on {at.slice(0, 10)}.
      </p>
    );
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const done = await send<{ at: string }>("POST", "/api/public/respond", {
          kind: "acknowledge",
          token,
          name,
        });
        if (done) setAt(done.data.at);
      }}
    >
      <div className="w-full sm:w-72">
        <FormField label="Your name" required>
          <Input
            required
            minLength={2}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
      </div>
      <Button type="submit" isLoading={busy}>
        I have read this report
      </Button>
      <ErrorNote error={error} />
    </form>
  );
}

export function QuestionnaireForm({
  token,
  questions,
  saved,
}: {
  token: string;
  questions: Record<"search" | "training" | "pages" | "approver" | "restrictions", string>;
  saved: Record<string, string> | null;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(
    saved ?? {
      search: "not_sure",
      training: "not_sure",
      pages: "",
      approver: "",
      restrictions: "",
    },
  );
  const [done, setDone] = useState(false);
  const { busy, error, send } = useRequest();
  const set = (key: string) => (value: string) => {
    setDone(false);
    setAnswers((old) => ({ ...old, [key]: value }));
  };
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await send("POST", "/api/public/respond", { kind: "questionnaire", token, answers }))
          setDone(true);
      }}
    >
      {(["search", "training"] as const).map((key) => (
        <FormField key={key} label={questions[key]}>
          <Select
            value={answers[key]}
            onValueChange={set(key)}
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
              { value: "not_sure", label: "Not sure" },
            ]}
          />
        </FormField>
      ))}
      {(["pages", "restrictions"] as const).map((key) => (
        <FormField key={key} label={questions[key]}>
          <Textarea
            rows={3}
            maxLength={1000}
            value={answers[key]}
            onChange={(e) => set(key)(e.target.value)}
          />
        </FormField>
      ))}
      <FormField label={questions.approver}>
        <Input
          maxLength={120}
          value={answers.approver}
          onChange={(e) => set("approver")(e.target.value)}
        />
      </FormField>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" isLoading={busy}>
          Save answers
        </Button>
        <p role="status" className="text-supporting text-neutral-700">
          {done ? "Saved. Your answers do not change your website." : ""}
        </p>
      </div>
    </form>
  );
}
