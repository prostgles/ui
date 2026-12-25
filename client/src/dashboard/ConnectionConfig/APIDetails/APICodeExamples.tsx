import { mdiDownload } from "@mdi/js";
import type { ProstglesInitOptions } from "prostgles-client";
import React from "react";
import Btn from "@components/Btn";
import { FlexCol } from "@components/Flex";
import Tabs from "@components/Tabs";
import { Zip } from "../../API/zip";
import CodeExample from "../../CodeExample";
import { download } from "../../W_SQL/W_SQL";
import { sidKeyName } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import { getConnectionApiPaths } from "@common/utils";
import { getApiEndpoint } from "./getApiEndpoint";

export const APICodeExamples = ({
  token,
  dbSchemaTypes,
  connection,
}: {
  token?: string;
  connection: DBSSchema["connections"];
  dbSchemaTypes: string | undefined;
}) => {
  const { htmlExample, indexTs, tsExample } = getCodeSamples({
    token,
    connection,
  });

  const DownloadCodeSample = (isTS = false) => (
    <Btn
      variant="filled"
      className="mb-p5 ml-auto"
      iconPath={mdiDownload}
      color="action"
      onClick={() => {
        if (isTS) {
          const zip = new Zip("prostgles-api-example");
          const folder = "";
          zip.str2zip("index.ts", tsExample, folder);
          zip.str2zip(
            "package.json",
            JSON.stringify(packageJson, null, 2),
            folder,
          );
          zip.str2zip(
            "tsconfig.json",
            JSON.stringify(tsconfigJson, null, 2),
            folder,
          );
          zip.str2zip("README.md", readme, folder);
          zip.str2zip(
            "DBoGenerated.d.ts",
            dbSchemaTypes ?? "export type DBGeneratedSchema = any;",
            folder,
          );
          zip.makeZip();
        } else {
          download(htmlExample, "index.html", "text/html");
        }
      }}
    >
      Download code sample
    </Btn>
  );

  return (
    <FlexCol>
      <Tabs
        variant={"horizontal"}
        defaultActiveKey="Typescript"
        contentClass="pt-2 f-0"
        className="f-0"
        items={{
          "React (Typescript)": {
            content: (
              <FlexCol>
                <CodeExample
                  key="t"
                  value={indexTs}
                  language="typescript"
                  markers={[]}
                  style={{ minHeight: "400px" }}
                />
                {DownloadCodeSample(true)}
              </FlexCol>
            ),
          },
          Typescript: {
            content: (
              <FlexCol>
                <CodeExample
                  key="t"
                  value={tsExample}
                  language="typescript"
                  markers={[]}
                  style={{ minHeight: "400px" }}
                />
                {DownloadCodeSample(true)}
              </FlexCol>
            ),
          },
          "Vanilla JS": {
            content: (
              <FlexCol>
                <CodeExample
                  key="h"
                  value={htmlExample}
                  language="html"
                  style={{ minHeight: "400px" }}
                />
                {DownloadCodeSample()}
              </FlexCol>
            ),
          },
        }}
      />
    </FlexCol>
  );
};

function getCodeSamples({
  token: _token,
  connection,
}: {
  token?: string;
  connection: DBSSchema["connections"];
}) {
  const { ws: wsPath } = getConnectionApiPaths(connection);
  const token = _token || "YOUR_TOKEN";
  const authStr = `auth: { ${sidKeyName}: ${JSON.stringify(token)} },`;
  const connectionOptions = {
    endpoint: getApiEndpoint(connection),
    token,
    socketOptions: { path: wsPath },
  } satisfies ProstglesInitOptions;
  const endpoint = JSON.stringify(connectionOptions.endpoint);
  const path = JSON.stringify(wsPath);
  const indexTs = `import React from "react";
import { createRoot } from "react-dom/client";
import { useProstglesClient } from "prostgles-client";

const App = () => {
  const { dbo, isLoading } = useProstglesClient({
    endpoint: ${endpoint},
    credentials: "include",
    redirect: "manual",
    socketOptions: {
      path: ${path}, 
      query: { ${sidKeyName}: ${JSON.stringify(token)} }, 
    }, 
  });

  return <div>
    {isLoading? "Loading..." : Object.keys(dbo).join(", ")}
  </div>
}

const root = createRoot(document.getElementById("root")); 
root.render(
  <App />
);

`;

  const initLogic = `const socket = io(${endpoint}, { 
  ${authStr}
  path: ${path} 
});`;

  const getClientLogic = (forServer: boolean) =>
    forServer ? "" : (
      `
if(typeof document !== 'undefined'){
  console.log(typeof document)
  document.body.append(info)
} else {
  console.log(info)
}`
    );

  const tsExample = `
import prostgles from "prostgles-client";
import io from "socket.io-client";
import type { DBGeneratedSchema } from "./DBoGenerated.d.ts";

${initLogic}

prostgles<DBGeneratedSchema>({
  socket,
  onReload: () => {},
  onReady: async ({ db, methods, tableSchema, auth }) => {
    const info = JSON.stringify({ 
      tableHandlers: Object.keys(db), 
      methods, 
      auth 
    }, null, 2);
    console.log(info);
    ${getClientLogic(false)}
  },
});

`;

  /* Escape < so </script> in a value cannot close the inline script.
     Indent subsequent lines to match the generated HTML. */
  const htmlOptions = JSON.stringify(connectionOptions, null, 2)
    .replaceAll("<", "\\u003c")
    .replaceAll("\n", "\n      ");
  const htmlExample = `<!DOCTYPE html>
<html>
  <head>
    <title>Prostgles</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <script src="https://unpkg.com/prostgles-client@latest/dist/index.umd.js"></script>
  </head>
  <body style="white-space: pre">
    <script type="module">
      const { db, methods, auth } = await prostgles(${htmlOptions});
      window.db = db;
      document.body.append(JSON.stringify({
        tables: Object.keys(db),
        methods: Object.keys(methods ?? {}),
        auth,
      }, null, 2));
    </script>
  </body>
</html>`;

  return { htmlExample, tsExample, indexTs };
}

const packageJson = {
  name: "prostgles-api-example",
  version: "1.0.0",
  description: "Example server-side usage of the Prostgles API",
  main: "index.ts",
  scripts: {
    start: 'npm i && tsc-watch --onSuccess "node --inspect index.js"',
  },
  devDependencies: {
    "@types/node": "^20.6.5",
    "tsc-watch": "^6.0.4",
    typescript: "^5.2.2",
  },
  dependencies: {
    "prostgles-client": "^4.0.21",
    "socket.io-client": "^4.7.2",
  },
};

const tsconfigJson = {
  files: ["./index.ts"],
  compilerOptions: {
    outDir: ".",
    target: "ES2022",
    lib: ["ES2017", "es2019", "ES2021.String", "ES2022"],
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    allowJs: true,
    module: "commonjs",
    sourceMap: true,
    moduleResolution: "node",
    declaration: true,
    declarationMap: true,
    keyofStringsOnly: true,
    ignoreDeprecations: "5.0",
    strict: true,
    skipLibCheck: true,
  },
  exclude: ["dist", "DBoGenerated.ts", "*.conf"],
};

const readme = `
After ensuring nodejs is installed run this in your terminal: 
    \`npm start\`
`;
