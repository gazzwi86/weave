import { redirect } from "next/navigation";

// Default landing = Explore: the graph is the product, so the canvas is the
// front door and Overview is somewhere you go, not somewhere you arrive.
export default function Home() {
  redirect("/explore");
}
