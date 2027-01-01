import type { SchemaConfig } from "@prostgles/app";
import type { AggregateOptions } from "@common/ColumnConfig/ColumnConfig";
import type { Project } from "./createDecisionNotice";

export const outstanding = "Outstanding";
export const beforeConstruction = "Before construction";

export const planningConfig = {
  id: "renewables",
  databaseConfig: {
    file_table_config: {
      fileTable: "files",
      storageType: { type: "local" },
      annotationsTable: "file_annotations",
      extractText: false,
    },
  },
  tableConfig: {
    projects: {
      columns: {
        name: "text PRIMARY KEY",
        reference: "text",
        location: "text",
        capacity: "integer",
        target_start: "date",
      } satisfies Record<keyof Project, string>,
    },
    conditions: {
      columns: {
        id: "serial PRIMARY KEY",
        project: "text REFERENCES projects(name)",
        title: "text",
        timing: "text",
        status: "text",
        owner: "text",
        source_annotation_id: "integer REFERENCES file_annotations(id)",
      },
    },
  },
  connection: {
    table_options: {
      projects: {
        label: "Projects",
        icon: "SolarPower",
        referenceDisplay: { columns: [{ name: "name" }] },
        columns: {
          reference: { label: "Consent ref.", width: 135 },
          name: {
            label: "Project",
            width: 185,
            style: { type: "None", fontWeight: "bold" },
          },
          location: { width: 150 },
          capacity: {
            label: "Capacity (MW)",
            width: 160,
            style: {
              type: "Barchart",
              barColor: "var(--green)",
              textColor: "var(--text-0)",
            },
          },
          target_start: { label: "Target start", width: 140 },
          blockers: {
            label: "Start blockers",
            width: 155,
            show: true,
            nested: {
              joinType: "left",
              path: [{ table: "conditions", on: [{ name: "project" }] }],
              display: { type: "values", labels: "none" },
              detailedFilter: [
                { fieldName: "timing", type: "=", value: beforeConstruction },
              ],
              columns: [
                {
                  name: "Start blockers",
                  display: "drillable-records",
                  style: {
                    type: "Conditional",
                    conditions: [
                      {
                        operator: "=",
                        condition: "0",
                        chipColor: "var(--light-green)",
                        textColor: "var(--green)",
                      },
                    ],
                    defaultStyle: {
                      chipColor: "var(--light-red)",
                      textColor: "var(--red)",
                    },
                  },
                  computedConfig: {
                    tsDataType: "string",
                    udt_name: "int8",
                    aggregateOptions: {
                      filter: {
                        $and: [
                          {
                            fieldName: "status",
                            type: "=",
                            value: outstanding,
                          },
                        ],
                      },
                    } satisfies AggregateOptions,
                    funcDef: {
                      key: "$countAll",
                      label: "Count",
                      subLabel: "",
                      isAggregate: true,
                    },
                  },
                },
              ],
            },
          },
        },
      },
      conditions: {
        label: "Planning conditions",
        icon: "ClipboardCheckOutline",
        card: {
          headerColumn: "title",
          subHeaderColumns: ["status"],
          summaryFields: ["timing", "owner", "source_annotation_id"],
        },
        columns: {
          timing: { label: "Trigger" },
          source_annotation_id: { label: "Source excerpt" },
          status: {
            style: {
              type: "Fixed",
              chipColor: "var(--light-red)",
              textColor: "var(--red)",
            },
          },
        },
      },
    },
  },
  workspaces: [
    {
      name: "Portfolio",
      icon: "SolarPower",
      layout: {
        id: "root",
        type: "tab",
        size: 1,
        activeTabKey: "projects",
        items: [
          {
            id: "projects",
            type: "item",
            tableName: "projects",
            viewType: "table",
            size: 1,
          },
        ],
      },
      windows: [
        {
          id: "projects",
          type: "table",
          table_name: "projects",
          title: "What’s blocking construction?",
          sort: [{ key: "target_start", asc: true, nulls: "last" }],
        },
      ],
    },
  ],
} satisfies SchemaConfig;
