import { TagFlowPage } from "@/components/online-pulse-ui/tag-flow";

export default async function Page({ params, searchParams }: { params: Promise<{ id: string; tagId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  return <TagFlowPage params={params} screen="delete" fromAdmin={(await searchParams)["관리"] === "1"} />;
}
