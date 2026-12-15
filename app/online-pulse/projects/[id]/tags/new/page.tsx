import { TagFlowPage } from "@/components/online-pulse-ui/tag-flow";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <TagFlowPage params={params} screen="new" />;
}
