import { envNames } from "@common/envNames";
import { rmSync, writeFileSync } from "node:fs";
import { getJSONBSchemaValidationError, type JSONB } from "prostgles-types";
import {
  glitchTipContainerPort,
  glitchTipDsnPath,
  glitchTipServiceName,
} from "./cliFileNames";

const origin = new URL(
  `http://${glitchTipServiceName}:${glitchTipContainerPort}`,
);

/* Compose runs this once per deployment, separately from the app. */
const provisionGlitchTip = async () => {
  rmSync(glitchTipDsnPath, { force: true });
  const name = process.env[envNames.instanceId];
  if (!name) {
    throw new Error(`Missing ${envNames.instanceId}`);
  }

  /* GlitchTip can change reserved names when generating slugs. */
  const namedResource = {
    name: "string",
    slug: "string",
  } as const satisfies JSONB.ObjectType["type"];
  const organizations = await request("organizations", {
    arrayOfType: namedResource,
  });
  const existing = organizations.find(
    (organization) => organization.name === name,
  );
  const organization = await request(
    existing ? `organizations/${existing.slug}` : "organizations",
    {
      type: {
        slug: "string",
        teams: { arrayOfType: { slug: "string" } },
        projects: { arrayOfType: namedResource },
      },
    },
    existing ? undefined : { name },
  );
  const { slug, projects, teams } = organization;
  let project = projects.find((project) => project.name === name);
  if (!project) {
    const maxTeamSlugLength = 50;
    const teamSlug = slug.slice(0, maxTeamSlugLength);
    if (!teams.some((team) => team.slug === teamSlug)) {
      await request(
        `organizations/${slug}/teams`,
        { type: { slug: "string" } },
        { slug: teamSlug },
      );
    }
    project = await request(
      `teams/${slug}/${teamSlug}/projects`,
      { type: namedResource },
      { name },
    );
  }
  const [key] = await request(`projects/${slug}/${project.slug}/keys`, {
    arrayOfType: { dsn: { type: { public: "string" } } },
  });
  if (!key) {
    throw new Error(`GlitchTip project ${project.slug} has no DSN`);
  }
  /* The dashboard can use a public URL. Send events over the Compose network. */
  const { username, pathname } = new URL(key.dsn.public);
  const projectId = pathname.split("/").at(-1);
  if (!username || !projectId) {
    throw new Error(`Invalid DSN for GlitchTip project ${project.slug}`);
  }
  const dsn = new URL(origin);
  dsn.username = username;
  dsn.pathname = projectId;
  writeFileSync(glitchTipDsnPath, dsn.href);
};

const request = async <const Schema extends JSONB.FieldType>(
  path: string,
  schema: Schema,
  body?: Record<string, string>,
) => {
  const token = process.env[envNames.glitchTipAuthToken];
  if (!token) {
    throw new Error(`Missing ${envNames.glitchTipAuthToken}`);
  }
  const response = await fetch(new URL(`/api/0/${path}/`, origin), {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`GlitchTip ${path} failed with HTTP ${response.status}`);
  }
  const { data, error } = getJSONBSchemaValidationError(
    schema,
    await response.json(),
    { allowExtraProperties: true },
  );
  if (!data) {
    throw new Error(`Invalid GlitchTip response for ${path}: ${error}`);
  }
  return data;
};

void provisionGlitchTip();
