export const cliFileNames = {
  dbGeneratedSchema: "DBGeneratedSchema.ts",
  prettierConfig: ".prettierrc",
  prettierIgnore: ".prettierignore",
  environmentExample: ".env.example",
  packageJson: "package.json",
  tsconfig: "tsconfig.json",
  readme: "README.md",
  agents: "AGENTS.md",
  eslintConfig: "eslint.config.mjs",
  gitIgnore: ".gitignore",
  dockerfile: "Dockerfile",
  dbDockerfile: "DB.Dockerfile",
  compose: "compose.yaml",
  dockerIgnore: ".dockerignore",
} as const;

export type CliFileName = (typeof cliFileNames)[keyof typeof cliFileNames];

export const brokerComposeFileName = "broker.compose.yml";
export const glitchTipServiceName = "glitchtip";
export const glitchTipInitServiceName = `${glitchTipServiceName}-init`;
export const glitchTipContainerPort = 8000;
export const glitchTipConfigDir = "/run/glitchtip";
export const glitchTipDsnPath = `${glitchTipConfigDir}/dsn`;
export const browserSourceMapsFile = "browserSourceMaps.json";
export const cliServicesSourceDir = "src/services";
export const cliServicesBuildDir = `build/${cliServicesSourceDir}`;

export const cliAssetFileNames = [
  cliFileNames.dockerfile,
  brokerComposeFileName,
  cliFileNames.dbDockerfile,
  cliFileNames.prettierConfig,
] as const;
