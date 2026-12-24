import type { CardMode } from "@common/ColumnConfig/cardLayout";
import { FlexCol, FlexRow } from "@components/Flex";
import { SvgIcon } from "@components/SvgIcon";
import React from "react";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { RecordSummary } from "./RecordSummary";
import type { ParsedFieldConfig, SmartCardProps } from "./SmartCard";

export const SmartCardHeader = ({
  heading,
  fields,
  table,
  row,
  fullData,
  cardMode,
  renderTitle,
}: {
  heading: SmartCardProps["heading"];
  fields: ParsedFieldConfig[];
  table: DBSchemaTableWJoins | undefined;
  row: SmartCardProps["defaultData"];
  fullData: SmartCardProps["fullData"];
  cardMode: CardMode;
  renderTitle: ((value: React.ReactNode) => React.ReactNode) | undefined;
}) => {
  if (heading) {
    return (
      <FlexRow className="SmartCardHeader f-1 min-w-0 ai-start gap-p75">
        <div className="SmartCardIcon p-p5">
          <SvgIcon icon={heading.icon} />
        </div>
        <FlexCol
          className="min-w-0 gap-p25"
          style={{ overflowWrap: "anywhere" }}
        >
          <h4 id="modal-headline" className="m-0 font-18">
            {heading.title}
          </h4>
          {heading.subtitle && (
            <div className="RecordSummary_subHeader m-0 font-14 font-normal text-1">
              {heading.subtitle}
            </div>
          )}
        </FlexCol>
      </FlexRow>
    );
  }
  if (!table || !fields.length) {
    return null;
  }
  const headers = fields.flatMap(({ cardHeader }) =>
    cardHeader ? [cardHeader] : [],
  );
  const avatarColumn = headers.find(({ isAvatar }) => isAvatar)?.column;
  const headerColumn = headers.find(({ isTitle }) => isTitle)?.column;
  const renderField = (name: string, fallback: React.ReactNode) =>
    fields
      .find((field) => field.name === name)
      ?.render?.(row[name], row, fullData) ?? fallback;

  return (
    <FlexRow className="SmartCardHeader w-full min-w-0 ai-start gap-p5">
      <RecordSummary
        table={table}
        row={row}
        avatarColumn={avatarColumn}
        avatarValue={avatarColumn && row[avatarColumn.name]}
        headerColumn={headerColumn}
        subHeaderColumns={headers
          .filter(({ isAvatar, isTitle }) => !isAvatar && !isTitle)
          .map(({ column }) => column)}
        compact={false}
        hideEmptySubHeaders={cardMode === "summary"}
        renderHeader={(fallback) => {
          const value =
            (
              headerColumn &&
              headerColumn !== avatarColumn &&
              !(renderTitle && headerColumn.nested)
            ) ?
              renderField(headerColumn.name, fallback)
            : fallback;
          return renderTitle ? renderTitle(value) : value;
        }}
        renderSubHeader={(column, fallback) =>
          renderField(column.name, fallback)
        }
      />
    </FlexRow>
  );
};
