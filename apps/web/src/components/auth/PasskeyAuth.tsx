import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import { KeyRound, LifeBuoy, ShieldCheck } from "lucide-react";
import { Alert, Button, FormField, Input } from "@crawlpact/ui";
import { track } from "../../lib/analytics-client";
import {
  getGoogleAccountsId,
  loadGoogleIdentityServices,
  type GoogleCredentialResponse,
} from "../../lib/google-identity";

type Mode = "signin" | "signup" | "recovery";

type Screen =
  | { step: "form" }
  | { step: "recovery-codes"; codes: string[] }
  | { step: "error"; message: string };

/** Section 28 — a small, stable vocabulary of AUTH_GOOGLE_* API error codes, never raw JWT/DB errors. */
const GOOGLE_ERROR_COPY: Record<string, string> = {
  AUTH_GOOGLE_NOT_LINKED:
    "No CrawlPact account is connected to that Google account. Choose Create account to make a new account, or sign in with your existing passkey and connect Google from Account settings.",
  AUTH_GOOGLE_ALREADY_LINKED:
    "This Google account is already connected to another CrawlPact account.",
  AUTH_GOOGLE_ACCOUNT_UNAVAILABLE: "This account is not available.",
  AUTH_GOOGLE_ADMIN_REQUIRES_PASSKEY: "Administrator accounts must sign in with a passkey.",
  AUTH_GOOGLE_INVALID_REQUEST:
    "Google sign-in could not be completed. Please try again, or use a passkey.",
};

function googleFriendlyMessage(code: string | undefined, fallback: string): string {
  return GOOGLE_ERROR_COPY[code ?? ""] ?? fallback;
}

/**
 * Passkey and Google sign-in/sign-up (SRS §24, ADR-0009). No password, no
 * email/password field anywhere — "Create account" and "Sign in" are each
 * either a single WebAuthn ceremony round-trip through
 * /api/auth/{register,login}/{begin,finish}, or Google's official "Sign In
 * With Google" button via GIS's JavaScript-callback mode: GIS hands the
 * page a `CredentialResponse` in-browser, which the page then forwards as a
 * same-origin JSON POST to /api/auth/google (never a cross-site form POST
 * from Google itself — see that route's own doc comment for why). Recovery-
 * code redemption is the only other path in, for when no passkey is
 * available. A Google SDK/network failure never breaks passkey sign-in —
 * see the `googleUnavailable` handling below.
 */
export function PasskeyAuth({
  redirectTo = "/app",
  initialMode = "signin",
  googleClientId,
}: {
  redirectTo?: string;
  /** Phase 5: defaults the visible tab to "signup" when arriving from a
   * "Save and monitor" CTA (the common case — most clickers are new users),
   * without changing default behaviour for every other existing caller. */
  initialMode?: Mode;
  /** Public Google OAuth Web Client ID — not a secret (packages/config's env schema requires it). */
  googleClientId: string;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  // Phase 3 funnel-integrity finding: `account_started` previously fired on
  // every click of the "Create account" tab (double-counting a user who
  // toggles tabs while exploring — found live, 84 raw events against 6 total
  // accounts) and never fired at all for the common `initialMode="signup"`
  // arrival path (a "Save and monitor" CTA), which was silently undercounted
  // instead. This ref makes it fire exactly once per mount regardless of
  // which of those two paths brought the visitor here.
  const accountStartedFiredRef = useRef(false);
  const fireAccountStartedOnce = () => {
    if (accountStartedFiredRef.current) return;
    accountStartedFiredRef.current = true;
    track("account_started");
  };
  const [displayName, setDisplayName] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<Screen>({ step: "form" });
  const nameInputId = useId();
  const codeInputId = useId();

  const [googleBegin, setGoogleBegin] = useState<{
    nonce: string;
    signInState: string;
    signUpState: string;
  } | null>(null);
  const [googleUnavailable, setGoogleUnavailable] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const signInButtonRef = useRef<HTMLDivElement | null>(null);
  const signUpButtonRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);
  // Section 18: client-side duplicate-submission guard — a real defence is
  // the server's one-time `state` consumption (oauth-intent.ts), this just
  // avoids firing a second, doomed-to-fail request from one credential
  // response. A ref, not state, so the GIS callback (a stable closure set
  // once at `initialize()` time) always reads the current value.
  const googleSubmittingRef = useRef(false);

  /**
   * GIS's JavaScript-callback contract (ADR-0009's corrected transport):
   * invoked in-browser once the user picks a Google account — Google itself
   * never posts anywhere. This forwards the credential to CrawlPact's own
   * origin as a same-origin JSON POST, the only place the ID token ever
   * travels to.
   */
  async function handleGoogleCredentialResponse(response: GoogleCredentialResponse): Promise<void> {
    if (googleSubmittingRef.current) return;
    if (!response?.credential || !response?.state) {
      setScreen({
        step: "error",
        message: googleFriendlyMessage(undefined, GOOGLE_ERROR_COPY.AUTH_GOOGLE_INVALID_REQUEST!),
      });
      return;
    }
    googleSubmittingRef.current = true;
    setGoogleBusy(true);
    try {
      const apiResponse = await fetch("/api/auth/google", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ credential: response.credential, state: response.state }),
      });
      const parsed = (await apiResponse.json()) as {
        ok: boolean;
        data?: { redirectTo: string };
        error?: { code?: string; message: string };
      };
      if (parsed.ok && parsed.data) {
        window.location.assign(parsed.data.redirectTo);
        return;
      }
      setScreen({
        step: "error",
        message: googleFriendlyMessage(
          parsed.error?.code,
          parsed.error?.message ?? GOOGLE_ERROR_COPY.AUTH_GOOGLE_INVALID_REQUEST!,
        ),
      });
    } catch {
      setScreen({ step: "error", message: GOOGLE_ERROR_COPY.AUTH_GOOGLE_INVALID_REQUEST! });
    } finally {
      googleSubmittingRef.current = false;
      setGoogleBusy(false);
    }
  }

  // Covers the direct-arrival path (e.g. a "Save and monitor" CTA sets
  // initialMode="signup") that the tab-click handler above can't see —
  // previously silently uncounted.
  useEffect(() => {
    if (mode === "signup") fireAccountStartedOnce();
    // Mount-only, deliberately: later mode changes are covered by the tab
    // click handler above, and `fireAccountStartedOnce` itself is a stable
    // ref-backed guard, not something this effect needs to re-run for.
  }, []);

  // Begin the Google OAuth intents and load the GIS script exactly once per
  // page load, regardless of how many times the visible tab changes
  // (section 31: "Initialize GIS only once per page"). Either failing
  // (network, the endpoint down, the script blocked by privacy tooling)
  // only disables the Google UI — passkey/recovery sign-in stay fully
  // functional (section 32).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/auth/google/begin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            redirectTo,
            failureRedirect: window.location.pathname + window.location.search,
          }),
        });
        const parsed = (await response.json()) as {
          ok: boolean;
          data?: { nonce: string; signInState: string; signUpState: string };
        };
        if (!cancelled && parsed.ok && parsed.data) setGoogleBegin(parsed.data);
        else if (!cancelled) setGoogleUnavailable(true);
      } catch {
        if (!cancelled) setGoogleUnavailable(true);
      }

      try {
        await loadGoogleIdentityServices();
        if (!cancelled) setGoogleReady(true);
      } catch {
        if (!cancelled) setGoogleUnavailable(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Intentionally empty deps — runs once; `redirectTo` is stable for the lifetime of this page.
  }, []);

  // Renders the Google button for whichever tab is currently visible.
  // `initialize()` genuinely only needs to run once (client_id/callback/
  // nonce never change); `renderButton()` re-runs whenever the active mode
  // or the target container changes, per section 31's "rerender the button
  // when the tab changes" guidance.
  useEffect(() => {
    if (!googleReady || !googleBegin || googleUnavailable) return;
    const accountsId = getGoogleAccountsId();
    if (!accountsId) return;

    if (!initializedRef.current) {
      accountsId.initialize({
        client_id: googleClientId,
        callback: (response) => void handleGoogleCredentialResponse(response),
        nonce: googleBegin.nonce,
        ux_mode: "popup",
        auto_select: false,
      });
      initializedRef.current = true;
    }

    // Google's button takes a fixed pixel width (200–400). A constant 336px overflowed the card at
    // 390px viewports, so size it to the space its container actually has.
    const buttonWidth = (container: HTMLElement | null) =>
      Math.max(200, Math.min(336, Math.floor(container?.parentElement?.clientWidth ?? 336)));

    if (mode === "signin" && signInButtonRef.current) {
      signInButtonRef.current.innerHTML = "";
      accountsId.renderButton(signInButtonRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        width: buttonWidth(signInButtonRef.current),
        locale: "en",
        state: googleBegin.signInState,
      });
    } else if (mode === "signup" && signUpButtonRef.current) {
      signUpButtonRef.current.innerHTML = "";
      accountsId.renderButton(signUpButtonRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signup_with",
        width: buttonWidth(signUpButtonRef.current),
        locale: "en",
        state: googleBegin.signUpState,
      });
    }
  }, [googleReady, googleBegin, googleUnavailable, mode, googleClientId]);

  function friendlyWebAuthnError(error: unknown): string {
    if (error instanceof WebAuthnError) {
      if (error.name === "NotAllowedError") {
        return "The passkey prompt was cancelled or timed out. Please try again.";
      }
      if (error.name === "InvalidStateError") {
        return "This device already has a passkey for this account.";
      }
      return "Your browser or device could not complete the passkey ceremony.";
    }
    return "Something went wrong. Please try again.";
  }

  async function postJson<T>(url: string, body: unknown): Promise<T> {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const parsed = (await response.json()) as {
      ok: boolean;
      data?: T;
      error?: { message: string };
    };
    if (!parsed.ok) throw new Error(parsed.error?.message ?? "Request failed.");
    return parsed.data as T;
  }

  async function handleSignUp(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const begin = await postJson<{
        challengeId: string;
        publicKeyCredentialCreationOptions: Parameters<typeof startRegistration>[0]["optionsJSON"];
      }>("/api/auth/register/begin", { displayName });

      const credential = await startRegistration({
        optionsJSON: begin.publicKeyCredentialCreationOptions,
      });

      const finished = await postJson<{ recoveryCodes: string[] }>("/api/auth/register/finish", {
        challengeId: begin.challengeId,
        credential,
      });

      setScreen({ step: "recovery-codes", codes: finished.recoveryCodes });
    } catch (error) {
      setScreen({
        step: "error",
        message:
          error instanceof WebAuthnError ? friendlyWebAuthnError(error) : (error as Error).message,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSignIn(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const begin = await postJson<{
        challengeId: string;
        publicKeyCredentialRequestOptions: Parameters<typeof startAuthentication>[0]["optionsJSON"];
      }>("/api/auth/login/begin", {});

      const credential = await startAuthentication({
        optionsJSON: begin.publicKeyCredentialRequestOptions,
      });

      await postJson("/api/auth/login/finish", { challengeId: begin.challengeId, credential });
      window.location.href = redirectTo;
    } catch (error) {
      setScreen({
        step: "error",
        message:
          error instanceof WebAuthnError ? friendlyWebAuthnError(error) : (error as Error).message,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRecoveryRedeem(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await postJson("/api/auth/recovery-codes/redeem", { code: recoveryCode });
      window.location.href = redirectTo;
    } catch (error) {
      setScreen({ step: "error", message: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (screen.step === "recovery-codes") {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-success-bg text-success">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </span>
          <div>
            <p className="text-h3 text-neutral-950">Your passkey is set up</p>
            <p className="mt-0.5 text-supporting text-neutral-600">
              One last step before your dashboard.
            </p>
          </div>
        </div>
        <Alert tone="warning" title="Save your recovery codes now">
          These codes are shown once. Without a passkey and without these codes, CrawlPact cannot
          recover your account — there is no email or password reset.
        </Alert>
        <ol className="grid grid-cols-2 gap-2 rounded-card border border-neutral-200 bg-neutral-50 p-4 font-mono text-body text-neutral-950">
          {screen.codes.map((code) => (
            <li key={code} className="rounded-chip bg-white px-2 py-1.5 text-center">
              {code}
            </li>
          ))}
        </ol>
        <Button
          type="button"
          variant="secondary"
          onClick={() => downloadRecoveryCodes(screen.codes)}
        >
          Download codes
        </Button>
        <label className="flex items-start gap-2 text-body text-neutral-800">
          <input
            type="checkbox"
            className="mt-1 size-4"
            checked={confirmedSaved}
            onChange={(event) => setConfirmedSaved(event.target.checked)}
          />
          I have saved these recovery codes somewhere safe.
        </label>
        <Button
          type="button"
          disabled={!confirmedSaved}
          onClick={() => (window.location.href = redirectTo)}
        >
          Continue to dashboard
        </Button>
      </div>
    );
  }

  function switchMode(next: Mode) {
    setMode(next);
    setScreen({ step: "form" });
    if (next === "signup") fireAccountStartedOnce();
  }

  // Google's own button (rendered by GIS into the ref'd container) — kept below the passkey
  // action: passkeys are the primary method, and the only one administrators may use.
  const googleBlock = (ref: typeof signInButtonRef, unavailableCopy: string) =>
    googleUnavailable ? (
      <p className="text-center text-supporting text-neutral-600">{unavailableCopy}</p>
    ) : (
      <div className="flex flex-col items-center gap-3">
        <div className="flex w-full items-center gap-3 text-supporting text-neutral-500">
          <span className="h-px flex-1 bg-neutral-200" aria-hidden="true" />
          or
          <span className="h-px flex-1 bg-neutral-200" aria-hidden="true" />
        </div>
        <div
          ref={ref}
          aria-live="polite"
          aria-busy={googleBusy}
          className="flex min-h-[44px] max-w-full justify-center"
        />
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      {mode !== "recovery" && (
        <div
          role="group"
          aria-label="Choose how to continue"
          className="grid grid-cols-2 gap-1 rounded-control bg-neutral-100 p-1"
        >
          {(["signin", "signup"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => switchMode(tab)}
              aria-pressed={mode === tab}
              className={
                "rounded-[6px] px-3 py-2 text-body font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 " +
                (mode === tab
                  ? "bg-white text-neutral-950 shadow-elevated"
                  : "text-neutral-600 hover:text-neutral-950")
              }
            >
              {tab === "signin" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}

      {screen.step === "error" && (
        <Alert tone="error" title="That didn't work">
          {screen.message}
        </Alert>
      )}

      {mode === "signin" && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleSignIn} className="flex flex-col gap-2">
            <Button
              type="submit"
              size="lg"
              isLoading={busy}
              leadingIcon={<KeyRound aria-hidden="true" className="size-5" />}
            >
              Sign in with passkey
            </Button>
            <p className="text-center text-supporting text-neutral-600">
              Face ID, Touch ID, Windows Hello or a security key — no username needed.
            </p>
          </form>
          {googleBlock(
            signInButtonRef,
            "Google sign-in is currently unavailable. You can still sign in with a passkey.",
          )}
        </div>
      )}

      {mode === "signup" && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleSignUp} className="flex flex-col gap-3">
            <FormField
              label="Display name"
              description="How your name appears in CrawlPact. You can change it later."
            >
              <Input
                id={nameInputId}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                autoComplete="name"
                required
                maxLength={80}
              />
            </FormField>
            <Button
              type="submit"
              size="lg"
              isLoading={busy}
              disabled={displayName.trim().length === 0}
              leadingIcon={<KeyRound aria-hidden="true" className="size-5" />}
            >
              Create account with a passkey
            </Button>
            <p className="text-center text-supporting text-neutral-600">
              Your device creates the passkey. You'll get one-time recovery codes next.
            </p>
          </form>
          {googleBlock(
            signUpButtonRef,
            "Google sign-up is currently unavailable. You can still create an account with a passkey.",
          )}
        </div>
      )}

      {mode === "recovery" && (
        <form onSubmit={handleRecoveryRedeem} className="flex flex-col gap-4">
          <div>
            <p className="text-h3 text-neutral-950">Sign in with a recovery code</p>
            <p className="mt-1 text-supporting text-neutral-600">
              Each code works once. After signing in, add a new passkey from Account settings.
            </p>
          </div>
          <FormField
            label="Recovery code"
            description="Enter one of the one-time codes you saved at sign-up."
          >
            <Input
              id={codeInputId}
              value={recoveryCode}
              onChange={(event) => setRecoveryCode(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              required
            />
          </FormField>
          <Button
            type="submit"
            size="lg"
            isLoading={busy}
            disabled={recoveryCode.trim().length === 0}
          >
            Sign in with recovery code
          </Button>
        </form>
      )}

      <div className="border-t border-neutral-200 pt-4 text-center text-supporting text-neutral-600">
        {mode === "recovery" ? (
          <button
            type="button"
            onClick={() => switchMode("signin")}
            className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800"
          >
            Back to sign in
          </button>
        ) : (
          <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
            <LifeBuoy aria-hidden="true" className="size-4 text-neutral-500" />
            No passkey on this device?
            <button
              type="button"
              onClick={() => switchMode("recovery")}
              className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800"
            >
              Use a recovery code
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

function downloadRecoveryCodes(codes: string[]): void {
  const blob = new Blob([codes.join("\n") + "\n"], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "crawlpact-recovery-codes.txt";
  link.click();
  URL.revokeObjectURL(url);
}
