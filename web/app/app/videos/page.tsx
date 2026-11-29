import { requireUser } from "@/lib/auth";
import { listLibrary } from "@/lib/storage";
import { Library } from "../library";
import { ReviewLinkPanel } from "./review";

export default async function VideosPage() {
  const user = await requireUser();
  const library = await listLibrary(user.id);
  const ready = library.clips.filter((c) => c.status === "rendered").map((c) => ({ id: c.id, title: c.title, posts: c.posts, review: c.review }));
  return <Library view="videos" initial={library} extra={ready.length > 0 && <ReviewLinkPanel clips={ready} />} />;
}
