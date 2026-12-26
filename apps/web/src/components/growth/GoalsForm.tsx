import { useState } from "react";
import { Button, FormField, Select, Textarea } from "@crawlpact/ui";
import { PLATFORM_IDS, PLATFORMS } from "@crawlpact/readiness";
import { ErrorNote, useRequest } from "./shared";

/** What the owner wants, which pages matter most, and where the site runs. */
export function GoalsForm({
  domainId,
  profile,
  pageLimit,
}: {
  domainId: string;
  profile: {
    intent: { search: string; training: string };
    importantUrls: string[];
    platform: string | null;
  };
  pageLimit: number;
}) {
  const [search, setSearch] = useState(profile.intent.search);
  const [training, setTraining] = useState(profile.intent.training);
  const [platform, setPlatform] = useState(profile.platform ?? "none");
  const [pages, setPages] = useState(profile.importantUrls.join("\n"));
  const [saved, setSaved] = useState(false);
  const { busy, error, send } = useRequest();
  const options = [
    { value: "undeclared", label: "I have not decided" },
    { value: "allow", label: "Allow" },
    { value: "restrict", label: "Do not allow" },
  ];
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaved(false);
        const done = await send<{ importantUrls: string[] }>(
          "PUT",
          `/api/growth/profiles/${domainId}`,
          {
            search,
            training,
            platform: platform === "none" ? null : platform,
            importantUrls: pages
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean),
          },
        );
        if (done) {
          setPages(done.data.importantUrls.join("\n"));
          setSaved(true);
        }
      }}
    >
      <FormField label="AI search" description="Show my pages in AI search answers.">
        <Select value={search} onValueChange={setSearch} options={options} />
      </FormField>
      <FormField label="AI training" description="Let AI companies train on my content.">
        <Select value={training} onValueChange={setTraining} options={options} />
      </FormField>
      <FormField
        label="Most important pages"
        description={`One page on each line. Your plan checks up to ${pageLimit}.`}
      >
        <Textarea
          rows={5}
          value={pages}
          onChange={(e) => setPages(e.target.value)}
          placeholder={"/pricing\n/services"}
        />
      </FormField>
      <FormField label="Platform" description="We use this to show the right steps.">
        <Select
          value={platform}
          onValueChange={setPlatform}
          options={[
            { value: "none", label: "Not set" },
            ...PLATFORM_IDS.map((id) => ({ value: id, label: PLATFORMS[id].label })),
          ]}
        />
      </FormField>
      <div className="sm:col-span-2">
        <ErrorNote error={error} />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={busy}>
            Save goals
          </Button>
          <p role="status" className="text-supporting text-neutral-700">
            {saved ? "Saved. The next scan uses these goals." : ""}
          </p>
        </div>
      </div>
    </form>
  );
}
