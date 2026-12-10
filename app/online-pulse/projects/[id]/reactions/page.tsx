import { TagMetricsPage } from "@/components/online-pulse-ui/tag-metrics";

export default function Page(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <TagMetricsPage {...props} screen="reactions" />;
}
