import type { Metadata } from "next";
import { DesignSystemPreview } from "./preview";

export const metadata: Metadata = {
  title: "Design System",
  description: "ShikkhaDesk design tokens, typography, shell and component patterns.",
};

export default function DesignSystemPage() {
  return <DesignSystemPreview />;
}
