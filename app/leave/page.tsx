import LegacyPage from "./legacy-ledger";
import { requireLegacyRepresentative } from "./require-legacy-representative";

export default async function Page() {
  await requireLegacyRepresentative();
  return <LegacyPage />;
}
