import { dmarc } from "mailauth/lib/dmarc";
import addressparser from "nodemailer/lib/addressparser";

export const checkDmarc = async (websiteUrl: string, from: string) => {
  const { hostname } = new URL(websiteUrl);
  if (hostname === "localhost" || hostname === "127.0.0.1") return;

  const headerFrom = addressparser(from, { flatten: true }).map(
    ({ address }) => address,
  );
  const result = await dmarc({ headerFrom, strict: true });
  if (result && result.error) throw new Error(result.error);
  if (
    !result ||
    (result.policy !== "reject" && result.policy !== "quarantine")
  ) {
    throw new Error(`DMARC policy for ${from} must be reject or quarantine`);
  }
};
