import Btn from "@components/Btn";
import { FlexCol, FlexRowWrap } from "@components/Flex";
import {
  JSONBSchema,
  type JSONBSchemaCommonProps,
} from "@components/JSONBSchema/JSONBSchema";
import { useAppContext } from "@pages/AppContextProvider";
import React, { useMemo, useState } from "react";
import { getJSONBExamples, type JSONBExample } from "./jsonbExampleData";

export const JSONBExamples = () => {
  const { dbs, dbsTables, auth, user = auth.user } = useAppContext();
  const examples = useMemo(() => getJSONBExamples(user), [user]);
  const [resetCount, setResetCount] = useState(0);
  const [showErrors, setShowErrors] = useState(true);
  const [noLabels, setNoLabels] = useState(false);

  return (
    <FlexCol
      id="jsonb"
      className="gap-1 p-2"
      style={{ background: "var(--bg-color-0)" }}
    >
      <FlexRowWrap className="gap-1">
        <h2 className="m-0 mr-auto">JSONB controls</h2>
        <Btn
          size="small"
          variant="faded"
          onClick={() => setShowErrors(!showErrors)}
        >
          {showErrors ? "Hide errors" : "Show errors"}
        </Btn>
        <Btn
          size="small"
          variant="faded"
          onClick={() => setNoLabels(!noLabels)}
        >
          {noLabels ? "Show labels" : "Hide labels"}
        </Btn>
        <Btn
          size="small"
          variant="faded"
          onClick={() => setResetCount(resetCount + 1)}
        >
          Reset JSONB controls
        </Btn>
      </FlexRowWrap>
      <span className="text-1">
        Lookups read from the state database. Edits only change these previews.
      </span>
      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, 600px), 1fr))",
          gap: "1em",
        }}
      >
        {examples.map((example) => (
          <JSONBExamplePreview
            key={`${resetCount}-${user?.id}-${example.label}`}
            example={example}
            db={dbs}
            tables={dbsTables}
            showErrors={showErrors}
            noLabels={noLabels}
          />
        ))}
      </div>
    </FlexCol>
  );
};

const JSONBExamplePreview = ({
  example: { label, schema, value: initialValue },
  ...controlProps
}: Pick<JSONBSchemaCommonProps, "db" | "tables" | "showErrors" | "noLabels"> & {
  example: JSONBExample;
}) => {
  const [value, setValue] = useState(initialValue);

  return (
    <FlexCol className="gap-p5 min-w-0" data-jsonb-example={label}>
      <strong>{label}</strong>
      <div className="o-auto p-p5" style={{ minHeight: "60px" }}>
        <JSONBSchema
          autofillLookups
          {...controlProps}
          schema={schema}
          value={value}
          onChange={setValue}
          allowIncomplete
          debounceInputs={false}
        />
      </div>
      <details className="text-1">
        <summary>Schema and value</summary>
        <pre className="o-auto">{JSON.stringify(schema, null, 2)}</pre>
        <pre className="o-auto" aria-label="Current value">
          {value === undefined ? "undefined" : JSON.stringify(value, null, 2)}
        </pre>
      </details>
    </FlexCol>
  );
};
