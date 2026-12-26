import { useState } from "react";
import { Button, ConfirmDialog } from "@crawlpact/ui";
import type { ButtonProps } from "@crawlpact/ui";
import { ErrorNote, OneTimeValue, useRequest } from "./shared";

/** One server action on one record. A reply with a link or secret is shown once, else the page
 * reloads so every count on it is current. */
export function ActionButton({
  label,
  method = "POST",
  url,
  action,
  confirm,
  goTo,
  variant = "secondary",
}: {
  label: string;
  method?: "POST" | "DELETE";
  url: string;
  action?: string;
  confirm?: { title: string; text: string };
  /** `domain` opens the site in the reply. Any other value is a path. */
  goTo?: string;
  variant?: ButtonProps["variant"];
}) {
  const { busy, error, send } = useRequest();
  const [asking, setAsking] = useState(false);
  const [shown, setShown] = useState<{ title: string; value: string; note: string } | null>(null);
  async function run() {
    const done = await send<{
      link?: string;
      secret?: string | null;
      domainId?: string;
      state?: string;
      detail?: string | null;
    } | null>(method, url, action ? { action } : undefined);
    if (!done) return;
    const r = done.data;
    if (r?.link)
      setShown({
        title: "New private link",
        value: r.link,
        note: "Copy it now. We store only a fingerprint and cannot show it again.",
      });
    else if (r?.secret)
      setShown({
        title: "New signing secret",
        value: r.secret,
        note: "Copy it now. The old secret no longer signs new events.",
      });
    else if (r?.state)
      setShown({
        title: r.state === "sent" ? "Test event accepted" : "Test event not accepted",
        value: r.detail ?? r.state,
        note: "This is the reply from the address you entered.",
      });
    else if (goTo === "domain" && r?.domainId)
      window.location.assign(`/app/domains/${r.domainId}/readiness/`);
    else if (goTo) window.location.assign(goTo);
    else window.location.reload();
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        size="sm"
        variant={variant}
        isLoading={busy}
        onClick={() => (confirm ? setAsking(true) : void run())}
      >
        {label}
      </Button>
      <ErrorNote error={error} />
      {shown && <OneTimeValue {...shown} />}
      {confirm && (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={confirm.title}
          description={confirm.text}
          confirmLabel={label}
          destructive
          onConfirm={() => void run()}
        />
      )}
    </div>
  );
}
