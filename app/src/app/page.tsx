import { redirect } from "next/navigation";

// Default landing = Overview (mirrors the mock's Overview-first landing).
export default function Home() {
  redirect("/overview");
}
