import type { Metadata } from "next";
import { VisualCenter } from "@/components/visual-center";

export const metadata: Metadata = {
  title: "视觉增强中心 · Interview Master",
};

export default function VisualsPage() {
  return <VisualCenter />;
}
