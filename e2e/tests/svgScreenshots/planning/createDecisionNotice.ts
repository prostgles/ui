import { join } from "node:path";
import type { PageWIds } from "utils/utils";
import { SVGIF_SCENES_DIR } from "../utils/constants";

export const createDecisionNotice = async (
  page: PageWIds,
  project: Project,
) => {
  const original_name = `${project.name} - Decision notice.pdf`;
  const pages = [
    [
      {
        title: "Condition 1 · Time limit",
        text: "Work must begin within three years of the date of this notice.",
      },
      {
        title: "Condition 2 · Approved plans",
        text: "The layout must follow the approved site plan and access drawings.",
      },
    ],
    trackedConditions,
  ];

  await page.setContent(`
    <style>
      @page { size: A4; margin: 0 }
      body { margin: 0; font: 16px/1.55 Arial, sans-serif }
      article { padding: 44px 60px 32px; break-after: page }
      header, footer { display: flex; justify-content: space-between; font-size: 14px }
      header { font-weight: bold; letter-spacing: 1.5px }
      h1 { font: bold 38px Georgia, serif; margin: 18px 0 8px }
      h2 { padding: 15px 0; font-size: 18px; margin: 18px 0 }
      h3 { font-size: 21px; margin: 24px 0 8px }
      p { margin: 0; font-size: 18px }
      footer { margin-top: 26px; border-top: 1px solid; padding-top: 18px }
    </style>
    ${pages
      .map(
        (conditions, index) => `
      <article>
        <header>WESTMERE DISTRICT COUNCIL <span>${project.reference}</span></header>
        <h1>Planning decision notice</h1>
        ${project.name} &nbsp; / &nbsp; ${project.capacity} MW &nbsp; / &nbsp; ${project.location}
        <h2>Permission granted subject to the following conditions</h2>
        ${conditions
          .map(
            ({ title, text }) => `
          <h3>${title}</h3>
          <p>${text}</p>
        `,
          )
          .join("")}
        <footer>Fictional decision notice for demonstration only <span>${index + 1} / ${pages.length}</span></footer>
      </article>
    `,
      )
      .join("")}
  `);
  const data = await page.pdf({
    path: join(SVGIF_SCENES_DIR, original_name),
    preferCSSPageSize: true,
  });
  return {
    file: { original_name, data },
    conditionPage: pages.indexOf(trackedConditions) + 1,
  };
};

export type Project = {
  reference: string;
  name: string;
  location: string;
  capacity: number;
  target_start: string;
};

export const drainage = {
  title: "Condition 3 · Drainage scheme approval",
  text: "Construction must wait for written approval of the drainage scheme.",
};
export const ecology = {
  title: "Condition 4 · Habitat management",
  text: "Maintain the hedgerows throughout the operational life of the site.",
};

export const trackedConditions = [drainage, ecology];
