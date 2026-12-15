import { expect, type Locator } from "@playwright/test";

/**
 * React islands (`client:load`/`client:idle`) attach their event handlers
 * asynchronously after the initial HTML paints. A click that lands before
 * that happens is a real click Playwright considers successful — the
 * element was visible and received the event — but has no effect, since no
 * handler was attached yet to receive it. `networkidle` was previously used
 * as an indirect, unreliable proxy for "hydration is probably done by now"
 * (slow, and not actually tied to hydration completing). This retries the
 * interaction itself against a concrete expected effect instead, which is
 * deterministic regardless of how long hydration actually takes: no effect
 * within the retry's own short window means the handler wasn't attached
 * yet, so try again.
 */
export async function retryUntilSettled(
  action: () => Promise<void>,
  timeoutMs = 10_000,
): Promise<void> {
  await expect(action).toPass({ timeout: timeoutMs });
}

/**
 * Waits until the React island containing `locator` has actually hydrated.
 *
 * Astro renders every `client:*` island as an `<astro-island ssr>` element and
 * removes its `ssr` attribute only after the island's hydrate call has
 * returned — i.e. once React has attached its event handlers. Waiting on that
 * attribute is a direct, deterministic hydration signal (not a timing guess):
 * a `fill()` that lands before it is overwritten or ignored by the controlled
 * input, and a click that lands before the island's JavaScript has loaded is
 * lost, which is what left "Save domain" disabled and the continuation sign-up
 * button inert in CI (RISK-038).
 *
 * The innermost island is the one that owns the element's handlers, hence
 * `.last()` over all ancestors that contain it.
 *
 * Call it *before* a `retryUntilSettled` block that clicks and then awaits
 * `page.waitForResponse(...)`: such a block cannot actually retry, because a
 * click lost to a not-yet-hydrated island sends no request and leaves
 * `waitForResponse` pending past the retry window. Waiting outside the block
 * also keeps first-visit module compilation on the dev server out of the
 * block's own short timeout.
 */
export async function waitForIslandHydrated(locator: Locator, timeoutMs = 30_000): Promise<void> {
  await locator.waitFor({ state: "attached", timeout: timeoutMs });
  const islands = locator.page().locator("astro-island", { has: locator });
  // A server-rendered control outside every island has no hydration step to wait for.
  if ((await islands.count()) === 0) return;
  await expect(islands.last()).not.toHaveAttribute("ssr", { timeout: timeoutMs });
}
