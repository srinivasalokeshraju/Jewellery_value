import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildSkillsModule, SKILLS_MODULE, staleSharedRules, withSharedRules } from "../../scripts/build-skills";
import { buildServer } from "../../src/server";
import { fakeDeps } from "./fakes";

const SERVER = fileURLToPath(new URL("../../", import.meta.url));
const PLUGIN_SKILLS = fileURLToPath(new URL("../../../plugin/skills/", import.meta.url));
const NAMES = ["hallmark-reference", "shop-jewellery", "value-jewellery"];

async function connect() {
  const server = buildServer({ ...fakeDeps(), logUsage: () => {} });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, skills: new SkillsClient(client) };
}

describe("skills over MCP", () => {
  it("is fresh: rebuilding plugin/skills/ gives the committed module", async () => {
    const committed = await readFile(`${SERVER}${SKILLS_MODULE}`, "utf8");
    expect(
      (await buildSkillsModule()) === committed,
      "The skills module is stale. Run `npm run skills:build` in server/ and commit the result.",
    ).toBe(true);
  });

  it("holds the shared rules, unedited, in every skill that answers with tool figures", async () => {
    const stale = (await staleSharedRules()).map(({ path }) => path.slice(PLUGIN_SKILLS.length));
    expect(stale, "A skill's shared-rules block differs from plugin-dev/shared-rules.md. Run `npm run skills:build` in server/.").toEqual(
      [],
    );
    const rules = await readFile(fileURLToPath(new URL("../../../plugin-dev/shared-rules.md", import.meta.url)), "utf8");
    for (const name of ["shop-jewellery", "value-jewellery"]) {
      expect(await readFile(`${PLUGIN_SKILLS}${name}/SKILL.md`, "utf8"), name).toContain(rules);
    }
  });

  it("writes the shared rules between a skill's markers and leaves the rest of the file alone", () => {
    const start =
      "<!-- shared-rules: written by `npm run skills:build` from plugin-dev/shared-rules.md. Edit that file, not this block. -->\n";
    const end = "<!-- end shared-rules -->\n";
    const skill = `# Skill\n\n${start}- an old rule\n${end}\n- its own rule\n`;
    expect(withSharedRules(skill, "- a shared rule\n", "x.md")).toBe(`# Skill\n\n${start}- a shared rule\n${end}\n- its own rule\n`);
    expect(withSharedRules("# No block\n", "- a shared rule\n", "x.md")).toBe("# No block\n");
    expect(() => withSharedRules(`${start}- a rule\n`, "- a shared rule\n", "x.md")).toThrow(
      "x.md: the shared-rules block has no end line",
    );
  });

  it("declares the skills extension", async () => {
    const { skills } = await connect();
    expect(skills.supported).toBe(true);
  });

  it("lists every plugin skill with the plugin's name and description", async () => {
    const { skills } = await connect();
    const listing = await skills.list();
    expect(listing.invalid).toEqual([]);
    expect(listing.skills.map((skill) => skill.frontmatter.name).toSorted()).toEqual(NAMES);
    for (const skill of listing.skills) {
      expect(skill.uri).toBe(`skill://${skill.frontmatter.name}/SKILL.md`);
      const source = await readFile(`${PLUGIN_SKILLS}${skill.frontmatter.name}/SKILL.md`, "utf8");
      expect(source).toContain(`description: ${skill.frontmatter.description}`);
    }
  });

  it("serves each SKILL.md byte for byte, with a digest the client verifies", async () => {
    const { skills } = await connect();
    for (const name of NAMES) {
      const { skill } = await skills.get(`skill://${name}/SKILL.md`);
      const file = await skills.read(skill);
      expect(file.verified, name).toBe(true);
      expect(file.text, name).toBe(await readFile(`${PLUGIN_SKILLS}${name}/SKILL.md`, "utf8"));
    }
  });

  it("refuses a skill it does not serve", async () => {
    const { skills } = await connect();
    await expect(skills.get("skill://no-such-skill/SKILL.md")).rejects.toMatchObject({ code: -32602 });
  });
});
