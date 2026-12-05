import { createFileRoute } from "@tanstack/react-router";
import { Block, Grid, LegalPage } from "@/site/Legal";

export const Route = createFileRoute("/credits")({
  head: () => ({
    meta: [
      { title: "Credits · Dry Run Cyber" },
      { name: "description", content: "The open-licensed 3D models and typefaces used on the Dry Run Cyber website, with their sources and licenses." },
      { name: "theme-color", content: "#101319" },
    ],
    links: [{ rel: "icon", href: "/favicon.ico", sizes: "any" }],
  }),
  component: Credits,
});

const link = "text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60";

function Credits() {
  return (
    <LegalPage
      title="Credits"
      updated="December 5, 2026"
      lead="The website uses a few open-licensed assets made by other people. Here is each one, where it came from and its license."
    >
      <Block title="3D models">
        <Grid
          head={["Asset", "Where it's used", "Source and license"]}
          rows={[
            [
              "Furniture Kit by Kenney: desk, desk chair, computer screen, keyboard, table lamp, small plant, books",
              "Home page, the night desk",
              <>
                <a className={link} href="https://kenney.nl/assets/furniture-kit">kenney.nl/assets/furniture-kit</a>, CC0 1.0 (public domain). Merged into one file and
                recolored for night lighting. The license text ships with the file at /assets/site/desk/.
              </>,
            ],
          ]}
        />
        <p>
          Everything else in the night desk (the screen, the badge, the window and the city) is drawn in code for this site. The parking sign, the sticky note
          and the request log are plain HTML and CSS.
        </p>
      </Block>

      <Block title="Typefaces">
        <Grid
          head={["Typeface", "License"]}
          rows={[
            ["Archivo", "SIL Open Font License 1.1"],
            ["Figtree", "SIL Open Font License 1.1"],
            ["Barlow and Barlow Condensed", "SIL Open Font License 1.1"],
            ["Newsreader", "SIL Open Font License 1.1"],
            ["Source Sans 3", "SIL Open Font License 1.1"],
          ]}
        />
        <p>Served from this site through the Fontsource packages.</p>
      </Block>

      <Block title="The red flag hunt">
        <p>
          Five security red flags are hidden around the site. Which ones you've found is kept in your own browser's local storage, never sent to us, and
          you can start over or hide the hunt from its chip at any time.
        </p>
      </Block>
    </LegalPage>
  );
}
