import ChatPageClient from "./page-client";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ articleId?: string | string[] }>;
}) {
  const { articleId } = await searchParams;
  return (
    <ChatPageClient
      articleId={typeof articleId === "string" && articleId.length <= 100 ? articleId : null}
    />
  );
}
