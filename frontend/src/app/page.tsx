import { redirect } from "next/navigation";

// The staff layout sends signed-out visitors to /login.
export default function Home() {
  redirect("/staff");
}
