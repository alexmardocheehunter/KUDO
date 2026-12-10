import type { Metadata } from "next";
import { PhotosAdmin } from "@/components/admin/PhotosAdmin";

export const metadata: Metadata = { title: "Photos" };

export default function AdminPhotosPage() {
  return <PhotosAdmin />;
}
