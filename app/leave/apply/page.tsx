import LegacyPage from "./legacy-apply";
import { requireLegacyRepresentative } from "../require-legacy-representative";

export default async function Page() {
  await requireLegacyRepresentative();
  return <LegacyPage />;
}
