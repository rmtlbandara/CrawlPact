/** Shared test fixture (not a test file, so importing it never re-runs a suite). */
import type { RegistryCrawlerInput } from "./scenario";

export const TEST_CRAWLERS: RegistryCrawlerInput[] = [
  {
    id: "c_gptbot",
    name: "GPTBot",
    operatorName: "OpenAI",
    userAgentToken: "GPTBot",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_oai",
    name: "OAI-SearchBot",
    operatorName: "OpenAI",
    userAgentToken: "OAI-SearchBot",
    purpose: "search",
    lifecycleStatus: "active",
  },
  {
    id: "c_claude",
    name: "ClaudeBot",
    operatorName: "Anthropic",
    userAgentToken: "ClaudeBot",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_ccbot",
    name: "CCBot",
    operatorName: "Common Crawl",
    userAgentToken: "CCBot",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_gext",
    name: "Google-Extended",
    operatorName: "Google",
    userAgentToken: "Google-Extended",
    purpose: "training",
    lifecycleStatus: "active",
  },
  {
    id: "c_pplx",
    name: "PerplexityBot",
    operatorName: "Perplexity",
    userAgentToken: "PerplexityBot",
    purpose: "search",
    lifecycleStatus: "active",
  },
  {
    id: "c_user",
    name: "ChatGPT-User",
    operatorName: "OpenAI",
    userAgentToken: "ChatGPT-User",
    purpose: "user_triggered",
    lifecycleStatus: "active",
  },
  {
    id: "c_old",
    name: "anthropic-ai",
    operatorName: "Anthropic",
    userAgentToken: "anthropic-ai",
    purpose: "training",
    lifecycleStatus: "deprecated",
  },
];
