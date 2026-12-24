import { type DetailedFilter } from "@common/filterUtils";
import { FlexCol, FlexRow, classOverride } from "@components/Flex";
import Loading from "@components/Loader/Loading";
import { Section } from "@components/Section";
import { type AnyObject } from "prostgles-types";
import React, { useEffect } from "react";
import type { PrglCore } from "../../../App";
import type { FieldConfig } from "../../SmartCard/SmartCard";
import { getSmartCardListHeading } from "../../SmartCardList/SmartCardListHeading";
import type { SmartFormProps } from "../SmartForm";
import { ViewMoreSmartCardList } from "../SmartFormField/ViewMoreSmartCardList";
import type { NewRow, NewRowDataHandler } from "../SmartFormNewRowDataHandler";
import { JoinedRecordsAddRow } from "./JoinedRecordsAddRow";
import { JoinedRecordsSection } from "./JoinedRecordsSection";
import { useJoinedRecordsSections } from "./useJoinedRecordsSections";

export type JoinedRecordsProps = PrglCore &
  Pick<SmartFormProps, "onSuccess" | "parentForm"> & {
    className?: string;
    style?: React.CSSProperties;
    tableName: string;
    rowFilter?: DetailedFilter[];
    newRowData: NewRow | undefined;
    newRowDataHandler: NewRowDataHandler | undefined;
    showRelated?: "descendants";
    modeType?: "update" | "insert" | "view";
    onTabChange: (tabKey: string | undefined) => void;
    activeTabKey: string | undefined;
    errors: AnyObject;
    row?: AnyObject;
    tablesToShow?: Record<
      string,
      | true
      | {
          /**
           * @deprecated
           */
          fieldConfigs?: FieldConfig[];
        }
    >;
  };

export const JoinedRecords = (props: JoinedRecordsProps) => {
  const sectionData = useJoinedRecordsSections(props);
  const {
    sections = [],
    isLoadingSections,
    descendants,
    isInsert,
  } = sectionData;
  const {
    style,
    className = "",
    modeType: action,
    activeTabKey,
    onTabChange,
  } = props;

  /** Open errored section */
  useEffect(() => {
    const erroredSection = sections.find((s) => s.error);
    if (erroredSection && erroredSection.tableName !== activeTabKey) {
      onTabChange(erroredSection.tableName);
    }
  }, [sections, onTabChange, activeTabKey]);

  if (!sections.length) {
    return null;
  }

  if (action === "insert" && sections.every((s) => !s.canInsert)) {
    return null;
  }

  return (
    <FlexCol
      data-command="JoinedRecords"
      className={classOverride(
        "gap-0 bt b-color min-h-0 bg-inherit f-1 relative",
        className,
      )}
      style={style}
    >
      {isLoadingSections && <Loading variant="cover" />}
      {sections.map((section) => {
        const { label, path, count, table } = section;
        const heading = getSmartCardListHeading({
          table,
          title: label,
          totalRows: count,
        });
        const onSuccess = () => {
          void sectionData.refreshSectionCount(section);
        };
        return (
          <Section
            key={path.join(".")}
            className="trigger-hover"
            btnProps={{
              ["data-command"]: "JoinedRecords.SectionToggle",
              ["data-key"]: path.join("."),
              style: { flex: 1 },
            }}
            data-command="JoinedRecords.Section"
            data-key={path.join(".")}
            titleIcon={heading.headerIcon}
            title={
              <FlexRow className="min-w-0 gap-p5" data-key={path.join(".")}>
                {heading.title}
                {heading.titleSuffix}
              </FlexRow>
            }
            titleRightContent={
              props.newRowDataHandler && (
                <FlexRow className="show-on-trigger-hover ml-auto gap-0">
                  {!isInsert && (
                    <ViewMoreSmartCardList
                      prgl={props}
                      ftable={table}
                      searchFilter={section.detailedJoinFilter}
                      getActions={undefined}
                      rootTableName={table.name}
                    />
                  )}
                  <JoinedRecordsAddRow
                    {...props}
                    onSuccess={onSuccess}
                    btnProps={{ size: "small" }}
                    section={section}
                    newRowDataHandler={props.newRowDataHandler}
                  />
                </FlexRow>
              )
            }
          >
            <JoinedRecordsSection
              {...props}
              section={section}
              descendants={descendants}
              isInsert={isInsert}
              onSuccess={onSuccess}
            />
          </Section>
        );
      })}
    </FlexCol>
  );
};
