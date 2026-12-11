import "@/paper/paper.css";
import "@/paper/ui/riso.css";
import { Lens } from "@/paper/ui/Lens";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Lens id={id} />;
}
