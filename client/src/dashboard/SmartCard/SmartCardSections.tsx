import React from "react";
import type { CardFieldSection } from "./getSectionedCardColumns";
import "./SmartCardSections.css";

type SmartCardField = {
  section: CardFieldSection | undefined;
  node: React.ReactNode;
};

export const SmartCardSections = ({ fields }: { fields: SmartCardField[] }) => {
  const summaryFields = fields.filter(({ section }) => !section);
  const sections = new Map<
    number,
    { section: CardFieldSection; fields: SmartCardField[] }
  >();
  fields.forEach((field) => {
    const { section } = field;
    if (!section) return;
    const group = sections.get(section.index) ?? { section, fields: [] };
    group.fields.push(field);
    sections.set(section.index, group);
  });
  return (
    <div className="SmartCardBody SmartCardSections w-full min-w-0 flex-col gap-1">
      {!!summaryFields.length && (
        <div className="SmartCardSummaryFields flex-row-wrap ai-start gap-card-fields">
          {summaryFields.map(({ node }) => node)}
        </div>
      )}
      {Array.from(sections.values()).map(({ section, fields }) => {
        const style: React.CSSProperties & {
          "--card-section-columns": number;
        } = {
          "--card-section-columns": section.columns,
        };
        return (
          <section
            key={section.index}
            className="SmartCardSection flex-col gap-p5 min-w-0"
          >
            {section.header && (
              <h3 className="m-0 font-16">{section.header}</h3>
            )}
            <div
              className={`SmartCardSectionFields gap-card-fields ${section.layout === "inline" ? "SmartCardSectionFields--inline" : ""}`}
              style={style}
            >
              {fields.map(({ node }) => node)}
            </div>
          </section>
        );
      })}
    </div>
  );
};
