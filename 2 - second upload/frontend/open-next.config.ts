// Tells the Cloudflare tool (the adapter) how to turn the website into a Worker. The plain settings are right here:
// every page is made fresh for each visit from the database, so nothing has to be kept between visits.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});
