"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSession } from "../auth";
import { createClubWithOwner } from "../club-setup";
import { passwordProblem, validEmail } from "../club-rules";
import { canSetUpHere } from "../setup-guard";
import type { FormState } from "../types";

const detailsSchema = z.object({
  name: z.string().trim().min(1, "Type the name of your gym.").max(80, "That gym name is too long."),
  owner: z.string().trim().max(60, "That name is too long."),
  email: z.string().trim().toLowerCase().refine(validEmail, "That doesn't look like an email address. Try something like you@yourgym.com."),
});

/**
 * The "Set up your gym" form on the sign-in page: creates the first club and its owner, then signs the owner in.
 * Hiding the form is not a lock (an action can be called without the page), so every limit is checked here again.
 */
export async function setUpGym(fd: FormData): Promise<FormState> {
  if (!(await canSetUpHere())) {
    return {
      error:
        "For safety, your gym can only be set up on the computer that runs the app. Open the app there (the address starts with http://localhost), or run  npm run club:create  in the project folder.",
    };
  }

  const details = detailsSchema.safeParse({
    name: String(fd.get("name") ?? ""),
    owner: String(fd.get("owner") ?? ""),
    email: String(fd.get("email") ?? ""),
  });
  if (!details.success) return { error: details.error.issues[0]?.message ?? "Please check the details and try again." };

  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password);
  if (problem) return { error: problem };

  let made;
  try {
    made = await createClubWithOwner({ ...details.data, password }, { onlyIfFirst: true });
  } catch (e) {
    console.error("Setting up the gym failed:", e instanceof Error ? e.message : e); // never the password
    return { error: "Something went wrong while saving, so nothing was created. Please try again." };
  }
  if (!made) return { error: "A gym has already been set up here. Refresh this page, then sign in." };

  await createSession({ staffId: made.staffId, clubId: made.clubId, role: "owner", name: details.data.owner || "Owner" });
  redirect("/staff");
}
