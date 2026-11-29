import { redirect } from "next/navigation";

// Phase 1: the only surface is the design-system preview.
export default function Home() {
  redirect("/design-system");
}
