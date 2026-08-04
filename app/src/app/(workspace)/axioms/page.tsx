import { redirect } from "next/navigation";

/** `/axioms` — the code word, not a page. Legacy links (and the internal
 *  sidebar item id, which is not itself a route) land on `/rules`. */
export default function AxiomsPage() {
  redirect("/rules");
}
